import { orderedImages, publishPackage } from "./publish-package.js";
import { registerIdentityRoutes, resolveWorkspaceIdentity, requireOperationsIdentity } from "./auth.js";
import { registerCreditRoutes, reserveCredits, settleRunCredits, releaseDraftCredits } from "./credits.js";
import { registerOperationsRoutes } from "./operations.js";
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import multipart from "@fastify/multipart";
import { Prisma, type Draft, type Finalization, type Run } from "@prisma/client";
import Fastify, { LogController, type FastifyRequest } from "fastify";
import { z } from "zod";
import { db, env } from "./config.js";
import { capability, changedFields, checks, draftSchema, emptyDraft, exampleDraft, mediaKind, resolvePiStagePatch, resultSchema, submissionSchema } from "./domain.js";
import { deleteMedia, imageType, mediaBytes, storeMedia } from "./media.js";
import { fileRef, workspaceFiles } from "./workspace.js";
import { capabilities, credentials, hasMasterKey, isAdmin, latest, modelInput, presets, profileView, saveProfile, status } from "./model-settings.js";
import { downloadResult, testBailian } from "./bailian.js";
import { piText, testPiTools, ContextLimitError, ModelOutputError } from "./model.js";
import { findReferences, readAsset, readReference, sourceAvailability, SourceError } from "./sources.js";
import { failRun, isPiCandidate } from "./writeback.js";
import { logGeneration, withGenerationLog } from "./generation-log.js";
import { closeGenerationProbe, generationReadiness, generationServices } from "./generation-health.js";
import { registerPiGateway, RunnerError } from "./pi-gateway.js";
import { referenceFromAnalysis } from "./pi/turn.js";
import { webSourceSchema } from "./web-search.js";
import { fetchXhsMediaImage, XhsError } from "./xhs.js";
import { executeAnalyzeRun, safeXhsNoteId, upsertDraftWorkspaceFile } from "./reference-import.js";
import { applyBriefDefaultsToDraft, loadUserPreferences, resetPreferencesSection, saveUserPreferences, userPreferencesSchema } from "./preferences.js";
import { ApiError, conflict, invalid, mapMultipartUploadError, missing, sendMedia } from "./http-helpers.js";
import { registerTopicRoutes } from "./routes/topics.js";
import { registerMaterialRoutes } from "./routes/materials.js";
import { registerMobileHandoffRoutes } from "./routes/mobile-handoff.js";
import { registerCreationBridgeRoutes } from "./material-bridge.js";
import { cancelActiveHandoffForFinalization, cancelActiveHandoffRemoteIfNeeded } from "./mobile-handoff.js";
import { isTrustedExtensionOrigin } from "./extension-capture.js";

const requestIdConflict = () => new ApiError(409, "REQUEST_ID_CONFLICT", "请求编号已用于不同内容，请重新提交");
const idSchema = z.object({ id: z.uuid() });
const revisionSchema = z.object({ revision: z.number().int().nonnegative() });
const pathId = (req: FastifyRequest) => idSchema.parse(req.params).id;
const noteName = z.string().trim().min(1, "请填写笔记名").refine((name) => Array.from(name).length <= 40, "笔记名最多 40 字");
const emptyWorkingData = JSON.stringify(emptyDraft);
const previousNoteSchema = z.object({
  title: z.string(),
  body: z.string(),
  tags: z.array(z.string()),
  recordedAt: z.string().optional(),
});
type DraftNoteSnapshot = { title: string; body: string; tags: string[] };
const noteOf = (data: DraftNoteSnapshot): DraftNoteSnapshot => ({
  title: data.title,
  body: data.body,
  tags: data.tags,
});
const noteEqual = (a: DraftNoteSnapshot, b: DraftNoteSnapshot) =>
  a.title === b.title && a.body === b.body && JSON.stringify(a.tags) === JSON.stringify(b.tags);
const parsePreviousNote = (raw: unknown) => {
  const parsed = previousNoteSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
};

function draftView(draft: Draft) {
  const data = draftSchema.parse(draft.data);
  const savedParsed = draft.savedData ? draftSchema.parse(draft.savedData) : null;
  const hasUnsavedChanges = savedParsed
    ? draft.name !== draft.savedName || JSON.stringify(data) !== JSON.stringify(savedParsed)
    : Boolean(draft.name || JSON.stringify(data) !== emptyWorkingData);
  const savedNote = savedParsed ? noteOf(savedParsed) : null;
  const previousNote = parsePreviousNote((draft as { previousNote?: unknown }).previousNote);
  return { id: draft.id, revision: draft.revision, name: draft.name, data, updatedAt: draft.updatedAt,
    savedAt: draft.savedAt, savedNote, previousNote, hasUnsavedChanges };
}
const candidateSources = z.object({ sources: z.array(webSourceSchema) });
const runView = (run: Run, restoredRevision = 0) => ({
  id: run.id, baseRevision: run.baseRevision, kind: run.kind, status: run.status,
  prompt: run.prompt, result: run.result, error: run.error, createdAt: run.createdAt, updatedAt: run.updatedAt,
  appliedRevision: run.appliedRevision, undone: Boolean(run.undoneAt),
  failureDetail: run.failureDetail,
  archived: run.baseRevision < restoredRevision,
  ...(run.kind === "analyze" ? referenceFromAnalysis(run.input) : {}),
  ...(candidateSources.safeParse(run.input).success ? { webSources: candidateSources.parse(run.input).sources } : {}),
});
const finalView = (final: Finalization) => ({
  finalizationId: final.id, draftId: final.draftId, ownerId: final.ownerId,
  revision: final.revision, title: final.title, body: final.body, tags: final.tags,
  coverId: final.coverId, videoId: final.videoId, imageIds: final.imageIds, noteKind: final.videoId ? "video" : "image", finalizedAt: final.finalizedAt,
});

async function owner(req: FastifyRequest) {
  return (await resolveWorkspaceIdentity(req)).id;
}

async function admin(req: FastifyRequest) {
  const identity = await resolveWorkspaceIdentity(req);
  if (identity.role !== "admin" && !isAdmin(identity.id)) throw new ApiError(403, "FORBIDDEN", "模型配置仅管理员可访问");
  return identity.id;
}

function publisher(req: FastifyRequest) {
  const expected = Buffer.from(`Bearer ${env.publishToken}`);
  const provided = Buffer.from(req.headers.authorization ?? "");
  if (!env.publishToken || expected.length !== provided.length || !timingSafeEqual(expected, provided)) {
    throw new ApiError(401, "UNAUTHORIZED", "需要发布管理服务凭据");
  }
}

async function ownedDraft(req: FastifyRequest) {
  const draft = await db.draft.findFirst({ where: { id: pathId(req), ownerId: await owner(req), deletedAt: null } });
  if (!draft) throw missing();
  return draft;
}

async function lockWorkingDraft(tx: Prisma.TransactionClient, draft: Draft) {
  await tx.$queryRaw`SELECT "id" FROM "Draft" WHERE "id" = ${draft.id}::uuid FOR UPDATE`;
  const current = await tx.draft.findUnique({ where: { id: draft.id, deletedAt: null }, select: { revision: true, restoredRevision: true } });
  if (!current || current.revision !== draft.revision) throw conflict();
  return current;
}

type SubmissionIdentity = {
  kind: string;
  revision: number;
  prompt?: string;
};

function requestFingerprint(draftId: string, input: SubmissionIdentity) {
  return createHash("sha256").update(JSON.stringify([
    "runs", draftId, input.kind, input.revision, input.prompt || null,
  ])).digest("hex");
}

function replayRun(run: Run, draft: Draft, fingerprint: string, input: SubmissionIdentity) {
  if (run.draftId !== draft.id || run.kind !== input.kind) throw requestIdConflict();
  if (run.requestFingerprint) {
    if (run.requestFingerprint !== fingerprint) throw requestIdConflict();
    return run;
  }
  if (run.baseRevision !== input.revision || run.prompt !== (input.prompt || null)) throw requestIdConflict();
  return run;
}

async function lockRequest(tx: Prisma.TransactionClient, requestId: string) {
  // The UUID is global, including across drafts and submission endpoints.
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${requestId}::text, 0))`;
  return tx.run.findUnique({ where: { id: requestId } });
}

async function update(draft: Draft, revision: number, data: ReturnType<typeof draftSchema.parse>, name?: string | null) {
  const rows = await db.draft.updateManyAndReturn({
    where: { id: draft.id, ownerId: draft.ownerId, revision, deletedAt: null },
    data: { data, name, revision: { increment: 1 } },
  });
  if (!rows[0]) throw conflict();
  return draftView(rows[0]);
}

const api = Fastify({ logger: true, logController: new LogController({ disableRequestLogging: true }), bodyLimit: 128 * 1024 });
await api.register(multipart, { limits: { files: 1, parts: 20, fileSize: 50 * 1024 * 1024 } });
api.addHook("onRequest", async (req, reply) => {
  reply.header("Cache-Control", "no-store");
  const path = req.url.split("?")[0];
  const origin = req.headers.origin;
  const isDirectExtensionCapture =
    req.method === "POST" &&
    path === "/v1/creation/topics/items/extension-capture" &&
    isTrustedExtensionOrigin(origin, env.appOrigin, env.allowedExtensionIds) &&
    req.headers["x-requested-with"] === "zhaixing-extension";
  if (req.method !== "GET" && req.method !== "HEAD" && origin && origin !== env.appOrigin && !isDirectExtensionCapture) {
    throw new ApiError(403, "ORIGIN_DENIED", "请求来源不受信任");
  }
});
api.setErrorHandler((error, req, reply) => {
  if (error instanceof SourceError) return reply.code(error.status).send({ code: "SOURCE_UNAVAILABLE", message: error.message });
  if (error instanceof XhsError) return reply.code(error.status).send({ code: error.code, message: error.message });
  if (error instanceof ApiError) return reply.code(error.statusCode).send({ code: error.code, message: error.message });
  if (error instanceof RunnerError) return reply.code(error.status).send({ code: error.code, message: error.message });
  if (error instanceof z.ZodError) return reply.code(400).send({ code: "VALIDATION_ERROR", message: error.issues[0]?.message });
  if ((error as { statusCode?: number }).statusCode === 413) {
    const path = req.url.split("?")[0];
    const message = path === "/v1/creation/materials/upload"
      ? "文件过大，图片最多 10 MB，视频最多 50 MB"
      : "文件或输入过大，图片最多 5 MB";
    return reply.code(413).send({ code: "FILE_TOO_LARGE", message });
  }
  if ((error as { statusCode?: number }).statusCode === 400) {
    return reply.code(400).send({ code: "VALIDATION_ERROR", message: "请求内容格式不正确" });
  }
  const path = req.url.split("?")[0];
  const isMaterialUpload = path === "/v1/creation/materials/upload";
  const mappedMultipart = mapMultipartUploadError(error, {
    maxBytes: isMaterialUpload ? 50 * 1024 * 1024 : 5 * 1024 * 1024,
    tooLargeMessage: isMaterialUpload ? "文件过大，图片最多 10 MB，视频最多 50 MB" : "文件或输入过大，图片最多 5 MB",
    contentLengthHeader: req.headers["content-length"],
  });
  if (mappedMultipart) {
    return reply.code(mappedMultipart.statusCode).send({ code: mappedMultipart.code, message: mappedMultipart.message });
  }
  if (req.url.includes("/pi/") || req.url.startsWith("/internal/pi")) {
    req.log.error({ err: error }, "pi gateway error");
  }
  logGeneration("generation.api-error", { traceId: req.id, stage: "api", outcome: "failed", errorType: "unexpected" });
  return reply.code(503).send({ code: "SERVICE_UNAVAILABLE", message: "创作服务暂时不可用，请重试" });
});

api.get("/health", async () => {
  await db.$queryRaw`SELECT 1`;
  return { ok: true };
});
api.get("/health/live", async () => ({ ok: true }));
api.get("/health/ready", async (_req, reply) => {
  const readiness = await generationReadiness();
  return reply.code(readiness.ok ? 200 : 503).send(readiness);
});
api.addHook("onClose", closeGenerationProbe);

async function requireGenerationReady() {
  const { redis, worker } = await generationServices();
  if (!redis || !worker) {
    throw new ApiError(503, "GENERATION_UNAVAILABLE", "生成服务暂时不可用。你仍可以编辑和保存草稿，稍后可重试生成。");
  }
}
const prefix = "/v1/creation";
registerIdentityRoutes(api);
registerCreditRoutes(api, { owner, requireAdmin: requireOperationsIdentity });
registerOperationsRoutes(api, { requireAdmin: requireOperationsIdentity });
registerPiGateway(api, { owner });
registerTopicRoutes(api, { owner });
registerMaterialRoutes(api, { owner });
registerMobileHandoffRoutes(api, { owner, requireAdmin: admin });
registerCreationBridgeRoutes(api, { owner });
api.get(`${prefix}/config`, async (req) => {
  const { id: userId, role } = await resolveWorkspaceIdentity(req);
  return { ...await status(userId), admin: role === "admin" || isAdmin(userId), sources: sourceAvailability() };
});
api.get(`${prefix}/preferences`, async (req) => {
  const userId = await owner(req);
  return { preferences: await loadUserPreferences(userId) };
});
api.put(`${prefix}/preferences`, async (req) => {
  const userId = await owner(req);
  const body = userPreferencesSchema.parse(req.body);
  return { preferences: await saveUserPreferences(userId, body) };
});
api.post(`${prefix}/preferences/reset`, async (req) => {
  const userId = await owner(req);
  const { section } = z.object({ section: z.enum(["all", "brief", "chat", "canvas"]).default("all") }).parse(req.body ?? {});
  const current = await loadUserPreferences(userId);
  const next = resetPreferencesSection(current, section);
  return { preferences: await saveUserPreferences(userId, next) };
});
api.get(`${prefix}/admin/models`, async (req) => {
  await admin(req);
  const profiles = await Promise.all(capabilities.map(latest));
  return { profiles: profiles.flatMap((profile) => profile ? [profileView(profile)] : []), presets, writable: hasMasterKey() };
});
api.put(`${prefix}/admin/models/:kind`, async (req) => {
  const adminId = await admin(req);
  const kind = z.object({ kind: capability }).parse(req.params).kind;
  const input = modelInput.parse(req.body);
  try {
    return profileView(await saveProfile(kind, input, adminId));
  } catch (error) {
    const messages: Record<string, string> = {
      MODEL_ADDRESS_DENIED: "该接入地址不在服务端允许范围内。",
      MODEL_CREDENTIAL_REQUIRED: "请录入此服务地址对应的 API Key。",
      MODEL_KEY_UNCONFIGURED: "请先在部署环境配置模型加密主密钥。",
      MEDIA_PROVIDER_UNSUPPORTED: "图片和视频使用百炼接口。",
    };
    if (error instanceof Error && messages[error.message]) throw invalid(messages[error.message]);
    // Database errors can include arguments. Do not log model configuration inputs.
    throw new ApiError(503, "MODEL_CONFIG_ERROR", "暂时无法保存模型配置");
  }
});
api.post(`${prefix}/admin/models/:kind/test`, async (req) => {
  await admin(req);
  const kind = z.object({ kind: capability }).parse(req.params).kind;
  const profile = await latest(kind);
  if (!profile) throw invalid("请先保存模型配置");
  try {
    const settings = credentials(profile);
    if (kind === "text" || kind === "vision") {
      const images = kind === "vision" ? [{
        type: "image" as const, mimeType: "image/png",
        data: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a1uoAAAAASUVORK5CYII=",
      }] : [];
      await withGenerationLog({ traceId: req.id, profileId: profile.id, kind }, () =>
        piText(kind === "vision" ? "描述所附测试图片。" : "只回复 OK。", settings, images, "connection-test"));
      return { ok: true, note: kind === "vision" ? "Pi 已收到视觉模型的真实回复。" : "Pi 已收到文字模型的真实回复。" };
    }
    return await testBailian(settings);
  } catch {
    throw new ApiError(502, "MODEL_CONNECTION_ERROR", "连接失败。请检查接入地址、模型 ID、API Key 或空间权限。");
  }
});
api.post(`${prefix}/admin/models/:kind/test-tools`, async (req) => {
  await admin(req);
  const { kind } = z.object({ kind: z.enum(["text", "vision"]) }).parse(req.params);
  const profile = await latest(kind);
  if (!profile || !hasMasterKey()) throw invalid("请先保存模型配置");
  const images = kind === "vision" ? [{
    type: "image" as const, mimeType: "image/png",
    data: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a1uoAAAAASUVORK5CYII=",
  }] : [];
  const toolsVerified = await withGenerationLog({ traceId: req.id, profileId: profile.id, kind }, () =>
    testPiTools(credentials(profile), images)).catch(() => false);
  await db.modelProfile.update({ where: { id: profile.id }, data: { toolsVerified } });
  return { ok: toolsVerified, note: toolsVerified ? "工具调用测试通过。" : "工具调用测试未通过，继续使用基础创作模式。" };
});
api.get(`${prefix}/sources/references`, async (req) => {
  const ownerId = await owner(req);
  const query = z.object({
    q: z.string().max(200).optional(),
    keyword: z.string().max(200).optional(),
    cursor: z.string().max(200).optional(),
    source: z.enum(["all", "topics", "materials", "media"]).optional(),
  }).parse(req.query);
  return findReferences(query, ownerId);
});
api.get(`${prefix}/sources/references/:id`, async (req) => {
  const ownerId = await owner(req);
  const id = z.object({ id: z.string().min(1).max(200) }).parse(req.params).id;
  return readReference(id, ownerId);
});
api.get(`${prefix}/xhs/media-proxy`, async (req, reply) => {
  await owner(req);
  const { url, sig } = z.object({
    url: z.string().min(1).max(1500),
    sig: z.string().min(16).max(128),
  }).parse(req.query);
  const { bytes, mime } = await fetchXhsMediaImage(url, sig, 10 * 1024 * 1024);
  return reply
    .header("Cache-Control", "private, max-age=300")
    .header("X-Content-Type-Options", "nosniff")
    .header("Content-Security-Policy", "default-src 'none'")
    .type(mime)
    .send(bytes);
});
api.post(`${prefix}/drafts/:id/xhs/import-image`, async (req, reply) => {
  const draft = await ownedDraft(req);
  const body = z.object({
    url: z.string().min(1).max(1500),
    sig: z.string().min(16).max(128),
    noteId: z.string().max(64).optional(),
    index: z.number().int().min(0).max(50).optional(),
  }).parse(req.body);
  const { bytes } = await fetchXhsMediaImage(body.url, body.sig, 5 * 1024 * 1024);
  const mime = imageType(bytes);
  if (!mime) throw invalid("仅支持导入 JPG、PNG、WebP 格式图片到工作区");

  const ext = mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg";
  const safeNoteId = safeXhsNoteId(body.noteId ?? "note");
  const label = body.index !== undefined ? `图${body.index + 1}` : "参考图";
  const name = `xhs-${safeNoteId}-${label}.${ext}`;

  const saved = await upsertDraftWorkspaceFile(
    { id: draft.id, ownerId: draft.ownerId, revision: draft.revision },
    name,
    mime,
    bytes,
    `xhs-ref/${name}`,
  );
  return reply.code(saved.alreadyExists ? 200 : 201).send(saved);
});
api.post(`${prefix}/drafts/:id/import-asset`, async (req, reply) => {
  const draft = await ownedDraft(req);
  const { assetId } = z.object({ assetId: z.string().min(1).max(200) }).parse(req.body);
  const asset = await readAsset(assetId, draft.ownerId);
  if (asset.type === "text") return { type: "text", text: asset.content.text };
  const loaded = asset.content.objectKey
    ? { mime: asset.content.mime ?? "image/jpeg", bytes: await mediaBytes(asset.content.objectKey) }
    : await downloadResult(asset.content.accessUrl!, true);
  const id = randomUUID();
  await storeMedia(id, loaded.mime, loaded.bytes);
  try {
    await db.media.create({ data: { id, draftId: draft.id, mime: loaded.mime, objectKey: id } });
  } catch (error) {
    await deleteMedia(id).catch(() => undefined);
    throw error;
  }
  return reply.code(201).send({ type: "image", coverId: id });
});
api.get(`${prefix}/drafts`, async (req) => {
  const ownerId = await owner(req);
  const { cursor, q } = z.object({ cursor: z.uuid().optional(), q: z.string().trim().max(100).optional() }).parse(req.query);
  const term = q?.replace(/[\\%_]/g, "\\$&");
  const where: Prisma.DraftWhereInput = {
    ownerId, deletedAt: null, OR: [{ name: { not: null } }, { savedAt: { not: null } }],
    ...(term ? { AND: { OR: [
      { name: { contains: term, mode: "insensitive" } },
      { data: { path: ["title"], string_contains: term, mode: "insensitive" } },
      { savedName: { contains: term, mode: "insensitive" } },
      { savedTitle: { contains: term, mode: "insensitive" } },
    ] } } : {}),
  };
  const anchor = cursor ? await db.draft.findFirst({ where: { ...where, id: cursor }, select: { id: true } }) : undefined;
  if (cursor && !anchor) throw missing();
  const drafts = await db.draft.findMany({
    where,
    orderBy: [{ pinnedAt: { sort: "desc", nulls: "last" } }, { updatedAt: "desc" }, { id: "desc" }],
    select: {
      id: true,
      name: true,
      data: true,
      savedName: true,
      savedAt: true,
      updatedAt: true,
      pinnedAt: true,
      piSessions: {
        orderBy: { updatedAt: "desc" },
        take: 3,
        select: {
          updatedAt: true,
          requests: {
            orderBy: { updatedAt: "desc" },
            take: 1,
            select: { updatedAt: true },
          },
        },
      },
    },
    ...(anchor ? { cursor: { id: anchor.id }, skip: 1 } : {}), take: 31,
  });
  return {
    items: drafts.slice(0, 30).map(({ id, name, data, savedName, savedAt, updatedAt, pinnedAt, piSessions }) => {
      let maxConversationMs = 0;
      for (const s of piSessions) {
        const sMs = s.updatedAt.getTime();
        if (sMs > maxConversationMs) maxConversationMs = sMs;
        const reqMs = s.requests[0]?.updatedAt.getTime() ?? 0;
        if (reqMs > maxConversationMs) maxConversationMs = reqMs;
      }
      return {
        id,
        name: name ?? savedName!,
        title: draftSchema.parse(data).title,
        savedAt,
        updatedAt,
        pinnedAt,
        lastConversationAt: maxConversationMs > 0 ? new Date(maxConversationMs).toISOString() : null,
      };
    }),
    nextCursor: drafts.length > 30 ? drafts[29].id : null,
  };
});
api.post(`${prefix}/drafts`, async (req, reply) => {
  const ownerId = await owner(req);
  const { example, name } = z.object({ example: z.boolean().optional(), name: noteName.optional() }).parse(req.body ?? {});
  const initialData = example
    ? exampleDraft
    : applyBriefDefaultsToDraft(emptyDraft, await loadUserPreferences(ownerId));
  return reply.code(201).send(draftView(await db.draft.create({ data: { ownerId, name, data: initialData } })));
});
api.get(`${prefix}/drafts/:id`, async (req) => {
  const ownerId = await owner(req);
  return db.$transaction(async (tx) => {
    const draft = await tx.draft.findFirst({ where: { id: pathId(req), ownerId, deletedAt: null } });
    if (!draft) throw missing();
    const runs = await tx.run.findMany({ where: { draftId: draft.id }, orderBy: { submissionOrder: "desc" }, take: 50 });
    const activeRuns = await tx.run.findMany({ where: { draftId: draft.id, baseRevision: { gte: draft.restoredRevision },
      status: inProgress, id: { notIn: runs.map(({ id }) => id) },
    } });
    const visibleRuns = [...runs, ...activeRuns].sort((a, b) => a.submissionOrder < b.submissionOrder ? -1 : 1);
    const final = await tx.finalization.findUnique({ where: { draftId_revision: { draftId: draft.id, revision: draft.revision } } });
    return { ...draftView(draft), runs: visibleRuns.map((run) => runView(run, draft.restoredRevision)),
      finalizationId: final?.id ?? null };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
});
api.patch(`${prefix}/drafts/:id`, async (req) => {
  const draft = await ownedDraft(req);
  const { revision, data, name } = revisionSchema.extend({ data: draftSchema, name: noteName.nullable().optional() }).parse(req.body);
  if (data.coverId && !await db.media.findFirst({ where: { id: data.coverId, draftId: draft.id, mime: { startsWith: "image/" } } })) throw missing();
  if (data.videoId && !await db.media.findFirst({ where: { id: data.videoId, draftId: draft.id, mime: "video/mp4" } })) throw missing();
  if (data.imageIds.length && await db.media.count({ where: { id: { in: data.imageIds }, draftId: draft.id, mime: { startsWith: "image/" } } }) !== data.imageIds.length) throw missing();
  return update(draft, revision, data, name);
});

api.post(`${prefix}/drafts/:id/save`, async (req) => {
  const owned = await ownedDraft(req);
  const { revision } = revisionSchema.parse(req.body);
  return db.$transaction(async (tx) => {
    await lockWorkingDraft(tx, owned);
    const fresh = await tx.draft.findUnique({ where: { id: owned.id, deletedAt: null } });
    if (!fresh) throw missing();
    if (revision !== fresh.revision) throw conflict();
    if (!fresh.name) throw invalid("请先填写笔记名");
    const name = noteName.parse(fresh.name);
    const data = draftSchema.parse(fresh.data);
    const currentNote = noteOf(data);
    const savedParsed = fresh.savedData ? draftSchema.parse(fresh.savedData) : null;
    const existingPrev = parsePreviousNote(fresh.previousNote);
    const nextPreviousNote = savedParsed && !noteEqual(noteOf(savedParsed), currentNote)
      ? { ...noteOf(savedParsed), recordedAt: new Date().toISOString() }
      : existingPrev && !noteEqual(existingPrev, currentNote)
        ? existingPrev
        : null;
    const [saved] = await tx.draft.updateManyAndReturn({
      where: { id: fresh.id, revision, deletedAt: null },
      data: {
        savedName: name,
        savedTitle: data.title,
        savedData: data,
        savedAt: new Date(),
        previousNote: nextPreviousNote ?? Prisma.DbNull,
        updatedAt: fresh.updatedAt,
      },
    });
    if (!saved) throw conflict();
    await tx.run.updateMany({
      where: { draftId: fresh.id, kind: { in: ["generate", "revise"] } },
      data: { undoData: Prisma.DbNull },
    });
    return draftView(saved);
  });
});

const inProgress = { in: ["queued", "running", "submitting"] };
async function endPending(tx: Prisma.TransactionClient, draftId: string) {
  await releaseDraftCredits(tx, draftId);
  await tx.run.updateMany({ where: { draftId, status: { in: ["queued", "running"] }, providerTaskId: null },
    data: { status: "failed", error: "工作稿已切换，此任务已结束。" } });
}

api.post(`${prefix}/drafts/:id/revert-text`, async (req) => {
  const owned = await ownedDraft(req);
  const { revision } = revisionSchema.parse(req.body);
  return db.$transaction(async (tx) => {
    await lockWorkingDraft(tx, owned);
    const fresh = await tx.draft.findUnique({ where: { id: owned.id, deletedAt: null } });
    if (!fresh) throw missing();
    if (revision !== fresh.revision) throw conflict();
    const current = draftSchema.parse(fresh.data);
    const currentNote = noteOf(current);
    const savedParsed = fresh.savedData ? draftSchema.parse(fresh.savedData) : null;
    const prevNote = parsePreviousNote(fresh.previousNote);
    const unsavedTextDiff = Boolean(savedParsed && !noteEqual(noteOf(savedParsed), currentNote));
    const prevIsNewerThanSave = Boolean(
      prevNote?.recordedAt && (!fresh.savedAt || new Date(prevNote.recordedAt).getTime() > fresh.savedAt.getTime()),
    );

    let targetNote: DraftNoteSnapshot | null = null;
    let updateSavedSnapshot = false;
    if (unsavedTextDiff && !prevIsNewerThanSave && savedParsed) {
      targetNote = noteOf(savedParsed);
    } else if (prevNote && !noteEqual(prevNote, currentNote)) {
      targetNote = noteOf(prevNote);
      updateSavedSnapshot = Boolean(savedParsed);
    } else if (unsavedTextDiff && savedParsed) {
      targetNote = noteOf(savedParsed);
    }

    if (!targetNote) throw invalid("当前没有可恢复的上一版文字");

    const nextData = draftSchema.parse({
      ...current,
      title: targetNote.title,
      body: targetNote.body,
      tags: targetNote.tags,
    });
    const nextSavedData = updateSavedSnapshot && savedParsed
      ? draftSchema.parse({
        ...savedParsed,
        title: targetNote.title,
        body: targetNote.body,
        tags: targetNote.tags,
      })
      : undefined;

    const [updated] = await tx.draft.updateManyAndReturn({
      where: { id: fresh.id, revision, deletedAt: null },
      data: {
        data: nextData,
        ...(nextSavedData ? { savedData: nextSavedData, savedTitle: targetNote.title } : {}),
        previousNote: Prisma.DbNull,
        revision: { increment: 1 },
      },
    });
    if (!updated) throw conflict();
    await tx.run.updateMany({
      where: { draftId: fresh.id, kind: { in: ["generate", "revise"] } },
      data: { undoData: Prisma.DbNull },
    });
    return draftView(updated);
  });
});

api.post(`${prefix}/drafts/:id/restore`, async (req) => {
  const owned = await ownedDraft(req);
  const { revision } = revisionSchema.parse(req.body);
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Draft" WHERE "id" = ${owned.id}::uuid FOR UPDATE`;
    const draft = await tx.draft.findUnique({ where: { id: owned.id, deletedAt: null } });
    if (!draft) throw missing();
    if (revision !== draft.revision) throw conflict();
    const current = draftSchema.parse(draft.data);
    const currentNote = noteOf(current);
    const savedParsed = draft.savedData ? draftSchema.parse(draft.savedData) : null;
    const prevNote = parsePreviousNote(draft.previousNote);
    const pending = draftView(draft).hasUnsavedChanges ||
      await tx.run.findFirst({ where: { draftId: draft.id, baseRevision: { gte: draft.restoredRevision }, status: inProgress }, select: { id: true } });

    if (pending && savedParsed && draft.savedName && draft.savedAt) {
      const nextData = draftSchema.parse({
        ...current,
        title: savedParsed.title,
        body: savedParsed.body,
        tags: savedParsed.tags,
      });
      const [restored] = await tx.draft.updateManyAndReturn({
        where: { id: draft.id, revision, savedAt: draft.savedAt, deletedAt: null },
        data: {
          name: draft.savedName,
          data: nextData,
          previousNote: Prisma.DbNull,
          revision: { increment: 1 },
          restoredRevision: revision + 1,
        },
      });
      if (!restored) throw conflict();
      await tx.run.updateMany({
        where: { draftId: draft.id, kind: { in: ["generate", "revise"] } },
        data: { undoData: Prisma.DbNull },
      });
      await endPending(tx, draft.id);
      return draftView(restored);
    }

    if (prevNote && !noteEqual(prevNote, currentNote)) {
      const nextData = draftSchema.parse({
        ...current,
        title: prevNote.title,
        body: prevNote.body,
        tags: prevNote.tags,
      });
      const nextSavedData = savedParsed
        ? draftSchema.parse({ ...savedParsed, title: prevNote.title, body: prevNote.body, tags: prevNote.tags })
        : undefined;
      const [restored] = await tx.draft.updateManyAndReturn({
        where: { id: draft.id, revision, deletedAt: null },
        data: {
          data: nextData,
          ...(nextSavedData ? { savedData: nextSavedData, savedTitle: prevNote.title } : {}),
          previousNote: Prisma.DbNull,
          revision: { increment: 1 },
        },
      });
      if (!restored) throw conflict();
      await tx.run.updateMany({
        where: { draftId: draft.id, kind: { in: ["generate", "revise"] } },
        data: { undoData: Prisma.DbNull },
      });
      return draftView(restored);
    }

    if (!savedParsed && !prevNote) throw missing();
    return draftView(draft);
  });
});

api.patch(`${prefix}/drafts/:id/pin`, async (req, reply) => {
  const draft = await ownedDraft(req);
  if (!draft.name && !draft.savedAt) throw missing();
  const { pinned } = z.object({ pinned: z.boolean() }).parse(req.body);
  const [row] = await db.draft.updateManyAndReturn({ where: { id: draft.id, deletedAt: null }, data: {
    pinnedAt: pinned ? draft.pinnedAt ?? new Date() : null,
  } });
  if (!row) throw missing();
  return reply.send({ pinnedAt: row.pinnedAt });
});

api.delete(`${prefix}/drafts/:id`, async (req, reply) => {
  const draft = await ownedDraft(req);
  const { revision } = z.object({ revision: z.coerce.number().int().nonnegative().optional() }).parse(req.query);
  await db.$transaction(async (tx) => {
    const row = await tx.draft.updateMany({ where: { id: draft.id, deletedAt: null, revision }, data: { deletedAt: new Date(), revision: { increment: 1 } } });
    if (!row.count) throw revision === undefined ? missing() : conflict();
    await endPending(tx, draft.id);
  });
  return reply.code(204).send();
});
async function saveUploadedImage(req: FastifyRequest, draft: Draft, fieldname: "cover" | "image") {
  if (!req.isMultipart()) throw invalid("请上传图片文件");
  const file = await req.file({ limits: { files: 1, parts: 1, fileSize: 5 * 1024 * 1024 } });
  if (!file) throw invalid("请选择图片");
  const bytes = await file.toBuffer();
  if (file.file.truncated || bytes.length > 5 * 1024 * 1024) throw new ApiError(413, "FILE_TOO_LARGE", "图片最多 5 MB");
  const mime = imageType(bytes);
  if (!mime || file.fieldname !== fieldname) throw invalid("请选择 JPEG、PNG 或 WebP 图片");
  const id = randomUUID();
  await storeMedia(id, mime, bytes);
  try {
    await db.media.create({ data: { id, draftId: draft.id, mime, objectKey: id } });
  } catch (error) {
    await deleteMedia(id).catch(() => logGeneration("generation.api-error", {
      traceId: req.id, stage: "attachment-cleanup", outcome: "failed",
    }));
    throw error;
  }
  return id;
}

api.post(`${prefix}/drafts/:id/cover`, async (req, reply) => {
  const draft = await ownedDraft(req);
  const coverId = await saveUploadedImage(req, draft, "cover");
  return reply.code(201).send({ coverId });
});
api.post(`${prefix}/drafts/:id/images`, async (req, reply) => {
  const draft = await ownedDraft(req);
  const imageId = await saveUploadedImage(req, draft, "image");
  return reply.code(201).send({ imageId });
});
api.get(`${prefix}/media/:id`, async (req, reply) => {
  const media = await db.media.findFirst({ where: { id: pathId(req), draft: { ownerId: await owner(req), deletedAt: null } } });
  if (!media) throw missing();
  return sendMedia(reply, media, req.headers.range);
});

api.get(`${prefix}/drafts/:id/workspace`, async (req) => {
  const draft = await ownedDraft(req);
  const files = await workspaceFiles(db, draft.id);
  return {
    files: files.map((file) => ({
      id: file.id,
      name: file.name,
      mime: file.mime,
      attachmentId: file.attachmentId,
      versions: file.versions.map((version) => ({
        ...fileRef(file, version),
        size: version.size,
        createdAt: version.createdAt,
        draftRevision: version.draftRevision,
      })),
    })),
  };
});

api.post(`${prefix}/drafts/:id/runs`, async (req, reply) => {
  const draft = await ownedDraft(req);
  const data = draftSchema.parse(draft.data);
  const submission = submissionSchema.parse(req.body);
  const fingerprint = requestFingerprint(draft.id, submission);
  const existing = await db.run.findUnique({ where: { id: submission.requestId } });
  if (existing) return reply.code(202).send(runView(replayRun(existing, draft, fingerprint, submission), draft.restoredRevision));
  if (draft.revision !== submission.revision) throw conflict();
  if (!data.settings.reference.trim()) throw invalid("请粘贴参考笔记");
  let profile = await latest("text");
  if (profile && !hasMasterKey()) throw invalid("文字模型配置不可用，请联系管理员");
  if (data.settings.referenceMeta?.images?.length && hasMasterKey()) {
    profile = await latest("vision") ?? profile;
  }
  const services = await generationServices();
  const workerReady = services.redis && services.worker;
  const run = await db.$transaction(async (tx) => {
    const duplicate = await lockRequest(tx, submission.requestId);
    if (duplicate) return { run: replayRun(duplicate, draft, fingerprint, submission), replayed: true };
    await lockWorkingDraft(tx, draft);
    if (profile) await reserveCredits(tx, { ownerId: draft.ownerId, sourceType: "run", sourceId: submission.requestId, kind: "text" });
    const created = await tx.run.create({
      data: {
        id: submission.requestId,
        draftId: draft.id,
        kind: "analyze",
        requestFingerprint: fingerprint,
        status: workerReady ? "queued" : "running",
        prompt: submission.prompt || undefined,
        baseRevision: draft.revision,
        profileId: profile?.id,
        input: { draft: data },
      },
    });
    return { run: created, replayed: false };
  });
  if (!run.replayed && !workerReady) {
    void executeAnalyzeRun(run.run).catch(async (error) => {
      const feedback = error instanceof ModelOutputError || error instanceof ContextLimitError
        ? error.message
        : "参考结构解析暂时失败，请检查模型配置或稍后重试。";
      await failRun(run.run, feedback).catch(() => undefined);
    });
  }
  logGeneration(run.replayed ? "generation.replayed" : "generation.accepted", {
    traceId: req.id, runId: run.run.id, draftId: draft.id, kind: "analyze",
  });
  return reply.code(202).send(runView(run.run, draft.restoredRevision));
});

api.get(`${prefix}/drafts/:id/run-status`, async (req) => {
  const ownerId = await owner(req);
  const { ids } = z.object({ ids: z.string().max(1849).optional() }).parse(req.query);
  const tracked = [...new Set(z.array(z.uuid()).max(50).parse(ids ? ids.split(",") : []))];
  return db.$transaction(async (tx) => {
    const draft = await tx.draft.findFirst({
      where: { id: pathId(req), ownerId, deletedAt: null },
      select: { id: true, revision: true, restoredRevision: true, workspaceVersion: true },
    });
    if (!draft) throw missing();
    const select = { id: true, kind: true, status: true, updatedAt: true, baseRevision: true } as const;
    const [recent, active] = await Promise.all([
      tx.run.findMany({ where: { draftId: draft.id }, orderBy: { submissionOrder: "desc" }, take: 50, select }),
      tx.run.findMany({ where: { draftId: draft.id, OR: [
        { id: { in: tracked } }, { status: inProgress, baseRevision: { gte: draft.restoredRevision } },
      ] }, select }),
    ]);
    const runs = new Map([...recent, ...active].map(({ baseRevision, ...run }) =>
      [run.id, { ...run, archived: baseRevision < draft.restoredRevision }]));
    return {
      revision: draft.revision,
      workspaceVersion: draft.workspaceVersion,
      runs: [...runs.values()],
      missing: tracked.filter((id) => !runs.has(id)),
    };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
});
api.get(`${prefix}/runs/:id`, async (req) => {
  const run = await db.run.findFirst({ where: { id: pathId(req), draft: { ownerId: await owner(req), deletedAt: null } },
    include: { draft: { select: { restoredRevision: true } } } });
  if (!run) throw missing();
  return runView(run, run.draft.restoredRevision);
});
api.post(`${prefix}/runs/:id/resume`, async (req) => {
  const ownerId = await owner(req);
  const run = await db.run.findFirst({ where: { id: pathId(req), draft: { ownerId, deletedAt: null } },
    include: { draft: { select: { restoredRevision: true } } } });
  if (!run) throw missing();
  if (!run.providerTaskId || !mediaKind.safeParse(run.kind).success) throw invalid("没有可继续查询的百炼任务");
  if (run.status === "queued" || run.status === "running") return runView(run);
  const stage = z.object({ stage: z.string() }).safeParse(run.failureDetail);
  if (run.status !== "failed" || !stage.success || !["poll", "download"].includes(stage.data.stage)) throw invalid("此任务无法继续查询");
  await requireGenerationReady();
  await db.$transaction(async (tx) => {
    const updated = await tx.run.updateMany({
      where: { id: run.id, status: "failed", draft: { deletedAt: null } },
      data: { status: "queued", error: null, resumeCount: { increment: 1 }, nextPollAt: null },
    });
    if (updated.count) await reserveCredits(tx, { ownerId, sourceType: "run", sourceId: run.id, kind: run.kind === "cover" || run.kind === "image" ? "image" : "video", allowReopen: true });
  });
  return runView(await db.run.findUniqueOrThrow({ where: { id: run.id } }));
});
api.post(`${prefix}/runs/:id/apply`, async (req) => {
  const run = await db.run.findFirst({ where: { id: pathId(req), draft: { ownerId: await owner(req), deletedAt: null } }, include: { draft: true } });
  if (!run) throw missing();
  const media = mediaKind.safeParse(run.kind);
  const piStage = !media.success && isPiCandidate(run);
  const revision = req.body ? revisionSchema.parse(req.body).revision : (piStage ? run.draft.revision : run.baseRevision);
  const parsedResult = media.success ? undefined : resultSchema.parse(run.result);
  if (run.appliedRevision !== null && run.appliedRevision === run.draft.revision && !run.undoneAt) {
    return { ...draftView(run.draft), ...(media.success ? {} : { changed: parsedResult!.changed }) };
  }
  if (!media.success && !piStage && revision !== run.baseRevision &&
    !(run.undoneAt && run.appliedRevision !== null && revision === run.appliedRevision + 1)) throw conflict();
  if (run.draft.revision !== revision) throw conflict("应用期间工作稿又有更新。现稿和候选稿都已保留，请稍等同步后再点「应用到笔记」。");
  const appliedInCurrentLineage = run.appliedRevision !== null && !run.undoneAt && run.appliedRevision >= run.draft.restoredRevision;
  if (!media.success && appliedInCurrentLineage) {
    throw conflict("这份候选稿已经应用过。若还需要修改，请基于当前笔记生成新候选。");
  }
  if (run.status !== "succeeded") throw invalid("候选稿还未就绪");
  const mediaId = media.success ? z.object({ mediaId: z.uuid() }).parse(run.result).mediaId : undefined;
  const current = draftSchema.parse(run.draft.data);
  if (media.success && media.data === "image" && mediaId && current.imageIds.includes(mediaId)) return draftView(run.draft);
  if (media.success && media.data === "image" && current.imageIds.length >= 9) throw invalid("每篇笔记最多选用 9 张配图");
  const patch = media.success
    ? (media.data === "cover" ? { coverId: mediaId } : media.data === "image" ? { imageIds: [...current.imageIds, mediaId!] } : { videoId: mediaId })
    : piStage ? resolvePiStagePatch(current, parsedResult!, run.baseRevision !== revision) : parsedResult!.patch;
  if (patch === null) throw conflict("候选要修改的内容与生成时的原稿不再匹配。现稿和候选稿都已保留，请对照后基于当前稿重新生成。");
  if (!patch) throw invalid("这个结果没有可应用的修改");
  const data = draftSchema.parse({ ...current, ...patch });
  const changed = media.success ? null : changedFields(current, data);
  return db.$transaction(async (tx) => {
    await lockWorkingDraft(tx, run.draft);
    if (!media.success && !piStage && !run.undoneAt) {
      const newer = await tx.run.findMany({ where: { draftId: run.draftId, baseRevision: revision,
        submissionOrder: { gt: run.submissionOrder }, kind: { in: ["generate", "revise"] },
      }, select: { status: true, result: true, input: true } });
      if (newer.some((item) => !isPiCandidate(item) && (item.status !== "succeeded" ||
        Object.keys(resultSchema.safeParse(item.result).data?.patch ?? {}).length))) throw conflict();
    }
    if (changed && changed.length === 0) {
      const draft = await tx.draft.findUniqueOrThrow({ where: { id: run.draftId } });
      if (draft.revision !== revision) throw conflict();
      await tx.run.update({ where: { id: run.id }, data: { appliedRevision: revision, undoData: Prisma.DbNull, undoneAt: null,
        result: { ...parsedResult!, changed, appliedBefore: undefined, appliedPatch: undefined } } });
      return { ...draftView(draft), changed };
    }
    const nextPreviousNote = !media.success && changed && changed.length > 0
      ? { ...noteOf(current), recordedAt: new Date().toISOString() }
      : undefined;
    const rows = await tx.draft.updateManyAndReturn({
      where: { id: run.draftId, revision, deletedAt: null },
      data: {
        data,
        ...(nextPreviousNote ? { previousNote: nextPreviousNote } : {}),
        revision: { increment: 1 },
      },
    });
    if (!rows[0]) throw conflict();
    if (!media.success && changed && changed.length > 0) {
      await tx.run.updateMany({
        where: { draftId: run.draftId, id: { not: run.id }, kind: { in: ["generate", "revise"] } },
        data: { undoData: Prisma.DbNull },
      });
    }
    await tx.run.update({ where: { id: run.id }, data: { appliedRevision: rows[0].revision, undoData: current, undoneAt: null,
      ...(changed ? { result: { ...parsedResult!, changed, ...(piStage ? {
        appliedBefore: Object.fromEntries(changed.map((field) => [field, current[field]])),
        appliedPatch: Object.fromEntries(changed.map((field) => [field, data[field]])),
      } : {}) } } : {}) } });
    return { ...draftView(rows[0]), ...(changed ? { changed } : {}) };
  });
});
api.post(`${prefix}/runs/:id/undo`, async (req) => {
  const run = await db.run.findFirst({ where: { id: pathId(req), draft: { ownerId: await owner(req), deletedAt: null } },
    include: { draft: { select: { restoredRevision: true, data: true } } } });
  if (!run) throw missing();
  if (run.appliedRevision === null || run.undoneAt || !run.undoData ||
    resultSchema.safeParse(run.result).data?.changed?.length === 0) throw conflict();
  const revision = run.appliedRevision;
  const current = draftSchema.parse(run.draft.data);
  const undoParsed = draftSchema.parse(run.undoData);
  const textOnlyData = draftSchema.parse({
    ...current,
    title: undoParsed.title,
    body: undoParsed.body,
    tags: undoParsed.tags,
  });
  return db.$transaction(async (tx) => {
    const rows = await tx.draft.updateManyAndReturn({
      where: { id: run.draftId, revision, deletedAt: null },
      data: { data: textOnlyData, previousNote: Prisma.DbNull, revision: { increment: 1 } },
    });
    if (!rows[0]) throw conflict();
    await tx.run.update({ where: { id: run.id }, data: { undoneAt: new Date(), undoData: Prisma.DbNull } });
    return draftView(rows[0]);
  });
});

const adoptMediaRequest = z.object({
  revision: z.number().int().nonnegative(),
  imageIds: z.array(z.uuid()).max(20).default([]),
  coverId: z.uuid().optional(),
  videoId: z.uuid().optional(),
}).refine(
  (value) => value.imageIds.length > 0 || Boolean(value.coverId) || Boolean(value.videoId),
  "请至少选择一张图片或一个视频",
);

api.post(`${prefix}/drafts/:id/adopt-media`, async (req) => {
  const draft = await ownedDraft(req);
  const input = adoptMediaRequest.parse(req.body);
  return db.$transaction(async (tx) => {
    const current = await lockWorkingDraft(tx, draft);
    if (current.revision !== input.revision) throw conflict();
    const fresh = await tx.draft.findUnique({ where: { id: draft.id, deletedAt: null }, select: { data: true } });
    if (!fresh) throw missing();
    const requestedImageIds = [...new Set([...input.imageIds, ...(input.coverId ? [input.coverId] : [])])];
    if (requestedImageIds.length) {
      const mediaRows = await tx.media.findMany({
        where: { id: { in: requestedImageIds }, draftId: draft.id, mime: { startsWith: "image/" } },
        select: { id: true },
      });
      if (mediaRows.length !== requestedImageIds.length) throw invalid("部分图片尚未生成完成或不可用");
    }
    if (input.videoId) {
      const videoRow = await tx.media.findFirst({
        where: { id: input.videoId, draftId: draft.id, mime: "video/mp4" },
        select: { id: true },
      });
      if (!videoRow) throw invalid("视频尚未生成完成或不可用");
    }
    const data = draftSchema.parse(fresh.data);
    const mergedImages = [...new Set([...data.imageIds, ...input.imageIds])];
    if (mergedImages.length > 20) throw invalid("配图最多只能保留 20 张，请先移除部分旧图后再试");
    const nextData = draftSchema.parse({
      ...data,
      imageIds: mergedImages,
      coverId: input.coverId ?? data.coverId,
      videoId: input.videoId ?? data.videoId,
    });
    const adoptedIds = [...new Set([...requestedImageIds, ...(input.videoId ? [input.videoId] : [])])];
    const rows = await tx.draft.updateManyAndReturn({
      where: { id: draft.id, revision: current.revision, deletedAt: null },
      data: { revision: { increment: 1 }, data: nextData },
    });
    if (!rows[0]) throw conflict();
    if (adoptedIds.length) {
      await tx.run.updateMany({
        where: { id: { in: adoptedIds }, draftId: draft.id, status: "succeeded" },
        data: { appliedRevision: rows[0].revision, undoneAt: null },
      });
    }
    return draftView(rows[0]);
  });
});

api.get(`${prefix}/drafts/:id/checks`, async (req) => {
  const draft = await ownedDraft(req);
  return { revision: draft.revision, ...checks(draftSchema.parse(draft.data)) };
});
api.post(`${prefix}/drafts/:id/finalizations`, async (req, reply) => {
  const draft = await ownedDraft(req);
  const { revision, noteKind } = revisionSchema.extend({ noteKind: z.enum(["image", "video"]).optional() }).parse(req.body);
  const output = await db.$transaction(async (tx) => {
    // Serialize snapshot inserts so a publisher cursor cannot skip a later commit.
    await tx.$queryRaw`SELECT 1::int AS locked FROM pg_advisory_xact_lock(1499255190)`;
    await tx.$queryRaw`SELECT "id" FROM "Draft" WHERE "id" = ${draft.id}::uuid FOR UPDATE`;
    const fresh = await tx.draft.findUnique({ where: { id: draft.id, deletedAt: null } });
    if (!fresh) throw missing();
    const data = draftSchema.parse(fresh.data);
    const both = Boolean(data.imageIds.length && data.videoId);
    const kind = both ? noteKind : data.videoId ? "video" : "image";
    if (both && !kind) throw invalid("请选择图文或视频后再定稿");
    const previous = await tx.finalization.findUnique({ where: { draftId_revision: { draftId: draft.id, revision } } });
    if (previous && (!noteKind || finalView(previous).noteKind === noteKind)) return { snapshot: previous, revision: fresh.revision, created: false };
    if (fresh.revision !== revision) {
      const repeat = both && data.publishKind === kind && fresh.revision === revision + 1
        ? await tx.finalization.findUnique({ where: { draftId_revision: { draftId: draft.id, revision: fresh.revision } } }) : null;
      if (repeat && finalView(repeat).noteKind === kind) return { snapshot: repeat, revision: fresh.revision, created: false };
      throw conflict();
    }
    if (checks(data).errors.length) throw invalid("请填写标题和正文");
    let target = revision;
    if (both && data.publishKind !== kind) {
      const saved = await tx.draft.updateMany({ where: { id: draft.id, revision, deletedAt: null }, data: {
        revision: { increment: 1 }, data: { ...data, publishKind: kind },
      } });
      if (!saved.count) throw conflict();
      target++;
    }
    const snapshot = await tx.finalization.upsert({
      where: { draftId_revision: { draftId: draft.id, revision: target } }, update: {},
      create: { draftId: draft.id, ownerId: draft.ownerId, revision: target, title: data.title.trim(), body: data.body.trim(),
        tags: data.tags, coverId: data.coverId, videoId: kind === "video" ? data.videoId : null,
        imageIds: kind === "image" ? data.imageIds : [] },
    });
    return { snapshot, revision: target, created: true };
  });
  return reply.code(output.created ? 201 : 200).send(finalView(output.snapshot));
});
api.get(`${prefix}/finalizations`, async (req) => {
  publisher(req);
  const { cursor, limit } = z.object({
    cursor: z.string().regex(/^\d{1,18}$/).optional(), limit: z.coerce.number().int().min(1).max(100).default(30),
  }).parse(req.query);
  const items = await db.finalization.findMany({
    where: cursor ? { position: { gt: BigInt(cursor) } } : undefined,
    orderBy: { position: "asc" }, take: limit + 1,
  });
  const page = items.slice(0, limit);
  return {
    items: page.map(finalView), hasMore: items.length > limit,
    nextCursor: page.length ? String(page.at(-1)!.position) : cursor ?? null,
  };
});
api.get(`${prefix}/finalizations/:id`, async (req) => {
  publisher(req);
  const final = await db.finalization.findUnique({ where: { id: pathId(req) } });
  if (!final) throw missing();
  return finalView(final);
});
api.get(`${prefix}/finalizations/:id/cover`, async (req, reply) => {
  publisher(req);
  const final = await db.finalization.findUnique({ where: { id: pathId(req) }, include: { cover: true } });
  if (!final?.cover) throw missing();
  return sendMedia(reply, final.cover, req.headers.range);
});
api.get(`${prefix}/finalizations/:id/video`, async (req, reply) => {
  publisher(req);
  const final = await db.finalization.findUnique({ where: { id: pathId(req) }, include: { video: true } });
  if (!final?.video) throw missing();
  return sendMedia(reply, final.video, req.headers.range);
});
api.get(`${prefix}/finalizations/:id/images/:imageId`, async (req, reply) => {
  publisher(req);
  const { id, imageId } = idSchema.extend({ imageId: z.uuid() }).parse(req.params);
  const final = await db.finalization.findUnique({ where: { id } });
  if (!final?.imageIds.includes(imageId)) throw missing();
  const image = await db.media.findFirst({ where: { id: imageId, draftId: final.draftId, mime: { startsWith: "image/" } } });
  if (!image) throw missing();
  return sendMedia(reply, image, req.headers.range);
});
const draftSummary = { select: { name: true, deletedAt: true } } as const;
function publishView(item: Finalization & { draft: { name: string | null; deletedAt: Date | null } }) {
  const base = `/api${prefix}/my/finalizations/${item.id}`;
  return {
    ...finalView(item),
    createdAt: item.finalizedAt.toISOString(), publishedAt: item.publishedAt,
    draftName: item.draft.name, draftDeleted: Boolean(item.draft.deletedAt),
    coverUrl: item.coverId ? `${base}/cover` : null,
    videoUrl: item.videoId ? `${base}/video` : null,
    imageUrls: item.imageIds.map(id => `${base}/images/${id}`),
    previewUrls: orderedImages(item).map(id => id === item.coverId ? `${base}/cover` : `${base}/images/${id}`),
  };
}

api.get(`${prefix}/my/finalizations`, async (req) => {
  const ownerId = await owner(req);
  const { page, limit, q, status } = z.object({
    page: z.coerce.number().int().min(1).max(1000000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    q: z.string().trim().max(200).default(""),
    status: z.enum(["all", "pending", "published"]).default("all"),
  }).parse(req.query);
  const search = q ? Prisma.sql`AND (
    strpos(lower(f.title), lower(${q})) > 0 OR strpos(lower(f.body), lower(${q})) > 0
    OR strpos(lower(d.name), lower(${q})) > 0
    OR EXISTS (SELECT 1 FROM unnest(f.tags) tag WHERE strpos(lower(tag), lower(${q})) > 0)
  )` : Prisma.empty;
  const scope = Prisma.sql`FROM "Finalization" f JOIN "Draft" d ON d.id=f."draftId"
    WHERE f."ownerId"=${ownerId} AND d."ownerId"=${ownerId} ${search}`;
  const filter = status === "all" ? Prisma.empty : status === "pending"
    ? Prisma.sql`AND f."publishedAt" IS NULL` : Prisma.sql`AND f."publishedAt" IS NOT NULL`;
  return db.$transaction(async tx => {
    const [counts] = await tx.$queryRaw<{ total: number; published: number }[]>`
      SELECT count(*)::int AS total, count(f."publishedAt")::int AS published ${scope}`;
    const stats = { ...counts, pending: counts.total - counts.published };
    const ids = await tx.$queryRaw<{ id: string }[]>`SELECT f.id ${scope} ${filter}
      ORDER BY f."finalizedAt" DESC, f.position DESC LIMIT ${limit} OFFSET ${(page - 1) * limit}`;
    const items = await tx.finalization.findMany({
      where: { ownerId, id: { in: ids.map(row => row.id) } }, include: { draft: draftSummary },
      orderBy: [{ finalizedAt: "desc" }, { position: "desc" }],
    });
    return { items: items.map(publishView), stats, total: status === "all" ? stats.total : stats[status] };
  }, { isolationLevel: "RepeatableRead" });
});

api.get(`${prefix}/my/finalizations/:id`, async req => {
  const item = await db.finalization.findFirst({
    where: { ownerId: await owner(req), id: pathId(req) }, include: { draft: draftSummary },
  });
  if (!item) throw missing();
  return publishView(item);
});

api.patch(`${prefix}/my/finalizations/:id/publication`, async req => {
  const { published } = z.object({ published: z.boolean() }).parse(req.body);
  const ownerId = await owner(req);
  const finalizationId = pathId(req);
  const now = new Date();
  if (published) {
    await cancelActiveHandoffRemoteIfNeeded(ownerId, finalizationId, now);
  }
  return db.$transaction(async (tx) => {
    const [item] = await tx.finalization.updateManyAndReturn({
      where: { ownerId, id: finalizationId },
      data: { publishedAt: published ? now : null, publicationUpdatedAt: now },
      select: { publishedAt: true },
    });
    if (!item) throw missing();
    if (published) {
      await cancelActiveHandoffForFinalization(tx, finalizationId, now);
    }
    return item;
  });
});

api.post(`${prefix}/my/finalizations/import-publication`, async req => {
  const ownerId = await owner(req);
  const entries = z.array(z.object({ id: z.uuid(), at: z.iso.datetime() })).max(100).parse(req.body);
  const owned = await db.finalization.findMany({
    where: { ownerId, id: { in: entries.map(e => e.id) } }, select: { id: true },
  });
  // A null publicationUpdatedAt means no account-level decision has ever been made.
  const ids = new Set(owned.map(row => row.id));
  await db.$transaction(entries.filter(e => ids.has(e.id)).map(e => db.finalization.updateMany({
    where: { ownerId, id: e.id, publicationUpdatedAt: null },
    data: { publishedAt: new Date(e.at), publicationUpdatedAt: new Date() },
  })));
  return { handled: [...ids] };
});

api.get(`${prefix}/my/finalizations/:id/package`, async (req, reply) => {
  const item = await db.finalization.findFirst({ where: { ownerId: await owner(req), id: pathId(req) } });
  if (!item) throw missing();
  const { filename, bytes } = await publishPackage(item);
  return reply.type("application/zip").header("Cache-Control", "private, no-store")
    .header("Content-Disposition", `attachment; filename="note.zip"; filename*=UTF-8''${encodeURIComponent(filename).replace(/'/g, "%27")}`)
    .send(bytes);
});

api.get(`${prefix}/my/finalizations/:id/cover`, async (req, reply) => {
  const ownerId = await owner(req);
  const final = await db.finalization.findFirst({ where: { id: pathId(req), ownerId }, include: { cover: true } });
  if (!final?.cover) throw missing();
  return sendMedia(reply, final.cover, req.headers.range);
});
api.get(`${prefix}/my/finalizations/:id/video`, async (req, reply) => {
  const ownerId = await owner(req);
  const final = await db.finalization.findFirst({ where: { id: pathId(req), ownerId }, include: { video: true } });
  if (!final?.video) throw missing();
  return sendMedia(reply, final.video, req.headers.range);
});
api.get(`${prefix}/my/finalizations/:id/images/:imageId`, async (req, reply) => {
  const ownerId = await owner(req);
  const { id, imageId } = idSchema.extend({ imageId: z.uuid() }).parse(req.params);
  const final = await db.finalization.findFirst({ where: { id, ownerId } });
  if (!final?.imageIds.includes(imageId)) throw missing();
  const image = await db.media.findFirst({ where: { id: imageId, draftId: final.draftId, mime: { startsWith: "image/" } } });
  if (!image) throw missing();
  return sendMedia(reply, image, req.headers.range);
});
api.delete(`${prefix}/my/finalizations/:id`, async (req, reply) => {
  const ownerId = await owner(req);
  const id = pathId(req);
  const removed = await db.finalization.deleteMany({ where: { id, ownerId } });
  if (!removed.count) throw missing();
  return reply.code(200).send({ deleted: true, id });
});
await api.listen({ port: env.port, host: env.host });
for (const event of ["SIGINT", "SIGTERM"] as const) {
  process.once(event, async () => {
    await api.close();
    await db.$disconnect();
  });
}
