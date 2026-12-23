import "server-only";
import { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/require-admin";
import { creationBase, relay } from "@/lib/upstream";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * 新增用户的代理：后台不存账号，把表单交给服务端的运营接口，
 * 账号依旧落在同一张账号表里（与官网注册出来的账号完全一致）。
 * POST /api/admin/users { username, password } → /v1/operations/users
 */
export async function POST(request: NextRequest) {
  const guard = await requireAdmin(request);
  if ("response" in guard) return guard.response;
  return relay(`${creationBase}/v1/operations/users`, request);
}