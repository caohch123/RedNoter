import { ApiError } from "./http-helpers.js";
import type { Prisma, TopicItem } from "@prisma/client";
import { db } from "./config.js";
import {
  type StoredMediaRef,
  cleanPostContent,
  computeTopicDedupKey,
  computeTopicHeatScore,
  cleanupStoredMedia,
  downloadXhsImagesToMedia,
  normalizeLibraryTags,
  parseStoredMediaRefs,
  truncateCodePoints,
} from "./library-media.js";
import type { CapturedPost } from "./extension-capture.js";

export function topicItemView(item: TopicItem) {
  const mediaRefs = parseStoredMediaRefs(item.mediaRefs);
  const mediaUrls = mediaRefs.map((_, index) => `/api/v1/creation/topics/items/${item.id}/media/${index}`);
  return {
    id: item.id,
    categoryId: item.categoryId,
    watchId: item.watchId,
    sourceType: item.sourceType,
    sourceNoteId: item.sourceNoteId,
    sourceUrl: item.sourceUrl,
    title: item.title,
    content: item.content,
    author: item.author,
    authorId: item.authorId,
    noteType: item.noteType === "video" ? ("video" as const) : ("image" as const),
    tags: item.tags,
    likes: item.likes,
    favorites: item.favorites,
    comments: item.comments,
    shares: item.shares,
    heatScore: item.heatScore,
    publishedAt: item.publishedAt,
    mediaCount: mediaRefs.length,
    mediaUrls,
    status: item.status === "archived" ? ("archived" as const) : ("active" as const),
    savedMaterialId: item.savedMaterialId,
    metadata: (item.metadata as Record<string, unknown> | null) ?? null,
    createdAt: item.createdAt.toISOString(),
    updatedAt: item.updatedAt.toISOString(),
  };
}

// The host and signed query can change when the same note is opened again.
export function imageIdentity(url: string) {
  try {
    const parsed = new URL(url);
    if (parsed.hostname.endsWith(".xhscdn.com")) return parsed.pathname.split("!")[0];
  } catch { /* Invalid URLs are rejected by the downloader. */ }
  return url;
}

export function mergeCaptureImages(order: string[], current: StoredMediaRef[], downloads: StoredMediaRef[]) {
  const ranks = new Map(order.map((id, index) => [id, index]));
  const seen = new Set(current.map(ref => imageIdentity(ref.originalUrl ?? "")));
  const used = downloads.filter(ref => {
    const key = imageIdentity(ref.originalUrl ?? "");
    if (seen.has(key) || !ranks.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, Math.max(0, 18 - current.length));
  const rank = (ref: StoredMediaRef) => ranks.get(imageIdentity(ref.originalUrl ?? "")) ?? Infinity;
  const refs = [...current, ...used].sort((a, b) => rank(a) - rank(b))
    .map((ref, i) => ({ ...ref, role: i === 0 ? "cover" as const : "media" as const }));
  const present = new Set(refs.map(rank));
  const failedIndices = order.flatMap((_, i) => present.has(i) ? [] : [i]);
  return { refs, used, failedIndices };
}

export async function saveExtensionCapture(input: {
  ownerId: string;
  post: CapturedPost;
  categoryId?: string | null;
  watchId?: string | null;
  retryItemId?: string;
}) {
  const { ownerId, post, categoryId, watchId } = input;
  const sourceUrl = `https://www.xiaohongshu.com/explore/${post.id}`;
  const title = truncateCodePoints(post.title || post.content.split("\n")[0] || "小红书笔记", 200);
  const content = truncateCodePoints(cleanPostContent(post.content), 12000);
  const author = truncateCodePoints(post.author, 100);
  const tags = normalizeLibraryTags(post.tags);
  const dedupKey = computeTopicDedupKey({ sourceNoteId: post.id, sourceUrl, title, author, content });
  const unique = { ownerId_dedupKey: { ownerId, dedupKey } };

  const targets = new Map(post.urls.map(url => [imageIdentity(url), url]));
  const order = [...targets.keys()];
  function validateRetry(row: TopicItem | null) {
    if (!input.retryItemId) return;
    const saved = (row?.metadata as Prisma.JsonObject | null)?.captureOrder;
    if (row?.id !== input.retryItemId || JSON.stringify(saved) !== JSON.stringify(order)) {
      throw new ApiError(409, "CAPTURE_CHANGED", "该笔记已删除或图片已变更，请刷新笔记后重新采集。");
    }
  }
  const previous = await db.topicItem.findUnique({ where: unique });
  validateRetry(previous);
  const stored = parseStoredMediaRefs(previous?.mediaRefs);
  for (const ref of stored) targets.delete(imageIdentity(ref.originalUrl ?? ""));
  const downloaded = await downloadXhsImagesToMedia([...targets.values()], "topic", 18);

  try {
    const result = await db.$transaction(async (tx) => {
      const lockKey = JSON.stringify([ownerId, dedupKey]);
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`;
      const existing = await tx.topicItem.findUnique({ where: unique });
      const currentRefs = parseStoredMediaRefs(existing?.mediaRefs);
      validateRetry(existing);
      const { refs, used, failedIndices } = mergeCaptureImages(order, currentRefs, downloaded);
      const metadata: Prisma.InputJsonObject = {
        ...((existing?.metadata as Prisma.JsonObject | null) ?? { platform: "xiaohongshu" }),
        captureOrder: order,
      };
      if (input.retryItemId && existing) {
        const item = used.length ? await tx.topicItem.update({
          where: { id: existing.id }, data: { mediaRefs: refs },
        }) : existing;
        return { item, created: false, used, failedIndices };
      }
      const assigned = {
        ...(categoryId ? { categoryId } : {}),
        ...(watchId ? { watchId } : {}),
      };
      const item = existing
        ? await tx.topicItem.update({
          where: { id: existing.id },
          data: {
            ...assigned,
            ...(post.title ? { title } : {}),
            ...(content ? { content } : {}),
            ...(author ? { author } : {}),
            ...(tags.length ? { tags } : {}),
            ...(post.likes === null ? {} : { likes: post.likes, heatScore: Math.max(existing.heatScore, computeTopicHeatScore({ likes: post.likes })) }),
            ...(order.length ? { metadata, mediaRefs: refs } : {}),
          },
        })
        : await tx.topicItem.create({
          data: {
            ownerId, ...assigned, dedupKey, title, content, author, tags,
            sourceType: "xhs_extension", sourceNoteId: post.id, sourceUrl, noteType: post.noteType,
            likes: post.likes ?? 0, heatScore: computeTopicHeatScore({ likes: post.likes }),
            mediaRefs: refs as Prisma.InputJsonValue,
            metadata,
          },
        });
      if (watchId) {
        await tx.topicWatch.update({
          where: { id: watchId },
          data: { itemCount: await tx.topicItem.count({ where: { ownerId, watchId, status: "active" } }) },
        });
      }
      return { item, created: !existing, used, failedIndices };
    });
    await cleanupStoredMedia(downloaded.filter((ref) => !result.used.includes(ref)));
    return { item: topicItemView(result.item), created: result.created, imagesFailed: result.failedIndices.length, failedIndices: result.failedIndices };
  } catch (error) {
    await cleanupStoredMedia(downloaded);
    throw error;
  }
}
