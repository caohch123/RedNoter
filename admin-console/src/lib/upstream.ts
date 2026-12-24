import "server-only";
import { NextResponse } from "next/server";

/**
 * 账号与创作服务都挂在 3002（Fastify）上：
 * 登录、会话、用户目录走 /v1/auth/* 与 /v1/operations/*，模型配置走 /v1/creation/*。
 * 后台只做转发，账号与数据都只有服务端一份。
 */
const BASE = (process.env.ADMIN_UPSTREAM ?? "http://127.0.0.1:3000").replace(/\/$/, "");
const CREATION = (process.env.CREATION_API_TARGET ?? "http://127.0.0.1:3002").replace(/\/$/, "");

export const upstreamBase = BASE;
export const creationBase = CREATION;

/** 服务端没起时统一的 502 */
export function upstreamUnavailable() {
  return NextResponse.json(
    { code: "UPSTREAM_UNAVAILABLE", message: "服务暂时不可用，请稍后重试。" },
    { status: 502 },
  );
}

/** 原样转发到 3002，并把服务端的 Set-Cookie（zx_session）透传给浏览器 */
export async function relay(target: string, request: Request) {
  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  const body = hasBody ? await request.text() : undefined;
  const contentType = request.headers.get("content-type") ?? "application/json";
  const cookie = request.headers.get("cookie") ?? "";

  const res = await fetch(target, {
    method: request.method,
    headers: { cookie, ...(hasBody ? { "content-type": contentType } : {}) },
    body: body || undefined,
    cache: "no-store",
  }).catch(() => null);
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