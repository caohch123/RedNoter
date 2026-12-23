import { request } from "./client";
import type { DirectoryUser, UserRole } from "./types";

/**
 * 账号目录。数据只有官网用户接口一份（GET/PATCH /api/admin/users），
 * 后台不存账号：管理员角色变更直接写回同一个用户库。
 */
export const directoryApi = {
  list: async () => (await request<{ users: DirectoryUser[] }>("/admin/directory")).users,

  setRole: async (id: string, role: UserRole) =>
    (await request<{ user: DirectoryUser }>("/admin/directory", { method: "PATCH", body: { id, role } })).user,

  create: async (input: { username: string; password: string }) =>
    (await request<{ user: DirectoryUser }>("/admin/users", { method: "POST", body: input })).user,
};
