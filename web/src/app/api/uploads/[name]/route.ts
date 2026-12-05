import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { ADMIN_API_URL } from "@/lib/site/content";

/**
 * GET /api/uploads/:name：后台上传的图片（产品截图、照片墙封面等）。
 * 第一次从后台取，取到后在 web/.data/uploads/ 存一份，之后直接用本地这份：
 * 后台暂时挂了，官网上的图片也照常显示。文件名是随机的、内容不会变，所以可以一直缓存。
 * 配了 API_PROXY_TARGET 时，/api/* 整体转发给后端，这个路由不会被用到。
 */

const NAME = /^[a-f0-9]{32}\.(jpg|png|gif|webp)$/;
const MIME: Record<string, string> = { jpg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp" };
const CACHE_DIR = path.join(process.cwd(), ".data", "uploads");

function imageResponse(data: Uint8Array, ext: string) {
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": MIME[ext],
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function GET(_request: Request, ctx: RouteContext<"/api/uploads/[name]">) {
  const { name } = await ctx.params;
  const match = NAME.exec(name);
  if (!match) return new Response("Not found", { status: 404 });
  const ext = match[1];
  const file = path.join(CACHE_DIR, name);

  const cached = await readFile(file).catch(() => null);
  if (cached) return imageResponse(cached, ext);

  let res: Response;
  try {
    res = await fetch(`${ADMIN_API_URL}/uploads/${name}`, { cache: "no-store", signal: AbortSignal.timeout(5000) });
  } catch {
    return new Response("Image service unavailable", { status: 502 });
  }
  if (!res.ok) return new Response("Not found", { status: res.status === 404 ? 404 : 502 });

  const data = new Uint8Array(await res.arrayBuffer());
  try {
    await mkdir(CACHE_DIR, { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    await writeFile(tmp, data);
    await rename(tmp, file);
  } catch {
    // 存不下本地副本（比如只读文件系统）也不影响这次返回
  }
  return imageResponse(data, ext);
}
