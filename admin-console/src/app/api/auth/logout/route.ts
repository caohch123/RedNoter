import "server-only";
import { NextResponse } from "next/server";
import { clearSessionCookie } from "@/lib/admin-session";
import { creationBase } from "@/lib/upstream";

export const runtime = "nodejs";

/**
 * POST /api/auth/logout
 * 通知服务端注销会话（销毁 zx_session），并清掉遗留的后台会话 cookie。
 */
export async function POST(request: Request) {
  const upstream = await fetch(`${creationBase}/v1/auth/logout`, {
    method: "POST",
    headers: { cookie: request.headers.get("cookie") ?? "" },
    cache: "no-store",
  }).catch(() => null);

  const response = NextResponse.json({ ok: true });
  response.headers.append("set-cookie", clearSessionCookie());
  if (upstream) {
    for (const value of upstream.headers.getSetCookie()) response.headers.append("set-cookie", value);
  }
  return response;
}