import { request } from "./client";

export type MaterialKind = "post" | "title" | "body" | "selling_point" | "image" | "video";
export type MaterialFilterKind = "all" | "copy" | "post" | "snippet" | "image" | "video" | MaterialKind;
export type MaterialSort = "latest" | "updated" | "likes";

export type MaterialFolder = {
  id: string;
  name: string;
  description: string;
  sortOrder: number;
  itemCount: number;
  createdAt: string;
  updatedAt: string;
};

export type MaterialItem = {
  id: string;
  folderId: string | null;
  kind: MaterialKind;
  title: string;
  content: string;
  summary: string;
  tags: string[];
  sourceType: string;
  sourceTopicItemId: string | null;
  sourceNoteId: string | null;
  sourceUrl: string | null;
  author: string;
  likes: number;
  mediaCount: number;
  mediaUrls: string[];
  videoUrl: string | null;
  fileUrl: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
};

export type MaterialUploadInput =
  | FormData
  | {
      file: File;
      folderId?: string | null;
      title?: string;
      summary?: string;
      tags?: string[];
      kind?: MaterialKind;
    };

export type MaterialImportItemInput = {
  id?: string;
  kind?: MaterialKind;
  title: string;
  content?: string;
  summary?: string;
  author?: string;
  likes?: number;
  tags?: string[];
  images?: string[];
  sourceUrl?: string;
  sourceNoteId?: string;
  folderId?: string | null;
};

const base = "/v1/creation/materials";

export const materialsApi = {
  listFolders: () => request<{ items: MaterialFolder[] }>(`${base}/folders`),
  createFolder: (input: { name: string; description?: string; sortOrder?: number }) =>
    request<MaterialFolder>(`${base}/folders`, { method: "POST", body: input }),
  updateFolder: (id: string, input: { name?: string; description?: string | null; sortOrder?: number }) =>
    request<MaterialFolder>(`${base}/folders/${id}`, { method: "PATCH", body: input }),
  deleteFolder: (id: string) =>
    request<void>(`${base}/folders/${id}`, { method: "DELETE" }),

  list: (params?: {
    q?: string;
    kind?: MaterialFilterKind;
    folderId?: string;
    tag?: string;
    sort?: MaterialSort;
    page?: number;
    cursor?: string;
    limit?: number;
  }) => {
    const query = new URLSearchParams();
    if (params?.q?.trim()) query.set("q", params.q.trim());
    if (params?.kind && params.kind !== "all") query.set("kind", params.kind);
    if (params?.folderId) query.set("folderId", params.folderId);
    if (params?.tag?.trim()) query.set("tag", params.tag.trim());
    if (params?.sort) query.set("sort", params.sort);
    if (params?.page) query.set("page", String(params.page));
    if (params?.cursor) query.set("cursor", params.cursor);
    if (params?.limit !== undefined) query.set("limit", String(params.limit));
    const qs = query.toString();
    return request<{
      items: MaterialItem[];
      nextCursor: string | null;
      total: number;
      facets: { kinds: Record<string, number> };
    }>(`${base}${qs ? `?${qs}` : ""}`);
  },

  get: (id: string) => request<{ item: MaterialItem }>(`${base}/${id}`),

  create: (input: {
    kind?: MaterialKind;
    title: string;
    content?: string;
    summary?: string;
    tags?: string[];
    folderId?: string | null;
    sourceUrl?: string | null;
    sourceNoteId?: string | null;
    author?: string;
    likes?: number;
    metadata?: Record<string, unknown> | null;
  }) => request<{ item: MaterialItem; created: boolean }>(base, { method: "POST", body: input }),

  upload: (input: MaterialUploadInput) => {
    if (input instanceof FormData) {
      return request<{ item: MaterialItem; created: boolean }>(`${base}/upload`, {
        method: "POST",
        body: input,
      });
    }
    const form = new FormData();
    form.append("file", input.file);
    if (input.folderId) form.append("folderId", input.folderId);
    if (input.title) form.append("title", input.title);
    if (input.summary) form.append("summary", input.summary);
    if (input.kind) form.append("kind", input.kind);
    if (input.tags?.length) form.append("tags", JSON.stringify(input.tags));
    return request<{ item: MaterialItem; created: boolean }>(`${base}/upload`, {
      method: "POST",
      body: form,
    });
  },



  importItems: (input: {
    items: MaterialImportItemInput[];
    folderId?: string | null;
    source?: "manual" | "json" | "legacy_local";
  }) =>
    request<{
      items: MaterialItem[];
      createdCount: number;
      updatedCount: number;
      skippedCount: number;
    }>(`${base}/import`, { method: "POST", body: input }),

  update: (
    id: string,
    patch: {
      kind?: MaterialKind;
      title?: string;
      content?: string;
      summary?: string;
      tags?: string[];
      folderId?: string | null;
      author?: string;
      likes?: number;
    },
  ) => request<{ item: MaterialItem }>(`${base}/${id}`, { method: "PATCH", body: patch }),

  delete: (id: string) => request<void>(`${base}/${id}`, { method: "DELETE" }),

  batch: (input: { ids: string[]; action: "move_folder" | "delete"; folderId?: string | null }) =>
    request<{ affected: number }>(`${base}/batch`, { method: "POST", body: input }),

  mediaUrl: (id: string, index = 0) => `/api${base}/${id}/media/${index}`,
};
