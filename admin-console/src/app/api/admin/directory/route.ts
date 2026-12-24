import "server-only";
import { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/require-admin";
import { creationBase, relay } from "@/lib/upstream";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * 用户目录代理：后台不自己存一份“候选人名单”，直接读服务端的账号库。
 * GET   /api/admin/directory  → /v1/operations/users
 * PATCH /api/admin/directory  → /v1/operations/users（{ id, role }）
 * 只做转发，鉴权靠浏览器带来的会话 cookie。
 */
export async function GET(request: NextRequest) {
  const guard = await requireAdmin(request);
  if ("response" in guard) return guard.response;
  return relay(`${creationBase}/v1/operations/users`, request);
}

export async function PATCH(request: NextRequest) {
  const guard = await requireAdmin(request);
  if ("response" in guard) return guard.response;
  return relay(`${creationBase}/v1/operations/users`, request);
}