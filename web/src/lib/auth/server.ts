import "server-only";
import { cookies } from "next/headers";
import { SESSION_COOKIE, type AuthResponse, type User } from "@/lib/api/types";

/**
 * 在服务端（Server Action、服务端组件）里取当前登录用户：
 * 配了后端就带上会话 cookie 去问后端的 /auth/me，没配就查本地 mock。
 */
export async function getServerUser(): Promise<User | null> {
  const target = process.env.API_PROXY_TARGET?.replace(/\/$/, "");
  if (!target) {
    const { currentUser } = await import("@/lib/mock/http");
    return currentUser();
  }
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  try {
    const res = await fetch(`${target}/auth/me`, {
      headers: { cookie: `${SESSION_COOKIE}=${token}` },
      cache: "no-store",
    });
    if (!res.ok) return null;
    return ((await res.json()) as AuthResponse).user;
  } catch {
    return null;
  }
}
