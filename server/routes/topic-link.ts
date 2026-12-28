import type { Prisma, TopicItem } from "@prisma/client";
import type { FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { db } from "../config.js";
import { invalid } from "../http-helpers.js";
import {
  cleanPostContent,
  cleanupStoredMedia,
  computeTopicDedupKey,
  computeTopicHeatScore,
  downloadXhsImagesToMedia,
  isReservedLibraryName,
  normalizeLibraryTags,
  parseStoredMediaRefs,
  truncateCodePoints,
} from "../library-media.js";
import { topicItemView } from "../topic-items.js";
import { extractXhsLink, fetchXhsNoteByUrl, type DirectParsedXhsNote } from "../xhs.js";
import { requireTopicCategory } from "./topic-catalog.js";

const linkSchema = z.object({
  urlText: z.string().trim().min(1, "请粘贴小红书链接或分享文案").max(2000),
  categoryId: z.uuid().nullable().optional(),
  newCategoryName: z.string().trim().min(1, "请填写分类名称").max(40).optional(),
  manual: z.object({
    title: z.string().trim().min(1, "请填写笔记标题").max(200),
    content: z.string().max(12000).default(""),
    author: z.string().trim().max(100).default(""),
    tags: z.array(z.string().max(40)).max(20).default([]),
  }).optional(),
});

type LinkRequest = z.output<typeof linkSchema>;
type ManualNote = NonNullable<LinkRequest["manual"]>;

async function resolveLinkCategory(ownerId: string, { categoryId, newCategoryName }: LinkRequest) {
  if (categoryId) {
    await requireTopicCategory(ownerId, categoryId);
    return categoryId;
  }
  if (!newCategoryName) return null;
  if (isReservedLibraryName(newCategoryName)) {
    throw invalid("该分类名称为系统保留名称，请换一个名称");
  }
  const existing = await db.topicCategory.findFirst({
    where: { ownerId, name: newCategoryName },
    select: { id: true },
  });
  if (existing) return existing.id;
  const created = await db.topicCategory.create({
    data: { ownerId, name: newCategoryName },
    select: { id: true },
  });
  return created.id;
}

function normalizeNote(note: ManualNote | DirectParsedXhsNote) {
  return {
    title: truncateCodePoints(note.title, 200),
    content: truncateCodePoints(cleanPostContent(note.content), 12000),
    author: truncateCodePoints(note.author, 100),
    tags: normalizeLibraryTags(note.tags, 20),
  };
}

async function saveManualNote(ownerId: string, urlText: string, manual: ManualNote, resolvedCategoryId: string | null) {
  let sourceUrl: string | null = null;
  let sourceNoteId: string | null = null;
  try {
    sourceUrl = extractXhsLink(urlText);
    const match = new URL(sourceUrl).pathname.match(/\/([a-f0-9]{24})\/?$/i);
    if (match?.[1]) sourceNoteId = match[1].toLowerCase();
  } catch {
    // 允许纯手动录入或非标准链接附带说明
  }
  const { title, content, author, tags } = normalizeNote(manual);
  const dedupKey = computeTopicDedupKey({ sourceNoteId, sourceUrl, title, author, content });
  const existing = await db.topicItem.findUnique({ where: { ownerId_dedupKey: { ownerId, dedupKey } } });
  const saved = existing
    ? await db.topicItem.update({
      where: { id: existing.id },
      data: {
        title,
        content: content || existing.content,
        author: author || existing.author,
        tags: tags.length ? tags : existing.tags,
        ...(resolvedCategoryId ? { categoryId: resolvedCategoryId } : {}),
        ...(sourceUrl && !existing.sourceUrl ? { sourceUrl } : {}),
      },
    })
    : await db.topicItem.create({
      data: {
        ownerId,
        categoryId: resolvedCategoryId,
        dedupKey,
        sourceType: sourceUrl ? "xhs_link" : "manual",
        sourceNoteId,
        sourceUrl,
        title,
        content: content || title,
        author,
        tags,
      },
    });
  return { item: topicItemView(saved), created: !existing, imagesFailed: 0 };
}

function linkedNoteUpdates(parsed: DirectParsedXhsNote, note: ManualNote, existing: TopicItem, resolvedCategoryId: string | null) {
  const { title, content, author, tags } = note;
  return {
    ...(resolvedCategoryId ? { categoryId: resolvedCategoryId } : {}),
    ...(title ? { title } : {}),
    ...(content ? { content } : {}),
    ...(author ? { author } : {}),
    ...(tags.length ? { tags } : {}),
    ...(parsed.likes === null ? {} : { likes: parsed.likes }),
    ...(parsed.favorites === null ? {} : { favorites: parsed.favorites }),
    ...(parsed.comments === null ? {} : { comments: parsed.comments }),
    ...(parsed.shares === null ? {} : { shares: parsed.shares }),
    heatScore: Math.max(existing.heatScore, computeTopicHeatScore(parsed)),
  };
}

async function importFetchedNote(ownerId: string, parsed: DirectParsedXhsNote, resolvedCategoryId: string | null, reply: FastifyReply) {
  const note = normalizeNote(parsed);
  const { title, content, author, tags } = note;
  const dedupKey = computeTopicDedupKey({
    sourceNoteId: parsed.noteId,
    sourceUrl: parsed.url,
    title,
    author,
    content,
  });
  const unique = { ownerId_dedupKey: { ownerId, dedupKey } };
  const previous = await db.topicItem.findUnique({ where: unique, select: { mediaRefs: true } });
  const expected = parsed.imageUrls.length;
  const downloaded = parseStoredMediaRefs(previous?.mediaRefs).length < expected
    ? await downloadXhsImagesToMedia(parsed.imageUrls, "topic", 18)
    : [];

  try {
    // Re-read after the downloads so we keep any images saved by a concurrent import.
    const existing = await db.topicItem.findUnique({ where: unique });
    const currentRefs = parseStoredMediaRefs(existing?.mediaRefs);
    const newRefs = downloaded.filter((ref) => !currentRefs.some((cur) => cur.originalUrl === ref.originalUrl));
    const refs = [...currentRefs, ...newRefs].slice(0, 18);
    const used = newRefs.slice(0, Math.max(0, 18 - currentRefs.length));

    const saved = existing
      ? await db.topicItem.update({
        where: { id: existing.id },
        data: {
          ...linkedNoteUpdates(parsed, note, existing, resolvedCategoryId),
          ...(used.length ? { mediaRefs: refs as Prisma.InputJsonValue } : {}),
        },
      })
      : await db.topicItem.create({
        data: {
          ownerId,
          categoryId: resolvedCategoryId,
          dedupKey,
          sourceType: "xhs_link",
          sourceNoteId: parsed.noteId,
          sourceUrl: parsed.url,
          noteType: parsed.noteType,
          title,
          content: content || title,
          author,
          tags,
          likes: parsed.likes ?? 0,
          favorites: parsed.favorites,
          comments: parsed.comments,
          shares: parsed.shares,
          heatScore: computeTopicHeatScore(parsed),
          mediaRefs: refs as Prisma.InputJsonValue,
          metadata: { platform: "xiaohongshu" },
        },
      });
    await cleanupStoredMedia(downloaded.filter((ref) => !used.includes(ref)));
    return reply.code(existing ? 200 : 201).send({
      item: topicItemView(saved),
      created: !existing,
      imagesFailed: Math.max(0, expected - refs.length),
    });
  } catch (error) {
    await cleanupStoredMedia(downloaded);
    throw error;
  }
}

export async function importTopicLink(ownerId: string, req: FastifyRequest, reply: FastifyReply) {
  const body = linkSchema.parse(req.body);
  const categoryId = await resolveLinkCategory(ownerId, body);
  if (body.manual) {
    const result = await saveManualNote(ownerId, body.urlText, body.manual, categoryId);
    return reply.code(result.created ? 201 : 200).send(result);
  }
  const parsed = await fetchXhsNoteByUrl(body.urlText);
  return importFetchedNote(ownerId, parsed, categoryId, reply);
}
