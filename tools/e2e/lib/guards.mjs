import { APP_ORIGIN, API_ORIGIN } from "./env.mjs";

function matchesAllowed(entry, allowStatuses) {
  for (const rule of allowStatuses) {
    if (typeof rule === "number" && entry.status === rule) return true;
    if (rule && typeof rule === "object") {
      const statusOk = rule.status === undefined || rule.status === entry.status;
      const urlOk = !rule.urlIncludes || entry.url.includes(rule.urlIncludes);
      if (statusOk && urlOk) return true;
    }
  }
  return false;
}

export function attachRuntimeGuards(page, { allowStatuses = [], allowConsolePatterns = [] } = {}) {
  const consoleErrors = [];
  const pageErrors = [];
  const httpErrors = [];

  const onConsole = (msg) => {
    if (msg.type() !== "error") return;
    const text = msg.text();
    const resourceStatus = /^Failed to load resource: the server responded with a status of (\d{3})\b/.exec(text);
    if (resourceStatus && matchesAllowed({ status: Number(resourceStatus[1]), url: msg.location().url }, allowStatuses)) return;
    if (allowConsolePatterns.some((re) => (re instanceof RegExp ? re.test(text) : text.includes(re)))) {
      return;
    }
    consoleErrors.push(text);
  };

  const onPageError = (err) => {
    pageErrors.push(err instanceof Error ? `${err.name}: ${err.message}` : String(err));
  };

  const onResponse = (response) => {
    const status = response.status();
    if (status < 400) return;
    const url = response.url();
    if (!url.startsWith(APP_ORIGIN) && !url.startsWith(API_ORIGIN)) return;
    if (url.endsWith("/favicon.ico") && status === 404) return;
    const entry = { status, url, method: response.request().method() };
    if (matchesAllowed(entry, allowStatuses)) return;
    httpErrors.push(entry);
  };

  page.on("console", onConsole);
  page.on("pageerror", onPageError);
  page.on("response", onResponse);

  return {
    getErrors() {
      return {
        consoleErrors: [...consoleErrors],
        pageErrors: [...pageErrors],
        httpErrors: [...httpErrors],
      };
    },
    reset() {
      consoleErrors.length = 0;
      pageErrors.length = 0;
      httpErrors.length = 0;
    },
    assertNoRuntimeErrors(contextLabel = "") {
      const issues = [];
      if (pageErrors.length) {
        issues.push(`pageerror(${pageErrors.length}): ${pageErrors.slice(0, 3).join(" | ")}`);
      }
      if (consoleErrors.length) {
        issues.push(`console.error(${consoleErrors.length}): ${consoleErrors.slice(0, 3).join(" | ")}`);
      }
      if (httpErrors.length) {
        const formatted = httpErrors.slice(0, 4).map((e) => `${e.method} ${e.status} ${e.url}`).join(" | ");
        issues.push(`unexpected HTTP>=400(${httpErrors.length}): ${formatted}`);
      }
      if (issues.length) {
        const prefix = contextLabel ? `[${contextLabel}] ` : "";
        throw new Error(`${prefix}Runtime errors detected -> ${issues.join("; ")}`);
      }
    },
    detach() {
      page.off("console", onConsole);
      page.off("pageerror", onPageError);
      page.off("response", onResponse);
    },
  };
}
