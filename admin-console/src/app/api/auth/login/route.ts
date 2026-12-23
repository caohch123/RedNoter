import "server-only";
import { NextResponse } from "next/server";
import { clearSessionCookie } from "@/lib/admin-session";
import { creationBase, upstreamUnavailable } from "@/lib/upstream";

export const runtime = "nodejs";

type UpstreamUser = {
  id?: string;
  username?: string;
  role?: string;
  status?: string;
  createdAt?: string;
  lastLoginAt?: string | null;
};

const json = (status: number, code: string, message: string, headers: Record<string, string> = {}) =>
  NextResponse.json({ code, message }, { status, headers: { "cache-control": "no-store", ...headers } });

/**
 * POST /api/auth/login
 * 账号密码交给服务端的运营管理员登录接口（/v1/auth/admin-login）校验，
 * 它签发的 zx_session 原样透传给浏览器，后台自己不再另签一套会话。
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { username?: unknown; password?: unknown } | null;
  const username = typeof body?.username === "string" ? body.username.trim() : "";
  const password = typeof body?.password === "string" ? body.password : "";

  if (!username || !password) return json(400, "VALIDATION_ERROR", "请输入用户名和密码");

  const res = await fetch(`${creationBase}/v1/auth/admin-login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username, password }),
    cache: "no-store",
  }).catch(() => null);
  if (!res) return upstreamUnavailable();

  const payload = (await res.json().catch(() => null)) as
    | { user?: UpstreamUser; code?: string; message?: string }
    | null;

  if (!res.ok) {
    if (res.status === 401) return json(401, "INVALID_CREDENTIALS", "用户名或密码错误");
    if (res.status === 403) {
      const disabled = payload?.code === "ACCOUNT_DISABLED";
      return json(403, disabled ? "ACCOUNT_DISABLED" : "FORBIDDEN",
        payload?.message ?? (disabled ? "这个账号已被停用，请联系管理员" : "这个账号没有后台权限，请使用管理员账号登录"));
    }
    return json(res.status, payload?.code ?? "UNKNOWN", payload?.message ?? "登录失败，请稍后再试");
  }

  const user = payload?.user;
  if (!user?.id) return json(502, "UPSTREAM_UNAVAILABLE", "服务暂时不可用，请稍后重试。");
  if (user.role !== "admin") {
    return json(403, "FORBIDDEN", "这个账号没有后台权限，请使用管理员账号登录");
  }
  if (user.status === "disabled") {
    return json(403, "ACCOUNT_DISABLED", "这个账号已被停用，请联系管理员");
  }

  const response = NextResponse.json(
    {
      user: {
        id: user.id,
        username: user.username ?? username,
        role: "admin",
        status: "active",
        createdAt: user.createdAt ?? new Date().toISOString(),
        lastLoginAt: user.lastLoginAt ?? null,
      },
    },
    { status: 200, headers: { "cache-control": "no-store" } },
  );
  for (const value of res.headers.getSetCookie()) response.headers.append("set-cookie", value);
  return response;
}

/** DELETE /api/auth/login：退出登录，让服务端销毁会话并清掉 cookie */
export async function DELETE(request: Request) {
  const res = await fetch(`${creationBase}/v1/auth/logout`, {
    method: "POST",
    headers: { cookie: request.headers.get("cookie") ?? "" },
    cache: "no-store",
  }).catch(() => null);

  const response = NextResponse.json({ ok: true }, { status: 200, headers: { "cache-control": "no-store" } });
  if (res) for (const value of res.headers.getSetCookie()) response.headers.append("set-cookie", value);
  response.headers.append("set-cookie", clearSessionCookie());
  return response;
}