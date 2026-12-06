import "server-only";
import { NextResponse } from "next/server";
import { clearSessionCookie } from "@/lib/admin-session";
import { forward } from "@/lib/upstream";

export const runtime = "nodejs";

/**
 * POST /api/auth/logout
 * 清掉后台自己的会话；同时顺手通知原项目注销，把 web 的 cookie 也带走（失败不影响退出）。
 */
export async function POST(request: Request) {
  const upstream = await forward(request, "/api/auth/logout").catch(() => null);

  const response = NextResponse.json({ ok: true });
  response.headers.append("set-cookie", clearSessionCookie());
  if (upstream?.ok) {
    for (const value of upstream.headers.getSetCookie()) response.headers.append("set-cookie", value);
  }
  return response;
}
