import "server-only";
import { NextResponse } from "next/server";
import { isAdminName } from "@/lib/admin-access";
import { readSessionUserId, clearSessionCookie } from "@/lib/admin-session";
import { findUserById } from "@/lib/users-store";
import { forward } from "@/lib/upstream";

export const runtime = "nodejs";

/**
 * GET /api/auth/me
 *
 * 1. 后台自己的会话 cookie 有效 → 本地用户库里查这个 id，仍然在岗且是管理员才算登录；
 * 2. 否则看原项目（web）的 cookie，兼容老账号。
 */
export async function GET(request: Request) {
  const userId = readSessionUserId(request);

  if (userId) {
    const user = await findUserById(userId);
    if (!user) {
      return NextResponse.json(
        { code: "UNAUTHORIZED", message: "登录已失效，请重新登录" },
        { status: 401, headers: { "set-cookie": clearSessionCookie(), "cache-control": "no-store" } },
      );
    }
    if (user.status !== "active") {
      return NextResponse.json(
        { code: "ACCOUNT_DISABLED", message: "这个账号已被停用" },
        { status: 403, headers: { "set-cookie": clearSessionCookie(), "cache-control": "no-store" } },
      );
    }
    if (user.role !== "admin") {
      return NextResponse.json(
        { code: "UNAUTHORIZED", message: "这个账号没有后台权限，请使用管理员账号登录" },
        { status: 401, headers: { "cache-control": "no-store" } },
      );
    }
    return NextResponse.json(
      {
        user: {
          id: user.id,
          username: user.username,
          displayName: user.displayName,
          role: user.role,
          status: user.status,
          createdAt: user.createdAt,
          lastLoginAt: user.lastLoginAt,
        },
      },
      { status: 200, headers: { "cache-control": "no-store" } },
    );
  }

  const response = await forward(request, "/api/auth/me");
  if (!response.ok) return response;

  const payload = (await response.clone().json().catch(() => null)) as { user?: { username?: string } } | null;
  if (!isAdminName(payload?.user?.username)) {
    return NextResponse.json(
      { code: "UNAUTHORIZED", message: "这个账号没有后台权限，请使用管理员账号登录" },
      { status: 401, headers: { "cache-control": "no-store" } },
    );
  }
  return response;
}
