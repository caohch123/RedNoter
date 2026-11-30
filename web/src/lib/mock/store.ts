import "server-only";
import { createHmac, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import type { AdminUser, User, UserRole, UserStatus } from "@/lib/api/types";

/**
 * 仅用于本地开发的 mock 用户库：用户存在 web/.mock/users.json 里，重启不丢。
 * 接上 Fastify + Prisma 后整个 src/lib/mock 和 src/app/api 可以删除。
 *
 * 管理员账号：在 web/.env.local 设置 MOCK_ADMIN_PASSWORD（用户名默认 admin，可用 MOCK_ADMIN_USERNAME 改），
 * 登录时会自动创建或更新这个管理员。没设置时没有管理员，后台进不去。
 */

type StoredUser = {
  id: string;
  username: string;
  createdAt: string;
  passwordHash: string;
  // 下面三个字段是后来加的，旧数据里可能没有
  role?: UserRole;
  status?: UserStatus;
  lastLoginAt?: string | null;
};

const scryptAsync = promisify(scrypt) as (
  password: string,
  salt: string,
  keylen: number,
) => Promise<Buffer>;

const DATA_FILE = path.join(process.cwd(), ".mock", "users.json");
const SECRET = process.env.MOCK_SESSION_SECRET ?? "zhaixing-local-dev-only";
const ADMIN_USERNAME = process.env.MOCK_ADMIN_USERNAME?.trim() || "admin";
const ADMIN_PASSWORD = process.env.MOCK_ADMIN_PASSWORD;

/**
 * 改用户库的操作排队执行：读出整个文件、改完再整个写回，
 * 两个请求同时进来时不排队的话，后写的会把先写的覆盖掉（比如正好同时有人注册）。
 */
let queue: Promise<unknown> = Promise.resolve();
function exclusive<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.catch(() => undefined);
  return run;
}

async function readUsers(): Promise<StoredUser[]> {
  try {
    return JSON.parse(await readFile(DATA_FILE, "utf8")) as StoredUser[];
  } catch {
    return [];
  }
}

async function writeUsers(users: StoredUser[]) {
  await mkdir(path.dirname(DATA_FILE), { recursive: true });
  // 先写临时文件再改名，写到一半出错也不会把用户库弄坏
  const tmp = `${DATA_FILE}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(users, null, 2), "utf8");
  await rename(tmp, DATA_FILE);
}

async function hashPassword(password: string, salt = randomUUID()) {
  const hash = await scryptAsync(password, salt, 32);
  return `${salt}:${hash.toString("hex")}`;
}

async function verifyPassword(password: string, stored: string) {
  const [salt, hex] = stored.split(":");
  const expected = Buffer.from(hex, "hex");
  const actual = await scryptAsync(password, salt, 32);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const roleOf = (u: StoredUser): UserRole => u.role ?? "user";
const statusOf = (u: StoredUser): UserStatus => u.status ?? "active";

const toPublic = (u: StoredUser): User => ({
  id: u.id,
  username: u.username,
  createdAt: u.createdAt,
  role: roleOf(u),
});

const toAdmin = (u: StoredUser): AdminUser => ({
  ...toPublic(u),
  status: statusOf(u),
  lastLoginAt: u.lastLoginAt ?? null,
});

/** 本地是否配置了管理员密码 */
export const mockAdminConfigured = () => Boolean(ADMIN_PASSWORD);
export const isMockAdminName = (username: string) => sameName(username, ADMIN_USERNAME);

/** 按 .env.local 里的配置创建或更新管理员账号，返回最新的用户列表 */
async function withAdmin(users: StoredUser[]): Promise<StoredUser[]> {
  if (!ADMIN_PASSWORD) return users;
  const index = users.findIndex((u) => sameName(u.username, ADMIN_USERNAME));
  const current = users[index];
  if (
    current &&
    roleOf(current) === "admin" &&
    statusOf(current) === "active" &&
    (await verifyPassword(ADMIN_PASSWORD, current.passwordHash))
  ) {
    return users;
  }
  const admin: StoredUser = {
    id: current?.id ?? randomUUID(),
    username: current?.username ?? ADMIN_USERNAME,
    createdAt: current?.createdAt ?? new Date().toISOString(),
    lastLoginAt: current?.lastLoginAt ?? null,
    passwordHash: await hashPassword(ADMIN_PASSWORD),
    role: "admin",
    status: "active",
  };
  const next = current ? users.map((u, i) => (i === index ? admin : u)) : [...users, admin];
  await writeUsers(next);
  return next;
}

export const createUser = (username: string, password: string) => exclusive(() => insertUser(username, password));

async function insertUser(username: string, password: string): Promise<User | null> {
  const users = await withAdmin(await readUsers());
  if (users.some((u) => sameName(u.username, username))) return null;
  const user: StoredUser = {
    id: randomUUID(),
    username,
    createdAt: new Date().toISOString(),
    passwordHash: await hashPassword(password),
    role: "user",
    status: "active",
    lastLoginAt: new Date().toISOString(),
  };
  await writeUsers([...users, user]);
  return toPublic(user);
}

export type LoginResult = { ok: true; user: User } | { ok: false; reason: "invalid" | "disabled" };

/** 校验用户名和密码；成功时记下登录时间 */
export const authenticate = (username: string, password: string) => exclusive(() => login(username, password));

async function login(username: string, password: string): Promise<LoginResult> {
  const users = await withAdmin(await readUsers());
  const user = users.find((u) => sameName(u.username, username));
  if (!user || !(await verifyPassword(password, user.passwordHash))) {
    return { ok: false, reason: "invalid" };
  }
  if (statusOf(user) === "disabled") return { ok: false, reason: "disabled" };
  const updated = { ...user, lastLoginAt: new Date().toISOString() };
  await writeUsers(users.map((u) => (u.id === user.id ? updated : u)));
  return { ok: true, user: toPublic(updated) };
}

/** 会话对应的用户；账号被删除或停用时返回 null，相当于会话失效 */
export async function findUserById(id: string): Promise<User | null> {
  const user = (await readUsers()).find((u) => u.id === id);
  return user && statusOf(user) === "active" ? toPublic(user) : null;
}

// ---------- 后台：用户管理 ----------

export const listUsers = () =>
  exclusive(async (): Promise<AdminUser[]> => {
    const users = await withAdmin(await readUsers());
    return users.map(toAdmin).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  });

export type UserChange =
  | { ok: true; user: AdminUser | null }
  | { ok: false; reason: "not_found" | "protected" };

/** 管理员账号不能在后台停用或删除，避免把自己锁在门外 */
function changeUser(id: string, change: (u: StoredUser) => StoredUser | null): Promise<UserChange> {
  return exclusive(async () => {
    const users = await readUsers();
    const target = users.find((u) => u.id === id);
    if (!target) return { ok: false, reason: "not_found" };
    if (roleOf(target) === "admin") return { ok: false, reason: "protected" };
    const next = change(target);
    await writeUsers(next ? users.map((u) => (u.id === id ? next : u)) : users.filter((u) => u.id !== id));
    return { ok: true, user: next ? toAdmin(next) : null };
  });
}

export const setUserStatus = (id: string, status: UserStatus) => changeUser(id, (u) => ({ ...u, status }));

export const deleteUser = (id: string) => changeUser(id, () => null);

// ---------- 会话 ----------

/** 无状态会话令牌：userId.签名，开发服务器重启后仍然有效 */
const sign = (value: string) => createHmac("sha256", SECRET).update(value).digest("hex");

export function createSessionToken(userId: string) {
  return `${userId}.${sign(userId)}`;
}

export function readSessionToken(token: string | undefined): string | null {
  if (!token) return null;
  const dot = token.lastIndexOf(".");
  if (dot < 1) return null;
  const userId = token.slice(0, dot);
  const given = Buffer.from(token.slice(dot + 1));
  const expected = Buffer.from(sign(userId));
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return null;
  }
  return userId;
}
