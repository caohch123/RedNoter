import http from "node:http";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(root, ".data");
const dataFile = path.join(dataDir, "operations.json");
const upstream = (process.env.ADMIN_UPSTREAM ?? "http://127.0.0.1:3000").replace(/\/$/, "");
const port = Number(process.env.ADMIN_PORT ?? 3004);
const now = () => new Date().toISOString();
const uid = () => Math.random().toString(36).slice(2) + Date.now().toString(36);
const seed = () => ({
  models: [
    { id: "primary-qwen", name: "Qwen 主力模型", kind: "primary", provider: "百炼", model: "qwen-plus", enabled: true, price: 0.02, updatedAt: now() },
    { id: "image-wanx", name: "通义万相生图", kind: "image", provider: "百炼", model: "wanx-v1", enabled: true, price: 0.08, updatedAt: now() },
  ], administrators: [], billing: [], logs: [],
  visitors: { total: 12840, today: 386, yesterday: 402, online: 24, daily: [218, 246, 289, 311, 354, 402, 386] },
});
let state;
async function save() { await mkdir(dataDir, { recursive: true }); await writeFile(dataFile, JSON.stringify(state, null, 2), "utf8"); }
async function load() { try { state = { ...seed(), ...JSON.parse(await readFile(dataFile, "utf8")) }; } catch { state = seed(); await save(); } }
const send = (res, status, data, headers = {}) => { res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers }); res.end(data === undefined ? "" : JSON.stringify(data)); };
async function readBody(req) { let raw = ""; for await (const chunk of req) raw += chunk; try { return raw ? JSON.parse(raw) : {}; } catch { return {}; } }
async function currentUser(req) { const r = await fetch(`${upstream}/api/auth/me`, { headers: { cookie: req.headers.cookie ?? "" } }).catch(() => null); return r?.ok ? (await r.json()).user : null; }
async function forward(req, res, pathname) {
  const target = `${upstream}${pathname}${new URL(req.url, `http://${req.headers.host}`).search}`;
  const request = { method: req.method, headers: { cookie: req.headers.cookie ?? "", "content-type": req.headers["content-type"] ?? "application/json" } };
  if (!['GET', 'HEAD'].includes(req.method)) request.body = JSON.stringify(await readBody(req));
  const r = await fetch(target, request).catch(() => null);
  if (!r) return send(res, 502, { code: "UPSTREAM_UNAVAILABLE", message: "原项目接口不可用，请先启动 3000 服务" });
  send(res, r.status, await r.text().then((text) => { try { return JSON.parse(text); } catch { return text; } }), r.headers.get("set-cookie") ? { "set-cookie": r.headers.get("set-cookie") } : {});
}
function authorized(user, res) { if (!user) { send(res, 401, { code: "UNAUTHORIZED", message: "登录已失效，请重新登录" }); return false; } if (user.role !== "admin") { send(res, 403, { code: "FORBIDDEN", message: "当前账号没有后台权限" }); return false; } return true; }
async function handleApi(req, res, url) {
  if (url.pathname.startsWith("/api/auth/") || url.pathname.startsWith("/api/admin/users")) {
    await forward(req, res, url.pathname);
    return true;
  }
  if (!url.pathname.startsWith("/api/admin-ops/")) return false;
  const user = await currentUser(req); if (!authorized(user, res)) return true;
  const [, , resource, item] = url.pathname.split("/");
  if (req.method === "GET" && resource === "overview") {
    const r = await fetch(`${upstream}/api/admin/users`, { headers: { cookie: req.headers.cookie ?? "" } }).catch(() => null);
    const users = r?.ok ? ((await r.json()).users ?? []) : [];
    return send(res, 200, { users: users.length, models: state.models.length, revenue: state.billing.reduce((n, x) => n + Number(x.amount || 0), 0), visitors: state.visitors });
  }
  if (req.method === "GET" && resource === "visitors") return send(res, 200, state.visitors);
  if (req.method === "GET" && ["models", "administrators", "billing", "logs"].includes(resource)) return send(res, 200, { [resource]: state[resource] });
  const input = await readBody(req);
  if (resource === "models" && req.method === "POST") { const record = { id: uid(), name: input.name || "未命名模型", kind: input.kind === "image" ? "image" : "primary", provider: input.provider || "自定义", model: input.model || "", enabled: input.enabled !== false, price: Number(input.price || 0), updatedAt: now() }; state.models.unshift(record); state.logs.unshift({ id: uid(), action: "创建模型", detail: record.name, operator: user.username, at: now() }); await save(); return send(res, 201, { model: record }); }
  if (resource === "models" && req.method === "PATCH" && item) { const record = state.models.find((x) => x.id === item); if (!record) return send(res, 404, { message: "模型不存在" }); Object.assign(record, input, { updatedAt: now() }); await save(); return send(res, 200, { model: record }); }
  if (resource === "models" && req.method === "DELETE" && item) { state.models = state.models.filter((x) => x.id !== item); await save(); return send(res, 204); }
  if (resource === "administrators" && req.method === "POST") { const record = { id: uid(), username: input.username || "admin", role: input.role || "运营管理员", status: "active", createdAt: now() }; state.administrators.unshift(record); await save(); return send(res, 201, { administrator: record }); }
  if (resource === "administrators" && req.method === "PATCH" && item) { const record = state.administrators.find((x) => x.id === item); if (!record) return send(res, 404, { message: "管理员不存在" }); Object.assign(record, input); await save(); return send(res, 200, { administrator: record }); }
  if (resource === "billing" && req.method === "POST") { const record = { id: uid(), user: input.user || "系统", type: input.type || "充值", amount: Number(input.amount || 0), status: input.status || "已完成", at: now() }; state.billing.unshift(record); await save(); return send(res, 201, { record }); }
  return send(res, 404, { code: "NOT_FOUND", message: "接口不存在" });
}
async function staticFile(res, pathname) { const name = pathname === "/" || pathname === "/admin" || pathname === "/admin/login" ? "index.html" : pathname.slice(1); const file = path.join(root, "public", name); try { const content = await readFile(file); const type = name.endsWith(".css") ? "text/css" : name.endsWith(".js") ? "text/javascript" : "text/html"; res.writeHead(200, { "content-type": `${type}; charset=utf-8` }); res.end(content); } catch { res.writeHead(404); res.end("Not found"); } }
await load();
http.createServer(async (req, res) => { const url = new URL(req.url, `http://${req.headers.host}`); try { if (!(await handleApi(req, res, url))) await staticFile(res, url.pathname); } catch (error) { send(res, 500, { code: "INTERNAL_ERROR", message: error.message }); } }).listen(port, () => console.log(`RedNoter admin listening on http://localhost:${port}`));
