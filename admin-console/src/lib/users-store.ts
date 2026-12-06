import "server-only";
import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import type { AdminUser, UserRole, UserStatus } from "./api/types";

/**
 * 后台自带的用户库（本地 JSON 文件），用于在真实账号体系接入前模拟运行。
 *
 * - 初始为空：第一次运行时自动写入一个初始管理员（账号 admin，密码取
 *   ADMIN_INITIAL_PASSWORD，默认 Rednoter2026），之后不再重复写入；
 * - 上线时把这一层换成真实的用户库/数据库，上层的 route 与页面不用改；
 * - 密码只存 scrypt 散列，接口只下发 AdminUser（不含散列）。
 *
 * 文件位置：ADMIN_DATA_DIR 下的 users.json，默认 admin-console/.data/users.json
 */

export class UserStoreError extends Error {
  constructor(
    public code: "VALIDATION_ERROR" | "NOT_FOUND" | "FORBIDDEN",
    message: string,
  ) {
    super(message);
    this.name = "UserStoreError";
  }
}

type StoredUser = AdminUser & {
  displayName: string | null;
  passwordHash: string;
};

type StoreFile = {
  version: 1;
  seededAt: string;
  users: StoredUser[];
};

const DATA_DIR = process.env.ADMIN_DATA_DIR ?? path.join(process.cwd(), ".data");
const FILE = path.join(DATA_DIR, "users.json");

const INITIAL_USERNAME = (process.env.ADMIN_INITIAL_USERNAME ?? "admin").trim();
const INITIAL_PASSWORD = process.env.ADMIN_INITIAL_PASSWORD ?? "Rednoter2026";

const USERNAME_RE = /^[A-Za-z0-9_.-]{3,24}$/;
const PASSWORD_MIN = 6;

function now() {
  return new Date().toISOString();
}

function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  const key = scryptSync(password, salt, 64).toString("hex");
  return `scrypt:${salt}:${key}`;
}

function verifyHash(password: string, stored: string) {
  const [algo, salt, key] = stored.split(":");
  if (algo !== "scrypt" || !salt || !key) return false;
  const candidate = scryptSync(password, salt, 64);
  const expected = Buffer.from(key, "hex");
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}

function toPublic(user: StoredUser): AdminUser {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    role: user.role,
    status: user.status,
    createdAt: user.createdAt,
    lastLoginAt: user.lastLoginAt,
  };
}

/** 同一条串行队列，避免并发读改写坏文件 */
let cache: StoreFile | null = null;
let queue: Promise<unknown> = Promise.resolve();

function serial<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

async function persist(store: StoreFile) {
  await mkdir(DATA_DIR, { recursive: true });
  const tmp = `${FILE}.${randomUUID()}.tmp`;
  await writeFile(tmp, JSON.stringify(store, null, 2), "utf8");
  await rename(tmp, FILE);
}

/** 读库；文件不存在或没有管理员时，自动补上初始管理员 */
async function load(): Promise<StoreFile> {
  if (cache) return cache;

  let parsed: StoreFile | null = null;
  try {
    const raw = await readFile(FILE, "utf8");
    const data = JSON.parse(raw) as Partial<StoreFile>;
    parsed = {
      version: 1,
      seededAt: typeof data.seededAt === "string" ? data.seededAt : now(),
      users: Array.isArray(data.users) ? (data.users as StoredUser[]) : [],
    };
  } catch {
    parsed = null;
  }

  if (!parsed || !parsed.users.some((user) => user.role === "admin")) {
    const users = parsed?.users ?? [];
    users.push({
      id: randomUUID(),
      username: INITIAL_USERNAME,
      displayName: "初始管理员",
      role: "admin",
      status: "active",
      createdAt: now(),
      lastLoginAt: null,
      passwordHash: hashPassword(INITIAL_PASSWORD),
    });
    parsed = {
      version: 1,
      seededAt: parsed?.seededAt ?? now(),
      users,
    };
    await persist(parsed);
  }

  cache = parsed;
  return parsed;
}

export async function listUsers(): Promise<AdminUser[]> {
  const store = await load();
  return store.users.map(toPublic);
}

export async function listUsersByRole(role: UserRole): Promise<AdminUser[]> {
  return (await listUsers()).filter((user) => user.role === role);
}

export async function findUserById(id: string): Promise<StoredUser | null> {
  const store = await load();
  return store.users.find((user) => user.id === id) ?? null;
}

export async function findUserByUsername(username: string): Promise<StoredUser | null> {
  const store = await load();
  const key = username.trim().toLowerCase();
  return store.users.find((user) => user.username.toLowerCase() === key) ?? null;
}

/**
 * 校验账号密码。
 * 返回用户与失败原因，由调用方决定回什么状态码。
 */
export async function authenticate(
  username: string,
  password: string,
): Promise<{ user: StoredUser } | { failure: "INVALID_CREDENTIALS" | "ACCOUNT_DISABLED" }> {
  const user = await findUserByUsername(username);
  if (!user) return { failure: "INVALID_CREDENTIALS" };
  if (!verifyHash(password, user.passwordHash)) return { failure: "INVALID_CREDENTIALS" };
  if (user.status === "disabled") return { failure: "ACCOUNT_DISABLED" };
  return { user };
}

/** 登录成功后记录最近登录时间 */
export async function touchLogin(id: string): Promise<void> {
  await serial(async () => {
    const store = await load();
    const user = store.users.find((item) => item.id === id);
    if (!user) return;
    user.lastLoginAt = now();
    await persist(store);
  });
}

async function mutate<T>(task: (store: StoreFile) => Promise<T> | T): Promise<T> {
  return serial(async () => {
    const store = await load();
    const result = await task(store);
    await persist(store);
    return result;
  });
}

export type CreateUserInput = {
  username: string;
  password: string;
  role?: UserRole;
  displayName?: string | null;
};

export function createUser(input: CreateUserInput): Promise<AdminUser> {
  return mutate(async (store) => {
    const username = input.username.trim();
    if (!USERNAME_RE.test(username)) {
      throw new UserStoreError("VALIDATION_ERROR", "用户名只能是 3–24 位字母、数字、下划线、点或短横线");
    }
    if (input.password.length < PASSWORD_MIN) {
      throw new UserStoreError("VALIDATION_ERROR", `密码至少 ${PASSWORD_MIN} 位`);
    }
    if (store.users.some((user) => user.username.toLowerCase() === username.toLowerCase())) {
      throw new UserStoreError("VALIDATION_ERROR", "这个用户名已经存在");
    }

    const user: StoredUser = {
      id: randomUUID(),
      username,
      displayName: (input.displayName ?? "").trim() || null,
      role: input.role ?? "user",
      status: "active",
      createdAt: now(),
      lastLoginAt: null,
      passwordHash: hashPassword(input.password),
    };
    store.users.push(user);
    return toPublic(user);
  });
}

export type UpdateUserInput = {
  id: string;
  status?: UserStatus;
  role?: UserRole;
  displayName?: string | null;
  password?: string;
};

export function updateUser(input: UpdateUserInput): Promise<AdminUser> {
  return mutate(async (store) => {
    const user = store.users.find((item) => item.id === input.id);
    if (!user) throw new UserStoreError("NOT_FOUND", "找不到这个用户");

    const admins = store.users.filter((item) => item.role === "admin");
    // 至少留一个可用的管理员，否则后台会没人能登录
    if (user.role === "admin" && (input.role === "user" || input.status === "disabled")) {
      if (admins.length <= 1) {
        throw new UserStoreError("FORBIDDEN", "至少需要保留一个管理员，不能停用或降级最后一个管理员");
      }
    }

    if (input.status) user.status = input.status;
    if (input.role) user.role = input.role;
    if (input.displayName !== undefined) user.displayName = (input.displayName ?? "").trim() || null;
    if (input.password !== undefined) {
      if (input.password.length < PASSWORD_MIN) {
        throw new UserStoreError("VALIDATION_ERROR", `密码至少 ${PASSWORD_MIN} 位`);
      }
      user.passwordHash = hashPassword(input.password);
    }
    return toPublic(user);
  });
}

export function deleteUser(id: string): Promise<void> {
  return mutate(async (store) => {
    const user = store.users.find((item) => item.id === id);
    if (!user) throw new UserStoreError("NOT_FOUND", "找不到这个用户");
    if (user.role === "admin" && store.users.filter((item) => item.role === "admin").length <= 1) {
      throw new UserStoreError("FORBIDDEN", "至少需要保留一个管理员，不能删除最后一个管理员");
    }
    store.users = store.users.filter((item) => item.id !== id);
  });
}

/** 给页面/接口用：库文件位置，方便排查 */
export const usersStoreFile = FILE;
