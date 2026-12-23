import "server-only";
import type { DirectoryUser } from "./api/types";
import { creationBase } from "./upstream";

/**
 * 账号目录：唯一的账号来源是服务端的运营接口（GET /v1/operations/users）。
 * 后台不保存账号，也不读任何本地文件；取不到就返回 null，由调用方回不可用。
 */
export async function fetchDirectory(cookie: string): Promise<DirectoryUser[] | null> {
  const res = await fetch(`${creationBase}/v1/operations/users`, {
    headers: cookie ? { cookie } : {},
    cache: "no-store",
  }).catch(() => null);
  if (!res?.ok) return null;

  const body = (await res.json().catch(() => null)) as { users?: DirectoryUser[] } | null;
  return Array.isArray(body?.users) ? body.users : null;
}