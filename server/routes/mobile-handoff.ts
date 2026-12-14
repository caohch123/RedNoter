import type { Prisma } from "@prisma/client";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { db, env } from "../config.js";
import { ApiError, missing, sendMedia } from "../http-helpers.js";
import { mediaBytes } from "../media.js";
import {
  buildFinalizationSnapshotWithFiles,
  buildMiniappSchemeUrl,
  computeNextTransition,
  effectiveHandoffState,
  equalSecret,
  evaluateMobilePublishAvailability,
  exposeHandoffSession,
  getEffectiveMobilePublishConfig,
  HANDOFF_TTL_MS,
  isActiveHandoff,
  isValidPublicHttpsOrigin,
  MINIAPP_ID_RE,
  randomToken32,
  SAFE_ID_RE,
  sha256Hex,
  signMediaKey,
  TICKET_RE,
  type HandoffEvent,
  type HandoffSnapshot,
} from "../mobile-handoff.js";
import {
  cancelRelaySession,
  getRelaySession,
  getRelayStatus,
  uploadSessionToHandoffCloud,
} from "../handoff-cloud-client.js";

type Deps = {
  owner(req: FastifyRequest): Promise<string>;
  requireAdmin(req: FastifyRequest): Promise<string>;
};

const adminConfigInputSchema = z.object({
  appId: z.string().trim().max(40)
    .refine((value) => value === "" || MINIAPP_ID_RE.test(value), "小程序 AppID 须为 24 位字母或数字"),
  launchEnvironment: z.enum(["release", "trial"]),
  publicUrl: z.string().trim().max(300)
    .transform((value) => value.replace(/\/$/, ""))
    .refine((value) => value === "" || isValidPublicHttpsOrigin(value), "公网交接地址须为合法 HTTPS 域名，且禁止使用 localhost 或私网 IP"),
});

function setHandoffSecurityHeaders(reply: FastifyReply) {
  reply
    .header("Cache-Control", "no-store")
    .header("Referrer-Policy", "no-referrer")
    .header("X-Content-Type-Options", "nosniff");
}

function bearerToken(req: FastifyRequest): string {
  const header = req.headers.authorization ?? "";
  return header.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : "";
}

async function resolveOwnedFinalization(req: FastifyRequest, ownerFn: Deps["owner"]) {
  const ownerId = await ownerFn(req);
  const { id } = z.object({ id: z.uuid() }).parse(req.params);
  const final = await db.finalization.findFirst({ where: { id, ownerId } });
  if (!final) throw missing("没有找到该定稿记录");
  return { ownerId, final };
}

export function registerMobileHandoffRoutes(app: FastifyInstance, { owner, requireAdmin }: Deps) {
  const prefix = "/v1/creation";

  // 运营后台全局配置：查看与保存小红书小程序 AppID、运行环境与公网 HTTPS 交接地址
  app.get(`${prefix}/admin/mobile-publish`, async (req) => {
    await requireAdmin(req);
    const effective = await getEffectiveMobilePublishConfig();
    const availability = evaluateMobilePublishAvailability(effective);
    return {
      ...effective,
      available: availability.available,
      reason: availability.reason,
    };
  });

  app.put(`${prefix}/admin/mobile-publish`, async (req) => {
    const adminId = await requireAdmin(req);
    const input = adminConfigInputSchema.parse(req.body);
    await db.mobilePublishConfig.upsert({
      where: { id: "default" },
      create: {
        id: "default",
        appId: input.appId,
        launchEnvironment: input.launchEnvironment,
        publicUrl: input.publicUrl,
        updatedBy: adminId,
      },
      update: {
        appId: input.appId,
        launchEnvironment: input.launchEnvironment,
        publicUrl: input.publicUrl,
        updatedBy: adminId,
      },
    });
    const effective = await getEffectiveMobilePublishConfig();
    const availability = evaluateMobilePublishAvailability(effective);
    return {
      ...effective,
      available: availability.available,
      reason: availability.reason,
    };
  });

  // 创作者端可用性检查（不返回敏感 AppID/密钥或私密配置）
  app.get(`${prefix}/mobile-handoff/availability`, async (req) => {
    await owner(req);
    const effective = await getEffectiveMobilePublishConfig();
    return evaluateMobilePublishAvailability(effective);
  });

  // 读取定稿对应的手机交接状态；不存在时返回 { session: null } 避免前端触发无谓 404
  app.get(`${prefix}/my/finalizations/:id/mobile-handoff`, async (req) => {
    const { final } = await resolveOwnedFinalization(req, owner);
    const row = await db.mobileHandoff.findUnique({ where: { finalizationId: final.id } });
    if (!row) return { session: null };
    const cfg = await getEffectiveMobilePublishConfig();
    const now = new Date();
    const relay = getRelayStatus();
    if (relay.enabled && isActiveHandoff(row, now)) {
      const remote = await getRelaySession(row.id);
      const events = Array.isArray(remote.events) ? remote.events : row.events;
      const synced = await db.mobileHandoff.update({
        where: { id: row.id },
        data: {
          state: remote.state,
          events: events as Prisma.InputJsonValue,
          expiresAt: new Date(remote.expires_at),
        },
      });
      return { session: exposeHandoffSession(synced, cfg.publicUrl, env.handoffSigningKey, now) };
    }
    if (effectiveHandoffState(row, now) === "expired" && row.state !== "expired") {
      const events = Array.isArray(row.events) ? [...(row.events as HandoffEvent[]), { state: "expired" as const, at: row.expiresAt.toISOString() }] : [];
      const updated = await db.mobileHandoff.update({
        where: { id: row.id },
        data: { state: "expired", events: events as Prisma.InputJsonValue },
      });
      return { session: exposeHandoffSession(updated, cfg.publicUrl, env.handoffSigningKey, now) };
    }
    return { session: exposeHandoffSession(row, cfg.publicUrl, env.handoffSigningKey, now) };
  });

  // 冻结快照并创建 10 分钟一次性扫码交接票据（开启中继时同步上传至 ECS handoff-cloud）
  app.post(`${prefix}/my/finalizations/:id/mobile-handoff`, async (req, reply) => {
    const { ownerId, final } = await resolveOwnedFinalization(req, owner);
    const { requestId } = z.object({
      requestId: z.string().regex(TICKET_RE, "手机发布请求标识无效，请重试"),
    }).parse(req.body);

    const cfg = await getEffectiveMobilePublishConfig();
    const now = new Date();
    const existing = await db.mobileHandoff.findUnique({ where: { finalizationId: final.id } });
    if (existing && (existing.requestId === requestId || isActiveHandoff(existing, now))) {
      return reply.code(200).send({
        session: exposeHandoffSession(existing, cfg.publicUrl, env.handoffSigningKey, now),
      });
    }

    const availability = evaluateMobilePublishAvailability(cfg);
    if (!availability.available) {
      throw new ApiError(503, "MOBILE_PUBLISH_UNCONFIGURED", availability.reason);
    }

    const { snapshot, files } = await buildFinalizationSnapshotWithFiles(final);
    const requestedExpiresAt = new Date(now.getTime() + HANDOFF_TTL_MS);
    const relay = getRelayStatus();

    let sessionId: string;
    let ticket: string;
    let launchPath: string;
    let state: string;
    let expiresAt: Date;
    let initialEvents: HandoffEvent[];

    if (relay.enabled) {
      const uploaded = await uploadSessionToHandoffCloud({
        snapshot,
        expiresAt: requestedExpiresAt,
        files,
      });
      sessionId = uploaded.session.id;
      ticket = uploaded.ticket;
      launchPath = uploaded.launchPath;
      state = uploaded.session.state;
      expiresAt = new Date(uploaded.session.expires_at);
      initialEvents = uploaded.events;
    } else {
      sessionId = randomToken32();
      ticket = randomToken32();
      launchPath = `pages/publish/index?scene=${ticket}`;
      state = "created";
      expiresAt = requestedExpiresAt;
      initialEvents = [{ state: "created", at: now.toISOString() }];
    }

    const saved = await db.mobileHandoff.upsert({
      where: { finalizationId: final.id },
      create: {
        id: sessionId,
        finalizationId: final.id,
        ownerId,
        requestId,
        state,
        ticketHash: sha256Hex(ticket),
        receiverHash: null,
        snapshot: snapshot as Prisma.InputJsonValue,
        events: initialEvents as Prisma.InputJsonValue,
        expiresAt,
      },
      update: {
        id: sessionId,
        ownerId,
        requestId,
        state,
        ticketHash: sha256Hex(ticket),
        receiverHash: null,
        snapshot: snapshot as Prisma.InputJsonValue,
        events: initialEvents as Prisma.InputJsonValue,
        expiresAt,
      },
    });

    const miniappSchemeUrl = buildMiniappSchemeUrl({
      state: saved.state,
      ticket,
      expiresAt: saved.expiresAt,
      appId: cfg.appId,
      launchEnvironment: cfg.launchEnvironment,
      publicUrl: cfg.publicUrl,
      now,
    });
    if (!miniappSchemeUrl) {
      if (relay.enabled) {
        await cancelRelaySession(saved.id).catch(() => undefined);
      }
      throw new ApiError(503, "MOBILE_PUBLISH_UNCONFIGURED", "小程序二维码协议生成失败，请核对后台小程序配置");
    }

    return reply.code(201).send({
      session: exposeHandoffSession(saved, cfg.publicUrl, env.handoffSigningKey, now),
      ticket,
      launchPath,
      miniappSchemeUrl,
    });
  });

  // 桌面端主动撤销当前二维码
  app.post(`${prefix}/my/finalizations/:id/mobile-handoff/cancel`, async (req) => {
    const { final } = await resolveOwnedFinalization(req, owner);
    const row = await db.mobileHandoff.findUnique({ where: { finalizationId: final.id } });
    if (!row) throw missing("尚未创建手机扫码交接");
    const cfg = await getEffectiveMobilePublishConfig();
    const now = new Date();
    if (effectiveHandoffState(row, now) === "expired") {
      return { session: exposeHandoffSession(row, cfg.publicUrl, env.handoffSigningKey, now) };
    }
    const relay = getRelayStatus();
    if (relay.enabled && isActiveHandoff(row, now)) {
      const remote = await cancelRelaySession(row.id);
      const events = Array.isArray(remote.events) ? remote.events : row.events;
      const updated = await db.mobileHandoff.update({
        where: { id: row.id },
        data: { state: remote.state, events: events as Prisma.InputJsonValue },
      });
      return { session: exposeHandoffSession(updated, cfg.publicUrl, env.handoffSigningKey, now) };
    }
    const next = computeNextTransition(row, "cancelled", now);
    const updated = next.changed
      ? await db.mobileHandoff.update({
        where: { id: row.id },
        data: { state: next.state, events: next.events as Prisma.InputJsonValue },
      })
      : row;
    return { session: exposeHandoffSession(updated, cfg.publicUrl, env.handoffSigningKey, now) };
  });

  // ---------- 手机端 / 小程序交接接收接口 ----------

  app.post("/v1/handoff/open", async (req, reply) => {
    setHandoffSecurityHeaders(reply);
    const { ticket } = z.object({
      ticket: z.string().regex(TICKET_RE, "二维码票据格式无效"),
    }).parse(req.body);

    const row = await db.mobileHandoff.findFirst({
      where: { ticketHash: sha256Hex(ticket) },
    });
    if (!row) {
      throw new ApiError(404, "HANDOFF_TICKET_NOT_FOUND", "二维码票据无效或不存在");
    }
    const now = new Date();
    const currentState = effectiveHandoffState(row, now);
    if (currentState === "expired" || currentState === "cancelled") {
      throw new ApiError(410, "HANDOFF_EXPIRED", "当前二维码已过期或已撤销，请在桌面端重新生成");
    }
    if (row.receiverHash) {
      throw new ApiError(409, "HANDOFF_ALREADY_OPENED", "该一次性二维码已被其他设备领取");
    }

    const receiverToken = randomToken32();
    const next = computeNextTransition(row, "scanned", now);
    const updated = await db.mobileHandoff.update({
      where: { id: row.id },
      data: {
        receiverHash: sha256Hex(receiverToken),
        state: next.state,
        events: next.events as Prisma.InputJsonValue,
      },
    });
    const cfg = await getEffectiveMobilePublishConfig();
    return {
      envelope: exposeHandoffSession(updated, cfg.publicUrl, env.handoffSigningKey, now),
      receiver_token: receiverToken,
    };
  });

  async function requireReceiverSession(req: FastifyRequest) {
    const token = bearerToken(req);
    if (!TICKET_RE.test(token)) {
      throw new ApiError(401, "HANDOFF_UNAUTHORIZED", "缺少或无效的交接设备凭据");
    }
    const row = await db.mobileHandoff.findFirst({
      where: { receiverHash: sha256Hex(token) },
    });
    if (!row) {
      throw new ApiError(401, "HANDOFF_UNAUTHORIZED", "交接设备凭据无效");
    }
    const now = new Date();
    const currentState = effectiveHandoffState(row, now);
    if (currentState === "expired" || currentState === "cancelled") {
      throw new ApiError(410, "HANDOFF_EXPIRED", "交接会话已过期或已撤销");
    }
    return { row, now };
  }

  app.get("/v1/handoff/session", async (req, reply) => {
    setHandoffSecurityHeaders(reply);
    const { row, now } = await requireReceiverSession(req);
    const cfg = await getEffectiveMobilePublishConfig();
    return { envelope: exposeHandoffSession(row, cfg.publicUrl, env.handoffSigningKey, now) };
  });

  for (const [routePath, targetState] of [
    ["/v1/handoff/claim", "claimed"],
    ["/v1/handoff/editor", "editor_opened"],
    ["/v1/handoff/cancel", "cancelled"],
  ] as const) {
    app.post(routePath, async (req, reply) => {
      setHandoffSecurityHeaders(reply);
      const { row, now } = await requireReceiverSession(req);
      const next = computeNextTransition(row, targetState, now);
      const updated = next.changed
        ? await db.mobileHandoff.update({
          where: { id: row.id },
          data: { state: next.state, events: next.events as Prisma.InputJsonValue },
        })
        : row;
      const cfg = await getEffectiveMobilePublishConfig();
      return { envelope: exposeHandoffSession(updated, cfg.publicUrl, env.handoffSigningKey, now) };
    });
  }

  app.get("/v1/handoff/media/:sessionId/:assetId", async (req, reply) => {
    setHandoffSecurityHeaders(reply);
    const { sessionId, assetId } = z.object({
      sessionId: z.string().regex(SAFE_ID_RE),
      assetId: z.string().regex(SAFE_ID_RE),
    }).parse(req.params);
    const { key } = z.object({ key: z.string().min(1).max(200) }).parse(req.query);

    const row = await db.mobileHandoff.findUnique({ where: { id: sessionId } });
    if (!row || !isActiveHandoff(row)) {
      throw new ApiError(410, "HANDOFF_EXPIRED", "交接会话不存在、已过期或已撤销");
    }
    const snapshot = row.snapshot as HandoffSnapshot;
    const expectedKey = env.handoffSigningKey
      ? signMediaKey(env.handoffSigningKey, row.id, assetId, row.expiresAt.toISOString(), snapshot.fingerprint)
      : "";
    if (!expectedKey || !equalSecret(key, expectedKey)) {
      throw new ApiError(401, "HANDOFF_MEDIA_UNAUTHORIZED", "媒体签名凭据无效");
    }
    const item = snapshot.media?.find((entry) => entry.assetId === assetId);
    if (!item) {
      throw missing("交接快照中不存在该媒体资源");
    }
    const final = await db.finalization.findUnique({ where: { id: row.finalizationId }, select: { draftId: true } });
    const mediaRow = final
      ? await db.media.findFirst({ where: { id: assetId, draftId: final.draftId } })
      : null;
    if (!mediaRow) {
      throw new ApiError(410, "HANDOFF_MEDIA_MISSING", "原媒体资源已不可用");
    }
    const bytes = await mediaBytes(mediaRow.objectKey).catch(() => null);
    if (!bytes || bytes.length !== item.size || sha256Hex(bytes).toLowerCase() !== item.sha256.toLowerCase()) {
      throw new ApiError(410, "HANDOFF_MEDIA_TAMPERED", "媒体完整性校验失败");
    }
    return sendMedia(reply, mediaRow, req.headers.range);
  });
}
