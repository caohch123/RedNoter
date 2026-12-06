import "server-only";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { cacheLife, cacheTag } from "next/cache";
import { DEFAULT_SITE_CONTENT } from "./defaults";
import { SITE_CONTENT_TAG, type SiteContent } from "./types";
import { normalizeSiteContent } from "./validate";

/**
 * 官网内容的接口地址：后台项目（admin/，默认 3003 端口）提供 GET /site/content。
 * 以后内容放到真实后端时，改成后端地址即可（同样提供 /site/content 和 /uploads/:name）。
 */
export const ADMIN_API_URL = (process.env.ADMIN_API_URL ?? "http://127.0.0.1:3003/api").replace(/\/$/, "");

/** 最近一次读到的内容存一份快照：后台暂时连不上时，官网继续显示它，而不是退回默认内容 */
const SNAPSHOT = path.join(process.cwd(), ".data", "site-content.json");

async function readSnapshot(): Promise<SiteContent | null> {
  try {
    return normalizeSiteContent(JSON.parse(await readFile(SNAPSHOT, "utf8")));
  } catch {
    return null;
  }
}

async function writeSnapshot(content: SiteContent) {
  try {
    await mkdir(path.dirname(SNAPSHOT), { recursive: true });
    const tmp = `${SNAPSHOT}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify(content));
    await rename(tmp, SNAPSHOT);
  } catch {
    // 写不了快照（比如只读文件系统）不影响页面
  }
}

/**
 * 首页读取官网内容，结果缓存一分钟；后台保存后会调用 /internal/revalidate 让缓存立即过期。
 * 后台连不上时依次退回：上一次的快照 → 默认内容，首页总能正常打开。
 */
export async function getSiteContent(): Promise<SiteContent> {
  "use cache";
  cacheLife("minutes");
  cacheTag(SITE_CONTENT_TAG);

  try {
    // no-store：不进 Next.js 的 fetch 缓存（它会跨构建保留，重新部署后可能拿到旧内容），只用这个函数外层按标签刷新的缓存
    const res = await fetch(`${ADMIN_API_URL}/site/content`, { cache: "no-store", signal: AbortSignal.timeout(3000) });
    if (res.ok) {
      const content = normalizeSiteContent(await res.json());
      await writeSnapshot(content);
      return content;
    }
  } catch {
    // 后台没启动或者暂时不可用
  }
  return (await readSnapshot()) ?? DEFAULT_SITE_CONTENT;
}
