import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { DEFAULT_SITE_CONTENT } from "./defaults";
import { SITE_CONTENT_TAG, type SiteContent } from "./types";
import { normalizeSiteContent } from "./validate";

/**
 * 首页读取官网内容。结果会缓存，后台保存后按 SITE_CONTENT_TAG 刷新：
 * - 配了 API_PROXY_TARGET：从后端 GET /site/content 读取，后端暂时连不上时用默认内容；
 * - 没配：读本地 mock（web/.mock/site-content.json）。
 */
export async function getSiteContent(): Promise<SiteContent> {
  "use cache";
  cacheLife("minutes");
  cacheTag(SITE_CONTENT_TAG);

  const target = process.env.API_PROXY_TARGET?.replace(/\/$/, "");
  if (!target) {
    const { readSiteContent } = await import("@/lib/mock/site-store");
    return readSiteContent();
  }
  try {
    const res = await fetch(`${target}/site/content`);
    if (res.ok) return normalizeSiteContent(await res.json());
  } catch {
    // 后端还没启动或者暂时不可用：先展示默认内容，缓存过期后会重新拉取
  }
  return DEFAULT_SITE_CONTENT;
}
