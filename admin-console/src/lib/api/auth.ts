import { request } from "./client";
import type { AuthResponse, Credentials } from "./types";

/** 登录态沿用原项目的账号体系，后端是同一个会话 cookie */
export const authApi = {
  login: (body: Credentials) => request<AuthResponse>("/auth/login", { method: "POST", body }),
  me: () => request<AuthResponse>("/auth/me"),
  logout: () => request<void>("/auth/logout", { method: "POST" }),
};
