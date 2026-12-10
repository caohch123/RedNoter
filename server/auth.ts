import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import type { Account } from "@prisma/client";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { db } from "./config.js";
import { ensureCreditWallet } from "./credits.js";
import { ApiError, missing } from "./http-helpers.js";
import { recordAudit } from "./operations.js";

const derive = promisify(scrypt) as (password: string, salt: string, bytes: number) => Promise<Buffer>;
const lifetime = 7 * 24 * 60 * 60;
const invalidLogin = () => new ApiError(401, "INVALID_CREDENTIALS", "用户名或密码错误");
const noSession = () => new ApiError(401, "UNAUTHORIZED", "请先登录");
const noAccess = () => new ApiError(403, "FORBIDDEN", "此操作需要运营管理员权限");
const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const tokenFrom = (req: FastifyRequest) => req.headers.cookie?.split(";").map((item) => item.trim())
  .find((item) => item.startsWith("zx_session="))?.slice("zx_session=".length);
const normalizeUsername = (value: string) => value.toLowerCase();

const username = z.string().trim().min(3).max(24).regex(/^[A-Za-z0-9_.-]+$/);
const password = z.string().min(8).max(128).regex(/^(?=.*[A-Za-z])(?=.*\d)/);
const accountInput = z.object({ username, password, displayName: z.string().trim().max(80).nullable().optional(),
  role: z.enum(["user", "admin"]).default("user") });
const loginInput = z.object({ username: z.string().trim().min(1).max(24), password: z.string().min(1).max(128) });

function view(account: Account) {
  return { id: account.id, username: account.username, displayName: account.displayName, createdAt: account.createdAt,
    role: account.role, status: account.status, lastLoginAt: account.lastLoginAt };
}

async function hashPassword(value: string) {
  const salt = randomBytes(16).toString("hex");
  return `scrypt:${salt}:${(await derive(value, salt, 64)).toString("hex")}`;
}

async function verifyPassword(value: string, stored: string) {
  const fields = stored.split(":");
  const [salt, encoded] = fields.length === 3 && fields[0] === "scrypt" ? fields.slice(1) : fields;
  if (!salt || !encoded || !/^(?:[a-f0-9]{64}|[a-f0-9]{128})$/i.test(encoded)) return false;
  const expected = Buffer.from(encoded, "hex");
  return timingSafeEqual(expected, await derive(value, salt, expected.length));
}

function cookie(reply: FastifyReply, value: string, age: number) {
  const secure = process.env.SESSION_COOKIE_SECURE === "true" ? "; Secure" : "";
  reply.header("Set-Cookie", `zx_session=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${secure}`);
}

async function localIdentity(req: FastifyRequest) {
  const token = tokenFrom(req);
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) throw noSession();
  const session = await db.accountSession.findUnique({ where: { tokenHash: digest(token) }, include: { account: true } });
  if (!session || session.expiresAt <= new Date() || session.account.status !== "active" || session.account.deletedAt) throw noSession();
  return session.account;
}

export async function resolveWorkspaceIdentity(req: FastifyRequest): Promise<{ id: string; role: string }> {
  return localIdentity(req);
}

export async function requireOperationsIdentity(req: FastifyRequest) {
  const account = await localIdentity(req);
  if (account.role !== "admin") throw noAccess();
  return account;
}

async function signIn(req: FastifyRequest, reply: FastifyReply, adminOnly: boolean) {
  const input = loginInput.parse(req.body);
  const account = await db.account.findUnique({ where: { usernameKey: normalizeUsername(input.username) } });
  if (!account || !await verifyPassword(input.password, account.passwordHash)) throw invalidLogin();
  if (account.status !== "active" || account.deletedAt) throw new ApiError(403, "ACCOUNT_DISABLED", "该账号已停用");
  if (adminOnly && account.role !== "admin") throw noAccess();
  const token = randomBytes(32).toString("base64url");
  const updated = await db.$transaction(async (tx) => {
    const [current] = await tx.account.updateManyAndReturn({
      where: { id: account.id, status: "active", deletedAt: null, passwordHash: account.passwordHash, ...(adminOnly ? { role: "admin" } : {}) },
      data: { lastLoginAt: new Date() },
    });
    if (!current) throw noSession();
    await tx.accountSession.create({ data: { userId: current.id, tokenHash: digest(token), expiresAt: new Date(Date.now() + lifetime * 1000) } });
    if (adminOnly) await recordAudit(tx, { actorId: current.id, action: "auth.admin-login", targetType: "account", targetId: current.id });
    return current;
  });
  cookie(reply, token, lifetime);
  return { user: view(updated), creationAdmin: updated.role === "admin" };
}

async function createAccount(req: FastifyRequest, reply: FastifyReply, manager?: Account) {
  const input = accountInput.parse(req.body);
  const passwordHash = await hashPassword(input.password);
  const token = manager ? undefined : randomBytes(32).toString("base64url");
  const account = await db.$transaction(async (tx) => {
    const key = normalizeUsername(input.username);
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${"account-name:" + key}, 0))`;
    if (await tx.account.findUnique({ where: { usernameKey: key }, select: { id: true } })) {
      throw new ApiError(409, "USERNAME_TAKEN", "这个用户名已经被注册了");
    }
    const created = await tx.account.create({ data: { username: input.username, usernameKey: key, passwordHash,
      role: manager ? input.role : "user", displayName: manager ? input.displayName : null, lastLoginAt: token ? new Date() : null } });
    await ensureCreditWallet(tx, created.id);
    if (token) await tx.accountSession.create({ data: { userId: created.id, tokenHash: digest(token), expiresAt: new Date(Date.now() + lifetime * 1000) } });
    if (manager) await recordAudit(tx, { actorId: manager.id, action: "account.create", targetType: "account", targetId: created.id, details: { role: created.role } });
    return created;
  });
  if (token) cookie(reply, token, lifetime);
  return reply.code(201).send({ user: view(account) });
}

const updateInput = z.object({ id: z.uuid(), role: z.enum(["user", "admin"]).optional(), status: z.enum(["active", "disabled"]).optional(),
  displayName: z.string().trim().max(80).nullable().optional(), password: password.optional() });

async function manageUser(actor: Account, input: z.infer<typeof updateInput>, archive = false) {
  const { id, password: newPassword, ...fields } = input;
  const passwordHash = newPassword ? await hashPassword(newPassword) : undefined;
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended('operations-admin-membership', 0))`;
    const manager = await tx.account.findFirst({ where: { id: actor.id, status: "active", role: "admin", deletedAt: null } });
    if (!manager) throw noAccess();
    const prior = await tx.account.findFirst({ where: { id, deletedAt: null } });
    if (!prior) throw missing("未找到该账号");
    const losesAdmin = prior.role === "admin" && prior.status === "active" &&
      (archive || fields.role === "user" || fields.status === "disabled");
    if (losesAdmin && await tx.account.count({ where: { role: "admin", status: "active", deletedAt: null } }) <= 1) {
      throw new ApiError(409, "LAST_ADMIN", "请保留至少一名有效管理员");
    }
    const updated = await tx.account.update({ where: { id }, data: { ...fields, passwordHash,
      ...(archive ? { status: "disabled", deletedAt: new Date() } : {}) } });
    if (passwordHash || archive || prior.status !== updated.status || prior.role !== updated.role) {
      await tx.accountSession.deleteMany({ where: { userId: id } });
    }
    await recordAudit(tx, { actorId: manager.id, action: archive ? "account.archive" : "account.update",
      targetType: "account", targetId: id, details: { role: updated.role, status: updated.status, passwordChanged: Boolean(passwordHash) } });
    return view(updated);
  });
}

export function registerIdentityRoutes(api: FastifyInstance) {
  api.post("/v1/auth/register", (req, reply) => createAccount(req, reply));
  api.post("/v1/auth/login", (req, reply) => signIn(req, reply, false));
  api.post("/v1/auth/admin-login", (req, reply) => signIn(req, reply, true));
  api.get("/v1/auth/me", async (req) => ({ user: view(await localIdentity(req)) }));
  api.get("/v1/auth/admin-me", async (req) => ({ user: view(await requireOperationsIdentity(req)), creationAdmin: true }));
  api.post("/v1/auth/logout", async (req, reply) => {
    const token = tokenFrom(req);
    if (token) await db.accountSession.deleteMany({ where: { tokenHash: digest(token) } });
    cookie(reply, "", 0);
    return reply.code(204).send();
  });
  api.get("/v1/operations/users", async (req) => {
    await requireOperationsIdentity(req);
    return { users: (await db.account.findMany({ where: { deletedAt: null }, orderBy: { createdAt: "desc" } })).map(view) };
  });
  api.post("/v1/operations/users", async (req, reply) => createAccount(req, reply, await requireOperationsIdentity(req)));
  api.patch("/v1/operations/users", async (req) => ({ user: await manageUser(await requireOperationsIdentity(req), updateInput.parse(req.body)) }));
  api.delete("/v1/operations/users", async (req, reply) => {
    await manageUser(await requireOperationsIdentity(req), z.object({ id: z.uuid() }).parse(req.query), true);
    return reply.code(204).send();
  });
}
