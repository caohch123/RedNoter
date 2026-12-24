import "server-only";
import { NextResponse } from "next/server";
import type { AdminUser } from "./api/types";
import { creationBase } from "./upstream";

/**
 * 后台管理员判定：把浏览器带来的会话 cookie 交给服务端的 /v1/auth/admin-me，
 * 由服务端确认这是不是一名有效管理员。后台不存账号，也不自己判定角色。
 */

export type AdminGuardResult = { admin: AdminUser } | { response: NextResponse };

const json = (status: number, code: string, message: string) =>
  NextResponse.json({ code, message }, { status, headers: { "cache-control": "no-store" } });

export async function requireAdmin(request: Request): Promise<AdminGuardResult> {
  const cookie = request.headers.get("cookie") ?? "";
  const res = await fetch(`${creationBase}/v1/auth/admin-me`, {
    headers: cookie ? { cookie } : {},
    cache: "no-store",
  }).catch(() => null);

  if (!res) return { response: json(502, "UPSTREAM_UNAVAILABLE", "服务暂时不可用，请稍后重试。") };
  if (res.status === 401) return { response: json(401, "UNAUTHORIZED", "登录已失效，请重新登录") };
  if (res.status === 403) {
    return { response: json(403, "FORBIDDEN", "这个账号没有后台权限，请使用管理员账号登录") };
  }
  if (!res.ok) return { response: json(502, "UPSTREAM_UNAVAILABLE", "服务暂时不可用，请稍后重试。") };

  const body = (await res.json().catch(() => null)) as
    | { user?: { id?: string; username?: string; displayName?: string | null; createdAt?: string; lastLoginAt?: string | null } }
    | null;
  const user = body?.user;
  if (!user?.id) return { response: json(502, "UPSTREAM_UNAVAILABLE", "服务暂时不可用，请稍后重试。") };

  return {
    admin: {
      id: user.id,
      username: user.username ?? "",
      displayName: user.displayName ?? null,
      role: "admin",
      status: "active",
      createdAt: user.createdAt ?? new Date().toISOString(),
      lastLoginAt: user.lastLoginAt ?? null,
    },
  };
}