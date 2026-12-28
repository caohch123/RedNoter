import { z } from "zod";
import { parseCount } from "./xhs.js";

const count = z.union([z.number(), z.string().max(40)]).nullish()
  .transform((value) => {
    const parsed = parseCount(value);
    return parsed === null ? null : Math.min(parsed, 100_000_000);
  });

const capturedPost = z.object({
  id: z.string().regex(/^[a-f\d]{24}$/i).transform((id) => id.toLowerCase()),
  title: z.string().trim().max(1000).default(""),
  content: z.string().trim().max(24_000).default(""),
  author: z.string().trim().max(250).default(""),
  noteType: z.enum(["image", "video"]).default("image"),
  likes: count,
  tags: z.array(z.string().max(100)).max(40).default([]),
  urls: z.array(z.string().max(2048)).max(18).default([]),
}).refine((post) => Boolean(post.title || post.content || post.urls.length), "采集结果没有可导入的内容");

export const extensionCaptureSchema = z.object({
  retryItemId: z.uuid().optional(),
  expectedOwnerId: z.uuid().optional(),
  categoryId: z.uuid().nullish(),
  watchId: z.uuid().nullish(),
  posts: z.array(capturedPost).min(1).max(10),
});

export type CapturedPost = z.output<typeof capturedPost>;

const CHROME_EXTENSION_ORIGIN_RE = /^chrome-extension:\/\/([a-p]{32})$/i;
const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

export function isTrustedExtensionOrigin(
  origin: string | undefined,
  appOrigin: string,
  allowedExtensionIds: readonly string[],
): boolean {
  if (typeof origin !== "string") return false;
  const match = origin.match(CHROME_EXTENSION_ORIGIN_RE);
  if (!match) return false;
  const extId = match[1]!.toLowerCase();
  if (allowedExtensionIds.length > 0) {
    return allowedExtensionIds.includes(extId);
  }
  try {
    return LOCAL_HOSTNAMES.has(new URL(appOrigin).hostname);
  } catch {
    return false;
  }
}

export class SlidingWindowLimiter {
  private readonly hits = new Map<string, number[]>();

  constructor(private readonly windowMs: number) {}

  consume(key: string, limit: number, now = Date.now()): boolean {
    const cutoff = now - this.windowMs;
    if (this.hits.size > 5000) {
      for (const [k, list] of this.hits) {
        if (!list.some((ts) => ts > cutoff)) this.hits.delete(k);
      }
    }
    const recent = (this.hits.get(key) ?? []).filter((ts) => ts > cutoff);
    if (recent.length >= limit) {
      this.hits.set(key, recent);
      return false;
    }
    recent.push(now);
    this.hits.set(key, recent);
    return true;
  }
}
