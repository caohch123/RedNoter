import { createHash, randomUUID } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { z } from "zod";
import { deleteMedia, imageType, mediaBytes, storeMedia } from "./media.js";
import { fetchCapturedXhsImage } from "./xhs.js";

export const storedMediaRefSchema = z.object({
  objectKey: z.string().min(1).max(200),
  mime: z.string().min(1).max(120),
  size: z.number().int().nonnegative(),
  role: z.enum(["cover", "media", "file"]).optional(),
  filename: z.string().max(260).optional(),
  originalUrl: z.string().max(1500).optional(),
});

export type StoredMediaRef = z.infer<typeof storedMediaRefSchema>;

export function parseStoredMediaRefs(raw: unknown): StoredMediaRef[] {
  const parsed = z.array(storedMediaRefSchema).safeParse(raw);
  return parsed.success ? parsed.data : [];
}

export function detectLibraryImageMime(bytes: Buffer): string | undefined {
  const base = imageType(bytes);
  if (base) return base;
  const header6 = bytes.subarray(0, 6).toString("ascii");
  if (header6 === "GIF87a" || header6 === "GIF89a") return "image/gif";
  return undefined;
}

export function detectLibraryVideoMime(bytes: Buffer): string | undefined {
  if (bytes.length >= 12 && bytes.subarray(4, 8).toString("ascii") === "ftyp") {
    const brand = bytes.subarray(8, 12).toString("ascii");
    return brand === "qt  " ? "video/quicktime" : "video/mp4";
  }
  if (bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    return "video/webm";
  }
  return undefined;
}

export function cleanPostContent(text: string): string {
  return text
    .replace(/#[^#\r\n]+?\[[^\]]+\]#/g, "")
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function truncateCodePoints(value: string, max: number): string {
  const chars = Array.from(value);
  return chars.length <= max ? value : chars.slice(0, max).join("");
}

const RESERVED_LIBRARY_NAMES = new Set(["all", "uncategorized", "全部", "未分类", "未归档"]);

export function isReservedLibraryName(name: string): boolean {
  return RESERVED_LIBRARY_NAMES.has(name.trim().toLowerCase());
}

export function normalizeLibraryTags(tags: readonly string[] | undefined, maxCount = 20, maxLen = 30): string[] {
  if (!tags?.length) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    const stripped = raw
      .trim()
      .replace(/^[#＃\s]+/, "")
      .replace(/\[话题\][#＃\s]*$/, "")
      .replace(/[#＃\s]+$/, "")
      .trim();
    const cleaned = truncateCodePoints(stripped, maxLen);
    const key = cleaned.toLowerCase();
    if (!cleaned || seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
    if (out.length >= maxCount) break;
  }
  return out;
}

export function computeTopicHeatScore(input: {
  likes?: number | null;
  favorites?: number | null;
  comments?: number | null;
  shares?: number | null;
}): number {
  const likes = Math.max(0, Math.trunc(input.likes ?? 0));
  const favorites = Math.max(0, Math.trunc(input.favorites ?? 0));
  const comments = Math.max(0, Math.trunc(input.comments ?? 0));
  const shares = Math.max(0, Math.trunc(input.shares ?? 0));
  return likes + favorites * 2 + comments * 3 + shares * 2;
}

export function computeTopicDedupKey(input: {
  sourceNoteId?: string | null;
  sourceUrl?: string | null;
  legacyId?: string | null;
  title: string;
  author?: string;
  content: string;
}): string {
  const noteId = input.sourceNoteId?.trim();
  if (noteId) return `xhs:${noteId}`;
  const legacyId = input.legacyId?.trim();
  if (legacyId) return `legacy:${legacyId}`;
  const url = input.sourceUrl?.trim();
  if (url) {
    const digest = createHash("sha256").update(url).digest("hex").slice(0, 32);
    return `url:${digest}`;
  }
  const normalized = [
    input.title.trim().toLowerCase(),
    (input.author ?? "").trim().toLowerCase(),
    cleanPostContent(input.content).toLowerCase(),
  ].join("\n");
  const digest = createHash("sha256").update(normalized).digest("hex").slice(0, 32);
  return `hash:${digest}`;
}

export function computeMaterialDedupKey(input: {
  sourceTopicItemId?: string | null;
  sourceNoteId?: string | null;
  legacyId?: string | null;
  kind: string;
  title: string;
  content: string;
  objectKey?: string;
}): string {
  if (input.sourceTopicItemId?.trim()) return `topic:${input.sourceTopicItemId.trim()}:${input.kind}`;
  if (input.sourceNoteId?.trim()) return `xhs:${input.sourceNoteId.trim()}:${input.kind}`;
  if (input.legacyId?.trim()) return `legacy:${input.legacyId.trim()}:${input.kind}`;
  const normalized = [
    input.kind,
    input.title.trim().toLowerCase(),
    cleanPostContent(input.content).toLowerCase(),
    input.objectKey ?? "",
  ].join("\n");
  const digest = createHash("sha256").update(normalized).digest("hex").slice(0, 32);
  return `content:${input.kind}:${digest}`;
}

export async function downloadXhsImagesToMedia(
  urls: readonly string[],
  prefix: "topic" | "mat",
  limit = 12,
): Promise<StoredMediaRef[]> {
  const targets = [...new Set(urls)].slice(0, limit);
  if (!targets.length) return [];

  const results: Array<StoredMediaRef | null> = new Array(targets.length).fill(null);
  const createdKeys: string[] = [];
  let cursor = 0;
  const concurrency = Math.min(3, targets.length);

  try {
    await Promise.all(
      Array.from({ length: concurrency }, async () => {
        while (cursor < targets.length) {
          const idx = cursor;
          cursor += 1;
          const url = targets[idx]!;
          try {
            const { bytes } = await fetchCapturedXhsImage(url, 10 * 1024 * 1024);
            const mime = detectLibraryImageMime(bytes);
            if (!mime) continue;
            const objectKey = `${prefix}-${randomUUID()}`;
            await storeMedia(objectKey, mime, bytes);
            createdKeys.push(objectKey);
            results[idx] = {
              objectKey,
              mime,
              size: bytes.length,
              role: idx === 0 ? "cover" : "media",
              originalUrl: url.slice(0, 1500),
            };
          } catch {
            // Skip individual image download failure so valid note text is still preserved.
          }
        }
      }),
    );
    return results.filter((item): item is StoredMediaRef => item !== null);
  } catch (error) {
    await Promise.allSettled(createdKeys.map((key) => deleteMedia(key)));
    throw error;
  }
}

export async function copyMediaRefs(
  refs: readonly StoredMediaRef[],
  prefix: "topic" | "mat",
): Promise<StoredMediaRef[]> {
  if (!refs.length) return [];
  const copied: StoredMediaRef[] = [];
  try {
    for (const ref of refs) {
      const bytes = await mediaBytes(ref.objectKey).catch(() => null);
      if (!bytes) continue;
      const objectKey = `${prefix}-${randomUUID()}`;
      await storeMedia(objectKey, ref.mime, bytes);
      copied.push({
        objectKey,
        mime: ref.mime,
        size: bytes.length,
        ...(ref.role ? { role: ref.role } : {}),
        ...(ref.filename ? { filename: ref.filename } : {}),
        ...(ref.originalUrl ? { originalUrl: ref.originalUrl } : {}),
      });
    }
    return copied;
  } catch (error) {
    await cleanupStoredMedia(copied);
    throw error;
  }
}

export async function cleanupStoredMedia(refs: readonly StoredMediaRef[]): Promise<void> {
  if (!refs.length) return;
  await Promise.allSettled(refs.map((ref) => deleteMedia(ref.objectKey)));
}

export function isLegacyLocalImagePath(value: unknown): value is string {
  return typeof value === "string" && /^\/imported-media\/[a-f0-9]{24}\.(jpg|png|webp|gif|avif)$/.test(value);
}

export async function importLegacyImages(paths: readonly string[], prefix: "topic" | "mat") {
  const refs: StoredMediaRef[] = [];
  try {
    for (const path of [...new Set(paths)].filter(isLegacyLocalImagePath).slice(0, 12)) {
      const filename = basename(path);
      const file = resolve("web", "public", "imported-media", filename);
      const info = await stat(file).catch(() => null);
      if (!info?.isFile() || info.size > 10 * 1024 * 1024) continue;
      const bytes = await readFile(file).catch(() => null);
      if (!bytes) continue;
      const mime = detectLibraryImageMime(bytes);
      if (!mime) continue;
      const objectKey = `${prefix}-${randomUUID()}`;
      await storeMedia(objectKey, mime, bytes);
      refs.push({ objectKey, mime, filename, size: bytes.length, role: refs.length ? "media" : "cover" });
    }
    return refs;
  } catch (error) {
    await cleanupStoredMedia(refs);
    throw error;
  }
}

export function escapeLikeTerm(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}
