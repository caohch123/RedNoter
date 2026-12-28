import { env } from "./config.js";

export const runnerUrl = (path: string) => `${env.piRunnerUrl}${path}`;
const headers = () => ({ "content-type": "application/json", "x-pi-runner-token": env.piRunnerToken });

export class RunnerError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) { super(message); }
}

export async function callRunner<T>(path: string, init?: { method?: string; body?: unknown; signal?: AbortSignal }): Promise<T> {
  let response: Response;
  try {
    response = await fetch(runnerUrl(path), {
      method: init?.method ?? "POST",
      headers: headers(),
      body: init?.body === undefined ? undefined : JSON.stringify(init.body),
      signal: init?.signal,
    });
  } catch {
    throw new RunnerError(503, "PI_RUNNER_UNAVAILABLE", "Pi 运行器暂时不可用，请稍后重试");
  }
  const data = await response.json().catch(() => null) as { message?: string; code?: string } | null;
  if (!response.ok) throw new RunnerError(response.status, data?.code ?? "PI_RUNNER_ERROR", data?.message ?? "Pi 运行器返回错误");
  return data as T;
}

export async function syncFileToPiWorkspace(draftId: string, ownerId: string, path: string, bytes: Buffer): Promise<{
  piSynced: boolean;
  piPath?: string;
  piNotice?: string;
}> {
  if (!env.piRunnerToken) {
    return { piSynced: false, piNotice: "已保存到草稿工作区（Pi 运行器未配置同步令牌）" };
  }
  try {
    await callRunner(`/drafts/${draftId}/files`, {
      body: {
        ownerId,
        conflict: "overwrite",
        files: [{ path, body: bytes.toString("base64") }],
        emptyDirs: [],
      },
    });
    return { piSynced: true, piPath: path };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Pi 工作区暂未同步";
    return { piSynced: false, piNotice: `已保存到草稿工作区，但暂未同步到 Pi 工作区：${message}` };
  }
}
