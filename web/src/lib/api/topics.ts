import { request } from "./client";
import type { MaterialItem, MaterialKind } from "./materials";

export type TopicCategory = {
  id: string;
  slug: string | null;
  name: string;
  keywords: string[];
  color: string | null;
  sortOrder: number;
  itemCount: number;
  createdAt: string;
  updatedAt: string;
};

export type TopicWatch = {
  id: string;
  keyword: string;
  categoryId: string | null;
  note: string;
  itemCount: number;
  createdAt: string;
  updatedAt: string;
};

export type TopicItemStatus = "active" | "archived";
export type TopicSort = "latest" | "likes" | "heat";

export type TopicItem = {
  id: string;
  categoryId: string | null;
  watchId: string | null;
  sourceType: string;
  sourceNoteId: string | null;
  sourceUrl: string | null;
  title: string;
  content: string;
  author: string;
  authorId: string | null;
  noteType: "image" | "video";
  tags: string[];
  likes: number;
  favorites: number | null;
  comments: number | null;
  shares: number | null;
  heatScore: number;
  publishedAt: string | null;
  mediaCount: number;
  mediaUrls: string[];
  status: TopicItemStatus;
  savedMaterialId: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
};

export type TopicImportItemInput = {
  id?: string;
  title: string;
  content?: string;
  author?: string;
  likes?: number;
  favorites?: number | null;
  comments?: number | null;
  shares?: number | null;
  tags?: string[];
  images?: string[];
  sourceNoteId?: string;
  sourceUrl?: string;
  noteType?: "image" | "video";
  publishedAt?: string;
  categoryId?: string | null;
  categoryName?: string;
};

export type TopicImportResult = {
  items: TopicItem[];
  createdCount: number;
  updatedCount: number;
  skippedCount: number;
  categoriesCreatedCount: number;
};

export type ExtensionCapturePost = {
  id: string;
  title: string;
  author: string;
  content: string;
  likes: number | null;
  tags: string[];
  urls: string[];
};

export type ExtensionCaptureResult = { item: TopicItem; created: boolean; imagesFailed: number; failedIndices: number[] };

const base = "/v1/creation/topics";

export const topicsApi = {
  listCategories: () => request<{ items: TopicCategory[] }>(`${base}/categories`),
  createCategory: (input: { name: string; keywords?: string[]; slug?: string; color?: string; sortOrder?: number }) =>
    request<TopicCategory>(`${base}/categories`, { method: "POST", body: input }),
  updateCategory: (id: string, input: { name?: string; keywords?: string[]; color?: string | null; sortOrder?: number }) =>
    request<TopicCategory>(`${base}/categories/${id}`, { method: "PATCH", body: input }),
  deleteCategory: (id: string) =>
    request<void>(`${base}/categories/${id}`, { method: "DELETE" }),

  listWatches: () => request<{ items: TopicWatch[] }>(`${base}/watches`),
  createWatch: (input: { keyword: string; categoryId?: string | null; note?: string }) =>
    request<TopicWatch>(`${base}/watches`, { method: "POST", body: input }),
  updateWatch: (id: string, input: { keyword?: string; categoryId?: string | null; note?: string }) =>
    request<TopicWatch>(`${base}/watches/${id}`, { method: "PATCH", body: input }),
  deleteWatch: (id: string) =>
    request<void>(`${base}/watches/${id}`, { method: "DELETE" }),
  listItems: (params?: {
    categoryId?: string;
    watchId?: string;
    q?: string;
    sort?: TopicSort;
    status?: TopicItemStatus | "all";
    page?: number;
    cursor?: string;
    limit?: number;
  }) => {
    const query = new URLSearchParams();
    if (params?.categoryId) query.set("categoryId", params.categoryId);
    if (params?.watchId) query.set("watchId", params.watchId);
    if (params?.q?.trim()) query.set("q", params.q.trim());
    if (params?.sort) query.set("sort", params.sort);
    if (params?.status) query.set("status", params.status);
    if (params?.page) query.set("page", String(params.page));
    if (params?.cursor) query.set("cursor", params.cursor);
    if (params?.limit !== undefined) query.set("limit", String(params.limit));
    const qs = query.toString();
    return request<{ items: TopicItem[]; nextCursor: string | null; total: number }>(`${base}/items${qs ? `?${qs}` : ""}`);
  },

  captureExtension: (input:
    | { posts: ExtensionCapturePost[]; expectedOwnerId?: string; categoryId?: string | null; watchId?: string | null; retryItemId?: never }
    | { posts: [ExtensionCapturePost]; expectedOwnerId: string; retryItemId: string }
  ) =>
    request<{ results: ExtensionCaptureResult[] }>(`${base}/items/extension-capture`, { method: "POST", body: input }),

  getItem: (id: string) => request<{ item: TopicItem }>(`${base}/items/${encodeURIComponent(id)}`),

  importItems: (input: {
    items: TopicImportItemInput[];
    categories?: Array<{ id?: string; name: string; keywords?: string[] }>;
    categoryId?: string | null;
    watchId?: string | null;
    source?: "manual" | "json" | "legacy_local";
  }) => request<TopicImportResult>(`${base}/items/import`, { method: "POST", body: input }),

  importLink: (input: {
    urlText: string;
    categoryId?: string | null;
    newCategoryName?: string;
    manual?: { title: string; content?: string; author?: string; tags?: string[] };
  }) => request<{ item: TopicItem; created: boolean; imagesFailed: number }>(`${base}/items/import-link`, {
    method: "POST",
    body: input,
  }),

  updateItem: (
    id: string,
    patch: { title?: string; content?: string; tags?: string[]; categoryId?: string | null; watchId?: string | null; status?: TopicItemStatus },
  ) => request<{ item: TopicItem }>(`${base}/items/${id}`, { method: "PATCH", body: patch }),

  deleteItem: (id: string) => request<void>(`${base}/items/${id}`, { method: "DELETE" }),

  batchItems: (input: {
    ids: string[];
    action: "archive" | "unarchive" | "delete" | "save_material" | "set_category";
    categoryId?: string | null;
    folderId?: string | null;
    kind?: MaterialKind;
  }) => request<{ affected: number; materials?: MaterialItem[] }>(`${base}/items/batch`, { method: "POST", body: input }),

  saveToMaterial: (id: string, input?: { folderId?: string | null; kind?: MaterialKind; tags?: string[] }) =>
    request<{ material: MaterialItem; created: boolean; savedImagesCount?: number }>(`${base}/items/${id}/save-material`, {
      method: "POST",
      body: input ?? {},
    }),

  itemMediaUrl: (id: string, index = 0) => `/api${base}/items/${id}/media/${index}`,
};
