import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { parseEnv } from "node:util";
import { configureLocal, dependenciesReady } from "../tools/local-setup.mjs";

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "摘星 启动测试-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const dir of [".", "web", "admin", "admin-console"]) {
    mkdirSync(join(root, dir), { recursive: true });
    copyFileSync(join(dir, ".env.example"), join(root, dir, ".env.example"));
  }
  return root;
}

test("首次启动生成本地密钥，重复启动保留四份配置", (t) => {
  const root = fixture(t);
  const read = (name: string) => readFileSync(join(root, name), "utf8");
  const files = [".env", "admin/.env.local", "web/.env.local", "admin-console/.env.local"];
  assert.deepEqual(configureLocal(root, {}), { apiPort: 3002, piPort: 3013 });
  const snapshot = files.map(read);
  const [api, admin, web] = snapshot.map(text => parseEnv(text));
  assert.match(api.CREATION_MODEL_CONFIG_KEY!, /^[a-f0-9]{64}$/);
  assert.ok(api.PI_RUNNER_TOKEN && api.PI_RUNNER_TOKEN !== api.PUBLISH_READ_TOKEN);
  assert.doesNotMatch(api.PUBLISH_READ_TOKEN!, /replace-with/);
  assert.ok(admin.ADMIN_PASSWORD && admin.ADMIN_SESSION_SECRET);
  assert.ok(admin.SITE_REVALIDATE_SECRET);
  assert.equal(admin.SITE_REVALIDATE_SECRET, web.SITE_REVALIDATE_SECRET);
  configureLocal(root, {});
  assert.deepEqual(files.map(read), snapshot);
});

test("补齐旧配置时沿用自定义值，并阻止误迁移远程数据库", (t) => {
  const root = fixture(t);
  const adminPath = join(root, "admin/.env.local");
  writeFileSync(adminPath, "ADMIN_PASSWORD=existing\nSITE_REVALIDATE_SECRET=shared\n");
  assert.throws(() => configureLocal(root, { DATABASE_URL: "postgresql://example.org/db" }), /本机/);
  assert.throws(() => configureLocal(root, { CREATION_PORT: "3000" }), /端口/);
  configureLocal(root, { CREATION_PORT: "3102" });
  const admin = parseEnv(readFileSync(adminPath, "utf8"));
  const web = parseEnv(readFileSync(join(root, "web/.env.local"), "utf8"));
  assert.equal(admin.ADMIN_PASSWORD, "existing");
  assert.ok(admin.ADMIN_SESSION_SECRET);
  assert.equal(web.SITE_REVALIDATE_SECRET, "shared");
  assert.equal(web.CREATION_API_TARGET, "http://127.0.0.1:3102");
});

test("缺少依赖或版本变化时重新安装，跳过其他平台的可选包", (t) => {
  const root = fixture(t);
  assert.equal(dependenciesReady(root), false);
  const manifest = { dependencies: { example: "1.0.0" } };
  const packages = { "": manifest, "node_modules/example": { version: "1.0.0" },
    "node_modules/other-platform": { optional: true, version: "1.0.0" } };
  mkdirSync(join(root, "node_modules/example"), { recursive: true });
  writeFileSync(join(root, "package.json"), JSON.stringify(manifest));
  writeFileSync(join(root, "package-lock.json"), JSON.stringify({ packages }));
  writeFileSync(join(root, "node_modules/.package-lock.json"), JSON.stringify({ packages: {
    "node_modules/example": { version: "1.0.0" },
  } }));
  assert.equal(dependenciesReady(root), false);
  writeFileSync(join(root, "node_modules/example/package.json"), '{"version":"1.0.0"}');
  assert.equal(dependenciesReady(root), true);
  packages["node_modules/example"].version = "2.0.0";
  writeFileSync(join(root, "package-lock.json"), JSON.stringify({ packages }));
  assert.equal(dependenciesReady(root), false);
});
