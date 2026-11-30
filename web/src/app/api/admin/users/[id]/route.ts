import { NextResponse } from "next/server";
import { errorResponse, requireAdmin } from "@/lib/mock/http";
import { deleteUser, setUserStatus, type UserChange } from "@/lib/mock/store";

function failed(result: Extract<UserChange, { ok: false }>) {
  return result.reason === "not_found"
    ? errorResponse(404, "NOT_FOUND", "这个用户不存在，可能已经被删除了")
    : errorResponse(403, "FORBIDDEN", "管理员账号不能在后台停用或删除");
}

// MOCK：PATCH /api/admin/users/:id（管理员）body { status: "active" | "disabled" }
export async function PATCH(request: Request, ctx: RouteContext<"/api/admin/users/[id]">) {
  const admin = await requireAdmin();
  if (admin instanceof NextResponse) return admin;

  const body = (await request.json().catch(() => null)) as { status?: unknown } | null;
  if (body?.status !== "active" && body?.status !== "disabled") {
    return errorResponse(400, "VALIDATION_ERROR", "status 只能是 active 或 disabled");
  }
  const { id } = await ctx.params;
  const result = await setUserStatus(id, body.status);
  return result.ok ? NextResponse.json({ user: result.user }) : failed(result);
}

// MOCK：DELETE /api/admin/users/:id（管理员）
export async function DELETE(_request: Request, ctx: RouteContext<"/api/admin/users/[id]">) {
  const admin = await requireAdmin();
  if (admin instanceof NextResponse) return admin;

  const { id } = await ctx.params;
  const result = await deleteUser(id);
  return result.ok ? new NextResponse(null, { status: 204 }) : failed(result);
}
