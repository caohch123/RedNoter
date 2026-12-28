import { Prisma, type TopicItem } from "@prisma/client";
import type { FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { db } from "../config.js";
import { invalid, missing } from "../http-helpers.js";
import {
  cleanPostContent,
  cleanupStoredMedia,
  computeTopicDedupKey,
  computeTopicHeatScore,
  importLegacyImages,
  isLegacyLocalImagePath,
  isReservedLibraryName,
  normalizeLibraryTags,
  truncateCodePoints,
} from "../library-media.js";
import { topicItemView } from "../topic-items.js";
import { requireTopicCategory, requireTopicWatch, rethrowCatalogConflict } from "./topic-catalog.js";

const importItemSchema = z.object({
  id: z.string().trim().max(200).optional(),
  title: z.string().trim().min(1, "请填写标题").max(200),
  content: z.string().max(12000).default(""),
  author: z.string().trim().max(100).default(""),
  likes: z.number().int().min(0).max(100_000_000).default(0),
  favorites: z.number().int().min(0).max(100_000_000).nullable().optional(),
  comments: z.number().int().min(0).max(100_000_000).nullable().optional(),
  shares: z.number().int().min(0).max(100_000_000).nullable().optional(),
  tags: z.array(z.string().max(40)).max(30).optional(),
  images: z.array(z.string().max(1500)).max(30).optional(),
  sourceNoteId: z.string().trim().max(100).optional(),
  sourceUrl: z.string().trim().max(1500).optional(),
  noteType: z.enum(["image", "video"]).default("image"),
  publishedAt: z.string().trim().max(64).optional(),
  categoryId: z.uuid().nullable().optional(),
  categoryName: z.string().trim().max(40).optional(),
});

const importCategorySchema = z.object({
  id: z.string().trim().min(1).max(60).optional(),
  name: z.string().trim().min(1).max(40),
  keywords: z.array(z.string().trim().min(1).max(40)).max(30).default([]),
});

const importSchema = z.object({
  items: z.array(importItemSchema).max(500).default([]),
  categories: z.array(importCategorySchema).max(100).optional(),
  categoryId: z.uuid().nullable().optional(),
  watchId: z.uuid().nullable().optional(),
  source: z.enum(["manual", "json", "legacy_local"]).default("json"),
});

type ImportRequest = z.output<typeof importSchema>;
type ImportItem = z.output<typeof importItemSchema>;
type ImportCategory = z.output<typeof importCategorySchema>;

function validateImportCategories(body: ImportRequest, ownedCatIds: Set<string>) {
  const declaredCategorySlugs = new Set(
    (body.categories ?? []).map((c) => c.id).filter((id): id is string => Boolean(id)),
  );
  for (const rawItem of body.items) {
    if (rawItem.categoryId && !ownedCatIds.has(rawItem.categoryId) && !declaredCategorySlugs.has(rawItem.categoryId)) {
      throw missing("未找到话题分类");
    }
  }

  for (const rawCat of body.categories ?? []) {
    if (isReservedLibraryName(rawCat.name) || (rawCat.id && isReservedLibraryName(rawCat.id))) {
      throw invalid("分类名称不能使用系统保留词");
    }
  }
}

async function writeImportCategories(
  ownerId: string,
  categories: ImportCategory[],
  existingNames: ReadonlyMap<string, string>,
  startOrder: number,
) {
  try {
    return await db.$transaction(async (tx) => {
      const categoryNameMap = new Map(existingNames);
      let categoriesCreatedCount = 0;
      for (const [index, rawCat] of categories.entries()) {
        const keywords = normalizeLibraryTags(rawCat.keywords, 30, 40);
        const existingId = categoryNameMap.get(rawCat.name) ?? (rawCat.id ? categoryNameMap.get(rawCat.id) : undefined);
        if (existingId) {
          await tx.topicCategory.update({
            where: { id: existingId },
            data: { keywords, ...(rawCat.id ? { slug: rawCat.id } : {}) },
          });
          categoryNameMap.set(rawCat.name, existingId);
          if (rawCat.id) categoryNameMap.set(rawCat.id, existingId);
        } else {
          const created = await tx.topicCategory.create({
            data: {
              ownerId,
              slug: rawCat.id ?? null,
              name: rawCat.name,
              keywords,
              sortOrder: startOrder + index,
            },
          });
          categoriesCreatedCount++;
          categoryNameMap.set(created.name, created.id);
          if (created.slug) categoryNameMap.set(created.slug, created.id);
        }
      }
      return { categoryNameMap, categoriesCreatedCount };
    });
  } catch (error) {
    rethrowCatalogConflict(error, "同名分类已存在");
  }
}

function mapCategoryId(id: string | null | undefined, names: Map<string, string>) {
  return id ? names.get(id) ?? id : null;
}

async function resolveImportCategories(ownerId: string, body: ImportRequest) {
  const existingNames = new Map<string, string>();
  const existingCats = await db.topicCategory.findMany({ where: { ownerId } });
  const ownedCatIds = new Set(existingCats.map((cat) => cat.id));
  for (const cat of existingCats) {
    existingNames.set(cat.name, cat.id);
    if (cat.slug) existingNames.set(cat.slug, cat.id);
  }
  validateImportCategories(body, ownedCatIds);

  // Declared IDs are slugs. Resolve them to the owner's database IDs before saving any items.
  const { categoryNameMap, categoriesCreatedCount } = body.categories?.length
    ? await writeImportCategories(ownerId, body.categories, existingNames, existingCats.length)
    : { categoryNameMap: existingNames, categoriesCreatedCount: 0 };
  const mappedCategoryIds = [...new Set(
    body.items
      .map((rawItem) => mapCategoryId(rawItem.categoryId, categoryNameMap))
      .filter((id): id is string => Boolean(id)),
  )];
  if (mappedCategoryIds.length) {
    const owned = await db.topicCategory.findMany({
      where: { id: { in: mappedCategoryIds }, ownerId },
      select: { id: true },
    });
    if (owned.length !== mappedCategoryIds.length) {
      throw missing("未找到话题分类");
    }
  }
  return { categoryNameMap, categoriesCreatedCount };
}

function prepareImportItem(rawItem: ImportItem, body: ImportRequest, categoryNameMap: Map<string, string>) {
  const title = truncateCodePoints(rawItem.title.trim(), 200);
  const content = truncateCodePoints(cleanPostContent(rawItem.content), 12000);
  const tags = normalizeLibraryTags(rawItem.tags, 20);
  const legacyImages = (rawItem.images ?? []).filter(isLegacyLocalImagePath);
  const dedupKey = computeTopicDedupKey({
    sourceNoteId: rawItem.sourceNoteId,
    sourceUrl: rawItem.sourceUrl,
    legacyId: rawItem.id,
    title,
    author: rawItem.author,
    content,
  });
  const resolvedCategoryId = mapCategoryId(rawItem.categoryId, categoryNameMap)
    ?? (rawItem.categoryName ? categoryNameMap.get(rawItem.categoryName) : undefined)
    ?? body.categoryId
    ?? null;
  const heatScore = computeTopicHeatScore(rawItem);
  return { rawItem, title, content, tags, legacyImages, dedupKey, resolvedCategoryId, heatScore };
}

type PreparedItem = ReturnType<typeof prepareImportItem>;

function updateImportedTopic(existing: TopicItem, item: PreparedItem, watchId: ImportRequest["watchId"]) {
  const { rawItem, title, content, tags, legacyImages, heatScore, resolvedCategoryId } = item;
  return db.topicItem.update({
    where: { id: existing.id },
    data: {
      title,
      content: content || existing.content,
      author: truncateCodePoints(rawItem.author, 100) || existing.author,
      tags: tags.length ? tags : existing.tags,
      likes: Math.max(rawItem.likes, existing.likes),
      favorites: rawItem.favorites ?? existing.favorites,
      comments: rawItem.comments ?? existing.comments,
      shares: rawItem.shares ?? existing.shares,
      heatScore: Math.max(heatScore, existing.heatScore),
      ...(resolvedCategoryId ? { categoryId: resolvedCategoryId } : {}),
      ...(watchId ? { watchId } : {}),
      ...(legacyImages.length ? {
        metadata: {
          ...((existing.metadata as Record<string, unknown> | null) ?? {}),
          legacyImages,
        } as Prisma.InputJsonValue,
      } : {}),
    },
  });
}

async function createImportedTopic(ownerId: string, item: PreparedItem, body: ImportRequest) {
  const { rawItem, title, content, tags, legacyImages, dedupKey, heatScore, resolvedCategoryId } = item;
  const images = body.source === "legacy_local" ? await importLegacyImages(legacyImages, "topic") : [];
  return db.topicItem.create({
    data: {
      ownerId,
      categoryId: resolvedCategoryId,
      watchId: body.watchId ?? null,
      dedupKey,
      sourceType: body.source,
      sourceNoteId: rawItem.sourceNoteId ?? null,
      sourceUrl: rawItem.sourceUrl ?? null,
      title,
      content: content || title,
      author: truncateCodePoints(rawItem.author, 100),
      noteType: rawItem.noteType,
      tags,
      likes: rawItem.likes,
      favorites: rawItem.favorites ?? null,
      comments: rawItem.comments ?? null,
      shares: rawItem.shares ?? null,
      heatScore,
      publishedAt: rawItem.publishedAt ?? null,
      mediaRefs: images as Prisma.InputJsonValue,
      ...(legacyImages.length || rawItem.id ? {
        metadata: {
          ...(rawItem.id ? { legacyId: rawItem.id } : {}),
          ...(legacyImages.length ? { legacyImages } : {}),
        } as Prisma.InputJsonValue,
      } : {}),
    },
  }).catch(async (error) => { await cleanupStoredMedia(images); throw error; });
}

export async function importTopicItems(ownerId: string, req: FastifyRequest, reply: FastifyReply) {
  const body = importSchema.parse(req.body);
  if (!body.items.length && !body.categories?.length) {
    throw invalid("请提供要导入的话题条目或分类");
  }
  await requireTopicCategory(ownerId, body.categoryId);
  await requireTopicWatch(ownerId, body.watchId, "没有找到所选追踪话题");
  const { categoryNameMap, categoriesCreatedCount } = await resolveImportCategories(ownerId, body);

  const savedItems: TopicItem[] = [];
  let createdCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;

  // Process sequentially so a duplicate later in the same request sees the earlier write.
  for (const rawItem of body.items) {
    const item = prepareImportItem(rawItem, body, categoryNameMap);
    const existing = await db.topicItem.findUnique({
      where: { ownerId_dedupKey: { ownerId, dedupKey: item.dedupKey } },
    });
    if (!existing) {
      savedItems.push(await createImportedTopic(ownerId, item, body));
      createdCount++;
    } else if (body.source === "legacy_local") {
      savedItems.push(existing);
      skippedCount++;
    } else {
      savedItems.push(await updateImportedTopic(existing, item, body.watchId));
      updatedCount++;
    }
  }

  return reply.code(createdCount > 0 ? 201 : 200).send({
    items: savedItems.map(topicItemView),
    createdCount,
    updatedCount,
    skippedCount,
    categoriesCreatedCount,
  });
}
