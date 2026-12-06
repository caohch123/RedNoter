import { forward } from "@/lib/upstream";

/** POST /api/auth/logout */
export function POST(request: Request) {
  return forward(request, "/api/auth/logout");
}
