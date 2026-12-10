import { createHash, randomBytes } from "node:crypto";
import type { Prisma } from "@prisma/client";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { db } from "./config.js";

export async function recordAudit(tx: Prisma.TransactionClient, data: {
  actorId: string; action: string; targetType: string; targetId: string; details?: Record<string, string | number | boolean | null>;
}) {
  if (!z.uuid().safeParse(data.actorId).success) return;
  const { details, ...event } = data;
  await tx.operationAuditEvent.create({ data: { ...event, ...(details ? { details } : {}) } });
}

export async function recordUsage(tx: Prisma.TransactionClient, data: {
  ownerId: string; sourceType: string; sourceId: string; kind: string; credits: number;
  inputTokens?: number; outputTokens?: number; provider?: string;
}) {
  await tx.operationUsageEvent.upsert({
    where: { sourceType_sourceId: { sourceType: data.sourceType, sourceId: data.sourceId } }, create: data, update: {},
  });
}

const dayMs = 86_400_000;
const shanghaiOffset = 8 * 60 * 60 * 1000;
function dateWindow(query: unknown) {
  const { days } = z.object({ days: z.coerce.number().int().min(1).max(90).default(7) }).parse(query);
  const midnight = Math.floor((Date.now() + shanghaiOffset) / dayMs) * dayMs - shanghaiOffset;
  return { days, since: new Date(midnight - (days - 1) * dayMs) };
}

export function registerOperationsRoutes(api: FastifyInstance, deps: { requireAdmin: (req: FastifyRequest) => Promise<{ id: string }> }) {
  api.post("/v1/creation/site/page-views", async (req, reply) => {
    const { id } = z.object({ id: z.uuid() }).parse(req.body);
    const existing = req.headers.cookie?.match(/(?:^|;\s*)zx_visitor=([A-Za-z0-9_-]{32})(?:;|$)/)?.[1];
    const visitor = existing ?? randomBytes(24).toString("base64url");
    if (!existing) reply.header("Set-Cookie", `zx_visitor=${visitor}; Path=/; HttpOnly; SameSite=Lax; Max-Age=7776000${process.env.SESSION_COOKIE_SECURE === "true" ? "; Secure" : ""}`);
    await db.visitorPageView.createMany({ data: { id, visitorHash: createHash("sha256").update(visitor).digest("hex") }, skipDuplicates: true });
    return reply.code(204).send();
  });

  api.get("/v1/operations/visitors", async (req) => {
    await deps.requireAdmin(req);
    const { since } = dateWindow(req.query);
    const [daily, totals, first] = await Promise.all([
      db.$queryRaw<{ date: string; pv: number; uv: number }[]>`
        SELECT to_char("createdAt" + interval '8 hours', 'YYYY-MM-DD') AS date,
          count(*)::int AS pv, count(DISTINCT "visitorHash")::int AS uv
        FROM "VisitorPageView" WHERE "createdAt" >= ${since}
        GROUP BY 1 ORDER BY 1`,
      db.$queryRaw<{ pv: number; uv: number }[]>`
        SELECT count(*)::int AS pv, count(DISTINCT "visitorHash")::int AS uv
        FROM "VisitorPageView" WHERE "createdAt" >= ${since}`,
      db.visitorPageView.findFirst({ orderBy: { createdAt: "asc" }, select: { createdAt: true } }),
    ]);
    return { ...totals[0], items: daily, since, collectionStartedAt: first?.createdAt ?? null };
  });

  api.get("/v1/operations/usage", async (req) => {
    await deps.requireAdmin(req);
    const { since } = dateWindow(req.query);
    const [groups, first] = await Promise.all([
      db.operationUsageEvent.groupBy({
        by: ["kind"], where: { createdAt: { gte: since } },
        _count: { _all: true }, _sum: { credits: true, inputTokens: true, outputTokens: true },
      }),
      db.operationUsageEvent.findFirst({ orderBy: { createdAt: "asc" }, select: { createdAt: true } }),
    ]);
    return { since, collectionStartedAt: first?.createdAt ?? null, items: groups.map((row) => ({
      kind: row.kind, count: row._count._all, credits: row._sum.credits ?? 0, inputTokens: row._sum.inputTokens, outputTokens: row._sum.outputTokens,
    })) };
  });

  api.get("/v1/operations/audit", async (req) => {
    await deps.requireAdmin(req);
    const { since } = dateWindow(req.query);
    const { cursor, action, actorId } = z.object({
      cursor: z.uuid().optional(), action: z.string().max(80).optional(), actorId: z.uuid().optional(),
    }).parse(req.query);
    const rows = await db.operationAuditEvent.findMany({
      where: { action, actorId, createdAt: { gte: since } }, orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 51, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    const actors = await db.account.findMany({ where: { id: { in: [...new Set(rows.map((row) => row.actorId))] } }, select: { id: true, username: true } });
    const names = new Map(actors.map((actor) => [actor.id, actor.username]));
    return { items: rows.slice(0, 50).map((row) => ({ ...row, actorName: names.get(row.actorId) ?? null })),
      nextCursor: rows.length > 50 ? rows[49]!.id : null };
  });
}
