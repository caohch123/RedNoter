import "server-only";
import { NextResponse } from "next/server";
import type { AdminUser } from "./api/types";
import { isAdminName } from "./admin-access";
import { readSessionUserId } from "./admin-session";
import { findUserById, usersStoreFile } from "./users-store";
import { upstreamBase } from "./upstream";

/**
 * 判断当前请求是不是后台管理员。
 *
 * 1. 先看后台自己的会话 cookie（本地用户库登录签发的）；
 * 2. 再看原项目（web）的 cookie：老账号（ADMIN_USERNAMES 名单里的人）还能用，
 *    等真实用户库接进来、这段兼容可以删掉。
 */

export type AdminGuardResult = { admin: AdminUser } | { response: NextResponse };

function unauthorized() {
  return NextResponse.json(
    { code: "UNAUTHORIZED", message: "登录已失效，请重新登录" },
    { status: 401, headers: { "cache-control": "no-store" } },
  );
}

function forbidden() {
  return NextResponse.json(
    { code: "FORBIDDEN", message: "这个账号没有后台权限，请使用管理员账号登录" },
    { status: 403, headers: { "cache-control": "no-store" } },
  );
}

async function legacyAdmin(request: Request): Promise<AdminUser | null> {
  const cookie = request.headers.get("cookie") ?? "";
  const res = await fetch(`${upstreamBase}/api/auth/me`, {
    headers: { cookie },
    cache: "no-store",
  }).catch(() => null);
  if (!res?.ok) return null;

  const body = (await res.json().catch(() => null)) as { user?: { id?: string; username?: string; createdAt?: string } } | null;
  const username = body?.user?.username;
  if (!isAdminName(username)) return null;

  return {
    id: body?.user?.id ?? `web:${username}`,
    username: username as string,
    displayName: null,
    role: "admin",
    status: "active",
    createdAt: body?.user?.createdAt ?? new Date().toISOString(),
    lastLoginAt: null,
  };
}

export async function requireAdmin(request: Request): Promise<AdminGuardResult> {
  const userId = readSessionUserId(request);
  if (userId) {
    const user = await findUserById(userId);
    if (!user) return { response: unauthorized() };
    if (user.status !== "active") {
      return {
        response: NextResponse.json(
          { code: "ACCOUNT_DISABLED", message: "这个账号已被停用" },
          { status: 403, headers: { "cache-control": "no-store" } },
        ),
      };
    }
    if (user.role !== "admin") return { response: forbidden() };
    return { admin: user };
  }

  const legacy = await legacyAdmin(request);
  if (legacy) return { admin: legacy };
  return { response: unauthorized() };
}

/** 本地用户库文件位置，接口出错时方便提示 */
export const adminDataFile = usersStoreFile;
