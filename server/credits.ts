import type { Prisma } from "@prisma/client";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { db } from "./config.js";
import { ApiError, missing } from "./http-helpers.js";
import { recordAudit, recordUsage } from "./operations.js";

const rates = { text: 1, image: 3, video: 10 } as const;
const trial = 100;
type CreditKind = keyof typeof rates;
type CreditSource = { sourceType: "run" | "pi"; sourceId: string };
type Telemetry = { inputTokens?: number; outputTokens?: number; provider?: string };
const holdId = ({ sourceType, sourceId }: CreditSource) => `${sourceType}:${sourceId}`;

export async function ensureCreditWallet(tx: Prisma.TransactionClient, ownerId: string) {
  const inserted = await tx.$executeRaw`
    INSERT INTO "CreditWallet" ("ownerId", "balance", "reserved", "updatedAt")
    VALUES (${ownerId}, ${trial}, 0, NOW())
    ON CONFLICT ("ownerId") DO NOTHING`;
  if (inserted) {
    await tx.creditEntry.create({
      data: { id: `trial:${ownerId}`, ownerId, kind: "grant", amount: trial, reason: "试用额度" },
    });
  }
}

async function lockWallet(tx: Prisma.TransactionClient, ownerId: string) {
  await ensureCreditWallet(tx, ownerId);
  await tx.$queryRaw`SELECT "ownerId" FROM "CreditWallet" WHERE "ownerId" = ${ownerId} FOR UPDATE`;
  return tx.creditWallet.findUniqueOrThrow({ where: { ownerId } });
}

async function isLocalAccount(tx: Prisma.TransactionClient, ownerId: string) {
  // Explicit external identity adapters support integrations which own their own quotas.
  if (!process.env.ACCOUNT_ME_URL?.trim()) return true;
  if (!z.uuid().safeParse(ownerId).success) return false;
  return Boolean(await tx.account.findUnique({ where: { id: ownerId }, select: { id: true } }));
}

export async function reserveCredits(
  tx: Prisma.TransactionClient,
  input: CreditSource & { ownerId: string; kind: CreditKind; allowReopen?: boolean },
) {
  if (!await isLocalAccount(tx, input.ownerId)) return;
  const wallet = await lockWallet(tx, input.ownerId);
  const id = holdId(input);
  const previous = await tx.creditHold.findUnique({ where: { id } });
  if (previous) {
    if (previous.ownerId !== input.ownerId) throw new ApiError(409, "REQUEST_ID_CONFLICT", "请求编号已被使用");
    if (previous.state !== "released" || !input.allowReopen) return;
  }
  const amount = previous?.amount ?? rates[input.kind];
  if (wallet.balance - wallet.reserved < amount) {
    throw new ApiError(402, "INSUFFICIENT_CREDITS", `本次需要 ${amount} 积分，当前可用 ${wallet.balance - wallet.reserved} 积分`);
  }
  if (previous) {
    await tx.creditHold.update({ where: { id }, data: { state: "reserved" } });
  } else {
    await tx.creditHold.create({
      data: { id, ownerId: input.ownerId, sourceType: input.sourceType, sourceId: input.sourceId, kind: input.kind, amount },
    });
  }
  await tx.creditWallet.update({ where: { ownerId: input.ownerId }, data: { reserved: { increment: amount } } });
}

export async function settleCredits(tx: Prisma.TransactionClient, input: CreditSource & Telemetry & { success: boolean }) {
  const id = holdId(input);
  const previous = await tx.creditHold.findUnique({ where: { id } });
  if (!previous) return;
  await lockWallet(tx, previous.ownerId);
  const hold = await tx.creditHold.findUniqueOrThrow({ where: { id } });
  if (hold.state !== "reserved") {
    if (hold.state === "captured" && input.success && (input.inputTokens !== undefined || input.outputTokens !== undefined || input.provider)) {
      await tx.operationUsageEvent.updateMany({
        where: { sourceType: hold.sourceType, sourceId: hold.sourceId },
        data: { inputTokens: input.inputTokens, outputTokens: input.outputTokens, provider: input.provider },
      });
    }
    return;
  }
  await tx.creditHold.update({ where: { id }, data: { state: input.success ? "captured" : "released" } });
  await tx.creditWallet.update({
    where: { ownerId: hold.ownerId },
    data: { reserved: { decrement: hold.amount }, ...(input.success ? { balance: { decrement: hold.amount } } : {}) },
  });
  if (!input.success) return;
  await tx.creditEntry.create({
    data: {
      id: `capture:${id}`, ownerId: hold.ownerId, kind: "usage", amount: -hold.amount,
      reason: { text: "AI 文本", image: "AI 图片", video: "AI 视频" }[hold.kind as CreditKind],
      sourceType: hold.sourceType, sourceId: hold.sourceId,
    },
  });
  await recordUsage(tx, {
    ownerId: hold.ownerId, kind: hold.kind as CreditKind, credits: hold.amount, sourceType: hold.sourceType, sourceId: hold.sourceId,
    inputTokens: input.inputTokens ?? hold.inputTokens ?? undefined,
    outputTokens: input.outputTokens ?? hold.outputTokens ?? undefined,
    provider: input.provider ?? hold.provider ?? undefined,
  });
}

export async function settleRunCredits(tx: Prisma.TransactionClient, runId: string, success: boolean, usage?: Telemetry) {
  await settleCredits(tx, { sourceType: "run", sourceId: runId, success, ...usage });
}

export async function releaseDraftCredits(tx: Prisma.TransactionClient, draftId: string) {
  const holds = await tx.$queryRaw<CreditSource[]>`
    SELECT "sourceType", "sourceId" FROM "CreditHold" WHERE state = 'reserved' AND (
      ("sourceType" = 'run' AND EXISTS(SELECT 1 FROM "Run" WHERE "draftId" = ${draftId}::uuid AND id::text = "sourceId"))
      OR ("sourceType" = 'pi' AND EXISTS(SELECT 1 FROM "PiRequest" WHERE "draftId" = ${draftId}::uuid AND id::text = "sourceId"))
    )`;
  for (const hold of holds) await settleCredits(tx, { ...hold, success: false });
}

function viewWallet(wallet: { balance: number; reserved: number }) {
  return { balance: wallet.balance, reserved: wallet.reserved, available: wallet.balance - wallet.reserved };
}

async function readWallet(ownerId: string, before?: string) {
  return db.$transaction(async (tx) => {
    await ensureCreditWallet(tx, ownerId);
    const wallet = await tx.creditWallet.findUniqueOrThrow({ where: { ownerId } });
    const entries = await tx.creditEntry.findMany({
      where: { ownerId }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 51,
      ...(before ? { cursor: { id: before }, skip: 1 } : {}),
      select: { id: true, kind: true, amount: true, reason: true, createdAt: true, sourceType: true, sourceId: true },
    });
    return { ...viewWallet(wallet), rates, entries: entries.slice(0, 50), nextCursor: entries.length > 50 ? entries[49]!.id : null };
  });
}

export function registerCreditRoutes(api: FastifyInstance, deps: {
  owner: (req: FastifyRequest) => Promise<string>;
  requireAdmin: (req: FastifyRequest) => Promise<{ id: string }>;
}) {
  api.get("/v1/creation/credits", async (req) => {
    const ownerId = await deps.owner(req);
    const { cursor } = z.object({ cursor: z.string().max(120).optional() }).parse(req.query);
    if (cursor && !await db.creditEntry.findFirst({ where: { id: cursor, ownerId }, select: { id: true } })) {
      throw missing("未找到该积分记录");
    }
    return readWallet(ownerId, cursor);
  });

  api.get("/v1/operations/credits", async (req) => {
    await deps.requireAdmin(req);
    const query = z.object({ userId: z.uuid().optional(), cursor: z.string().max(120).optional(), q: z.string().trim().max(100).optional() }).parse(req.query);
    if (query.userId) {
      const user = await db.account.findUnique({ where: { id: query.userId }, select: { id: true, username: true } });
      if (!user) throw missing("未找到该账号");
      if (query.cursor && !await db.creditEntry.findFirst({ where: { id: query.cursor, ownerId: user.id }, select: { id: true } })) {
        throw missing("未找到该积分记录");
      }
      return { userId: user.id, username: user.username, ...await readWallet(user.id, query.cursor) };
    }
    const cursor = query.cursor === undefined ? undefined : z.uuid().parse(query.cursor);
    const users = await db.account.findMany({
      where: { deletedAt: null, ...(query.q ? { username: { contains: query.q, mode: "insensitive" } } : {}) },
      select: { id: true, username: true }, orderBy: { id: "asc" }, take: 51,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    const page = users.slice(0, 50);
    const wallets = await db.creditWallet.findMany({ where: { ownerId: { in: page.map((user) => user.id) } } });
    const byOwner = new Map(wallets.map((wallet) => [wallet.ownerId, wallet]));
    return {
      items: page.map((user) => ({
        userId: user.id, username: user.username, ...viewWallet(byOwner.get(user.id) ?? { balance: trial, reserved: 0 }),
      })),
      nextCursor: users.length > 50 ? page.at(-1)?.id ?? null : null,
    };
  });

  api.post("/v1/operations/credits/adjust", async (req) => {
    const actor = await deps.requireAdmin(req);
    const input = z.object({
      userId: z.uuid(), requestId: z.uuid(), amount: z.number().int().min(-1_000_000).max(1_000_000).refine((value) => value !== 0),
      reason: z.string().trim().min(1).max(240),
    }).parse(req.body);
    return db.$transaction(async (tx) => {
      const id = `adjust:${input.requestId}`;
      await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${id}, 0))`;
      const user = await tx.account.findFirst({ where: { id: input.userId, deletedAt: null }, select: { id: true } });
      if (!user) throw missing("未找到该账号");
      const wallet = await lockWallet(tx, input.userId);
      const existing = await tx.creditEntry.findUnique({ where: { id } });
      if (existing) {
        if (existing.actorId !== actor.id || existing.ownerId !== input.userId || existing.amount !== input.amount || existing.reason !== input.reason) {
          throw new ApiError(409, "REQUEST_ID_CONFLICT", "调整编号已用于其他操作");
        }
        return viewWallet(wallet);
      }
      if (wallet.balance + input.amount < wallet.reserved) {
        throw new ApiError(409, "INSUFFICIENT_CREDITS", "扣回金额超过可用积分");
      }
      if (wallet.balance + input.amount > 1_000_000_000) {
        throw new ApiError(409, "CREDIT_LIMIT", "调整后余额超过上限");
      }
      const updated = await tx.creditWallet.update({ where: { ownerId: input.userId }, data: { balance: { increment: input.amount } } });
      await tx.creditEntry.create({
        data: { id, ownerId: input.userId, kind: "adjustment", amount: input.amount, reason: input.reason, actorId: actor.id },
      });
      await recordAudit(tx, { actorId: actor.id, action: "credits.adjust", targetType: "account", targetId: input.userId, details: { amount: input.amount } });
      return viewWallet(updated);
    });
  });
}
