import { createHash, randomUUID } from "node:crypto";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { cookies } from "next/headers";
import { SESSION_COOKIE } from "@/lib/api/types";
import { findUserById, readSessionToken } from "@/lib/mock/store";

const extensions = new Map([
  ["image/jpeg", "jpg"], ["image/png", "png"], ["image/webp", "webp"],
  ["image/gif", "gif"], ["image/avif", "avif"],
]);
const maxBytes = 20 * 1024 * 1024;

async function downloadImage(input: string) {
  const url = new URL(input);
  if (!["http:", "https:"].includes(url.protocol)
    || !url.hostname.endsWith(".xhscdn.com") || url.port || url.username || url.password) {
    throw new Error("无效图片链接");
  }
  url.protocol = "https:";
  const response = await fetch(url, {
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(12_000),
    headers: { Referer: "https://www.xiaohongshu.com/" },
  });
  const extension = extensions.get(response.headers.get("content-type")?.split(";")[0] ?? "");
  if (!response.ok || !extension || !response.body) {
    await response.body?.cancel();
    throw new Error("图片不可用");
  }

  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = response.body.getReader();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw new Error("图片过大");
    }
    chunks.push(value);
  }
  if (!size) throw new Error("图片为空");

  const name = createHash("sha256").update(url.href).digest("hex").slice(0, 24) + "." + extension;
  const directory = path.join(process.cwd(), "public", "imported-media");
  await mkdir(directory, { recursive: true });
  const temporary = path.join(directory, randomUUID() + ".tmp");
  try {
    await writeFile(temporary, Buffer.concat(chunks), { flag: "wx" });
    await rename(temporary, path.join(directory, name));
  } finally {
    await rm(temporary, { force: true });
  }
  return "/imported-media/" + name;
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  const local = origin && /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(origin);
  const host = request.headers.get("host");
  if (process.env.NODE_ENV !== "development" || !local || new URL(origin).host !== host) {
    return Response.json({ message: "图片导入仅支持本机开发环境的同源请求。" }, { status: 403 });
  }
  const id = readSessionToken((await cookies()).get(SESSION_COOKIE)?.value);
  if (!id || !(await findUserById(id))) {
    return Response.json({ message: "请先登录 RedNoter。" }, { status: 401 });
  }
  const body = await request.json().catch(() => null);
  const urls: unknown = body?.urls;
  if (!Array.isArray(urls) || urls.length > 18 || !urls.every(url => typeof url === "string" && url.length <= 2048)) {
    return Response.json({ message: "插件传来的图片列表格式不正确。" }, { status: 400 });
  }
  const images: string[] = [];
  let failed = 0;
  for (const url of new Set<string>(urls)) {
    try {
      images.push(await downloadImage(url));
    } catch {
      failed++;
    }
  }
  return Response.json({ images, failed });
}
