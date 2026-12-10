import { env } from "../config.js";
import type { PiImageApproval, PiVideoApproval } from "./image-approval.js";
import type { StarBridge, StarNote } from "./star-extension.js";

const base = (process.env.PI_INTERNAL_URL ?? `http://127.0.0.1:${env.port}`).replace(/\/$/, "");

async function call<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  if (!env.piRunnerToken) throw new Error("PI_RUNNER_TOKEN 未配置，无法访问摘星数据");
  const response = await fetch(`${base}/internal/pi${path}`, {
    method: init?.method ?? "POST",
    headers: { "content-type": "application/json", "x-pi-runner-token": env.piRunnerToken },
    body: init?.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const data = await response.json().catch(() => null) as { message?: string } | null;
  if (!response.ok) throw new Error(data?.message ?? `摘星接口返回 ${response.status}`);
  return data as T;
}

export async function readNote(ownerId: string, draftId: string) {
  const query = new URLSearchParams({ ownerId });
  return call<StarNote>(`/drafts/${draftId}?${query}`, { method: "GET" });
}

export async function stageNote(ownerId: string, draftId: string, input: Parameters<StarBridge["stageNote"]>[0]) {
  return call<{ runId: string; revision: number; current?: number }>(`/drafts/${draftId}/stage`, {
    body: { ...input, ownerId },
  });
}

export type MediaBatchItem = {
  mediaId: string;
  runId: string;
  url: string;
  label: string;
  mediaType?: "image" | "video";
  prompt?: string;
  ratio?: "3:4" | "9:16" | "1:1" | "16:9";
  duration?: 5 | 10;
  mode?: "textToVideo" | "imageToVideo";
  status: "queued" | "succeeded" | "failed";
};

export type MediaBatchResult = {
  engine: "card" | "bailian";
  revision: number;
  items: MediaBatchItem[];
};

export async function renderCards(ownerId: string, draftId: string, input: {
  cards: import("../card-renderer.js").CardSpec[];
  requestId: string;
}) {
  return call<MediaBatchResult>(`/drafts/${draftId}/render-cards`, {
    body: { ...input, ownerId },
  });
}

export async function generateImages(ownerId: string, draftId: string, approval: PiImageApproval) {
  return call<MediaBatchResult>(`/drafts/${draftId}/generate-images`, {
    body: { ...approval, ownerId },
  });
}

export async function generateVideo(ownerId: string, draftId: string, approval: PiVideoApproval) {
  return call<MediaBatchResult>(`/drafts/${draftId}/generate-video`, {
    body: { ...approval, ownerId },
  });
}

export type PiMaterialSearchResult = {
  total: number;
  items: Array<{
    id: string;
    kind: string;
    title: string;
    summary: string;
    contentExcerpt: string;
    tags: string[];
    author: string;
    likes: number;
    hasImages: boolean;
    mediaCount: number;
    updatedAt: string;
  }>;
};

export type PiTopicSearchResult = {
  total: number;
  items: Array<{
    id: string;
    title: string;
    contentExcerpt: string;
    author: string;
    likes: number;
    favorites: number | null;
    comments: number | null;
    tags: string[];
    sourceUrl: string | null;
    publishedAt: string | null;
    mediaCount: number;
  }>;
};

export type PiImportMaterialResult = {
  ok: boolean;
  draftRevision: number;
  intent: string;
  workspaceFile: { fileId: string; versionId: string; version: number; name: string; mime: string };
  piSynced: boolean;
  piPath: string;
  mediaId: string | null;
  summary: string;
};

export async function searchMaterials(
  ownerId: string,
  draftId: string,
  input: { q?: string; kind?: "all" | "post" | "title" | "body" | "selling_point" | "image"; limit?: number },
) {
  const params = new URLSearchParams({ ownerId });
  if (input.q) params.set("q", input.q);
  if (input.kind) params.set("kind", input.kind);
  if (input.limit !== undefined) params.set("limit", String(input.limit));
  return call<PiMaterialSearchResult>(`/drafts/${draftId}/materials?${params}`, { method: "GET" });
}

export async function searchTopics(
  ownerId: string,
  draftId: string,
  input: { q?: string; categoryId?: string; watchId?: string; limit?: number },
) {
  const params = new URLSearchParams({ ownerId });
  if (input.q) params.set("q", input.q);
  if (input.categoryId) params.set("categoryId", input.categoryId);
  if (input.watchId) params.set("watchId", input.watchId);
  if (input.limit !== undefined) params.set("limit", String(input.limit));
  return call<PiTopicSearchResult>(`/drafts/${draftId}/materials/topics?${params}`, { method: "GET" });
}

export async function importMaterialToDraft(
  ownerId: string,
  draftId: string,
  input: {
    materialId?: string;
    topicItemId?: string;
    intent?: "rewrite_reference" | "original_facts" | "cover_image" | "gallery_image" | "workspace_reference";
    appendFacts?: boolean;
  },
) {
  return call<PiImportMaterialResult>(`/drafts/${draftId}/materials/import`, {
    body: { ...input, ownerId },
  });
}
