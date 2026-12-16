import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createConnection } from "node:net";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { configureLocal, dependenciesReady } from "./local-setup.mjs";

process.chdir(fileURLToPath(new URL("../", import.meta.url)));

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { stdio: "inherit", windowsHide: true, ...options });
  if (result.error || result.status !== 0) {
    throw new Error(result.error?.message ?? args.join(" ") + " 执行失败，请检查上方日志。");
  }
}

function npm(args, cwd = ".") {
  run(process.execPath, [process.env.npm_execpath, ...args], { cwd });
}

function listening(port) {
  return new Promise((resolve) => {
    const socket = createConnection({ host: "127.0.0.1", port, timeout: 1000 });
    const finish = (open) => { socket.destroy(); resolve(open); };
    socket.once("connect", () => finish(true));
    socket.once("timeout", () => finish(false));
    socket.once("error", () => finish(false));
  });
}

async function ready({ port, path, check }) {
  try {
    const res = await fetch("http://127.0.0.1:" + port + path, {
      redirect: "manual", signal: AbortSignal.timeout(8000),
    });
    return res.ok && check(await res.text());
  } catch {
    return false;
  }
}

async function waitForServices(services, timeout, signal) {
  const end = Date.now() + timeout;
  let pending = services;
  do {
    const results = await Promise.all(pending.map(ready));
    if (signal?.aborted) throw new Error("应用进程已停止。");
    pending = pending.filter((_, i) => !results[i]);
    if (!pending.length) return;
    await delay(1000);
  } while (Date.now() < end);
  throw new Error("服务未就绪，请检查日志和端口：" + pending.map(s => s.name + " (" + s.port + ")").join("、"));
}

function prepareDatabase() {
  const stamp = "node_modules/.prisma/client/.starpick-schema";
  const fingerprint = createHash("sha256").update(readFileSync("prisma/schema.prisma"))
    .update(readFileSync("node_modules/@prisma/client/package.json"))
    .update(process.platform + process.arch).digest("hex");
  if (!existsSync("node_modules/.prisma/client/index.js") || !existsSync(stamp) ||
      readFileSync(stamp, "utf8") !== fingerprint) {
    npm(["run", "db:generate"]);
    writeFileSync(stamp, fingerprint);
  }
  npm(["run", "db:migrate"]);
}

async function start() {
  const [major, minor] = process.versions.node.split(".").map(Number);
  if (major < 22 || (major === 22 && minor < 19)) throw new Error("请先安装 Node.js 22.19 或更高版本。");
  if (!process.env.npm_execpath) throw new Error("请使用 npm start 或双击 start.cmd 启动。");
  console.log("[1/5] 检查本地配置和端口");
  const { apiPort, piPort } = configureLocal(".");
  const services = [
    { name: "官网与工作区", port: 3000, path: "/login", check: html => html.includes("登录 · 摘星") },
    { name: "官网内容后台", port: 3003, path: "/login", check: html => html.includes("摘星后台") },
    { name: "运营后台", port: 3004, path: "/admin/login", check: html => html.includes("摘星运营后台") },
    { name: "API / 数据库 / Redis / Worker", port: apiPort, path: "/health/ready", check: body => JSON.parse(body).ok },
    { name: "Pi", port: piPort, path: "/health", check: body => JSON.parse(body).ok },
  ];
  const ports = await Promise.all(services.map(s => listening(s.port)));
  if (ports.every(Boolean)) {
    await waitForServices(services, 15000);
    console.log("摘星已在运行，跳过重复启动。");
  } else {
    if (ports.some(Boolean)) {
      const busy = services.filter((_, i) => ports[i]).map(s => s.port);
      throw new Error("部分端口已占用 (" + busy.join(", ") + ")。请先关闭重复的服务，再重新启动。");
    }
    console.log("[2/5] 启动 PostgreSQL 与 Redis");
    const docker = spawnSync("docker", ["info", "--format", "{{.ServerVersion}}"], {
      stdio: "ignore", windowsHide: true, timeout: 10000,
    });
    if (docker.error?.code === "ENOENT") throw new Error("请先安装 Docker Desktop。");
    if (docker.status !== 0) {
      if (process.platform !== "win32") throw new Error("请先启动 Docker。");
      console.log("正在启动 Docker Desktop…");
      run("docker", ["desktop", "start", "--timeout", "120"]);
    }
    run("docker", ["compose", "up", "-d", "--wait", "--wait-timeout", "120", "db", "redis"]);

    console.log("[3/5] 检查四个项目的依赖");
    for (const dir of [".", "web", "admin", "admin-console"]) {
      if (dependenciesReady(dir)) continue;
      console.log("安装依赖：" + dir);
      npm(["ci", "--include=dev", "--no-audit", "--no-fund"], dir);
    }
    console.log("[4/5] 检查 Prisma 客户端并应用待执行的迁移");
    prepareDatabase();
    console.log("[5/5] 启动六个应用进程并等待就绪");
    const { lifecycle, shutdown } = await import("./dev.mjs");
    try {
      await waitForServices(services, 120000, lifecycle.signal);
    } catch (error) {
      if (lifecycle.signal.aborted) return;
      shutdown(1);
      throw error;
    }
    console.log("启动完成。按 Ctrl+C 停止应用，Docker 容器保留运行。");
  }
  console.log([
    "创作工作区    http://localhost:3000/workspace/create",
    "官网          http://localhost:3000/",
    "官网内容后台  http://localhost:3003/login",
    "运营管理后台  http://localhost:3004/admin/login",
  ].join("\n"));
}

start().catch(error => {
  console.error("启动失败：" + error.message);
  process.exitCode = 1;
});
