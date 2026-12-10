import { z } from "zod";
import { db } from "./config.js";
import { referenceMetaSchema } from "./domain.js";
import {
  cleanPostContent,
  escapeLikeTerm,
  normalizeLibraryTags,
  parseStoredMediaRefs,
  truncateCodePoints,
} from "./library-media.js";

export const referenceSchema = z.object({
  id: z.string().min(1).max(200),
  title: z.string().max(200),
  body: z.string().max(8000),
  tags: z.array(z.string().max(30)).max(10).default([]),
  source: z.object({ platform: z.string(), url: z.url() }).optional(),
  origin: z.enum(["topic", "material"]).optional(),
  kind: z.string().optional(),
  author: z.string().optional(),
  likes: z.number().int().nullable().optional(),
  coverUrl: z.string().nullable().optional(),
  meta: referenceMetaSchema.nullable().optional(),
  createdAt: z.string().optional(),
});
export type ReferenceItem = z.infer<typeof referenceSchema>;
export type ResolvedAsset =
  | { id: string; type: "text"; content: { text: string } }
  | { id: string; type: "image"; content: { accessUrl?: string; objectKey?: string; mime?: string } };

export class SourceError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export function sourceAvailability() {
  return { topics: true, assets: true };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function safeUrl(value: string | null | undefined, platform = "xiaohongshu") {
  if (!value) return undefined;
  try {
    const parsed = new URL(value);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return { platform, url: parsed.toString() };
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function buildTopicReferenceMeta(topic: {
  id: string;
  sourceNoteId: string | null;
  sourceUrl: string | null;
  noteType: string;
  author: string;
  publishedAt: string | null;
  likes: number;
  favorites: number | null;
  comments: number | null;
  shares: number | null;
}, mediaCount: number) {
  const images = Array.from({ length: Math.min(20, Math.max(0, mediaCount)) }, (_, idx) => ({
    url: `/api/v1/creation/topics/items/${topic.id}/media/${idx}`,
    sig: "local-topic-media",
    role: idx === 0 ? ("cover" as const) : ("media" as const),
  }));
  const parsed = referenceMetaSchema.safeParse({
    platform: "xiaohongshu",
    noteId: truncateCodePoints((topic.sourceNoteId || topic.id).trim(), 64),
    url: safeUrl(topic.sourceUrl)?.url ?? "",
    noteType: topic.noteType === "video" ? "video" : "image",
    author: truncateCodePoints(topic.author.trim(), 100),
    publishedAt: truncateCodePoints((topic.publishedAt ?? "").trim(), 64),
    likes: Number.isFinite(topic.likes) && topic.likes >= 0 ? Math.trunc(topic.likes) : null,
    favorites: topic.favorites,
    comments: topic.comments,
    shares: topic.shares,
    images,
  });
  return parsed.success ? parsed.data : null;
}

export async function readReference(id: string, ownerId?: string): Promise<ReferenceItem> {
  if (ownerId && UUID_RE.test(id)) {
    const topic = await db.topicItem.findFirst({ where: { id, ownerId } });
    if (topic) {
      const media = parseStoredMediaRefs(topic.mediaRefs);
      return {
        id: topic.id,
        title: truncateCodePoints(topic.title, 200),
        body: truncateCodePoints(cleanPostContent(topic.content || topic.title), 8000),
        tags: normalizeLibraryTags(topic.tags, 10, 30),
        source: safeUrl(topic.sourceUrl),
        origin: "topic",
        kind: topic.noteType,
        author: topic.author,
        likes: topic.likes,
        coverUrl: media.length ? `/api/v1/creation/topics/items/${topic.id}/media/0` : null,
        meta: buildTopicReferenceMeta(topic, media.length),
        createdAt: topic.createdAt.toISOString(),
      };
    }

    const material = await db.materialItem.findFirst({ where: { id, ownerId } });
    if (material) {
      const imageIndex = parseStoredMediaRefs(material.mediaRefs).findIndex((ref) => ref.mime.startsWith("image/"));
      return {
        id: material.id,
        title: truncateCodePoints(material.title, 200),
        body: truncateCodePoints(cleanPostContent(material.content || material.summary || material.title), 8000),
        tags: normalizeLibraryTags(material.tags, 10, 30),
        source: safeUrl(material.sourceUrl),
        origin: "material",
        kind: material.kind,
        author: material.author,
        likes: material.likes,
        coverUrl: imageIndex >= 0 ? `/api/v1/creation/materials/${material.id}/media/${imageIndex}` : null,
        createdAt: material.createdAt.toISOString(),
      };
    }
  }

  throw new SourceError(404, "来源不存在或没有访问权限。");
}

export async function findReferences(
  query: { q?: string; keyword?: string; cursor?: string; source?: "all" | "topics" | "materials" },
  ownerId: string,
): Promise<{ items: ReferenceItem[]; nextCursor: string | null }> {
  const rawQuery = (query.q ?? query.keyword ?? "").trim();

  const term = rawQuery ? escapeLikeTerm(rawQuery) : undefined;
  const source = query.source ?? "all";
  const offset = query.cursor && /^\d+$/.test(query.cursor) ? Number(query.cursor) : 0;
  const limit = 20;
  const fetchTake = offset + limit + 1;

  const [topicRows, materialRows] = await Promise.all([
    source === "all" || source === "topics"
      ? db.topicItem.findMany({
        where: {
          ownerId,
          status: "active",
          ...(term ? {
            OR: [
              { title: { contains: term, mode: "insensitive" } },
              { content: { contains: term, mode: "insensitive" } },
              { author: { contains: term, mode: "insensitive" } },
              { tags: { has: rawQuery } },
            ],
          } : {}),
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: fetchTake,
      })
      : Promise.resolve([]),
    source === "all" || source === "materials"
      ? db.materialItem.findMany({
        where: {
          ownerId,
          kind: { in: ["post", "title", "body", "selling_point", "image"] },
          ...(term ? {
            OR: [
              { title: { contains: term, mode: "insensitive" } },
              { content: { contains: term, mode: "insensitive" } },
              { summary: { contains: term, mode: "insensitive" } },
              { author: { contains: term, mode: "insensitive" } },
              { tags: { has: rawQuery } },
            ],
          } : {}),
        },
        orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
        take: fetchTake,
      })
      : Promise.resolve([]),
  ]);

  const combined: Array<{ sortTime: number; item: ReferenceItem }> = [
    ...topicRows.map((topic) => {
      const media = parseStoredMediaRefs(topic.mediaRefs);
      return {
        sortTime: topic.createdAt.getTime(),
        item: {
          id: topic.id,
          title: truncateCodePoints(topic.title, 200),
          body: truncateCodePoints(cleanPostContent(topic.content || topic.title), 8000),
          tags: normalizeLibraryTags(topic.tags, 10, 30),
          source: safeUrl(topic.sourceUrl),
          origin: "topic" as const,
          kind: topic.noteType,
          author: topic.author,
          likes: topic.likes,
          coverUrl: media.length ? `/api/v1/creation/topics/items/${topic.id}/media/0` : null,
          meta: buildTopicReferenceMeta(topic, media.length),
          createdAt: topic.createdAt.toISOString(),
        },
      };
    }),
    ...materialRows.map((material) => {
      const imageIndex = parseStoredMediaRefs(material.mediaRefs).findIndex((ref) => ref.mime.startsWith("image/"));
      return {
        sortTime: material.updatedAt.getTime(),
        item: {
          id: material.id,
          title: truncateCodePoints(material.title, 200),
          body: truncateCodePoints(cleanPostContent(material.content || material.summary || material.title), 8000),
          tags: normalizeLibraryTags(material.tags, 10, 30),
          source: safeUrl(material.sourceUrl),
          origin: "material" as const,
          kind: material.kind,
          author: material.author,
          likes: material.likes,
          coverUrl: imageIndex >= 0 ? `/api/v1/creation/materials/${material.id}/media/${imageIndex}` : null,
          createdAt: material.createdAt.toISOString(),
        },
      };
    }),
  ];

  combined.sort((a, b) => b.sortTime - a.sortTime);
  const page = combined.slice(offset, offset + limit).map((entry) => entry.item);
  const nextCursor = combined.length > offset + limit ? String(offset + limit) : null;
  return { items: page, nextCursor };
}

export async function readAsset(id: string, ownerId?: string): Promise<ResolvedAsset> {
  if (ownerId && UUID_RE.test(id)) {
    const material = await db.materialItem.findFirst({ where: { id, ownerId } });
    if (material) {
      const refs = parseStoredMediaRefs(material.mediaRefs);
      const imageRef = refs.find((r) => r.mime.startsWith("image/"));
      if ((material.kind === "image" || !material.content.trim()) && imageRef) {
        return {
          id: material.id,
          type: "image",
          content: { objectKey: imageRef.objectKey, mime: imageRef.mime },
        };
      }
      const text = truncateCodePoints(
        [material.title, cleanPostContent(material.content || material.summary)].filter(Boolean).join("\n\n"),
        8000,
      );
      return { id: material.id, type: "text", content: { text } };
    }

    const topic = await db.topicItem.findFirst({ where: { id, ownerId } });
    if (topic) {
      const refs = parseStoredMediaRefs(topic.mediaRefs);
      const imageRef = refs.find((r) => r.mime.startsWith("image/"));
      if (!topic.content.trim() && imageRef) {
        return {
          id: topic.id,
          type: "image",
          content: { objectKey: imageRef.objectKey, mime: imageRef.mime },
        };
      }
      const text = truncateCodePoints(
        [topic.title, cleanPostContent(topic.content)].filter(Boolean).join("\n\n"),
        8000,
      );
      return { id: topic.id, type: "text", content: { text } };
    }
  }

  throw new SourceError(404, "来源不存在或没有访问权限。");
}
