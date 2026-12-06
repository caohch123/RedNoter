import "server-only";
import { createHmac, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import type { User } from "@/lib/api/types";

/**
 * 仅用于本地开发的 mock 用户库：用户存在 web/.mock/users.json 里，重启不丢。
 * 接上 Fastify + Prisma 后整个 src/lib/mock 和 src/app/api 可以删除。
 * （后台管理是单独的项目 admin/，管理员账号在那边配置，和这里的用户无关。）
 */

type StoredUser = User & { passwordHash: string };

const scryptAsync = promisify(scrypt) as (
  password: string,
  salt: string,
  keylen: number,
) => Promise<Buffer>;

const DATA_FILE = path.join(process.cwd(), ".mock", "users.json");
const SECRET = process.env.MOCK_SESSION_SECRET ?? "zhaixing-local-dev-only";

/**
 * 改用户库的操作排队执行：读出整个文件、改完再整个写回，
 * 两个请求同时进来时不排队的话，后写的会把先写的覆盖掉（比如两个人同时注册）。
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

const toPublic = ({ id, username, createdAt }: StoredUser): User => ({
  id,
  username,
  createdAt,
});

export const createUser = (username: string, password: string) =>
  exclusive(async (): Promise<User | null> => {
    const users = await readUsers();
    if (users.some((u) => sameName(u.username, username))) return null;
    const user: StoredUser = {
      id: randomUUID(),
      username,
      createdAt: new Date().toISOString(),
      passwordHash: await hashPassword(password),
    };
    await writeUsers([...users, user]);
    return toPublic(user);
  });

export async function checkCredentials(username: string, password: string): Promise<User | null> {
  const user = (await readUsers()).find((u) => sameName(u.username, username));
  if (!user || !(await verifyPassword(password, user.passwordHash))) return null;
  return toPublic(user);
}

export async function findUserById(id: string): Promise<User | null> {
  const user = (await readUsers()).find((u) => u.id === id);
  return user ? toPublic(user) : null;
}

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
