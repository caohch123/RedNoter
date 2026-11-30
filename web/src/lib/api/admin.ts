import { ApiError, request } from "./client";
import type { AdminUser, ApiErrorBody, UserStatus } from "./types";
import type { SiteContent, SiteSection, UploadResult } from "@/lib/site/types";

/** 后台用到的接口，路径和登录模块一样不带 /api 前缀 */
export const adminApi = {
  users: () => request<{ users: AdminUser[] }>("/admin/users"),
  setUserStatus: (id: string, status: UserStatus) =>
    request<{ user: AdminUser }>(`/admin/users/${encodeURIComponent(id)}`, { method: "PATCH", body: { status } }),
  deleteUser: (id: string) => request<void>(`/admin/users/${encodeURIComponent(id)}`, { method: "DELETE" }),
  siteContent: () => request<SiteContent>("/site/content"),
  saveSection: <S extends SiteSection>(section: S, value: SiteContent[S]) =>
    request<Pick<SiteContent, S>>(`/admin/site/${section}`, { method: "PUT", body: value }),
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
      const data = xhr.response as (UploadResult & Partial<ApiErrorBody>) | null;
      if (xhr.status >= 200 && xhr.status < 300 && data?.url) return resolve(data);
      reject(new ApiError(data?.code ?? "UNKNOWN", data?.message ?? "上传失败，请稍后再试", xhr.status));
    };
    xhr.onerror = () => reject(new ApiError("NETWORK_ERROR", "网络连接失败，请稍后再试", 0));
    const form = new FormData();
    form.append("file", file, filename);
    xhr.send(form);
  });
}
