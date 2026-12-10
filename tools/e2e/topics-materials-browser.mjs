import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright-core";
import { apiJson, createIsolatedContext, registerDisposableUser } from "./lib/auth.mjs";
import { API_ORIGIN, APP_ORIGIN, CHROME_PATH, PI_ORIGIN, VIEWPORTS } from "./lib/env.mjs";
import { createPngBuffer } from "./lib/fixtures.mjs";
import { attachRuntimeGuards } from "./lib/guards.mjs";
import { waitFor } from "./lib/harness.mjs";
import { auditEditorialPage } from "./lib/visual-audit.mjs";

const output = resolve(".creation-pi", "verification", "editorial");
await mkdir(output, { recursive: true });
const ready = await fetch(`${API_ORIGIN}/health/ready`).then((res) => res.json());
assert.deepEqual(ready.checks, { postgres: true, redis: true, worker: true });
assert.equal((await fetch(`${PI_ORIGIN}/health`)).status, 200);
const accounts = await Promise.all(Array.from({ length: 4 }, () => registerDisposableUser({ prefix: "editorial" })));
await Promise.all(accounts.map(async (account) => {
  const owner = await apiJson(account, "/api/auth/me");
  assert.equal(owner.data?.user?.id, account.id, "Concurrent registrations must preserve all sessions");
}));

async function present(locator) {
  await locator.waitFor({ state: "visible", timeout: 20_000 });
  return locator;
}

async function inspect(page, theme, state, overlay = false) {
  await auditEditorialPage(page, { expectedMode: theme, routeLabel: state, checkModalSelector: overlay ? '[role="dialog"]' : null });
  await page.screenshot({ path: resolve(output, `${theme}-${state}.png`) });
}

async function search(scope, name, query) {
  await scope.getByRole("searchbox", { name }).fill(query);
  await scope.getByRole("button", { name: "搜索", exact: true }).click();
}

const browser = await chromium.launch({ executablePath: CHROME_PATH, headless: true });
try {
  for (const [index, theme] of ["light", "dark"].entries()) {
    const user = accounts[index];
    const context = await createIsolatedContext(browser, { user, theme, viewport: theme === "light" ? VIEWPORTS.desktop : VIEWPORTS.compact });
    const page = await context.newPage();
    const guards = attachRuntimeGuards(page);
    const suffix = randomUUID().slice(0, 6);
    const title = `天然纤维手提袋 ${suffix}`;
    const category = "秋季选题";
    const folder = "编辑部参考";
    const body = "口袋可收纳 13 寸电脑，实测净重 380 克 [笑哭R] #哥斯拉[eoi]#";
    const q = /搜索话题标题/;
    const dialog = () => page.getByRole("dialog").last();
    const capture = (state, overlay = false) => inspect(page, theme, state, overlay);
    try {
      await page.goto(`${APP_ORIGIN}/workspace/topics`);
      await present(page.getByRole("heading", { name: "这里还没有话题" }));
      await capture("topics-empty");

      // Retired legacy controls must stay absent
      assert.equal(await page.getByRole("button", { name: "未分类", exact: true }).count(), 0);
      assert.equal(await page.getByRole("button", { name: "管理关键词" }).count(), 0);
      assert.equal(await page.getByRole("button", { name: "导入帖子" }).count(), 0);
      assert.equal(await page.getByRole("button", { name: "同步记录" }).count(), 0);
      assert.equal(await page.getByRole("combobox", { name: "归档状态" }).count(), 0);
      await present(page.getByRole("button", { name: "导入笔记" }).first());

      await page.getByRole("button", { name: "新建分类" }).click();
      await dialog().getByLabel("分类名称").fill(category);
      assert.equal(await dialog().getByLabel("匹配关键词").count(), 0);
      await dialog().getByRole("button", { name: "创建分类" }).click();
      await present(page.getByRole("button", { name: new RegExp(`^${category}`) }));

      // Edit category dialog has 删除分类 inside bottom modal footer
      await page.getByRole("button", { name: `编辑分类 ${category}` }).click();
      await present(dialog().locator("footer").getByRole("button", { name: "删除分类" }));
      await page.keyboard.press("Escape");

      await page.getByRole("button", { name: "扩展采集" }).first().click();
      await present(dialog().getByRole("link", { name: "下载 Chrome 扩展" }));
      assert.equal(await dialog().getByRole("link", { name: "前往话题追踪" }).count(), 0);
      await capture("extension-installation", true);
      await page.keyboard.press("Escape");

      const id = randomUUID().replaceAll("-", "").slice(0, 24);
      const payload = { mode: "single", posts: [{ id, title, content: body, author: "编辑部", tags: ["通勤", "容量"], likes: 128, urls: [] }] };
      await page.evaluate((data) => { location.hash = "rednoter-import=" + encodeURIComponent(JSON.stringify(data)); }, payload);
      await present(dialog().getByRole("heading", { name: "确认导入小红书笔记" }));
      await dialog().getByLabel("目标分类").selectOption({ label: category });
      await capture("extension-preview", true);
      await dialog().getByRole("button", { name: "导入 1 篇笔记" }).click();

      // Opens centered NoteDetailModal directly with cleaned prose + mapped emoji
      await present(dialog().getByRole("heading", { name: title }));
      const modalText = await dialog().innerText();
      assert.equal(modalText.includes("[eoi]"), false);
      assert.equal(modalText.includes("😂"), true, "Expected Xiaohongshu [笑哭R] mapped to emoji");
      assert.equal(await dialog().getByRole("button", { name: "作为事实起稿" }).count(), 0);
      await present(dialog().locator("footer").getByRole("link", { name: /查看小红书原帖/ }));
      await dialog().getByRole("button", { name: "关闭弹窗" }).click();

      await present(page.getByRole("heading", { name: "全部话题", exact: true }));
      const card = () => page.getByRole("button", { name: new RegExp(title) }).first();
      await present(card());

      const secondBrowser = await createIsolatedContext(browser, { user, theme });
      try {
        const listPage = await secondBrowser.newPage();
        await listPage.goto(`${APP_ORIGIN}/workspace/topics`);
        await present(listPage.getByRole("button", { name: new RegExp(title) }).first());
      } finally {
        await secondBrowser.close();
      }

      // Search should only trigger when clicking 搜索 / pressing Enter (not while typing non-matching text)
      const searchBox = page.getByRole("main").getByRole("searchbox", { name: q });
      await searchBox.fill("不会自动触发的关键字_xyz");
      await page.waitForTimeout(350);
      await present(card());
      await page.getByRole("button", { name: new RegExp(`^${category}`) }).click();
      await search(page, q, suffix);
      await present(card());
      await capture("topics-filtered");

      // Save to materials with inline folder creation -> navigate and confirm visible immediately in that folder
      await card().click();
      await present(dialog().getByRole("heading", { name: title }));
      await capture("topics-detail", true);
      await dialog().getByRole("button", { name: "收藏到素材库" }).click();
      await present(dialog().getByRole("heading", { name: "收藏到素材库" }));
      await dialog().getByLabel("新建文件夹").fill(folder);
      await dialog().getByRole("button", { name: "收录素材" }).click();
      await page.getByRole("link", { name: "在素材库查看" }).click();

      await page.waitForURL(/\/workspace\/assets\?item=/);
      await present(dialog().getByRole("heading", { name: title }));
      assert.equal(await dialog().getByRole("button", { name: "作为事实起稿" }).count(), 0);
      assert.equal(await dialog().getByRole("button", { name: "设为封面起稿" }).count(), 0);
      assert.equal(await dialog().getByRole("button", { name: "用于仿写" }).count(), 0);
      assert.equal(await dialog().getByRole("link", { name: "查看来源话题" }).count(), 0);
      await present(dialog().getByRole("button", { name: "编辑", exact: true }));
      await present(dialog().getByRole("button", { name: "复制文案", exact: true }));
      await present(dialog().getByRole("button", { name: "删除", exact: true }));
      await capture("assets-detail", true);
      await dialog().getByRole("button", { name: "关闭弹窗" }).click();

      // Confirm folder exists, no 未归档 / 全部 tab, and both split copy + image exist
      assert.equal(await page.getByRole("button", { name: "未归档", exact: true }).count(), 0);
      assert.equal(await page.getByRole("tab", { name: "全部", exact: true }).count(), 0);
      await present(page.getByRole("tab", { name: "文案", exact: true }));
      await present(page.getByRole("tab", { name: "图片", exact: true }));
      await present(page.getByRole("tab", { name: "视频", exact: true }));
      assert.equal(await page.getByRole("button", { name: "扩展采集" }).count(), 0);
      assert.equal(await page.getByRole("button", { name: "筛选标签" }).count(), 0);
      await present(page.getByRole("heading", { name: folder }));
      await present(card());

      // Edit folder dialog has 删除文件夹 inside bottom modal footer
      await page.getByRole("button", { name: `编辑文件夹 ${folder}` }).click();
      await present(dialog().locator("footer").getByRole("button", { name: "删除文件夹" }));
      await page.keyboard.press("Escape");

      await page.getByRole("button", { name: "新建文案" }).click();
      await dialog().getByLabel("标题").fill(`肩带实测 ${suffix}`);
      await dialog().getByLabel("正文").fill("肩带宽度 4 厘米。");
      await dialog().getByLabel("标签").fill("通勤、材质");
      await capture("assets-material-form", true);
      await dialog().getByRole("button", { name: "保存文案" }).click();
      await present(dialog().getByRole("heading", { name: `肩带实测 ${suffix}` }));
      await dialog().getByRole("button", { name: "关闭弹窗" }).click();

      await page.locator('input[type="file"][aria-label="选择图片或视频文件"]').setInputFiles({
        name: `封面-${suffix}.png`, mimeType: "image/png", buffer: createPngBuffer({ width: 80, height: 64, rgb: [117, 107, 91] }),
      });
      await present(page.getByRole("dialog", { name: `封面-${suffix}` }));
      assert.ok(await waitFor(() => dialog().locator("img").first().evaluate((img) => img.complete && img.naturalWidth > 0)), "uploaded image decoded");
      await present(dialog().getByRole("link", { name: "下载" }));
      await present(dialog().getByRole("button", { name: "删除" }));
      assert.equal(await dialog().getByRole("button", { name: "作为封面起稿" }).count(), 0);
      await capture("assets-image", true);
      await dialog().getByRole("button", { name: "关闭弹窗" }).click();
      const imageCardText = await page.getByRole("button", { name: `查看 封面-${suffix}` }).locator("..").locator("..").innerText();
      assert.equal(imageCardText.trim(), "", "image card should have no text beneath preview");

      await page.getByRole("button", { name: "全部素材", exact: true }).click();
      await page.getByRole("tab", { name: "文案", exact: true }).click();
      await present(card());
      await capture("assets-populated");

      await page.goto(`${APP_ORIGIN}/workspace/topics`);
      await present(card());
      await card().click();
      await present(dialog().getByRole("heading", { name: title }));
      const [createResponse] = await Promise.all([
        page.waitForResponse((res) => res.url().endsWith("/drafts/from-source") && res.request().method() === "POST"),
        dialog().getByRole("button", { name: "用于仿写" }).click(),
      ]);
      const handoff = await createResponse.json();
      assert.equal(handoff.imported.piSynced, true);
      assert.match(handoff.draft.data.settings.reference, /380 克/);
      await page.waitForURL(/\/workspace\/create\?draft=/);
      await present(page.getByRole("dialog", { name: "创作 Brief 设置" }));
      await page.keyboard.press("Escape");
      guards.assertNoRuntimeErrors(`editorial-${theme}`);
      console.log(`PASS ${theme}: 13 fixes verified in light & dark desktop views`);
    } catch (error) {
      await page.screenshot({ path: resolve(output, `${theme}-failure.png`) }).catch(() => undefined);
      console.error(JSON.stringify(guards.getErrors()));
      throw error;
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}
