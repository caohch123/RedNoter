import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { SESSION_COOKIE } from "@/lib/api/types";
import { service } from "@/lib/creation-service";

/**
 * 官网与工作区的边界（乐观检查，只看有没有会话 cookie）：
 * - 没登录访问 /workspace/* → 跳到登录页，登录后再回来；
 * 真正的鉴权在后端接口上，这里只负责跳转体验。
 */
export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const hasSession = request.cookies.has(SESSION_COOKIE);

  if (pathname === "/api/v1/creation/admin/models" || pathname.startsWith("/api/v1/creation/admin/models/")) {
    return NextResponse.json({ code: "NOT_FOUND", message: "请在工作台管理后台管理模型" }, { status: 404 });
  }

  if (pathname.startsWith("/workspace") && !hasSession) {
    const url = new URL("/login", request.url);
    url.searchParams.set("next", pathname + search);
    return NextResponse.redirect(url);
  }

  if (pathname === "/workspace/create/models") {
    const identity = await service(request, "/v1/auth/me");
    if (identity.status === 401) {
      const url = new URL("/login", request.url);
      url.searchParams.set("next", pathname);
      return NextResponse.redirect(url);
    }
    if (!identity.ok) return identity;
    const result = await identity.json() as { user?: { role?: string } };
    if (result.user?.role !== "admin") return NextResponse.redirect(new URL("/workspace/create", request.url));
    const consoleOrigin = process.env.OPERATIONS_CONSOLE_ORIGIN ?? "http://localhost:3004";
    return NextResponse.redirect(new URL("/admin/models", consoleOrigin));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/workspace/:path*", "/api/v1/creation/admin/models/:path*"],
};
