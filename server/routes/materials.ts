import { Prisma, type MaterialFolder } from "@prisma/client";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { db } from "../config.js";
import { ApiError, invalid, missing, sendMedia } from "../http-helpers.js";
import {
  cleanPostContent,
  cleanupStoredMedia,
  computeMaterialDedupKey,
  escapeLikeTerm,
  isReservedLibraryName,
  normalizeLibraryTags,
  parseStoredMediaRefs,
  truncateCodePoints,
} from "../library-media.js";
import { materialItemView } from "../material-views.js";
import { importMaterials } from "./material-import.js";
import { materialKindSchema, requireMaterialFolder } from "./material-input.js";
import { uploadMaterial } from "./material-upload.js";

const idParam = z.object({ id: z.uuid() });

type MaterialHandler = (ownerId: string, req: FastifyRequest, reply: FastifyReply) => Promise<unknown>;

export function registerMaterialRoutes(
  api: FastifyInstance,
  deps: { owner(req: FastifyRequest): Promise<string> },
) {
  const base = "/v1/creation/materials";
  const owned = (handler: MaterialHandler) => async (req: FastifyRequest, reply: FastifyReply) =>
    handler(await deps.owner(req), req, reply);

  api.get(`${base}/folders`, owned(listFolders));
  api.post(`${base}/folders`, owned(createFolder));
  api.patch(`${base}/folders/:id`, owned(updateFolder));
  api.delete(`${base}/folders/:id`, owned(deleteFolder));

  api.get(base, owned(listMaterials));
  api.post(base, owned(createMaterial));
  api.post(`${base}/upload`, { bodyLimit: 55 * 1024 * 1024 }, owned(uploadMaterial));
  api.post(`${base}/import`, { bodyLimit: 10 * 1024 * 1024 }, owned(importMaterials));
  api.post(`${base}/batch`, owned(batchMaterials));

  api.get(`${base}/:id`, owned(getMaterial));
  api.patch(`${base}/:id`, owned(updateMaterial));
  api.delete(`${base}/:id`, owned(deleteMaterial));
  api.get(`${base}/:id/media/:index`, owned(getMaterialMedia));
}

function folderView(folder: MaterialFolder, itemCount = 0) {
  return {
    id: folder.id,
    name: folder.name,
    description: folder.description ?? "",
    sortOrder: folder.sortOrder,
    itemCount,
    createdAt: folder.createdAt.toISOString(),
    updatedAt: folder.updatedAt.toISOString(),
  };
}

function rethrowFolderConflict(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
    throw new ApiError(409, "DUPLICATE_ENTRY", "同名文件夹已存在");
  }
  throw error;
}

async function listFolders(ownerId: string) {
  const [folders, counts] = await Promise.all([
    db.materialFolder.findMany({
      where: { ownerId },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    }),
    db.materialItem.groupBy({
      by: ["folderId"],
      where: { ownerId, folderId: { not: null } },
      _count: { _all: true },
    }),
  ]);
  const countMap = new Map(counts.map((c) => [c.folderId, c._count._all]));
  return {
    items: folders.map((f) => folderView(f, countMap.get(f.id) ?? 0)),
  };
}

async function createFolder(ownerId: string, req: FastifyRequest, reply: FastifyReply) {
  const body = z.object({
    name: z.string().trim().min(1, "请填写文件夹名称").max(40),
    description: z.string().trim().max(200).optional(),
    sortOrder: z.number().int().min(0).max(10_000).default(0),
  }).parse(req.body);
  if (isReservedLibraryName(body.name)) {
    throw invalid("该文件夹名称为系统保留名称，请换一个名称");
  }
  try {
    const created = await db.materialFolder.create({
      data: {
        ownerId,
        name: body.name,
        description: body.description ?? null,
        sortOrder: body.sortOrder,
      },
    });
    return reply.code(201).send(folderView(created, 0));
  } catch (error) {
    rethrowFolderConflict(error);
  }
}

async function updateFolder(ownerId: string, req: FastifyRequest) {
  const { id } = idParam.parse(req.params);
  const body = z.object({
    name: z.string().trim().min(1).max(40).optional(),
    description: z.string().trim().max(200).nullable().optional(),
    sortOrder: z.number().int().min(0).max(10_000).optional(),
  }).parse(req.body);
  if (body.name !== undefined && isReservedLibraryName(body.name)) {
    throw invalid("该文件夹名称为系统保留名称，请换一个名称");
  }
  const existing = await db.materialFolder.findFirst({ where: { id, ownerId } });
  if (!existing) throw missing("没有找到该文件夹");
  try {
    const updated = await db.materialFolder.update({
      where: { id },
      data: {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.description !== undefined ? { description: body.description } : {}),
        ...(body.sortOrder !== undefined ? { sortOrder: body.sortOrder } : {}),
      },
    });
    const count = await db.materialItem.count({ where: { ownerId, folderId: id } });
    return folderView(updated, count);
  } catch (error) {
    rethrowFolderConflict(error);
  }
}

async function deleteFolder(ownerId: string, req: FastifyRequest, reply: FastifyReply) {
  const { id } = idParam.parse(req.params);
  const deleted = await db.materialFolder.deleteMany({ where: { id, ownerId } });
  if (!deleted.count) throw missing("没有找到该文件夹");
  return reply.code(204).send();
}

const materialQuerySchema = z.object({
  q: z.string().trim().max(200).optional(),
  kind: z.enum(["all", "copy", "post", "snippet", "title", "body", "selling_point", "image", "video"]).default("all"),
  folderId: z.union([z.uuid(), z.literal("unfiled")]).optional(),
  tag: z.string().trim().max(40).optional(),
  sort: z.enum(["latest", "updated", "likes"]).default("updated"),
  page: z.coerce.number().int().min(1).max(1000000).optional(),
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

function materialFilter(ownerId: string, query: z.output<typeof materialQuerySchema>): Prisma.MaterialItemWhereInput {
  const term = query.q ? escapeLikeTerm(query.q) : undefined;
  return {
    ownerId,
    ...(query.kind === "copy"
      ? { kind: { in: ["post", "title", "body", "selling_point"] } }
      : query.kind === "snippet"
        ? { kind: { in: ["title", "body", "selling_point"] } }
        : query.kind !== "all"
          ? { kind: query.kind }
          : {}),
    ...(query.folderId ? { folderId: query.folderId === "unfiled" ? null : query.folderId } : {}),
    ...(query.tag ? { tags: { has: query.tag } } : {}),
    ...(term ? {
      OR: [
        { title: { contains: term, mode: "insensitive" } },
        { content: { contains: term, mode: "insensitive" } },
        { summary: { contains: term, mode: "insensitive" } },
        { author: { contains: term, mode: "insensitive" } },
        { tags: { has: query.q! } },
      ],
    } : {}),
  };
}

async function listMaterials(ownerId: string, req: FastifyRequest) {
  const query = materialQuerySchema.parse(req.query);
  const where = materialFilter(ownerId, query);
  const cursor = query.page ? undefined : query.cursor;
  const anchor = cursor
    ? await db.materialItem.findFirst({ where: { ...where, id: cursor }, select: { id: true } })
    : null;
  if (cursor && !anchor) throw missing("分页游标不存在");

  const orderBy: Prisma.MaterialItemOrderByWithRelationInput[] =
    query.sort === "likes"
      ? [{ likes: "desc" }, { updatedAt: "desc" }, { id: "desc" }]
      : query.sort === "latest"
        ? [{ createdAt: "desc" }, { id: "desc" }]
        : [{ updatedAt: "desc" }, { id: "desc" }];

  const [rows, total, kindGroups] = await Promise.all([
    db.materialItem.findMany({
      where,
      orderBy,
      ...(anchor ? { cursor: anchor } : {}),
      skip: query.page ? (query.page - 1) * query.limit : anchor ? 1 : 0,
      take: query.page ? query.limit : query.limit + 1,
    }),
    db.materialItem.count({ where }),
    db.materialItem.groupBy({
      by: ["kind"],
      where: { ...where, kind: undefined },
      _count: { _all: true },
    }),
  ]);

  const kinds: Record<string, number> = { post: 0, title: 0, body: 0, selling_point: 0, image: 0, video: 0, snippet: 0, copy: 0 };
  for (const g of kindGroups) kinds[g.kind] = g._count._all;
  kinds.snippet = kinds.title + kinds.body + kinds.selling_point;
  kinds.copy = kinds.post + kinds.snippet;

  const page = rows.slice(0, query.limit);
  return {
    items: page.map(materialItemView),
    nextCursor: rows.length > query.limit ? page[page.length - 1]!.id : null,
    total,
    facets: { kinds },
  };
}

async function createMaterial(ownerId: string, req: FastifyRequest, reply: FastifyReply) {
  const body = z.object({
    kind: materialKindSchema.default("post"),
    title: z.string().trim().min(1, "请填写素材标题").max(200),
    content: z.string().max(12000).default(""),
    summary: z.string().trim().max(400).optional(),
    tags: z.array(z.string().max(40)).max(20).default([]),
    folderId: z.uuid().nullable().optional(),
    sourceUrl: z.string().trim().max(1500).nullable().optional(),
    sourceNoteId: z.string().trim().max(100).nullable().optional(),
    author: z.string().trim().max(100).default(""),
    likes: z.number().int().min(0).max(100_000_000).default(0),
    metadata: z.record(z.string(), z.unknown()).nullable().optional(),
  }).parse(req.body);
  await requireMaterialFolder(ownerId, body.folderId);

  const title = truncateCodePoints(body.title, 200);
  const content = truncateCodePoints(cleanPostContent(body.content), 12000);
  const tags = normalizeLibraryTags(body.tags, 20);
  const summary = truncateCodePoints(
    (body.summary ?? cleanPostContent(content || title).replace(/\s+/g, " ")).trim(),
    240,
  );
  const dedupKey = computeMaterialDedupKey({
    sourceNoteId: body.sourceNoteId,
    kind: body.kind,
    title,
    content,
  });

  const existing = await db.materialItem.findUnique({
    where: { ownerId_dedupKey: { ownerId, dedupKey } },
  });

  if (existing) {
    const updated = await db.materialItem.update({
      where: { id: existing.id },
      data: {
        title,
        content,
        summary,
        tags: tags.length ? tags : existing.tags,
        ...(body.folderId !== undefined ? { folderId: body.folderId } : {}),
        ...(body.sourceUrl !== undefined ? { sourceUrl: body.sourceUrl } : {}),
        ...(body.author ? { author: truncateCodePoints(body.author, 100) } : {}),
        likes: Math.max(body.likes, existing.likes),
        ...(body.metadata ? { metadata: body.metadata as Prisma.InputJsonValue } : {}),
      },
    });
    return reply.code(200).send({ item: materialItemView(updated), created: false });
  }

  const created = await db.materialItem.create({
    data: {
      ownerId,
      folderId: body.folderId ?? null,
      dedupKey,
      kind: body.kind,
      title,
      content,
      summary,
      tags,
      sourceType: "manual",
      sourceNoteId: body.sourceNoteId ?? null,
      sourceUrl: body.sourceUrl ?? null,
      author: truncateCodePoints(body.author, 100),
      likes: body.likes,
      mediaRefs: [] as Prisma.InputJsonValue,
      ...(body.metadata ? { metadata: body.metadata as Prisma.InputJsonValue } : {}),
    },
  });
  return reply.code(201).send({ item: materialItemView(created), created: true });
}

async function restoreTopicMaterial(
  tx: Prisma.TransactionClient,
  ownerId: string,
  topicId: string,
  guard: { ownerId: string } | { savedMaterialId: string },
) {
  const remaining = await tx.materialItem.findFirst({
    where: { ownerId, sourceTopicItemId: topicId },
    orderBy: { updatedAt: "desc" },
    select: { id: true },
  });
  await tx.topicItem.updateMany({
    where: { id: topicId, ...guard },
    data: { savedMaterialId: remaining?.id ?? null },
  });
}

async function deleteMaterials(ownerId: string, uniqueIds: string[]) {
  const targets = await db.materialItem.findMany({ where: { id: { in: uniqueIds }, ownerId } });
  if (!targets.length) return { affected: 0 };
  const targetIds = targets.map((t) => t.id);
  await db.$transaction(async (tx) => {
    const linked = await tx.topicItem.findMany({
      where: { ownerId, savedMaterialId: { in: targetIds } },
      select: { id: true },
    });
    await tx.materialItem.deleteMany({ where: { id: { in: targetIds }, ownerId } });
    for (const topic of linked) {
      await restoreTopicMaterial(tx, ownerId, topic.id, { ownerId });
    }
  });
  await Promise.allSettled(targets.map((t) => cleanupStoredMedia(parseStoredMediaRefs(t.mediaRefs))));
  return { affected: targets.length };
}

async function batchMaterials(ownerId: string, req: FastifyRequest) {
  const body = z.object({
    ids: z.array(z.uuid()).min(1).max(100),
    action: z.enum(["move_folder", "delete"]),
    folderId: z.uuid().nullable().optional(),
  }).parse(req.body);

  const uniqueIds = [...new Set(body.ids)];
  if (body.action === "move_folder") {
    await requireMaterialFolder(ownerId, body.folderId);
    const res = await db.materialItem.updateMany({
      where: { id: { in: uniqueIds }, ownerId },
      data: { folderId: body.folderId ?? null },
    });
    return { affected: res.count };
  }
  return deleteMaterials(ownerId, uniqueIds);
}

async function getMaterial(ownerId: string, req: FastifyRequest) {
  const { id } = idParam.parse(req.params);
  const item = await db.materialItem.findFirst({ where: { id, ownerId } });
  if (!item) throw missing("没有找到该素材");
  return { item: materialItemView(item) };
}

async function updateMaterial(ownerId: string, req: FastifyRequest) {
  const { id } = idParam.parse(req.params);
  const body = z.object({
    kind: materialKindSchema.optional(),
    title: z.string().trim().min(1).max(200).optional(),
    content: z.string().max(12000).optional(),
    summary: z.string().trim().max(400).optional(),
    tags: z.array(z.string().max(40)).max(20).optional(),
    folderId: z.uuid().nullable().optional(),
    author: z.string().trim().max(100).optional(),
    likes: z.number().int().min(0).max(100_000_000).optional(),
  }).parse(req.body);

  const existing = await db.materialItem.findFirst({ where: { id, ownerId } });
  if (!existing) throw missing("没有找到该素材");
  await requireMaterialFolder(ownerId, body.folderId);

  const updated = await db.materialItem.update({
    where: { id },
    data: {
      ...(body.kind !== undefined ? { kind: body.kind } : {}),
      ...(body.title !== undefined ? { title: truncateCodePoints(body.title, 200) } : {}),
      ...(body.content !== undefined ? { content: truncateCodePoints(cleanPostContent(body.content), 12000) } : {}),
      ...(body.summary !== undefined || body.content !== undefined ? {
        summary: truncateCodePoints(body.summary ?? cleanPostContent(body.content!).replace(/\s+/g, " "), 240),
      } : {}),
      ...(body.tags !== undefined ? { tags: normalizeLibraryTags(body.tags, 20) } : {}),
      ...(body.folderId !== undefined ? { folderId: body.folderId } : {}),
      ...(body.author !== undefined ? { author: truncateCodePoints(body.author, 100) } : {}),
      ...(body.likes !== undefined ? { likes: body.likes } : {}),
    },
  });
  return { item: materialItemView(updated) };
}

async function deleteMaterial(ownerId: string, req: FastifyRequest, reply: FastifyReply) {
  const { id } = idParam.parse(req.params);
  const existing = await db.materialItem.findFirst({ where: { id, ownerId } });
  if (!existing) throw missing("没有找到该素材");
  await db.$transaction(async (tx) => {
    const linked = await tx.topicItem.findMany({ where: { ownerId, savedMaterialId: id }, select: { id: true } });
    await tx.materialItem.delete({ where: { id } });
    for (const topic of linked) {
      await restoreTopicMaterial(tx, ownerId, topic.id, { savedMaterialId: id });
    }
  });
  await cleanupStoredMedia(parseStoredMediaRefs(existing.mediaRefs));
  return reply.code(204).send();
}

async function getMaterialMedia(ownerId: string, req: FastifyRequest, reply: FastifyReply) {
  const { id, index } = z.object({
    id: z.uuid(),
    index: z.coerce.number().int().min(0).max(20),
  }).parse(req.params);
  const item = await db.materialItem.findFirst({ where: { id, ownerId }, select: { mediaRefs: true } });
  if (!item) throw missing("没有找到该素材");
  const refs = parseStoredMediaRefs(item.mediaRefs);
  const ref = refs[index];
  if (!ref) throw missing("没有找到该素材文件");
  return sendMedia(reply, ref, req.headers.range);
}
