import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test, type TestContext } from "node:test";
import multipart from "@fastify/multipart";
import Fastify from "fastify";
import { db } from "../server/config.js";
import { ApiError } from "../server/http-helpers.js";
import { cleanupStoredMedia, parseStoredMediaRefs } from "../server/library-media.js";
import { registerMaterialRoutes } from "../server/routes/materials.js";

const base = "/v1/creation/materials";
after(() => db.$disconnect());

async function materialApp(t: TestContext) {
  const ownerId = randomUUID();
  const app = Fastify();
  await app.register(multipart);
  registerMaterialRoutes(app, { owner: async () => ownerId });
  t.after(async () => {
    await app.close();
    const rows = await db.materialItem.findMany({ where: { ownerId }, select: { mediaRefs: true } });
    await cleanupStoredMedia(rows.flatMap((row) => parseStoredMediaRefs(row.mediaRefs)));
    await db.topicItem.deleteMany({ where: { ownerId } });
    await db.materialItem.deleteMany({ where: { ownerId } });
    await db.materialFolder.deleteMany({ where: { ownerId } });
  });
  return { app, ownerId };
}

test("素材接口均先验证账号，上传和导入保留各自的请求体限制", async (t) => {
  const app = Fastify();
  t.after(() => app.close());
  const limits = new Map<string, number | undefined>();
  app.addHook("onRoute", (route) => {
    if (route.method === "POST") limits.set(route.url, route.bodyLimit);
  });
  registerMaterialRoutes(app, {
    owner: async () => { throw new ApiError(401, "UNAUTHORIZED", "请登录"); },
  });
  const paths = {
    GET: ["", "/folders", "/x", "/x/media/0"],
    POST: ["", "/folders", "/upload", "/import", "/batch"],
    PATCH: ["/folders/x", "/x"],
    DELETE: ["/folders/x", "/x"],
  };
  for (const method of Object.keys(paths) as (keyof typeof paths)[]) {
    for (const path of paths[method]) {
      const res = await app.inject({ method, url: base + path });
      assert.equal(res.statusCode, 401, `${method} ${path}`);
    }
  }
  assert.equal(limits.get(base + "/upload"), 55 * 1024 * 1024);
  assert.equal(limits.get(base + "/import"), 10 * 1024 * 1024);
});

test("批量导入按输入顺序去重，更新允许显式移出文件夹，旧数据重导跳过已有条目", async (t) => {
  const { app, ownerId } = await materialApp(t);
  const folder = await db.materialFolder.create({ data: { ownerId, name: "资料" } });
  const item = { id: "a", title: "初稿", content: "原文", tags: ["写作"], likes: 8 };
  const url = base + "/import";
  const res = await app.inject({
    method: "POST", url,
    payload: { folderId: folder.id, items: [item, { id: "a", title: "改稿", folderId: null }] },
  });
  assert.equal(res.statusCode, 201);
  const { createdCount, updatedCount, items } = res.json();
  assert.deepEqual([createdCount, updatedCount], [1, 1]);
  assert.equal(items[0].id, items[1].id);
  assert.equal(items[0].folderId, folder.id);
  assert.equal(items[1].folderId, null);
  assert.equal(items[1].content, item.content);
  assert.equal(items[1].likes, item.likes);
  assert.deepEqual(items[1].tags, item.tags);
  const again = await app.inject({ method: "POST", url, payload: { source: "legacy_local", items: [item] } });
  assert.equal(again.statusCode, 200);
  assert.equal(again.json().skippedCount, 1);
  assert.equal(again.json().items[0].title, "改稿");
});

test("Base64 和表单上传同一 Markdown 文件复用素材，原文件仍支持分段读取", async (t) => {
  const { app } = await materialApp(t);
  const url = base + "/upload";
  const bytes = Buffer.from("# Hello\n正文");
  const res = await app.inject({
    method: "POST", url,
    payload: { filename: "draft/note.md", dataBase64: "data:text/markdown;base64," + bytes.toString("base64") },
  });
  assert.equal(res.statusCode, 201);
  const { item } = res.json();
  assert.equal(item.title, "note");
  assert.equal(item.kind, "body");
  assert.equal(item.metadata.mime, "text/markdown");
  const duplicate = await app.inject({
    method: "POST", url,
    headers: { "content-type": "multipart/form-data; boundary=fixture" },
    payload: Buffer.concat([
      Buffer.from('--fixture\r\nContent-Disposition: form-data; name="file"; filename="note.md"\r\nContent-Type: text/markdown\r\n\r\n'),
      bytes,
      Buffer.from("\r\n--fixture--\r\n"),
    ]),
  });
  assert.equal(duplicate.statusCode, 200);
  assert.equal(duplicate.json().created, false);
  assert.equal(duplicate.json().item.id, item.id);
  const range = await app.inject({ method: "GET", url: `${base}/${item.id}/media/0`, headers: { range: "bytes=2-6" } });
  assert.equal(range.statusCode, 206);
  assert.equal(range.body, "Hello");
});

test("单条和批量删除依次将话题关联到最近更新的剩余素材，删完后清空关联", async (t) => {
  const { app, ownerId } = await materialApp(t);
  const topic = await db.topicItem.create({ data: { ownerId, dedupKey: randomUUID(), title: "话题", content: "正文" } });
  const make = (day: number) => db.materialItem.create({
    data: {
      ownerId, sourceTopicItemId: topic.id, kind: "body", dedupKey: randomUUID(),
      title: "素材", updatedAt: new Date(Date.UTC(2025, 0, day)),
    },
  });
  const [old, recent, current] = await Promise.all([make(1), make(2), make(3)]);
  const where = { id: topic.id };
  const linked = async () => (await db.topicItem.findUniqueOrThrow({ where })).savedMaterialId;
  await db.topicItem.update({ where, data: { savedMaterialId: current.id } });
  assert.equal((await app.inject({ method: "DELETE", url: base + "/" + current.id })).statusCode, 204);
  assert.equal(await linked(), recent.id);
  const batch = await app.inject({
    method: "POST", url: base + "/batch", payload: { ids: [recent.id, recent.id], action: "delete" },
  });
  assert.deepEqual(batch.json(), { affected: 1 });
  assert.equal(await linked(), old.id);
  assert.equal((await app.inject({ method: "DELETE", url: base + "/" + old.id })).statusCode, 204);
  assert.equal(await linked(), null);
});
