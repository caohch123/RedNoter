/**
 * 启动两个本地后台后运行 node tools/e2e/admin-workflows.mjs。
 * 使用独立浏览器上下文和模拟接口，不需要管理员账号，不提交真实变更。
 */
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const ops = "http://localhost:3004/admin";
const cms = "http://localhost:3003";
const users = ["operator", "account_a", "account_b"].map((username, i) => ({
  id: String(i), username, role: i === 0 ? "admin" : "user", status: "active",
  createdAt: "2026-01-02T08:00:00Z", lastLoginAt: null,
}));
const wallets = users.slice(1).map(({ id, username }) => ({
  userId: id, username, balance: 500, available: 500, reserved: 0,
}));
const faqs = [1, 2].map((i) => ({ id: `q${i}`, question: `问题${i}`, answer: `回答${i}` }));
const fixtures = {
  "/auth/me": { user: users[0] },
  "/admin/directory": { users },
  "/admin/credits": { items: wallets },
  "/v1/creation/admin/models": {
    profiles: [{
      capability: "cover", hasCredential: false, modelId: "cover-model",
      baseUrl: "https://example.com", provider: "bailian", contextWindow: null,
    }],
    presets: {}, writable: true,
  },
  "/admin/me": { admin: { username: "operator" } },
  "/site/content": { wall: [], showcase: [], products: [], topics: [], faqs, letter: { paragraphs: [] } },
};

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "chrome" });
try {
  const context = await browser.newContext({ locale: "zh-CN", serviceWorkers: "block" });
  await context.addCookies([{ name: "zx_admin", value: "fixture", url: cms }]);
  const writes = [];
  const unexpected = [];
  await context.route("**/api/**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.slice("/api".length);
    if (req.method() !== "GET") {
      const body = req.postDataJSON();
      writes.push({ path, body });
      if (path === "/admin/users" && req.method() === "POST") {
        return route.fulfill({ json: { user: { ...users[1], username: body.username } } });
      }
      if (path === "/admin/directory" && req.method() === "PATCH") {
        return route.fulfill({ json: { user: { ...users[1], ...body } } });
      }
      if (path === "/admin/site/faqs") return route.fulfill({ json: { value: body, siteRefreshed: true } });
      if (path === "/admin/credits") return route.fulfill({ json: { available: 400 } });
    } else {
      const id = url.searchParams.get("userId");
      if (path === "/admin/credits" && id) {
        return route.fulfill({ json: { ...wallets.find((w) => w.userId === id), entries: [], nextCursor: null } });
      }
      if (fixtures[path]) return route.fulfill({ json: fixtures[path] });
    }
    unexpected.push(req.method() + " " + path);
    return route.abort();
  });

  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const button = (name) => page.getByRole("button", { name, exact: true });
  const text = (label) => page.getByText(label, { exact: true });

  await page.goto(ops);
  await button("暂缓配置图生视频").click();
  await button("恢复待办").click();
  await text("补录密钥").click();
  await text("配置 封面图").waitFor();
  await button("取消").click();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(ops + "/users");
  await text("account_a").first().waitFor();
  assert.equal(await button("设为管理员").count(), 0);
  await button("新增用户").click();
  const create = page.locator("dialog[open]");
  await create.locator("input").nth(0).fill("test_user");
  await create.locator("input").nth(1).fill("short");
  await button("创建").click();
  await create.getByRole("alert").filter({ hasText: "密码需为" }).waitFor();
  assert.equal(writes.length, 0);
  await create.locator("input").nth(1).fill("fixture123");
  await button("创建").click();
  await create.waitFor({ state: "hidden" });
  assert.deepEqual(writes.splice(0), [{ path: "/admin/users", body: { username: "test_user", password: "fixture123" } }]);

  await page.goto(ops + "/administrators");
  await button("移除管理员").waitFor();
  assert.ok(await button("移除管理员").isDisabled());
  const row = page.locator("tr").filter({ hasText: "account_a" });
  const grant = row.getByText("设为管理员");
  await grant.waitFor();
  assert.ok(await grant.evaluate((el) => el.getBoundingClientRect().right <= innerWidth));
  await grant.click();
  await button("确认设为管理员").waitFor();
  await button("取消").click();
  assert.equal(writes.length, 0);

  await grant.click();
  await button("确认设为管理员").click();
  await page.locator("dialog[open]").waitFor({ state: "hidden" });
  assert.deepEqual(writes.splice(0), [{ path: "/admin/directory", body: { id: users[1].id, role: "admin" } }]);

  await page.goto(ops + "/billing");
  const account = (name) => page.getByRole("button", { name: new RegExp(name) });
  const amount = page.getByLabel("积分变动");
  const reason = page.getByLabel("调整原因");
  await account("account_a").click();
  await amount.fill("-100");
  await reason.fill("A 的变更");
  await account("account_b").click();
  await button("取消").click();
  assert.equal(await reason.inputValue(), "A 的变更");
  await account("account_b").click();
  await button("清空并切换").click();
  await text("account_b 的积分记录").waitFor();
  assert.equal(await amount.inputValue(), "");
  assert.equal(await reason.inputValue(), "");
  await amount.fill("-501");
  await reason.fill("B 的变更");
  assert.ok(await button("核对调整").isDisabled());
  await amount.fill("-100");
  await button("核对调整").click();
  await text("预计可用积分　500 → 400").waitFor();
  assert.equal(writes.length, 0);
  await button("确认扣回 100 分").click();
  await text("account_b 已扣回 100 分，当前可用 400 分").waitFor();
  assert.equal(writes.length, 1);
  assert.equal(writes[0].body.userId, wallets[1].userId);
  assert.equal(writes[0].body.reason, "B 的变更");

  await page.goto(cms + "/faq");
  await button("编辑").first().click();
  const question = page.locator("dialog[open] input");
  await question.fill("待保留的草稿");
  await page.keyboard.press("Escape");
  await page.locator("dialog[open]").last().getByRole("button", { name: "取消" }).click();
  assert.equal(await question.inputValue(), "待保留的草稿");
  await page.keyboard.press("Escape");
  await button("放弃修改").click();
  await page.locator("[data-row-id] button").first().press("ArrowDown");
  await button("撤销上次排序").click();
  await button("撤销上次排序").waitFor({ state: "hidden" });
  assert.deepEqual(writes.slice(1).map(({ body }) => body.map((item) => item.id)), [["q2", "q1"], ["q1", "q2"]]);
  assert.deepEqual(unexpected, []);
  console.log("通过：待办直达、创建用户、授权核对与取消、调账隔离与核对、草稿保护和排序撤销");
} finally {
  await browser.close();
}
