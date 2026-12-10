import { randomUUID } from "node:crypto";
import { APP_ORIGIN, VIEWPORTS } from "./lib/env.mjs";
import { apiJson } from "./lib/auth.mjs";
import { attachRuntimeGuards } from "./lib/guards.mjs";
import { auditEditorialPage } from "./lib/visual-audit.mjs";
import { buildXhsNoteFixtures, createPngBuffer } from "./lib/fixtures.mjs";
import { TestRegistry, executeCases, parseCliArgs, waitFor } from "./lib/harness.mjs";
import {
  assert,
  clickFirstVisible,
  confirmLinkedImport,
  ensureBriefOpen,
  gotoWorkspace,
  openCommandPalette,
  waitForCreateReady,
} from "./lib/ui-helpers.mjs";

export function registerTier3Tests(registry) {
  registry.add({
    id: "T3-P1",
    tier: 3,
    area: "Pairwise Matrix",
    title: "P1: 1440x900 × light × expanded sidebar × drawer Brief × rewrite × topicItemId",
    features: ["F4", "F6", "F8", "F10"],
    async fn({ newUserContext }) {
      const { page, user } = await newUserContext({
        viewport: VIEWPORTS.desktop,
        theme: "light",
        sidebarCollapsed: false,
        briefPinned: false,
      });
      const guards = attachRuntimeGuards(page);
      const tag = randomUUID().slice(0, 4);
      const note = buildXhsNoteFixtures(tag)[0];
      const imp = await apiJson(user, "/api/v1/creation/topics/items/import", {
        method: "POST",
        body: { items: [note] },
      });
      assert(imp.ok, `Topic import failed: ${imp.status}`);
      const topicItemId = imp.data?.items?.[0]?.id ?? imp.data?.item?.id;

      await gotoWorkspace(page, `/workspace/create?topicItemId=${topicItemId}&mode=rewrite&intent=rewrite_reference`);
      await waitForCreateReady(page);
      const drawer = page.locator('[role="dialog"][aria-label="创作 Brief 设置"]');
      await drawer.waitFor({ state: "visible", timeout: 10_000 });
      assert((await drawer.innerText()).includes(note.title), "Brief drawer missing topicItemId reference");

      await auditEditorialPage(page, {
        expectedMode: "light",
        routeLabel: "T3-P1-drawer",
        checkModalSelector: '[role="dialog"][aria-label="创作 Brief 设置"]',
      });
      guards.assertNoRuntimeErrors("T3-P1");
    },
  });

  registry.add({
    id: "T3-P2",
    tier: 3,
    area: "Pairwise Matrix",
    title: "P2: 1440x900 × dark × collapsed sidebar × pinned Brief (3-col) × original × materialId(original_facts)",
    features: ["F4", "F6", "F9", "F10"],
    async fn({ newUserContext }) {
      const { page, user } = await newUserContext({
        viewport: VIEWPORTS.desktop,
        theme: "dark",
        sidebarCollapsed: true,
        briefPinned: true,
      });
      const guards = attachRuntimeGuards(page);
      const tag = randomUUID().slice(0, 4);
      const mat = await apiJson(user, "/api/v1/creation/materials", {
        method: "POST",
        body: { kind: "selling_point", title: `卖点_${tag}`, content: `核心卖点描述_${tag}` },
      });
      assert(mat.ok, `Material create failed: ${mat.status}`);
      const matId = mat.data?.item?.id ?? mat.data?.material?.id;

      await gotoWorkspace(page, `/workspace/create?materialId=${matId}&mode=original&intent=original_facts`);
      await waitForCreateReady(page);
      await page.locator("#creation-panel-0").waitFor({ state: "visible", timeout: 8_000 });
      const factsVal = await page.locator("#creation-panel-0 textarea").first().inputValue();
      assert(factsVal.includes(`核心卖点描述_${tag}`), "Pinned Brief missing original_facts");

      await auditEditorialPage(page, { expectedMode: "dark", routeLabel: "T3-P2-dark-3col" });
      guards.assertNoRuntimeErrors("T3-P2");
    },
  });

  registry.add({
    id: "T3-P3",
    tier: 3,
    area: "Pairwise Matrix",
    title: "P3: 1280x800 × light × collapsed sidebar × drawer Brief × original × draft + cover_image",
    features: ["F4", "F6", "F9", "F10"],
    async fn({ newUserContext }) {
      const { page, user } = await newUserContext({
        viewport: VIEWPORTS.compact,
        theme: "light",
        sidebarCollapsed: true,
        briefPinned: false,
      });
      const guards = attachRuntimeGuards(page);
      const dRes = await apiJson(user, "/api/v1/creation/drafts", { method: "POST", body: { name: "P3草稿" } });
      assert(dRes.ok, `Draft create failed: ${dRes.status}`);

      const form = new FormData();
      form.append("file", new Blob([createPngBuffer()], { type: "image/png" }), "p3-cover.png");
      const mRes = await apiJson(user, "/api/v1/creation/materials/upload", { method: "POST", body: form });
      assert(mRes.ok, `Upload failed: ${mRes.status}`);
      const matId = mRes.data?.item?.id ?? mRes.data?.material?.id;

      await gotoWorkspace(page, `/workspace/create?draft=${dRes.data.id}&materialId=${matId}&intent=cover_image`);
      await confirmLinkedImport(page);
      await waitForCreateReady(page);

      const dCheck = await apiJson(user, `/api/v1/creation/drafts/${dRes.data.id}`);
      assert(Boolean(dCheck.data?.data?.coverId), "Cover image not attached to draft");
      await auditEditorialPage(page, { expectedMode: "light", routeLabel: "T3-P3-1280" });
      guards.assertNoRuntimeErrors("T3-P3");
    },
  });

  registry.add({
    id: "T3-P4",
    tier: 3,
    area: "Pairwise Matrix",
    title: "P4: 1280x800 × dark × expanded sidebar × pinned Brief (3-col) × rewrite × legacy ?source=library",
    features: ["F6", "F10"],
    async fn({ newUserContext }) {
      const { page } = await newUserContext({
        viewport: VIEWPORTS.compact,
        theme: "dark",
        sidebarCollapsed: false,
        briefPinned: true,
      });
      const guards = attachRuntimeGuards(page);
      const tag = randomUUID().slice(0, 4);

      await page.goto(`${APP_ORIGIN}/workspace/assets`, { waitUntil: "domcontentloaded" });
      await page.evaluate((v) => window.sessionStorage.setItem("rednoter:rewrite-source", v), `P4兼容仿写_${tag}`);

      await gotoWorkspace(page, "/workspace/create?source=library");
      await waitForCreateReady(page);
      await page.locator("#creation-panel-0").waitFor({ state: "visible", timeout: 8_000 });
      assert((await page.locator('#creation-panel-0 textarea[data-entry="reference"]').inputValue()).includes(`P4兼容仿写_${tag}`), "Legacy source missing");

      await auditEditorialPage(page, { expectedMode: "dark", routeLabel: "T3-P4-1280-dark-3col" });
      guards.assertNoRuntimeErrors("T3-P4");
    },
  });

  registry.add({
    id: "T3-P5",
    tier: 3,
    area: "Pairwise Matrix",
    title: "P5: 1440x900 × dark × expanded sidebar × drawer Brief × rewrite × Brief 从追踪选取",
    features: ["F4", "F6", "F8", "F10"],
    async fn({ newUserContext }) {
      const { page, user } = await newUserContext({
        viewport: VIEWPORTS.desktop,
        theme: "dark",
        sidebarCollapsed: false,
        briefPinned: false,
      });
      const guards = attachRuntimeGuards(page);
      const tag = randomUUID().slice(0, 4);
      const note = buildXhsNoteFixtures(tag)[1];
      const imp = await apiJson(user, "/api/v1/creation/topics/items/import", {
        method: "POST",
        body: { items: [note] },
      });
      assert(imp.ok, `Import failed: ${imp.status}`);

      await gotoWorkspace(page, "/workspace/create");
      await waitForCreateReady(page);
      const drawer = await ensureBriefOpen(page);
      await drawer.getByRole("button", { name: "参考仿写" }).click();
      await drawer.getByRole("button", { name: "从追踪选取" }).click();
      await waitFor(async () => (await drawer.innerText()).includes(note.title), 10_000);
      await drawer.getByText(note.title).first().click();

      await auditEditorialPage(page, {
        expectedMode: "dark",
        routeLabel: "T3-P5-dark-drawer",
        checkModalSelector: '[role="dialog"][aria-label="创作 Brief 设置"]',
      });
      guards.assertNoRuntimeErrors("T3-P5");
    },
  });

  registry.add({
    id: "T3-P6",
    tier: 3,
    area: "Pairwise Matrix",
    title: "P6: 1280x800 × light × expanded sidebar × drawer Brief × original × PiPanel Inline Picker",
    features: ["F6", "F9", "F10"],
    async fn({ newUserContext }) {
      const { page, user } = await newUserContext({
        viewport: VIEWPORTS.compact,
        theme: "light",
        sidebarCollapsed: false,
        briefPinned: false,
      });
      const guards = attachRuntimeGuards(page);
      const tag = randomUUID().slice(0, 4);
      const mRes = await apiJson(user, "/api/v1/creation/materials", {
        method: "POST",
        body: { kind: "selling_point", title: `P6素材_${tag}`, content: `P6卖点_${tag}` },
      });
      assert(mRes.ok, `Create material failed: ${mRes.status}`);

      await gotoWorkspace(page, "/workspace/create");
      await waitForCreateReady(page);
      await clickFirstVisible(
        [page.getByRole("button", { name: /引用素材|插入素材|从素材库选取|挑选素材|素材与话题/ })],
        "PiPanel Inline Picker trigger",
      );
      const picker = page.locator('[role="dialog"]').last();
      await picker.waitFor({ state: "visible", timeout: 8_000 });
      await waitFor(async () => (await picker.innerText()).includes(`P6素材_${tag}`), 8_000);
      await auditEditorialPage(page, {
        expectedMode: "light",
        routeLabel: "T3-P6-picker",
        checkModalSelector: '[role="dialog"]',
      });
      await picker.getByText(`P6素材_${tag}`).first().click();
      await clickFirstVisible([picker.getByRole("button", { name: /插入|引用|确认/ })], "Confirm picker");

      guards.assertNoRuntimeErrors("T3-P6");
    },
  });

  registry.add({
    id: "T3-P7",
    tier: 3,
    area: "Pairwise Matrix",
    title: "P7: 1440x900 × light × collapsed sidebar × pinned Brief (3-col) × rewrite × Brief 关键词",
    features: ["F4", "F6", "F10"],
    async fn({ newUserContext }) {
      const { page, user } = await newUserContext({
        viewport: VIEWPORTS.desktop,
        theme: "light",
        sidebarCollapsed: true,
        briefPinned: true,
      });
      const guards = attachRuntimeGuards(page);
      const tag = randomUUID().slice(0, 4);
      const note = buildXhsNoteFixtures(tag)[2];
      const imp = await apiJson(user, "/api/v1/creation/topics/items/import", {
        method: "POST",
        body: { items: [note] },
      });
      assert(imp.ok, `Import failed: ${imp.status}`);

      await gotoWorkspace(page, "/workspace/create");
      await waitForCreateReady(page);
      const pinned = page.locator("#creation-panel-0");
      await pinned.getByRole("button", { name: "参考仿写" }).click();
      await pinned.getByRole("button", { name: "关键词" }).click();
      const kw = pinned.locator('input[data-entry="keyword"], input[placeholder*="关键词"]').first();
      await kw.fill("冷泡茶");
      await waitFor(async () => (await pinned.innerText()).includes(note.title), 10_000);

      await auditEditorialPage(page, { expectedMode: "light", routeLabel: "T3-P7-light-3col" });
      guards.assertNoRuntimeErrors("T3-P7");
    },
  });

  registry.add({
    id: "T3-P8",
    tier: 3,
    area: "Pairwise Matrix",
    title: "P8: 1280x800 × dark × collapsed sidebar × drawer Brief × original × CommandPalette (Ctrl+K) jump chain",
    features: ["F6", "F7", "F8", "F9", "F10"],
    async fn({ newUserContext }) {
      const { page } = await newUserContext({
        viewport: VIEWPORTS.compact,
        theme: "dark",
        sidebarCollapsed: true,
        briefPinned: false,
      });
      const guards = attachRuntimeGuards(page);

      await gotoWorkspace(page, "/workspace/topics");
      await auditEditorialPage(page, { expectedMode: "dark", routeLabel: "T3-P8-topics-dark" });

      let palette = await openCommandPalette(page);
      await palette.getByRole("option", { name: /前往\s*素材库/ }).click();
      await page.waitForURL(/\/workspace\/assets/, { timeout: 10_000 });
      await auditEditorialPage(page, { expectedMode: "dark", routeLabel: "T3-P8-assets-dark" });

      palette = await openCommandPalette(page);
      await palette.getByRole("option", { name: /前往\s*AI 创作/ }).click();
      await page.waitForURL(/\/workspace\/create/, { timeout: 10_000 });
      await waitForCreateReady(page);
      await auditEditorialPage(page, { expectedMode: "dark", routeLabel: "T3-P8-create-dark" });
      guards.assertNoRuntimeErrors("T3-P8");
    },
  });
}

const isMain = import.meta.url === `file://${process.argv[1]?.replace(/\\/g, "/")}` ||
  process.argv[1]?.endsWith("suite-t3-pairwise.mjs");
if (isMain) {
  const reg = new TestRegistry();
  registerTier3Tests(reg);
  const summary = await executeCases(reg.cases, parseCliArgs());
  process.exit(summary.failed > 0 ? 1 : 0);
}
