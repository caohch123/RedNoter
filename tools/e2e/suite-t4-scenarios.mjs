import { randomUUID } from "node:crypto";
import { VIEWPORTS } from "./lib/env.mjs";
import { apiJson } from "./lib/auth.mjs";
import { attachRuntimeGuards } from "./lib/guards.mjs";
import { auditEditorialPage } from "./lib/visual-audit.mjs";
import {
  buildLegacyLocalStorageSeed,
  buildXhsNoteFixtures,
  createJpegBuffer,
  createPngBuffer,
} from "./lib/fixtures.mjs";
import { TestRegistry, executeCases, parseCliArgs, waitFor } from "./lib/harness.mjs";
import {
  assert,
  assertEqual,
  clickFirstVisible,
  confirmLinkedImport,
  ensureBriefOpen,
  fillFirstVisible,
  gotoWorkspace,
  migrateLegacyTopics,
  migrateLegacyMaterials,
  openCommandPalette,
  toggleThemeSidebar,
  waitForCreateReady,
} from "./lib/ui-helpers.mjs";

export function registerTier4Tests(registry) {
  registry.add({
    id: "T4-S1",
    tier: 4,
    area: "Scenario 1: Trend Hunter -> Rewriter",
    title: "Topics category/keyword/import -> save to Materials -> 一键仿写 -> Brief+WorkspaceFile -> Preview & Finalize -> Publish",
    features: ["F1", "F2", "F4", "F5", "F6", "F8", "F9", "F10", "F11"],
    async fn({ newUserContext }) {
      const { page, user } = await newUserContext({ viewport: VIEWPORTS.desktop });
      const guards = attachRuntimeGuards(page);
      const tag = randomUUID().slice(0, 4);
      const notes = buildXhsNoteFixtures(tag);

      // 1. Topics: category, keyword and three imported notes
      await gotoWorkspace(page, "/workspace/topics");
      await auditEditorialPage(page, { expectedMode: "light", routeLabel: "S1-topics-light" });

      const catRes = await apiJson(user, "/api/v1/creation/topics/categories", {
        method: "POST",
        body: { name: `趋势分类_${tag}` },
      });
      assert(catRes.ok, `POST /topics/categories failed: ${catRes.status}`);
      const categoryId = catRes.data?.category?.id ?? catRes.data?.id;

      const watchRes = await apiJson(user, "/api/v1/creation/topics/watches", {
        method: "POST",
        body: { keyword: `通勤_${tag}`, categoryId },
      });
      assert(watchRes.ok, `POST /topics/watches failed: ${watchRes.status}`);
      const watchId = watchRes.data?.watch?.id ?? watchRes.data?.id;

      const impRes = await apiJson(user, "/api/v1/creation/topics/items/import", {
        method: "POST",
        body: { items: notes, categoryId, watchId },
      });
      assert(impRes.ok, `POST /topics/items/import failed: ${impRes.status}`);

      await page.reload({ waitUntil: "domcontentloaded" });
      await gotoWorkspace(page, "/workspace/topics");
      await waitFor(async () => (await page.locator("main").innerText()).includes(notes[2].title), 10_000);

      // Open detail modal & save to Materials Library
      await page.getByText(notes[2].title).first().click();
      const detail = page.locator("dialog[open], [role='dialog']").last();
      await detail.waitFor({ state: "visible", timeout: 8_000 });
      await clickFirstVisible(
        [detail.getByRole("button", { name: /收藏到素材库|加入素材库/ }), page.getByRole("button", { name: /收藏到素材库/ })],
        "Save topic to material from detail modal",
      );
      await page.getByRole("button", { name: "收录素材", exact: true }).click();

      // 2. Materials Library: confirm copied into folder, then trigger 一键仿写 from Topics
      await gotoWorkspace(page, "/workspace/assets");
      await waitFor(async () => (await page.locator("main").innerText()).includes(notes[2].title), 10_000);
      await gotoWorkspace(page, "/workspace/topics");
      await waitFor(async () => (await page.locator("main").innerText()).includes(notes[2].title), 10_000);
      await page.getByRole("main").getByText(notes[2].title, { exact: true }).click();
      await clickFirstVisible(
        [page.getByRole("button", { name: /用于仿写|一键仿写/ }), page.getByRole("link", { name: /用于仿写|一键仿写/ })],
        "Topics 一键仿写 CTA",
      );

      // 3. AI Creation: Brief auto-opened + WorkspaceFile synced
      await page.waitForURL(/\/workspace\/create/, { timeout: 12_000 });
      await waitForCreateReady(page);
      const brief = await ensureBriefOpen(page);
      assert((await brief.innerText()).includes(notes[2].title), "Creation Brief missing saved note title");

      const draftId = new URL(page.url()).searchParams.get("draft");
      assert(draftId, "Missing draftId after 一键仿写");
      const ws = await apiJson(user, `/api/v1/creation/drafts/${draftId}/workspace`);
      assert(ws.ok && ws.data.files.some((file) => file.name.startsWith("mat-") && file.mime === "text/markdown"), "Workspace source Markdown missing");

      // Close Brief drawer if modal, write manuscript, preview, save, finalize & verify on /publish in Dark Mode
      await page.keyboard.press("Escape").catch(() => undefined);
      const finalTitle = `闭环仿写成稿_${tag}`;
      await page.locator('input[data-entry="title"]').fill(finalTitle);
      await page.locator("#creation-panel-2 textarea").first().fill(`闭环仿写正文内容 ${tag}`);

      await page.getByRole("button", { name: "预览" }).click();
      await waitFor(async () => (await page.locator("#creation-panel-2").innerText()).includes(finalTitle), 5_000);
      await page.getByRole("button", { name: "稿纸" }).click();

      await page.getByRole("button", { name: "保存版本" }).click();
      const saveDlg = page.locator("dialog[open]").filter({ hasText: /命名并保存版本/ });
      if ((await saveDlg.count()) > 0) {
        await saveDlg.locator("input").fill(`S1草稿_${tag}`);
        await saveDlg.getByRole("button", { name: "命名并保存" }).click();
        await saveDlg.waitFor({ state: "hidden", timeout: 10_000 });
      }
      await page.getByText("版本已保存", { exact: true }).waitFor({ timeout: 10_000 });

      await page.getByRole("button", { name: "进入定稿" }).click();
      const finDlg = page.locator('dialog[open][aria-labelledby="final-title"]');
      await finDlg.waitFor({ state: "visible", timeout: 8_000 });
      await finDlg.getByRole("button", { name: "保存并标记待发布" }).click();
      await finDlg.waitFor({ state: "hidden", timeout: 10_000 });

      await page.getByRole("navigation", { name: "工作区模块" }).getByRole("link", { name: "发布管理", exact: true }).click();
      await page.waitForURL(/\/workspace\/publish/, { timeout: 10_000 });
      await waitFor(async () => (await page.locator("main").innerText()).includes(finalTitle), 10_000);

      await page.locator("main article").filter({ hasText: finalTitle }).getByRole("button", { name: "扫码发布", exact: true }).click();
      await page.getByRole("dialog", { name: "扫码发布到小红书" }).getByRole("button", { name: "关闭弹窗", exact: true }).click();
      await toggleThemeSidebar(page);
      await auditEditorialPage(page, { expectedMode: "dark", routeLabel: "S1-publish-dark" });
      guards.assertNoRuntimeErrors("T4-S1");
    },
  });

  registry.add({
    id: "T4-S2",
    tier: 4,
    area: "Scenario 2: Multi-Asset Original Creator",
    title: "Create folder, upload 2 PNGs + selling point + hook title -> 写入 Brief & attach cover -> Finalize",
    features: ["F1", "F3", "F4", "F5", "F9", "F10", "F11"],
    async fn({ newUserContext }) {
      const { page, user } = await newUserContext({ viewport: VIEWPORTS.desktop });
      const guards = attachRuntimeGuards(page);
      const tag = randomUUID().slice(0, 4);

      await gotoWorkspace(page, "/workspace/assets");

      // Create folder + 2 PNGs + selling point + title
      const folderRes = await apiJson(user, "/api/v1/creation/materials/folders", {
        method: "POST",
        body: { name: `夏季新品_${tag}` },
      });
      assert(folderRes.ok, `Folder create failed: ${folderRes.status}`);
      const folderId = folderRes.data?.folder?.id ?? folderRes.data?.id;

      const uploadedIds = [];
      for (const [name, buf] of [
        ["summer-1.png", createPngBuffer({ width: 64, height: 64, rgb: [176, 42, 74] })],
        ["summer-2.jpg", createJpegBuffer()],
      ]) {
        const form = new FormData();
        form.append("file", new Blob([buf], { type: name.endsWith(".png") ? "image/png" : "image/jpeg" }), name);
        form.append("folderId", folderId);
        const up = await apiJson(user, "/api/v1/creation/materials/upload", { method: "POST", body: form });
        assert(up.ok, `Upload ${name} failed: ${up.status}`);
        uploadedIds.push(up.data?.item?.id ?? up.data?.material?.id);
      }

      const spRes = await apiJson(user, "/api/v1/creation/materials", {
        method: "POST",
        body: {
          kind: "selling_point",
          title: `透气面料_${tag}`,
          content: `100% 冰丝亚麻混纺，35度高温也不闷汗 (${tag})`,
          folderId,
        },
      });
      assert(spRes.ok, `Create selling point failed: ${spRes.status}`);
      const spId = spRes.data?.item?.id ?? spRes.data?.material?.id ?? spRes.data?.id;

      const titleMatRes = await apiJson(user, "/api/v1/creation/materials", {
        method: "POST",
        body: {
          kind: "title",
          title: `夏装爆款标题_${tag}`,
          content: `夏装救星_${tag}`,
          folderId,
        },
      });
      assert(titleMatRes.ok, `Create title material failed: ${titleMatRes.status}`);

      await page.reload({ waitUntil: "domcontentloaded" });
      await gotoWorkspace(page, "/workspace/assets");
      await waitFor(async () => (await page.locator("main").innerText()).includes(`透气面料_${tag}`), 10_000);

      // 通过结构化参数将卖点加入原创事实，并在引用素材瀑布流中选择配图。
      await gotoWorkspace(page, `/workspace/create?materialId=${spId}&mode=original&intent=original_facts`);
      await waitForCreateReady(page);
      const draftId = new URL(page.url()).searchParams.get("draft");
      assert(draftId, "Expected draftId in URL after 作为卖点写入 Brief");

      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "引用素材", exact: true }).click();
      const picker = page.getByRole("dialog", { name: "引用素材" });
      await picker.getByRole("button", { name: /summer-2/ }).click();
      await picker.getByRole("radio", { name: "加入配图", exact: true }).waitFor({ state: "visible" });
      await confirmLinkedImport(page);

      // Attach cover image targeting the same draft
      await gotoWorkspace(page, `/workspace/create?draft=${draftId}&materialId=${uploadedIds[0]}&intent=cover_image`);
      await confirmLinkedImport(page);
      await waitForCreateReady(page);

      const dCheck = await apiJson(user, `/api/v1/creation/drafts/${draftId}`);
      assert(Boolean(dCheck.data?.data?.coverId), "Cover image must be set on draft");
      assert(
        (dCheck.data?.data?.settings?.facts ?? "").includes(`冰丝亚麻混纺`),
        "Original facts must contain selling point",
      );

      await page.locator('input[data-entry="title"]').fill(`夏季新品实测_${tag}`);
      await page.locator("#creation-panel-2 textarea").first().fill(`夏季新品正文_${tag}`);
      await page.getByRole("button", { name: "保存版本" }).click();
      const saveDlg = page.locator("dialog[open]").filter({ hasText: /命名并保存版本/ });
      if ((await saveDlg.count()) > 0) {
        await saveDlg.locator("input").fill(`S2草稿_${tag}`);
        await saveDlg.getByRole("button", { name: "命名并保存" }).click();
        await saveDlg.waitFor({ state: "hidden", timeout: 10_000 });
      }
      await page.getByText("版本已保存", { exact: true }).waitFor({ timeout: 10_000 });

      await page.getByRole("button", { name: "进入定稿" }).click();
      const finDlg = page.locator('dialog[open][aria-labelledby="final-title"]');
      await finDlg.waitFor({ state: "visible", timeout: 8_000 });
      await finDlg.getByRole("button", { name: "保存并标记待发布" }).click();
      await finDlg.waitFor({ state: "hidden", timeout: 10_000 });
      guards.assertNoRuntimeErrors("T4-S2");
    },
  });

  registry.add({
    id: "T4-S3",
    tier: 4,
    area: "Scenario 3: Legacy localStorage Migration",
    title: "Seeded rednoter:* localStorage migrates cleanly to PostgreSQL on /topics & /assets and survives localStorage clear",
    features: ["F1", "F3", "F8", "F9"],
    async fn({ newUserContext }) {
      const tag = randomUUID().slice(0, 4);
      const seed = buildLegacyLocalStorageSeed(tag);
      const { page, user } = await newUserContext({
        viewport: VIEWPORTS.compact,
        localStorageSeed: seed,
      });
      const guards = attachRuntimeGuards(page);

      // Confirm migration into the signed-in account.
      await gotoWorkspace(page, "/workspace/topics");
      await migrateLegacyTopics(page);
      await waitFor(
        async () => (await page.locator("main").innerText()).includes(`手冲咖啡新手必看风味指南 (${tag})`),
        12_000,
      );

      await gotoWorkspace(page, "/workspace/assets");
      await migrateLegacyMaterials(page);
      await waitFor(
        async () => (await page.locator("main").innerText()).includes(`迁移收藏爆款文案 (${tag})`),
        12_000,
      );

      // Clear localStorage completely and verify both modules still render from DB
      await page.evaluate(() => {
        window.localStorage.removeItem("rednoter:categories");
        window.localStorage.removeItem("rednoter:imported-posts");
        window.localStorage.removeItem("rednoter:saved-posts");
      });

      await gotoWorkspace(page, "/workspace/topics");
      assert(
        (await page.locator("main").innerText()).includes(`手冲咖啡新手必看风味指南 (${tag})`),
        "Migrated topic missing after localStorage clear",
      );

      await gotoWorkspace(page, "/workspace/assets");
      assert(
        (await page.locator("main").innerText()).includes(`迁移收藏爆款文案 (${tag})`),
        "Migrated material missing after localStorage clear",
      );

      const [tRes, mRes] = await Promise.all([
        apiJson(user, "/api/v1/creation/topics/items"),
        apiJson(user, "/api/v1/creation/materials"),
      ]);
      assert(tRes.ok && JSON.stringify(tRes.data).includes(tag), "DB topics missing migrated records");
      assert(mRes.ok && JSON.stringify(mRes.data).includes(tag), "DB materials missing migrated records");
      guards.assertNoRuntimeErrors("T4-S3");
    },
  });

  registry.add({
    id: "T4-S4",
    tier: 4,
    area: "Scenario 4: Dark Mode & Keyboard Power User",
    title: "Dark mode via Ctrl+K, collapse sidebar Ctrl+\\, keyboard nav & full visual audit on pages and open modals",
    features: ["F6", "F7", "F8", "F9", "F10", "F11"],
    async fn({ newUserContext }) {
      const { page } = await newUserContext({ viewport: VIEWPORTS.compact });
      const guards = attachRuntimeGuards(page);

      await gotoWorkspace(page, "/workspace/create");
      await waitForCreateReady(page);

      // Toggle Dark Mode via Command Palette
      let palette = await openCommandPalette(page);
      await palette.getByRole("option", { name: /切换到深色炭墨模式/ }).click();
      await waitFor(
        async () => (await page.evaluate(() => document.documentElement.dataset.creationMode)) === "dark",
        5_000,
      );

      // Collapse sidebar via Ctrl+\
      await page.keyboard.press("Control+Backslash");
      await waitFor(
        async () => (await page.locator('aside[aria-label="工作区侧边栏"]').getAttribute("data-collapsed")) === "true",
        5_000,
      );

      // Audit Brief Drawer in Dark Mode
      await ensureBriefOpen(page);
      await auditEditorialPage(page, {
        expectedMode: "dark",
        routeLabel: "S4-brief-drawer-dark",
        checkModalSelector: '[role="dialog"][aria-label="创作 Brief 设置"]',
      });
      await page.keyboard.press("Escape");

      // Audit WorkspaceSettingsModal in Dark Mode
      await page.locator("[data-user-settings-trigger]").click();
      await page.locator('[role="dialog"][aria-labelledby="workspace-settings-title"]').waitFor({ state: "visible" });
      await auditEditorialPage(page, {
        expectedMode: "dark",
        routeLabel: "S4-settings-dark",
        checkModalSelector: '[role="dialog"][aria-labelledby="workspace-settings-title"]',
      });
      await page.keyboard.press("Escape");

      // Jump across 话题追踪 -> 素材库 -> 发布管理 via Command Palette & audit each
      for (const [label, route] of [
        [/前往\s*话题追踪/, "/workspace/topics"],
        [/前往\s*素材库/, "/workspace/assets"],
        [/前往\s*发布管理/, "/workspace/publish"],
      ]) {
        palette = await openCommandPalette(page);
        await palette.getByRole("option", { name: label }).click();
        await page.waitForURL((u) => u.pathname === route, { timeout: 10_000 });
        await auditEditorialPage(page, { expectedMode: "dark", routeLabel: `S4-${route}-dark` });
      }
      guards.assertNoRuntimeErrors("T4-S4");
    },
  });

  registry.add({
    id: "T4-S5",
    tier: 4,
    area: "Scenario 5: Multi-Creator Isolation & Collector Recovery",
    title: "Creator B is isolated from Creator A's data, handles invalid/uncollectable XHS links, and recovers cleanly",
    features: ["F1", "F2", "F3", "F8", "F9", "F10"],
    async fn({ newUserContext }) {
      const tag = randomUUID().slice(0, 4);
      const { user: creatorA } = await newUserContext({ viewport: VIEWPORTS.desktop });
      const { page: pageB, user: creatorB } = await newUserContext({ viewport: VIEWPORTS.desktop });
      const guardsB = attachRuntimeGuards(pageB, { allowStatuses: [400, 404, 422, 502] });

      // Creator A seeds private watch, topic, and material
      const tRes = await apiJson(creatorA, "/api/v1/creation/topics/items/import", {
        method: "POST",
        body: { items: [buildXhsNoteFixtures(tag)[0]] },
      });
      assert(tRes.ok, "Creator A topic import failed");
      const mRes = await apiJson(creatorA, "/api/v1/creation/materials", {
        method: "POST",
        body: { kind: "post", title: `A私有素材_${tag}`, content: `A秘密正文_${tag}` },
      });
      assert(mRes.ok, "Creator A material create failed");
      const matAId = mRes.data?.item?.id ?? mRes.data?.material?.id;

      // Creator B verifies empty workspace & cross-owner fallback
      await gotoWorkspace(pageB, "/workspace/topics");
      assert(!(await pageB.locator("main").innerText()).includes(tag), "Creator B leaked Creator A topic");

      await gotoWorkspace(pageB, "/workspace/assets");
      assert(!(await pageB.locator("main").innerText()).includes(tag), "Creator B leaked Creator A material");

      await gotoWorkspace(pageB, `/workspace/create?materialId=${matAId}&mode=rewrite&intent=rewrite_reference`);
      await waitForCreateReady(pageB);
      assert(
        !(await pageB.locator("main").innerText()).includes(`A秘密正文_${tag}`),
        "Creator B loaded Creator A private material content!",
      );

      const invalidCapture = await apiJson(creatorB, "/api/v1/creation/topics/items/extension-capture", {
        method: "POST",
        body: { posts: [{ id: "invalid", title: "错误数据" }] },
      });
      assertEqual(invalidCapture.status, 400, "Malformed extension capture must return 400");

      // Recovery: Creator B creates own material & opens it in Create
      const ownMat = await apiJson(creatorB, "/api/v1/creation/materials", {
        method: "POST",
        body: { kind: "selling_point", title: `B自建卖点_${tag}`, content: `B独立卖点_${tag}` },
      });
      assert(ownMat.ok, `Creator B recovery material failed: ${ownMat.status}`);
      const ownMatId = ownMat.data?.item?.id ?? ownMat.data?.material?.id;

      await gotoWorkspace(pageB, `/workspace/create?materialId=${ownMatId}&mode=original&intent=original_facts`);
      await waitForCreateReady(pageB);
      const brief = await ensureBriefOpen(pageB);
      assert((await brief.locator("textarea").first().inputValue()).includes(`B独立卖点_${tag}`), "Creator B recovery flow failed");
      guardsB.assertNoRuntimeErrors("T4-S5");
    },
  });

  registry.add({
    id: "T4-S6",
    tier: 4,
    area: "Scenario 6: Cross-Module Pi Workspace Sync & Optional Live Tool Use",
    title: "PiPanel inline picker + WorkspaceFile sync + Draft/Finalize deterministically (+ live Pi tool check if text model active)",
    features: ["F4", "F5", "F7", "F10", "F11"],
    async fn({ newUserContext }) {
      const { page, user } = await newUserContext({ viewport: VIEWPORTS.desktop });
      const guards = attachRuntimeGuards(page);
      const tag = randomUUID().slice(0, 4);

      const note = buildXhsNoteFixtures(tag)[0];
      const tImp = await apiJson(user, "/api/v1/creation/topics/items/import", {
        method: "POST",
        body: { items: [note] },
      });
      assert(tImp.ok, `Seed topic failed: ${tImp.status}`);

      const mRes = await apiJson(user, "/api/v1/creation/materials", {
        method: "POST",
        body: { kind: "selling_point", title: `Pi引用卖点_${tag}`, content: `轻便耐用_${tag}` },
      });
      assert(mRes.ok, `Seed material failed: ${mRes.status}`);
      const matId = mRes.data?.item?.id ?? mRes.data?.material?.id;

      await gotoWorkspace(page, `/workspace/create?materialId=${matId}&mode=original&intent=workspace_reference`);
      await waitForCreateReady(page);
      const draftId = new URL(page.url()).searchParams.get("draft");
      assert(draftId, "Expected draftId in URL");

      // Deterministic check 1: WorkspaceFile synced via API & visible in PiPanel file drawer
      const ws = await apiJson(user, `/api/v1/creation/drafts/${draftId}/workspace`);
      assert(ws.ok && ws.data.files.some((file) => file.name.startsWith("mat-") && file.mime === "text/markdown"), "Expected source Markdown in draft workspace");

      // Deterministic check 2: PiPanel Inline Resource Picker attaches material to composer
      await clickFirstVisible(
        [page.getByRole("button", { name: /引用素材|插入素材|从素材库选取|挑选素材|素材与话题/ })],
        "PiPanel inline picker",
      );
      const picker = page.locator('[role="dialog"]').last();
      await picker.waitFor({ state: "visible", timeout: 8_000 });
      await waitFor(async () => (await picker.innerText()).includes(`Pi引用卖点_${tag}`), 8_000);
      await picker.getByText(`Pi引用卖点_${tag}`).first().click();
      await confirmLinkedImport(page);

      // Deterministic check 3: Check config to see if real text model profile is active
      const cfg = await apiJson(user, "/api/v1/creation/config");
      assert(cfg.ok, "GET /config failed");
      if (cfg.data?.active?.text) {
        const piReady = await waitFor(() => page.getByLabel("助手已就绪", { exact: true }).isVisible(), 15_000);
        if (piReady) {
          const composer = page.locator('textarea[data-entry="conversation-input"]');
          await composer.fill(`请调用 star_search_materials 搜索 "${tag}"，简要总结找到的卖点。`);
          await composer.press("Enter");
          const answer = page.locator('article:has(button[aria-label="复制这条回复"])').getByText(/轻便耐用/).first();
          await answer.waitFor({ state: "visible", timeout: 60_000 });
        }
      }

      // Deterministic check 4: Manuscript edit, save, and finalize
      await page.locator('input[data-entry="title"]').fill(`Pi协同定稿_${tag}`);
      await page.locator("#creation-panel-2 textarea").first().fill(`Pi协同正文_${tag}`);
      await page.getByRole("button", { name: "保存版本" }).click();
      const saveDlg = page.locator("dialog[open]").filter({ hasText: /命名并保存版本/ });
      if ((await saveDlg.count()) > 0) {
        await saveDlg.locator("input").fill(`S6草稿_${tag}`);
        await saveDlg.getByRole("button", { name: "命名并保存" }).click();
        await saveDlg.waitFor({ state: "hidden", timeout: 10_000 });
      }
      await page.getByText("版本已保存", { exact: true }).waitFor({ timeout: 10_000 });
      await page.getByRole("button", { name: "进入定稿" }).click();
      const finDlg = page.locator('dialog[open][aria-labelledby="final-title"]');
      await finDlg.waitFor({ state: "visible", timeout: 8_000 });
      await finDlg.getByRole("button", { name: "保存并标记待发布" }).click();
      await finDlg.waitFor({ state: "hidden", timeout: 10_000 });
      guards.assertNoRuntimeErrors("T4-S6");
    },
  });
}

const isMain = import.meta.url === `file://${process.argv[1]?.replace(/\\/g, "/")}` ||
  process.argv[1]?.endsWith("suite-t4-scenarios.mjs");
if (isMain) {
  const reg = new TestRegistry();
  registerTier4Tests(reg);
  const summary = await executeCases(reg.cases, parseCliArgs());
  process.exit(summary.failed > 0 ? 1 : 0);
}
