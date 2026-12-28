import "server-only";
import type { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/require-admin";
import { creationBase, relay } from "@/lib/upstream";

const endpoint = `${creationBase}/v1/operations/credits`;

export async function GET(request: NextRequest) {
  const guard = await requireAdmin(request);
  if ("response" in guard) return guard.response;
  return relay(endpoint + request.nextUrl.search, request);
}

export async function POST(request: NextRequest) {
  const guard = await requireAdmin(request);
  if ("response" in guard) return guard.response;
  return relay(endpoint + "/adjust", request);
}
