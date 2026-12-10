import { request } from "./client";
import type { AdminUser, UserRole, UserStatus } from "./types";

/** 工作台统一账号管理。写操作完成后由调用方刷新列表。 */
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
