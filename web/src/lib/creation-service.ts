import "server-only";

const target = (process.env.CREATION_API_TARGET ?? "http://127.0.0.1:3002").replace(/\/$/, "");

export async function service(request: Request, path: string, includeQuery = false) {
  const requestedOrigin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (requestedOrigin && request.method !== "GET" && request.method !== "HEAD" &&
      (!URL.canParse(requestedOrigin) || new URL(requestedOrigin).host !== host)) {
    return Response.json({ code: "ORIGIN_DENIED", message: "请求来源不受信任" }, { status: 403 });
  }
  const headers = new Headers();
  const rawCookie = request.headers.get("cookie");
  if (rawCookie) headers.set("cookie", rawCookie);
  const body = ["GET", "HEAD"].includes(request.method) ? undefined : await request.text();
  if (body) headers.set("content-type", request.headers.get("content-type") ?? "application/json");
  try {
    const response = await fetch(target + path + (includeQuery ? new URL(request.url).search : ""), {
      method: request.method, headers, body: body || undefined, cache: "no-store", signal: AbortSignal.timeout(15_000),
    });
    const outgoing = new Headers({ "Cache-Control": "no-store" });
    for (const value of response.headers.getSetCookie()) outgoing.append("Set-Cookie", value);
    const contentType = response.headers.get("content-type");
    if (contentType) outgoing.set("content-type", contentType);
    return new Response(response.body, { status: response.status, headers: outgoing });
  } catch {
    return Response.json({ code: "UPSTREAM_UNAVAILABLE", message: "账号或创作服务暂不可用" }, { status: 503 });
  }
}
