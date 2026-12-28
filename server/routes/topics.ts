import { Prisma, type MaterialItem, type TopicItem } from "@prisma/client";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { db, env } from "../config.js";
import { ApiError, invalid, missing, sendMedia } from "../http-helpers.js";
import {
  cleanPostContent,
  cleanupStoredMedia,
  computeMaterialDedupKey,
  copyMediaRefs,
  escapeLikeTerm,
  normalizeLibraryTags,
  parseStoredMediaRefs,
  truncateCodePoints,
} from "../library-media.js";
import { materialItemView, type MaterialKind } from "../material-views.js";
import { saveExtensionCapture, topicItemView } from "../topic-items.js";
import { extensionCaptureSchema, SlidingWindowLimiter, type CapturedPost } from "../extension-capture.js";
import {
  createCategory, createWatch, deleteCategory, deleteWatch, idParam, listCategories, listWatches,
  requireTopicCategory, requireTopicWatch, updateCategory, updateWatch,
} from "./topic-catalog.js";
import { importTopicItems } from "./topic-import.js";
import { importTopicLink } from "./topic-link.js";

const extensionCaptureLimiter = new SlidingWindowLimiter(60_000);
const materialKindSchema = z.enum(["post", "title", "body", "selling_point", "image", "video"]);

type TopicHandler = (ownerId: string, req: FastifyRequest, reply: FastifyReply) => Promise<unknown>;

export function registerTopicRoutes(
  api: FastifyInstance,
  deps: { owner(req: FastifyRequest): Promise<string> },
) {
  const base = "/v1/creation/topics";
  const owned = (handler: TopicHandler) => async (req: FastifyRequest, reply: FastifyReply) =>
    handler(await deps.owner(req), req, reply);

  api.get(`${base}/categories`, owned(listCategories));
  api.post(`${base}/categories`, owned(createCategory));
  api.patch(`${base}/categories/:id`, owned(updateCategory));
  api.delete(`${base}/categories/:id`, owned(deleteCategory));

  api.get(`${base}/watches`, owned(listWatches));
  api.post(`${base}/watches`, owned(createWatch));
  api.patch(`${base}/watches/:id`, owned(updateWatch));
  api.delete(`${base}/watches/:id`, owned(deleteWatch));

  api.get(`${base}/items`, owned(listTopics));
  api.get(`${base}/items/:id`, owned(getTopic));
  api.post(`${base}/items/extension-capture`, { bodyLimit: 1024 * 1024 }, owned(captureTopics));
  api.post(`${base}/items/import`, { bodyLimit: 10 * 1024 * 1024 }, owned(importTopicItems));
  api.post(`${base}/items/import-link`, owned(importTopicLink));
  api.patch(`${base}/items/:id`, owned(updateTopic));
  api.delete(`${base}/items/:id`, owned(deleteTopic));
  api.post(`${base}/items/batch`, owned(batchTopics));
  api.post(`${base}/items/:id/save-material`, owned(saveTopicMaterial));
  api.get(`${base}/items/:id/media/:index`, owned(getTopicMedia));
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

async function requireMaterialFolder(ownerId: string, folderId: string | null | undefined) {
  if (!folderId) return;
  const folder = await db.materialFolder.findFirst({ where: { id: folderId, ownerId }, select: { id: true } });
  if (!folder) throw missing("没有找到目标素材文件夹");
}

function findTopicMaterial(topicItem: TopicItem, kind: MaterialKind, dedupKey: string) {
  return db.materialItem.findFirst({
    where: {
      ownerId: topicItem.ownerId,
      OR: [
        { dedupKey },
        ...(topicItem.savedMaterialId ? [{ id: topicItem.savedMaterialId, kind }] : []),
        ...(topicItem.sourceNoteId ? [{ sourceNoteId: topicItem.sourceNoteId, kind }] : []),
      ],
    },
  });
}

function linkExistingMaterial(topicItem: TopicItem, existing: MaterialItem, folderId: string | null | undefined) {
  return db.$transaction(async (tx) => {
    const patch: Prisma.MaterialItemUpdateInput = {};
    if (!existing.sourceTopicItemId) patch.sourceTopicItemId = topicItem.id;
    if (folderId !== undefined && existing.folderId !== folderId) {
      patch.folder = folderId ? { connect: { id: folderId } } : { disconnect: true };
    }
    const material = Object.keys(patch).length
      ? await tx.materialItem.update({ where: { id: existing.id }, data: patch })
      : existing;
    if (topicItem.savedMaterialId !== material.id) {
      await tx.topicItem.update({ where: { id: topicItem.id }, data: { savedMaterialId: material.id } });
    }
    return { material, created: false };
  });
}

async function copyTopicMaterialMedia(topicItem: TopicItem, kind: MaterialKind) {
  if (kind !== "post" && kind !== "image") return [];
  const sourceRefs = parseStoredMediaRefs(topicItem.mediaRefs);
  if (kind === "image" && !sourceRefs.length) throw invalid("该话题没有可收录的图片");
  const copiedRefs = await copyMediaRefs(sourceRefs, "mat");
  if (kind === "image" && !copiedRefs.length) throw invalid("该话题的图片暂不可用");
  return copiedRefs;
}

type NewTopicMaterial = {
  kind: MaterialKind;
  folderId?: string | null;
  tags: string[];
  dedupKey: string;
};

async function createTopicMaterial(topicItem: TopicItem, { kind, folderId, tags, dedupKey }: NewTopicMaterial) {
  const { ownerId } = topicItem;
  const copiedRefs = await copyTopicMaterialMedia(topicItem, kind);
  const content = kind === "title" ? topicItem.title : kind === "image" ? "" : topicItem.content;
  const summary = truncateCodePoints(
    cleanPostContent(content).replace(/\s+/g, " ").trim(),
    240,
  );

  try {
    return await db.$transaction(async (tx) => {
      const material = await tx.materialItem.create({
        data: {
          ownerId,
          folderId: folderId ?? null,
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
      return { material, created: true };
    });
  } catch (error) {
    await cleanupStoredMedia(copiedRefs);
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const raced = await db.materialItem.findUnique({ where: { ownerId_dedupKey: { ownerId, dedupKey } } });
      if (raced) {
        await db.topicItem.update({ where: { id: topicItem.id }, data: { savedMaterialId: raced.id } });
        return { material: raced, created: false };
      }
    }
    throw error;
  }
}

export async function saveTopicItemToMaterial(
  ownerId: string,
  topicItemId: string,
  input: { folderId?: string | null; kind?: MaterialKind; tags?: string[] },
) {
  const topicItem = await db.topicItem.findFirst({ where: { id: topicItemId, ownerId } });
  if (!topicItem) throw missing("没有找到该追踪话题条目");
  await requireMaterialFolder(ownerId, input.folderId);

  const kind = input.kind ?? "post";
  const tags = normalizeLibraryTags(input.tags?.length ? input.tags : topicItem.tags, 20);
  const dedupKey = computeMaterialDedupKey({
    sourceTopicItemId: topicItem.id,
    kind,
    title: topicItem.title,
    content: topicItem.content,
  });
  const existing = await findTopicMaterial(topicItem, kind, dedupKey);
  const { material, created } = existing
    ? await linkExistingMaterial(topicItem, existing, input.folderId)
    : await createTopicMaterial(topicItem, { kind, folderId: input.folderId, tags, dedupKey });

  // Split only after commit. A failed split must leave the main material and its copies intact.
  const savedImagesCount = kind === "post"
    ? await saveSplitTopicImages(ownerId, topicItem, input.folderId, tags)
    : 0;
  return { material: materialItemView(material), created, savedImagesCount };
}

const topicQuerySchema = z.object({
  categoryId: z.union([z.uuid(), z.literal("unfiled")]).optional(),
  watchId: z.uuid().optional(),
  q: z.string().trim().max(200).optional(),
  sort: z.enum(["latest", "likes", "heat"]).default("latest"),
  status: z.enum(["active", "archived", "all"]).default("active"),
  page: z.coerce.number().int().min(1).max(1000000).optional(),
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

function topicFilter(ownerId: string, query: z.output<typeof topicQuerySchema>): Prisma.TopicItemWhereInput {
  const term = query.q ? escapeLikeTerm(query.q) : undefined;
  return {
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
}

async function listTopics(ownerId: string, req: FastifyRequest) {
  const query = topicQuerySchema.parse(req.query);
  const where = topicFilter(ownerId, query);
  const cursor = query.page ? undefined : query.cursor;
  const anchor = cursor
    ? await db.topicItem.findFirst({ where: { ...where, id: cursor }, select: { id: true } })
    : null;
  if (cursor && !anchor) throw missing("分页游标不存在");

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
      ...(anchor ? { cursor: anchor } : {}),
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
}

async function getTopic(ownerId: string, req: FastifyRequest) {
  const { id } = idParam.parse(req.params);
  const item = await db.topicItem.findFirst({ where: { id, ownerId } });
  if (!item) throw missing("没有找到该追踪话题条目");
  return { item: topicItemView(item) };
}

async function checkCaptureQuota(ownerId: string, dedupedPosts: CapturedPost[]) {
  const existingCount = await db.topicItem.count({ where: { ownerId } });
  if (existingCount + dedupedPosts.length <= env.maxTopicsPerOwner) return;

  const keys = dedupedPosts.map((post) => `xhs:${post.id}`);
  const existing = await db.topicItem.findMany({
    where: { ownerId, dedupKey: { in: keys } },
    select: { dedupKey: true },
  });
  const existingKeys = new Set(existing.map((row) => row.dedupKey));
  const netNewCount = keys.filter((key) => !existingKeys.has(key)).length;
  if (existingCount + netNewCount > env.maxTopicsPerOwner) {
    throw new ApiError(429, "TOPIC_QUOTA_EXCEEDED", "当前账号话题追踪数量已达上限，请清理后再采集");
  }
}

async function captureTopics(ownerId: string, req: FastifyRequest) {
  if (!extensionCaptureLimiter.consume(ownerId, env.extensionCaptureRateLimitPerMin)) {
    throw new ApiError(429, "RATE_LIMITED", "采集过于频繁，请稍后再试");
  }
  const body = extensionCaptureSchema.parse(req.body);
  if (body.expectedOwnerId && body.expectedOwnerId !== ownerId) {
    throw new ApiError(409, "ACCOUNT_CHANGED", "登录账号已变化，请刷新后确认导入账号。");
  }
  if (body.retryItemId) {
    if (!body.expectedOwnerId || body.posts.length !== 1) throw invalid("请在当前账号下重试单篇笔记");
    const result = await saveExtensionCapture({ ownerId, post: body.posts[0], retryItemId: body.retryItemId });
    return { results: [result] };
  }
  const watch = body.watchId
    ? await db.topicWatch.findFirst({ where: { id: body.watchId, ownerId }, select: { id: true, categoryId: true } })
    : null;
  if (body.watchId && !watch) throw missing("没有找到所选追踪关键词");
  const categoryId = body.categoryId ?? watch?.categoryId;
  await requireTopicCategory(ownerId, categoryId);
  const dedupedPosts = [...new Map(body.posts.map((post) => [post.id, post])).values()];
  await checkCaptureQuota(ownerId, dedupedPosts);
  const results = [];
  for (const post of dedupedPosts) {
    results.push(await saveExtensionCapture({ ownerId, post, categoryId, watchId: watch?.id }));
  }
  return { results };
}

async function updateTopic(ownerId: string, req: FastifyRequest) {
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
  await requireTopicCategory(ownerId, body.categoryId);
  await requireTopicWatch(ownerId, body.watchId, "未找到话题追踪任务");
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
}

async function deleteTopic(ownerId: string, req: FastifyRequest, reply: FastifyReply) {
  const { id } = idParam.parse(req.params);
  const existing = await db.topicItem.findFirst({ where: { id, ownerId } });
  if (!existing) throw missing("没有找到该追踪话题条目");
  await db.$transaction([
    db.materialItem.updateMany({ where: { ownerId, sourceTopicItemId: id }, data: { sourceTopicItemId: null } }),
    db.topicItem.delete({ where: { id } }),
  ]);
  await cleanupStoredMedia(parseStoredMediaRefs(existing.mediaRefs));
  return reply.code(204).send();
}

const batchSchema = z.object({
  ids: z.array(z.uuid()).min(1, "请至少选择一条话题").max(100),
  action: z.enum(["archive", "unarchive", "delete", "save_material", "set_category"]),
  categoryId: z.uuid().nullable().optional(),
  folderId: z.uuid().nullable().optional(),
  kind: materialKindSchema.optional(),
});

async function deleteTopics(ownerId: string, uniqueIds: string[]) {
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

async function saveTopicMaterials(ownerId: string, uniqueIds: string[], body: z.output<typeof batchSchema>) {
  await requireMaterialFolder(ownerId, body.folderId);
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
}

async function batchTopics(ownerId: string, req: FastifyRequest) {
  const body = batchSchema.parse(req.body);
  const uniqueIds = [...new Set(body.ids)];
  if (body.action === "delete") return deleteTopics(ownerId, uniqueIds);
  if (body.action === "save_material") return saveTopicMaterials(ownerId, uniqueIds, body);
  if (body.action === "set_category") {
    await requireTopicCategory(ownerId, body.categoryId, "没有找到目标分类");
  }
  const data = body.action === "set_category"
    ? { categoryId: body.categoryId ?? null }
    : { status: body.action === "archive" ? "archived" : "active" };
  const res = await db.topicItem.updateMany({ where: { id: { in: uniqueIds }, ownerId }, data });
  return { affected: res.count };
}

async function saveTopicMaterial(ownerId: string, req: FastifyRequest, reply: FastifyReply) {
  const { id } = idParam.parse(req.params);
  const body = z.object({
    folderId: z.uuid().nullable().optional(),
    kind: materialKindSchema.default("post"),
    tags: z.array(z.string().max(40)).max(20).optional(),
  }).parse(req.body ?? {});
  const res = await saveTopicItemToMaterial(ownerId, id, body);
  return reply.code(res.created ? 201 : 200).send(res);
}

async function getTopicMedia(ownerId: string, req: FastifyRequest, reply: FastifyReply) {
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
}
