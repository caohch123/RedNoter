import { APP_ORIGIN } from "./env.mjs";
import { waitFor } from "./harness.mjs";

export function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

export function assertEqual(actual, expected, message) {
  if (actual !== expected) {
    throw new Error(`${message} (expected=${JSON.stringify(expected)}, actual=${JSON.stringify(actual)})`);
  }
}

export async function gotoWorkspace(page, routePath) {
  const target = routePath.startsWith("http")
    ? routePath
    : `${APP_ORIGIN}${routePath.startsWith("/") ? routePath : `/${routePath}`}`;
  await page.goto(target, { waitUntil: "domcontentloaded", timeout: 25_000 });
  await page.locator('aside[aria-label="工作区侧边栏"]').waitFor({ state: "visible", timeout: 15_000 });
  await page.locator("main").first().waitFor({ state: "visible", timeout: 15_000 });
  // Allow client effects (theme dataset & initial data fetch) to settle
  await page.waitForTimeout(350);
}

export async function waitForCreateReady(page) {
  await waitFor(async () => {
    const loadingCount = await page.getByText("正在打开创作台…").count();
    const titleCount = await page.locator('input[data-entry="title"]').count();
    const previewCount = await page.locator('[aria-label="画布视图"]').count();
    return loadingCount === 0 && (titleCount > 0 || previewCount > 0);
  }, 20_000);
}

export async function openCommandPalette(page) {
  const dialog = page.locator('[role="dialog"][aria-label="全局命令面板"]');
  if ((await dialog.count()) > 0 && (await dialog.isVisible())) return dialog;
  await page.locator('button[aria-label="打开命令面板"]').click();
  await dialog.waitFor({ state: "visible", timeout: 8_000 });
  return dialog;
}

export async function clickFirstVisible(locatorList, description) {
  for (const loc of locatorList) {
    const count = await loc.count();
    for (let i = 0; i < count; i++) {
      const candidate = loc.nth(i);
      if (await candidate.isVisible().catch(() => false) && await candidate.evaluate((element) => {
        const overlays = [...document.querySelectorAll('dialog[open], [role="dialog"][aria-modal="true"]')].filter((node) => node.getClientRects().length);
        return !overlays.length || overlays.at(-1).contains(element);
      })) {
        await candidate.click();
        return candidate;
      }
    }
  }
  throw new Error(`Could not find visible clickable element: ${description}`);
}

export async function fillFirstVisible(locatorList, value, description) {
  for (const loc of locatorList) {
    const count = await loc.count();
    for (let i = 0; i < count; i++) {
      const candidate = loc.nth(i);
      if (await candidate.isVisible().catch(() => false) && await candidate.evaluate((element) => element.matches("input, textarea, [contenteditable=true]"))) {
        await candidate.fill(value);
        return candidate;
      }
    }
  }
  throw new Error(`Could not find visible input element: ${description}`);
}

export async function migrateLegacyTopics(page) {
  await page.getByRole("button", { name: "导入帖子", exact: true }).click();
  await page.getByRole("button", { name: "迁移旧话题", exact: true }).click();
  await page.getByRole("button", { name: "确认迁移", exact: true }).click();
  await page.getByText(/已迁移 .* 条旧话题/).waitFor({ state: "visible" });
}

export async function migrateLegacyMaterials(page) {
  await page.getByRole("button", { name: "迁移旧收藏", exact: true }).click();
  await page.getByRole("button", { name: "确认迁移", exact: true }).click();
  await page.getByText(/已迁移 .* 条旧收藏/).waitFor({ state: "visible" });
}

export async function confirmLinkedImport(page) {
  const picker = page.getByRole("dialog", { name: "引用素材与话题", exact: true });
  await picker.getByRole("button", { name: "引用到工作稿", exact: true }).click();
  await picker.waitFor({ state: "hidden" });
}

export async function ensureBriefOpen(page) {
  const pinnedPanel = page.locator("#creation-panel-0");
  const drawer = page.locator('[role="dialog"][aria-label="创作 Brief 设置"]');
  const pinnedVisible = await pinnedPanel.isVisible().catch(() => false);
  const drawerVisible = await drawer.isVisible().catch(() => false);
  if (pinnedVisible) return pinnedPanel;
  if (drawerVisible) return drawer;

  const toggleBtn = page.getByRole("button", { name: /设置 Brief/ });
  if ((await toggleBtn.count()) > 0 && (await toggleBtn.first().isVisible())) {
    await toggleBtn.first().click();
    await drawer.waitFor({ state: "visible", timeout: 8_000 });
    return drawer;
  }
  throw new Error("Brief panel is neither pinned nor openable via '设置 Brief'");
}

export async function toggleThemeSidebar(page) {
  const btn = page.locator(
    'button[aria-label="切换到深色炭墨"], button[aria-label="切换到浅色棉纸"]',
  );
  await btn.first().waitFor({ state: "visible", timeout: 8_000 });
  await btn.first().click();
  await page.waitForTimeout(200);
}
