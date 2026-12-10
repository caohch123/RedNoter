import type { Prisma, TopicItem } from "@prisma/client";
import { db } from "./config.js";
import {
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

export async function saveExtensionCapture(input: {
  ownerId: string;
  post: CapturedPost;
  categoryId?: string | null;
  watchId?: string | null;
}) {
  const { ownerId, post, categoryId, watchId } = input;
  const sourceUrl = `https://www.xiaohongshu.com/explore/${post.id}`;
  const title = truncateCodePoints(post.title || post.content.split("\n")[0] || "小红书笔记", 200);
  const content = truncateCodePoints(cleanPostContent(post.content), 12000);
  const author = truncateCodePoints(post.author, 100);
  const tags = normalizeLibraryTags(post.tags);
  const dedupKey = computeTopicDedupKey({ sourceNoteId: post.id, sourceUrl, title, author, content });
  const unique = { ownerId_dedupKey: { ownerId, dedupKey } };

  const previous = await db.topicItem.findUnique({ where: unique, select: { mediaRefs: true } });
  const expected = new Set(post.urls).size;
  const downloaded = parseStoredMediaRefs(previous?.mediaRefs).length < expected
    ? await downloadXhsImagesToMedia(post.urls, "topic", 18)
    : [];

  try {
    const result = await db.$transaction(async (tx) => {
      const lockKey = JSON.stringify([ownerId, dedupKey]);
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`;
      const existing = await tx.topicItem.findUnique({ where: unique });
      const currentRefs = parseStoredMediaRefs(existing?.mediaRefs);
      const newRefs = downloaded.filter((ref) => !currentRefs.some((current) => current.originalUrl === ref.originalUrl));
      const refs = [...currentRefs, ...newRefs].slice(0, 18);
      const used = newRefs.slice(0, Math.max(0, 18 - currentRefs.length));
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
            ...(used.length ? { mediaRefs: refs as Prisma.InputJsonValue } : {}),
          },
        })
        : await tx.topicItem.create({
          data: {
            ownerId, ...assigned, dedupKey, title, content, author, tags,
            sourceType: "xhs_extension", sourceNoteId: post.id, sourceUrl, noteType: post.noteType,
            likes: post.likes ?? 0, heatScore: computeTopicHeatScore({ likes: post.likes }),
            mediaRefs: refs as Prisma.InputJsonValue,
            metadata: { platform: "xiaohongshu" },
          },
        });
      if (watchId) {
        await tx.topicWatch.update({
          where: { id: watchId },
          data: { itemCount: await tx.topicItem.count({ where: { ownerId, watchId, status: "active" } }) },
        });
      }
      return { item, created: !existing, used, imagesFailed: Math.max(0, expected - refs.length) };
    });
    await cleanupStoredMedia(downloaded.filter((ref) => !result.used.includes(ref)));
    return { item: topicItemView(result.item), created: result.created, imagesFailed: result.imagesFailed };
  } catch (error) {
    await cleanupStoredMedia(downloaded);
    throw error;
  }
}
