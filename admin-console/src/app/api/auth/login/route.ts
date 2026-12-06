import "server-only";
import { NextRequest, NextResponse } from "next/server";
import { isAdminName } from "@/lib/admin-access";
import { sessionCookie, clearSessionCookie } from "@/lib/admin-session";
import { authenticate, touchLogin } from "@/lib/users-store";
import { forward } from "@/lib/upstream";

export const runtime = "nodejs";

/**
 * POST /api/auth/login
 *
 * 先查后台自己的本地用户库（第一次运行会自动创建初始管理员），
 * 密码对了且是管理员才签发后台会话；
 * 本地库里没有这个账号时，再交给原项目（web）校验，兼容老账号。
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { username?: unknown; password?: unknown } | null;
  const username = typeof body?.username === "string" ? body.username.trim() : "";
  const password = typeof body?.password === "string" ? body.password : "";

  if (!username || !password) {
    return NextResponse.json(
      { code: "VALIDATION_ERROR", message: "请输入用户名和密码" },
      { status: 400, headers: { "cache-control": "no-store" } },
    );
  }

  const account = await authenticate(username, password);

  if ("user" in account) {
    const user = account.user;
    if (user.role !== "admin") {
      return NextResponse.json(
        { code: "FORBIDDEN", message: "这个账号没有后台权限，请使用管理员账号登录" },
        { status: 403, headers: { "cache-control": "no-store" } },
      );
    }
    await touchLogin(user.id);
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
      { status: 200, headers: { "set-cookie": sessionCookie(user.id), "cache-control": "no-store" } },
    );
  }

  if (account.failure === "ACCOUNT_DISABLED") {
    return NextResponse.json(
      { code: "ACCOUNT_DISABLED", message: "这个账号已被停用，请联系管理员" },
      { status: 403, headers: { "cache-control": "no-store" } },
    );
  }

  return legacyLogin(request, username, password);
}

/** 本地库里没有的账号：密码交给原项目校验，只放行 ADMIN_USERNAMES 名单里的人 */
async function legacyLogin(request: Request, username: string, password: string) {
  const replay = new NextRequest(request.url, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: request.headers.get("cookie") ?? "" },
    body: JSON.stringify({ username, password }),
  });

  const response = await forward(replay, "/api/auth/login");
  if (!response.ok) return response;

  const payload = (await response.clone().json().catch(() => null)) as { user?: { username?: string } } | null;
  if (!isAdminName(payload?.user?.username)) {
    // 不把原项目的 Set-Cookie 带回浏览器，普通账号不会在后台留下会话
    return NextResponse.json(
      { code: "FORBIDDEN", message: "这个账号没有后台权限，请使用管理员账号登录" },
      { status: 403, headers: { "cache-control": "no-store" } },
    );
  }
  return response;
}

/** DELETE /api/auth/login：退出登录，清掉后台自己的会话 cookie */
export async function DELETE() {
  return NextResponse.json(
    { ok: true },
    { status: 200, headers: { "set-cookie": clearSessionCookie(), "cache-control": "no-store" } },
  );
}
