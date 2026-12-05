import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { SESSION_COOKIE } from "@/lib/api/types";
import { safeNextPath } from "@/lib/validation";

/**
 * 官网与工作区的边界（乐观检查，只看有没有会话 cookie）：
 * - 没登录访问 /workspace/* → 跳到登录页，登录后再回来；
 * - 已登录访问 /login、/register → 直接进工作区（带了 ?next= 就去那里）。
 * 后台管理是单独的项目（admin/），不在这里。
 * 真正的鉴权在后端接口上，这里只负责跳转体验。
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const hasSession = request.cookies.has(SESSION_COOKIE);

  if (pathname.startsWith("/workspace") && !hasSession) {
    const url = new URL("/login", request.url);
    url.searchParams.set("next", pathname + search);
    return NextResponse.redirect(url);
  }

  if ((pathname === "/login" || pathname === "/register") && hasSession) {
    const next = safeNextPath(request.nextUrl.searchParams.get("next"));
    return NextResponse.redirect(new URL(next, request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/workspace/:path*", "/login", "/register"],
};
