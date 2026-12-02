import { NextResponse } from "next/server";
import { errorResponse, parseCredentials, sessionResponse } from "@/lib/mock/http";
import { authenticate, isMockAdminName, mockAdminConfigured } from "@/lib/mock/store";

// MOCK：POST /api/auth/login
export async function POST(request: Request) {
  const parsed = await parseCredentials(request);
  if (parsed instanceof NextResponse) {
    // 登录时不暴露具体的格式规则，统一提示账号或密码错误
    return errorResponse(401, "INVALID_CREDENTIALS", "用户名或密码错误");
  }
  const result = await authenticate(parsed.username, parsed.password);
  if (result.ok) return sessionResponse(result.user, 200);
  if (result.reason === "disabled") {
    return errorResponse(403, "ACCOUNT_DISABLED", "这个账号已被停用，如有疑问请联系管理员");
  }
  if (isMockAdminName(parsed.username) && !mockAdminConfigured()) {
    // 只在本地 mock 里出现：提示怎么配置管理员账号
    return errorResponse(
      401,
      "INVALID_CREDENTIALS",
      "本地还没有配置管理员：在 web/.env.local 里设置 MOCK_ADMIN_PASSWORD，重启后再登录",
    );
  }
  return errorResponse(401, "INVALID_CREDENTIALS", "用户名或密码错误");
}
