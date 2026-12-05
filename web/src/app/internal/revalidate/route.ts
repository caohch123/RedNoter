import { createHash, timingSafeEqual } from "node:crypto";
import { revalidateTag } from "next/cache";
import { SITE_CONTENT_TAG } from "@/lib/site/types";

// 要和后台 admin/.env.local 里的 SITE_REVALIDATE_SECRET 一样；本地两边都不填时用同一个默认值
const SECRET = process.env.SITE_REVALIDATE_SECRET || "zhaixing-local-dev-only";

const digest = (value: string) => createHash("sha256").update(value).digest();

/**
 * POST /internal/revalidate：后台保存内容后调用，让首页缓存立即过期，下一次访问就是新内容。
 * 放在 /internal 而不是 /api 下：配置了 API_PROXY_TARGET 时 /api/* 会整体转发给后端，这个地址不能被转走。
 */
export async function POST(request: Request) {
  const given = request.headers.get("x-revalidate-secret") ?? "";
  if (!timingSafeEqual(digest(given), digest(SECRET))) {
    return Response.json({ code: "UNAUTHORIZED", message: "密钥不对" }, { status: 401 });
  }
  revalidateTag(SITE_CONTENT_TAG, { expire: 0 });
  return new Response(null, { status: 204 });
}
