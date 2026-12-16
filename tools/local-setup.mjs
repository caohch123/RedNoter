// Only Node built-ins are available before the first npm ci.
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseEnv } from "node:util";

const read = (path) => readFileSync(path, "utf8");
const secret = () => randomBytes(32).toString("hex");

export function configureLocal(root, environment = process.env) {
  const files = [".", "admin", "web", "admin-console"].map((dir) => {
    const path = join(root, dir, dir === "." ? ".env" : ".env.local");
    const fresh = !existsSync(path);
    const source = read(fresh ? join(root, dir, ".env.example") : path);
    return { path, fresh, source, values: parseEnv(source), additions: [] };
  });
  const [api, admin, web, consoleApp] = files;
  const value = (file, name) => environment[name] ?? file.values[name];
  function ensure(file, name, fallback = secret) {
    if (!value(file, name)) file.additions.push(name + "=" + fallback());
  }

  const local = (name) => {
    let host;
    try { host = new URL(value(api, name)).hostname; } catch { /* Report the key, never its value. */ }
    if (!["localhost", "127.0.0.1", "[::1]"].includes(host)) {
      throw new Error(name + " 未指向本机。请检查 .env，避免一键启动修改远程环境。");
    }
  };
  local("DATABASE_URL");
  local("REDIS_URL");
  const apiPort = Number(value(api, "CREATION_PORT") || 3002);
  const piPort = Number(value(api, "PI_RUNNER_PORT") || 3013);
  if (![apiPort, piPort].every(p => Number.isInteger(p) && p > 0 && p <= 65535)
    || new Set([apiPort, piPort, 3000, 3003, 3004]).size !== 5) {
    throw new Error("请检查 CREATION_PORT 和 PI_RUNNER_PORT，端口无效或重复。");
  }

  const placeholder = "replace-with-a-long-local-token-before-use";
  if (api.values.PUBLISH_READ_TOKEN === placeholder) api.source = api.source.replace(placeholder, secret());
  ensure(api, "PUBLISH_READ_TOKEN");
  ensure(api, "PI_RUNNER_TOKEN");
  ensure(api, "CREATION_MODEL_CONFIG_KEY");
  ensure(admin, "ADMIN_PASSWORD", () => randomBytes(18).toString("base64url"));
  ensure(admin, "ADMIN_SESSION_SECRET");
  const shared = value(admin, "SITE_REVALIDATE_SECRET") || value(web, "SITE_REVALIDATE_SECRET") || secret();
  for (const file of [web, admin]) ensure(file, "SITE_REVALIDATE_SECRET", () => shared);
  for (const file of [web, consoleApp]) {
    if (file.fresh) file.source = file.source.replace("http://127.0.0.1:3002", "http://127.0.0.1:" + apiPort);
  }
  for (const file of files) {
    const text = file.source + (file.additions.length ? "\n" + file.additions.join("\n") + "\n" : "");
    if (file.fresh || text !== read(file.path)) {
      writeFileSync(file.path, text, { flag: file.fresh ? "wx" : "w", mode: 0o600 });
      console.log("已初始化 " + file.path);
    }
  }
  return { apiPort, piPort };
}

// npm's installed lock omits optional packages for other platforms.
export function dependenciesReady(dir) {
  const installed = join(dir, "node_modules/.package-lock.json");
  if (!existsSync(installed)) return false;
  const expected = JSON.parse(read(join(dir, "package-lock.json"))).packages;
  const manifest = JSON.parse(read(join(dir, "package.json")));
  let actual;
  try { actual = JSON.parse(read(installed)).packages; } catch { return false; }
  if (!actual) return false;
  for (const group of ["dependencies", "devDependencies"]) {
    for (const [name, version] of Object.entries(manifest[group] ?? {})) {
      if (version !== expected[""][group]?.[name] || !existsSync(join(dir, "node_modules", name, "package.json"))) return false;
    }
  }
  return Object.entries(expected).every(([path, pkg]) =>
    !path || (!actual[path] && pkg.optional) || (actual[path]?.version === pkg.version && actual[path]?.integrity === pkg.integrity));
}
