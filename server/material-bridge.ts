import { randomUUID } from "node:crypto";
import type { Draft } from "@prisma/client";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { db } from "./config.js";
import { draftSchema, emptyDraft, referenceMetaSchema } from "./domain.js";
import { conflict, invalid, missing } from "./http-helpers.js";
import {
  cleanPostContent,
  detectLibraryImageMime,
  normalizeLibraryTags,
  parseStoredMediaRefs,
  truncateCodePoints,
  type StoredMediaRef,
} from "./library-media.js";
import { deleteMedia, mediaBytes, storeMedia } from "./media.js";
import { applyBriefDefaultsToDraft, loadUserPreferences } from "./preferences.js";
import { upsertDraftWorkspaceFile } from "./reference-import.js";

export const importMaterialIntentSchema = z.enum([
  "rewrite_reference",
  "original_facts",
  "cover_image",
  "gallery_image",
  "workspace_reference",
]);

export type ImportMaterialIntent = z.infer<typeof importMaterialIntentSchema>;

export const importMaterialInputSchema = z.object({
  materialId: z.uuid().optional(),
  topicItemId: z.uuid().optional(),
  intent: importMaterialIntentSchema,
  appendFacts: z.boolean().default(true),
  revision: z.number().int().nonnegative().optional(),
}).refine((v) => Boolean(v.materialId || v.topicItemId), "请提供素材或话题条目 ID");

const noteNameSchema = z
  .string()
  .trim()
  .min(1, "请填写笔记名")
  .refine((name) => Array.from(name).length <= 40, "笔记名最多 40 字");

type LoadedSource = {
  origin: "material" | "topic";
  id: string;
  kind: string;
  noteType: "image" | "video";
  title: string;
  content: string;
  summary: string;
  tags: string[];
  author: string;
  likes: number;
  favorites: number | null;
  comments: number | null;
  shares: number | null;
  publishedAt: string;
  sourceUrl: string | null;
  sourceNoteId: string | null;
  mediaRefs: StoredMediaRef[];
};

function parseNonNegInt(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.trunc(value) : null;
}

async function loadSourceForOwner(
  ownerId: string,
  input: { materialId?: string; topicItemId?: string },
): Promise<LoadedSource> {
  if (input.materialId) {
    const mat = await db.materialItem.findFirst({ where: { id: input.materialId, ownerId } });
    if (!mat) throw missing("没有找到该素材");
    const meta = (mat.metadata && typeof mat.metadata === "object" && !Array.isArray(mat.metadata)
      ? mat.metadata
      : null) as Record<string, unknown> | null;
    return {
      origin: "material",
      id: mat.id,
      kind: mat.kind,
      noteType: meta?.noteType === "video" ? "video" : "image",
      title: mat.title,
      content: mat.content,
      summary: mat.summary,
      tags: mat.tags,
      author: mat.author,
      likes: mat.likes,
      favorites: parseNonNegInt(meta?.favorites),
      comments: parseNonNegInt(meta?.comments),
      shares: parseNonNegInt(meta?.shares),
      publishedAt: typeof meta?.publishedAt === "string" ? meta.publishedAt : "",
      sourceUrl: mat.sourceUrl,
      sourceNoteId: mat.sourceNoteId,
      mediaRefs: parseStoredMediaRefs(mat.mediaRefs),
    };
  }
  if (input.topicItemId) {
    const topic = await db.topicItem.findFirst({ where: { id: input.topicItemId, ownerId } });
    if (!topic) throw missing("没有找到该追踪话题条目");
    return {
      origin: "topic",
      id: topic.id,
      kind: topic.noteType,
      noteType: topic.noteType === "video" ? "video" : "image",
      title: topic.title,
      content: topic.content,
      summary: "",
      tags: topic.tags,
      author: topic.author,
      likes: topic.likes,
      favorites: topic.favorites,
      comments: topic.comments,
      shares: topic.shares,
      publishedAt: topic.publishedAt ?? "",
      sourceUrl: topic.sourceUrl,
      sourceNoteId: topic.sourceNoteId,
      mediaRefs: parseStoredMediaRefs(topic.mediaRefs),
    };
  }
  throw invalid("请提供素材或话题条目 ID");
}

function buildReferenceMeta(source: LoadedSource) {
  const hasMeta = Boolean(
    source.sourceNoteId?.trim()
    || source.sourceUrl?.trim()
    || source.author.trim()
    || source.likes > 0
    || source.favorites !== null
    || source.comments !== null
    || source.shares !== null
    || source.publishedAt.trim()
    || source.mediaRefs.length > 0,
  );
  if (!hasMeta) return null;
  const images = source.origin === "topic"
    ? source.mediaRefs.slice(0, 20).map((_, idx) => ({
      url: `/api/v1/creation/topics/items/${source.id}/media/${idx}`,
      sig: "local-topic-media",
      role: idx === 0 ? ("cover" as const) : ("media" as const),
    }))
    : [];
  const parsed = referenceMetaSchema.safeParse({
    platform: "xiaohongshu",
    noteId: truncateCodePoints((source.sourceNoteId ?? source.id).trim(), 64),
    url: truncateCodePoints((source.sourceUrl ?? "").trim(), 1000),
    noteType: source.noteType,
    author: truncateCodePoints(source.author.trim(), 100),
    publishedAt: truncateCodePoints(source.publishedAt.trim(), 64),
    likes: Number.isFinite(source.likes) && source.likes >= 0 ? Math.trunc(source.likes) : null,
    favorites: source.favorites,
    comments: source.comments,
    shares: source.shares,
    images,
  });
  return parsed.success ? parsed.data : null;
}

function safeWorkspaceSlug(value: string, fallback: string): string {
  const cleaned = value
    .replace(/[\\/\x00-\x1f\x7f:*?"<>|]/g, "_")
    .replace(/\s+/g, "-")
    .slice(0, 48)
    .replace(/^[-_]+|[-_]+$/g, "");
  return cleaned || fallback;
}

function buildMaterialMarkdown(source: LoadedSource, imagePaths: string[]): string {
  const title = source.title.trim() || "参考素材";
  const body = cleanPostContent(source.content || source.summary || "");
  const lines = [
    `# ${title}`,
    "",
    "## 来源信息",
    `- 模块来源：${source.origin === "topic" ? "话题追踪" : "素材库"} (${source.kind})`,
  ];
  if (source.author) lines.push(`- 作者：@${source.author}`);
  if (source.sourceUrl) lines.push(`- 原链接：${source.sourceUrl}`);
  if (source.likes) lines.push(`- 点赞：${source.likes}`);
  if (source.tags.length) lines.push(`- 标签：${source.tags.map((t) => `#${t}`).join(" ")}`);
  lines.push("", "## 正文内容", body || "（无正文内容）");
  if (imagePaths.length) {
    lines.push("", "## 关联图片（已同步工作区）", ...imagePaths.map((p) => `- \`${p}\``));
  }
  return lines.join("\n") + "\n";
}

function draftViewFromRow(draft: Draft) {
  const data = draftSchema.parse(draft.data);
  const emptyWorkingData = JSON.stringify(emptyDraft);
  const hasUnsavedChanges = draft.savedData
    ? draft.name !== draft.savedName || JSON.stringify(data) !== JSON.stringify(draftSchema.parse(draft.savedData))
    : Boolean(draft.name || JSON.stringify(data) !== emptyWorkingData);
  return {
    id: draft.id,
    revision: draft.revision,
    name: draft.name,
    data,
    updatedAt: draft.updatedAt,
    savedAt: draft.savedAt,
    hasUnsavedChanges,
  };
}

export async function importSourceIntoDraft(
  ownerId: string,
  draftId: string,
  rawInput: z.input<typeof importMaterialInputSchema>,
) {
  const input = importMaterialInputSchema.parse(rawInput);
  const draft = await db.draft.findFirst({ where: { id: draftId, ownerId, deletedAt: null } });
  if (!draft) throw missing("没有找到该工作稿");
  if (input.revision !== undefined && draft.revision !== input.revision) {
    throw conflict();
  }

  const source = await loadSourceForOwner(ownerId, input);
  const shortId = source.id.slice(0, 8);
  const slug = safeWorkspaceSlug(source.title, shortId);

  const imageRefs = source.mediaRefs.filter((ref) => ref.mime.startsWith("image/"));
  const asImage = input.intent === "cover_image" || input.intent === "gallery_image";
  const imageBytes = asImage && imageRefs[0] ? await mediaBytes(imageRefs[0].objectKey).catch(() => null) : null;
  const imageMime = imageBytes ? detectLibraryImageMime(imageBytes) : undefined;
  if (asImage && (!imageBytes || !imageMime)) throw invalid("该素材没有可用的图片文件");
  if (input.intent === "gallery_image" && draftSchema.parse(draft.data).imageIds.length >= 20) {
    throw invalid("每篇笔记最多选用 20 张配图");
  }
  const syncedImagePaths: string[] = [];

  if (input.intent === "rewrite_reference" || input.intent === "workspace_reference") {
    for (const [idx, ref] of imageRefs.slice(0, 6).entries()) {
      const bytes = await mediaBytes(ref.objectKey).catch(() => null);
      if (!bytes) continue;
      const mime = detectLibraryImageMime(bytes);
      if (!mime) continue;
      const ext = mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : mime === "image/gif" ? "gif" : "jpg";
      const imgName = `mat-${shortId}-图${idx + 1}.${ext}`;
      // IMPORTANT: Never write under "references/" — server/pi/workspace.ts reserves references/ as read-only!
      const piRelPath = `materials/images/${imgName}`;
      const savedImg = await upsertDraftWorkspaceFile(
        { id: draft.id, ownerId: draft.ownerId, revision: draft.revision },
        imgName,
        mime,
        bytes,
        piRelPath,
      ).catch(() => null);
      if (savedImg) syncedImagePaths.push(piRelPath);
    }
  }

  const mdName = `mat-${shortId}-${slug}.md`;
  const piMdPath = `materials/${mdName}`;
  const mdBytes = Buffer.from(buildMaterialMarkdown(source, syncedImagePaths), "utf8");
  const mdSaved = await upsertDraftWorkspaceFile(
    { id: draft.id, ownerId: draft.ownerId, revision: draft.revision },
    mdName,
    "text/markdown",
    mdBytes,
    piMdPath,
  );

  let createdMediaId: string | null = null;
  if (imageBytes && imageMime) {
    const newId = randomUUID();
    await storeMedia(newId, imageMime, imageBytes);
    try {
      await db.media.create({
        data: { id: newId, draftId: draft.id, mime: imageMime, objectKey: newId },
      });
      createdMediaId = newId;
    } catch (error) {
      await deleteMedia(newId).catch(() => undefined);
      throw error;
    }
  }

  let updatedDraft = draft;
  if (input.intent !== "workspace_reference") {
    try {
      updatedDraft = await db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "Draft" WHERE "id" = ${draft.id}::uuid FOR UPDATE`;
        const fresh = await tx.draft.findUnique({ where: { id: draft.id, deletedAt: null } });
        if (!fresh) throw missing();
        if (input.revision !== undefined && fresh.revision !== input.revision) throw conflict();

        const current = draftSchema.parse(fresh.data);
        let nextData = current;

        if (input.intent === "rewrite_reference") {
          const cleanBody = cleanPostContent(source.content || source.summary || source.title);
          const refText = source.title && !cleanBody.startsWith(source.title)
            ? `${source.title}\n\n${cleanBody}`
            : cleanBody;
          nextData = draftSchema.parse({
            ...current,
            settings: {
              ...current.settings,
              mode: "rewrite",
              source: source.origin === "topic" ? "tracked" : "paste",
              reference: truncateCodePoints(refText, 8000),
              referenceTitle: truncateCodePoints(source.title, 200),
              referenceTags: normalizeLibraryTags(source.tags, 10, 30),
              referenceId: `${source.origin}:${source.id}`,
              referenceMeta: buildReferenceMeta(source),
            },
          });
        } else if (input.intent === "original_facts") {
          const bodyText = cleanPostContent(source.content || source.summary || "").trim();
          const factBlock = [source.title.trim(), bodyText].filter(Boolean).join("\n");
          const mergedFacts = input.appendFacts && current.settings.facts.trim()
            ? `${current.settings.facts.trim()}\n\n${factBlock}`
            : factBlock;
          nextData = draftSchema.parse({
            ...current,
            settings: {
              ...current.settings,
              mode: "original",
              topic: current.settings.topic.trim()
                ? current.settings.topic
                : truncateCodePoints(source.title, 200),
              facts: truncateCodePoints(mergedFacts, 8000),
            },
          });
        } else if (input.intent === "cover_image") {
          nextData = draftSchema.parse({
            ...current,
            coverId: createdMediaId,
          });
        } else if (input.intent === "gallery_image") {
          if (current.imageIds.length >= 20) {
            throw invalid("每篇笔记最多选用 20 张配图");
          }
          nextData = draftSchema.parse({
            ...current,
            imageIds: [...current.imageIds, createdMediaId!],
          });
        }

        const rows = await tx.draft.updateManyAndReturn({
          where: { id: fresh.id, revision: fresh.revision, deletedAt: null },
          data: { data: nextData, revision: { increment: 1 } },
        });
        if (!rows[0]) throw conflict();
        return rows[0];
      });
    } catch (error) {
      if (createdMediaId) {
        await db.media.deleteMany({ where: { id: createdMediaId } }).catch(() => undefined);
        await deleteMedia(createdMediaId).catch(() => undefined);
      }
      throw error;
    }
  } else {
    updatedDraft = await db.draft.findUniqueOrThrow({ where: { id: draft.id } });
  }

  const finalView = draftViewFromRow(updatedDraft);
  return {
    draft: finalView,
    intent: input.intent,
    mediaId: createdMediaId,
    coverId: finalView.data.coverId,
    imageIds: finalView.data.imageIds,
    workspaceFile: mdSaved.file,
    syncedImages: syncedImagePaths.length,
    piSynced: mdSaved.piSynced,
    piPath: mdSaved.piPath ?? piMdPath,
    piNotice: mdSaved.piNotice,
  };
}

export async function createDraftFromSource(
  ownerId: string,
  rawInput: {
    materialId?: string;
    topicItemId?: string;
    mode?: "rewrite" | "original";
    intent?: ImportMaterialIntent;
    name?: string;
  },
) {
  const source = await loadSourceForOwner(ownerId, rawInput);
  const mode = rawInput.mode ?? "rewrite";
  const intent: ImportMaterialIntent = rawInput.intent ?? (mode === "rewrite" ? "rewrite_reference" : "original_facts");
  const fallbackName = mode === "rewrite" ? "素材仿写" : "素材创作";
  const derivedName = rawInput.name
    ? noteNameSchema.parse(rawInput.name)
    : truncateCodePoints(source.title.trim() || fallbackName, 40);

  const prefs = await loadUserPreferences(ownerId);
  const initial = applyBriefDefaultsToDraft(emptyDraft, prefs);
  initial.settings.mode = mode;

  const created = await db.draft.create({
    data: {
      ownerId,
      name: derivedName,
      data: initial,
    },
  });

  const imported = await importSourceIntoDraft(ownerId, created.id, {
    materialId: rawInput.materialId,
    topicItemId: rawInput.topicItemId,
    intent,
    appendFacts: false,
  }).catch(async (error) => {
    await db.draft.updateMany({ where: { id: created.id, ownerId, revision: created.revision }, data: { deletedAt: new Date() } });
    throw error;
  });

  return {
    draft: imported.draft,
    imported,
  };
}

export function registerCreationBridgeRoutes(
  api: FastifyInstance,
  deps: { owner(req: FastifyRequest): Promise<string> },
) {
  const prefix = "/v1/creation";

  api.post(`${prefix}/drafts/:id/import-material`, async (req, reply) => {
    const ownerId = await deps.owner(req);
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    const body = importMaterialInputSchema.parse(req.body);
    const result = await importSourceIntoDraft(ownerId, id, body);
    return reply.code(200).send(result);
  });

  api.post(`${prefix}/drafts/from-source`, async (req, reply) => {
    const ownerId = await deps.owner(req);
    const body = z.object({
      materialId: z.uuid().optional(),
      topicItemId: z.uuid().optional(),
      mode: z.enum(["rewrite", "original"]).default("rewrite"),
      intent: importMaterialIntentSchema.optional(),
      name: noteNameSchema.optional(),
    }).refine((v) => Boolean(v.materialId || v.topicItemId), "请提供素材或话题条目 ID").parse(req.body);
    const result = await createDraftFromSource(ownerId, body);
    return reply.code(201).send(result);
  });
}
