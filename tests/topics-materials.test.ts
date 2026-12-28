import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { after, describe, test } from "node:test";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import multipart from "@fastify/multipart";
import Fastify from "fastify";
import { z } from "zod";
import { db, env } from "../server/config.js";
import { draftSchema } from "../server/domain.js";
import { isTrustedExtensionOrigin, SlidingWindowLimiter } from "../server/extension-capture.js";
import { ApiError } from "../server/http-helpers.js";
import {
  cleanPostContent,
  cleanupStoredMedia,
  computeMaterialDedupKey,
  computeTopicDedupKey,
  computeTopicHeatScore,
  isReservedLibraryName,
  normalizeLibraryTags,
  parseStoredMediaRefs,
} from "../server/library-media.js";
import { createDraftFromSource, importSourceIntoDraft } from "../server/material-bridge.js";
import { deleteMedia, mediaBytes, storeMedia } from "../server/media.js";
import { piVideoApprovalId, piVideoApprovalSchema, piVideoIdentity } from "../server/pi/image-approval.js";
import { mediaArtifact } from "../server/pi/presentation.js";
import { createStarExtension, starSystemPrompt } from "../server/pi/star-extension.js";
import { importReferenceToWorkspace, upsertDraftWorkspaceFile } from "../server/reference-import.js";
import { registerMaterialRoutes } from "../server/routes/materials.js";
import { registerTopicRoutes, saveTopicItemToMaterial } from "../server/routes/topics.js";
import { findReferences, readAsset, readReference, sourceAvailability, SourceError } from "../server/sources.js";
import { extractXhsLink, XhsError } from "../server/xhs.js";

const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a1uoAAAAASUVORK5CYII=",
  "base64",
);

describe("topics & materials library", () => {
  const testOwners: string[] = [];
  const createdMediaKeys: string[] = [];

  after(async () => {
    for (const ownerId of testOwners) {
      const drafts = await db.draft.findMany({ where: { ownerId }, select: { id: true } });
      const draftIds = drafts.map((d) => d.id);
      if (draftIds.length) {
        const mediaRows = await db.media.findMany({ where: { draftId: { in: draftIds } }, select: { objectKey: true } });
        const versions = await db.workspaceVersion.findMany({
          where: { file: { draftId: { in: draftIds } } },
          select: { objectKey: true },
        });
        for (const m of mediaRows) createdMediaKeys.push(m.objectKey);
        for (const v of versions) createdMediaKeys.push(v.objectKey);
        await db.draft.deleteMany({ where: { ownerId } });
      }
      const topicItems = await db.topicItem.findMany({ where: { ownerId }, select: { mediaRefs: true } });
      for (const item of topicItems) {
        for (const ref of parseStoredMediaRefs(item.mediaRefs)) createdMediaKeys.push(ref.objectKey);
      }
      const materialItems = await db.materialItem.findMany({ where: { ownerId }, select: { mediaRefs: true } });
      for (const item of materialItems) {
        for (const ref of parseStoredMediaRefs(item.mediaRefs)) createdMediaKeys.push(ref.objectKey);
      }
      await db.topicItem.deleteMany({ where: { ownerId } });
      await db.topicWatch.deleteMany({ where: { ownerId } });
      await db.topicCategory.deleteMany({ where: { ownerId } });
      await db.materialItem.deleteMany({ where: { ownerId } });
      await db.materialFolder.deleteMany({ where: { ownerId } });
      await db.userPreferences.deleteMany({ where: { ownerId } });
    }
    await Promise.allSettled([...new Set(createdMediaKeys)].map((k) => deleteMedia(k)));
    await db.$disconnect();
  });

  test("归一化、去重键与热度计算函数行为正确", () => {
    assert.equal(
      cleanPostContent("早八通勤好物推荐 #通勤穿搭[话题]# #图2[image_anchor]# #职场好物[话题]# \n\n\n第二段"),
      "早八通勤好物推荐\n\n第二段",
    );
    assert.equal(
      cleanPostContent("海报设计很不错#图2[image_anchor]#\n\n\n#小红书[话题]#"),
      "海报设计很不错",
    );
    assert.equal(
      cleanPostContent("都给我哥总整出地包天了 😂 [笑哭R] #哥斯拉大战金刚3：超新星之战[eoi]#"),
      "都给我哥总整出地包天了 😂 [笑哭R]",
    );
    assert.deepEqual(
      normalizeLibraryTags(["#通勤[话题]#", " 通勤 ", "好物", "好物"], 10),
      ["通勤", "好物"],
    );
    assert.equal(computeTopicHeatScore({ likes: 100, favorites: 50, comments: 10, shares: 5 }), 240);

    const k1 = computeTopicDedupKey({ sourceNoteId: "note-abc", title: "A", content: "B" });
    const k2 = computeTopicDedupKey({ sourceNoteId: "note-abc", title: "Changed", content: "Changed" });
    assert.equal(k1, "xhs:note-abc");
    assert.equal(k1, k2);

    const h1 = computeTopicDedupKey({ title: "  早八包 ", author: "Alice", content: "正文 #标签[话题]#" });
    const h2 = computeTopicDedupKey({ title: "早八包", author: "alice", content: "正文" });
    assert.equal(h1, h2);

    const m1 = computeMaterialDedupKey({ kind: "title", title: "爆款标题", content: "" });
    const m2 = computeMaterialDedupKey({ kind: "body", title: "爆款标题", content: "" });
    assert.notEqual(m1, m2);
  });

  test("第二张拆图失败时保留主素材副本，重试只补缺图", async (t) => {
    const ownerId = `split-${randomUUID()}`;
    testOwners.push(ownerId);
    const refs = [];
    for (let i = 0; i < 2; i++) {
      const objectKey = `topic-${randomUUID()}`;
      await storeMedia(objectKey, "image/png", TINY_PNG);
      refs.push({ objectKey, mime: "image/png", size: TINY_PNG.length });
    }
    const topic = await db.topicItem.create({
      data: { ownerId, dedupKey: randomUUID(), title: "拆图", content: "两张", mediaRefs: refs },
    });
    const create = db.materialItem.create;
    let failedKey = "";
    // Prisma delegates expose methods through a Proxy, without a method descriptor.
    t.after(() => { db.materialItem.create = create; });
    db.materialItem.create = ((args: Parameters<typeof create>[0]) => {
      if (args.data.dedupKey === `topic-img:${topic.id}:1`) {
        failedKey = parseStoredMediaRefs(args.data.mediaRefs)[0].objectKey;
        throw new Error("模拟拆图写入失败");
      }
      return create(args);
    }) as typeof create;
    await assert.rejects(saveTopicItemToMaterial(ownerId, topic.id, {}), /模拟拆图/);
    db.materialItem.create = create;
    const main = await db.materialItem.findFirstOrThrow({ where: { ownerId, kind: "post" } });
    const copies = parseStoredMediaRefs(main.mediaRefs);
    assert.equal(copies.length, 2);
    for (const copy of copies) assert.deepEqual(await mediaBytes(copy.objectKey), TINY_PNG);
    assert.ok(failedKey);
    await assert.rejects(mediaBytes(failedKey));
    const retry = await saveTopicItemToMaterial(ownerId, topic.id, {});
    assert.equal(retry.material.id, main.id);
    assert.equal(retry.created, false);
    assert.equal(retry.savedImagesCount, 2);
    assert.equal(await db.materialItem.count({ where: { ownerId, kind: "image" } }), 2);
  });

  test("按来源笔记复用同类素材，省略文件夹保留位置，显式传 null 才移出", async () => {
    const ownerId = `reuse-${randomUUID()}`;
    testOwners.push(ownerId);
    const sourceNoteId = randomUUID();
    const folder = await db.materialFolder.create({ data: { ownerId, name: "收藏" } });
    const existing = await db.materialItem.create({
      data: { ownerId, sourceNoteId, folderId: folder.id, kind: "title", dedupKey: randomUUID(), title: "旧标题" },
    });
    const topic = await db.topicItem.create({
      data: { ownerId, sourceNoteId, dedupKey: randomUUID(), title: "新标题", content: "正文" },
    });

    const linked = await saveTopicItemToMaterial(ownerId, topic.id, { kind: "title" });
    assert.equal(linked.created, false);
    assert.equal(linked.material.id, existing.id);
    assert.equal(linked.material.sourceTopicItemId, topic.id);
    assert.equal(linked.material.folderId, folder.id);
    assert.equal(linked.material.title, "旧标题");
    const saved = await db.topicItem.findUniqueOrThrow({ where: { id: topic.id } });
    assert.equal(saved.savedMaterialId, existing.id);

    const moved = await saveTopicItemToMaterial(ownerId, topic.id, { kind: "title", folderId: null });
    assert.equal(moved.material.id, existing.id);
    assert.equal(moved.material.folderId, null);
  });

  test("单独收藏图片区分无图片与源文件不可读，失败时不写入素材或关联", async () => {
    const ownerId = `image-${randomUUID()}`;
    testOwners.push(ownerId);
    const topic = await db.topicItem.create({ data: { ownerId, dedupKey: randomUUID(), title: "图片", content: "" } });
    const save = () => saveTopicItemToMaterial(ownerId, topic.id, { kind: "image" });
    await assert.rejects(save(), { code: "VALIDATION_ERROR", message: "该话题没有可收录的图片" });
    await db.topicItem.update({
      where: { id: topic.id },
      data: { mediaRefs: [{ objectKey: `missing-${randomUUID()}`, mime: "image/png", size: 1 }] },
    });
    await assert.rejects(save(), { code: "VALIDATION_ERROR", message: "该话题的图片暂不可用" });
    assert.equal(await db.materialItem.count({ where: { ownerId } }), 0);
    assert.equal((await db.topicItem.findUniqueOrThrow({ where: { id: topic.id } })).savedMaterialId, null);
  });

  test("并发收藏同一篇话题只创建一个主素材和一套可读取的配图", async () => {
    const ownerId = `concurrent-${randomUUID()}`;
    testOwners.push(ownerId);
    const objectKey = `topic-${randomUUID()}`;
    createdMediaKeys.push(objectKey);
    await storeMedia(objectKey, "image/png", TINY_PNG);
    const topic = await db.topicItem.create({
      data: {
        ownerId, dedupKey: randomUUID(), title: "并发收藏", content: "正文",
        mediaRefs: [{ objectKey, mime: "image/png", size: TINY_PNG.length }],
      },
    });
    const results = await Promise.all([
      saveTopicItemToMaterial(ownerId, topic.id, {}),
      saveTopicItemToMaterial(ownerId, topic.id, {}),
    ]);
    assert.equal(results.filter((result) => result.created).length, 1);
    assert.equal(results[0].material.id, results[1].material.id);
    assert.deepEqual(results.map((result) => result.savedImagesCount), [1, 1]);
    const rows = await db.materialItem.findMany({ where: { ownerId } });
    assert.deepEqual(rows.map((row) => row.kind).sort(), ["image", "post"]);
    for (const row of rows) {
      const [copy] = parseStoredMediaRefs(row.mediaRefs);
      assert.notEqual(copy.objectKey, objectKey);
      assert.deepEqual(await mediaBytes(copy.objectKey), TINY_PNG);
    }
  });

  test("TopicItem -> MaterialItem -> Draft -> Media 全链路存储隔离与跨模块写入", async (t) => {
    const ownerA = `test-m1-a-${randomUUID()}`;
    const ownerB = `test-m1-b-${randomUUID()}`;
    testOwners.push(ownerA, ownerB);

    const topicObjectKey = `topic-${randomUUID()}`;
    createdMediaKeys.push(topicObjectKey);
    await storeMedia(topicObjectKey, "image/png", TINY_PNG);

    const category = await db.topicCategory.create({
      data: { ownerId: ownerA, name: "通勤穿搭", keywords: ["通勤"] },
    });

    const topicItem = await db.topicItem.create({
      data: {
        ownerId: ownerA,
        categoryId: category.id,
        dedupKey: `xhs:test-${randomUUID()}`,
        sourceType: "xhs_link",
        sourceNoteId: `note-${randomUUID().slice(0, 8)}`,
        sourceUrl: "https://www.xiaohongshu.com/explore/test123",
        title: "早八人通勤托特包实测",
        content: "13寸电脑轻松装下，肩带不勒肩膀。",
        author: "测评小助手",
        tags: ["通勤穿搭", "好物"],
        likes: 320,
        heatScore: 500,
        mediaRefs: [{ objectKey: topicObjectKey, mime: "image/png", size: TINY_PNG.length, role: "cover" }],
      },
    });

    // Save TopicItem to MaterialItem (deduplicated + isolated media copy)
    const folder = await db.materialFolder.create({ data: { ownerId: ownerA, name: "爆款参考" } });
    const saved1 = await saveTopicItemToMaterial(ownerA, topicItem.id, { folderId: folder.id, kind: "post" });
    assert.equal(saved1.created, true);
    assert.equal(saved1.material.mediaCount, 1);
    assert.equal(saved1.savedImagesCount, 1);

    const saved2 = await saveTopicItemToMaterial(ownerA, topicItem.id, { folderId: folder.id, kind: "post" });
    assert.equal(saved2.created, false);
    assert.equal(saved2.material.id, saved1.material.id);

    const folder2 = await db.materialFolder.create({ data: { ownerId: ownerA, name: "漫威" } });
    const moved = await saveTopicItemToMaterial(ownerA, topicItem.id, { folderId: folder2.id, kind: "post" });
    assert.equal(moved.created, false);
    assert.equal(moved.material.id, saved1.material.id);
    assert.equal(moved.material.folderId, folder2.id);

    const splitImgRow = await db.materialItem.findFirst({
      where: { ownerId: ownerA, sourceTopicItemId: topicItem.id, kind: "image" },
    });
    assert.ok(splitImgRow);
    assert.equal(splitImgRow.folderId, folder2.id);
    const splitImgRefs = parseStoredMediaRefs(splitImgRow.mediaRefs);
    if (splitImgRefs[0]) createdMediaKeys.push(splitImgRefs[0].objectKey);

    const matRow = await db.materialItem.findUniqueOrThrow({ where: { id: saved1.material.id } });
    const matRefs = parseStoredMediaRefs(matRow.mediaRefs);
    assert.equal(matRefs.length, 1);
    assert.notEqual(matRefs[0]!.objectKey, topicObjectKey);
    createdMediaKeys.push(matRefs[0]!.objectKey);

    // Deleting TopicItem & its media MUST NOT break MaterialItem's copied media
    await db.topicItem.delete({ where: { id: topicItem.id } });
    await cleanupStoredMedia([{ objectKey: topicObjectKey, mime: "image/png", size: TINY_PNG.length }]);
    const matImageBytes = await mediaBytes(matRefs[0]!.objectKey);
    assert.ok(matImageBytes.equals(TINY_PNG));

    // Sources DB query + ownerId isolation
    assert.deepEqual(sourceAvailability(), { topics: true, assets: true });
    const refsA = await findReferences({ q: "托特包", source: "materials" }, ownerA);
    assert.equal(refsA.items.length, 2);
    assert.ok(refsA.items.some((item) => item.id === matRow.id && item.origin === "material"));

    const refsB = await findReferences({ q: "托特包", source: "all" }, ownerB);
    assert.equal(refsB.items.length, 0);

    await assert.rejects(
      () => readReference(matRow.id, ownerB),
      (err: unknown) => err instanceof SourceError && err.status === 404,
    );

    const assetText = await readAsset(matRow.id, ownerA);
    assert.equal(assetText.type, "text");
    assert.match(assetText.content.text, /早八人通勤托特包实测/);

    // Create draft from source (rewrite) + import cover_image + append original_facts
    const fromSource = await createDraftFromSource(ownerA, {
      materialId: matRow.id,
      mode: "rewrite",
    });
    assert.equal(fromSource.draft.data.settings.mode, "rewrite");
    assert.match(fromSource.draft.data.settings.reference, /13寸电脑轻松装下/);
    assert.ok(fromSource.imported.piPath.startsWith("materials/"));
    assert.ok(!fromSource.imported.piPath.startsWith("references/"));

    const savedNote = { title: "已保存", body: "保存版", tags: [] };
    const previousNote = { ...savedNote, body: "上一版", recordedAt: new Date().toISOString() };
    await db.draft.update({ where: { id: fromSource.draft.id }, data: {
      savedData: { ...fromSource.draft.data, ...savedNote }, savedAt: new Date(), previousNote,
    } });
    const oldToken = env.piRunnerToken;
    env.piRunnerToken = "test-only";
    t.after(() => { env.piRunnerToken = oldToken; });
    let failImage = true;
    t.mock.method(globalThis, "fetch", async (_url, init) => {
      const file = JSON.parse(init.body).files[0];
      return Response.json({}, { status: failImage && file.path.endsWith(".png") ? 503 : 200 });
    });
    const input = { materialId: matRow.id, intent: "workspace_reference" as const };
    const partial = await importSourceIntoDraft(ownerA, fromSource.draft.id, input);
    assert.equal(partial.syncedImages, 0);
    assert.equal(partial.piSynced, false);
    assert.match(partial.piNotice ?? "", /0\/1/);
    const draft = { id: fromSource.draft.id, ownerId: ownerA, revision: fromSource.draft.revision };
    const settings = fromSource.draft.data.settings;
    const imageName = "xhs-ref-test-图1.png";
    await upsertDraftWorkspaceFile(draft, imageName, "image/png", TINY_PNG, `xhs-ref/${imageName}`);
    const referenceSettings = draftSchema.parse({ ...fromSource.draft.data, settings: { ...settings,
      referenceMeta: {
        platform: "xiaohongshu", noteId: "ref-test", url: "https://www.xiaohongshu.com/explore/ref-test",
        noteType: "image", images: [{ url: "https://example.org/image.png", sig: "a".repeat(64), role: "media" }],
      },
    } }).settings;
    const partialReference = await importReferenceToWorkspace(draft, referenceSettings);
    assert.equal(partialReference.imageRefs.length, 1);
    assert.deepEqual(partialReference.imagePaths, []);
    assert.equal(partialReference.piSynced, false);
    assert.match(partialReference.piNotice ?? "", /0\/1/);
    failImage = false;
    const completeReference = await importReferenceToWorkspace(draft, referenceSettings);
    assert.equal(completeReference.piSynced, true);
    assert.deepEqual(completeReference.imagePaths, [`xhs-ref/${imageName}`]);
    const complete = await importSourceIntoDraft(ownerA, fromSource.draft.id, input);
    assert.equal(complete.syncedImages, 1);
    assert.equal(complete.piSynced, true);
    assert.equal(complete.piNotice, undefined);

    const coverRes = await importSourceIntoDraft(ownerA, fromSource.draft.id, {
      materialId: matRow.id,
      intent: "cover_image",
    });
    assert.deepEqual(coverRes.draft.savedNote, savedNote);
    assert.deepEqual(coverRes.draft.previousNote, previousNote);
    assert.ok(coverRes.mediaId);
    assert.equal(coverRes.coverId, coverRes.mediaId);
    assert.ok(draftSchema.safeParse(coverRes.draft.data).success);

    // Deleting MaterialItem & its media MUST NOT break Draft's cover Media
    await db.materialItem.delete({ where: { id: matRow.id } });
    await cleanupStoredMedia(matRefs);
    const draftMedia = await db.media.findUniqueOrThrow({ where: { id: coverRes.mediaId! } });
    const draftImgBytes = await mediaBytes(draftMedia.objectKey);
    assert.ok(draftImgBytes.equals(TINY_PNG));
  });

  test("star_search_materials / star_search_topics / star_import_material 工具注册与字长保护", async () => {
    type RegisteredTool = {
      name: string;
      execute: (id: string, params: unknown) => Promise<{ content: { type: string; text: string }[] }>;
    };
    const tools = new Map<string, RegisteredTool>();
    const longExcerpt = "这是一条非常长的卖点测试描述。".repeat(300);

    const extension = createStarExtension({
      draftId: "11111111-1111-4111-8111-111111111111",
      async readNote() {
        return {
          title: "", body: "", tags: [], revision: 1,
          facts: "", audience: "", mode: "original", topic: "", referenceTitle: null,
        };
      },
      async stageNote() {
        return { runId: "22222222-2222-4222-8222-222222222222", revision: 1 };
      },
      async askUser() {
        return { answers: {}, useRecommended: true };
      },
      async searchMaterials() {
        return {
          total: 20,
          items: Array.from({ length: 20 }, (_, i) => ({
            id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
            kind: "selling_point",
            title: `卖点 ${i}`,
            summary: "摘要",
            contentExcerpt: longExcerpt,
            tags: ["通勤"],
            author: "tester",
            likes: 100 + i,
            hasImages: false,
            mediaCount: 0,
            updatedAt: new Date().toISOString(),
          })),
        };
      },
      async searchTopics() {
        return {
          total: 1,
          items: [{
            id: "33333333-3333-4333-8333-333333333333",
            title: "热点话题笔记",
            contentExcerpt: "热门趋势结构",
            author: "博主A",
            likes: 880,
            favorites: 220,
            comments: 30,
            tags: ["热门"],
            sourceUrl: null,
            publishedAt: null,
            mediaCount: 0,
          }],
        };
      },
      async importMaterial(input) {
        return {
          ok: true,
          draftRevision: 2,
          intent: input.intent ?? "workspace_reference",
          workspaceFile: {
            fileId: "44444444-4444-4444-8444-444444444444",
            versionId: "55555555-5555-4555-8555-555555555555",
            version: 1,
            name: "mat-test.md",
            mime: "text/markdown",
          },
          piSynced: true,
          piPath: "materials/mat-test.md",
          mediaId: null,
          summary: "已写入 materials/mat-test.md",
        };
      },
    });

    extension.factory({
      registerTool(tool: RegisteredTool) {
        tools.set(tool.name, tool);
      },
    } as unknown as ExtensionAPI);

    const searchMat = tools.get("star_search_materials")!;
    const searchTop = tools.get("star_search_topics")!;
    const importMat = tools.get("star_import_material")!;
    assert.ok(searchMat && searchTop && importMat);

    const matRes = await searchMat.execute("m1", { q: "卖点", limit: 20 });
    assert.ok(matRes.content[0]!.text.length <= 11_000);

    const topRes = await searchTop.execute("t1", { q: "热点" });
    assert.match(topRes.content[0]!.text, /热点话题笔记/);

    const impRes = await importMat.execute("i1", {
      materialId: "66666666-6666-4666-8666-666666666666",
      intent: "workspace_reference",
    });
    assert.match(impRes.content[0]!.text, /materials\/mat-test\.md/);
    assert.match(starSystemPrompt(), /素材库与话题库联动规则/);
  });

  test("关键词依然可读，同步接口已经退役", async () => {
    const ownerId = `test-m1-retired-sync-${randomUUID()}`;
    testOwners.push(ownerId);

    const watch = await db.topicWatch.create({
      data: {
        ownerId,
        keyword: "通勤托特包测评",
        lastStatus: "queued",
      },
    });

    const app = Fastify();
    registerTopicRoutes(app, { owner: async () => ownerId });
    const base = "/v1/creation/topics";
    try {
      const list = await app.inject({ url: `${base}/watches` });
      assert.equal(list.statusCode, 200);
      assert.equal(list.json().items[0].id, watch.id);
      assert.equal((await app.inject({ method: "POST", url: `${base}/watches/${watch.id}/sync`, payload: {} })).statusCode, 404);
      assert.equal((await app.inject({ url: `${base}/sync-jobs` })).statusCode, 404);
      assert.equal((await app.inject({ url: `${base}/sync-jobs/${randomUUID()}` })).statusCode, 404);
      assert.deepEqual(await db.topicWatch.findUniqueOrThrow({ where: { id: watch.id } }), watch);
    } finally {
      await app.close();
    }
  });

  test("标签大小写/全角符号归一化、多 kind 收藏去重与 XHS 链接提取边界修复", async () => {
    assert.deepEqual(
      normalizeLibraryTags(["#Tag[话题]#", "##Tag[话题]#", "#Trailing#", "＃全角#", "Tag", "tag", "   ", "tag"], 20),
      ["Tag", "Trailing", "全角"],
    );
    assert.equal(isReservedLibraryName(" all "), true);
    assert.equal(isReservedLibraryName("UNCATEGORIZED"), true);
    assert.equal(isReservedLibraryName("全部"), true);
    assert.equal(isReservedLibraryName("未分类"), true);
    assert.equal(isReservedLibraryName("通勤好物"), false);

    assert.equal(
      extractXhsLink("参考 https://example.com 和 xhslink.com/o/xyz123"),
      "https://xhslink.com/o/xyz123",
    );
    assert.equal(
      extractXhsLink("链接 http://xhslink.com/a/abc123：快来看"),
      "http://xhslink.com/a/abc123",
    );
    assert.equal(
      extractXhsLink("看下（https://www.xiaohongshu.com/explore/66abcdef0123456789abcdef】、推荐）"),
      "https://www.xiaohongshu.com/explore/66abcdef0123456789abcdef",
    );
    assert.equal(
      extractXhsLink("看这个xhslink.com/a/abc123、好东西"),
      "https://xhslink.com/a/abc123",
    );
    assert.equal(
      extractXhsLink("戳👉xhslink.com/a/abc123，推荐"),
      "https://xhslink.com/a/abc123",
    );
    assert.equal(
      extractXhsLink("小红书www.xiaohongshu.com/explore/66abcdef0123456789abcdef【推荐】"),
      "https://www.xiaohongshu.com/explore/66abcdef0123456789abcdef",
    );
    assert.equal(
      extractXhsLink("小红书https://www.xiaohongshu.com/explore/66abcdef0123456789abcdef【推荐】"),
      "https://www.xiaohongshu.com/explore/66abcdef0123456789abcdef",
    );
    assert.equal(
      extractXhsLink("看这个xhslink.com/a/abc123【推荐】"),
      "https://xhslink.com/a/abc123",
    );
    assert.equal(
      extractXhsLink("分享xhslink.com/a/abc123「推荐」(好物)[必看]?ref=1"),
      "https://xhslink.com/a/abc123",
    );
    assert.equal(
      extractXhsLink("https://www.xiaohongshu.com/explore/66abcdef0123456789abcdef?xsec_token=tok1&xsec_source=pc_feed【推荐】"),
      "https://www.xiaohongshu.com/explore/66abcdef0123456789abcdef?xsec_token=tok1&xsec_source=pc_feed",
    );
    for (const spoofed of [
      "evilxhslink.com/a/abc123",
      "sub.xhslink.com/a/abc123",
      "https://evil.com/xhslink.com/a/abc123",
      "https://evil.com/?q=xhslink.com/a/abc123",
      "https://user:pass@www.xiaohongshu.com/explore/66abcdef",
    ]) {
      assert.throws(
        () => extractXhsLink(spoofed),
        (err: unknown) => err instanceof XhsError && err.status === 400 && err.code === "INVALID_XHS_LINK",
      );
    }

    const ownerId = `test-m1-kind-${randomUUID()}`;
    testOwners.push(ownerId);
    const topicItem = await db.topicItem.create({
      data: {
        ownerId,
        dedupKey: `xhs:kind-${randomUUID()}`,
        sourceType: "xhs_link",
        sourceNoteId: `note-${randomUUID().slice(0, 8)}`,
        sourceUrl: "https://www.xiaohongshu.com/explore/kindtest",
        title: "多类型收藏标题",
        content: "多类型收藏正文内容",
        author: "测评作者",
        tags: ["好物"],
        likes: 210,
        favorites: 55,
        comments: 12,
        shares: 4,
        heatScore: 300,
      },
    });

    const postSave = await saveTopicItemToMaterial(ownerId, topicItem.id, { kind: "post" });
    assert.equal(postSave.created, true);
    assert.equal(postSave.material.kind, "post");

    const postSaveDup = await saveTopicItemToMaterial(ownerId, topicItem.id, { kind: "post" });
    assert.equal(postSaveDup.created, false);
    assert.equal(postSaveDup.material.id, postSave.material.id);

    const titleSave = await saveTopicItemToMaterial(ownerId, topicItem.id, { kind: "title" });
    assert.equal(titleSave.created, true);
    assert.equal(titleSave.material.kind, "title");
    assert.notEqual(titleSave.material.id, postSave.material.id);

    const titleSaveDup = await saveTopicItemToMaterial(ownerId, topicItem.id, { kind: "title" });
    assert.equal(titleSaveDup.created, false);
    assert.equal(titleSaveDup.material.id, titleSave.material.id);

    const draftFromTopic = await createDraftFromSource(ownerId, {
      topicItemId: topicItem.id,
      mode: "rewrite",
    });
    assert.ok(draftFromTopic.draft.data.settings.referenceMeta !== null);
    assert.equal(draftFromTopic.draft.data.settings.referenceMeta?.author, "测评作者");
    assert.equal(draftFromTopic.draft.data.settings.referenceMeta?.likes, 210);
    assert.equal(draftFromTopic.draft.data.settings.referenceMeta?.url, "https://www.xiaohongshu.com/explore/kindtest");
    assert.equal(draftFromTopic.draft.data.settings.referenceMeta?.noteId, topicItem.sourceNoteId);
  });

  test("star_import_material 在超大返回体下仍输出 <= 10500 字符的合法 JSON", async () => {
    type RegisteredTool = {
      name: string;
      execute: (id: string, params: unknown) => Promise<{ content: { type: string; text: string }[] }>;
    };
    const tools = new Map<string, RegisteredTool>();
    const huge = "超长测试内容".repeat(3000);
    const extension = createStarExtension({
      draftId: "11111111-1111-4111-8111-111111111111",
      async readNote() {
        return {
          title: "", body: "", tags: [], revision: 1,
          facts: "", audience: "", mode: "original", topic: "", referenceTitle: null,
        };
      },
      async stageNote() {
        return { runId: "22222222-2222-4222-8222-222222222222", revision: 1 };
      },
      async askUser() {
        return { answers: {}, useRecommended: true };
      },
      async importMaterial() {
        return {
          ok: true,
          draftRevision: 3,
          intent: "workspace_reference",
          workspaceFile: {
            fileId: "44444444-4444-4444-8444-444444444444",
            versionId: "55555555-5555-4555-8555-555555555555",
            version: 1,
            name: `mat-${huge.slice(0, 120)}.md`,
            mime: "text/markdown",
          },
          piSynced: true,
          piPath: "materials/mat-huge.md",
          mediaId: null,
          summary: huge,
        };
      },
    });
    extension.factory({
      registerTool(tool: RegisteredTool) {
        tools.set(tool.name, tool);
      },
    } as unknown as ExtensionAPI);

    const importTool = tools.get("star_import_material")!;
    const res = await importTool.execute("huge-1", {
      materialId: "66666666-6666-4666-8666-666666666666",
      intent: "workspace_reference",
    });
    const rawText = res.content[0]!.text;
    assert.ok(rawText.length <= 10_500);
    const parsed = JSON.parse(rawText) as { ok?: boolean; truncated?: boolean };
    assert.equal(parsed.ok, true);
    assert.equal(parsed.truncated, true);
  });

  test("跨租户 FK 隔离、保留名校验、批量文件夹校验与 import 分类冲突处理", async () => {
    const ownerA = `test-m1-fk-a-${randomUUID()}`;
    const ownerB = `test-m1-fk-b-${randomUUID()}`;
    testOwners.push(ownerA, ownerB);

    const app = Fastify();
    app.setErrorHandler((error, _req, reply) => {
      if (error instanceof ApiError) return reply.code(error.statusCode).send({ code: error.code, message: error.message });
      if (error instanceof z.ZodError) return reply.code(400).send({ code: "VALIDATION_ERROR", message: error.issues[0]?.message });
      return reply.code(500).send({ code: "INTERNAL", message: String(error) });
    });
    const owner = async (req: { headers: Record<string, unknown> }) => String(req.headers["x-test-owner"] ?? "");
    registerTopicRoutes(app, { owner });
    registerMaterialRoutes(app, { owner });
    await app.ready();

    try {
      const catA = await db.topicCategory.create({ data: { ownerId: ownerA, name: "A分类", keywords: ["a"] } });
      const watchA = await db.topicWatch.create({ data: { ownerId: ownerA, keyword: "A追踪" } });
      const folderA = await db.materialFolder.create({ data: { ownerId: ownerA, name: "A目录" } });
      const itemB = await db.topicItem.create({
        data: { ownerId: ownerB, dedupKey: `b-${randomUUID()}`, sourceType: "manual", title: "B条目", content: "正文" },
      });

      // 1. PATCH /topics/items/:id cross-tenant watchId -> 404
      const patchWatchRes = await app.inject({
        method: "PATCH",
        url: `/v1/creation/topics/items/${itemB.id}`,
        headers: { "x-test-owner": ownerB },
        payload: { watchId: watchA.id },
      });
      assert.equal(patchWatchRes.statusCode, 404);
      const itemBAfter = await db.topicItem.findUniqueOrThrow({ where: { id: itemB.id } });
      assert.equal(itemBAfter.watchId, null);

      // 2. POST /topics/items/import cross-tenant categoryId -> 404 & 0 items created
      const importTopicRes = await app.inject({
        method: "POST",
        url: "/v1/creation/topics/items/import",
        headers: { "x-test-owner": ownerB },
        payload: { items: [{ title: "跨租户导入", categoryId: catA.id }] },
      });
      assert.equal(importTopicRes.statusCode, 404);
      assert.equal(await db.topicItem.count({ where: { ownerId: ownerB, title: "跨租户导入" } }), 0);

      // 2b. POST /topics/items/import slug->id mapping & P2002 conflict -> 409
      const legacySlug = randomUUID();
      const mappedImportRes = await app.inject({
        method: "POST",
        url: "/v1/creation/topics/items/import",
        headers: { "x-test-owner": ownerB },
        payload: {
          categories: [{ id: legacySlug, name: "映射分类" }],
          items: [{ title: "映射条目", categoryId: legacySlug }],
        },
      });
      assert.equal(mappedImportRes.statusCode, 201);
      const mappedBody = mappedImportRes.json() as { items: Array<{ categoryId: string | null }> };
      assert.ok(mappedBody.items[0]?.categoryId && mappedBody.items[0].categoryId !== legacySlug);

      await db.topicCategory.create({ data: { ownerId: ownerB, name: "已有分类甲", slug: null } });
      await db.topicCategory.create({ data: { ownerId: ownerB, name: "已有分类乙", slug: "taken-slug" } });
      const slugCollisionRes = await app.inject({
        method: "POST",
        url: "/v1/creation/topics/items/import",
        headers: { "x-test-owner": ownerB },
        payload: {
          categories: [
            { name: "待回滚新分类" },
            { id: "taken-slug", name: "已有分类甲" },
          ],
          items: [],
        },
      });
      assert.equal(slugCollisionRes.statusCode, 409);
      assert.equal(await db.topicCategory.count({ where: { ownerId: ownerB, name: "待回滚新分类" } }), 0);

      for (const badImportName of ["all", "全部", "未分类", "Uncategorized"]) {
        const reservedImportRes = await app.inject({
          method: "POST",
          url: "/v1/creation/topics/items/import",
          headers: { "x-test-owner": ownerB },
          payload: {
            categories: [{ name: badImportName }],
            items: [{ title: "不应被导入的条目" }],
          },
        });
        assert.equal(reservedImportRes.statusCode, 400);

        const reservedImportIdRes = await app.inject({
          method: "POST",
          url: "/v1/creation/topics/items/import",
          headers: { "x-test-owner": ownerB },
          payload: {
            categories: [{ id: badImportName, name: "合法分类名" }],
            items: [{ title: "不应被导入的条目" }],
          },
        });
        assert.equal(reservedImportIdRes.statusCode, 400);
      }
      assert.equal(await db.topicCategory.count({ where: { ownerId: ownerB, name: "合法分类名" } }), 0);
      assert.equal(await db.topicItem.count({ where: { ownerId: ownerB, title: "不应被导入的条目" } }), 0);

      // 3. POST /materials/import cross-tenant folderId -> 404 & 0 items created
      const importMatRes = await app.inject({
        method: "POST",
        url: "/v1/creation/materials/import",
        headers: { "x-test-owner": ownerB },
        payload: { items: [{ title: "跨租户素材", folderId: folderA.id }] },
      });
      assert.equal(importMatRes.statusCode, 404);
      assert.equal(await db.materialItem.count({ where: { ownerId: ownerB, title: "跨租户素材" } }), 0);

      // 4. POST /topics/items/batch save_material cross-tenant folderId -> 404
      const batchSaveRes = await app.inject({
        method: "POST",
        url: "/v1/creation/topics/items/batch",
        headers: { "x-test-owner": ownerB },
        payload: { ids: [itemB.id], action: "save_material", folderId: folderA.id },
      });
      assert.equal(batchSaveRes.statusCode, 404);

      // 5. Reserved category & folder names -> 400 on POST and PATCH
      const catB = await db.topicCategory.create({ data: { ownerId: ownerB, name: "正常分类" } });
      const folderB = await db.materialFolder.create({ data: { ownerId: ownerB, name: "正常目录" } });
      for (const badName of ["all", " ALL ", "Uncategorized", "全部", "未分类"]) {
        const cPost = await app.inject({
          method: "POST",
          url: "/v1/creation/topics/categories",
          headers: { "x-test-owner": ownerB },
          payload: { name: badName },
        });
        assert.equal(cPost.statusCode, 400);

        const cPatch = await app.inject({
          method: "PATCH",
          url: `/v1/creation/topics/categories/${catB.id}`,
          headers: { "x-test-owner": ownerB },
          payload: { name: badName },
        });
        assert.equal(cPatch.statusCode, 400);

        const fPost = await app.inject({
          method: "POST",
          url: "/v1/creation/materials/folders",
          headers: { "x-test-owner": ownerB },
          payload: { name: badName },
        });
        assert.equal(fPost.statusCode, 400);

        const fPatch = await app.inject({
          method: "PATCH",
          url: `/v1/creation/materials/folders/${folderB.id}`,
          headers: { "x-test-owner": ownerB },
          payload: { name: badName },
        });
        assert.equal(fPatch.statusCode, 400);
      }
    } finally {
      await app.close();
    }
  });

  test("POST /v1/creation/materials/upload 对截断流、缺失边界与超限文件返回结构化 400/413", async () => {
    const ownerId = `test-m1-multipart-${randomUUID()}`;
    testOwners.push(ownerId);

    const app = Fastify({ bodyLimit: 128 * 1024 });
    await app.register(multipart, { limits: { files: 1, parts: 20, fileSize: 10 * 1024 * 1024 } });
    app.setErrorHandler((error, _req, reply) => {
      if (error instanceof ApiError) return reply.code(error.statusCode).send({ code: error.code, message: error.message });
      if (error instanceof z.ZodError) return reply.code(400).send({ code: "VALIDATION_ERROR", message: error.issues[0]?.message });
      if ((error as { statusCode?: number }).statusCode === 413) {
        return reply.code(413).send({ code: "FILE_TOO_LARGE", message: "文件过大，最多支持 10 MB" });
      }
      return reply.code(503).send({ code: "SERVICE_UNAVAILABLE", message: String(error) });
    });
    registerMaterialRoutes(app, { owner: async () => ownerId });
    await app.ready();

    try {
      const boundary = "----TestTruncatedBoundary123";
      const truncatedBody = Buffer.concat([
        Buffer.from(
          `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="cut.png"\r\nContent-Type: image/png\r\n\r\n`,
        ),
        TINY_PNG.subarray(0, 20),
      ]);
      const truncatedRes = await app.inject({
        method: "POST",
        url: "/v1/creation/materials/upload",
        headers: {
          "content-type": `multipart/form-data; boundary=${boundary}`,
        },
        payload: truncatedBody,
      });
      assert.equal(truncatedRes.statusCode, 400);
      assert.equal((truncatedRes.json() as { code?: string }).code, "MULTIPART_TRUNCATED");

      const truncatedOverLimitRes = await app.inject({
        method: "POST",
        url: "/v1/creation/materials/upload",
        headers: {
          "content-type": `multipart/form-data; boundary=${boundary}`,
          "content-length": String(50 * 1024 * 1024 + 2048),
        },
        payload: truncatedBody,
      });
      assert.equal(truncatedOverLimitRes.statusCode, 413);
      assert.equal((truncatedOverLimitRes.json() as { code?: string }).code, "FILE_TOO_LARGE");

      const noBoundaryRes = await app.inject({
        method: "POST",
        url: "/v1/creation/materials/upload",
        headers: {
          "content-type": "multipart/form-data",
        },
        payload: Buffer.from("invalid"),
      });
      assert.equal(noBoundaryRes.statusCode, 400);
      assert.equal((noBoundaryRes.json() as { code?: string }).code, "MULTIPART_TRUNCATED");
    } finally {
      await app.close();
    }
  });

  test("GET /v1/creation/materials?kind=snippet 与 POST /v1/creation/materials/batch 行为及租户隔离正确", async () => {
    const ownerA = `test-m1-batch-a-${randomUUID()}`;
    const ownerB = `test-m1-batch-b-${randomUUID()}`;
    testOwners.push(ownerA, ownerB);

    const app = Fastify();
    app.setErrorHandler((error, _req, reply) => {
      if (error instanceof ApiError) return reply.code(error.statusCode).send({ code: error.code, message: error.message });
      if (error instanceof z.ZodError) return reply.code(400).send({ code: "VALIDATION_ERROR", message: error.issues[0]?.message });
      return reply.code(500).send({ code: "INTERNAL_ERROR", message: String(error) });
    });
    registerMaterialRoutes(app, {
      owner: async (req) => String(req.headers["x-test-owner"] ?? ""),
    });
    await app.ready();

    try {
      const folderA = await db.materialFolder.create({ data: { ownerId: ownerA, name: "文件夹A" } });
      const folderB = await db.materialFolder.create({ data: { ownerId: ownerB, name: "文件夹B" } });
      const topicA = await db.topicItem.create({
        data: {
          ownerId: ownerA,
          dedupKey: `batch-topic-${randomUUID()}`,
          title: "关联话题",
          content: "正文",
        },
      });

      const mTitle = await db.materialItem.create({
        data: { ownerId: ownerA, dedupKey: `t-${randomUUID()}`, kind: "title", title: "爆款标题模板", content: "标题正文" },
      });
      const mSelling = await db.materialItem.create({
        data: { ownerId: ownerA, dedupKey: `s-${randomUUID()}`, kind: "selling_point", title: "轻量化卖点", content: "380克" },
      });
      const mPost = await db.materialItem.create({
        data: {
          ownerId: ownerA,
          dedupKey: `p-${randomUUID()}`,
          kind: "post",
          title: "完整笔记参考",
          content: "参考正文",
          sourceTopicItemId: topicA.id,
        },
      });
      await db.topicItem.update({ where: { id: topicA.id }, data: { savedMaterialId: mPost.id } });

      // 1. kind=snippet aggregates title, body, selling_point and excludes post/image
      const snippetRes = await app.inject({
        method: "GET",
        url: "/v1/creation/materials?kind=snippet",
        headers: { "x-test-owner": ownerA },
      });
      assert.equal(snippetRes.statusCode, 200);
      const snippetJson = snippetRes.json() as { items: Array<{ id: string }>; facets: { kinds: Record<string, number> } };
      const snippetIds = new Set(snippetJson.items.map((i) => i.id));
      assert.ok(snippetIds.has(mTitle.id) && snippetIds.has(mSelling.id) && !snippetIds.has(mPost.id));
      assert.equal(snippetJson.facets.kinds.snippet, 2);

      // 2. Cross-tenant folderId rejected with 404
      const crossMoveRes = await app.inject({
        method: "POST",
        url: "/v1/creation/materials/batch",
        headers: { "x-test-owner": ownerA },
        payload: { ids: [mTitle.id], action: "move_folder", folderId: folderB.id },
      });
      assert.equal(crossMoveRes.statusCode, 404);

      // 3. Batch move_folder moves ownerA items
      const moveRes = await app.inject({
        method: "POST",
        url: "/v1/creation/materials/batch",
        headers: { "x-test-owner": ownerA },
        payload: { ids: [mTitle.id, mSelling.id], action: "move_folder", folderId: folderA.id },
      });
      assert.equal(moveRes.statusCode, 200);
      assert.equal((moveRes.json() as { affected: number }).affected, 2);
      const movedCount = await db.materialItem.count({ where: { ownerId: ownerA, folderId: folderA.id } });
      assert.equal(movedCount, 2);

      // 4. Batch delete unlinks TopicItem.savedMaterialId and ignores other owner's items
      const mOther = await db.materialItem.create({
        data: { ownerId: ownerB, dedupKey: `o-${randomUUID()}`, kind: "body", title: "别人家的素材", content: "不可删" },
      });
      const delRes = await app.inject({
        method: "POST",
        url: "/v1/creation/materials/batch",
        headers: { "x-test-owner": ownerA },
        payload: { ids: [mPost.id, mOther.id], action: "delete" },
      });
      assert.equal(delRes.statusCode, 200);
      assert.equal((delRes.json() as { affected: number }).affected, 1);

      const refreshedTopic = await db.topicItem.findUniqueOrThrow({ where: { id: topicA.id } });
      assert.equal(refreshedTopic.savedMaterialId, null);
      assert.ok(await db.materialItem.findUnique({ where: { id: mOther.id } }));
    } finally {
      await app.close();
    }
  });

  test("POST /v1/creation/topics/items/import-link 支持手动补全入库、当即新建分类与链接校验", async () => {
    const ownerId = `test-m1-link-${randomUUID()}`;
    testOwners.push(ownerId);

    const app = Fastify();
    app.setErrorHandler((error, _req, reply) => {
      if (error instanceof XhsError) return reply.code(error.status).send({ code: error.code, message: error.message });
      if (error instanceof ApiError) return reply.code(error.statusCode).send({ code: error.code, message: error.message });
      if (error instanceof z.ZodError) return reply.code(400).send({ code: "VALIDATION_ERROR", message: error.issues[0]?.message });
      return reply.code(500).send({ code: "INTERNAL_ERROR", message: String(error) });
    });
    registerTopicRoutes(app, { owner: async () => ownerId });
    await app.ready();

    try {
      const badLinkRes = await app.inject({
        method: "POST",
        url: "/v1/creation/topics/items/import-link",
        payload: { urlText: "这不是小红书链接" },
      });
      assert.equal(badLinkRes.statusCode, 400);

      const noteId = "65f1234567890abcdef12345";
      const res = await app.inject({
        method: "POST",
        url: "/v1/creation/topics/items/import-link",
        payload: {
          urlText: `看这篇笔记 https://www.xiaohongshu.com/explore/${noteId}?xsec_token=demo`,
          newCategoryName: "电影海报",
          manual: {
            title: "哥斯拉海报吐槽",
            content: "都整出地包天了 [笑哭R] #哥斯拉[eoi]#",
            tags: ["海报", "吐槽"],
          },
        },
      });
      assert.equal(res.statusCode, 201);
      const body = res.json() as { created: boolean; item: { categoryId: string | null; content: string; sourceNoteId: string | null } };
      assert.equal(body.created, true);
      assert.ok(body.item.categoryId);
      assert.equal(body.item.sourceNoteId, noteId);
      assert.equal(body.item.content, "都整出地包天了 [笑哭R]");
    } finally {
      await app.close();
    }
  });

  test("GET ?kind=copy 仅返回文案且 POST /upload 支持 MP4 视频上传与 10MB 图片校验", async () => {
    const ownerId = `test-copy-video-${randomUUID()}`;
    testOwners.push(ownerId);

    const app = Fastify({ bodyLimit: 55 * 1024 * 1024 });
    await app.register(multipart, { limits: { files: 1, parts: 20, fileSize: 50 * 1024 * 1024 } });
    app.setErrorHandler((error, _req, reply) => {
      if (error instanceof ApiError) return reply.code(error.statusCode).send({ code: error.code, message: error.message });
      if (error instanceof z.ZodError) return reply.code(400).send({ code: "VALIDATION_ERROR", message: error.issues[0]?.message });
      if ((error as { statusCode?: number }).statusCode === 413) {
        return reply.code(413).send({ code: "FILE_TOO_LARGE", message: "文件过大" });
      }
      return reply.code(500).send({ code: "INTERNAL_ERROR", message: String(error) });
    });
    registerMaterialRoutes(app, { owner: async () => ownerId });
    await app.ready();

    try {
      const folder = await db.materialFolder.create({ data: { ownerId, name: "混剪目录" } });
      const copyRes = await app.inject({
        method: "POST",
        url: "/v1/creation/materials",
        payload: { kind: "body", title: "测试文案", content: "正文内容", tags: ["测"], folderId: folder.id },
      });
      assert.equal(copyRes.statusCode, 201);

      const TINY_MP4 = Buffer.concat([
        Buffer.from([0, 0, 0, 24]),
        Buffer.from("ftypisom"),
        Buffer.from([0, 0, 2, 0]),
        Buffer.from("isomiso2mp41"),
        Buffer.from([0, 0, 0, 8]),
        Buffer.from("mdat"),
      ]);
      const mp4Boundary = "----TestMp4Boundary";
      const mp4Body = Buffer.concat([
        Buffer.from(
          `--${mp4Boundary}\r\nContent-Disposition: form-data; name="kind"\r\n\r\nvideo\r\n` +
          `--${mp4Boundary}\r\nContent-Disposition: form-data; name="folderId"\r\n\r\n${folder.id}\r\n` +
          `--${mp4Boundary}\r\nContent-Disposition: form-data; name="file"; filename="clip.mp4"\r\nContent-Type: video/mp4\r\n\r\n`,
        ),
        TINY_MP4,
        Buffer.from(`\r\n--${mp4Boundary}--\r\n`),
      ]);
      const mp4Res = await app.inject({
        method: "POST",
        url: "/v1/creation/materials/upload",
        headers: { "content-type": `multipart/form-data; boundary=${mp4Boundary}` },
        payload: mp4Body,
      });
      assert.equal(mp4Res.statusCode, 201);
      const mp4Json = mp4Res.json() as { item: { id: string; kind: string; videoUrl: string | null } };
      assert.equal(mp4Json.item.kind, "video");
      assert.ok(mp4Json.item.videoUrl?.endsWith("/media/0"));

      const videoRow = await db.materialItem.findUniqueOrThrow({ where: { id: mp4Json.item.id } });
      const vRefs = parseStoredMediaRefs(videoRow.mediaRefs);
      if (vRefs[0]) createdMediaKeys.push(vRefs[0].objectKey);

      const streamRes = await app.inject({
        method: "GET",
        url: `/v1/creation/materials/${mp4Json.item.id}/media/0`,
        headers: { range: "bytes=0-15" },
      });
      assert.equal(streamRes.statusCode, 206);
      assert.equal(streamRes.headers["content-type"], "video/mp4");

      const copyListRes = await app.inject({
        method: "GET",
        url: "/v1/creation/materials?kind=copy",
      });
      assert.equal(copyListRes.statusCode, 200);
      const copyListJson = copyListRes.json() as {
        items: Array<{ kind: string }>;
        facets: { kinds: { copy: number; image: number; video: number } };
      };
      assert.equal(copyListJson.items.length, 1);
      assert.equal(copyListJson.items[0]!.kind, "body");
      assert.equal(copyListJson.facets.kinds.copy, 1);
      assert.equal(copyListJson.facets.kinds.video, 1);

      // Oversized 11 MB PNG rejected with 413 while 50 MB limit is open for video
      const bigPngBoundary = "----TestBigPngBoundary";
      const bigPngBody = Buffer.concat([
        Buffer.from(
          `--${bigPngBoundary}\r\nContent-Disposition: form-data; name="kind"\r\n\r\nimage\r\n` +
          `--${bigPngBoundary}\r\nContent-Disposition: form-data; name="file"; filename="big.png"\r\nContent-Type: image/png\r\n\r\n`,
        ),
        TINY_PNG,
        Buffer.alloc(11 * 1024 * 1024),
        Buffer.from(`\r\n--${bigPngBoundary}--\r\n`),
      ]);
      const bigPngRes = await app.inject({
        method: "POST",
        url: "/v1/creation/materials/upload",
        headers: { "content-type": `multipart/form-data; boundary=${bigPngBoundary}` },
        payload: bigPngBody,
      });
      assert.equal(bigPngRes.statusCode, 413);
    } finally {
      await app.close();
    }
  });

  test("extension v2.1 package integrity, origin allowlist, and capture rate limiter", () => {
    const extId = "abcdefghijklmnopabcdefghijklmnop";
    const origin = `chrome-extension://${extId}`;

    // Localhost allows valid extension origin when allowlist is empty, but public HTTPS requires explicit ID allowlist
    assert.equal(isTrustedExtensionOrigin(origin, "http://localhost:3000", []), true);
    assert.equal(isTrustedExtensionOrigin(origin, "https://app.example.com", []), false);
    assert.equal(isTrustedExtensionOrigin(origin, "https://app.example.com", [extId]), true);
    assert.equal(isTrustedExtensionOrigin(origin, "https://app.example.com", ["aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"]), false);
    assert.equal(isTrustedExtensionOrigin("chrome-extension://not-a-valid-id", "http://localhost:3000", []), false);

    const limiter = new SlidingWindowLimiter(60_000);
    assert.equal(limiter.consume("u1", 2, 1_000), true);
    assert.equal(limiter.consume("u1", 2, 2_000), true);
    assert.equal(limiter.consume("u1", 2, 3_000), false);
    assert.equal(limiter.consume("u1", 2, 62_000), true);

    const manifest = JSON.parse(readFileSync("extension/zhaixing-extension/manifest.json", "utf8")) as {
      version: string;
      optional_host_permissions?: string[];
      content_scripts: Array<{ js: string[] }>;
    };
    assert.equal(manifest.version, "2.2.0");
    assert.ok(manifest.optional_host_permissions?.includes("https://*/*"));
    assert.equal(manifest.content_scripts[0]?.js.includes("cover-capture.js"), false);
    assert.equal(existsSync("extension/zhaixing-extension/cover-capture.js"), false);

    const contentJs = readFileSync("extension/zhaixing-extension/content.js", "utf8");
    assert.equal(contentJs.includes("_0x"), false, "content.js must remain unobfuscated");

    const zipBytes = readFileSync("web/public/rednoter-extension.zip");
    assert.equal(zipBytes.subarray(0, 2).toString("utf8"), "PK");
    assert.equal(zipBytes.toString("latin1").includes("cover-capture.js"), false);
  });

  test("star_generate_video 付费确认、确定性批号与 mediaArtifact 解析正确", async () => {
    const tools = new Map<string, {
      name: string;
      execute: (id: string, params: unknown, signal?: AbortSignal, onUpdate?: unknown, ctx?: unknown) => Promise<{
        content: { type: "text"; text: string }[];
      }>;
    }>();
    const submitted: unknown[] = [];
    const sessionId = "session-video-1";
    const turnRequestId = "11111111-1111-4111-8111-111111111111";
    const draftId = "22222222-2222-4222-8222-222222222222";
    const ext = createStarExtension({
      draftId,
      currentTurn: () => ({
        userText: "帮我生成一条 5 秒竖屏视频",
        kind: "chat",
        requestId: turnRequestId,
        sessionId,
        note: {
          title: "测试笔记",
          body: "测试正文",
          tags: ["测试"],
          revision: 3,
          facts: "",
          audience: "",
          mode: "original",
          topic: "短视频",
          referenceTitle: null,
          hasCover: true,
          imageCount: 1,
        },
      }),
      readNote: async () => { throw new Error("unused"); },
      stageNote: async () => { throw new Error("unused"); },
      askUser: async () => { throw new Error("unused"); },
      async generateVideo(approval) {
        const parsed = piVideoApprovalSchema.parse(approval);
        submitted.push(parsed);
        const identity = piVideoIdentity(draftId, "owner-1", parsed);
        assert.equal(identity.runId, parsed.approvalId);
        return {
          engine: "bailian",
          revision: parsed.revision,
          items: [{
            mediaId: parsed.approvalId,
            runId: parsed.approvalId,
            url: `/v1/creation/media/${parsed.approvalId}`,
            label: parsed.item.label,
            mediaType: "video",
            mode: parsed.item.mode,
            duration: parsed.item.duration,
            ratio: parsed.item.ratio,
            status: "queued",
          }],
        };
      },
    });
    ext.factory({
      registerTool(tool: { name: string; execute: (id: string, params: unknown, signal?: AbortSignal, onUpdate?: unknown, ctx?: unknown) => Promise<{ content: { type: "text"; text: string }[] }> }) {
        tools.set(tool.name, tool);
      },
    } as unknown as ExtensionAPI);

    const videoTool = tools.get("star_generate_video");
    assert.ok(videoTool);
    assert.match(starSystemPrompt(), /star_generate_video/);

    await assert.rejects(
      videoTool.execute("v1", { label: "产品开箱", prompt: "镜头缓缓推近桌面咖啡杯，柔和自然光" }),
      /付费确认/,
    );

    const cancelled = await videoTool.execute(
      "v1",
      { label: "产品开箱", mode: "imageToVideo", duration: 5, prompt: "咖啡杯表面热气缓缓升起" },
      undefined,
      undefined,
      { ui: { confirm: async () => false } },
    );
    assert.match(cancelled.content[0].text, /未提交付费任务/);
    assert.equal(submitted.length, 0);

    let confirmTitle = "";
    let confirmMsg = "";
    const accepted = await videoTool.execute(
      "v2",
      { label: "产品开箱", mode: "textToVideo", duration: 5, ratio: "9:16", prompt: "镜头缓缓推近桌面咖啡杯，柔和自然光" },
      undefined,
      undefined,
      {
        ui: {
          confirm: async (title: string, msg: string) => {
            confirmTitle = title;
            confirmMsg = msg;
            return true;
          },
        },
      },
    );
    assert.match(confirmTitle, /5 秒 AI 视频/);
    assert.match(confirmMsg, /10 积分/);
    assert.equal(submitted.length, 1);

    const expectedApprovalId = piVideoApprovalId(draftId, sessionId, turnRequestId, "v2");
    const artifact = mediaArtifact("v2", "star_generate_video", accepted);
    assert.ok(artifact && artifact.kind === "media");
    assert.equal(artifact.batch.engine, "bailian");
    assert.equal(artifact.batch.items[0]?.runId, expectedApprovalId);
    assert.equal(artifact.batch.items[0]?.mediaType, "video");
    assert.equal(artifact.batch.items[0]?.duration, 5);
  });
});
