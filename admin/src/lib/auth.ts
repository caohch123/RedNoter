import "server-only";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { ADMIN_COOKIE } from "./constants";
import { errorResponse } from "./http";

export { ADMIN_COOKIE };

/**
 * 后台自己的管理员登录，和官网的用户账号完全分开：官网挂了也不影响后台登录。
 * 账号密码写在 admin/.env.local：ADMIN_USERNAME（默认 admin）、ADMIN_PASSWORD（必填）。
 * 接上真实后端后，这部分由后端的 /admin/login、/admin/me、/admin/logout 实现，契约见 admin/README.md。
 */

const MAX_AGE = 60 * 60 * 24 * 7;

const USERNAME = process.env.ADMIN_USERNAME?.trim() || "admin";
const PASSWORD = process.env.ADMIN_PASSWORD ?? "";
// 签名密钥里带上密码：改了密码，之前的登录会话全部失效
const KEY = `${process.env.ADMIN_SESSION_SECRET || "zhaixing-admin-local-dev-only"}:${PASSWORD}`;

export const adminConfigured = () => PASSWORD.length > 0;

const digest = (value: string) => createHash("sha256").update(value).digest();
/** 先做摘要再比较，长度一样，不会因为字符串长短泄露信息 */
const sameText = (a: string, b: string) => timingSafeEqual(digest(a), digest(b));
const sign = (payload: string) => createHmac("sha256", KEY).update(payload).digest("base64url");

export function checkCredentials(username: string, password: string) {
  if (!adminConfigured()) return false;
  // 两项都比较完再返回，耗时不随哪一项错了而变化
  const nameOk = sameText(username.trim().toLowerCase(), USERNAME.toLowerCase());
  const passwordOk = sameText(password, PASSWORD);
  return nameOk && passwordOk;
}

function createToken() {
  const payload = Buffer.from(JSON.stringify({ u: USERNAME, exp: Date.now() + MAX_AGE * 1000 })).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

/** 校验会话令牌，返回管理员用户名；签名不对、过期或已改用户名时返回 null */
function readToken(token: string | undefined): string | null {
  if (!token || !adminConfigured()) return null;
  const [payload, signature] = token.split(".");
  if (!payload || !signature || !sameText(signature, sign(payload))) return null;
  try {
    const { u, exp } = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { u?: unknown; exp?: unknown };
    if (u !== USERNAME || typeof exp !== "number" || exp < Date.now()) return null;
    return u;
  } catch {
    return null;
  }
}

export async function currentAdmin(): Promise<string | null> {
  return readToken((await cookies()).get(ADMIN_COOKIE)?.value);
}

/** 需要登录的接口用：返回管理员用户名，或者直接返回 401 响应 */
export async function requireAdmin(): Promise<string | NextResponse> {
  const admin = await currentAdmin();
  return admin ?? errorResponse(401, "UNAUTHORIZED", "登录已失效，请重新登录");
}

export function withSession(res: NextResponse) {
  res.cookies.set(ADMIN_COOKIE, createToken(), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: MAX_AGE,
  });
  return res;
}

export const adminName = () => USERNAME;
