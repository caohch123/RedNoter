import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { env } from "./config.js";
import { ApiError } from "./http-helpers.js";
import type { HandoffEvent, HandoffSnapshot, HandoffState } from "./mobile-handoff.js";

export type CloudMediaContract = {
  asset_id: string;
  kind: "image" | "video";
  mime: string;
  sha256: string;
  preview_url: string;
  width: number;
  height: number;
  duration: number;
  size: number;
};

export type CloudSnapshotContract = {
  publication_id: string;
  version_id: string;
  title: string;
  body: string;
  topics: string[];
  media: CloudMediaContract[];
  fingerprint: string;
};

export type CloudHandoffSession = {
  id: string;
  state: HandoffState;
  expires_at: string;
  created_at: string;
  updated_at: string;
  ticket?: string;
  launch_path?: string;
  browser_url?: string;
  snapshot?: CloudSnapshotContract;
  events?: Array<{ state: HandoffState; at: string }>;
};

export function isValidRelayServerUrl(raw: string): boolean {
  if (!raw.trim()) return false;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (u.username || u.password || u.search || u.hash) return false;
  if (u.pathname !== "" && u.pathname !== "/") return false;
  if (!u.host) return false;
  if (u.protocol === "https:") return true;
  if (u.protocol === "http:") {
    const host = u.hostname.toLowerCase();
    return host === "127.0.0.1" || host === "localhost";
  }
  return false;
}

export function readRelayControlKey(keyFile = env.handoffCloudControlKeyFile): string {
  if (!keyFile) throw new Error("HANDOFF_CONTROL_KEY_MISSING");
  const raw = readFileSync(keyFile);
  if (raw.length > 512) throw new Error("HANDOFF_CONTROL_KEY_INVALID");
  const key = raw.toString("utf8").trim();
  if (key.length < 32 || /[\r\n\t\s]/.test(key)) throw new Error("HANDOFF_CONTROL_KEY_INVALID");
  return key;
}

export function getRelayStatus(): { enabled: boolean; ready: boolean; reason: string } {
  const serverUrl = env.handoffCloudServerUrl;
  const keyFile = env.handoffCloudControlKeyFile;
  if (!serverUrl && !keyFile) {
    return { enabled: false, ready: false, reason: "" };
  }
  if (!isValidRelayServerUrl(serverUrl)) {
    return { enabled: true, ready: false, reason: "中继服务地址须为 HTTPS 或本机回环地址（如 http://127.0.0.1:18083）" };
  }
  if (!keyFile) {
    return { enabled: true, ready: false, reason: "尚未配置中继控制密钥文件路径（HANDOFF_CLOUD_CONTROL_KEY_FILE）" };
  }
  try {
    readRelayControlKey(keyFile);
  } catch {
    return { enabled: true, ready: false, reason: "无法读取或校验中继控制密钥文件，请检查 HANDOFF_CLOUD_CONTROL_KEY_FILE" };
  }
  return { enabled: true, ready: true, reason: "" };
}

/**
 * 与 Go `encoding/json.Marshal` 保持字节级一致（转义 `<`、`>`、`&`、U+2028、U+2029）。
 */
export function goJsonStringify(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

export function buildCloudManifest(snapshot: HandoffSnapshot): CloudSnapshotContract {
  const canonicalMedia: CloudMediaContract[] = snapshot.media.map((item) => ({
    asset_id: item.assetId,
    kind: item.kind,
    mime: item.mime,
    sha256: item.sha256,
    preview_url: "",
    width: item.width,
    height: item.height,
    duration: item.duration,
    size: item.size,
  }));
  const baseForFingerprint: CloudSnapshotContract = {
    publication_id: snapshot.publicationId,
    version_id: `rev-${snapshot.revision}`,
    title: snapshot.title,
    body: snapshot.body,
    topics: [...snapshot.topics],
    media: canonicalMedia,
    fingerprint: "",
  };
  const fingerprint = createHash("sha256").update(goJsonStringify(baseForFingerprint)).digest("hex");
  return {
    ...baseForFingerprint,
    media: canonicalMedia.map((item) => ({
      ...item,
      preview_url: `/api/v1/assets/${encodeURIComponent(item.asset_id)}/file`,
    })),
    fingerprint,
  };
}

function validCloudState(value: unknown): value is HandoffState {
  return value === "created"
    || value === "scanned"
    || value === "claimed"
    || value === "editor_opened"
    || value === "cancelled"
    || value === "expired";
}

function parseCloudSessionResponse(raw: unknown): CloudHandoffSession {
  if (!raw || typeof raw !== "object") {
    throw new ApiError(502, "HANDOFF_RELAY_INVALID", "交接中继服务返回了无效数据");
  }
  const obj = raw as Record<string, unknown>;
  if (
    typeof obj.id !== "string"
    || !obj.id
    || /[\/\\?#%]/.test(obj.id)
    || !validCloudState(obj.state)
    || typeof obj.expires_at !== "string"
    || !Number.isFinite(Date.parse(obj.expires_at))
  ) {
    throw new ApiError(502, "HANDOFF_RELAY_INVALID", "交接中继服务返回的会话状态无效");
  }
  return obj as unknown as CloudHandoffSession;
}

async function relayRequest(
  method: "GET" | "POST",
  path: string,
  body?: BodyInit,
  contentType?: string,
): Promise<CloudHandoffSession> {
  const status = getRelayStatus();
  if (!status.ready) {
    throw new ApiError(503, "HANDOFF_RELAY_UNAVAILABLE", status.reason || "交接中继服务未就绪");
  }
  const controlKey = readRelayControlKey();
  const headers: Record<string, string> = {
    authorization: `Bearer ${controlKey}`,
  };
  if (contentType) headers["content-type"] = contentType;

  let res: Response;
  try {
    res = await fetch(`${env.handoffCloudServerUrl}${path}`, {
      method,
      headers,
      body,
      redirect: "error",
      signal: AbortSignal.timeout(120_000),
    });
  } catch {
    throw new ApiError(502, "HANDOFF_RELAY_UNREACHABLE", "无法连接交接中继服务，请确认 18083 隧道与云端服务正在运行");
  }
  if (res.status < 200 || res.status >= 300) {
    let remoteMsg = "";
    try {
      const errJson = await res.json() as { error?: { message?: string } };
      remoteMsg = errJson?.error?.message ?? "";
    } catch {
      /* 忽略非 JSON 错误体 */
    }
    throw new ApiError(502, "HANDOFF_RELAY_REJECTED", remoteMsg || `交接中继服务拒绝了请求（${res.status}）`);
  }
  const parsed = await res.json().catch(() => null);
  return parseCloudSessionResponse(parsed);
}

export async function uploadSessionToHandoffCloud(params: {
  snapshot: HandoffSnapshot;
  expiresAt: Date;
  files: Array<{ assetId: string; mime: string; bytes: Buffer }>;
}): Promise<{
  session: CloudHandoffSession;
  ticket: string;
  launchPath: string;
  browserUrl: string;
  events: HandoffEvent[];
}> {
  const cloudSnapshot = buildCloudManifest(params.snapshot);
  const boundary = `----ZhaixingRelay${randomUUID().replace(/-/g, "")}`;
  const chunks: Buffer[] = [];

  const manifestJson = goJsonStringify({
    snapshot: cloudSnapshot,
    expires_at: params.expiresAt.toISOString(),
  });
  chunks.push(Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="manifest"\r\nContent-Type: application/json\r\n\r\n${manifestJson}\r\n`,
    "utf8",
  ));

  for (const file of params.files) {
    chunks.push(Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="asset_${file.assetId}"; filename="${file.assetId}"\r\nContent-Type: ${file.mime}\r\n\r\n`,
      "utf8",
    ));
    chunks.push(file.bytes);
    chunks.push(Buffer.from("\r\n", "utf8"));
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`, "utf8"));

  const payload = Buffer.concat(chunks);
  const created = await relayRequest("POST", "/control/sessions", payload, `multipart/form-data; boundary=${boundary}`);
  if (!created.ticket || !created.launch_path) {
    throw new ApiError(502, "HANDOFF_RELAY_INVALID", "交接中继服务未返回有效的扫码票据");
  }
  const events: HandoffEvent[] = Array.isArray(created.events)
    ? created.events.filter((e): e is HandoffEvent => Boolean(e && validCloudState(e.state) && typeof e.at === "string"))
    : [{ state: created.state, at: created.created_at || new Date().toISOString() }];
  return {
    session: created,
    ticket: created.ticket,
    launchPath: created.launch_path,
    browserUrl: created.browser_url ?? "",
    events,
  };
}

export async function getRelaySession(remoteId: string): Promise<CloudHandoffSession> {
  return relayRequest("GET", `/control/sessions/${encodeURIComponent(remoteId)}`);
}

export async function cancelRelaySession(remoteId: string): Promise<CloudHandoffSession> {
  return relayRequest("POST", `/control/sessions/${encodeURIComponent(remoteId)}/cancel`, "{}", "application/json");
}
