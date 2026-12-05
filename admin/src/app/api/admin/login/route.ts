import { NextResponse } from "next/server";
import { adminConfigured, adminName, checkCredentials, withSession } from "@/lib/auth";
import { errorResponse } from "@/lib/http";

// POST /api/admin/login  body { username, password } → 200 { admin: { username } } + Set-Cookie
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { username?: unknown; password?: unknown } | null;
  const username = typeof body?.username === "string" ? body.username : "";
  const password = typeof body?.password === "string" ? body.password : "";
  if (!username.trim() || !password) {
    return errorResponse(400, "VALIDATION_ERROR", "请输入用户名和密码");
  }
  if (!adminConfigured()) {
    return errorResponse(
      401,
      "INVALID_CREDENTIALS",
      "还没有设置管理员密码：在 admin/.env.local 里设置 ADMIN_PASSWORD，重启后台后再登录",
    );
  }
  if (!checkCredentials(username, password)) {
    // 输错时稍等一下再返回，拖慢暴力猜密码；正常登录不受影响
    await new Promise((resolve) => setTimeout(resolve, 600));
    return errorResponse(401, "INVALID_CREDENTIALS", "用户名或密码错误");
  }
  return withSession(NextResponse.json({ admin: { username: adminName() } }));
}
