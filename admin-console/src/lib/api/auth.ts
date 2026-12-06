import { request } from "./client";
import type { AuthResponse, Credentials } from "./types";

/** 后台自己的账号体系：账号在本地用户库，会话是后台自己签发的 cookie */
export const authApi = {
  login: (body: Credentials) => request<AuthResponse>("/auth/login", { method: "POST", body }),
  me: () => request<AuthResponse>("/auth/me"),
  logout: () => request<void>("/auth/logout", { method: "POST" }),
};
