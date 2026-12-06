import { NextResponse } from "next/server";

/**
 * 创作服务的模型配置接口（真实路径 /v1/creation/admin/*），原样转发给 CREATION_API_TARGET。
 * 只做转发，不改路径、不造数据：请求 /api/v1/creation/admin/models 就是服务端的 /v1/creation/admin/models。
 * 创作服务没启动时返回 502 + JSON，页面能给出明确提示，而不是 Next 的 500 错误页。
 */
const BASE = (process.env.CREATION_API_TARGET ?? "http://127.0.0.1:3002").replace(/\/$/, "");

async function proxy(request: Request, context: { params: Promise<{ path: string[] }> }) {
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
      { code: "UPSTREAM_UNAVAILABLE", message: "创作服务不可用，请先启动 3002（项目根目录 npm run dev:api）" },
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
