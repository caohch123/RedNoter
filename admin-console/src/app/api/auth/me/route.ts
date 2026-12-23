import "server-only";
import { NextResponse } from "next/server";
import { clearSessionCookie } from "@/lib/admin-session";
import { creationBase } from "@/lib/upstream";

export const runtime = "nodejs";

const json = (status: number, code: string, message: string, headers: Record<string, string> = {}) =>
  NextResponse.json({ code, message }, { status, headers: { "cache-control": "no-store", ...headers } });

/**
 * GET /api/auth/me
 * 当前会话是不是有效管理员，由服务端 /v1/auth/admin-me 判定，后台不自己判断角色。
 */
export async function GET(request: Request) {
  const cookie = request.headers.get("cookie") ?? "";
  const res = await fetch(`${creationBase}/v1/auth/admin-me`, {
    headers: cookie ? { cookie } : {},
    cache: "no-store",
  }).catch(() => null);

  if (!res) return json(502, "UPSTREAM_UNAVAILABLE", "服务暂时不可用，请稍后重试。");
  if (res.status === 401) {
    return json(401, "UNAUTHORIZED", "登录已失效，请重新登录", { "set-cookie": clearSessionCookie() });
  }
  if (res.status === 403) {
    return json(403, "FORBIDDEN", "这个账号没有后台权限，请使用管理员账号登录", { "set-cookie": clearSessionCookie() });
  }
  if (!res.ok) return json(502, "UPSTREAM_UNAVAILABLE", "服务暂时不可用，请稍后重试。");

  const body = (await res.json().catch(() => null)) as { user?: Record<string, unknown> } | null;
  if (!body?.user) return json(502, "UPSTREAM_UNAVAILABLE", "服务暂时不可用，请稍后重试。");
  return NextResponse.json({ user: body.user }, { status: 200, headers: { "cache-control": "no-store" } });
}