import "server-only";
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/require-admin";
import { UserStoreError, createUser, deleteUser, listUsers, updateUser } from "@/lib/users-store";
import type { UserRole, UserStatus } from "@/lib/api/types";

export const runtime = "nodejs";

/** 后台本地用户库：GET/POST 在集合上，PATCH/DELETE 按 id */
export const dynamic = "force-dynamic";

function fail(error: unknown) {
  if (error instanceof UserStoreError) {
    const status = error.code === "NOT_FOUND" ? 404 : error.code === "FORBIDDEN" ? 403 : 400;
    return NextResponse.json({ code: error.code, message: error.message }, { status });
  }
  return NextResponse.json({ code: "INTERNAL_ERROR", message: "用户库读写出错" }, { status: 500 });
}

export async function GET(request: Request) {
  const guard = await requireAdmin(request);
  if ("response" in guard) return guard.response;
  return NextResponse.json({ users: await listUsers() });
}

export async function POST(request: Request) {
  const guard = await requireAdmin(request);
  if ("response" in guard) return guard.response;

  const body = (await request.json().catch(() => null)) as
    | { username?: unknown; password?: unknown; role?: unknown; displayName?: unknown }
    | null;

  try {
    const user = await createUser({
      username: typeof body?.username === "string" ? body.username : "",
      password: typeof body?.password === "string" ? body.password : "",
      role: body?.role === "admin" ? "admin" : body?.role === "user" ? ("user" as UserRole) : undefined,
      displayName: typeof body?.displayName === "string" ? body.displayName : undefined,
    });
    return NextResponse.json({ user }, { status: 201 });
  } catch (error) {
    return fail(error);
  }
}

export async function PATCH(request: Request) {
  const guard = await requireAdmin(request);
  if ("response" in guard) return guard.response;

  const body = (await request.json().catch(() => null)) as
    | { id?: unknown; status?: unknown; role?: unknown; displayName?: unknown; password?: unknown }
    | null;

  if (typeof body?.id !== "string" || !body.id) {
    return NextResponse.json({ code: "VALIDATION_ERROR", message: "缺少用户 id" }, { status: 400 });
  }

  try {
    const user = await updateUser({
      id: body.id,
      status: body.status === "active" || body.status === "disabled" ? (body.status as UserStatus) : undefined,
      role: body.role === "admin" || body.role === "user" ? (body.role as UserRole) : undefined,
      displayName: typeof body.displayName === "string" || body.displayName === null ? (body.displayName as string | null) : undefined,
      password: typeof body.password === "string" && body.password ? body.password : undefined,
    });
    return NextResponse.json({ user });
  } catch (error) {
    return fail(error);
  }
}

export async function DELETE(request: Request) {
  const guard = await requireAdmin(request);
  if ("response" in guard) return guard.response;

  const id = new URL(request.url).searchParams.get("id");
  if (!id) return NextResponse.json({ code: "VALIDATION_ERROR", message: "缺少用户 id" }, { status: 400 });

  try {
    await deleteUser(id);
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    return fail(error);
  }
}
