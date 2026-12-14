import { Prisma, type TopicCategory, type TopicItem, type TopicWatch } from "@prisma/client";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { db, env } from "../config.js";
import { ApiError, invalid, missing, sendMedia } from "../http-helpers.js";
import {
  cleanPostContent,
  cleanupStoredMedia,
  computeMaterialDedupKey,
  computeTopicDedupKey,
  computeTopicHeatScore,
  copyMediaRefs,
  downloadXhsImagesToMedia,
  escapeLikeTerm,
  importLegacyImages,
  isLegacyLocalImagePath,
  isReservedLibraryName,
  normalizeLibraryTags,
  parseStoredMediaRefs,
  truncateCodePoints,
} from "../library-media.js";
import { materialItemView, type MaterialKind } from "../material-views.js";
import { saveExtensionCapture, topicItemView } from "../topic-items.js";
import { extensionCaptureSchema, SlidingWindowLimiter } from "../extension-capture.js";
import { extractXhsLink, fetchXhsNoteByUrl } from "../xhs.js";

const extensionCaptureLimiter = new SlidingWindowLimiter(60_000);

const idParam = z.object({ id: z.uuid() });
const materialKindSchema = z.enum(["post", "title", "body", "selling_point", "image", "video"]);

function categoryView(cat: TopicCategory, itemCount = 0) {
  return {
    id: cat.id,
    slug: cat.slug,
    name: cat.name,
    keywords: cat.keywords,
    color: cat.color,
    sortOrder: cat.sortOrder,
    itemCount,
    createdAt: cat.createdAt.toISOString(),
    updatedAt: cat.updatedAt.toISOString(),
  };
}

function watchView(watch: TopicWatch) {
  return {
    id: watch.id,
    keyword: watch.keyword,
    categoryId: watch.categoryId,
    note: watch.note,
    itemCount: watch.itemCount,
    createdAt: watch.createdAt.toISOString(),
    updatedAt: watch.updatedAt.toISOString(),
  };
}

async function saveSplitTopicImages(
  ownerId: string,
  topicItem: TopicItem,
  folderId: string | null | undefined,
  tags: string[],
): Promise<number> {
  const imageRefs = parseStoredMediaRefs(topicItem.mediaRefs).filter((ref) => ref.mime.startsWith("image/"));
  if (!imageRefs.length) return 0;

  let savedCount = 0;
  for (const [index, ref] of imageRefs.entries()) {
    const imgDedupKey = `topic-img:${topicItem.id}:${index}`;
    const existingImg = await db.materialItem.findUnique({
      where: { ownerId_dedupKey: { ownerId, dedupKey: imgDedupKey } },
    });

    if (existingImg) {
      if (folderId !== undefined && existingImg.folderId !== folderId) {
        await db.materialItem.update({
          where: { id: existingImg.id },
          data: { folderId: folderId ?? null },
        });
      }
      savedCount += 1;
      continue;
    }

    const copied = await copyMediaRefs([ref], "mat");
    if (!copied.length) continue;

    const imgTitle = truncateCodePoints(
      imageRefs.length > 1 ? `${topicItem.title} · 图 ${index + 1}` : topicItem.title,
      200,
    );
    try {
      await db.materialItem.create({
        data: {
          ownerId,
          folderId: folderId ?? null,
          dedupKey: imgDedupKey,
          kind: "image",
          title: imgTitle,
          content: "",
          summary: `${topicItem.author ? `${topicItem.author} · ` : ""}来源配图`,
          tags,
          sourceType: "topic",
          sourceTopicItemId: topicItem.id,
          sourceNoteId: topicItem.sourceNoteId,
          sourceUrl: topicItem.sourceUrl,
          author: topicItem.author,
          likes: topicItem.likes,
          mediaRefs: copied as Prisma.InputJsonValue,
        },
      });
      savedCount += 1;
    } catch (error) {
      await cleanupStoredMedia(copied);
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        savedCount += 1;
        continue;
      }
      throw error;
    }
  }
  return savedCount;
}

export async function saveTopicItemToMaterial(
  ownerId: string,
  topicItemId: string,
  input: { folderId?: string | null; kind?: MaterialKind; tags?: string[] },
) {
  const topicItem = await db.topicItem.findFirst({ where: { id: topicItemId, ownerId } });
  if (!topicItem) throw missing("没有找到该追踪话题条目");

  if (input.folderId) {
    const folder = await db.materialFolder.findFirst({ where: { id: input.folderId, ownerId }, select: { id: true } });
    if (!folder) throw missing("没有找到目标素材文件夹");
  }

  const kind: MaterialKind = input.kind ?? "post";
  const tags = normalizeLibraryTags(input.tags?.length ? input.tags : topicItem.tags, 20);
  const dedupKey = computeMaterialDedupKey({
    sourceTopicItemId: topicItem.id,
    kind,
    title: topicItem.title,
    content: topicItem.content,
  });

  const existing = await db.materialItem.findFirst({
    where: {
      ownerId,
      OR: [
        { dedupKey },
        ...(topicItem.savedMaterialId ? [{ id: topicItem.savedMaterialId, kind }] : []),
        ...(topicItem.sourceNoteId ? [{ sourceNoteId: topicItem.sourceNoteId, kind }] : []),
      ],
    },
  });

  if (existing) {
    const linked = await db.$transaction(async (tx) => {
      const patch: Prisma.MaterialItemUpdateInput = {};
      if (!existing.sourceTopicItemId) patch.sourceTopicItemId = topicItem.id;
      if (input.folderId !== undefined && existing.folderId !== input.folderId) {
        patch.folder = input.folderId ? { connect: { id: input.folderId } } : { disconnect: true };
      }
      const material = Object.keys(patch).length
        ? await tx.materialItem.update({ where: { id: existing.id }, data: patch })
        : existing;
      if (topicItem.savedMaterialId !== material.id) {
        await tx.topicItem.update({ where: { id: topicItem.id }, data: { savedMaterialId: material.id } });
      }
      return material;
    });
    const savedImagesCount = kind === "post"
      ? await saveSplitTopicImages(ownerId, topicItem, input.folderId, tags)
      : 0;
    return { material: materialItemView(linked), created: false, savedImagesCount };
  }

  const sourceRefs = kind === "post" || kind === "image" ? parseStoredMediaRefs(topicItem.mediaRefs) : [];
  if (kind === "image" && !sourceRefs.length) throw invalid("该话题没有可收录的图片");
  const copiedRefs = await copyMediaRefs(sourceRefs, "mat");
  if (kind === "image" && !copiedRefs.length) throw invalid("该话题的图片暂不可用");
  const content = kind === "title" ? topicItem.title : kind === "image" ? "" : topicItem.content;
  const summary = truncateCodePoints(
    cleanPostContent(content).replace(/\s+/g, " ").trim(),
    240,
  );

  try {
    const created = await db.$transaction(async (tx) => {
      const material = await tx.materialItem.create({
        data: {
          ownerId,
          folderId: input.folderId ?? null,
          dedupKey,
          kind,
          title: truncateCodePoints(topicItem.title, 200),
          content: truncateCodePoints(content, 12000),
          summary,
          tags,
          sourceType: "topic",
          sourceTopicItemId: topicItem.id,
          sourceNoteId: topicItem.sourceNoteId,
          sourceUrl: topicItem.sourceUrl,
          author: topicItem.author,
          likes: topicItem.likes,
          mediaRefs: copiedRefs as Prisma.InputJsonValue,
          metadata: {
            noteType: topicItem.noteType,
            favorites: topicItem.favorites,
            comments: topicItem.comments,
            shares: topicItem.shares,
            publishedAt: topicItem.publishedAt,
            fromTopicCategoryId: topicItem.categoryId,
          } as Prisma.InputJsonValue,
        },
      });
      await tx.topicItem.update({
        where: { id: topicItem.id },
        data: { savedMaterialId: material.id },
      });
      return material;
    });
    const savedImagesCount = kind === "post"
      ? await saveSplitTopicImages(ownerId, topicItem, input.folderId, tags)
      : 0;
    return { material: materialItemView(created), created: true, savedImagesCount };
  } catch (error) {
    await cleanupStoredMedia(copiedRefs);
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const raced = await db.materialItem.findUnique({ where: { ownerId_dedupKey: { ownerId, dedupKey } } });
      if (raced) {
        await db.topicItem.update({ where: { id: topicItem.id }, data: { savedMaterialId: raced.id } });
        const savedImagesCount = kind === "post"
          ? await saveSplitTopicImages(ownerId, topicItem, input.folderId, tags)
          : 0;
        return { material: materialItemView(raced), created: false, savedImagesCount };
      }
    }
    throw error;
  }
}

export function registerTopicRoutes(
  api: FastifyInstance,
  deps: { owner(req: FastifyRequest): Promise<string> },
) {
  const base = "/v1/creation/topics";

  // ---------- Categories ----------
  api.get(`${base}/categories`, async (req) => {
    const ownerId = await deps.owner(req);
    const [categories, counts] = await Promise.all([
      db.topicCategory.findMany({
        where: { ownerId },
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      }),
      db.topicItem.groupBy({
        by: ["categoryId"],
        where: { ownerId, status: "active", categoryId: { not: null } },
        _count: { _all: true },
      }),
    ]);
    const countMap = new Map(counts.map((row) => [row.categoryId, row._count._all]));
    return {
      items: categories.map((cat) => categoryView(cat, countMap.get(cat.id) ?? 0)),
    };
  });

  api.post(`${base}/categories`, async (req, reply) => {
    const ownerId = await deps.owner(req);
    const body = z.object({
      name: z.string().trim().min(1, "请填写分类名称").max(40),
      keywords: z.array(z.string().trim().min(1).max(40)).max(30).default([]),
      slug: z.string().trim().min(1).max(60).optional(),
      color: z.string().trim().max(32).optional(),
      sortOrder: z.number().int().min(0).max(10_000).default(0),
    }).parse(req.body);
    if (isReservedLibraryName(body.name) || (body.slug && isReservedLibraryName(body.slug))) {
      throw invalid("该分类名称为系统保留名称，请换一个名称");
    }
    try {
      const created = await db.topicCategory.create({
        data: {
          ownerId,
          name: body.name,
          slug: body.slug ?? null,
          keywords: normalizeLibraryTags(body.keywords, 30, 40),
          color: body.color ?? null,
          sortOrder: body.sortOrder,
        },
      });
      return reply.code(201).send(categoryView(created, 0));
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ApiError(409, "DUPLICATE_ENTRY", "同名分类已存在");
      }
      throw error;
    }
  });

  api.patch(`${base}/categories/:id`, async (req) => {
    const ownerId = await deps.owner(req);
    const { id } = idParam.parse(req.params);
    const body = z.object({
      name: z.string().trim().min(1).max(40).optional(),
      keywords: z.array(z.string().trim().min(1).max(40)).max(30).optional(),
      color: z.string().trim().max(32).nullable().optional(),
      sortOrder: z.number().int().min(0).max(10_000).optional(),
    }).parse(req.body);
    if (body.name !== undefined && isReservedLibraryName(body.name)) {
      throw invalid("该分类名称为系统保留名称，请换一个名称");
    }
    const existing = await db.topicCategory.findFirst({ where: { id, ownerId } });
    if (!existing) throw missing("没有找到该分类");
    try {
      const updated = await db.topicCategory.update({
        where: { id },
        data: {
          ...(body.name !== undefined ? { name: body.name } : {}),
          ...(body.keywords !== undefined ? { keywords: normalizeLibraryTags(body.keywords, 30, 40) } : {}),
          ...(body.color !== undefined ? { color: body.color } : {}),
          ...(body.sortOrder !== undefined ? { sortOrder: body.sortOrder } : {}),
        },
      });
      const count = await db.topicItem.count({ where: { ownerId, categoryId: id, status: "active" } });
      return categoryView(updated, count);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ApiError(409, "DUPLICATE_ENTRY", "同名分类已存在");
      }
      throw error;
    }
  });

  api.delete(`${base}/categories/:id`, async (req, reply) => {
    const ownerId = await deps.owner(req);
    const { id } = idParam.parse(req.params);
    const deleted = await db.topicCategory.deleteMany({ where: { id, ownerId } });
    if (!deleted.count) throw missing("没有找到该分类");
    return reply.code(204).send();
  });

  // ---------- Keywords ----------
  api.get(`${base}/watches`, async (req) => {
    const ownerId = await deps.owner(req);
    const [watches, counts] = await Promise.all([
      db.topicWatch.findMany({ where: { ownerId }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] }),
      db.topicItem.groupBy({ by: ["watchId"], where: { ownerId, status: "active", watchId: { not: null } }, _count: { _all: true } }),
    ]);
    const itemCounts = new Map(counts.map((row) => [row.watchId, row._count._all]));
    return { items: watches.map((watch) => watchView({ ...watch, itemCount: itemCounts.get(watch.id) ?? 0 })) };
  });

  api.post(`${base}/watches`, async (req, reply) => {
    const ownerId = await deps.owner(req);
    const body = z.object({
      keyword: z.string().trim().min(1, "请填写追踪关键词或话题").max(160),
      categoryId: z.uuid().nullable().optional(),
      note: z.string().trim().max(500).default(""),
    }).parse(req.body);
    if (body.categoryId) {
      const cat = await db.topicCategory.findFirst({ where: { id: body.categoryId, ownerId }, select: { id: true } });
      if (!cat) throw missing("没有找到所选分类");
    }
    try {
      const created = await db.topicWatch.create({
        data: {
          ownerId,
          keyword: body.keyword,
          categoryId: body.categoryId ?? null,
          note: body.note,
        },
      });
      return reply.code(201).send(watchView(created));
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ApiError(409, "DUPLICATE_ENTRY", "该关键词已在追踪列表中");
      }
      throw error;
    }
  });

  api.patch(`${base}/watches/:id`, async (req) => {
    const ownerId = await deps.owner(req);
    const { id } = idParam.parse(req.params);
    const body = z.object({
      keyword: z.string().trim().min(1).max(160).optional(),
      categoryId: z.uuid().nullable().optional(),
      note: z.string().trim().max(500).optional(),
    }).parse(req.body);
    const existing = await db.topicWatch.findFirst({ where: { id, ownerId } });
    if (!existing) throw missing("没有找到该追踪话题");
    if (body.categoryId) {
      const cat = await db.topicCategory.findFirst({ where: { id: body.categoryId, ownerId }, select: { id: true } });
      if (!cat) throw missing("没有找到所选分类");
    }
    try {
      const updated = await db.topicWatch.update({
        where: { id },
        data: {
          ...(body.keyword !== undefined ? { keyword: body.keyword } : {}),
          ...(body.categoryId !== undefined ? { categoryId: body.categoryId } : {}),
          ...(body.note !== undefined ? { note: body.note } : {}),
        },
      });
      return watchView(updated);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ApiError(409, "DUPLICATE_ENTRY", "该关键词已在追踪列表中");
      }
      throw error;
    }
  });

  api.delete(`${base}/watches/:id`, async (req, reply) => {
    const ownerId = await deps.owner(req);
    const { id } = idParam.parse(req.params);
    const deleted = await db.topicWatch.deleteMany({ where: { id, ownerId } });
    if (!deleted.count) throw missing("没有找到该追踪话题");
    return reply.code(204).send();
  });

  // ---------- Items ----------
  api.get(`${base}/items`, async (req) => {
    const ownerId = await deps.owner(req);
    const query = z.object({
      categoryId: z.union([z.uuid(), z.literal("unfiled")]).optional(),
      watchId: z.uuid().optional(),
      q: z.string().trim().max(200).optional(),
      sort: z.enum(["latest", "likes", "heat"]).default("latest"),
      status: z.enum(["active", "archived", "all"]).default("active"),
      page: z.coerce.number().int().min(1).max(1000000).optional(),
      cursor: z.uuid().optional(),
      limit: z.coerce.number().int().min(1).max(100).default(20),
    }).parse(req.query);

    const term = query.q ? escapeLikeTerm(query.q) : undefined;
    const where: Prisma.TopicItemWhereInput = {
      ownerId,
      ...(query.status !== "all" ? { status: query.status } : {}),
      ...(query.categoryId ? { categoryId: query.categoryId === "unfiled" ? null : query.categoryId } : {}),
      ...(query.watchId ? { watchId: query.watchId } : {}),
      ...(term ? {
        OR: [
          { title: { contains: term, mode: "insensitive" } },
          { content: { contains: term, mode: "insensitive" } },
          { author: { contains: term, mode: "insensitive" } },
          { tags: { has: query.q! } },
        ],
      } : {}),
    };

    const anchor = !query.page && query.cursor
      ? await db.topicItem.findFirst({ where: { ...where, id: query.cursor }, select: { id: true } })
      : undefined;
    if (!query.page && query.cursor && !anchor) throw missing("分页游标不存在");

    const orderBy: Prisma.TopicItemOrderByWithRelationInput[] =
      query.sort === "likes"
        ? [{ likes: "desc" }, { createdAt: "desc" }, { id: "desc" }]
        : query.sort === "heat"
          ? [{ heatScore: "desc" }, { createdAt: "desc" }, { id: "desc" }]
          : [{ createdAt: "desc" }, { id: "desc" }];

    const [rows, total] = await Promise.all([
      db.topicItem.findMany({
        where,
        orderBy,
        ...(anchor ? { cursor: { id: anchor.id } } : {}),
        skip: query.page ? (query.page - 1) * query.limit : anchor ? 1 : 0,
        take: query.page ? query.limit : query.limit + 1,
      }),
      db.topicItem.count({ where }),
    ]);

    const page = rows.slice(0, query.limit);
    return {
      items: page.map(topicItemView),
      nextCursor: rows.length > query.limit ? page[page.length - 1]!.id : null,
      total,
    };
  });

  api.get(`${base}/items/:id`, async (req) => {
    const ownerId = await deps.owner(req);
    const { id } = idParam.parse(req.params);
    const item = await db.topicItem.findFirst({ where: { id, ownerId } });
    if (!item) throw missing("没有找到该追踪话题条目");
    return { item: topicItemView(item) };
  });

  api.post(`${base}/items/extension-capture`, { bodyLimit: 1024 * 1024 }, async (req) => {
    const ownerId = await deps.owner(req);
    if (!extensionCaptureLimiter.consume(ownerId, env.extensionCaptureRateLimitPerMin)) {
      throw new ApiError(429, "RATE_LIMITED", "采集过于频繁，请稍后再试");
    }
    const body = extensionCaptureSchema.parse(req.body);
    if (body.expectedOwnerId && body.expectedOwnerId !== ownerId) {
      throw new ApiError(409, "ACCOUNT_CHANGED", "登录账号已变化，请刷新后确认导入账号。");
    }
    const watch = body.watchId
      ? await db.topicWatch.findFirst({ where: { id: body.watchId, ownerId }, select: { id: true, categoryId: true } })
      : null;
    if (body.watchId && !watch) throw missing("没有找到所选追踪关键词");
    const categoryId = body.categoryId ?? watch?.categoryId;
    if (categoryId && !await db.topicCategory.findFirst({ where: { id: categoryId, ownerId }, select: { id: true } })) {
      throw missing("没有找到所选分类");
    }
    const dedupedPosts = [...new Map(body.posts.map((post) => [post.id, post])).values()];
    const existingCount = await db.topicItem.count({ where: { ownerId } });
    if (existingCount + dedupedPosts.length > env.maxTopicsPerOwner) {
      const existingKeys = new Set(
        (
          await db.topicItem.findMany({
            where: {
              ownerId,
              dedupKey: { in: dedupedPosts.map((post) => `xhs:${post.id}`) },
            },
            select: { dedupKey: true },
          })
        ).map((row) => row.dedupKey),
      );
      const netNewCount = dedupedPosts.filter((post) => !existingKeys.has(`xhs:${post.id}`)).length;
      if (existingCount + netNewCount > env.maxTopicsPerOwner) {
        throw new ApiError(429, "TOPIC_QUOTA_EXCEEDED", "当前账号话题追踪数量已达上限，请清理后再采集");
      }
    }
    const results = [];
    for (const post of dedupedPosts) {
      results.push(await saveExtensionCapture({ ownerId, post, categoryId, watchId: watch?.id }));
    }
    return { results };
  });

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

  api.post(`${base}/items/import`, { bodyLimit: 10 * 1024 * 1024 }, async (req, reply) => {
    const ownerId = await deps.owner(req);
    const body = z.object({
      items: z.array(importItemSchema).max(500).default([]),
      categories: z.array(importCategorySchema).max(100).optional(),
      categoryId: z.uuid().nullable().optional(),
      watchId: z.uuid().nullable().optional(),
      source: z.enum(["manual", "json", "legacy_local"]).default("json"),
    }).parse(req.body);

    if (!body.items.length && !body.categories?.length) {
      throw invalid("请提供要导入的话题条目或分类");
    }
    if (body.categoryId) {
      const cat = await db.topicCategory.findFirst({ where: { id: body.categoryId, ownerId }, select: { id: true } });
      if (!cat) throw missing("没有找到所选分类");
    }
    if (body.watchId) {
      const watch = await db.topicWatch.findFirst({ where: { id: body.watchId, ownerId }, select: { id: true } });
      if (!watch) throw missing("没有找到所选追踪话题");
    }

    let categoriesCreatedCount = 0;
    const categoryNameMap = new Map<string, string>();
    const existingCats = await db.topicCategory.findMany({ where: { ownerId } });
    const ownedCatIds = new Set(existingCats.map((cat) => cat.id));
    for (const cat of existingCats) {
      categoryNameMap.set(cat.name, cat.id);
      if (cat.slug) categoryNameMap.set(cat.slug, cat.id);
    }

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

    if (body.categories?.length) {
      try {
        const txResult = await db.$transaction(async (tx) => {
          const txNameMap = new Map(categoryNameMap);
          const txOwnedIds = new Set(ownedCatIds);
          let createdDelta = 0;

          for (const [index, rawCat] of body.categories!.entries()) {
            const keywords = normalizeLibraryTags(rawCat.keywords, 30, 40);
            const existingId = txNameMap.get(rawCat.name) ?? (rawCat.id ? txNameMap.get(rawCat.id) : undefined);
            if (existingId) {
              await tx.topicCategory.update({
                where: { id: existingId },
                data: { keywords, ...(rawCat.id ? { slug: rawCat.id } : {}) },
              });
              txNameMap.set(rawCat.name, existingId);
              if (rawCat.id) txNameMap.set(rawCat.id, existingId);
            } else {
              const created = await tx.topicCategory.create({
                data: {
                  ownerId,
                  slug: rawCat.id ?? null,
                  name: rawCat.name,
                  keywords,
                  sortOrder: existingCats.length + index,
                },
              });
              createdDelta += 1;
              txOwnedIds.add(created.id);
              txNameMap.set(created.name, created.id);
              if (created.slug) txNameMap.set(created.slug, created.id);
            }
          }

          return { txNameMap, txOwnedIds, createdDelta };
        });

        categoriesCreatedCount += txResult.createdDelta;
        for (const [k, v] of txResult.txNameMap) categoryNameMap.set(k, v);
        for (const id of txResult.txOwnedIds) ownedCatIds.add(id);
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
          throw new ApiError(409, "DUPLICATE_ENTRY", "同名分类已存在");
        }
        throw error;
      }
    }

    const mappedCategoryIds = [...new Set(
      body.items
        .map((rawItem) => (rawItem.categoryId ? (categoryNameMap.get(rawItem.categoryId) ?? rawItem.categoryId) : null))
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

    const savedItems: TopicItem[] = [];
    let createdCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;

    for (const rawItem of body.items) {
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

      const resolvedCategoryId = (rawItem.categoryId
        ? (categoryNameMap.get(rawItem.categoryId) ?? rawItem.categoryId)
        : null)
        ?? (rawItem.categoryName ? categoryNameMap.get(rawItem.categoryName) ?? null : null)
        ?? body.categoryId
        ?? null;

      const heatScore = computeTopicHeatScore({
        likes: rawItem.likes,
        favorites: rawItem.favorites,
        comments: rawItem.comments,
        shares: rawItem.shares,
      });

      const existing = await db.topicItem.findUnique({
        where: { ownerId_dedupKey: { ownerId, dedupKey } },
      });

      if (existing) {
        if (body.source === "legacy_local") {
          skippedCount += 1;
          savedItems.push(existing);
          continue;
        }
        const updated = await db.topicItem.update({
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
            ...(body.watchId ? { watchId: body.watchId } : {}),
            ...(legacyImages.length ? {
              metadata: {
                ...((existing.metadata as Record<string, unknown> | null) ?? {}),
                legacyImages,
              } as Prisma.InputJsonValue,
            } : {}),
          },
        });
        updatedCount += 1;
        savedItems.push(updated);
      } else {
        const images = body.source === "legacy_local" ? await importLegacyImages(legacyImages, "topic") : [];
        const created = await db.topicItem.create({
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
        createdCount += 1;
        savedItems.push(created);
      }
    }

    return reply.code(createdCount > 0 ? 201 : 200).send({
      items: savedItems.map(topicItemView),
      createdCount,
      updatedCount,
      skippedCount,
      categoriesCreatedCount,
    });
  });

  api.post(`${base}/items/import-link`, async (req, reply) => {
    const ownerId = await deps.owner(req);
    const body = z.object({
      urlText: z.string().trim().min(1, "请粘贴小红书链接或分享文案").max(2000),
      categoryId: z.uuid().nullable().optional(),
      newCategoryName: z.string().trim().min(1, "请填写分类名称").max(40).optional(),
      manual: z.object({
        title: z.string().trim().min(1, "请填写笔记标题").max(200),
        content: z.string().max(12000).default(""),
        author: z.string().trim().max(100).default(""),
        tags: z.array(z.string().max(40)).max(20).default([]),
      }).optional(),
    }).parse(req.body);

    let resolvedCategoryId: string | null = body.categoryId ?? null;
    if (resolvedCategoryId) {
      const cat = await db.topicCategory.findFirst({ where: { id: resolvedCategoryId, ownerId }, select: { id: true } });
      if (!cat) throw missing("没有找到所选分类");
    } else if (body.newCategoryName) {
      if (isReservedLibraryName(body.newCategoryName)) {
        throw invalid("该分类名称为系统保留名称，请换一个名称");
      }
      const existingCat = await db.topicCategory.findFirst({
        where: { ownerId, name: body.newCategoryName },
        select: { id: true },
      });
      if (existingCat) {
        resolvedCategoryId = existingCat.id;
      } else {
        const createdCat = await db.topicCategory.create({
          data: { ownerId, name: body.newCategoryName },
          select: { id: true },
        });
        resolvedCategoryId = createdCat.id;
      }
    }

    if (body.manual) {
      let sourceUrl: string | null = null;
      let sourceNoteId: string | null = null;
      try {
        sourceUrl = extractXhsLink(body.urlText);
        const match = new URL(sourceUrl).pathname.match(/\/([a-f0-9]{24})\/?$/i);
        if (match?.[1]) sourceNoteId = match[1].toLowerCase();
      } catch {
        // 允许纯手动录入或非标准链接附带说明
      }
      const title = truncateCodePoints(body.manual.title, 200);
      const content = truncateCodePoints(cleanPostContent(body.manual.content), 12000);
      const author = truncateCodePoints(body.manual.author, 100);
      const tags = normalizeLibraryTags(body.manual.tags, 20);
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
      return reply.code(existing ? 200 : 201).send({
        item: topicItemView(saved),
        created: !existing,
        imagesFailed: 0,
      });
    }

    const parsed = await fetchXhsNoteByUrl(body.urlText);
    const title = truncateCodePoints(parsed.title, 200);
    const content = truncateCodePoints(cleanPostContent(parsed.content), 12000);
    const author = truncateCodePoints(parsed.author, 100);
    const tags = normalizeLibraryTags(parsed.tags, 20);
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
      const heatScore = computeTopicHeatScore({
        likes: parsed.likes,
        favorites: parsed.favorites,
        comments: parsed.comments,
        shares: parsed.shares,
      });
      const existing = await db.topicItem.findUnique({ where: unique });
      const currentRefs = parseStoredMediaRefs(existing?.mediaRefs);
      const newRefs = downloaded.filter((ref) => !currentRefs.some((cur) => cur.originalUrl === ref.originalUrl));
      const refs = [...currentRefs, ...newRefs].slice(0, 18);
      const used = newRefs.slice(0, Math.max(0, 18 - currentRefs.length));

      const saved = existing
        ? await db.topicItem.update({
          where: { id: existing.id },
          data: {
            ...(resolvedCategoryId ? { categoryId: resolvedCategoryId } : {}),
            ...(title ? { title } : {}),
            ...(content ? { content } : {}),
            ...(author ? { author } : {}),
            ...(tags.length ? { tags } : {}),
            ...(parsed.likes === null ? {} : { likes: parsed.likes }),
            ...(parsed.favorites === null ? {} : { favorites: parsed.favorites }),
            ...(parsed.comments === null ? {} : { comments: parsed.comments }),
            ...(parsed.shares === null ? {} : { shares: parsed.shares }),
            heatScore: Math.max(existing.heatScore, heatScore),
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
            heatScore,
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
  });

  api.patch(`${base}/items/:id`, async (req) => {
    const ownerId = await deps.owner(req);
    const { id } = idParam.parse(req.params);
    const body = z.object({
      title: z.string().trim().min(1).max(200).optional(),
      content: z.string().max(12000).optional(),
      tags: z.array(z.string().max(40)).max(20).optional(),
      categoryId: z.uuid().nullable().optional(),
      watchId: z.uuid().nullable().optional(),
      status: z.enum(["active", "archived"]).optional(),
    }).parse(req.body);
    const existing = await db.topicItem.findFirst({ where: { id, ownerId } });
    if (!existing) throw missing("没有找到该追踪话题条目");
    if (body.categoryId) {
      const cat = await db.topicCategory.findFirst({ where: { id: body.categoryId, ownerId }, select: { id: true } });
      if (!cat) throw missing("没有找到所选分类");
    }
    if (body.watchId) {
      const watch = await db.topicWatch.findFirst({ where: { id: body.watchId, ownerId }, select: { id: true } });
      if (!watch) throw missing("未找到话题追踪任务");
    }
    const updated = await db.topicItem.update({
      where: { id },
      data: {
        ...(body.title !== undefined ? { title: truncateCodePoints(body.title, 200) } : {}),
        ...(body.content !== undefined ? { content: truncateCodePoints(cleanPostContent(body.content), 12000) } : {}),
        ...(body.tags !== undefined ? { tags: normalizeLibraryTags(body.tags, 20) } : {}),
        ...(body.categoryId !== undefined ? { categoryId: body.categoryId } : {}),
        ...(body.watchId !== undefined ? { watchId: body.watchId } : {}),
        ...(body.status !== undefined ? { status: body.status } : {}),
      },
    });
    return { item: topicItemView(updated) };
  });

  api.delete(`${base}/items/:id`, async (req, reply) => {
    const ownerId = await deps.owner(req);
    const { id } = idParam.parse(req.params);
    const existing = await db.topicItem.findFirst({ where: { id, ownerId } });
    if (!existing) throw missing("没有找到该追踪话题条目");
    await db.$transaction([
      db.materialItem.updateMany({ where: { ownerId, sourceTopicItemId: id }, data: { sourceTopicItemId: null } }),
      db.topicItem.delete({ where: { id } }),
    ]);
    await cleanupStoredMedia(parseStoredMediaRefs(existing.mediaRefs));
    return reply.code(204).send();
  });

  api.post(`${base}/items/batch`, async (req) => {
    const ownerId = await deps.owner(req);
    const body = z.object({
      ids: z.array(z.uuid()).min(1, "请至少选择一条话题").max(100),
      action: z.enum(["archive", "unarchive", "delete", "save_material", "set_category"]),
      categoryId: z.uuid().nullable().optional(),
      folderId: z.uuid().nullable().optional(),
      kind: materialKindSchema.optional(),
    }).parse(req.body);

    const uniqueIds = [...new Set(body.ids)];
    if (body.action === "set_category") {
      if (body.categoryId) {
        const cat = await db.topicCategory.findFirst({ where: { id: body.categoryId, ownerId }, select: { id: true } });
        if (!cat) throw missing("没有找到目标分类");
      }
      const res = await db.topicItem.updateMany({
        where: { id: { in: uniqueIds }, ownerId },
        data: { categoryId: body.categoryId ?? null },
      });
      return { affected: res.count };
    }

    if (body.action === "archive" || body.action === "unarchive") {
      const res = await db.topicItem.updateMany({
        where: { id: { in: uniqueIds }, ownerId },
        data: { status: body.action === "archive" ? "archived" : "active" },
      });
      return { affected: res.count };
    }

    if (body.action === "delete") {
      const targets = await db.topicItem.findMany({ where: { id: { in: uniqueIds }, ownerId } });
      if (!targets.length) return { affected: 0 };
      const ids = targets.map((target) => target.id);
      await db.$transaction([
        db.materialItem.updateMany({ where: { ownerId, sourceTopicItemId: { in: ids } }, data: { sourceTopicItemId: null } }),
        db.topicItem.deleteMany({ where: { id: { in: ids }, ownerId } }),
      ]);
      await Promise.allSettled(targets.map((t) => cleanupStoredMedia(parseStoredMediaRefs(t.mediaRefs))));
      return { affected: targets.length };
    }

    // save_material
    if (body.folderId) {
      const folder = await db.materialFolder.findFirst({ where: { id: body.folderId, ownerId }, select: { id: true } });
      if (!folder) throw missing("没有找到目标素材文件夹");
    }
    const materials = [];
    for (const topicId of uniqueIds) {
      const res = await saveTopicItemToMaterial(ownerId, topicId, {
        folderId: body.folderId,
        kind: body.kind ?? "post",
      }).catch((err) => {
        if (err instanceof ApiError && err.statusCode === 404) return null;
        throw err;
      });
      if (res) materials.push(res.material);
    }
    return { affected: materials.length, materials };
  });

  api.post(`${base}/items/:id/save-material`, async (req, reply) => {
    const ownerId = await deps.owner(req);
    const { id } = idParam.parse(req.params);
    const body = z.object({
      folderId: z.uuid().nullable().optional(),
      kind: materialKindSchema.default("post"),
      tags: z.array(z.string().max(40)).max(20).optional(),
    }).parse(req.body ?? {});
    const res = await saveTopicItemToMaterial(ownerId, id, body);
    return reply.code(res.created ? 201 : 200).send(res);
  });

  api.get(`${base}/items/:id/media/:index`, async (req, reply) => {
    const ownerId = await deps.owner(req);
    const { id, index } = z.object({
      id: z.uuid(),
      index: z.coerce.number().int().min(0).max(20),
    }).parse(req.params);
    const item = await db.topicItem.findFirst({ where: { id, ownerId }, select: { mediaRefs: true } });
    if (!item) throw missing("没有找到该追踪话题条目");
    const refs = parseStoredMediaRefs(item.mediaRefs);
    const ref = refs[index];
    if (!ref) throw missing("没有找到该图片");
    return sendMedia(reply, ref, req.headers.range);
  });
}
