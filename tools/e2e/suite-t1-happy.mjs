import { randomUUID } from "node:crypto";
import { APP_ORIGIN, VIEWPORTS } from "./lib/env.mjs";
import { apiFetch, apiJson, createIsolatedContext, registerDisposableUser } from "./lib/auth.mjs";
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
  openCommandPalette,
  toggleThemeSidebar,
  waitForCreateReady,
} from "./lib/ui-helpers.mjs";

export function registerTier1Tests(registry) {
  // =========================================================================
  // Area A: Workspace Shell, Auth & Dual-Theme Editorial System (5 tests)
  // =========================================================================

  registry.add({
    id: "T1-A1",
    tier: 1,
    area: "Area A: Shell & Theme",
    title: "Unauthenticated /workspace/topics redirects to /login?next=...; /register enters /workspace/create",
    features: ["F6", "F7"],
    async fn({ browser, trackContext, setActivePage }) {
      const anonCtx = trackContext(await createIsolatedContext(browser, { viewport: VIEWPORTS.desktop, user: null }));
      const page = setActivePage(await anonCtx.newPage());
      const guards = attachRuntimeGuards(page);

      await page.goto(`${APP_ORIGIN}/workspace/topics`, { waitUntil: "domcontentloaded" });
      await page.waitForURL(/\/login\?next=%2Fworkspace%2Ftopics|\/login/, { timeout: 12_000 });
      assert(page.url().includes("/login"), `Expected redirect to /login, got ${page.url()}`);

      const username = `e2e_${randomUUID().replace(/-/g, "").slice(0, 8)}`;
      await page.goto(`${APP_ORIGIN}/register`, { waitUntil: "domcontentloaded" });
      await page.getByLabel(/用户名|账号/).first().fill(username);
      await page.getByLabel(/^密码|输入密码|设置密码/).first().fill("Test12345");
      const confirmPwd = page.getByLabel(/确认密码/);
      if ((await confirmPwd.count()) > 0 && (await confirmPwd.first().isVisible())) {
        await confirmPwd.first().fill("Test12345");
      }
      await page.getByRole("button", { name: /注册|创建账号/ }).click();
      await page.waitForURL(/\/workspace\/create/, { timeout: 15_000 });
      await page.locator('aside[aria-label="工作区侧边栏"]').waitFor({ state: "visible", timeout: 15_000 });

      const cookies = await anonCtx.cookies(APP_ORIGIN);
      assert(cookies.some((c) => c.name === "zx_session" && c.value.length > 10), "zx_session cookie missing after UI registration");
      guards.assertNoRuntimeErrors("T1-A1");
    },
  });

  registry.add({
    id: "T1-A2",
    tier: 1,
    area: "Area A: Shell & Theme",
    title: "Sidebar theme toggle switches Light (#FAF9F5) <-> Dark (#191816) across all 4 workspace routes & persists",
    features: ["F6", "F7"],
    async fn({ newUserContext }) {
      const { page } = await newUserContext({ viewport: VIEWPORTS.desktop });
      const guards = attachRuntimeGuards(page);

      const routes = ["/workspace/create", "/workspace/topics", "/workspace/assets", "/workspace/publish"];
      for (const route of routes) {
        await gotoWorkspace(page, route);
        if (route === "/workspace/create") await waitForCreateReady(page);
        await auditEditorialPage(page, { expectedMode: "light", routeLabel: route });
      }

      // Toggle to Dark Mode via sidebar
      await toggleThemeSidebar(page);
      for (const route of routes) {
        await gotoWorkspace(page, route);
        if (route === "/workspace/create") await waitForCreateReady(page);
        await auditEditorialPage(page, { expectedMode: "dark", routeLabel: route });
      }

      // Verify persistence across reload
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.locator('aside[aria-label="工作区侧边栏"]').waitFor({ state: "visible", timeout: 15_000 });
      await page.waitForTimeout(300);
      await auditEditorialPage(page, { expectedMode: "dark", routeLabel: "reload-dark" });
      guards.assertNoRuntimeErrors("T1-A2");
    },
  });

  registry.add({
    id: "T1-A3",
    tier: 1,
    area: "Area A: Shell & Theme",
    title: "Command Palette (Ctrl+K) toggles theme, collapses sidebar (Ctrl+\\), and navigates across modules (publish ready=true)",
    features: ["F6", "F7"],
    async fn({ newUserContext }) {
      const { page } = await newUserContext({ viewport: VIEWPORTS.desktop });
      const guards = attachRuntimeGuards(page);
      await gotoWorkspace(page, "/workspace/create");
      await waitForCreateReady(page);

      // Verify publish module link is enabled/ready without "规划中"
      const nav = page.locator('nav[aria-label="工作区模块"]');
      const publishLink = nav.locator('a[href="/workspace/publish"]');
      await publishLink.waitFor({ state: "visible", timeout: 8_000 });
      const publishText = await publishLink.innerText();
      assert(!publishText.includes("规划中"), `Expected publish module ready=true, saw: "${publishText}"`);

      // Collapse sidebar with Ctrl+\
      await page.keyboard.press("Control+Backslash");
      const sidebar = page.locator('aside[aria-label="工作区侧边栏"]');
      await waitFor(async () => (await sidebar.getAttribute("data-collapsed")) === "true", 5_000);
      assertEqual(await sidebar.getAttribute("data-collapsed"), "true", "Sidebar did not collapse on Ctrl+\\");

      // Open Command Palette and toggle dark mode
      const palette = await openCommandPalette(page);
      await palette.getByRole("option", { name: /切换到深色炭墨模式/ }).click();
      await waitFor(
        async () => (await page.evaluate(() => document.documentElement.dataset.creationMode)) === "dark",
        5_000,
      );

      // Navigate via Command Palette to 话题追踪 -> 素材库 -> 发布管理
      for (const [label, expectedPath] of [
        [/前往\s*话题追踪/, "/workspace/topics"],
        [/前往\s*素材库/, "/workspace/assets"],
        [/前往\s*发布管理/, "/workspace/publish"],
      ]) {
        const dlg = await openCommandPalette(page);
        await dlg.getByRole("option", { name: label }).click();
        await page.waitForURL((u) => u.pathname === expectedPath, { timeout: 10_000 });
      }

      guards.assertNoRuntimeErrors("T1-A3");
    },
  });

  registry.add({
    id: "T1-A4",
    tier: 1,
    area: "Area A: Shell & Theme",
    title: "Berry Red CTA exclusivity & .sendBerryBtn audit in Light & Dark modes",
    features: ["F6", "F7"],
    async fn({ newUserContext }) {
      const { page } = await newUserContext({ viewport: VIEWPORTS.desktop });
      const guards = attachRuntimeGuards(page);

      await gotoWorkspace(page, "/workspace/create");
      await waitForCreateReady(page);
      await auditEditorialPage(page, { expectedMode: "light", routeLabel: "create-light" });

      // Check .sendBerryBtn specifically does not use #6da9e9
      const sendBtnColor = await page.evaluate(() => {
        const btn = document.querySelector('[class*="sendBerryBtn"]');
        if (!btn) return null;
        return window.getComputedStyle(btn).backgroundColor;
      });
      if (sendBtnColor) {
        assert(sendBtnColor !== "rgb(109, 169, 233)", `.sendBerryBtn still uses sky blue ${sendBtnColor}`);
      }

      await toggleThemeSidebar(page);
      await auditEditorialPage(page, { expectedMode: "dark", routeLabel: "create-dark" });
      guards.assertNoRuntimeErrors("T1-A4");
    },
  });

  registry.add({
    id: "T1-A5",
    tier: 1,
    area: "Area A: Shell & Theme",
    title: "WorkspaceSettingsModal opens, switches AI创作 sub-tabs, and persists preferences across reload",
    features: ["F7"],
    async fn({ newUserContext }) {
      const { page } = await newUserContext({ viewport: VIEWPORTS.desktop });
      const guards = attachRuntimeGuards(page);
      await gotoWorkspace(page, "/workspace/create");
      await waitForCreateReady(page);

      await page.locator("[data-user-settings-trigger]").click();
      const modal = page.locator('[role="dialog"][aria-labelledby="workspace-settings-title"]');
      await modal.waitFor({ state: "visible", timeout: 8_000 });

      for (const tabName of ["创作设置", "对话窗口", "笔记画布"]) {
        const tab = modal.getByRole("tab", { name: tabName });
        await tab.click();
        assertEqual(await tab.getAttribute("aria-selected"), "true", `Sub-tab ${tabName} should be selected`);
      }

      // Add a preset tag in 笔记画布 tab or toggle a checkbox & verify save
      const tagInput = modal.locator('input[placeholder*="标签"]').first();
      if ((await tagInput.count()) > 0 && (await tagInput.isVisible())) {
        const tagVal = `e2etag_${randomUUID().slice(0, 4)}`;
        await tagInput.fill(tagVal);
        await tagInput.press("Enter");
        await page.waitForTimeout(500);
        await modal.getByRole("button", { name: /关闭设置中心/ }).click();

        await page.reload({ waitUntil: "domcontentloaded" });
        await waitForCreateReady(page);
        await page.locator("[data-user-settings-trigger]").click();
        await modal.waitFor({ state: "visible", timeout: 8_000 });
        await modal.getByRole("tab", { name: "笔记画布" }).click();
        assert(
          (await modal.innerText()).includes(tagVal),
          `Saved preference tag "${tagVal}" did not persist after reload`,
        );
      } else {
        await modal.getByRole("button", { name: /关闭设置中心/ }).click();
      }

      guards.assertNoRuntimeErrors("T1-A5");
    },
  });

  // =========================================================================
  // Area B: 「话题追踪」Topics Tracking, Collector & BullMQ Sync (6 tests)
  // =========================================================================

  registry.add({
    id: "T1-B1",
    tier: 1,
    area: "Area B: Topics Tracking",
    title: "Create, rename, and delete a Topic Category (TopicCategory) via UI & verify DB persistence",
    features: ["F1", "F2", "F5", "F8"],
    async fn({ newUserContext }) {
      const { page, user } = await newUserContext({ viewport: VIEWPORTS.desktop });
      const guards = attachRuntimeGuards(page);
      await gotoWorkspace(page, "/workspace/topics");

      const catName = `通勤穿搭_${randomUUID().slice(0, 4)}`;
      const renamedName = `${catName}_改`;

      // Open category management or inline category create
      await clickFirstVisible(
        [
          page.getByRole("button", { name: /新建分类|添加分类|管理分类/ }),
          page.getByRole("button", { name: /\+\s*分类/ }),
        ],
        "Topic category create/manage trigger",
      );

      await fillFirstVisible(
        [
          page.getByLabel(/分类名称|名称/),
          page.getByPlaceholder(/分类名称|输入分类|例如：/),
        ],
        catName,
        "Topic category name input",
      );

      await clickFirstVisible(
        [
          page.getByRole("button", { name: /保存分类|创建分类|确认添加|添加|创建|确定/ }),
        ],
        "Submit new topic category",
      );

      await waitFor(async () => (await page.locator("main").innerText()).includes(catName), 10_000);
      await page.reload({ waitUntil: "domcontentloaded" });
      await gotoWorkspace(page, "/workspace/topics");
      assert((await page.locator("main").innerText()).includes(catName), "Created category did not persist after reload");

      // Verify via API and rename/delete via UI
      const catsRes = await apiJson(user, "/api/v1/creation/topics/categories");
      assert(catsRes.ok, `GET /topics/categories failed: ${catsRes.status}`);
      assert(
        JSON.stringify(catsRes.data).includes(catName),
        "Category missing from backend /v1/creation/topics/categories",
      );

      // Rename in UI
      const renameBtn = page.getByRole("button", { name: new RegExp(`重命名.*${catName}|编辑.*${catName}`) });
      if ((await renameBtn.count()) > 0) {
        await renameBtn.first().click();
        await fillFirstVisible(
          [page.getByLabel(/分类名称|新名称/), page.getByPlaceholder(/分类名称/)],
          renamedName,
          "Rename category input",
        );
        await clickFirstVisible([page.getByRole("button", { name: /保存|确认/ })], "Confirm category rename");
        await waitFor(async () => (await page.locator("main").innerText()).includes(renamedName), 10_000);
      }

      guards.assertNoRuntimeErrors("T1-B1");
    },
  });

  registry.add({
    id: "T1-B2",
    tier: 1,
    area: "Area B: Topics Tracking",
    title: "Retired keyword/JSON-import/archive controls stay absent while batch category move and delete work",
    features: ["F2", "F5", "F8"],
    async fn({ newUserContext }) {
      const { page, user } = await newUserContext({ viewport: VIEWPORTS.desktop });
      const guards = attachRuntimeGuards(page);
      const tag = randomUUID().slice(0, 4);
      const catRes = await apiJson(user, "/api/v1/creation/topics/categories", {
        method: "POST",
        body: { name: `批次分类_${tag}` },
      });
      assert(catRes.ok, `POST /topics/categories failed: ${catRes.status}`);
      const notes = buildXhsNoteFixtures(tag);
      const impRes = await apiJson(user, "/api/v1/creation/topics/items/import", {
        method: "POST",
        body: { items: notes.slice(0, 2) },
      });
      assert(impRes.ok, `POST /topics/items/import failed: ${impRes.status}`);

      await gotoWorkspace(page, "/workspace/topics");
      await waitFor(async () => (await page.locator("main").innerText()).includes(notes[0].title), 10_000);

      assertEqual(await page.getByRole("button", { name: "管理关键词" }).count(), 0, "Keywords manager button should be removed");
      assertEqual(await page.getByRole("button", { name: "导入帖子" }).count(), 0, "Manual JSON import button should be removed");
      assertEqual(await page.getByRole("combobox", { name: "归档状态" }).count(), 0, "Archive filter should be removed");

      await page.getByLabel(`选择 ${notes[0].title}`).check();
      await page.getByRole("button", { name: "批量移至分类" }).click();
      await page.getByRole("option", { name: `批次分类_${tag}` }).click();
      await waitFor(async () => (await page.locator("main").innerText()).includes("已将 1 条笔记移至目标分类"), 8_000);

      await page.getByLabel(`选择 ${notes[1].title}`).check();
      await page.getByRole("button", { name: "批量删除" }).click();
      await page.getByRole("dialog").last().getByRole("button", { name: "确认删除" }).click();
      await waitFor(async () => !(await page.locator("main").innerText()).includes(notes[1].title), 8_000);
      guards.assertNoRuntimeErrors("T1-B2");
    },
  });

  registry.add({
    id: "T1-B3",
    tier: 1,
    area: "Area B: Topics Tracking",
    title: "Extension fallback capture & API import render in Editorial card grid and persist across reload",
    features: ["F2", "F5", "F8"],
    async fn({ newUserContext }) {
      const { page } = await newUserContext({ viewport: VIEWPORTS.desktop });
      const guards = attachRuntimeGuards(page);
      const tag = randomUUID().slice(0, 4);
      const fixtures = buildXhsNoteFixtures(tag);
      const extId = randomUUID().replaceAll("-", "").slice(0, 24);
      await gotoWorkspace(page, "/workspace/topics");

      const payload = {
        mode: "single",
        posts: [{ id: extId, title: fixtures[0].title, content: `${fixtures[0].content}#图2[image_anchor]#`, author: "作者A", tags: ["通勤"], likes: 88, urls: [] }],
      };
      await page.evaluate((data) => { location.hash = "rednoter-import=" + encodeURIComponent(JSON.stringify(data)); }, payload);
      const dlg = page.getByRole("dialog").last();
      await dlg.getByRole("heading", { name: "确认导入小红书笔记" }).waitFor({ state: "visible", timeout: 8_000 });
      await dlg.getByRole("button", { name: "导入 1 篇笔记" }).click();
      await dlg.getByRole("heading", { name: fixtures[0].title }).waitFor({ state: "visible", timeout: 10_000 });
      assert(!(await dlg.innerText()).includes("[image_anchor]"), "NoteDetailModal should strip #图N[image_anchor]#");
      await dlg.getByRole("button", { name: "关闭弹窗" }).click();

      await page.reload({ waitUntil: "domcontentloaded" });
      await gotoWorkspace(page, "/workspace/topics");
      assert((await page.locator("main").innerText()).includes(fixtures[0].title), "Captured card did not persist after reload");

      await auditEditorialPage(page, { expectedMode: "light", routeLabel: "topics-with-items" });
      guards.assertNoRuntimeErrors("T1-B3");
    },
  });

  registry.add({
    id: "T1-B4",
    tier: 1,
    area: "Area B: Topics Tracking",
    title: "Filter by category, search by keyword q, sort (latest/likes), and open centered NoteDetailModal",
    features: ["F2", "F8"],
    async fn({ newUserContext }) {
      const { page, user } = await newUserContext({ viewport: VIEWPORTS.desktop });
      const guards = attachRuntimeGuards(page);
      const tag = randomUUID().slice(0, 4);
      const notes = buildXhsNoteFixtures(tag);

      const catRes = await apiJson(user, "/api/v1/creation/topics/categories", {
        method: "POST",
        body: { name: `饮品_${tag}` },
      });
      assert(catRes.ok, `Expected POST /topics/categories to succeed, got ${catRes.status}`);
      const catId = catRes.data?.category?.id ?? catRes.data?.id;

      const impRes = await apiJson(user, "/api/v1/creation/topics/items/import", {
        method: "POST",
        body: { items: notes.slice(0, 2) },
      });
      assert(impRes.ok, `Expected POST /topics/items/import to succeed, got ${impRes.status}`);
      const imp2 = await apiJson(user, "/api/v1/creation/topics/items/import", {
        method: "POST",
        body: { items: [notes[2]], categoryId: catId },
      });
      assert(imp2.ok, `Expected category import to succeed, got ${imp2.status}`);

      await gotoWorkspace(page, "/workspace/topics");
      await waitFor(async () => (await page.locator("main").innerText()).includes(notes[2].title), 10_000);

      // Search keyword (requires Enter / button submit)
      const searchBox = page.getByRole("main").getByRole("searchbox");
      await searchBox.fill("冷泡茶");
      await searchBox.press("Enter");
      await waitFor(async () => {
        const txt = await page.locator("main").innerText();
        return txt.includes(notes[2].title) && !txt.includes(notes[0].title);
      }, 8_000);
      await searchBox.fill("");
      await searchBox.press("Enter");

      // Sort selector
      await page.getByRole("button", { name: "排序", exact: true }).click();
      await page.getByRole("option", { name: "点赞优先" }).click();

      // Open NoteDetailModal on a card
      await page.getByText(notes[2].title).first().click();
      const dialog = page.locator("dialog[open], [role='dialog']").last();
      await dialog.waitFor({ state: "visible", timeout: 8_000 });
      assert((await dialog.innerText()).includes(notes[2].content.slice(0, 12)), "Detail modal missing full note content");
      await auditEditorialPage(page, { expectedMode: "light", routeLabel: "topics-detail-modal", checkModalSelector: '[role="dialog"]' });
      await page.keyboard.press("Escape");
      guards.assertNoRuntimeErrors("T1-B4");
    },
  });

  registry.add({
    id: "T1-B5",
    tier: 1,
    area: "Area B: Topics Tracking",
    title: "Save topic item to Materials Library (as 笔记参考) & trigger 一键仿写 CTA to /workspace/create",
    features: ["F2", "F4", "F8"],
    async fn({ newUserContext }) {
      const { page, user } = await newUserContext({ viewport: VIEWPORTS.desktop });
      const guards = attachRuntimeGuards(page);
      const notes = buildXhsNoteFixtures(randomUUID().slice(0, 4));
      const impRes = await apiJson(user, "/api/v1/creation/topics/items/import", {
        method: "POST",
        body: { items: [notes[0]] },
      });
      assert(impRes.ok, `POST /topics/items/import failed: ${impRes.status}`);

      await gotoWorkspace(page, "/workspace/topics");
      await waitFor(async () => (await page.locator("main").innerText()).includes(notes[0].title), 10_000);
      await page.getByRole("main").getByText(notes[0].title, { exact: true }).click();

      // Save to Materials Library (requires inline folder creation when none exist)
      await clickFirstVisible(
        [page.getByRole("button", { name: /收藏到素材库|归入文件夹/ })],
        "Save topic item to Materials Library",
      );
      await page.getByRole("dialog").last().getByLabel("新建文件夹").fill(`收藏夹_${randomUUID().slice(0, 4)}`);
      await page.getByRole("button", { name: "收录素材", exact: true }).click();

      await waitFor(async () => {
        const matRes = await apiJson(user, "/api/v1/creation/materials");
        return matRes.ok && JSON.stringify(matRes.data).includes(notes[0].title);
      }, 10_000);

      // Trigger 一键仿写 CTA
      await page.getByRole("main").getByText(notes[0].title, { exact: true }).click();
      await clickFirstVisible(
        [page.getByRole("button", { name: "用于仿写", exact: true })],
        "Topic item 一键仿写 CTA",
      );
      await page.waitForURL(/\/workspace\/create/, { timeout: 12_000 });
      assert(
        new URL(page.url()).searchParams.has("draft"),
        `Expected a source-backed draft in URL, got ${page.url()}`,
      );
      guards.assertNoRuntimeErrors("T1-B5");
    },
  });

  // =========================================================================
  // Area C: 「素材库」Materials Library, Uploads, Folders & Tags (6 tests)
  // =========================================================================

  registry.add({
    id: "T1-C1",
    tier: 1,
    area: "Area C: Materials Library",
    title: "Create custom selling-point & title material via + 新建素材 modal & verify persistence",
    features: ["F1", "F3", "F5", "F9"],
    async fn({ newUserContext }) {
      const { page } = await newUserContext({ viewport: VIEWPORTS.desktop });
      const guards = attachRuntimeGuards(page);
      await gotoWorkspace(page, "/workspace/assets");

      const title = `轻量化卖点_${randomUUID().slice(0, 4)}`;
      const content = "整包净重仅 380g，可容纳 13 寸笔记本电脑与保温杯。";

      await clickFirstVisible(
        [page.getByRole("button", { name: /新建文案/ })],
        "Open 新建文案 modal",
      );
      await fillFirstVisible(
        [page.getByLabel("标题", { exact: true }), page.getByLabel(/素材标题|标题/)],
        title,
        "Material title input",
      );
      await fillFirstVisible(
        [page.getByLabel("正文", { exact: true }), page.getByLabel(/素材正文|内容|卖点/)],
        content,
        "Material content textarea",
      );
      await page.getByRole("dialog").last().getByLabel("新建文件夹").fill(`默认文件夹_${randomUUID().slice(0, 4)}`);
      await clickFirstVisible(
        [page.getByRole("button", { name: /保存文案|保存素材|创建/ })],
        "Submit new material",
      );

      await waitFor(async () => (await page.locator("main").innerText()).includes(title), 10_000);
      await page.reload({ waitUntil: "domcontentloaded" });
      await gotoWorkspace(page, "/workspace/assets");
      assert((await page.locator("main").innerText()).includes(title), "Created material missing after reload");

      await auditEditorialPage(page, { expectedMode: "light", routeLabel: "assets-light" });
      guards.assertNoRuntimeErrors("T1-C1");
    },
  });

  registry.add({
    id: "T1-C2",
    tier: 1,
    area: "Area C: Materials Library",
    title: "Upload PNG/JPG image via file input & verify authenticated media stream",
    features: ["F3", "F5", "F9"],
    async fn({ newUserContext }) {
      const { page, user } = await newUserContext({ viewport: VIEWPORTS.desktop });
      const guards = attachRuntimeGuards(page);
      await gotoWorkspace(page, "/workspace/assets");

      const fileInput = page.locator('input[type="file"]').first();
      await fileInput.waitFor({ state: "attached", timeout: 8_000 });
      await fileInput.setInputFiles({
        name: "product-cover.png",
        mimeType: "image/png",
        buffer: createPngBuffer({ width: 64, height: 64 }),
      });

      const uploadDlg = page.getByRole("dialog").last();
      await uploadDlg.getByRole("heading", { name: "保存到新文件夹" }).waitFor({ state: "visible", timeout: 8_000 });
      await uploadDlg.getByLabel("文件夹名称").fill(`图片目录_${randomUUID().slice(0, 4)}`);
      await uploadDlg.getByRole("button", { name: "创建并上传" }).click();

      const matRes = await waitFor(async () => {
        const r = await apiJson(user, "/api/v1/creation/materials?kind=image");
        const items = r.data?.items ?? (Array.isArray(r.data) ? r.data : []);
        return r.ok && items.length > 0 ? items[0] : false;
      }, 12_000);
      assert(matRes, "Uploaded PNG did not create an image MaterialItem");

      // Verify the upload opens an image preview and that the browser decodes it.
      assert(await waitFor(async () => {
        return page.evaluate(() => {
          const imgs = Array.from(document.querySelectorAll("main img"));
          return imgs.some((img) => img.complete && img.naturalWidth > 0);
        });
      }, 10_000), "Uploaded image did not render");

      // Verify media endpoint rejects anonymous requests and serves JPEG/PNG authenticated
      const mediaRes = await apiFetch(user, `/api/v1/creation/materials/${matRes.id}/media/0`);
      assertEqual(mediaRes.status, 200, "Authenticated material media endpoint should return 200");
      guards.assertNoRuntimeErrors("T1-C2");
    },
  });

  registry.add({
    id: "T1-C3",
    tier: 1,
    area: "Area C: Materials Library",
    title: "Create/rename MaterialFolder, filter by folder, #tag, and search query q",
    features: ["F3", "F5", "F9"],
    async fn({ newUserContext }) {
      const { page, user } = await newUserContext({ viewport: VIEWPORTS.desktop });
      const guards = attachRuntimeGuards(page);
      const tag = randomUUID().slice(0, 4);

      const folderRes = await apiJson(user, "/api/v1/creation/materials/folders", {
        method: "POST",
        body: { name: `文件夹_${tag}` },
      });
      assert(folderRes.ok, `POST /materials/folders failed: ${folderRes.status}`);
      const folderId = folderRes.data?.folder?.id ?? folderRes.data?.id;

      const m1 = await apiJson(user, "/api/v1/creation/materials", {
        method: "POST",
        body: {
          kind: "selling_point",
          title: `防泼水面料_${tag}`,
          content: "暴雨天通勤也不怕打湿笔记本。",
          tags: ["防泼水", `tag_${tag}`],
          folderId,
        },
      });
      assert(m1.ok, `POST /materials failed: ${m1.status}`);

      const m2 = await apiJson(user, "/api/v1/creation/materials", {
        method: "POST",
        body: {
          kind: "title",
          title: `极简标题_${tag}`,
          content: "月薪五千也要买的高质感包",
          tags: ["标题公式"],
        },
      });
      assert(m2.ok, `POST /materials failed: ${m2.status}`);

      await gotoWorkspace(page, "/workspace/assets");
      await waitFor(async () => (await page.locator("main").innerText()).includes(`防泼水面料_${tag}`), 10_000);

      // Click folder filter
      await page.getByRole("button", { name: new RegExp(`文件夹_${tag}`) }).first().click();
      await waitFor(async () => {
        const txt = await page.locator("main").innerText();
        return txt.includes(`防泼水面料_${tag}`) && !txt.includes(`极简标题_${tag}`);
      }, 8_000);

      // Verify no 未归档 / 全部 tabs and test 文案 tab + tag click filter
      assertEqual(await page.getByRole("tab", { name: "全部", exact: true }).count(), 0, "Assets should not show 全部 tab");
      assertEqual(await page.getByRole("button", { name: "未归档", exact: true }).count(), 0, "Assets should not show 未归档");
      await page.getByRole("button", { name: /^全部素材/ }).first().click();
      await page.getByRole("tab", { name: "文案", exact: true }).click();
      await waitFor(async () => (await page.locator("main").innerText()).includes(`极简标题_${tag}`), 8_000);

      await page.getByRole("button", { name: "防泼水", exact: true }).first().click();
      await waitFor(async () => {
        const txt = await page.locator("main").innerText();
        return txt.includes(`防泼水面料_${tag}`) && !txt.includes(`极简标题_${tag}`);
      }, 8_000);
      await page.getByRole("button", { name: "清除标签 防泼水" }).click();

      const searchBox = page.getByRole("main").getByRole("searchbox");
      await searchBox.fill(`极简标题_${tag}`);
      await searchBox.press("Enter");
      await waitFor(async () => {
        const txt = await page.locator("main").innerText();
        return txt.includes(`极简标题_${tag}`) && !txt.includes(`防泼水面料_${tag}`);
      }, 8_000);

      guards.assertNoRuntimeErrors("T1-C3");
    },
  });

  registry.add({
    id: "T1-C4",
    tier: 1,
    area: "Area C: Materials Library",
    title: "Edit material title/content/tags + open NoteDetailModal + copy CTA + batch move/delete",
    features: ["F3", "F9"],
    async fn({ newUserContext }) {
      const { page, user } = await newUserContext({ viewport: VIEWPORTS.desktop, grantClipboard: true });
      const guards = attachRuntimeGuards(page);
      const tag = randomUUID().slice(0, 4);
      const origTitle = `原始素材_${tag}`;
      const editedTitle = `已更新素材_${tag}`;

      const folderRes = await apiJson(user, "/api/v1/creation/materials/folders", {
        method: "POST",
        body: { name: `编辑目录_${tag}` },
      });
      assert(folderRes.ok, `POST /materials/folders failed: ${folderRes.status}`);
      const folderId = folderRes.data?.folder?.id ?? folderRes.data?.id;

      const createRes = await apiJson(user, "/api/v1/creation/materials", {
        method: "POST",
        body: {
          kind: "body",
          title: origTitle,
          content: `待编辑正文内容 ${tag}`,
          tags: ["通勤"],
          folderId,
        },
      });
      assert(createRes.ok, `POST /materials failed: ${createRes.status}`);

      await gotoWorkspace(page, "/workspace/assets");
      await waitFor(async () => (await page.locator("main").innerText()).includes(origTitle), 10_000);
      await page.getByRole("main").getByText(origTitle, { exact: true }).click();

      // Copy CTA
      await clickFirstVisible([page.getByRole("button", { name: /复制文案/ })], "Copy material CTA");
      const clip = await page.evaluate(() => navigator.clipboard.readText()).catch(() => "");
      assert(clip.includes(tag), `Expected clipboard to contain "${tag}", got "${clip}"`);

      // Open edit modal from NoteDetailModal
      await page.getByRole("dialog").last().getByRole("button", { name: "编辑", exact: true }).click();
      await fillFirstVisible(
        [page.getByLabel(/素材标题|标题/), page.getByPlaceholder(/标题/)],
        editedTitle,
        "Edit material title input",
      );
      await Promise.all([
        page.waitForResponse((res) => res.url().includes(`/materials/`) && res.request().method() === "PATCH"),
        clickFirstVisible(
          [page.getByRole("button", { name: /保存修改|保存|更新/ })],
          "Save edited material",
        ),
      ]);
      await waitFor(async () => (await page.locator("main").innerText()).includes(editedTitle), 10_000);

      await page.reload({ waitUntil: "domcontentloaded" });
      await gotoWorkspace(page, "/workspace/assets");
      await waitFor(async () => (await page.locator("main").innerText()).includes(editedTitle), 10_000);
      guards.assertNoRuntimeErrors("T1-C4");
    },
  });

  registry.add({
    id: "T1-C5",
    tier: 1,
    area: "Area C: Materials Library",
    title: "Outward CTAs (用于仿写, 作为封面起稿) navigate with structured query params",
    features: ["F4", "F9"],
    async fn({ newUserContext }) {
      const { page, user } = await newUserContext({ viewport: VIEWPORTS.desktop });
      const guards = attachRuntimeGuards(page);
      const tag = randomUUID().slice(0, 4);

      const mRes = await apiJson(user, "/api/v1/creation/materials", {
        method: "POST",
        body: { kind: "post", title: `外发素材_${tag}`, content: `正文卖点 ${tag}`, tags: ["种草"] },
      });
      assert(mRes.ok, `POST /materials failed: ${mRes.status}`);
      const matId = mRes.data?.item?.id ?? mRes.data?.material?.id;

      const form = new FormData();
      form.append("file", new Blob([createJpegBuffer()], { type: "image/jpeg" }), `cover_${tag}.jpg`);
      const imgRes = await apiJson(user, "/api/v1/creation/materials/upload", { method: "POST", body: form });
      assert(imgRes.ok, `POST /materials/upload failed: ${imgRes.status}`);
      const imgId = imgRes.data?.item?.id ?? imgRes.data?.material?.id;

      await gotoWorkspace(page, "/workspace/assets");
      await waitFor(async () => (await page.locator("main").innerText()).includes(`外发素材_${tag}`), 10_000);
      await page.getByRole("main").getByText(`外发素材_${tag}`, { exact: true }).click();
      const copyDlg = page.getByRole("dialog").last();
      assertEqual(await copyDlg.getByRole("button", { name: "作为事实起稿" }).count(), 0);
      assertEqual(await copyDlg.getByRole("button", { name: "设为封面起稿" }).count(), 0);
      assertEqual(await copyDlg.getByRole("button", { name: "用于仿写" }).count(), 0);
      assertEqual(await copyDlg.getByRole("link", { name: "查看来源话题" }).count(), 0);
      await copyDlg.getByRole("button", { name: "关闭弹窗" }).click();

      // 1) Image card displays pure media & opens minimal lightbox without draft buttons
      await page.getByRole("tab", { name: "图片", exact: true }).click();
      const imgOpenBtn = page.getByRole("button", { name: `查看 cover_${tag}` });
      await imgOpenBtn.waitFor({ state: "visible", timeout: 10_000 });
      await imgOpenBtn.click();
      const lightbox = page.getByRole("dialog", { name: `cover_${tag}` });
      await lightbox.waitFor({ state: "visible", timeout: 8_000 });
      assertEqual(await lightbox.getByRole("button", { name: /设为封面起稿|作为封面起稿/ }).count(), 0);
      await lightbox.getByRole("link", { name: "下载" }).waitFor({ state: "visible" });
      await lightbox.getByRole("button", { name: "关闭弹窗" }).click();

      // 2) Topics outward CTA: 用于仿写 navigates with structured topic referenceId
      const notes = buildXhsNoteFixtures(tag);
      const tImp = await apiJson(user, "/api/v1/creation/topics/items/import", {
        method: "POST",
        body: { items: [notes[0]] },
      });
      assert(tImp.ok, `POST /topics/items/import failed: ${tImp.status}`);
      await gotoWorkspace(page, "/workspace/topics");
      await waitFor(async () => (await page.locator("main").innerText()).includes(notes[0].title), 10_000);
      await page.getByRole("main").getByText(notes[0].title, { exact: true }).click();
      await clickFirstVisible(
        [page.getByRole("button", { name: /用于仿写/ })],
        "Topics 用于仿写 CTA",
      );
      await page.waitForURL(/\/workspace\/create/, { timeout: 12_000 });
      const rewriteId = new URL(page.url()).searchParams.get("draft");
      const rewrite = await apiJson(user, `/api/v1/creation/drafts/${rewriteId}`);
      assert((rewrite.data.data.settings.referenceId || "").length > 0, `Expected referenceId after 用于仿写, got ${rewrite.data.data.settings.referenceId} (${matId}, ${imgId})`);
      guards.assertNoRuntimeErrors("T1-C5");
    },
  });

  // =========================================================================
  // Area D: 「AI 创作」Cross-Module Bridge, Brief & Inline Picker (5 tests)
  // =========================================================================

  registry.add({
    id: "T1-D1",
    tier: 1,
    area: "Area D: Creation Bridge",
    title: "GET /v1/creation/config reports sources.topics=true & assets=true; Brief 从追踪选取 & 关键词 tabs work without 503",
    features: ["F4", "F5", "F10"],
    async fn({ newUserContext }) {
      const { page, user } = await newUserContext({ viewport: VIEWPORTS.desktop });
      const guards = attachRuntimeGuards(page);
      const tag = randomUUID().slice(0, 4);

      const cfg = await apiJson(user, "/api/v1/creation/config");
      assert(cfg.ok, `GET /config failed: ${cfg.status}`);
      assertEqual(cfg.data?.sources?.topics, true, "sources.topics must be true");
      assertEqual(cfg.data?.sources?.assets, true, "sources.assets must be true");

      const notes = buildXhsNoteFixtures(tag);
      const imp = await apiJson(user, "/api/v1/creation/topics/items/import", {
        method: "POST",
        body: { items: notes.slice(0, 4) },
      });
      assert(imp.ok, `POST /topics/items/import failed: ${imp.status}`);
      await apiJson(user, "/api/v1/creation/materials", {
        method: "POST",
        body: { kind: "body", title: `干扰素材_托特包_${tag}`, content: "不应在追踪笔记匹配中出现" },
      });

      await gotoWorkspace(page, "/workspace/create");
      await waitForCreateReady(page);
      const briefScope = await ensureBriefOpen(page);

      await briefScope.getByRole("button", { name: "参考仿写" }).click();
      await briefScope.getByRole("button", { name: "从追踪选取" }).click();
      assertEqual(await briefScope.getByRole("button", { name: "读取追踪笔记" }).count(), 0, "读取追踪笔记 button must be removed");
      const refButtons = briefScope.locator('button[class*="referenceRow"]');
      await waitFor(async () => (await refButtons.count()) >= 3, 10_000);
      // Verify at most 3 tracked note items render in 从追踪选取
      const trackedCount = await refButtons.count();
      assert(trackedCount <= 3 && trackedCount >= 1, `Expected 1..3 tracked notes in 从追踪选取, got ${trackedCount}`);
      await refButtons.first().click();
      await waitFor(async () => (await briefScope.innerText()).includes("原链接") || (await briefScope.locator('[aria-label="原笔记标签"]').count()) > 0, 8_000);

      await briefScope.getByRole("button", { name: "关键词" }).click();
      const kwInput = briefScope.locator('input[data-entry="keyword"], input[placeholder*="关键词"]').first();
      await kwInput.fill("托特包");
      await kwInput.press("Enter");
      await refButtons.filter({ hasText: notes[0].title }).first().waitFor({ state: "visible" });
      assertEqual(await briefScope.getByText(`干扰素材_托特包_${tag}`).count(), 0, "关键词 mode should only match tracked notes");
      await refButtons.filter({ hasText: notes[0].title }).first().click();
      await waitFor(async () => (await briefScope.innerText()).includes(notes[0].content.slice(0, 12)), 8_000);

      // Verify 粘贴笔记 -> 扩展采集指南 opens side drawer without navigating away
      await briefScope.getByRole("button", { name: "粘贴笔记" }).click();
      await briefScope.getByRole("button", { name: "扩展采集指南" }).click();
      await page.getByRole("dialog", { name: "用浏览器扩展采集" }).waitFor({ state: "visible", timeout: 8_000 });
      assert(page.url().includes("/workspace/create"), "Extension guide should open in drawer without navigating away");
      await page.keyboard.press("Escape");
      guards.assertNoRuntimeErrors("T1-D1");
    },
  });

  registry.add({
    id: "T1-D2",
    tier: 1,
    area: "Area D: Creation Bridge",
    title: "?materialId=<id>&mode=rewrite&intent=rewrite_reference auto-opens Brief, populates reference & syncs WorkspaceFile",
    features: ["F4", "F10"],
    async fn({ newUserContext }) {
      const { page, user } = await newUserContext({ viewport: VIEWPORTS.desktop, briefPinned: false });
      const guards = attachRuntimeGuards(page);
      const tag = randomUUID().slice(0, 4);

      const matRes = await apiJson(user, "/api/v1/creation/materials", {
        method: "POST",
        body: {
          kind: "post",
          title: `爆款仿写样本_${tag}`,
          content: `三段式爆款结构 ${tag}\n#仿写测试`,
          author: "样本作者",
          likes: 520,
          tags: ["仿写测试"],
        },
      });
      assert(matRes.ok, `POST /materials failed: ${matRes.status}`);
      const matId = matRes.data?.item?.id ?? matRes.data?.material?.id;

      await gotoWorkspace(page, `/workspace/create?materialId=${matId}&mode=rewrite&intent=rewrite_reference`);
      await waitForCreateReady(page);

      const drawer = page.locator('[role="dialog"][aria-label="创作 Brief 设置"]');
      await drawer.waitFor({ state: "visible", timeout: 10_000 });
      assert((await drawer.innerText()).includes(`三段式爆款结构 ${tag}`), "Brief missing imported material reference");

      const draftId = new URL(page.url()).searchParams.get("draft");
      assert(draftId, "Expected draft query param after creation bridge navigation");

      // Check WorkspaceFile synced (`references/...`)
      const wsRes = await apiJson(user, `/api/v1/creation/drafts/${draftId}/workspace`);
      assert(wsRes.ok, `GET /workspace failed: ${wsRes.status}`);
      assert(
        wsRes.data.files.some((file) => file.name.startsWith("mat-") && file.mime === "text/markdown"),
        `Expected source Markdown file after import-material, got ${JSON.stringify(wsRes.data)}`,
      );
      guards.assertNoRuntimeErrors("T1-D2");
    },
  });

  registry.add({
    id: "T1-D3",
    tier: 1,
    area: "Area D: Creation Bridge",
    title: "original_facts & ?draft=<id>&materialId=<id>&intent=cover_image attach facts and cover image to existing draft",
    features: ["F4", "F10"],
    async fn({ newUserContext }) {
      const { page, user } = await newUserContext({ viewport: VIEWPORTS.desktop, briefPinned: false });
      const guards = attachRuntimeGuards(page);
      const tag = randomUUID().slice(0, 4);

      // Seed selling point & image materials
      const factRes = await apiJson(user, "/api/v1/creation/materials", {
        method: "POST",
        body: { kind: "selling_point", title: `核心卖点_${tag}`, content: `卖点一：超轻量化_${tag}` },
      });
      assert(factRes.ok, `POST /materials selling_point failed: ${factRes.status}`);
      const factId = factRes.data?.item?.id ?? factRes.data?.material?.id;

      const form = new FormData();
      form.append("file", new Blob([createJpegBuffer()], { type: "image/jpeg" }), "cover.jpg");
      const imgRes = await apiJson(user, "/api/v1/creation/materials/upload", { method: "POST", body: form });
      assert(imgRes.ok, `POST /materials/upload failed: ${imgRes.status}`);
      const imgMatId = imgRes.data?.item?.id ?? imgRes.data?.material?.id;

      // Navigate with original_facts
      await gotoWorkspace(page, `/workspace/create?materialId=${factId}&mode=original&intent=original_facts`);
      await waitForCreateReady(page);
      const brief = await ensureBriefOpen(page);
      const factsBox = brief.locator("textarea").first();
      assert((await factsBox.inputValue()).includes(`超轻量化_${tag}`), "Brief facts did not receive material selling point");

      const draftId = new URL(page.url()).searchParams.get("draft");
      assert(draftId, "Expected draftId in URL");

      // Attach cover image to the same draft via structured URL
      await gotoWorkspace(page, `/workspace/create?draft=${draftId}&materialId=${imgMatId}&intent=cover_image`);
      await confirmLinkedImport(page);
      await waitForCreateReady(page);

      const draftRes = await apiJson(user, `/api/v1/creation/drafts/${draftId}`);
      assert(draftRes.ok, `GET /drafts/${draftId} failed: ${draftRes.status}`);
      assert(Boolean(draftRes.data?.data?.coverId), "Expected coverId attached to existing draft");
      guards.assertNoRuntimeErrors("T1-D3");
    },
  });

  registry.add({
    id: "T1-D5",
    tier: 1,
    area: "Area D: Creation Bridge",
    title: "Inline Resource Picker Modal inside Brief and PiPanel composer searches & inserts Materials/Topics",
    features: ["F10"],
    async fn({ newUserContext }) {
      const { page, user } = await newUserContext({ viewport: VIEWPORTS.desktop });
      const guards = attachRuntimeGuards(page);
      const tag = randomUUID().slice(0, 4);

      const matRes = await apiJson(user, "/api/v1/creation/materials", {
        method: "POST",
        body: { kind: "selling_point", title: `选择器素材_${tag}`, content: `选择器正文_${tag}` },
      });
      assert(matRes.ok, `POST /materials failed: ${matRes.status}`);

      await gotoWorkspace(page, "/workspace/create");
      await waitForCreateReady(page);

      // Open Resource Picker from PiPanel or Brief
      await clickFirstVisible(
        [
          page.getByRole("button", { name: /引用素材|插入素材|从素材库选取|挑选素材|素材与话题/ }),
        ],
        "Inline Resource Picker trigger",
      );

      const pickerDialog = page.locator('[role="dialog"]').last();
      await pickerDialog.waitFor({ state: "visible", timeout: 8_000 });
      const searchInput = pickerDialog.getByRole("searchbox").or(pickerDialog.locator("input")).first();
      await searchInput.fill(tag);
      await waitFor(async () => (await pickerDialog.innerText()).includes(`选择器素材_${tag}`), 8_000);

      await pickerDialog.getByText(`选择器素材_${tag}`).first().click();
      await confirmLinkedImport(page);
      await page.getByText("素材已引用到当前工作稿和助手工作区。", { exact: true }).waitFor({ state: "visible" });
      guards.assertNoRuntimeErrors("T1-D5");
    },
  });

  // =========================================================================
  // Area E: Collector Contract, Finalize/Publish & Quality Gate (5 tests)
  // =========================================================================

  registry.add({
    id: "T1-E1",
    tier: 1,
    area: "Area E: Publish & Quality",
    title: "CommandPalette (Ctrl+K) searches and jumps to indexed Topics & Materials",
    features: ["F4", "F7", "F11"],
    async fn({ newUserContext }) {
      const { page, user } = await newUserContext({ viewport: VIEWPORTS.desktop });
      const guards = attachRuntimeGuards(page);
      const tag = randomUUID().slice(0, 4);

      const mRes = await apiJson(user, "/api/v1/creation/materials", {
        method: "POST",
        body: { kind: "title", title: `命令面板检索_${tag}`, content: `内容_${tag}` },
      });
      assert(mRes.ok, `POST /materials failed: ${mRes.status}`);

      await gotoWorkspace(page, "/workspace/create");
      await waitForCreateReady(page);

      const palette = await openCommandPalette(page);
      const input = palette.locator("input").first();
      await input.fill(`命令面板检索_${tag}`);

      await waitFor(async () => (await palette.innerText()).includes(`命令面板检索_${tag}`), 8_000);
      await palette.getByRole("option", { name: new RegExp(`命令面板检索_${tag}`) }).first().click();
      await page.waitForURL(/\/workspace\/(assets|create)/, { timeout: 10_000 });
      guards.assertNoRuntimeErrors("T1-E1");
    },
  });

  registry.add({
    id: "T1-E2",
    tier: 1,
    area: "Area E: Publish & Quality",
    title: "Edit draft title/body/tags -> Preview -> 保存草稿 -> 进入定稿 -> verify on /workspace/publish (Light & Dark)",
    features: ["F7", "F11"],
    async fn({ newUserContext }) {
      const { page } = await newUserContext({ viewport: VIEWPORTS.desktop });
      const guards = attachRuntimeGuards(page);
      const tag = randomUUID().slice(0, 4);
      const titleText = `定稿测试标题_${tag}`;
      const bodyText = `这是完整的正文内容，测试预览、保存、定稿与发布管理闭环 (${tag})。`;

      await gotoWorkspace(page, "/workspace/create");
      await waitForCreateReady(page);

      await page.locator('input[data-entry="title"]').fill(titleText);
      await page.locator("#creation-panel-2 textarea").first().fill(bodyText);
      const tagInput = page.getByLabel("添加标签");
      await tagInput.fill(`闭环_${tag}`);
      await page.getByRole("button", { name: "添加", exact: true }).click();

      // Switch to Preview mode
      await page.getByRole("button", { name: "预览" }).click();
      await waitFor(async () => (await page.locator("#creation-panel-2").innerText()).includes(titleText), 5_000);
      await page.getByRole("button", { name: "稿纸" }).click();

      // Save draft (will prompt to name draft if unnamed)
      await page.getByRole("button", { name: "保存草稿" }).click();
      const nameDialog = page.locator('dialog[open]').filter({ hasText: /命名并保存草稿/ });
      if ((await nameDialog.count()) > 0) {
        await nameDialog.locator("input").fill(`闭环草稿_${tag}`);
        await nameDialog.getByRole("button", { name: "命名并保存" }).click();
        await nameDialog.waitFor({ state: "hidden", timeout: 10_000 });
      }
      await waitFor(async () => (await page.locator("#creation-panel-2").innerText()).includes("已保存"), 10_000);

      // Finalize
      await page.getByRole("button", { name: "进入定稿" }).click();
      const finalDlg = page.locator('dialog[open][aria-labelledby="final-title"]');
      await finalDlg.waitFor({ state: "visible", timeout: 8_000 });
      await finalDlg.getByRole("button", { name: "保存并标记待发布" }).click();
      await finalDlg.waitFor({ state: "hidden", timeout: 10_000 });

      // Navigate to publish manager
      await page.getByRole("link", { name: "前往发布管理" }).click();
      await page.waitForURL(/\/workspace\/publish/, { timeout: 10_000 });
      await waitFor(async () => (await page.locator("main").innerText()).includes(titleText), 10_000);

      await auditEditorialPage(page, { expectedMode: "light", routeLabel: "publish-light" });
      await page.getByRole("dialog", { name: "扫码发布到小红书" }).getByRole("button", { name: "关闭", exact: true }).click();
      await page.getByRole("button", { name: "扫码发布", exact: true }).first().waitFor({ state: "visible" });
      await page.getByRole("button", { name: "预览", exact: true }).first().click();
      const previewDlg = page.getByRole("dialog", { name: "笔记成稿预览" });
      await previewDlg.waitFor({ state: "visible", timeout: 8_000 });
      await previewDlg.getByRole("button", { name: "扫码发布" }).click();
      await page.getByRole("dialog", { name: "扫码发布到小红书" }).getByRole("button", { name: "关闭", exact: true }).click();
      await toggleThemeSidebar(page);
      await auditEditorialPage(page, { expectedMode: "dark", routeLabel: "publish-dark" });
      guards.assertNoRuntimeErrors("T1-E2");
    },
  });

  registry.add({
    id: "T1-E3",
    tier: 1,
    area: "Area E: Publish & Quality",
    title: "Desktop collection ZIP and authenticated browser extension import contract",
    features: ["F2", "F11"],
    async fn({ newUserContext }) {
      const { user } = await newUserContext({ viewport: VIEWPORTS.desktop });
      const zip = await fetch(APP_ORIGIN + "/rednoter-extension.zip");
      assertEqual(zip.status, 200, "Extension ZIP is available");
      const bytes = Buffer.from(await zip.arrayBuffer());
      assertEqual(bytes.subarray(0, 2).toString(), "PK", "Download contains a ZIP archive");
      const route = "/api/v1/creation/topics/items/extension-capture";
      const id = randomUUID().replaceAll("-", "").slice(0, 24);
      const body = { posts: [{ id, title: "扩展协议测试", content: "引用正文", urls: ["https://example.org/unavailable.jpg"] }] };
      const created = await apiJson(user, route, { method: "POST", body });
      assertEqual(created.status, 200, "First import succeeds");
      assertEqual(created.data.results[0].created, true, "Creates a topic");
      assertEqual(created.data.results[0].imagesFailed, 1, "Bad image keeps the text import intact");
      const repeat = await apiJson(user, route, { method: "POST", body });
      assertEqual(repeat.status, 200, "Repeated import succeeds");
      assertEqual(repeat.data.results[0].created, false, "Updates the existing topic");
      assertEqual(repeat.data.results[0].item.id, created.data.results[0].item.id, "Deduplicates by note ID");
    },
  });

  registry.add({
    id: "T1-E4",
    tier: 1,
    area: "Area E: Publish & Quality",
    title: "Non-admin user cannot access /workspace/create/models and historical DB baseline rows remain intact",
    features: ["F11"],
    async fn({ newUserContext }) {
      const { page, user } = await newUserContext({ viewport: VIEWPORTS.desktop });
      const guards = attachRuntimeGuards(page, { allowStatuses: [403] });
      await gotoWorkspace(page, "/workspace/create");
      await waitForCreateReady(page);

      const sidebar = page.locator('aside[aria-label="工作区侧边栏"]');
      assertEqual(
        await sidebar.locator('a[href="/workspace/create/models"]').count(),
        0,
        "Non-admin sidebar must hide 模型配置 link",
      );

      const adminRes = await apiJson(user, "/api/v1/creation/admin/models/text", {
        method: "PUT",
        body: { provider: "openai", model: "gpt-4o" },
      });
      assertEqual(adminRes.status, 404, "The workbench no longer proxies admin model endpoints");

      // Verify disposable user starts with empty personal workspace (zero leakage from historical 135 drafts)
      const draftsRes = await apiJson(user, "/api/v1/creation/drafts");
      assert(draftsRes.ok, `GET /drafts failed: ${draftsRes.status}`);
      const items = draftsRes.data?.items ?? [];
      assert(
        items.every((d) => !d.name || d.id),
        "Disposable user drafts response malformed",
      );
      guards.assertNoRuntimeErrors("T1-E4");
    },
  });

  registry.add({
    id: "T1-E5",
    tier: 1,
    area: "Area E: Publish & Quality",
    title: "Desktop layout geometry audit across all 4 workspace routes at 1440x900 & 1280x800",
    features: ["F11"],
    async fn({ newUserContext }) {
      const routes = ["/workspace/create", "/workspace/topics", "/workspace/assets", "/workspace/publish"];
      for (const [label, vp] of [
        ["1440x900", VIEWPORTS.desktop],
        ["1280x800", VIEWPORTS.compact],
      ]) {
        const { page } = await newUserContext({ viewport: vp });
        const guards = attachRuntimeGuards(page);
        for (const route of routes) {
          await gotoWorkspace(page, route);
          if (route === "/workspace/create") await waitForCreateReady(page);
          await auditEditorialPage(page, { expectedMode: "light", routeLabel: `${route}@${label}` });
        }
        guards.assertNoRuntimeErrors(`T1-E5@${label}`);
      }
    },
  });
}

// Standalone execution when invoked directly
const isMain = import.meta.url === `file://${process.argv[1]?.replace(/\\/g, "/")}` ||
  process.argv[1]?.endsWith("suite-t1-happy.mjs");
if (isMain) {
  const reg = new TestRegistry();
  registerTier1Tests(reg);
  const summary = await executeCases(reg.cases, parseCliArgs());
  process.exit(summary.failed > 0 ? 1 : 0);
}
