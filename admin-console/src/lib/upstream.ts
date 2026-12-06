import "server-only";
import { NextResponse } from "next/server";

/**
 * 原项目（web）的接口地址。登录、会话、注册用户都以它为准，
 * 后台只做转发，不碰那边的用户库。
 */
const BASE = (process.env.ADMIN_UPSTREAM ?? "http://127.0.0.1:3000").replace(/\/$/, "");

export const upstreamBase = BASE;

async function fetchUpstream(path: string, init: RequestInit = {}) {
  try {
    return await fetch(`${BASE}${path}`, { ...init, cache: "no-store" });
  } catch {
    return null;
  }
}

/** 原项目没启动时统一的 502 */
export function upstreamUnavailable() {
  return NextResponse.json(
    { code: "UPSTREAM_UNAVAILABLE", message: "原项目接口不可用，请先启动 3000 服务" },
    { status: 502 },
  );
}

/**
 * 把请求原样转给原项目，回包原样带回浏览器。
 * Set-Cookie 必须手动透传，否则登录后浏览器拿不到会话 cookie。
 */
export async function forward(request: Request, path: string) {
  const cookie = request.headers.get("cookie") ?? "";
  const contentType = request.headers.get("content-type") ?? "application/json";
  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  const body = hasBody ? await request.text() : undefined;

  const res = await fetchUpstream(path, {
    method: request.method,
    headers: { cookie, "content-type": contentType },
    body: body || undefined,
  });
  if (!res) return upstreamUnavailable();

  const text = await res.text();
  const response = new NextResponse(text || null, {
    status: res.status,
    headers: {
      "content-type": res.headers.get("content-type") ?? "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
  for (const value of res.headers.getSetCookie()) response.headers.append("set-cookie", value);
  return response;
}
