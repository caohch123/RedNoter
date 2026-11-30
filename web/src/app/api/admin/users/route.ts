import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/mock/http";
import { listUsers } from "@/lib/mock/store";

// MOCK：GET /api/admin/users（管理员）全部注册用户，按注册时间倒序
export async function GET() {
  const admin = await requireAdmin();
  if (admin instanceof NextResponse) return admin;
  return NextResponse.json({ users: await listUsers() });
}
