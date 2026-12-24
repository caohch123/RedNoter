import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/require-admin";

/**
 * 创作服务接口（真实路径 /v1/creation/*）原样转发给 CREATION_API_TARGET。
 * 只做转发，不改路径、不造数据；创作服务没启动时返回 502 + JSON，页面能给出明确提示。
 * 会话 cookie 直接透传，由创作服务自己校验身份与管理员权限。
 */
const BASE = (process.env.CREATION_API_TARGET ?? "http://127.0.0.1:3002").replace(/\/$/, "");

async function proxy(request: Request, context: { params: Promise<{ path: string[] }> }) {
  const guard = await requireAdmin(request);
  if ("response" in guard) return guard.response;

  const { path } = await context.params;
  const target = `${BASE}/v1/creation/${path.join("/")}${new URL(request.url).search}`;
  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  const body = hasBody ? await request.arrayBuffer() : undefined;
  const contentType = request.headers.get("content-type");
  const headers: Record<string, string> = { cookie: request.headers.get("cookie") ?? "" };
  // 无请求体时不要带 content-type，否则 Fastify 会把空的 JSON 请求体判成 400
  if (contentType && body && body.byteLength > 0) headers["content-type"] = contentType;

  let res: Response;
  try {
    res = await fetch(target, {
      method: request.method,
      cache: "no-store",
      headers,
      body: body && body.byteLength > 0 ? body : undefined,
    });
  } catch {
    return NextResponse.json(
      { code: "UPSTREAM_UNAVAILABLE", message: "模型配置服务暂时不可用，请稍后重试。" },
      { status: 502 },
    );
  }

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

export const GET = proxy;
export const POST = proxy;
export const PUT = proxy;
export const PATCH = proxy;
export const DELETE = proxy;