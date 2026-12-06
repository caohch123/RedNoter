import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * 后台自己的会话 cookie。
 *
 * 本地用户库（src/lib/users-store.ts）里的账号登录成功后签发，
 * 它是后台唯一的会话来源；原项目（web）的 cookie 只在“老账号”兼容登录时用。
 * 上线换成真实用户库时，这里只需要改签发逻辑，前端不用动。
 */

export const SESSION_COOKIE = "rn_admin_session";

const SECRET = process.env.ADMIN_SESSION_SECRET ?? "rednoter-admin-console-dev-secret";
const MAX_AGE_SECONDS = 60 * 60 * 8;

type Payload = {
  sub: string; // 用户 id
  exp: number; // 秒级时间戳
};

function sign(value: string) {
  return createHmac("sha256", SECRET).update(value).digest("base64url");
}

export function createSessionToken(userId: string) {
  const payload: Payload = { sub: userId, exp: Math.floor(Date.now() / 1000) + MAX_AGE_SECONDS };
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  return `${body}.${sign(body)}`;
}

export function verifySessionToken(token: string): Payload | null {
  const [body, signature] = token.split(".");
  if (!body || !signature) return null;

  const expected = Buffer.from(sign(body));
  const actual = Buffer.from(signature);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;

  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Partial<Payload>;
    if (typeof payload.sub !== "string" || typeof payload.exp !== "number") return null;
    if (payload.exp * 1000 <= Date.now()) return null;
    return { sub: payload.sub, exp: payload.exp };
  } catch {
    return null;
  }
}

export function sessionCookie(userId: string) {
  const token = createSessionToken(userId);
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${MAX_AGE_SECONDS}`;
}

export function clearSessionCookie() {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

function readCookie(header: string | null, name: string) {
  if (!header) return null;
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return rest.join("=");
  }
  return null;
}

/** 从请求里取后台会话里的用户 id（签名有效且未过期才算） */
export function readSessionUserId(request: Request) {
  const token = readCookie(request.headers.get("cookie"), SESSION_COOKIE);
  if (!token) return null;
  return verifySessionToken(token)?.sub ?? null;
}
