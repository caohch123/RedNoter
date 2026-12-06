import { forward } from "@/lib/upstream";

/** GET /api/admin/users：注册用户列表仍然来自原项目的用户库 */
export function GET(request: Request) {
  return forward(request, "/api/admin/users");
}
