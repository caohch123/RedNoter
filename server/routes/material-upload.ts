import { createHash, randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import type { FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { db } from "../config.js";
import { ApiError, invalid, mapMultipartUploadError } from "../http-helpers.js";
import {
  cleanPostContent,
  computeMaterialDedupKey,
  detectLibraryImageMime,
  detectLibraryVideoMime,
  normalizeLibraryTags,
  truncateCodePoints,
  type StoredMediaRef,
} from "../library-media.js";
import { materialItemView, type MaterialKind } from "../material-views.js";
import { deleteMedia, storeMedia } from "../media.js";
import { materialKindSchema, requireMaterialFolder } from "./material-input.js";

const maxFileBytes = 50 * 1024 * 1024;
const tooLargeMessage = "文件过大，图片最多 10 MB，视频最多 50 MB";

function uploadFilename(value: string) {
  return value.split(/[\\/]/).at(-1)?.replace(/[\x00-\x1f\x7f]/g, "").slice(-160) || "upload";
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

async function readMultipartUpload(req: FastifyRequest) {
  let filename = "upload";
  let bytes: Buffer | undefined;
  const fields: Record<string, string> = {};
  try {
    for await (const part of req.parts({ limits: { files: 1, parts: 20, fileSize: maxFileBytes } })) {
      if (part.type === "file") {
        filename = uploadFilename(part.filename);
        bytes = await part.toBuffer();
        if (part.file.truncated || bytes.length > maxFileBytes) {
          throw new ApiError(413, "FILE_TOO_LARGE", tooLargeMessage);
        }
      } else {
        fields[part.fieldname] = String(part.value ?? "");
      }
    }
  } catch (error) {
    const mapped = mapMultipartUploadError(error, {
      maxBytes: maxFileBytes,
      tooLargeMessage,
      contentLengthHeader: req.headers["content-length"],
    });
    if (mapped) throw mapped;
    throw error;
  }
  return {
    filename,
    bytes,
    folderId: fields.folderId ? z.uuid().parse(fields.folderId) : null,
    titleInput: fields.title?.trim() || undefined,
    summaryInput: fields.summary?.trim() || undefined,
    tags: parseTagsInput(fields.tags),
    kindOverride: fields.kind ? materialKindSchema.parse(fields.kind) : undefined,
  };
}

function readBase64Upload(req: FastifyRequest) {
  const body = z.object({
    filename: z.string().trim().min(1).max(160).default("upload"),
    dataBase64: z.string().min(1, "请提供文件内容"),
    folderId: z.uuid().nullable().optional(),
    title: z.string().trim().max(200).optional(),
    summary: z.string().trim().max(400).optional(),
    tags: z.array(z.string().max(40)).max(20).optional(),
    kind: materialKindSchema.optional(),
  }).parse(req.body);
  const filename = uploadFilename(body.filename);
  const cleanedBase64 = body.dataBase64.replace(/^data:[^;]+;base64,/, "");
  const bytes = Buffer.from(cleanedBase64, "base64");
  if (bytes.length > maxFileBytes) {
    throw new ApiError(413, "FILE_TOO_LARGE", tooLargeMessage);
  }
  return {
    filename,
    bytes,
    folderId: body.folderId ?? null,
    titleInput: body.title,
    summaryInput: body.summary,
    tags: normalizeLibraryTags(body.tags, 20),
    kindOverride: body.kind,
  };
}

function decodeTextFile(filename: string, bytes: Buffer) {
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
  return truncateCodePoints(cleanPostContent(decoded), 12000);
}

function classifyUpload(filename: string, bytes: Buffer, kindOverride?: MaterialKind) {
  const image = detectLibraryImageMime(bytes);
  if (image) {
    if (bytes.length > 10 * 1024 * 1024) {
      throw new ApiError(413, "FILE_TOO_LARGE", "图片过大，最多支持 10 MB");
    }
    return { mime: image, kind: kindOverride ?? "image", role: "cover", content: "" } as const;
  }
  const video = detectLibraryVideoMime(bytes);
  if (video) {
    if (bytes.length > maxFileBytes) {
      throw new ApiError(413, "FILE_TOO_LARGE", "视频过大，最多支持 50 MB");
    }
    return { mime: video, kind: kindOverride ?? "video", role: "media", content: "" } as const;
  }
  const content = decodeTextFile(filename, bytes);
  const mime = /\.(md|markdown)$/i.test(filename) ? "text/markdown" : "text/plain";
  return { mime, kind: kindOverride ?? "body", role: "file", content } as const;
}

export async function uploadMaterial(ownerId: string, req: FastifyRequest, reply: FastifyReply) {
  const { filename, bytes, folderId, titleInput, summaryInput, tags, kindOverride } = req.isMultipart()
    ? await readMultipartUpload(req)
    : readBase64Upload(req);
  if (!bytes?.length) throw invalid("请选择要上传的文件");
  await requireMaterialFolder(ownerId, folderId);

  const { mime, kind, role, content } = classifyUpload(filename, bytes, kindOverride);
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
}
