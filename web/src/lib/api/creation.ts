import { request } from "./client";

export type ReferenceImage = {
  url: string;
  sig: string;
  role: "media" | "cover";
};

export type ReferenceMeta = {
  platform: "xiaohongshu";
  noteId: string;
  url: string;
  noteType: "image" | "video";
  author: string;
  publishedAt: string;
  likes: number | null;
  favorites: number | null;
  comments: number | null;
  shares: number | null;
  images: ReferenceImage[];
};

export type ParsedXhsNote = {
  noteId: string;
  url: string;
  title: string;
  body: string;
  tags: string[];
  noteType: "image" | "video";
  author: string;
  authorId: string;
  publishedAt: string;
  likes: number | null;
  favorites: number | null;
  comments: number | null;
  shares: number | null;
  images: ReferenceImage[];
  videoUrl: string | null;
  referenceText: string;
  referenceTitle: string;
  referenceTags: string[];
  meta: ReferenceMeta;
};

export type ImportXhsImageResult = {
  file: WorkspaceRef;
  alreadyExists?: boolean;
  piSynced: boolean;
  piPath?: string;
  piNotice?: string;
};

export type Settings = {
  mode: "original" | "rewrite";
  topic: string;
  category: string;
  facts: string;
  audience: string;
  tone: string;
  length: "short" | "standard" | "long";
  titleStyle: string;
  tagCount: number;
  emoji: boolean;
  instructions: string;
  reference: string;
  angle: string;
  intensity: number;
  referenceTitle: string;
  referenceId: string | null;
  referenceTags: string[];
  referenceMeta?: ReferenceMeta | null;
  source: "tracked" | "paste" | "keyword";
  keepHook: boolean;
  keepParagraphs: boolean;
  keepTags: boolean;
};
export type Note = { title: string; body: string; tags: string[] };
export type PreviousNote = Note & { recordedAt?: string };
export type Data = Note & { settings: Settings; coverId: string | null; videoId: string | null; imageIds: string[]; publishKind: "image" | "video" | null; example: boolean };
export type Draft = { id: string; revision: number; name: string | null; data: Data; updatedAt: string;
  savedAt: string | null; savedNote?: Note | null; previousNote?: PreviousNote | null; hasUnsavedChanges: boolean };
export type DraftRevision = Pick<Draft, "id" | "revision">;
export type Kind = "analyze";
export type MediaKind = "cover" | "image" | "textToVideo" | "imageToVideo";
export type Capability = "text" | "vision" | Exclude<MediaKind, "image">;
export type WorkspaceRef = { fileId: string; versionId: string; version: number; name: string; mime: string };
export type CreationConfig = { demo: boolean; admin: boolean; toolsEnabled?: boolean; active: Record<Capability, boolean>; sources: { topics: boolean; assets: boolean } };
export type Reference = {
  id: string;
  title: string;
  body: string;
  tags: string[];
  source?: { platform: string; url: string };
  origin?: "topic" | "material";
  kind?: string;
  author?: string;
  likes?: number | null;
  coverUrl?: string | null;
  videoUrl?: string | null;
  meta?: ReferenceMeta | null;
  createdAt?: string;
};
export type ReferencePage = { items: Reference[]; nextCursor: string | null };
export type ImportMaterialIntent =
  | "rewrite_reference"
  | "original_facts"
  | "cover_image"
  | "gallery_image"
  | "workspace_reference";
export type ImportMaterialInput = {
  materialId?: string;
  topicItemId?: string;
  intent: ImportMaterialIntent;
  appendFacts?: boolean;
  revision?: number;
};
export type ImportMaterialResult = {
  draft: Draft;
  intent: ImportMaterialIntent;
  mediaId: string | null;
  coverId: string | null;
  imageIds: string[];
  workspaceFile: WorkspaceRef;
  syncedImages: number;
  piSynced: boolean;
  piPath: string;
  piNotice?: string;
};
export type CreateFromSourceInput = {
  materialId?: string;
  topicItemId?: string;
  mode?: "rewrite" | "original";
  intent?: ImportMaterialIntent;
  name?: string;
};
export type CreateFromSourceResult = {
  draft: Draft;
  imported: ImportMaterialResult;
};
export type Run = {
  id: string;
  kind: Kind | "generate" | "revise" | MediaKind;
  baseRevision: number;
  status: "queued" | "submitting" | "running" | "succeeded" | "failed" | "cancelled";
  prompt: string | null;
  result: { message?: string; analysis?: { label: string; detail: string }[];
    referenceImport?: { images: number; failedImages: number; markdownPath: string; piSynced: boolean; syncedImages?: number; piNotice?: string };
    patch?: Partial<Note>;
    appliedPatch?: Partial<Note>;
    appliedBefore?: Partial<Note>;
    before?: Partial<Note>; edits?: { find: string; replace: string }[]; mediaId?: string;
    changed?: (keyof Note)[];
    sources?: WorkspaceRef[];
    unreadImages?: true;
    contextNotice?: "summarized" | "trimmed"; } | null;
  error: string | null;
  failureDetail: { stage: string; status?: number; code?: string; requestId?: string } | null;
  createdAt: string;
  updatedAt?: string;
  appliedRevision: number | null;
  undone: boolean;
  reference?: string;
  referenceIdentity?: string;
  webSources?: { id: string; url: string; title: string; retrievedAt: string }[];
  archived?: boolean;
};
export type Detail = Draft & { runs: Run[]; finalizationId: string | null };
export type RunStatus = Pick<Run, "id" | "kind" | "status"> & { updatedAt: string; archived: boolean };
export type DraftRunStatus = {
  workspaceVersion: number;
  revision: number;
  runs: RunStatus[];
  missing: string[];
};
export type Summary = { id: string; name: string; title: string; savedAt: string | null; updatedAt: string; pinnedAt: string | null; lastConversationAt?: string | null };
export type Checks = { errors: string[]; warnings: string[]; hasCover: boolean; hasVideo: boolean; imageCount: number; revision: number };
const base = "/v1/creation";
const draft = (id: string) => `${base}/drafts/${id}`;
export const active = (run: Pick<Run, "archived" | "status">) =>
  !run.archived && ["queued", "submitting", "running"].includes(run.status);
export const creation = {
  config: () => request<CreationConfig>(`${base}/config`),
  references: (keyword?: string, cursor?: string, source?: "all" | "topics" | "materials" | "media") => {
    const params = new URLSearchParams();
    if (keyword) params.set("keyword", keyword);
    if (cursor) params.set("cursor", cursor);
    if (source) params.set("source", source);
    return request<ReferencePage>(`${base}/sources/references?${params}`);
  },
  reference: (id: string) => request<Reference>(`${base}/sources/references/${encodeURIComponent(id)}`),
  importAsset: (id: string, assetId: string) => request<{ type: "text"; text: string } | { type: "image"; coverId: string }>(
    `${draft(id)}/import-asset`, { method: "POST", body: { assetId } },
  ),
  importMaterial: (id: string, input: ImportMaterialInput) =>
    request<ImportMaterialResult>(`${draft(id)}/import-material`, { method: "POST", body: input }),
  createFromSource: (input: CreateFromSourceInput) =>
    request<CreateFromSourceResult>(`${base}/drafts/from-source`, { method: "POST", body: input }),
  xhsMediaProxyUrl: (url: string, sig: string) => {
    const params = new URLSearchParams({ url, sig });
    return `/api${base}/xhs/media-proxy?${params}`;
  },
  importXhsImage: (id: string, input: { url: string; sig: string; noteId?: string; index?: number }) =>
    request<ImportXhsImageResult>(`${draft(id)}/xhs/import-image`, { method: "POST", body: input }),
  list: (q = "", cursor?: string) => {
    const query = new URLSearchParams();
    if (q.trim()) query.set("q", q.trim());
    if (cursor) query.set("cursor", cursor);
    return request<{ items: Summary[]; nextCursor: string | null }>(`${base}/drafts?${query}`);
  },
  create: (name?: string) => request<Draft>(`${base}/drafts`, { method: "POST", body: { name } }),
  detail: (id: string, signal?: AbortSignal) => request<Detail>(draft(id), { signal }),
  runStatus: (id: string, tracked: readonly string[], signal?: AbortSignal) => {
    const ids = [...new Set(tracked)].slice(0, 50);
    const query = ids.length ? "?" + new URLSearchParams({ ids: ids.join(",") }) : "";
    return request<DraftRunStatus>(draft(id) + "/run-status" + query, { signal });
  },
  save: ({ id, revision, data, name }: Draft) => request<Draft>(draft(id), { method: "PATCH", body: { revision, data, name } }),
  saveDraft: ({ id, revision }: Draft) => request<Draft>(`${draft(id)}/save`, { method: "POST", body: { revision } }),
  revertText: ({ id, revision }: Pick<Draft, "id" | "revision">) => request<Draft>(`${draft(id)}/revert-text`, { method: "POST", body: { revision } }),
  restoreDraft: ({ id, revision }: Pick<Draft, "id" | "revision">) => request<Draft>(`${draft(id)}/restore`, { method: "POST", body: { revision } }),
  pinDraft: (id: string, pinned: boolean) => request<{ pinnedAt: string | null }>(`${draft(id)}/pin`, { method: "PATCH", body: { pinned } }),
  deleteDraft: (id: string, revision?: number) => request<void>(`${draft(id)}${revision === undefined ? "" : `?revision=${revision}`}`, { method: "DELETE" }),
  upload: (id: string, file: File) => {
    const form = new FormData();
    form.append("cover", file);
    return request<{ coverId: string }>(`${draft(id)}/cover`, { method: "POST", body: form });
  },
  uploadImage: (id: string, file: File) => {
    const form = new FormData();
    form.append("image", file);
    return request<{ imageId: string }>(`${draft(id)}/images`, { method: "POST", body: form });
  },
  media: (id: string) => `/api${base}/media/${id}`,
  submit: (value: DraftRevision, kind: Kind, prompt?: string, requestId = crypto.randomUUID()) => request<Run>(`${draft(value.id)}/runs`, {
    method: "POST",
    body: { revision: value.revision, kind, prompt, requestId },
  }),
  resumeMedia: (id: string) => request<Run>(`${base}/runs/${id}/resume`, { method: "POST" }),
  run: (id: string) => request<Run>(`${base}/runs/${id}`),
  apply: (id: string, revision?: number) => request<Draft & { changed?: (keyof Note)[] }>(`${base}/runs/${id}/apply`, { method: "POST", body: revision === undefined ? undefined : { revision } }),
  undo: (id: string) => request<Draft>(`${base}/runs/${id}/undo`, { method: "POST" }),
  adoptMedia: (id: string, input: { revision: number; imageIds?: string[]; coverId?: string; videoId?: string }) =>
    request<Draft>(`${draft(id)}/adopt-media`, { method: "POST", body: input }),
  checks: (id: string) => request<Checks>(`${draft(id)}/checks`),
  finalize: ({ id, revision }: Draft, noteKind?: "image" | "video") => request<{ finalizationId: string; revision: number }>(`${draft(id)}/finalizations`, {
    method: "POST", body: { revision, noteKind },
  }),
  finalizations: (page: number, limit: number, status: string, q: string) =>
    request<{ items: PublishItem[]; total: number; stats: { total: number; pending: number; published: number } }>(
      `${base}/my/finalizations?${new URLSearchParams({page: String(page), limit: String(limit), q, status})}`),
  finalization: (id: string) => request<PublishItem>(`${base}/my/finalizations/${encodeURIComponent(id)}`),
  setPublication: (id: string, published: boolean) => request<{ publishedAt: string | null }>(
    `${base}/my/finalizations/${id}/publication`, { method: "PATCH", body: { published } }),
  importPublication: (body: { id: string; at: string }[]) => request<{ handled: string[] }>(
    `${base}/my/finalizations/import-publication`, { method: "POST", body }),
  async downloadPackage(id: string) {
    const response = await fetch(`/api${base}/my/finalizations/${id}/package`, { credentials: "include" });
    if (!response.ok || !response.headers.get("content-type")?.startsWith("application/zip")) {
      const error = await response.json().catch(() => null);
      throw new Error(error?.message || "发布包下载失败，请重试。");
    }
    const name = response.headers.get("content-disposition")?.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
    const link = document.createElement("a");
    link.download = name ? decodeURIComponent(name) : "发布包.zip";
    link.href = URL.createObjectURL(await response.blob());
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  },
  deleteFinalization: (id: string) => request<{ deleted: boolean; id: string }>(`${base}/my/finalizations/${id}`, { method: "DELETE" }),
  mobileHandoffAvailability: () => request<MobileHandoffAvailability>(`${base}/mobile-handoff/availability`),
  getMobileHandoff: (id: string) =>
    request<{ session: MobileHandoffSession | null }>(`${base}/my/finalizations/${encodeURIComponent(id)}/mobile-handoff`),
  createMobileHandoff: (id: string, requestId: string) =>
    request<{
      session: MobileHandoffSession;
      ticket?: string;
      launchPath?: string;
      miniappSchemeUrl?: string;
    }>(`${base}/my/finalizations/${encodeURIComponent(id)}/mobile-handoff`, { method: "POST", body: { requestId } }),
  cancelMobileHandoff: (id: string) =>
    request<{ session: MobileHandoffSession }>(`${base}/my/finalizations/${encodeURIComponent(id)}/mobile-handoff/cancel`, { method: "POST" }),
};

export type MobileHandoffState = "created" | "scanned" | "claimed" | "editor_opened" | "cancelled" | "expired";

export type MobileHandoffAvailability = {
  available: boolean;
  reason: string;
  launchEnvironment: "release" | "trial";
};

export type MobileHandoffSession = {
  id: string;
  finalizationId: string;
  state: MobileHandoffState;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
  ticket?: string;
  launchPath?: string;
  miniappSchemeUrl?: string;
};

export type PublishItem = {
  publishedAt: string | null;
  previewUrls: string[];
  finalizationId: string;
  draftId: string;
  revision: number;
  noteKind: "image" | "video";
  title: string;
  body: string;
  tags: string[];
  coverId: string | null;
  imageIds: string[];
  videoId: string | null;
  createdAt: string;
  draftName: string | null;
  draftDeleted: boolean;
  coverUrl: string | null;
  videoUrl: string | null;
  imageUrls: string[];
};
