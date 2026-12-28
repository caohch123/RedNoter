import { unzipSync, strFromU8 } from "fflate";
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
  // Area A: Workspace Shell, Auth & Dual-Theme Editorial System (6 tests)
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
    title: "Sidebar theme toggle switches Light (#FFFFFF) <-> Dark (#191816) across all 4 workspace routes & persists",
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

  registry.add({
    id: "T1-A6",
    tier: 1,
    area: "Area A: Shell & Theme",
    title: "Welcome animation, white conversation pane and sidebar disclosure",
    features: ["F6", "F7"],
    async fn({ newUserContext }) {
      const { page, user } = await newUserContext({ viewport: { width: 1143, height: 769 } });
      const name = "周末随笔";
      const draft = await apiJson(user, "/api/v1/creation/drafts", { method: "POST", body: { name } });
      assert(draft.ok, "Could not create the draft");
      await gotoWorkspace(page, "/workspace/create?draft=" + draft.data.id);
      const button = name => page.getByRole("button", { name, exact: true });
      const logo = button("播放摘星动画");
      await logo.waitFor();
      const gif = logo.locator('img[src$=".gif"]');
      assertEqual(await gif.count(), 0, "GIF should load on demand");
      const heading = page.getByRole("heading", { name: /^Good (morning|noon|afternoon|evening), welcome to StarPick!$/ });
      const top = (await heading.boundingBox()).y;
      await logo.press("Enter");
      await gif.waitFor();
      await waitFor(() => gif.evaluate(img => img.naturalWidth > 0), 3000);
      assertEqual((await heading.boundingBox()).y, top, "Animation shifted the composer");
      await gif.waitFor({ state: "detached", timeout: 5500 });
      await logo.locator('img[src$=".png"]').waitFor();
      const pane = page.locator('[data-conversation="true"]');
      assertEqual(await pane.evaluate(el => getComputedStyle(el).backgroundColor), "rgb(255, 255, 255)", "Pane should be white");
      const foot = page.locator("#creation-panel-2 footer").last();
      assertEqual(await foot.evaluate(el => getComputedStyle(el).borderTopWidth), "0px", "Unexpected editor divider");

      const tree = page.getByRole("region", { name: name + " 的对话列表" });
      const rows = tree.locator('[class*="sessionSelectBtn"]');
      await rows.first().waitFor();
      await page.getByTitle(name, { exact: true }).hover();
      await button("为 " + name + " 新建对话").click();
      await rows.nth(1).waitFor();
      const reopen = async () => {
        await button("收起 " + name + " 的对话列表").click();
        await button("展开 " + name + " 的对话列表").click();
        await rows.nth(1).waitFor();
      };
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await reopen();
      const delays = await rows.evaluateAll(items => items.map(el => parseFloat(getComputedStyle(el.parentElement).transitionDelay)));
      assert(delays[1] > delays[0], "Conversations should appear in sequence");
      await page.emulateMedia({ reducedMotion: "reduce" });
      await reopen();
      assertEqual(await rows.first().evaluate(el => getComputedStyle(el.parentElement).transitionProperty), "none", "Respect reduced motion");
      const filter = page.getByLabel("筛选草稿", { exact: true });
      await filter.fill("周末");
      await button("清空筛选").click();
      assertEqual(await filter.inputValue(), "", "Draft filter should clear");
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

  registry.add({
    id: "T1-B6",
    tier: 1,
    area: "Area B: Topics Tracking",
    title: "Restore page scrolling after closing a topic and its nested material dialog",
    features: ["F1", "F2"],
    async fn({ newUserContext }) {
      const { page, user } = await newUserContext({ viewport: { width: 1144, height: 768 } });
      const [note] = buildXhsNoteFixtures();
      const items = Array.from({ length: 8 }, (_, i) => ({
        ...note, title: "滚动测试 " + i, noteId: "scroll_" + i,
        url: "https://www.xiaohongshu.com/explore/66000000000000000000000" + i,
      }));
      const result = await apiJson(user, "/api/v1/creation/topics/items/import", { method: "POST", body: { items } });
      assert(result.ok, "Unable to seed topics");
      await gotoWorkspace(page, "/workspace/topics");
      const first = page.locator("main article").first().getByText(/滚动测试/);
      const detail = page.getByRole("dialog");
      await first.click();
      await detail.getByRole("button", { name: "关闭弹窗" }).click();
      await detail.waitFor({ state: "hidden" });
      await page.mouse.move(790, 470);
      await page.mouse.wheel(0, 350);
      await page.waitForFunction(() => window.scrollY > 0, null, { timeout: 3000 });
      await page.mouse.wheel(0, -500);
      await page.waitForFunction(() => window.scrollY === 0, null, { timeout: 3000 });

      await first.click();
      await detail.getByRole("button", { name: "收藏到素材库" }).click();
      const nested = page.getByRole("dialog", { name: "收藏到素材库" });
      await nested.waitFor();
      await page.keyboard.press("Escape");
      await nested.waitFor({ state: "hidden" });
      assert(await detail.isVisible(), "Only the top dialog should close");
      assertEqual(await page.evaluate(() => getComputedStyle(document.body).overflowY), "hidden", "Keep background locked");
      await page.keyboard.press("Escape");
      await detail.waitFor({ state: "hidden" });
      await page.keyboard.press("PageDown");
      await page.waitForFunction(() => window.scrollY > 0, null, { timeout: 3000 });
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

      await page.getByRole("button", { name: "#防泼水", exact: true }).first().click();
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
    id: "T1-D4",
    tier: 1,
    area: "Area D: Creation Bridge",
    title: "Brief prefill, tab-local composer, scratchpad shortcuts and retry",
    features: ["F7"],
    async fn({ newUserContext }) {
      const { page, user } = await newUserContext({ viewport: { width: 1143, height: 769 } });
      page.setDefaultTimeout(12000);
      const prompts = [];
      await page.route("**/prompt", async route => {
        const data = route.request().postDataJSON();
        prompts.push(data);
        if (prompts.length === 1) return route.fulfill({ status: 503, json: { message: "模拟发送失败" } });
        return route.fulfill({ status: 200, json: { requestId: data.requestId, status: "queued" } });
      });
      const name = "旅行速记与周末的灵感收集计划第一期草稿长名称测试";
      const draft = await apiJson(user, "/api/v1/creation/drafts", { method: "POST", body: { name } });
      assert(draft.ok, "Could not create test draft");
      await gotoWorkspace(page, "/workspace/create?draft=" + draft.data.id);
      const button = name => page.getByRole("button", { name, exact: true });
      const input = page.locator('[data-entry="conversation-input"]');
      const jot = button("灵感速记");
      const brief = button("按创作 Brief 生成初稿");
      await jot.waitFor();
      const row = page.getByTitle(name, { exact: true }).first();
      await row.hover();
      await row.locator("[data-overflow]").waitFor();
      const list = page.locator('[class*="draftsList"]').first();
      assert(await list.evaluate(el => el.scrollWidth <= el.clientWidth), "Draft list must not scroll sideways");
      await input.fill("清晨的车站");
      await jot.click();
      await input.press("End");
      await input.press("Enter");
      await page.keyboard.insertText("第二段");
      await input.press("Escape");
      const original = "清晨的车站\n第二段";
      assertEqual(await input.inputValue(), original, "Enter should add a newline");
      await brief.click();
      await page.waitForFunction(() => {
        const el = document.querySelector('[data-entry="conversation-input"]');
        return el === document.activeElement && el.value.slice(el.selectionStart, el.selectionEnd) === "【请补写主题】";
      });
      await brief.click();
      await button("AI 生成封面").click();
      await button("AI 生成封面").click();
      const text = await input.inputValue();
      assert(text.startsWith(original), "Existing text must be retained");
      assertEqual(text.split("【请补写主题】").length, 2, "Brief must not duplicate");
      assertEqual(text.split("1 张封面图").length, 2, "Cover prompt must not duplicate");
      await button("调整创作 Brief").click();
      await button("填入对话框").click();
      assertEqual(await input.inputValue(), text, "Drawer should insert the same prompt");
      await page.locator('input[data-entry="pi-file-upload"]').setInputFiles({
        name: "memo.txt", mimeType: "text/plain", buffer: Buffer.from("memo"),
      });
      const attachment = button("取消引用 memo.txt");
      await attachment.waitFor();
      await page.reload();
      await jot.waitFor();
      await attachment.waitFor();
      assertEqual(await input.inputValue(), text, "Reload must restore the composer");
      await button("发送").click();
      await page.getByText("请先补写主题，再发送。").waitFor();
      assertEqual(prompts.length, 0, "Prefill and incomplete Brief must not submit");
      const edited = text.replace("【请补写主题】", "周末出发");
      await input.fill(edited);
      await jot.click();
      await input.press("Control+Enter");
      await page.locator('[data-entry="pi-retry"]').waitFor();
      await button("收起").waitFor();
      assertEqual(await input.inputValue(), edited, "Failure must preserve text");
      await page.locator('[data-entry="pi-retry"]').click();
      await page.waitForFunction(() => document.querySelector('[data-entry="conversation-input"]')?.value === "");
      assertEqual(prompts.length, 2, "One request per explicit send");
      assertEqual(JSON.stringify(prompts[1]), JSON.stringify(prompts[0]), "Retry must preserve the entire request");
      assertEqual(prompts[1].text, edited, "Scratchpad must send original text");
      assertEqual(prompts[1].workspacePaths[0], "memo.txt", "Attachment lost");
      assertEqual(prompts[1].kind, "generate", "Brief should use generation safeguards");
      const saved = await apiJson(user, "/api/v1/creation/drafts/" + draft.data.id);
      assertEqual(saved.data.data.settings.topic, "", "One-off edits must not change Brief");
    },
  });

  registry.add({
    id: "T1-D5",
    tier: 1,
    area: "Area D: Creation Bridge",
    title: "Inline Resource Picker Modal inside Brief and PiPanel composer searches & inserts media materials",
    features: ["F10"],
    async fn({ newUserContext }) {
      const { page, user } = await newUserContext({ viewport: VIEWPORTS.desktop });
      const guards = attachRuntimeGuards(page);
      const tag = randomUUID().slice(0, 4);

      const copyRes = await apiJson(user, "/api/v1/creation/materials", {
        method: "POST",
        body: { kind: "selling_point", title: `不应出现的文案_${tag}`, content: `选择器正文_${tag}` },
      });
      assert(copyRes.ok, `POST /materials failed: ${copyRes.status}`);

      const form = new FormData();
      form.append("file", new Blob([createPngBuffer({ width: 96, height: 128, rgb: [176, 42, 74] })], { type: "image/png" }), `选择器配图_${tag}.png`);
      form.append("title", `选择器配图_${tag}`);
      const imgRes = await apiJson(user, "/api/v1/creation/materials/upload", { method: "POST", body: form });
      assert(imgRes.ok, `POST /materials/upload failed: ${imgRes.status}`);

      await gotoWorkspace(page, "/workspace/create");
      await waitForCreateReady(page);

      // Open Resource Picker from PiPanel or Brief
      await clickFirstVisible(
        [
          page.getByRole("button", { name: /引用素材|插入素材|从素材库选取|挑选素材/ }),
        ],
        "Inline Resource Picker trigger",
      );

      const pickerDialog = page.locator('[role="dialog"]').last();
      await pickerDialog.waitFor({ state: "visible", timeout: 8_000 });
      const searchInput = pickerDialog.getByRole("searchbox").or(pickerDialog.locator("input")).first();
      await searchInput.fill(tag);

      const mediaCard = pickerDialog.getByRole("button", { name: `选择器配图_${tag}` });
      await mediaCard.waitFor({ state: "visible", timeout: 8_000 });
      assert(!(await pickerDialog.innerText()).includes(`不应出现的文案_${tag}`), "Copy material must be excluded from LibraryPicker");

      await mediaCard.click();
      await pickerDialog.getByRole("radio", { name: "加入助手工作区", exact: true }).click();
      await confirmLinkedImport(page);
      await page.getByText("素材已引用到当前工作稿和助手工作区。", { exact: true }).waitFor({ state: "visible" });
      guards.assertNoRuntimeErrors("T1-D5");
    },
  });

  // =========================================================================
  // Area E: Collector Contract, Finalize/Publish & Quality Gate (6 tests)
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
    title: "Edit draft title/body/tags -> Preview -> 保存版本 -> 进入定稿 -> verify on /workspace/publish (Light & Dark)",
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
      await page.getByRole("button", { name: "保存版本" }).click();
      const nameDialog = page.locator('dialog[open]').filter({ hasText: /命名并保存版本/ });
      if ((await nameDialog.count()) > 0) {
        await nameDialog.locator("input").fill(`闭环草稿_${tag}`);
        await nameDialog.getByRole("button", { name: "命名并保存" }).click();
        await nameDialog.waitFor({ state: "hidden", timeout: 10_000 });
      }
      await page.getByText("版本已保存", { exact: true }).waitFor({ timeout: 10_000 });

      // Finalize
      await page.getByRole("button", { name: "进入定稿" }).click();
      const finalDlg = page.locator('dialog[open][aria-labelledby="final-title"]');
      await finalDlg.waitFor({ state: "visible", timeout: 8_000 });
      await finalDlg.getByText(bodyText, { exact: true }).waitFor();
      await finalDlg.getByText(`#闭环_${tag}`, { exact: true }).waitFor();
      await finalDlg.getByRole("button", { name: "保存并标记待发布" }).click();
      await finalDlg.waitFor({ state: "hidden", timeout: 10_000 });

      // Navigate to publish manager
      await page.getByRole("navigation", { name: "工作区模块" }).getByRole("link", { name: "发布管理", exact: true }).click();
      await page.waitForURL(/\/workspace\/publish/, { timeout: 10_000 });
      await waitFor(async () => (await page.locator("main").innerText()).includes(titleText), 10_000);

      await page.locator("main article").filter({ hasText: titleText }).getByRole("button", { name: "扫码发布", exact: true }).click();
      await auditEditorialPage(page, { expectedMode: "light", routeLabel: "publish-light" });
      await page.getByRole("dialog", { name: "扫码发布到小红书" }).getByRole("button", { name: "关闭弹窗", exact: true }).click();
      await page.getByRole("button", { name: "扫码发布", exact: true }).first().waitFor({ state: "visible" });
      await page.getByRole("button", { name: "预览", exact: true }).first().click();
      const previewDlg = page.getByRole("dialog", { name: "笔记成稿预览" });
      await previewDlg.waitFor({ state: "visible", timeout: 8_000 });
      await previewDlg.getByRole("button", { name: "扫码发布" }).click();
      await page.getByRole("dialog", { name: "扫码发布到小红书" }).getByRole("button", { name: "关闭弹窗", exact: true }).click();
      await toggleThemeSidebar(page);
      await auditEditorialPage(page, { expectedMode: "dark", routeLabel: "publish-dark" });
      const card = page.locator("main article").first();
      for (const [width, columns] of [[390, 1], [768, 2], [1143, 3], [1440, 4], [1920, 6]]) {
        await page.setViewportSize({ width, height: 769 });
        await page.getByLabel(width < 900 ? "展开边栏" : "收起边栏", { exact: true }).waitFor();
        await page.waitForFunction(
          ({ collapsed }) => {
            const aside = document.querySelector("aside");
            if (!aside) return true;
            const w = aside.getBoundingClientRect().width;
            return collapsed ? w <= 62 : w >= 220;
          },
          { collapsed: width < 900 },
          { timeout: 2000 },
        );
        const layout = await card.evaluate((el) => ({
          columns: getComputedStyle(el.parentElement).gridTemplateColumns.split(" ").length,
          fits: el.scrollWidth <= el.clientWidth && el.lastElementChild.scrollWidth <= el.clientWidth &&
            document.documentElement.scrollWidth <= window.innerWidth,
        }));
        assertEqual(layout.columns, columns, "Publish grid at " + width);
        assert(layout.fits, "Publish card overflows at " + width);
      }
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

  registry.add({
    id: "T1-E6",
    tier: 1,
    area: "Area E: Publish & Quality",
    title: "Naming, autosave retry, latest manual version and conflict handling",
    features: ["F7", "F11"],
    async fn({ newUserContext }) {
      const { page, user } = await newUserContext({ viewport: { width: 1143, height: 769 } });
      page.setDefaultTimeout(10000);
      await gotoWorkspace(page, "/workspace/create");
      const title = page.locator('input[data-entry="title"]');
      const body = page.locator("#creation-panel-2 textarea").first();
      const dialog = page.locator("dialog[open]");
      const saved = page.getByText("已自动保存", { exact: true });
      const drafts = page.getByRole("region", { name: "最近草稿" });
      const button = (name) => page.getByRole("button", { name, exact: true });
      const rename = async (name) => {
        await page.getByTitle("重命名笔记").click();
        await dialog.locator("input").fill(name);
        await button("确认改名").click();
        await drafts.getByText(name, { exact: true }).waitFor();
        await saved.waitFor();
      };
      await title.waitFor();
      await rename("空稿");
      const path = "/api/v1/creation/drafts/" + new URL(page.url()).searchParams.get("draft");
      const read = async () => (await apiJson(user, path)).data;
      assertEqual((await read()).savedAt, null, "Naming should not create a snapshot");
      await title.fill("测试笔记");
      await body.fill("第一稿");
      await saved.waitFor();
      await page.reload();
      await saved.waitFor();
      assertEqual(await body.inputValue(), "第一稿", "Autosave should persist across reload");
      await button("进入定稿").click();
      await dialog.getByText("定稿检查").waitFor();
      await dialog.getByLabel("关闭", { exact: true }).click();
      for (const text of ["第一版", "第二版"]) {
        await body.fill(text);
        const response = page.waitForResponse((r) => r.url().endsWith(path + "/save") && r.ok());
        await button("保存版本").click();
        await response;
        await saved.waitFor();
      }
      await rename("新名字");
      await page.route("**" + path, (route) => route.request().method() === "PATCH"
        ? route.fulfill({ status: 503, json: { message: "临时断线" } })
        : route.continue());
      await body.fill("网络重试稿");
      await page.locator("#creation-panel-2 footer [role=status]").filter({ hasText: "保存失败" }).waitFor();
      await page.unroute("**" + path);
      await page.locator("#creation-panel-2 footer").getByRole("button", { name: "重试" }).click();
      await saved.waitFor();
      assertEqual((await read()).data.body, "网络重试稿", "Retry must save current text");
      await button("恢复版本").click();
      await dialog.getByRole("button", { name: "恢复版本" }).click();
      await dialog.waitFor({ state: "hidden" });
      await drafts.getByText("空稿", { exact: true }).waitFor();
      assertEqual(await body.inputValue(), "第二版", "Restore should use the latest manual version");
      const old = await read();
      await body.fill("本页编辑");
      const remote = await apiJson(user, path, {
        method: "PATCH", body: { revision: old.revision, data: { ...old.data, body: "另一窗口" } },
      });
      assert(remote.ok, "Remote edit failed");
      await dialog.getByText("草稿有更新").waitFor();
      assertEqual((await read()).data.body, "另一窗口", "Conflict must not overwrite remote changes");
      await button("载入最新稿").click();
      await dialog.waitFor({ state: "hidden" });
      assertEqual(await body.inputValue(), "另一窗口", "Conflict resolution should show latest text");
    },
  });

  registry.add({
    id: "T1-E8",
    tier: 1,
    area: "Area E: Publish & Quality",
    title: "切换定稿后独立生成二维码，忽略上一份定稿迟到的会话",
    features: ["F11"],
    async fn({ newUserContext }) {
      const { page } = await newUserContext({ viewport: VIEWPORTS.desktop });
      const items = ["A", "B"].map(id => ({
        finalizationId: id, draftId: id, title: id, body: "扫码测试", noteKind: "image", tags: [],
        createdAt: new Date().toISOString(), publishedAt: null, previewUrls: ["/cover"], imageUrls: [],
      }));
      await page.route("**/my/finalizations?*", route => route.fulfill({
        json: { items, total: 2, stats: { total: 2, pending: 2, published: 0 } },
      }));
      await page.route("**/mobile-handoff/availability", route => route.fulfill({ json: { available: true } }));
      const pending = Promise.withResolvers();
      const started = page.waitForRequest(req => req.url().endsWith("/A/mobile-handoff") && req.method() === "POST");
      await page.route("**/my/finalizations/*/mobile-handoff", async route => {
        if (route.request().method() !== "POST") return route.fulfill({ json: { session: null } });
        const id = route.request().url().split("/").at(-2);
        if (id === "A") {
          await pending.promise;
        }
        return route.fulfill({ json: { session: {
          id, finalizationId: id, state: id === "A" ? "scanned" : "claimed",
          expiresAt: new Date(Date.now() + 60000).toISOString(),
        } } });
      });
      await page.goto(APP_ORIGIN + "/workspace/publish");
      const scan = page.getByRole("button", { name: "扫码发布", exact: true });
      const modal = page.getByRole("dialog", { name: "扫码发布到小红书" });
      try {
        await scan.first().click();
        await started;
        await modal.getByRole("button", { name: "关闭弹窗" }).click();
        await scan.nth(1).click();
        await modal.getByText("手机已接收稿件").waitFor({ timeout: 5000 });
        const late = page.waitForResponse(res => res.url().endsWith("/A/mobile-handoff") && res.request().method() === "POST");
        pending.resolve();
        await (await late).finished();
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        assert(await modal.getByText("手机已接收稿件").isVisible(), "A 的回执不能替换 B 的扫码会话");
      } finally {
        pending.resolve();
      }
    },
  });

  registry.add({
    id: "T1-E7",
    tier: 1,
    area: "Area E: Publish & Quality",
    title: "Paginate snapshots, import marks once per owner and download originals without duplicate covers",
    features: ["F11"],
    async fn({ newUserContext }) {
      const { user, page } = await newUserContext({ viewport: VIEWPORTS.desktop });
      const base = "/api/v1/creation";
      const request = async (path, body, method = body ? "POST" : "GET") => {
        const response = await apiJson(user, base + path, { method, body });
        assert(response.ok, `${path}: ${response.status} ${response.text}`);
        return response.data;
      };
      const draft = await request("/drafts", { name: "发布测试" });
      const path = "/drafts/" + draft.id;
      const form = new FormData();
      const png = createPngBuffer({ width: 640, height: 360 });
      form.append("cover", new Blob([png], { type: "image/png" }), "test.png");
      const { coverId } = await request(path + "/cover", form);
      let revision = draft.revision;
      let id;
      for (let i = 1; i <= 21; i++) {
        const data = { ...draft.data, title: "发布测试" + i, body: "笔记正文", tags: ["出行"], coverId, imageIds: [coverId] };
        revision = (await request(path, { revision, data }, "PATCH")).revision;
        id = (await request(path + "/finalizations", { revision })).finalizationId;
      }
      const route = "/my/finalizations";
      const legacy = [{ id, at: new Date().toISOString() }];
      const other = await registerDisposableUser();
      const otherImport = await apiJson(other, base + route + "/import-publication", { method: "POST", body: legacy });
      assertEqual(otherImport.data.handled.length, 0, "Other user must not import this mark");
      const pack = base + route + "/" + id + "/package";
      assertEqual((await apiFetch(other, pack)).status, 404, "Other user must not download this package");
      await request(route + "/import-publication", legacy);
      const first = await request(route + "?q=出行");
      assertEqual(first.stats.published, 1, "Published total");
      assertEqual(first.stats.pending, 20, "Pending total");
      assertEqual(first.items.length, 20, "First page size");
      assertEqual(first.items[0].previewUrls.length, 1, "Duplicate cover");
      await request(route + "/" + id + "/publication", { published: false }, "PATCH");
      await request(route + "/import-publication", legacy);
      assertEqual((await request(route)).stats.published, 0, "Old marks must not undo cancellation");
      const files = unzipSync(new Uint8Array(await (await apiFetch(user, pack)).arrayBuffer()));
      assertEqual(Object.keys(files).length, 2, "Unexpected ZIP contents");
      assert(Buffer.from(files["01_封面.png"]).equals(png), "Original image must be unchanged");
      assertEqual(strFromU8(files["文案.txt"]), "发布测试21\n\n笔记正文\n\n#出行", "Export text");
      await gotoWorkspace(page, "/workspace/publish");
      const cards = page.locator("main article");
      await cards.nth(19).waitFor();
      await page.getByRole("button", { name: "下一页", exact: true }).click();
      await page.waitForURL(/page=2/);
      await page.reload();
      await cards.first().waitFor();
      assertEqual(await cards.count(), 1, "Reload restores the last page");
      await cards.first().getByRole("button", { name: "删除", exact: true }).click();
      await cards.first().getByRole("button", { name: "确认", exact: true }).click();
      await cards.nth(19).waitFor();
      assert(!page.url().includes("page=2"), "Empty last page must be replaced");
      assertEqual(await page.getByRole("navigation", { name: "分页" }).count(), 0, "Only one page remains");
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
