import { request } from "./client";
import type { AdminUser } from "./types";

/**
 * 注册用户列表：对应原项目（web）的 GET /api/admin/users。
 * admin 下的 route 只做转发，前端拿到的就是原接口的响应体。
 */
export const adminApi = {
  users: async () => (await request<{ users: AdminUser[] }>("/admin/users")).users,
};
