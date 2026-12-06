import { forward } from "@/lib/upstream";

/** GET /api/auth/me：当前登录用户，没登录时原项目回 401 */
export function GET(request: Request) {
  return forward(request, "/api/auth/me");
}
