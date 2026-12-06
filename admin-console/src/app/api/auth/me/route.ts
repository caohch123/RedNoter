import { NextResponse } from "next/server";
import { isAdminName } from "@/lib/admin-access";
import { forward } from "@/lib/upstream";

/** GET /api/auth/me：只有后台管理员才算已登录，其他人按未登录处理 */
export async function GET(request: Request) {
  const response = await forward(request, "/api/auth/me");
  if (!response.ok) return response;

  let username: unknown;
  try {
    const body = (await response.clone().json()) as { user?: { username?: unknown } };
    username = body.user?.username;
  } catch {
    username = undefined;
  }

  if (!isAdminName(username)) {
    return NextResponse.json(
      { code: "UNAUTHORIZED", message: "这个账号没有后台权限，请使用管理员账号登录" },
      { status: 401, headers: { "cache-control": "no-store" } },
    );
  }
  return response;
}
