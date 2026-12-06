import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { ADMIN_COOKIE } from "@/lib/constants";

/**
 * 没有登录 cookie 时，后台页面一律先跳到登录页（乐观检查，只看有没有 cookie）。
 * 真正的鉴权在接口上：cookie 无效时接口返回 401，页面再跳回登录页。
 */
export function proxy(request: NextRequest) {
  if (request.cookies.has(ADMIN_COOKIE)) return NextResponse.next();
  const { pathname, search } = request.nextUrl;
  const url = new URL("/login", request.url);
  if (pathname !== "/") url.searchParams.set("next", pathname + search);
  return NextResponse.redirect(url);
}

export const config = {
  // 登录页、接口、静态文件不拦；showcase/ 是转发给官网的示例图（注意带斜杠：后台的 /showcase 页面本身要拦）
  matcher: ["/((?!login|api|_next|icon.svg|favicon.ico|showcase/).*)"],
};
