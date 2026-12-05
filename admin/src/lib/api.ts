import type { SiteContent, SiteSection, UploadResult } from "@site/types";

/**
 * 后台页面调用的接口。都走后台自己的同源 /api：
 * - 没配后端时，命中 src/app/api 下的 mock 接口；
 * - 配了 API_PROXY_TARGET 后，next.config.ts 会把 /api/* 转发给后端，前端代码不用改。
 */

export type ApiErrorCode =
  | "VALIDATION_ERROR" // 400 字段不合法
  | "INVALID_CREDENTIALS" // 401 用户名或密码错误
  | "UNAUTHORIZED" // 401 未登录或登录已失效
  | "NOT_FOUND" // 404 要操作的数据不存在
  | "PAYLOAD_TOO_LARGE" // 413 上传的文件太大
  | "UNSUPPORTED_MEDIA" // 415 上传的文件格式不支持
  | "NETWORK_ERROR" // 前端自用：请求没发出去
  | "UNKNOWN";

export type AdminSession = { admin: { username: string } };

/** 保存一个板块的返回值：siteRefreshed 表示有没有通知到官网立即刷新 */
export type SaveResult<S extends SiteSection> = { value: SiteContent[S]; siteRefreshed: boolean };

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

async function request<T>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  const hasBody = options.body !== undefined;
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method: options.method ?? "GET",
      credentials: "include",
      headers: hasBody ? { "Content-Type": "application/json" } : undefined,
      body: hasBody ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new ApiError("NETWORK_ERROR", "网络连接失败，请稍后再试", 0);
  }
  if (res.status === 204) return undefined as T;
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const err = data as { code?: ApiErrorCode; message?: string } | null;
    throw new ApiError(err?.code ?? "UNKNOWN", err?.message ?? "服务开小差了，请稍后再试", res.status);
  }
  return data as T;
}

export const adminApi = {
  login: (body: { username: string; password: string }) =>
    request<AdminSession>("/admin/login", { method: "POST", body }),
  me: () => request<AdminSession>("/admin/me"),
  logout: () => request<void>("/admin/logout", { method: "POST" }),
  siteContent: () => request<SiteContent>("/site/content"),
  saveSection: <S extends SiteSection>(section: S, value: SiteContent[S]) =>
    request<SaveResult<S>>(`/admin/site/${section}`, { method: "PUT", body: value }),
};

/**
 * 上传一张图片到 POST /admin/uploads。
 * 用 XMLHttpRequest 而不是 fetch，是为了拿到上传进度，网速慢时能看到百分比。
 */
export function uploadFile(file: Blob, filename: string, onProgress?: (ratio: number) => void): Promise<UploadResult> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/admin/uploads");
    xhr.withCredentials = true;
    xhr.responseType = "json";
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress?.(e.loaded / e.total);
    };
    xhr.onload = () => {
      const data = xhr.response as (UploadResult & { code?: ApiErrorCode; message?: string }) | null;
      if (xhr.status >= 200 && xhr.status < 300 && data?.url) return resolve(data);
      reject(new ApiError(data?.code ?? "UNKNOWN", data?.message ?? "上传失败，请稍后再试", xhr.status));
    };
    xhr.onerror = () => reject(new ApiError("NETWORK_ERROR", "网络连接失败，请稍后再试", 0));
    const form = new FormData();
    form.append("file", file, filename);
    xhr.send(form);
  });
}

/** 登录后跳回的地址只允许站内路径，防止开放重定向 */
export function safeNextPath(next: string | null, fallback = "/") {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.includes("\\")) return fallback;
  return next;
}
