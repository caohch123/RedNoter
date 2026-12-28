import { Prisma, type TopicCategory, type TopicWatch } from "@prisma/client";
import type { FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { db } from "../config.js";
import { ApiError, invalid, missing } from "../http-helpers.js";
import { isReservedLibraryName, normalizeLibraryTags } from "../library-media.js";

export const idParam = z.object({ id: z.uuid() });

export async function requireTopicCategory(ownerId: string, id: string | null | undefined, message = "没有找到所选分类") {
  if (!id) return;
  const category = await db.topicCategory.findFirst({ where: { id, ownerId }, select: { id: true } });
  if (!category) throw missing(message);
}

export async function requireTopicWatch(ownerId: string, id: string | null | undefined, message: string) {
  if (!id) return;
  const watch = await db.topicWatch.findFirst({ where: { id, ownerId }, select: { id: true } });
  if (!watch) throw missing(message);
}

export function rethrowCatalogConflict(error: unknown, message: string): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
    throw new ApiError(409, "DUPLICATE_ENTRY", message);
  }
  throw error;
}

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

export async function listCategories(ownerId: string) {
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
}

export async function createCategory(ownerId: string, req: FastifyRequest, reply: FastifyReply) {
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
    rethrowCatalogConflict(error, "同名分类已存在");
  }
}

export async function updateCategory(ownerId: string, req: FastifyRequest) {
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
    rethrowCatalogConflict(error, "同名分类已存在");
  }
}

export async function deleteCategory(ownerId: string, req: FastifyRequest, reply: FastifyReply) {
  const { id } = idParam.parse(req.params);
  const deleted = await db.topicCategory.deleteMany({ where: { id, ownerId } });
  if (!deleted.count) throw missing("没有找到该分类");
  return reply.code(204).send();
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

export async function listWatches(ownerId: string) {
  const [watches, counts] = await Promise.all([
    db.topicWatch.findMany({ where: { ownerId }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] }),
    db.topicItem.groupBy({ by: ["watchId"], where: { ownerId, status: "active", watchId: { not: null } }, _count: { _all: true } }),
  ]);
  const itemCounts = new Map(counts.map((row) => [row.watchId, row._count._all]));
  return { items: watches.map((watch) => watchView({ ...watch, itemCount: itemCounts.get(watch.id) ?? 0 })) };
}

export async function createWatch(ownerId: string, req: FastifyRequest, reply: FastifyReply) {
  const body = z.object({
    keyword: z.string().trim().min(1, "请填写追踪关键词或话题").max(160),
    categoryId: z.uuid().nullable().optional(),
    note: z.string().trim().max(500).default(""),
  }).parse(req.body);
  await requireTopicCategory(ownerId, body.categoryId);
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
    rethrowCatalogConflict(error, "该关键词已在追踪列表中");
  }
}

export async function updateWatch(ownerId: string, req: FastifyRequest) {
  const { id } = idParam.parse(req.params);
  const body = z.object({
    keyword: z.string().trim().min(1).max(160).optional(),
    categoryId: z.uuid().nullable().optional(),
    note: z.string().trim().max(500).optional(),
  }).parse(req.body);
  const existing = await db.topicWatch.findFirst({ where: { id, ownerId } });
  if (!existing) throw missing("没有找到该追踪话题");
  await requireTopicCategory(ownerId, body.categoryId);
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
    rethrowCatalogConflict(error, "该关键词已在追踪列表中");
  }
}

export async function deleteWatch(ownerId: string, req: FastifyRequest, reply: FastifyReply) {
  const { id } = idParam.parse(req.params);
  const deleted = await db.topicWatch.deleteMany({ where: { id, ownerId } });
  if (!deleted.count) throw missing("没有找到该追踪话题");
  return reply.code(204).send();
}
