import { NextResponse } from "next/server";
import { isAdminName } from "@/lib/admin-access";
import { forward } from "@/lib/upstream";

/** POST /api/auth/login：密码交给原项目校验，这里只决定哪些账号能进后台 */
export async function POST(request: Request) {
  const response = await forward(request, "/api/auth/login");
  if (!response.ok) return response;

  let username: unknown;
  try {
    const body = (await response.clone().json()) as { user?: { username?: unknown } };
    username = body.user?.username;
  } catch {
    username = undefined;
  }

  if (!isAdminName(username)) {
    // 不把原项目的 Set-Cookie 带回浏览器，普通账号不会在后台留下会话
    return NextResponse.json(
      { code: "FORBIDDEN", message: "这个账号没有后台权限，请使用管理员账号登录" },
      { status: 403, headers: { "cache-control": "no-store" } },
    );
  }
  return response;
}
