import "server-only";

const SITE_URL = (process.env.SITE_URL ?? "http://localhost:3000").replace(/\/$/, "");
// 要和官网 web/.env.local 里的 SITE_REVALIDATE_SECRET 一样；本地两边都不填时用同一个默认值
const SECRET = process.env.SITE_REVALIDATE_SECRET || "zhaixing-local-dev-only";

/**
 * 保存内容后通知官网刷新首页缓存：POST {SITE_URL}/internal/revalidate。
 * 官网暂时连不上也没关系，内容已经保存了，官网的缓存最多一分钟后会自己重新读取。
 */
export async function notifySite(): Promise<boolean> {
  try {
    const res = await fetch(`${SITE_URL}/internal/revalidate`, {
      method: "POST",
      headers: { "x-revalidate-secret": SECRET },
      signal: AbortSignal.timeout(2500),
      cache: "no-store",
    });
    return res.ok;
  } catch {
    return false;
  }
}
