import type { MaterialItem } from "@prisma/client";
import { parseStoredMediaRefs } from "./library-media.js";

export type MaterialKind = "post" | "title" | "body" | "selling_point" | "image" | "video";

export function materialItemView(item: MaterialItem) {
  const mediaRefs = parseStoredMediaRefs(item.mediaRefs);
  const url = (index: number) => `/api/v1/creation/materials/${item.id}/media/${index}`;
  const mediaUrls = mediaRefs.flatMap((ref, index) => ref.mime.startsWith("image/") ? [url(index)] : []);
  const videoIndex = mediaRefs.findIndex((ref) => ref.mime.startsWith("video/"));
  const fileIndex = mediaRefs.findIndex((ref) => ref.role === "file" && !ref.mime.startsWith("image/") && !ref.mime.startsWith("video/"));
  return {
    id: item.id,
    folderId: item.folderId,
    kind: item.kind as MaterialKind,
    title: item.title,
    content: item.content,
    summary: item.summary,
    tags: item.tags,
    sourceType: item.sourceType,
    sourceTopicItemId: item.sourceTopicItemId,
    sourceNoteId: item.sourceNoteId,
    sourceUrl: item.sourceUrl,
    author: item.author,
    likes: item.likes,
    mediaCount: mediaUrls.length,
    mediaUrls,
    videoUrl: videoIndex >= 0 ? url(videoIndex) : null,
    fileUrl: fileIndex >= 0 ? url(fileIndex) : null,
    metadata: (item.metadata as Record<string, unknown> | null) ?? null,
    createdAt: item.createdAt.toISOString(),
    updatedAt: item.updatedAt.toISOString(),
  };
}
