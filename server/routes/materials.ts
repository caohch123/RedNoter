import { createHash, randomUUID } from "node:crypto";
import { Prisma, type MaterialFolder, type MaterialItem } from "@prisma/client";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { db } from "../config.js";
import { ApiError, invalid, mapMultipartUploadError, missing, sendMedia } from "../http-helpers.js";
import {
  cleanPostContent,
  cleanupStoredMedia,
  computeMaterialDedupKey,
  detectLibraryImageMime,
  detectLibraryVideoMime,
  escapeLikeTerm,
  importLegacyImages,
  isLegacyLocalImagePath,
  isReservedLibraryName,
  normalizeLibraryTags,
  parseStoredMediaRefs,
  truncateCodePoints,
  type StoredMediaRef,
} from "../library-media.js";
import { materialItemView, type MaterialKind } from "../material-views.js";
import { deleteMedia, storeMedia } from "../media.js";

const idParam = z.object({ id: z.uuid() });
const materialKindSchema = z.enum(["post", "title", "body", "selling_point", "image", "video"]);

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

function parseTagsInput(raw: string | undefined): string[] {
  if (!raw?.trim()) return [];
  const trimmed = raw.trim();
  if (trimmed.startsWith("[")) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return normalizeLibraryTags(parsed.filter((v): v is string => typeof v === "string"), 20);
      }
    } catch {
      // fall through to comma-separated split
    }
  }
  return normalizeLibraryTags(trimmed.split(/[,，\s]+/), 20);
}

export function registerMaterialRoutes(
  api: FastifyInstance,
  deps: { owner(req: FastifyRequest): Promise<string> },
) {
  const base = "/v1/creation/materials";

  // ---------- Folders ----------
  api.get(`${base}/folders`, async (req) => {
    const ownerId = await deps.owner(req);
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
  });

  api.post(`${base}/folders`, async (req, reply) => {
    const ownerId = await deps.owner(req);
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
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ApiError(409, "DUPLICATE_ENTRY", "同名文件夹已存在");
      }
      throw error;
    }
  });

  api.patch(`${base}/folders/:id`, async (req) => {
    const ownerId = await deps.owner(req);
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
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ApiError(409, "DUPLICATE_ENTRY", "同名文件夹已存在");
      }
      throw error;
    }
  });

  api.delete(`${base}/folders/:id`, async (req, reply) => {
    const ownerId = await deps.owner(req);
    const { id } = idParam.parse(req.params);
    const deleted = await db.materialFolder.deleteMany({ where: { id, ownerId } });
    if (!deleted.count) throw missing("没有找到该文件夹");
    return reply.code(204).send();
  });

  // ---------- List / Search ----------
  api.get(base, async (req) => {
    const ownerId = await deps.owner(req);
    const query = z.object({
      q: z.string().trim().max(200).optional(),
      kind: z.enum(["all", "copy", "post", "snippet", "title", "body", "selling_point", "image", "video"]).default("all"),
      folderId: z.union([z.uuid(), z.literal("unfiled")]).optional(),
      tag: z.string().trim().max(40).optional(),
      sort: z.enum(["latest", "updated", "likes"]).default("updated"),
      page: z.coerce.number().int().min(1).max(1000000).optional(),
      cursor: z.uuid().optional(),
      limit: z.coerce.number().int().min(1).max(100).default(20),
    }).parse(req.query);

    const term = query.q ? escapeLikeTerm(query.q) : undefined;
    const where: Prisma.MaterialItemWhereInput = {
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

    const anchor = !query.page && query.cursor
      ? await db.materialItem.findFirst({ where: { ...where, id: query.cursor }, select: { id: true } })
      : undefined;
    if (!query.page && query.cursor && !anchor) throw missing("分页游标不存在");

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
        ...(anchor ? { cursor: { id: anchor.id } } : {}),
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
  });

  // ---------- Create text/structured material ----------
  api.post(base, async (req, reply) => {
    const ownerId = await deps.owner(req);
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

    if (body.folderId) {
      const folder = await db.materialFolder.findFirst({ where: { id: body.folderId, ownerId }, select: { id: true } });
      if (!folder) throw missing("没有找到目标文件夹");
    }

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
  });

  // ---------- Upload image, video, or text file ----------
  api.post(`${base}/upload`, { bodyLimit: 55 * 1024 * 1024 }, async (req, reply) => {
    const ownerId = await deps.owner(req);
    let filename = "upload";
    let bytes: Buffer | undefined;
    let folderId: string | null = null;
    let titleInput: string | undefined;
    let summaryInput: string | undefined;
    let tags: string[] = [];
    let kindOverride: MaterialKind | undefined;

    if (req.isMultipart()) {
      const fields: Record<string, string> = {};
      try {
        for await (const part of req.parts({ limits: { files: 1, parts: 20, fileSize: 50 * 1024 * 1024 } })) {
          if (part.type === "file") {
            filename = part.filename.split(/[\\/]/).at(-1)?.replace(/[\x00-\x1f\x7f]/g, "").slice(-160) || "upload";
            bytes = await part.toBuffer();
            if (part.file.truncated || bytes.length > 50 * 1024 * 1024) {
              throw new ApiError(413, "FILE_TOO_LARGE", "文件过大，图片最多 10 MB，视频最多 50 MB");
            }
          } else {
            fields[part.fieldname] = String(part.value ?? "");
          }
        }
      } catch (error) {
        const mapped = mapMultipartUploadError(error, {
          maxBytes: 50 * 1024 * 1024,
          tooLargeMessage: "文件过大，图片最多 10 MB，视频最多 50 MB",
          contentLengthHeader: req.headers["content-length"],
        });
        if (mapped) throw mapped;
        throw error;
      }
      if (fields.folderId) folderId = z.uuid().parse(fields.folderId);
      if (fields.title?.trim()) titleInput = fields.title.trim();
      if (fields.summary?.trim()) summaryInput = fields.summary.trim();
      if (fields.tags) tags = parseTagsInput(fields.tags);
      if (fields.kind) kindOverride = materialKindSchema.parse(fields.kind);
    } else {
      const body = z.object({
        filename: z.string().trim().min(1).max(160).default("upload"),
        dataBase64: z.string().min(1, "请提供文件内容"),
        folderId: z.uuid().nullable().optional(),
        title: z.string().trim().max(200).optional(),
        summary: z.string().trim().max(400).optional(),
        tags: z.array(z.string().max(40)).max(20).optional(),
        kind: materialKindSchema.optional(),
      }).parse(req.body);
      filename = body.filename.split(/[\\/]/).at(-1)?.replace(/[\x00-\x1f\x7f]/g, "").slice(-160) || "upload";
      const cleanedBase64 = body.dataBase64.replace(/^data:[^;]+;base64,/, "");
      bytes = Buffer.from(cleanedBase64, "base64");
      if (bytes.length > 50 * 1024 * 1024) {
        throw new ApiError(413, "FILE_TOO_LARGE", "文件过大，图片最多 10 MB，视频最多 50 MB");
      }
      folderId = body.folderId ?? null;
      titleInput = body.title;
      summaryInput = body.summary;
      tags = normalizeLibraryTags(body.tags, 20);
      kindOverride = body.kind;
    }

    if (!bytes?.length) throw invalid("请选择要上传的文件");
    if (folderId) {
      const folder = await db.materialFolder.findFirst({ where: { id: folderId, ownerId }, select: { id: true } });
      if (!folder) throw missing("没有找到目标文件夹");
    }

    const detectedImageMime = detectLibraryImageMime(bytes);
    const detectedVideoMime = detectedImageMime ? undefined : detectLibraryVideoMime(bytes);
    let mime: string;
    let kind: MaterialKind;
    let role: "cover" | "media" | "file" = "cover";
    let content = "";

    if (detectedImageMime) {
      if (bytes.length > 10 * 1024 * 1024) {
        throw new ApiError(413, "FILE_TOO_LARGE", "图片过大，最多支持 10 MB");
      }
      mime = detectedImageMime;
      kind = kindOverride ?? "image";
      role = "cover";
    } else if (detectedVideoMime) {
      if (bytes.length > 50 * 1024 * 1024) {
        throw new ApiError(413, "FILE_TOO_LARGE", "视频过大，最多支持 50 MB");
      }
      mime = detectedVideoMime;
      kind = kindOverride ?? "video";
      role = "media";
    } else {
      if (!/\.(txt|md|markdown)$/i.test(filename)) {
        throw invalid("仅支持上传 JPG、PNG、WebP、GIF 图片，MP4、WebM、MOV 视频，或 UTF-8 文本文件");
      }
      if (bytes.length > 512 * 1024) throw invalid("文本素材最多 512 KB");
      let decoded: string;
      try {
        decoded = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      } catch {
        throw invalid("请使用 UTF-8 编码的文本文件");
      }
      if (decoded.includes("\0")) throw invalid("请使用 UTF-8 编码的文本文件");
      mime = /\.(md|markdown)$/i.test(filename) ? "text/markdown" : "text/plain";
      kind = kindOverride ?? "body";
      role = "file";
      content = truncateCodePoints(cleanPostContent(decoded), 12000);
    }

    const objectKey = `mat-${randomUUID()}`;
    await storeMedia(objectKey, mime, bytes);

    const mediaRefs: StoredMediaRef[] = [{
      objectKey,
      mime,
      size: bytes.length,
      role,
      filename,
    }];
    const title = truncateCodePoints(
      titleInput || filename.replace(/\.[^.]+$/, "") || "上传素材",
      200,
    );
    const summary = truncateCodePoints(
      summaryInput ?? (content ? content.replace(/\s+/g, " ").trim() : `${filename} (${Math.max(1, Math.round(bytes.length / 1024))} KB)`),
      240,
    );
    const dedupKey = computeMaterialDedupKey({
      kind,
      title,
      content,
      objectKey: createHash("sha256").update(bytes).digest("hex"),
    });

    try {
      const created = await db.materialItem.create({
        data: {
          ownerId,
          folderId,
          dedupKey,
          kind,
          title,
          content,
          summary,
          tags,
          sourceType: "upload",
          mediaRefs: mediaRefs as unknown as Prisma.InputJsonValue,
          metadata: { filename, size: bytes.length, mime } as Prisma.InputJsonValue,
        },
      });
      return reply.code(201).send({ item: materialItemView(created), created: true });
    } catch (error) {
      await deleteMedia(objectKey).catch(() => undefined);
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        const duplicate = await db.materialItem.findUnique({ where: { ownerId_dedupKey: { ownerId, dedupKey } } });
        if (duplicate) return { item: materialItemView(duplicate), created: false };
      }
      throw error;
    }
  });

  // ---------- Ingest XHS URL directly into Materials ----------
  const importMaterialSchema = z.object({
    id: z.string().trim().max(200).optional(),
    kind: materialKindSchema.default("post"),
    title: z.string().trim().min(1).max(200),
    content: z.string().max(12000).default(""),
    summary: z.string().trim().max(400).optional(),
    author: z.string().trim().max(100).default(""),
    likes: z.number().int().min(0).max(100_000_000).default(0),
    tags: z.array(z.string().max(40)).max(30).optional(),
    images: z.array(z.string().max(1500)).max(30).optional(),
    sourceUrl: z.string().trim().max(1500).optional(),
    sourceNoteId: z.string().trim().max(100).optional(),
    folderId: z.uuid().nullable().optional(),
  });

  api.post(`${base}/import`, { bodyLimit: 10 * 1024 * 1024 }, async (req, reply) => {
    const ownerId = await deps.owner(req);
    const body = z.object({
      items: z.array(importMaterialSchema).min(1, "请提供至少一条素材").max(500),
      folderId: z.uuid().nullable().optional(),
      source: z.enum(["manual", "json", "legacy_local"]).default("json"),
    }).parse(req.body);

    if (body.folderId) {
      const folder = await db.materialFolder.findFirst({ where: { id: body.folderId, ownerId }, select: { id: true } });
      if (!folder) throw missing("没有找到目标文件夹");
    }
    const itemFolderIds = [
      ...new Set(body.items.map((item) => item.folderId).filter((id): id is string => Boolean(id))),
    ];
    if (itemFolderIds.length) {
      const ownedFolders = await db.materialFolder.findMany({
        where: { id: { in: itemFolderIds }, ownerId },
        select: { id: true },
      });
      if (ownedFolders.length !== itemFolderIds.length) {
        throw missing("未找到素材目录");
      }
    }

    const saved: MaterialItem[] = [];
    let createdCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;

    for (const raw of body.items) {
      const title = truncateCodePoints(raw.title.trim(), 200);
      const content = truncateCodePoints(cleanPostContent(raw.content), 12000);
      const tags = normalizeLibraryTags(raw.tags, 20);
      const summary = truncateCodePoints((raw.summary ?? content.replace(/\s+/g, " ")).trim(), 240);
      const legacyImages = (raw.images ?? []).filter(isLegacyLocalImagePath);
      const dedupKey = computeMaterialDedupKey({
        sourceNoteId: raw.sourceNoteId,
        legacyId: raw.id,
        kind: raw.kind,
        title,
        content,
      });

      const existing = await db.materialItem.findUnique({
        where: { ownerId_dedupKey: { ownerId, dedupKey } },
      });

      if (existing) {
        if (body.source === "legacy_local") {
          skippedCount += 1;
          saved.push(existing);
          continue;
        }
        const updated = await db.materialItem.update({
          where: { id: existing.id },
          data: {
            title,
            content: content || existing.content,
            summary: summary || existing.summary,
            tags: tags.length ? tags : existing.tags,
            author: truncateCodePoints(raw.author, 100) || existing.author,
            likes: Math.max(raw.likes, existing.likes),
            ...(raw.folderId !== undefined ? { folderId: raw.folderId } : body.folderId !== undefined ? { folderId: body.folderId } : {}),
          },
        });
        updatedCount += 1;
        saved.push(updated);
      } else {
        const images = body.source === "legacy_local" ? await importLegacyImages(legacyImages, "mat") : [];
        const created = await db.materialItem.create({
          data: {
            ownerId,
            folderId: raw.folderId ?? body.folderId ?? null,
            dedupKey,
            kind: raw.kind,
            title,
            content: content || title,
            summary,
            tags,
            sourceType: body.source,
            sourceNoteId: raw.sourceNoteId ?? null,
            sourceUrl: raw.sourceUrl ?? null,
            author: truncateCodePoints(raw.author, 100),
            likes: raw.likes,
            mediaRefs: images as Prisma.InputJsonValue,
            ...(raw.id || legacyImages.length ? {
              metadata: {
                ...(raw.id ? { legacyId: raw.id } : {}),
                ...(legacyImages.length ? { legacyImages } : {}),
              } as Prisma.InputJsonValue,
            } : {}),
          },
        }).catch(async (error) => { await cleanupStoredMedia(images); throw error; });
        createdCount += 1;
        saved.push(created);
      }
    }

    return reply.code(createdCount > 0 ? 201 : 200).send({
      items: saved.map(materialItemView),
      createdCount,
      updatedCount,
      skippedCount,
    });
  });

  // ---------- Batch operations ----------
  api.post(`${base}/batch`, async (req) => {
    const ownerId = await deps.owner(req);
    const body = z.object({
      ids: z.array(z.uuid()).min(1).max(100),
      action: z.enum(["move_folder", "delete"]),
      folderId: z.uuid().nullable().optional(),
    }).parse(req.body);

    const uniqueIds = [...new Set(body.ids)];
    if (body.action === "move_folder") {
      if (body.folderId) {
        const folder = await db.materialFolder.findFirst({ where: { id: body.folderId, ownerId }, select: { id: true } });
        if (!folder) throw missing("没有找到目标文件夹");
      }
      const res = await db.materialItem.updateMany({
        where: { id: { in: uniqueIds }, ownerId },
        data: { folderId: body.folderId ?? null },
      });
      return { affected: res.count };
    }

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
        const remaining = await tx.materialItem.findFirst({
          where: { ownerId, sourceTopicItemId: topic.id },
          orderBy: { updatedAt: "desc" },
          select: { id: true },
        });
        await tx.topicItem.updateMany({
          where: { id: topic.id, ownerId },
          data: { savedMaterialId: remaining?.id ?? null },
        });
      }
    });
    await Promise.allSettled(targets.map((t) => cleanupStoredMedia(parseStoredMediaRefs(t.mediaRefs))));
    return { affected: targets.length };
  });

  // ---------- Single item CRUD & media stream ----------
  api.get(`${base}/:id`, async (req) => {
    const ownerId = await deps.owner(req);
    const { id } = idParam.parse(req.params);
    const item = await db.materialItem.findFirst({ where: { id, ownerId } });
    if (!item) throw missing("没有找到该素材");
    return { item: materialItemView(item) };
  });

  api.patch(`${base}/:id`, async (req) => {
    const ownerId = await deps.owner(req);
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
    if (body.folderId) {
      const folder = await db.materialFolder.findFirst({ where: { id: body.folderId, ownerId }, select: { id: true } });
      if (!folder) throw missing("没有找到目标文件夹");
    }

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
  });

  api.delete(`${base}/:id`, async (req, reply) => {
    const ownerId = await deps.owner(req);
    const { id } = idParam.parse(req.params);
    const existing = await db.materialItem.findFirst({ where: { id, ownerId } });
    if (!existing) throw missing("没有找到该素材");
    await db.$transaction(async (tx) => {
      const linked = await tx.topicItem.findMany({ where: { ownerId, savedMaterialId: id }, select: { id: true } });
      await tx.materialItem.delete({ where: { id } });
      for (const topic of linked) {
        const remaining = await tx.materialItem.findFirst({
          where: { ownerId, sourceTopicItemId: topic.id },
          orderBy: { updatedAt: "desc" },
          select: { id: true },
        });
        await tx.topicItem.updateMany({
          where: { id: topic.id, savedMaterialId: id },
          data: { savedMaterialId: remaining?.id ?? null },
        });
      }
    });
    await cleanupStoredMedia(parseStoredMediaRefs(existing.mediaRefs));
    return reply.code(204).send();
  });

  api.get(`${base}/:id/media/:index`, async (req, reply) => {
    const ownerId = await deps.owner(req);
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
  });
}
