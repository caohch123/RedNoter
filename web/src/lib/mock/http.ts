import "server-only";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  SESSION_COOKIE,
  type ApiErrorCode,
  type Credentials,
  type User,
} from "@/lib/api/types";
import { validatePassword, validateUsername } from "@/lib/validation";
import { createSessionToken, findUserById, readSessionToken } from "./store";

/** 当前请求的登录用户；没登录、会话无效或账号已停用时返回 null */
export async function currentUser(): Promise<User | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const userId = readSessionToken(token);
  return userId ? findUserById(userId) : null;
}

/** 后台接口的鉴权：返回管理员，或者直接返回 401 / 403 响应 */
export async function requireAdmin(): Promise<User | NextResponse> {
  const user = await currentUser();
  if (!user) return errorResponse(401, "UNAUTHORIZED", "登录已失效，请重新登录");
  if (user.role !== "admin") return errorResponse(403, "FORBIDDEN", "这个账号没有后台权限");
  return user;
}

export function errorResponse(
  status: number,
  code: ApiErrorCode,
  message: string,
) {
  return NextResponse.json({ code, message }, { status });
}

/** 解析并校验 { username, password }；不合法时返回 400 响应 */
export async function parseCredentials(
  request: Request,
): Promise<Credentials | NextResponse> {
  const body = (await request.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;
  const username = typeof body?.username === "string" ? body.username.trim() : "";
  const password = typeof body?.password === "string" ? body.password : "";
  const problem = validateUsername(username) ?? validatePassword(password);
  if (problem) return errorResponse(400, "VALIDATION_ERROR", problem);
  return { username, password };
}

export function sessionResponse(user: User, status: number) {
  const res = NextResponse.json({ user }, { status });
  res.cookies.set(SESSION_COOKIE, createSessionToken(user.id), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });
  return res;
}
