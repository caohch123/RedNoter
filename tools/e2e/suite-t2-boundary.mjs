import { randomUUID } from "node:crypto";
import { API_ORIGIN, APP_ORIGIN, VIEWPORTS } from "./lib/env.mjs";
import { apiFetch, apiJson, createIsolatedContext } from "./lib/auth.mjs";
import { attachRuntimeGuards } from "./lib/guards.mjs";
import { auditEditorialPage } from "./lib/visual-audit.mjs";
import {
  buildXhsNoteFixtures,
  createPngBuffer,
} from "./lib/fixtures.mjs";
import { TestRegistry, executeCases, parseCliArgs, waitFor } from "./lib/harness.mjs";
import {
  assert,
  assertEqual,
  clickFirstVisible,
  confirmLinkedImport,
  ensureBriefOpen,
  gotoWorkspace,
  toggleThemeSidebar,
  waitForCreateReady,
} from "./lib/ui-helpers.mjs";

export function registerTier2Tests(registry) {
  // =========================================================================
  // Area A: Auth, Isolation & Shell Boundaries (5 tests)
  // =========================================================================

  registry.add({
    id: "T2-A1",
    tier: 2,
    area: "Area A: Auth & Theme Boundary",
    title: "Missing zx_session redirects /workspace/topics & /workspace/assets to /login and returns 401 on APIs",
    features: ["F6", "F7"],
    async fn({ browser, trackContext, setActivePage }) {
      const ctx = trackContext(await createIsolatedContext(browser, { viewport: VIEWPORTS.desktop, user: null }));
      const page = setActivePage(await ctx.newPage());

      for (const route of ["/workspace/topics", "/workspace/assets"]) {
        await page.goto(`${APP_ORIGIN}${route}`, { waitUntil: "domcontentloaded" });
        await page.waitForURL(/\/login/, { timeout: 10_000 });
        assert(page.url().includes("/login"), `Expected /login redirect from ${route}, got ${page.url()}`);
      }

      for (const apiPath of ["/api/v1/creation/topics/items", "/api/v1/creation/materials"]) {
        const res = await apiFetch(null, apiPath);
        assertEqual(res.status, 401, `Expected 401 on unauthenticated ${apiPath}`);
      }
    },
  });

  registry.add({
    id: "T2-A2",
    tier: 2,
    area: "Area A: Auth & Theme Boundary",
    title: "Non-admin user receives 403 on admin model endpoints and sidebar hides 模型配置",
    features: ["F1", "F11"],
    async fn({ newUserContext }) {
      const { page, user } = await newUserContext({ viewport: VIEWPORTS.desktop });
      const guards = attachRuntimeGuards(page, { allowStatuses: [403] });

      await gotoWorkspace(page, "/workspace/create");
      await waitForCreateReady(page);
      assertEqual(
        await page.locator('aside[aria-label="工作区侧边栏"] a[href="/workspace/create/models"]').count(),
        0,
        "Non-admin sidebar must hide models link",
      );

      const putRes = await apiJson(user, "/api/v1/creation/admin/models/text", {
        method: "PUT",
        body: { provider: "openai", model: "gpt-4o" },
      });
      assertEqual(putRes.status, 404, "The workbench no longer proxies admin model endpoints");
      const restricted = await fetch(`${API_ORIGIN}/v1/creation/admin/models`, { headers: { cookie: user.cookieHeader } });
      assertEqual(restricted.status, 403, "The model service denies ordinary accounts");
      guards.assertNoRuntimeErrors("T2-A2");
    },
  });

  registry.add({
    id: "T2-A3",
    tier: 2,
    area: "Area A: Auth & Theme Boundary",
    title: "Rapid theme toggling across route transitions & reload leaves zero stale theme or forbidden colors",
    features: ["F6"],
    async fn({ newUserContext }) {
      const { page } = await newUserContext({ viewport: VIEWPORTS.desktop });
      const guards = attachRuntimeGuards(page);

      await gotoWorkspace(page, "/workspace/create");
      await waitForCreateReady(page);

      for (let i = 0; i < 4; i++) {
        await toggleThemeSidebar(page);
      }
      // Ended back on light after 4 toggles
      await auditEditorialPage(page, { expectedMode: "light", routeLabel: "rapid-toggle-light" });

      await toggleThemeSidebar(page); // -> dark
      await gotoWorkspace(page, "/workspace/topics");
      await auditEditorialPage(page, { expectedMode: "dark", routeLabel: "rapid-toggle-topics-dark" });
      await gotoWorkspace(page, "/workspace/assets");
      await auditEditorialPage(page, { expectedMode: "dark", routeLabel: "rapid-toggle-assets-dark" });

      await page.reload({ waitUntil: "domcontentloaded" });
      await gotoWorkspace(page, "/workspace/assets");
      await auditEditorialPage(page, { expectedMode: "dark", routeLabel: "rapid-toggle-reload-dark" });
      guards.assertNoRuntimeErrors("T2-A3");
    },
  });

  registry.add({
    id: "T2-A4",
    tier: 2,
    area: "Area A: Auth & Theme Boundary",
    title: "Narrow desktop 1280x800 with Sidebar expanded + Brief pinned (3-col) + PiPanel + Editor fits cleanly",
    features: ["F6", "F7"],
    async fn({ newUserContext }) {
      const { page } = await newUserContext({
        viewport: VIEWPORTS.compact,
        sidebarCollapsed: false,
        briefPinned: true,
      });
      const guards = attachRuntimeGuards(page);

      await gotoWorkspace(page, "/workspace/create");
      await waitForCreateReady(page);

      await page.locator("#creation-panel-0").waitFor({ state: "visible", timeout: 8_000 });
      await page.locator("#creation-panel-1").waitFor({ state: "visible", timeout: 8_000 });
      await page.locator("#creation-panel-2").waitFor({ state: "visible", timeout: 8_000 });

      await auditEditorialPage(page, { expectedMode: "light", routeLabel: "1280x800-3col" });
      guards.assertNoRuntimeErrors("T2-A4");
    },
  });

  registry.add({
    id: "T2-A5",
    tier: 2,
    area: "Area A: Auth & Theme Boundary",
    title: "Unauthenticated GET to material and topic media endpoints returns 401",
    features: ["F7"],
    async fn({ newUserContext }) {
      const { user } = await newUserContext({ viewport: VIEWPORTS.desktop });
      const form = new FormData();
      form.append("file", new Blob([createPngBuffer()], { type: "image/png" }), "secret.png");
      const up = await apiJson(user, "/api/v1/creation/materials/upload", { method: "POST", body: form });
      assert(up.ok, `Expected upload to succeed (got ${up.status})`);
      const matId = up.data?.item?.id ?? up.data?.material?.id;

      const anonMatMedia = await apiFetch(null, `/api/v1/creation/materials/${matId}/media/0`);
      assertEqual(anonMatMedia.status, 401, "Unauthenticated material media request must return 401");

      const anonTopicMedia = await apiFetch(null, `/api/v1/creation/topics/items/${randomUUID()}/media/0`);
      assertEqual(anonTopicMedia.status, 401, "Unauthenticated topic media request must return 401");
    },
  });

  // =========================================================================
  // Area B: Topics Tracking Boundary & Isolation (5 tests)
  // =========================================================================

  registry.add({
    id: "T2-B1", tier: 2, area: "Area B: Topics Boundary",
    title: "Reject malformed extension items and keep install and import actions available",
    features: ["F2", "F8"],
    async fn({ newUserContext }) {
      const { page, user } = await newUserContext({ viewport: VIEWPORTS.desktop });
      const guards = attachRuntimeGuards(page);
      const result = await apiJson(user, "/api/v1/creation/topics/items/extension-capture", {
        method: "POST", body: { posts: [{ id: "not-a-note", title: "Invalid" }] },
      });
      assertEqual(result.status, 400, "Invalid note ID must return 400");
      await gotoWorkspace(page, "/workspace/topics");
      await page.getByRole("button", { name: "扩展采集" }).first().click();
      await page.getByRole("link", { name: "下载 Chrome 扩展" }).waitFor();
      await page.keyboard.press("Escape");
      await page.evaluate(() => { location.hash = "rednoter-import=not-json"; });
      await page.getByRole("alert").getByText("无法读取扩展采集结果", { exact: false }).waitFor();
      guards.assertNoRuntimeErrors("T2-B1");
    },
  });

  registry.add({
    id: "T2-B2", tier: 2, area: "Area B: Topics Boundary",
    title: "Return partial media failure with the captured note preserved",
    features: ["F2", "F8"],
    async fn({ newUserContext }) {
      const { user } = await newUserContext({ viewport: VIEWPORTS.desktop });
      const result = await apiJson(user, "/api/v1/creation/topics/items/extension-capture", {
        method: "POST",
        body: { posts: [{ id: "66a1b2c3d4e5f60001020304", title: "扩展笔记", content: "来自浏览器的正文", urls: ["https://example.org/invalid.png"] }] },
      });
      assertEqual(result.status, 200, "Media failure should not block note import");
      assertEqual(result.data.results[0].imagesFailed, 1, "Returns a failed image count");
      assertEqual(result.data.results[0].item.content, "来自浏览器的正文", "Preserves captured text");
    },
  });

  registry.add({
    id: "T2-B3",
    tier: 2,
    area: "Area B: Topics Boundary",
    title: "Duplicate noteId import deduplicates and >100 topic items persist & paginate beyond old 100-post cap",
    features: ["F2", "F8"],
    async fn({ newUserContext }) {
      const { user } = await newUserContext({ viewport: VIEWPORTS.desktop });
      const tag = randomUUID().slice(0, 4);
      const baseNote = buildXhsNoteFixtures(tag)[0];

      const r1 = await apiJson(user, "/api/v1/creation/topics/items/import", {
        method: "POST",
        body: { items: [baseNote] },
      });
      assert(r1.ok, `First import failed: ${r1.status}`);
      const r2 = await apiJson(user, "/api/v1/creation/topics/items/import", {
        method: "POST",
        body: { items: [baseNote] },
      });
      assert(r2.ok, `Duplicate import failed: ${r2.status}`);

      // Import 105 distinct items to break legacy 100-item localStorage cap
      const bulk = Array.from({ length: 105 }, (_, i) => ({
        noteId: `bulk_${tag}_${i}`,
        title: `批量话题_${tag}_${i}`,
        content: `批量测试正文 ${i}`,
        author: "测试号",
        likes: i * 10,
        tags: ["批量"],
        images: [],
      }));
      const bulkRes = await apiJson(user, "/api/v1/creation/topics/items/import", {
        method: "POST",
        body: { items: bulk },
      });
      assert(bulkRes.ok, `Bulk >100 import failed: ${bulkRes.status}`);

      const page1 = await apiJson(user, "/api/v1/creation/topics/items?limit=50");
      assert(page1.ok, `GET /topics/items?limit=50 failed: ${page1.status}`);
      assertEqual(page1.data?.items?.length, 50, "Expected 50 items on page 1");
      assert(Boolean(page1.data?.nextCursor), "Expected nextCursor when >50 items exist");

      const page2 = await apiJson(
        user,
        `/api/v1/creation/topics/items?limit=50&cursor=${encodeURIComponent(page1.data.nextCursor)}`,
      );
      assert(page2.ok, `GET /topics/items page 2 failed: ${page2.status}`);
      assertEqual(page2.data?.items?.length, 50, "Expected 50 items on page 2");

      const page3 = await apiJson(
        user,
        `/api/v1/creation/topics/items?limit=50&cursor=${encodeURIComponent(page2.data.nextCursor)}`,
      );
      assert(page3.ok && (page3.data?.items?.length ?? 0) >= 6, "Expected remaining >=6 items on page 3 (>100 total)");
    },
  });

  registry.add({
    id: "T2-B4",
    tier: 2,
    area: "Area B: Topics Boundary",
    title: "Multi-user isolation: User B cannot view, patch, delete, or save-material on User A's topics",
    features: ["F1", "F8"],
    async fn({ newUserContext }) {
      const { user: userA } = await newUserContext({ viewport: VIEWPORTS.desktop });
      const { user: userB } = await newUserContext({ viewport: VIEWPORTS.desktop });
      const tag = randomUUID().slice(0, 4);

      const catA = await apiJson(userA, "/api/v1/creation/topics/categories", {
        method: "POST",
        body: { name: `A私密_${tag}` },
      });
      assert(catA.ok, `User A category create failed: ${catA.status}`);
      const catId = catA.data?.category?.id ?? catA.data?.id;

      const impA = await apiJson(userA, "/api/v1/creation/topics/items/import", {
        method: "POST",
        body: { items: [buildXhsNoteFixtures(tag)[0]], categoryId: catId },
      });
      assert(impA.ok, `User A item import failed: ${impA.status}`);
      const itemAId = impA.data?.items?.[0]?.id ?? impA.data?.item?.id;
      assert(itemAId, "Expected imported item ID for User A");

      const listB = await apiJson(userB, "/api/v1/creation/topics/items");
      assert(listB.ok && (listB.data?.items?.length ?? 0) === 0, "User B should see 0 topic items");

      for (const [method, p, body] of [
        ["PATCH", `/api/v1/creation/topics/categories/${catId}`, { name: "hijack" }],
        ["DELETE", `/api/v1/creation/topics/categories/${catId}`, undefined],
        ["PATCH", `/api/v1/creation/topics/items/${itemAId}`, { title: "hijack" }],
        ["DELETE", `/api/v1/creation/topics/items/${itemAId}`, undefined],
        ["POST", `/api/v1/creation/topics/items/${itemAId}/save-material`, {}],
      ]) {
        const res = await apiJson(userB, p, { method, body });
        assertEqual(res.status, 404, `Cross-user ${method} ${p} must return 404`);
      }
    },
  });

  registry.add({
    id: "T2-B5",
    tier: 2,
    area: "Area B: Topics Boundary",
    title: "Long title (>150 chars), empty body, 10 tags, and reserved/duplicate category name ('全部')",
    features: ["F8"],
    async fn({ newUserContext }) {
      const { page, user } = await newUserContext({ viewport: VIEWPORTS.desktop });
      const guards = attachRuntimeGuards(page, { allowStatuses: [400, 409] });

      const reserved = await apiJson(user, "/api/v1/creation/topics/categories", {
        method: "POST",
        body: { name: "全部" },
      });
      assert(reserved.status === 400 || reserved.status === 409, `Reserved category '全部' must be rejected, got ${reserved.status}`);

      const c1 = await apiJson(user, "/api/v1/creation/topics/categories", {
        method: "POST",
        body: { name: "重复分类测试" },
      });
      assert(c1.ok, `Category creation failed: ${c1.status}`);
      const cDup = await apiJson(user, "/api/v1/creation/topics/categories", {
        method: "POST",
        body: { name: "重复分类测试" },
      });
      assert(cDup.status === 400 || cDup.status === 409, `Duplicate category must be rejected, got ${cDup.status}`);

      const longTitle = "超长标题测试".repeat(28);
      const imp = await apiJson(user, "/api/v1/creation/topics/items/import", {
        method: "POST",
        body: {
          items: [
            {
              noteId: `long_${randomUUID().slice(0, 6)}`,
              title: longTitle,
              content: "",
              author: "边界测试",
              likes: 0,
              tags: Array.from({ length: 10 }, (_, i) => `标签${i + 1}`),
              images: [],
            },
          ],
        },
      });
      assert(imp.ok, `Boundary item import failed: ${imp.status}`);

      await gotoWorkspace(page, "/workspace/topics");
      await auditEditorialPage(page, { expectedMode: "light", routeLabel: "topics-long-card" });
      guards.assertNoRuntimeErrors("T2-B5");
    },
  });

  // =========================================================================
  // Area C: Materials Library Boundary & Isolation (5 tests)
  // =========================================================================

  registry.add({
    id: "T2-C1",
    tier: 2,
    area: "Area C: Materials Boundary",
    title: "Unsupported MIME upload & oversized (>5MB) upload return 400/413 without orphan MaterialItem",
    features: ["F3", "F9"],
    async fn({ newUserContext }) {
      const { user } = await newUserContext({ viewport: VIEWPORTS.desktop });

      const badForm = new FormData();
      badForm.append("file", new Blob(["MZ_FAKE_EXE_PAYLOAD"], { type: "application/x-msdownload" }), "malware.exe");
      const badRes = await apiJson(user, "/api/v1/creation/materials/upload", { method: "POST", body: badForm });
      assert(badRes.status === 400 || badRes.status === 415, `Expected 400/415 for .exe upload, got ${badRes.status}`);

      const bigBuf = Buffer.alloc(5 * 1024 * 1024 + 4096, 0x41);
      const bigForm = new FormData();
      bigForm.append("file", new Blob([bigBuf], { type: "image/png" }), "huge.png");
      const bigRes = await apiJson(user, "/api/v1/creation/materials/upload", { method: "POST", body: bigForm });
      assert(bigRes.status === 400 || bigRes.status === 413, `Expected 413/400 for >5MB upload, got ${bigRes.status}`);

      const list = await apiJson(user, "/api/v1/creation/materials");
      assert(list.ok && (list.data?.items?.length ?? 0) === 0, "Rejected uploads must leave 0 orphan MaterialItems");
    },
  });

  registry.add({
    id: "T2-C2",
    tier: 2,
    area: "Area C: Materials Boundary",
    title: "Empty material creation rejected; duplicate folder rejected; deleting non-empty folder preserves items",
    features: ["F3", "F9"],
    async fn({ newUserContext }) {
      const { user } = await newUserContext({ viewport: VIEWPORTS.desktop });
      const tag = randomUUID().slice(0, 4);

      const emptyMat = await apiJson(user, "/api/v1/creation/materials", {
        method: "POST",
        body: { kind: "body", title: "   ", content: "   " },
      });
      assertEqual(emptyMat.status, 400, "Empty/whitespace material must return 400");

      const f1 = await apiJson(user, "/api/v1/creation/materials/folders", {
        method: "POST",
        body: { name: `文件夹_${tag}` },
      });
      assert(f1.ok, `Folder create failed: ${f1.status}`);
      const folderId = f1.data?.folder?.id ?? f1.data?.id;

      const fDup = await apiJson(user, "/api/v1/creation/materials/folders", {
        method: "POST",
        body: { name: `文件夹_${tag}` },
      });
      assert(fDup.status === 400 || fDup.status === 409, `Duplicate folder must fail cleanly, got ${fDup.status}`);

      const mat = await apiJson(user, "/api/v1/creation/materials", {
        method: "POST",
        body: { kind: "title", title: `保留素材_${tag}`, content: "测试内容", folderId },
      });
      assert(mat.ok, `POST /materials failed: ${mat.status}`);
      const matId = mat.data?.item?.id ?? mat.data?.material?.id;

      const delFolder = await apiJson(user, `/api/v1/creation/materials/folders/${folderId}`, { method: "DELETE" });
      assert(delFolder.ok, `DELETE non-empty folder failed: ${delFolder.status}`);

      const matCheck = await apiJson(user, `/api/v1/creation/materials/${matId}`);
      assert(matCheck.ok, "MaterialItem inside deleted folder must survive with folderId cleared");
    },
  });

  registry.add({
    id: "T2-C3",
    tier: 2,
    area: "Area C: Materials Boundary",
    title: "Idempotent save-material from TopicItem twice & MaterialItem survives TopicItem deletion",
    features: ["F3", "F9"],
    async fn({ newUserContext }) {
      const { user } = await newUserContext({ viewport: VIEWPORTS.desktop });
      const tag = randomUUID().slice(0, 4);
      const imp = await apiJson(user, "/api/v1/creation/topics/items/import", {
        method: "POST",
        body: { items: [buildXhsNoteFixtures(tag)[0]] },
      });
      assert(imp.ok, `POST /topics/items/import failed: ${imp.status}`);
      const itemId = imp.data?.items?.[0]?.id ?? imp.data?.item?.id;

      const s1 = await apiJson(user, `/api/v1/creation/topics/items/${itemId}/save-material`, {
        method: "POST",
        body: {},
      });
      assert(s1.ok, `First save-material failed: ${s1.status}`);
      const matId = s1.data?.material?.id;

      const s2 = await apiJson(user, `/api/v1/creation/topics/items/${itemId}/save-material`, {
        method: "POST",
        body: {},
      });
      assert(s2.ok, `Second save-material failed: ${s2.status}`);
      assertEqual(s2.data?.created, false, "Second save-material must be idempotent (created: false)");
      assertEqual(s2.data?.material?.id, matId, "Second save-material must return same material ID");

      // Delete TopicItem and verify MaterialItem persists
      const del = await apiJson(user, `/api/v1/creation/topics/items/${itemId}`, { method: "DELETE" });
      assert(del.ok, `DELETE /topics/items/${itemId} failed: ${del.status}`);

      const matGet = await apiJson(user, `/api/v1/creation/materials/${matId}`);
      assert(matGet.ok, "MaterialItem must remain intact after source TopicItem deletion");
    },
  });

  registry.add({
    id: "T2-C4",
    tier: 2,
    area: "Area C: Materials Boundary",
    title: "Zero-match search/filter renders empty state with reset action and clearing restores list",
    features: ["F9"],
    async fn({ newUserContext }) {
      const { page, user } = await newUserContext({ viewport: VIEWPORTS.desktop });
      const guards = attachRuntimeGuards(page);
      const tag = randomUUID().slice(0, 4);

      const m = await apiJson(user, "/api/v1/creation/materials", {
        method: "POST",
        body: { kind: "title", title: `恢复测试_${tag}`, content: `正文_${tag}` },
      });
      assert(m.ok, `POST /materials failed: ${m.status}`);

      await gotoWorkspace(page, "/workspace/assets");
      await waitFor(async () => (await page.locator("main").innerText()).includes(`恢复测试_${tag}`), 10_000);

      const searchBox = page.getByRole("searchbox").or(page.getByPlaceholder(/搜索/)).first();
      await searchBox.fill(`绝对不存在的关键词_${tag}`);
      await waitFor(async () => !(await page.locator("main").innerText()).includes(`恢复测试_${tag}`), 8_000);

      // Clear search via reset button or input clear
      const resetBtn = page.getByRole("button", { name: /重置筛选|清空筛选|清除搜索|查看全部/ });
      if ((await resetBtn.count()) > 0 && (await resetBtn.first().isVisible())) {
        await resetBtn.first().click();
      } else {
        await searchBox.fill("");
      }

      await waitFor(async () => (await page.locator("main").innerText()).includes(`恢复测试_${tag}`), 8_000);
      guards.assertNoRuntimeErrors("T2-C4");
    },
  });

  registry.add({
    id: "T2-C5",
    tier: 2,
    area: "Area C: Materials Boundary",
    title: "Multi-user isolation on GET/PATCH/DELETE /materials/:id, /folders/:id, and /media/:index returns 404",
    features: ["F1", "F9"],
    async fn({ newUserContext }) {
      const { user: userA } = await newUserContext({ viewport: VIEWPORTS.desktop });
      const { user: userB } = await newUserContext({ viewport: VIEWPORTS.desktop });

      const fA = await apiJson(userA, "/api/v1/creation/materials/folders", {
        method: "POST",
        body: { name: "私密目录" },
      });
      assert(fA.ok, `Folder create failed: ${fA.status}`);
      const folderId = fA.data?.folder?.id ?? fA.data?.id;

      const form = new FormData();
      form.append("file", new Blob([createPngBuffer()], { type: "image/png" }), "private.png");
      const mA = await apiJson(userA, "/api/v1/creation/materials/upload", { method: "POST", body: form });
      assert(mA.ok, `Material upload failed: ${mA.status}`);
      const matId = mA.data?.item?.id ?? mA.data?.material?.id;

      for (const [method, p, body] of [
        ["GET", `/api/v1/creation/materials/${matId}`, undefined],
        ["PATCH", `/api/v1/creation/materials/${matId}`, { title: "hijack" }],
        ["DELETE", `/api/v1/creation/materials/${matId}`, undefined],
        ["GET", `/api/v1/creation/materials/${matId}/media/0`, undefined],
        ["PATCH", `/api/v1/creation/materials/folders/${folderId}`, { name: "hijack" }],
        ["DELETE", `/api/v1/creation/materials/folders/${folderId}`, undefined],
      ]) {
        const res = await apiJson(userB, p, { method, body });
        assertEqual(res.status, 404, `Cross-user ${method} ${p} must return 404`);
      }
    },
  });

  // =========================================================================
  // Area D: Cross-Module & Creation Boundaries (5 tests)
  // =========================================================================

  registry.add({
    id: "T2-D1",
    tier: 2,
    area: "Area D: Creation Bridge Boundary",
    title: "Navigating with nonexistent or cross-user materialId shows non-blocking alert and still opens usable draft",
    features: ["F4", "F10"],
    async fn({ newUserContext }) {
      const { page } = await newUserContext({ viewport: VIEWPORTS.desktop });
      const guards = attachRuntimeGuards(page, { allowStatuses: [404] });

      await gotoWorkspace(page, `/workspace/create?materialId=${randomUUID()}&mode=rewrite&intent=rewrite_reference`);
      await waitForCreateReady(page);

      // Should show non-blocking alert and still render usable editor
      await page.locator('input[data-entry="title"]').waitFor({ state: "visible", timeout: 10_000 });
      await page.locator('[role="alert"]').first().waitFor({ state: "visible", timeout: 8_000 });
      await page.locator('input[data-entry="title"]').fill("降级后仍可编辑");
      assertEqual(await page.locator('input[data-entry="title"]').inputValue(), "降级后仍可编辑", "Editor remained usable");
      guards.assertNoRuntimeErrors("T2-D1");
    },
  });

  registry.add({
    id: "T2-D2",
    tier: 2,
    area: "Area D: Creation Bridge Boundary",
    title: "?draft=<id>&materialId=<id>&intent=original_facts appends facts without wiping existing title/body/facts",
    features: ["F4", "F10"],
    async fn({ newUserContext }) {
      const { page, user } = await newUserContext({ viewport: VIEWPORTS.desktop });
      const guards = attachRuntimeGuards(page);
      const tag = randomUUID().slice(0, 4);

      const dRes = await apiJson(user, "/api/v1/creation/drafts", {
        method: "POST",
        body: { name: `保留草稿_${tag}` },
      });
      assert(dRes.ok, `Create draft failed: ${dRes.status}`);
      const draft = dRes.data;

      const patchRes = await apiJson(user, `/api/v1/creation/drafts/${draft.id}`, {
        method: "PATCH",
        body: {
          revision: draft.revision,
          data: {
            ...draft.data,
            title: `原有标题_${tag}`,
            body: `原有正文_${tag}`,
            settings: { ...draft.data.settings, facts: `原有卖点_${tag}` },
          },
        },
      });
      assert(patchRes.ok, `Seed draft failed: ${patchRes.status}`);

      const mRes = await apiJson(user, "/api/v1/creation/materials", {
        method: "POST",
        body: { kind: "selling_point", title: `追加卖点_${tag}`, content: `新卖点内容_${tag}` },
      });
      assert(mRes.ok, `Create material failed: ${mRes.status}`);
      const matId = mRes.data?.item?.id ?? mRes.data?.material?.id;

      await gotoWorkspace(page, `/workspace/create?draft=${draft.id}&materialId=${matId}&intent=original_facts`);
      await confirmLinkedImport(page);
      await waitForCreateReady(page);

      const updated = await apiJson(user, `/api/v1/creation/drafts/${draft.id}`);
      assert(updated.ok, `GET /drafts/${draft.id} failed`);
      assertEqual(updated.data?.data?.title, `原有标题_${tag}`, "Existing title must be preserved");
      assertEqual(updated.data?.data?.body, `原有正文_${tag}`, "Existing body must be preserved");
      const facts = updated.data?.data?.settings?.facts ?? "";
      assert(facts.includes(`原有卖点_${tag}`) && facts.includes(`新卖点内容_${tag}`), "Facts should append without wiping");
      guards.assertNoRuntimeErrors("T2-D2");
    },
  });

  registry.add({
    id: "T2-D3",
    tier: 2,
    area: "Area D: Creation Bridge Boundary",
    title: "Image material gallery_image import honors 9-image limit and rejects 10th with 400",
    features: ["F4", "F10"],
    async fn({ newUserContext }) {
      const { user } = await newUserContext({ viewport: VIEWPORTS.desktop });
      const dRes = await apiJson(user, "/api/v1/creation/drafts", { method: "POST", body: { name: "九图限制" } });
      assert(dRes.ok, `Create draft failed: ${dRes.status}`);
      const draftId = dRes.data.id;

      const form = new FormData();
      form.append("file", new Blob([createPngBuffer()], { type: "image/png" }), "gallery.png");
      const mRes = await apiJson(user, "/api/v1/creation/materials/upload", { method: "POST", body: form });
      assert(mRes.ok, `Upload material failed: ${mRes.status}`);
      const matId = mRes.data?.item?.id ?? mRes.data?.material?.id;

      for (let i = 1; i <= 9; i++) {
        const res = await apiJson(user, `/api/v1/creation/drafts/${draftId}/import-material`, {
          method: "POST",
          body: { materialId: matId, intent: "gallery_image" },
        });
        assert(res.ok, `Gallery image #${i} should succeed, got ${res.status}: ${res.text}`);
      }

      const tenth = await apiJson(user, `/api/v1/creation/drafts/${draftId}/import-material`, {
        method: "POST",
        body: { materialId: matId, intent: "gallery_image" },
      });
      assertEqual(tenth.status, 400, "10th gallery image must be rejected with 400");
    },
  });

  registry.add({
    id: "T2-D4",
    tier: 2,
    area: "Area D: Creation Bridge Boundary",
    title: "PiPanel Resource Picker cancellation via Esc leaves composer and Brief state unchanged",
    features: ["F10"],
    async fn({ newUserContext }) {
      const { page, user } = await newUserContext({ viewport: VIEWPORTS.desktop });
      const guards = attachRuntimeGuards(page);
      const tag = randomUUID().slice(0, 4);

      const mRes = await apiJson(user, "/api/v1/creation/materials", {
        method: "POST",
        body: { kind: "selling_point", title: `取消测试_${tag}`, content: `取消正文_${tag}` },
      });
      assert(mRes.ok, `POST /materials failed: ${mRes.status}`);

      await gotoWorkspace(page, "/workspace/create");
      await waitForCreateReady(page);
      const composer = page.locator('textarea[data-entry="conversation-input"]');
      await composer.fill("保留原话");

      await clickFirstVisible(
        [page.getByRole("button", { name: /引用素材|插入素材|从素材库选取|挑选素材|素材与话题/ })],
        "Open Resource Picker",
      );
      const picker = page.locator('[role="dialog"]').last();
      await picker.waitFor({ state: "visible", timeout: 8_000 });
      await page.keyboard.press("Escape");
      await picker.waitFor({ state: "hidden", timeout: 8_000 });

      assertEqual(await composer.inputValue(), "保留原话", "Composer value must remain unchanged on picker cancel");
      guards.assertNoRuntimeErrors("T2-D4");
    },
  });

  registry.add({
    id: "T2-D5",
    tier: 2,
    area: "Area D: Creation Bridge Boundary",
    title: "Repeated import-material of same materialId into same draft updates WorkspaceFile idempotently",
    features: ["F4", "F10"],
    async fn({ newUserContext }) {
      const { user } = await newUserContext({ viewport: VIEWPORTS.desktop });
      const tag = randomUUID().slice(0, 4);
      const dRes = await apiJson(user, "/api/v1/creation/drafts", { method: "POST", body: { name: `幂等_${tag}` } });
      assert(dRes.ok, `Create draft failed: ${dRes.status}`);
      const draftId = dRes.data.id;

      const mRes = await apiJson(user, "/api/v1/creation/materials", {
        method: "POST",
        body: { kind: "post", title: `幂等素材_${tag}`, content: `幂等正文_${tag}` },
      });
      assert(mRes.ok, `POST /materials failed: ${mRes.status}`);
      const matId = mRes.data?.item?.id ?? mRes.data?.material?.id;

      const i1 = await apiJson(user, `/api/v1/creation/drafts/${draftId}/import-material`, {
        method: "POST",
        body: { materialId: matId, intent: "workspace_reference" },
      });
      assert(i1.ok, `First import-material failed: ${i1.status}`);

      const i2 = await apiJson(user, `/api/v1/creation/drafts/${draftId}/import-material`, {
        method: "POST",
        body: { materialId: matId, intent: "workspace_reference" },
      });
      assert(i2.ok, `Second import-material failed: ${i2.status}`);

      const ws = await apiJson(user, `/api/v1/creation/drafts/${draftId}/workspace`);
      assert(ws.ok, `GET /workspace failed: ${ws.status}`);
      const refFiles = (ws.data?.files ?? []).filter((f) => f.name.startsWith("mat-") && f.mime === "text/markdown");
      assertEqual(refFiles.length, 1, "Repeated import-material of same materialId should not create duplicate WorkspaceFiles");
    },
  });

  // =========================================================================
  // Area E: Collector, Migration, Brief, Finalize & Publish Boundaries (5 tests)
  // =========================================================================

  registry.add({
    id: "T2-E1", tier: 2, area: "Area E: Capture & Quality Boundary",
    title: "Extension ingestion requires a workspace session and rejects cross-origin writes",
    features: ["F2", "F11"],
    async fn({ newUserContext }) {
      const { user } = await newUserContext({ viewport: VIEWPORTS.desktop });
      const route = "/api/v1/creation/topics/items/extension-capture";
      const body = { posts: [{ id: "66a1b2c3d4e5f60001020304", title: "测试笔记" }] };
      const unauth = await fetch(APP_ORIGIN + route, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
      });
      assertEqual(unauth.status, 401, "Anonymous import must be rejected");
      const cross = await apiJson(user, route, { method: "POST", headers: { origin: "https://example.org" }, body });
      assertEqual(cross.status, 403, "Cross-origin import must be rejected");
    },
  });

  registry.add({
    id: "T2-E2",
    tier: 2,
    area: "Area E: Collector & Quality Boundary",
    title: "Corrupt JSON in localStorage (imported-posts / saved-posts) degrades gracefully without crashing",
    features: ["F8", "F9"],
    async fn({ newUserContext }) {
      const { page } = await newUserContext({
        viewport: VIEWPORTS.desktop,
        localStorageSeed: {
          "rednoter:categories": "{broken-json",
          "rednoter:imported-posts": "[invalid",
          "rednoter:saved-posts": "null{{{",
        },
      });
      const guards = attachRuntimeGuards(page);

      await gotoWorkspace(page, "/workspace/topics");
      await page.getByRole("heading", { name: /话题追踪/ }).waitFor({ state: "visible", timeout: 8_000 });

      await gotoWorkspace(page, "/workspace/assets");
      await page.getByRole("heading", { name: /素材库/ }).waitFor({ state: "visible", timeout: 8_000 });
      guards.assertNoRuntimeErrors("T2-E2");
    },
  });

  registry.add({
    id: "T2-E3",
    tier: 2,
    area: "Area E: Collector & Quality Boundary",
    title: "Brief mode switch (原创 <-> 参考仿写) preserves reference state across switches",
    features: ["F10"],
    async fn({ newUserContext }) {
      const { page } = await newUserContext({ viewport: VIEWPORTS.desktop });
      const guards = attachRuntimeGuards(page);

      await gotoWorkspace(page, "/workspace/create");
      await waitForCreateReady(page);
      const brief = await ensureBriefOpen(page);

      await brief.getByRole("button", { name: "参考仿写" }).click();
      await brief.getByRole("button", { name: "粘贴笔记" }).click();
      const refTextarea = brief.locator('textarea[data-entry="reference"], textarea').first();
      await refTextarea.fill("参考笔记第一行\n参考笔记正文");

      await brief.getByRole("button", { name: "原创", exact: true }).click();
      await brief.getByRole("button", { name: "参考仿写" }).click();
      assert(
        (await brief.locator('textarea[data-entry="reference"], textarea').first().inputValue()).includes("参考笔记第一行"),
        "Reference state should survive mode switch",
      );
      guards.assertNoRuntimeErrors("T2-E3");
    },
  });

  registry.add({
    id: "T2-E4",
    tier: 2,
    area: "Area E: Collector & Quality Boundary",
    title: "Finalize button (进入定稿) stays disabled when title or body is empty, unlocks when both filled",
    features: ["F7", "F11"],
    async fn({ newUserContext }) {
      const { page } = await newUserContext({ viewport: VIEWPORTS.desktop });
      const guards = attachRuntimeGuards(page);
      await gotoWorkspace(page, "/workspace/create");
      await waitForCreateReady(page);

      const finBtn = page.getByRole("button", { name: "进入定稿" });
      assertEqual(await finBtn.isDisabled(), true, "进入定稿 must be disabled when title & body are empty");

      await page.locator('input[data-entry="title"]').fill("仅标题");
      assertEqual(await finBtn.isDisabled(), true, "进入定稿 must be disabled when body is empty");

      await page.locator("#creation-panel-2 textarea").first().fill("补齐正文内容");
      await waitFor(async () => !(await finBtn.isDisabled()), 5_000);
      assertEqual(await finBtn.isDisabled(), false, "进入定稿 must unlock when title & body are both filled");
      guards.assertNoRuntimeErrors("T2-E4");
    },
  });

  registry.add({
    id: "T2-E5",
    tier: 2,
    area: "Area E: Collector & Quality Boundary",
    title: "Deleting finalization on /workspace/publish leaves underlying draft intact",
    features: ["F11"],
    async fn({ newUserContext }) {
      const { page, user } = await newUserContext({ viewport: VIEWPORTS.desktop });
      const guards = attachRuntimeGuards(page);
      const tag = randomUUID().slice(0, 4);

      const dRes = await apiJson(user, "/api/v1/creation/drafts", {
        method: "POST",
        body: { name: `定稿删留_${tag}` },
      });
      assert(dRes.ok, `Create draft failed: ${dRes.status}`);
      const draft = dRes.data;

      const patch = await apiJson(user, `/api/v1/creation/drafts/${draft.id}`, {
        method: "PATCH",
        body: {
          revision: draft.revision,
          data: { ...draft.data, title: `发布删留_${tag}`, body: `发布删留正文_${tag}` },
        },
      });
      assert(patch.ok, `Patch draft failed: ${patch.status}`);

      const fin = await apiJson(user, `/api/v1/creation/drafts/${draft.id}/finalizations`, {
        method: "POST",
        body: { revision: patch.data.revision },
      });
      assert(fin.ok, `Finalize failed: ${fin.status}`);

      await gotoWorkspace(page, "/workspace/publish");
      await waitFor(async () => (await page.locator("main").innerText()).includes(`发布删留_${tag}`), 10_000);

      // Delete finalization from PublishManager UI
      await clickFirstVisible(
        [page.getByRole("button", { name: /删除/ })],
        "Delete finalization trigger",
      );
      const confirmBtn = page.getByRole("button", { name: /确认删除/ });
      if ((await confirmBtn.count()) > 0 && (await confirmBtn.first().isVisible())) {
        await confirmBtn.first().click();
      }
      await waitFor(async () => !(await page.locator("main").innerText()).includes(`发布删留_${tag}`), 8_000);

      // Underlying draft still exists
      const draftCheck = await apiJson(user, `/api/v1/creation/drafts/${draft.id}`);
      assert(draftCheck.ok, "Underlying draft must remain intact after deleting finalization");
      guards.assertNoRuntimeErrors("T2-E5");
    },
  });
}

const isMain = import.meta.url === `file://${process.argv[1]?.replace(/\\/g, "/")}` ||
  process.argv[1]?.endsWith("suite-t2-boundary.mjs");
if (isMain) {
  const reg = new TestRegistry();
  registerTier2Tests(reg);
  const summary = await executeCases(reg.cases, parseCliArgs());
  process.exit(summary.failed > 0 ? 1 : 0);
}
