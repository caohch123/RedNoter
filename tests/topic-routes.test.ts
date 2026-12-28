import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test, type TestContext } from "node:test";
import Fastify from "fastify";
import { db, env } from "../server/config.js";
import { ApiError } from "../server/http-helpers.js";
import { registerTopicRoutes } from "../server/routes/topics.js";

const base = "/v1/creation/topics";
after(() => db.$disconnect());

function topicApp(t: TestContext) {
  const ownerId = randomUUID();
  const app = Fastify();
  registerTopicRoutes(app, { owner: async () => ownerId });
  t.after(async () => {
    await app.close();
    await db.topicItem.deleteMany({ where: { ownerId } });
    await db.topicWatch.deleteMany({ where: { ownerId } });
    await db.topicCategory.deleteMany({ where: { ownerId } });
  });
  return { app, ownerId };
}

test("话题接口先验证账号，再解析业务参数，并保留采集和导入的请求体限制", async (t) => {
  const app = Fastify();
  t.after(() => app.close());
  const limits = new Map<string, number | undefined>();
  app.addHook("onRoute", (route) => {
    if (route.method === "POST") limits.set(route.url, route.bodyLimit);
  });
  registerTopicRoutes(app, {
    owner: async () => { throw new ApiError(401, "UNAUTHORIZED", "请登录"); },
  });
  const routes = {
    GET: ["categories", "watches", "items", "items/x", "items/x/media/0"],
    POST: ["categories", "watches", "items/extension-capture", "items/import", "items/import-link", "items/batch", "items/x/save-material"],
    PATCH: ["categories/x", "watches/x", "items/x"],
    DELETE: ["categories/x", "watches/x", "items/x"],
  } as const;
  for (const method of Object.keys(routes) as (keyof typeof routes)[]) {
    for (const path of routes[method]) {
      const res = await app.inject({ method, url: `${base}/${path}` });
      assert.equal(res.statusCode, 401, `${method} ${path}`);
    }
  }
  assert.equal(limits.get(`${base}/items/extension-capture`), 1024 * 1024);
  assert.equal(limits.get(`${base}/items/import`), 10 * 1024 * 1024);
});

test("扩展采集按笔记去重和计配额，补图重试限定当前账号的单篇笔记且不覆盖正文", async (t) => {
  const { app, ownerId } = topicApp(t);
  const previous = { maxTopicsPerOwner: env.maxTopicsPerOwner, extensionCaptureRateLimitPerMin: env.extensionCaptureRateLimitPerMin };
  t.after(() => { Object.assign(env, previous); });
  env.maxTopicsPerOwner = 1;
  env.extensionCaptureRateLimitPerMin = 30;
  const capture = (payload: Record<string, unknown>) =>
    app.inject({ method: "POST", url: `${base}/items/extension-capture`, payload });
  const post = { id: "abcdef0123456789abcdef01", title: "标题", content: "原文" };
  const first = await capture({ posts: [post, { ...post, title: "后提交的标题" }] });
  assert.equal(first.statusCode, 200);
  const { results } = first.json();
  assert.equal(results.length, 1);
  assert.equal(results[0].item.title, "后提交的标题");
  const retryItemId = results[0].item.id;
  const retry = { retryItemId, expectedOwnerId: ownerId, posts: [{ ...post, content: "不应覆盖" }] };
  assert.equal((await capture({ retryItemId, posts: [post] })).statusCode, 400);
  assert.equal((await capture({ ...retry, posts: [post, post] })).statusCode, 400);
  assert.equal((await capture({ ...retry, expectedOwnerId: randomUUID() })).json().code, "ACCOUNT_CHANGED");
  assert.equal((await capture({ ...retry, retryItemId: randomUUID() })).json().code, "CAPTURE_CHANGED");
  const retried = await capture(retry);
  assert.equal(retried.json().results[0].item.content, "原文");
  assert.equal((await capture({ posts: [post] })).statusCode, 200);
  const other = { ...post, id: "abcdef0123456789abcdef02" };
  assert.equal((await capture({ posts: [other] })).json().code, "TOPIC_QUOTA_EXCEEDED");
});

test("批量导入保留分类映射、输入顺序和新建/更新/跳过计数，分页及批量归档使用同一组条目", async (t) => {
  const { app } = topicApp(t);
  const url = `${base}/items`;
  const categoryId = randomUUID();
  const items = [
    { id: "first", title: "第一篇", categoryId, likes: 2 },
    { id: "second", title: "第二篇", categoryName: "读书", likes: 9 },
  ];
  const imported = await app.inject({
    method: "POST", url: `${url}/import`, payload: { categories: [{ id: categoryId, name: "读书" }], items },
  });
  assert.equal(imported.statusCode, 201);
  const result = imported.json();
  assert.equal(result.categoriesCreatedCount, 1);
  assert.equal(result.createdCount, 2);
  const [first, second] = result.items;
  assert.equal(first.title, "第一篇");
  assert.ok(first.categoryId);
  assert.equal(first.categoryId, second.categoryId);
  const changed = [{ id: "first", title: "新标题", likes: 1 }];
  const skipped = await app.inject({ method: "POST", url: `${url}/import`, payload: { source: "legacy_local", items: changed } });
  assert.equal(skipped.statusCode, 200);
  assert.equal(skipped.json().skippedCount, 1);
  assert.equal(skipped.json().items[0].title, "第一篇");
  const updated = await app.inject({ method: "POST", url: `${url}/import`, payload: { items: changed } });
  assert.equal(updated.json().updatedCount, 1);
  assert.equal(updated.json().items[0].likes, 2);
  const page = (params = "") => app.inject({ method: "GET", url: `${url}?sort=likes&limit=1${params}` });
  assert.equal((await page()).json().nextCursor, second.id);
  assert.equal((await page(`&cursor=${second.id}`)).json().items[0].title, "新标题");
  assert.equal((await page(`&page=1&cursor=${randomUUID()}`)).json().items[0].id, second.id);
  const batch = await app.inject({ method: "POST", url: `${url}/batch`, payload: { ids: [second.id, second.id], action: "archive" } });
  assert.deepEqual(batch.json(), { affected: 1 });
  assert.equal((await page()).json().total, 1);
  assert.equal((await page(`&cursor=${second.id}`)).statusCode, 404);
});
