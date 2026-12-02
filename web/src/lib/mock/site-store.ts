import "server-only";
import { randomBytes } from "node:crypto";
import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import type { SiteContent, SiteSection, UploadResult } from "@/lib/site/types";
import { normalizeSiteContent } from "@/lib/site/validate";

/**
 * 仅用于本地开发的 mock 官网内容库：
 * - 后台保存的内容在 web/.mock/site-content.json，没保存过的板块用 src/lib/site/defaults.ts 的默认值；
 * - 上传的图片在 web/.mock/uploads/，通过 /api/uploads/<文件名> 访问。
 * 想恢复默认内容，在后台对应板块点「恢复默认」；直接删掉 web/.mock/site-content.json 也行，
 * 但首页有缓存，要等一分钟左右才会刷新。
 */

const MOCK_DIR = path.join(process.cwd(), ".mock");
const CONTENT_FILE = path.join(MOCK_DIR, "site-content.json");
const UPLOAD_DIR = path.join(MOCK_DIR, "uploads");

async function readRaw(): Promise<Record<string, unknown>> {
  try {
    const data: unknown = JSON.parse(await readFile(CONTENT_FILE, "utf8"));
    return typeof data === "object" && data !== null ? (data as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

async function writeAtomic(file: string, data: string | Buffer) {
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  await writeFile(tmp, data);
  await rename(tmp, file);
}

export async function readSiteContent(): Promise<SiteContent> {
  return normalizeSiteContent(await readRaw());
}

/** 保存排队执行：两个板块同时保存时，不会互相覆盖 */
let queue: Promise<unknown> = Promise.resolve();

/** 保存一个板块（调用前先用 validateSection 校验） */
export function writeSiteSection<S extends SiteSection>(section: S, value: SiteContent[S]) {
  const run = queue.then(async () => {
    const raw = await readRaw();
    raw[section] = value;
    await writeAtomic(CONTENT_FILE, JSON.stringify(raw, null, 2));
  });
  queue = run.catch(() => undefined);
  return run;
}

// ---------- 上传图片 ----------

type ImageKind = { ext: string; mime: string; test: (head: Buffer) => boolean };

/** 按文件头判断真实格式，不相信浏览器报的类型和扩展名；不收 SVG（可以内嵌脚本） */
const KINDS: ImageKind[] = [
  { ext: "jpg", mime: "image/jpeg", test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  {
    ext: "png",
    mime: "image/png",
    test: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  },
  { ext: "gif", mime: "image/gif", test: (b) => b.subarray(0, 4).toString("latin1") === "GIF8" },
  {
    ext: "webp",
    mime: "image/webp",
    test: (b) => b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP",
  },
];

/** 单张图片最大 8MB（后台上传前会先压缩，正常远小于这个数） */
export const UPLOAD_LIMIT = 8 * 1024 * 1024;

const UPLOAD_NAME = /^[a-f0-9]{32}\.(jpg|png|gif|webp)$/;

export type SaveUploadResult = { ok: true; upload: UploadResult } | { ok: false; reason: "unsupported" | "too_large" };

export async function saveUpload(file: File): Promise<SaveUploadResult> {
  const buffer = Buffer.from(await file.arrayBuffer());
  const kind = KINDS.find((k) => k.test(buffer.subarray(0, 16)));
  if (!kind) return { ok: false, reason: "unsupported" };
  if (buffer.length > UPLOAD_LIMIT) return { ok: false, reason: "too_large" };
  const name = `${randomBytes(16).toString("hex")}.${kind.ext}`;
  await writeAtomic(path.join(UPLOAD_DIR, name), buffer);
  return { ok: true, upload: { url: `/api/uploads/${name}`, size: buffer.length } };
}

/** 找到上传过的文件；文件名不合规（比如带 ../）或文件不存在时返回 null */
export async function findUpload(name: string) {
  if (!UPLOAD_NAME.test(name)) return null;
  const filePath = path.join(UPLOAD_DIR, name);
  try {
    const info = await stat(filePath);
    if (!info.isFile()) return null;
    const ext = name.slice(name.lastIndexOf(".") + 1);
    const mime = KINDS.find((k) => k.ext === ext)!.mime;
    return { filePath, size: info.size, mime };
  } catch {
    return null;
  }
}
