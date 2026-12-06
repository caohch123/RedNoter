import type { ApiErrorBody, ApiErrorCode } from "./types";

/**
 * 所有请求都走同源的 /api 前缀，路径就是原项目里的真实路径，不做改写。
 * - /api/auth/*、/api/admin/users 由 src/app/api 下的路由转发给原项目（ADMIN_UPSTREAM）；
 * - /api/v1/creation/* 由 next.config 的 rewrite 转发给创作服务（CREATION_API_TARGET）。
 * cookie 始终是同源的，前端不用关心后端在哪。
 */
const API_BASE = "/api";

export class ApiError extends Error {
  constructor(
    public code: ApiErrorCode,
    message: string,
    public status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export async function request<T>(
  path: string,
  options: { method?: string; body?: unknown; signal?: AbortSignal } = {},
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method: options.method ?? "GET",
      credentials: "include",
      signal: options.signal,
      headers: options.body === undefined ? undefined : { "Content-Type": "application/json" },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
  } catch {
    throw new ApiError("NETWORK_ERROR", "网络连接失败，请稍后再试", 0);
  }

  if (res.status === 204) return undefined as T;

  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const err = data as Partial<ApiErrorBody> | null;
    throw new ApiError(err?.code ?? "UNKNOWN", err?.message ?? "服务开小差了，请稍后再试", res.status);
  }
  return data as T;
}
