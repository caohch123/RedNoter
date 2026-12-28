import type { MaterialItem, Prisma } from "@prisma/client";
import type { FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { db } from "../config.js";
import { missing } from "../http-helpers.js";
import {
  cleanPostContent,
  cleanupStoredMedia,
  computeMaterialDedupKey,
  importLegacyImages,
  isLegacyLocalImagePath,
  normalizeLibraryTags,
  truncateCodePoints,
} from "../library-media.js";
import { materialItemView } from "../material-views.js";
import { materialKindSchema, requireMaterialFolder } from "./material-input.js";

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

const importSchema = z.object({
  items: z.array(importMaterialSchema).min(1, "请提供至少一条素材").max(500),
  folderId: z.uuid().nullable().optional(),
  source: z.enum(["manual", "json", "legacy_local"]).default("json"),
});

type ImportRequest = z.output<typeof importSchema>;
type ImportItem = z.output<typeof importMaterialSchema>;

async function validateImportFolders(ownerId: string, body: ImportRequest) {
  await requireMaterialFolder(ownerId, body.folderId);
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
}

function prepareImportItem(raw: ImportItem) {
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
  return { raw, title, content, tags, summary, legacyImages, dedupKey };
}

type PreparedItem = ReturnType<typeof prepareImportItem>;

function updateImportedMaterial(existing: MaterialItem, item: PreparedItem, defaultFolder: ImportRequest["folderId"]) {
  const { raw, title, content, summary, tags } = item;
  // An explicit null moves an existing material out of its folder.
  const folderId = raw.folderId === undefined ? defaultFolder : raw.folderId;
  return db.materialItem.update({
    where: { id: existing.id },
    data: {
      title,
      content: content || existing.content,
      summary: summary || existing.summary,
      tags: tags.length ? tags : existing.tags,
      author: truncateCodePoints(raw.author, 100) || existing.author,
      likes: Math.max(raw.likes, existing.likes),
      ...(folderId !== undefined ? { folderId } : {}),
    },
  });
}

async function createImportedMaterial(ownerId: string, item: PreparedItem, body: ImportRequest) {
  const { raw, title, content, summary, tags, dedupKey, legacyImages } = item;
  const images = body.source === "legacy_local" ? await importLegacyImages(legacyImages, "mat") : [];
  return db.materialItem.create({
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
  }).catch(async (error) => {
    await cleanupStoredMedia(images);
    throw error;
  });
}

export async function importMaterials(ownerId: string, req: FastifyRequest, reply: FastifyReply) {
  const body = importSchema.parse(req.body);
  await validateImportFolders(ownerId, body);

  const saved: MaterialItem[] = [];
  let createdCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;

  // Later entries can update a duplicate inserted earlier in this same request.
  for (const raw of body.items) {
    const item = prepareImportItem(raw);
    const existing = await db.materialItem.findUnique({
      where: { ownerId_dedupKey: { ownerId, dedupKey: item.dedupKey } },
    });
    if (!existing) {
      saved.push(await createImportedMaterial(ownerId, item, body));
      createdCount++;
    } else if (body.source === "legacy_local") {
      saved.push(existing);
      skippedCount++;
    } else {
      saved.push(await updateImportedMaterial(existing, item, body.folderId));
      updatedCount++;
    }
  }

  return reply.code(createdCount > 0 ? 201 : 200).send({
    items: saved.map(materialItemView),
    createdCount,
    updatedCount,
    skippedCount,
  });
}
