import { NextResponse } from "next/server";
import { ADMIN_COOKIE } from "@/lib/auth";

// POST /api/admin/logout → 204，清除登录 cookie
export async function POST() {
  const res = new NextResponse(null, { status: 204 });
  res.cookies.delete(ADMIN_COOKIE);
  return res;
}
