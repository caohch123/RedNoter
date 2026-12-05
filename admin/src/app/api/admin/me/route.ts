import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";

// GET /api/admin/me → 200 { admin: { username } }，没登录 401
export async function GET() {
  const admin = await requireAdmin();
  if (admin instanceof NextResponse) return admin;
  return NextResponse.json({ admin: { username: admin } });
}
