import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import type { Finalization, MobileHandoff, Prisma } from "@prisma/client";
import { db, env } from "./config.js";
import { cancelRelaySession, getRelayStatus } from "./handoff-cloud-client.js";
import { ApiError } from "./http-helpers.js";
import { mediaBytes } from "./media.js";
import { orderedImages } from "./publish-package.js";

export const HANDOFF_TTL_MS = 10 * 60 * 1000;
export const MINIAPP_ID_RE = /^[a-zA-Z0-9]{24}$/;
export const TICKET_RE = /^[A-Za-z0-9_-]{32}$/;
export const SAFE_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

export const HANDOFF_IMAGE_LIMIT = 20 * 1024 * 1024;
export const HANDOFF_VIDEO_LIMIT = 1024 * 1024 * 1024;

export type LaunchEnvironment = "release" | "trial";
export type HandoffState = "created" | "scanned" | "claimed" | "editor_opened" | "cancelled" | "expired";

export type HandoffMediaItem = {
  assetId: string;
  kind: "image" | "video";
  mime: string;
  sha256: string;
  previewUrl: string;
  width: number;
  height: number;
  duration: number;
  size: number;
};

export type HandoffSnapshot = {
  publicationId: string;
  revision: number;
  title: string;
  body: string;
  topics: string[];
  media: HandoffMediaItem[];
  fingerprint: string;
};

export type HandoffEvent = {
  state: HandoffState;
  at: string;
};

export type EffectiveMobilePublishConfig = {
  appId: string;
  launchEnvironment: string;
  publicUrl: string;
  source: "database" | "env" | "mixed";
  hasSigningKey: boolean;
  updatedAt: string | null;
};

export type HandoffSessionView = {
  id: string;
  finalizationId: string;
  state: HandoffState;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
  snapshot: HandoffSnapshot;
  events: HandoffEvent[];
};

const RANK: Record<string, number> = {
  created: 0,
  scanned: 1,
  claimed: 2,
  editor_opened: 3,
};

function isPrivateOrLocalIPv4(ip: string): boolean {
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts as [number, number, number, number];
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

function isPrivateOrLocalIp(host: string): boolean {
  const unwrapped = host.startsWith("[") && host.endsWith("]") ? host.slice(1, -1) : host;
  const ipVersion = isIP(unwrapped);
  if (!ipVersion) return false;
  if (ipVersion === 4) return isPrivateOrLocalIPv4(unwrapped);
  const lower = unwrapped.toLowerCase();
  if (lower === "::" || lower === "::1") return true;
  if (lower.startsWith("::ffff:")) {
    const mapped = lower.slice("::ffff:".length);
    if (isIP(mapped) === 4) return isPrivateOrLocalIPv4(mapped);
  }
  const firstHextet = lower.split(":")[0] || "";
  if (firstHextet.startsWith("fc") || firstHextet.startsWith("fd")) return true;
  if (/^fe[89ab]/i.test(firstHextet)) return true;
  return false;
}

/**
 * 校验公网 HTTPS 交接域名，严格拒绝 HTTP、本机回环、私网与链路本地地址。
 */
export function isValidPublicHttpsOrigin(raw: string): boolean {
  if (!raw.trim()) return false;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:" || !parsed.hostname) return false;
  if (parsed.username || parsed.password || parsed.search || parsed.hash) return false;
  if (parsed.pathname !== "" && parsed.pathname !== "/") return false;
  const host = parsed.hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost")) return false;
  if (isPrivateOrLocalIp(host)) return false;
  return true;
}

export async function getEffectiveMobilePublishConfig(): Promise<EffectiveMobilePublishConfig> {
  const row = await db.mobilePublishConfig.findUnique({ where: { id: "default" } });
  const dbAppId = row?.appId.trim() ?? "";
  const dbEnv = row?.launchEnvironment.trim() ?? "";
  const dbPublicUrl = row?.publicUrl.trim().replace(/\/$/, "") ?? "";
  const appId = dbAppId || env.xhsMiniappAppId;
  const launchEnvironment = dbEnv || env.xhsMiniappEnv || "trial";
  const publicUrl = dbPublicUrl || env.handoffPublicUrl;
  const hasDbValues = Boolean(dbAppId || dbPublicUrl);
  const hasEnvValues = Boolean(env.xhsMiniappAppId || env.handoffPublicUrl);
  return {
    appId,
    launchEnvironment,
    publicUrl,
    source: hasDbValues && hasEnvValues ? "mixed" : hasDbValues ? "database" : "env",
    hasSigningKey: env.handoffSigningKey.length >= 32,
    updatedAt: row?.updatedAt.toISOString() ?? null,
  };
}

export function evaluateMobilePublishAvailability(cfg: Pick<EffectiveMobilePublishConfig, "appId" | "launchEnvironment" | "publicUrl" | "hasSigningKey">): {
  available: boolean;
  reason: string;
  launchEnvironment: LaunchEnvironment;
} {
  const launchEnvironment: LaunchEnvironment = cfg.launchEnvironment === "release" ? "release" : "trial";
  const relay = getRelayStatus();
  if (relay.enabled) {
    if (!relay.ready) {
      return { available: false, reason: relay.reason, launchEnvironment };
    }
  } else if (!cfg.hasSigningKey) {
    return { available: false, reason: "服务端尚未配置交接签名密钥（HANDOFF_SIGNING_KEY 或 CREATION_MODEL_CONFIG_KEY）", launchEnvironment };
  }
  if (!MINIAPP_ID_RE.test(cfg.appId)) {
    return { available: false, reason: "请先在运营后台配置有效的小红书小程序 AppID（24 位字母或数字）", launchEnvironment };
  }
  if (cfg.launchEnvironment !== "release" && cfg.launchEnvironment !== "trial") {
    return { available: false, reason: "小红书小程序运行环境仅支持 release（正式版）或 trial（体验版）", launchEnvironment };
  }
  if (!isValidPublicHttpsOrigin(cfg.publicUrl)) {
    return { available: false, reason: "手机发布需要可供手机访问的公网 HTTPS 交接地址", launchEnvironment };
  }
  return { available: true, reason: "", launchEnvironment };
}

/**
 * 严格按 RedNote 参考实现生成小红书小程序跳转协议或体验版状态页链接。
 */
export function buildMiniappSchemeUrl(params: {
  state: string;
  ticket: string;
  expiresAt: Date;
  appId: string;
  launchEnvironment: string;
  publicUrl: string;
  now?: Date;
}): string {
  const now = params.now ?? new Date();
  if (params.state !== "created" || !TICKET_RE.test(params.ticket)) return "";
  const expiresMs = params.expiresAt.getTime();
  const nowMs = now.getTime();
  if (!Number.isFinite(expiresMs) || expiresMs <= nowMs || expiresMs > nowMs + HANDOFF_TTL_MS + 1000) return "";
  if (!MINIAPP_ID_RE.test(params.appId)) return "";
  if (params.launchEnvironment !== "release" && params.launchEnvironment !== "trial") return "";
  if (!isValidPublicHttpsOrigin(params.publicUrl)) return "";

  const launchId = params.launchEnvironment === "trial" ? `${params.appId}_trial` : params.appId;
  const search = new URLSearchParams({ scene: params.ticket }).toString();
  const link = `xhsdiscover://miniapp/${launchId}/pages/publish/index?${search}`;
  if (params.launchEnvironment === "trial") {
    const wrapper = new URLSearchParams({ link, fullscreen: "true" }).toString();
    return `https://www.xiaohongshu.com/miniapp/status?${wrapper}`;
  }
  return link;
}

export function randomToken32(): string {
  return randomBytes(24).toString("base64url");
}

export function sha256Hex(value: string | Buffer): string {
  return createHash("sha256").update(value).digest("hex");
}

export function equalSecret(a: string, b: string): boolean {
  if (!a || !b) return false;
  const da = createHash("sha256").update(a).digest();
  const dbHash = createHash("sha256").update(b).digest();
  return timingSafeEqual(da, dbHash);
}

export function signMediaKey(
  signingKey: string,
  sessionId: string,
  assetId: string,
  expiresAtIso: string,
  fingerprint: string,
): string {
  return createHmac("sha256", signingKey)
    .update(`read-only-media\n${sessionId}\n${assetId}\n${expiresAtIso}\n${fingerprint}`)
    .digest("base64url");
}

function parsePngDimensions(bytes: Buffer): { width: number; height: number } | null {
  if (bytes.length < 24) return null;
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (!bytes.subarray(0, 8).equals(sig)) return null;
  if (bytes.toString("ascii", 12, 16) !== "IHDR") return null;
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  if (!width || !height) return null;
  return { width, height };
}

function parseJpegDimensions(bytes: Buffer): { width: number; height: number } | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) return null;
  let offset = 2;
  while (offset + 4 < bytes.length) {
    if (bytes[offset] !== 0xff) break;
    const marker = bytes[offset + 1]!;
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2;
      continue;
    }
    if (marker === 0xd9 || marker === 0xda) break;
    const segmentLen = bytes.readUInt16BE(offset + 2);
    if (segmentLen < 2 || offset + 2 + segmentLen > bytes.length) break;
    const isSof = (marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7)
      || (marker >= 0xc9 && marker <= 0xcb) || (marker >= 0xcd && marker <= 0xcf);
    if (isSof && segmentLen >= 7) {
      const height = bytes.readUInt16BE(offset + 5);
      const width = bytes.readUInt16BE(offset + 7);
      if (width > 0 && height > 0) return { width, height };
    }
    offset += 2 + segmentLen;
  }
  return { width: 0, height: 0 };
}

export function computeSnapshotFingerprint(snapshot: Omit<HandoffSnapshot, "fingerprint">): string {
  const canonical: Omit<HandoffSnapshot, "fingerprint"> = {
    publicationId: snapshot.publicationId,
    revision: snapshot.revision,
    title: snapshot.title,
    body: snapshot.body,
    topics: [...snapshot.topics],
    media: snapshot.media.map((item) => ({ ...item, previewUrl: "" })),
  };
  return sha256Hex(JSON.stringify(canonical));
}

export async function buildFinalizationSnapshotWithFiles(final: Finalization): Promise<{
  snapshot: HandoffSnapshot;
  files: Array<{ assetId: string; mime: string; bytes: Buffer }>;
}> {
  if (final.publishedAt) {
    throw new ApiError(409, "HANDOFF_INELIGIBLE", "该定稿已标记为已发布，无需再创建扫码交接");
  }
  const title = final.title.trim();
  const body = final.body.trim();
  const titleCount = Array.from(title).length;
  const bodyCount = Array.from(body).length;
  if (!titleCount || titleCount > 20) {
    throw new ApiError(409, "HANDOFF_INELIGIBLE", "小红书扫码发布要求标题为 1–20 字");
  }
  if (!bodyCount || bodyCount > 1000) {
    throw new ApiError(409, "HANDOFF_INELIGIBLE", "小红书扫码发布要求正文为 1–1000 字");
  }

  const topics: string[] = [];
  for (const rawTag of final.tags) {
    const clean = rawTag.replace(/^[#＃\s]+/, "").trim();
    if (!clean || Array.from(clean).length > 100 || /[,\r\n]/.test(clean)) {
      throw new ApiError(409, "HANDOFF_INELIGIBLE", "话题标签包含不支持的字符或超长内容");
    }
    topics.push(clean);
  }
  if (topics.length > 20) {
    throw new ApiError(409, "HANDOFF_INELIGIBLE", "话题标签最多支持 20 个");
  }

  const isVideo = Boolean(final.videoId);
  const mediaIds = isVideo ? [final.videoId!] : orderedImages(final);
  if (!mediaIds.length) {
    throw new ApiError(409, "HANDOFF_INELIGIBLE", "扫码发布至少需要一张 PNG/JPEG 配图或一个 MP4 视频");
  }
  if (!isVideo && mediaIds.length > 18) {
    throw new ApiError(409, "HANDOFF_INELIGIBLE", "图文笔记最多支持 18 张图片");
  }

  const rows = await db.media.findMany({
    where: { draftId: final.draftId, id: { in: mediaIds } },
  });

  const media: HandoffMediaItem[] = [];
  const files: Array<{ assetId: string; mime: string; bytes: Buffer }> = [];
  for (const id of mediaIds) {
    const row = rows.find((item) => item.id === id);
    if (!row) {
      throw new ApiError(409, "HANDOFF_MEDIA_MISSING", "手机发布素材未就绪或已被移除");
    }
    if (!SAFE_ID_RE.test(id)) {
      throw new ApiError(409, "HANDOFF_INELIGIBLE", "素材标识格式无效");
    }
    const bytes = await mediaBytes(row.objectKey).catch(() => null);
    if (!bytes || !bytes.length) {
      throw new ApiError(409, "HANDOFF_MEDIA_MISSING", "无法读取手机发布素材文件");
    }
    if (isVideo) {
      if (row.mime !== "video/mp4" || bytes.length > HANDOFF_VIDEO_LIMIT || bytes.length < 12 || bytes.toString("ascii", 4, 8) !== "ftyp") {
        throw new ApiError(409, "HANDOFF_INELIGIBLE", "手机视频发布仅支持不超过 1 GiB 的 MP4 视频");
      }
      media.push({
        assetId: id,
        kind: "video",
        mime: "video/mp4",
        sha256: sha256Hex(bytes),
        previewUrl: "",
        width: 0,
        height: 0,
        duration: 0,
        size: bytes.length,
      });
      files.push({ assetId: id, mime: "video/mp4", bytes });
    } else {
      if (bytes.length > HANDOFF_IMAGE_LIMIT) {
        throw new ApiError(409, "HANDOFF_INELIGIBLE", "手机图文发布要求单张图片不超过 20 MiB");
      }
      const pngDims = row.mime === "image/png" ? parsePngDimensions(bytes) : null;
      const jpegDims = row.mime === "image/jpeg" ? parseJpegDimensions(bytes) : null;
      const dims = pngDims ?? jpegDims;
      if (!dims) {
        throw new ApiError(409, "HANDOFF_INELIGIBLE", "手机图文发布目前仅支持有效的 JPEG 或 PNG 图片");
      }
      media.push({
        assetId: id,
        kind: "image",
        mime: row.mime,
        sha256: sha256Hex(bytes),
        previewUrl: "",
        width: dims.width,
        height: dims.height,
        duration: 0,
        size: bytes.length,
      });
      files.push({ assetId: id, mime: row.mime, bytes });
    }
  }

  const baseSnapshot: Omit<HandoffSnapshot, "fingerprint"> = {
    publicationId: final.id,
    revision: final.revision,
    title,
    body,
    topics,
    media,
  };
  return {
    snapshot: {
      ...baseSnapshot,
      fingerprint: computeSnapshotFingerprint(baseSnapshot),
    },
    files,
  };
}

export async function buildFinalizationSnapshot(final: Finalization): Promise<HandoffSnapshot> {
  return (await buildFinalizationSnapshotWithFiles(final)).snapshot;
}

export function effectiveHandoffState(record: Pick<MobileHandoff, "state" | "expiresAt">, now = new Date()): HandoffState {
  if (record.state === "cancelled" || record.state === "expired") return record.state;
  if (record.expiresAt.getTime() <= now.getTime()) return "expired";
  if (record.state === "created" || record.state === "scanned" || record.state === "claimed" || record.state === "editor_opened") {
    return record.state;
  }
  return "expired";
}

export function isActiveHandoff(record: Pick<MobileHandoff, "state" | "expiresAt">, now = new Date()): boolean {
  const state = effectiveHandoffState(record, now);
  return state !== "cancelled" && state !== "expired";
}

export function exposeHandoffSession(
  record: MobileHandoff,
  publicUrl: string,
  signingKey: string,
  now = new Date(),
): HandoffSessionView {
  const state = effectiveHandoffState(record, now);
  const rawSnapshot = record.snapshot as HandoffSnapshot;
  const expiresIso = record.expiresAt.toISOString();
  const events = Array.isArray(record.events) ? (record.events as HandoffEvent[]) : [];
  const nextEvents = state === "expired" && record.state !== "expired"
    ? [...events, { state: "expired" as const, at: expiresIso }]
    : events;

  const exposedMedia = (rawSnapshot.media ?? []).map((item) => ({
    ...item,
    previewUrl: publicUrl && signingKey
      ? `${publicUrl.replace(/\/$/, "")}/v1/handoff/media/${record.id}/${item.assetId}?key=${signMediaKey(signingKey, record.id, item.assetId, expiresIso, rawSnapshot.fingerprint)}`
      : "",
  }));

  return {
    id: record.id,
    finalizationId: record.finalizationId,
    state,
    expiresAt: expiresIso,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
    snapshot: {
      ...rawSnapshot,
      media: exposedMedia,
    },
    events: nextEvents,
  };
}

export function computeNextTransition(
  record: Pick<MobileHandoff, "state" | "expiresAt" | "events">,
  target: "scanned" | "claimed" | "editor_opened" | "cancelled",
  now = new Date(),
): { state: HandoffState; events: HandoffEvent[]; changed: boolean } {
  const currentState = effectiveHandoffState(record, now);
  const baseEvents = Array.isArray(record.events) ? [...(record.events as HandoffEvent[])] : [];
  if (currentState === "expired") {
    throw new ApiError(410, "HANDOFF_EXPIRED", "二维码交接会话已过期，请在桌面端重新生成");
  }
  if (target === "cancelled") {
    if (currentState === "cancelled") {
      return { state: "cancelled", events: baseEvents, changed: false };
    }
    return {
      state: "cancelled",
      events: [...baseEvents, { state: "cancelled", at: now.toISOString() }],
      changed: true,
    };
  }
  if (currentState === "cancelled") {
    throw new ApiError(410, "HANDOFF_CANCELLED", "二维码交接会话已撤销");
  }
  const currentRank = RANK[currentState];
  const nextRank = RANK[target];
  if (currentRank === undefined || nextRank === undefined || nextRank === 0 || nextRank > currentRank + 1) {
    throw new ApiError(409, "HANDOFF_INVALID_TRANSITION", "请按扫码、接收资源、打开编辑器的顺序推进交接状态");
  }
  if (nextRank <= currentRank) {
    return { state: currentState, events: baseEvents, changed: false };
  }
  return {
    state: target,
    events: [...baseEvents, { state: target, at: now.toISOString() }],
    changed: true,
  };
}

export async function cancelActiveHandoffRemoteIfNeeded(
  ownerId: string,
  finalizationId: string,
  now = new Date(),
): Promise<void> {
  const relay = getRelayStatus();
  if (!relay.enabled) return;
  const existing = await db.mobileHandoff.findFirst({ where: { finalizationId, ownerId } });
  if (!existing || !isActiveHandoff(existing, now)) return;
  const remote = await cancelRelaySession(existing.id);
  if (remote.state !== "cancelled" && remote.state !== "expired") {
    throw new ApiError(502, "HANDOFF_RELAY_REJECTED", "旧二维码撤销未确认，尚未更改发布状态，请稍后重试");
  }
}

export async function cancelActiveHandoffForFinalization(
  tx: Prisma.TransactionClient,
  finalizationId: string,
  now = new Date(),
): Promise<void> {
  const existing = await tx.mobileHandoff.findUnique({ where: { finalizationId } });
  if (!existing || !isActiveHandoff(existing, now)) return;
  const next = computeNextTransition(existing, "cancelled", now);
  if (!next.changed) return;
  await tx.mobileHandoff.update({
    where: { id: existing.id },
    data: { state: next.state, events: next.events as Prisma.InputJsonValue },
  });
}
