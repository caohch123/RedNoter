import { forward } from "@/lib/upstream";

/** POST /api/auth/login：转发给原项目，账号体系只有一份 */
export function POST(request: Request) {
  return forward(request, "/api/auth/login");
}
