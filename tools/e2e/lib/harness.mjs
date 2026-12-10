import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright-core";
import { APP_ORIGIN, ARTIFACTS_DIR, CHROME_PATH, VIEWPORTS, checkServicesHealth } from "./env.mjs";
import { createIsolatedContext, registerDisposableUser } from "./auth.mjs";

export class TestRegistry {
  constructor() {
    this.cases = [];
  }

  add({ id, tier, area, title, features = [], fn }) {
    this.cases.push({ id, tier, area, title, features, fn });
  }
}

export function parseCliArgs(argv = process.argv.slice(2)) {
  const opts = {
    tier: null,
    filter: null,
    list: false,
    dryCheck: false,
  };
  for (const arg of argv) {
    if (arg === "--list") opts.list = true;
    else if (arg === "--dry-check") opts.dryCheck = true;
    else if (arg.startsWith("--tier=")) opts.tier = Number(arg.slice("--tier=".length));
    else if (arg.startsWith("--filter=")) opts.filter = arg.slice("--filter=".length).toLowerCase();
  }
  return opts;
}

export async function waitFor(fn, timeoutMs = 15_000, intervalMs = 200) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      const value = await fn();
      if (value) return value;
    } catch {
      // Keep polling until deadline
    }
    if (Date.now() >= deadline) return false;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
}

async function runDryCheck(cases) {
  const health = await checkServicesHealth();
  console.log("=== Service Health Check ===");
  console.log(`Chrome: ${health.chromeExists ? "OK" : "MISSING"} (${health.chromePath})`);
  console.log(`Web (3000): ${health.web.healthy ? "OK" : `FAIL (${health.web.status} ${health.web.error ?? ""})`}`);
  console.log(`API (3002): ${health.api.healthy ? "OK" : `FAIL (${health.api.status} ${health.api.error ?? ""})`}`);
  console.log(`Pi  (3013): ${health.pi.healthy ? "OK" : `FAIL (${health.pi.status} ${health.pi.error ?? ""})`}`);
  console.log(`Registered Test Catalog: ${cases.length} cases`);

  if (!health.chromeExists || !health.web.healthy || !health.api.healthy) {
    throw new Error("Core service or Chrome missing during --dry-check");
  }

  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: ["--disable-dev-shm-usage"],
  });

  try {
    const user = await registerDisposableUser({ prefix: "e2edry" });
    const ctx = await createIsolatedContext(browser, { viewport: VIEWPORTS.desktop, user });
    const page = await ctx.newPage();
    const res = await page.goto(`${APP_ORIGIN}/login`, { waitUntil: "domcontentloaded", timeout: 15_000 });
    const status = res?.status() ?? 0;
    const title = await page.title();
    console.log(`Chrome + Auth Dry Check: user=${user.username}, /workspace redirect/login status=${status}, title="${title}"`);
    await ctx.close();
  } finally {
    await browser.close();
  }
}

export async function executeCases(allCases, opts = parseCliArgs()) {
  let selected = allCases;
  if (opts.tier) {
    selected = selected.filter((c) => c.tier === opts.tier);
  }
  if (opts.filter) {
    selected = selected.filter(
      (c) =>
        c.id.toLowerCase().includes(opts.filter) ||
        c.title.toLowerCase().includes(opts.filter) ||
        c.area.toLowerCase().includes(opts.filter),
    );
  }

  if (opts.list) {
    for (const c of selected) {
      console.log(`[T${c.tier}] ${c.id} (${c.area}) — ${c.title}`);
    }
    console.log(`Total: ${selected.length} test cases`);
    return { total: selected.length, passed: selected.length, failed: 0, results: [] };
  }

  if (opts.dryCheck) {
    await runDryCheck(allCases);
    return { total: allCases.length, passed: allCases.length, failed: 0, results: [] };
  }

  await mkdir(ARTIFACTS_DIR, { recursive: true });

  const health = await checkServicesHealth();
  if (!health.chromeExists || !health.web.healthy || !health.api.healthy) {
    throw new Error(
      `Cannot run E2E suite — service health failed: chrome=${health.chromeExists}, web=${health.web.healthy}, api=${health.api.healthy}`,
    );
  }

  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: ["--disable-dev-shm-usage"],
  });

  const results = [];
  const startedAll = Date.now();

  try {
    for (const tc of selected) {
      const started = Date.now();
      const contexts = [];
      let activePage = null;

      const ctxHelpers = {
        browser,
        trackContext(ctx) {
          contexts.push(ctx);
          return ctx;
        },
        setActivePage(p) {
          activePage = p;
          return p;
        },
        async newUserContext(options = {}) {
          const user = options.user === undefined ? await registerDisposableUser() : options.user;
          const ctx = await createIsolatedContext(browser, { ...options, user });
          contexts.push(ctx);
          const page = await ctx.newPage();
          activePage = page;
          return { user, context: ctx, page };
        },
      };

      try {
        await tc.fn(ctxHelpers);
        const ms = Date.now() - started;
        results.push({
          id: tc.id,
          tier: tc.tier,
          area: tc.area,
          title: tc.title,
          features: tc.features,
          status: "pass",
          ms,
        });
        console.log(`PASS [T${tc.tier}] ${tc.id} (${ms}ms) — ${tc.title}`);
      } catch (err) {
        const ms = Date.now() - started;
        const message = err instanceof Error ? err.message : String(err);
        const safeId = tc.id.replace(/[^a-zA-Z0-9_-]/g, "_");
        let screenshotPath = null;
        if (activePage && !activePage.isClosed()) {
          screenshotPath = path.join(ARTIFACTS_DIR, `fail-${safeId}.png`);
          await activePage.screenshot({ path: screenshotPath, fullPage: true }).catch(() => {
            screenshotPath = null;
          });
        }
        results.push({
          id: tc.id,
          tier: tc.tier,
          area: tc.area,
          title: tc.title,
          features: tc.features,
          status: "fail",
          ms,
          error: message,
          screenshotPath,
        });
        console.log(`FAIL [T${tc.tier}] ${tc.id} (${ms}ms) — ${tc.title}\n      ${message.split("\n").slice(0, 3).join("\n      ")}`);
      } finally {
        for (const ctx of contexts) {
          await ctx.close().catch(() => undefined);
        }
      }
    }
  } finally {
    await browser.close();
  }

  const passed = results.filter((r) => r.status === "pass").length;
  const failed = results.filter((r) => r.status === "fail").length;
  const summary = {
    executedAt: new Date().toISOString(),
    appOrigin: APP_ORIGIN,
    totalMs: Date.now() - startedAll,
    total: results.length,
    passed,
    failed,
    results,
  };

  await writeFile(path.join(ARTIFACTS_DIR, "results.json"), JSON.stringify(summary, null, 2));

  const mdLines = [
    `# E2E Execution Report`,
    ``,
    `- **Executed At**: ${summary.executedAt}`,
    `- **Origin**: ${APP_ORIGIN}`,
    `- **Total**: ${summary.total} | **Passed**: ${passed} | **Failed**: ${failed} | **Duration**: ${summary.totalMs}ms`,
    ``,
    `| ID | Tier | Area | Status | Duration | Title / Failure |`,
    `|---|---|---|---|---|---|`,
    ...results.map((r) => {
      const detail = r.status === "pass" ? r.title : `${r.title} — \`${String(r.error ?? "").split("\n")[0].slice(0, 140)}\``;
      return `| ${r.id} | T${r.tier} | ${r.area} | ${r.status.toUpperCase()} | ${r.ms}ms | ${detail} |`;
    }),
  ];
  await writeFile(path.join(ARTIFACTS_DIR, "report.md"), mdLines.join("\n"));

  console.log(`\nSummary: ${passed}/${results.length} passed, ${failed} failed (${summary.totalMs}ms)`);
  console.log(`Reports: ${path.join(ARTIFACTS_DIR, "results.json")}`);

  return summary;
}
