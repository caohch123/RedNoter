import { NextResponse } from "next/server";
import { currentUser, errorResponse } from "@/lib/mock/http";

// MOCK：GET /api/auth/me（账号被停用或删除后同样返回 401）
export async function GET() {
  const user = await currentUser();
  if (!user) {
    return errorResponse(401, "UNAUTHORIZED", "登录已失效，请重新登录");
  }
  return NextResponse.json({ user });
}
