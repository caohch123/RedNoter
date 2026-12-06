import { request } from "./client";
import type { AdminUser, UserRole, UserStatus } from "./types";

/**
 * 后台本地用户库（admin-console/.data/users.json）。
 * 数据量小，列表一次取全量；写操作后调用方重新拉一次列表即可。
 * 上线换成真实用户库时，改 src/app/api/admin/users/route.ts 即可，这里不用动。
 */
export const adminApi = {
  users: async () => (await request<{ users: AdminUser[] }>("/admin/users")).users,

  createUser: async (body: {
    username: string;
    password: string;
    role?: UserRole;
    displayName?: string;
  }) => (await request<{ user: AdminUser }>("/admin/users", { method: "POST", body })).user,

  updateUser: async (body: {
    id: string;
    status?: UserStatus;
    role?: UserRole;
    displayName?: string | null;
    password?: string;
  }) => (await request<{ user: AdminUser }>("/admin/users", { method: "PATCH", body })).user,

  deleteUser: (id: string) =>
    request<void>(`/admin/users?id=${encodeURIComponent(id)}`, { method: "DELETE" }),
};
