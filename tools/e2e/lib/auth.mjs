import { randomUUID } from "node:crypto";
import { APP_ORIGIN, VIEWPORTS } from "./env.mjs";

export async function registerDisposableUser({ prefix = "e2e" } = {}) {
  const suffix = randomUUID().replace(/-/g, "").slice(0, 8);
  const username = `${prefix}_${suffix}`.slice(0, 20);
  const password = "Test12345";

  const res = await fetch(`${APP_ORIGIN}/api/auth/register`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username, password }),
  });

  const text = await res.text();
  if (res.status !== 201) {
    throw new Error(`Failed to register disposable user (${res.status}): ${text}`);
  }

  const setCookies = typeof res.headers.getSetCookie === "function"
    ? res.headers.getSetCookie()
    : [res.headers.get("set-cookie") ?? ""];
  const sessionPair = setCookies
    .map((entry) => entry.split(";")[0]?.trim() ?? "")
    .find((pair) => pair.startsWith("zx_session="));

  if (!sessionPair) {
    throw new Error(`Register response missing zx_session cookie: ${JSON.stringify(setCookies)}`);
  }

  const eqIdx = sessionPair.indexOf("=");
  const cookieName = sessionPair.slice(0, eqIdx);
  const cookieValue = sessionPair.slice(eqIdx + 1);
  const payload = JSON.parse(text);

  return {
    id: payload.user?.id ?? "",
    username,
    password,
    cookieName,
    cookieValue,
    cookieHeader: `${cookieName}=${cookieValue}`,
  };
}

export async function createIsolatedContext(
  browser,
  {
    viewport = VIEWPORTS.desktop,
    user = null,
    theme = null,
    sidebarCollapsed = null,
    briefPinned = null,
    localStorageSeed = null,
    grantClipboard = false,
  } = {},
) {
  if (!viewport || viewport.width < 1024) {
    throw new Error(`Desktop-only policy violated: invalid viewport ${JSON.stringify(viewport)}`);
  }

  const context = await browser.newContext({
    viewport,
    acceptDownloads: true,
    locale: "zh-CN",
  });

  if (grantClipboard) {
    await context
      .grantPermissions(["clipboard-read", "clipboard-write"], { origin: APP_ORIGIN })
      .catch(() => undefined);
  }

  if (user) {
    await context.addCookies([
      {
        name: user.cookieName ?? "zx_session",
        value: user.cookieValue,
        domain: "localhost",
        path: "/",
      },
    ]);
  }

  if (theme || sidebarCollapsed !== null || briefPinned !== null || localStorageSeed) {
    await context.addInitScript(
      ({ themeVal, sidebarVal, briefVal, extraSeed }) => {
        try {
          if (themeVal === "light" || themeVal === "dark") {
            window.localStorage.setItem("zhaixing.creation.theme", themeVal);
          }
          if (sidebarVal !== null) {
            window.localStorage.setItem("zhaixing.workspace.sidebarCollapsed", sidebarVal ? "1" : "0");
          }
          if (briefVal !== null) {
            window.localStorage.setItem("zhaixing.creation.briefPinned.v1", briefVal ? "1" : "0");
          }
          if (extraSeed && typeof extraSeed === "object") {
            for (const [k, v] of Object.entries(extraSeed)) {
              window.localStorage.setItem(k, typeof v === "string" ? v : JSON.stringify(v));
            }
          }
        } catch {
          // Ignore storage restrictions
        }
      },
      {
        themeVal: theme,
        sidebarVal: sidebarCollapsed,
        briefVal: briefPinned,
        extraSeed: localStorageSeed,
      },
    );
  }

  return context;
}

export async function apiFetch(user, routePath, init = {}) {
  const target = routePath.startsWith("http")
    ? routePath
    : `${APP_ORIGIN}${routePath.startsWith("/") ? routePath : `/${routePath}`}`;

  const headers = new Headers(init.headers ?? {});
  if (user?.cookieHeader && !headers.has("cookie")) {
    headers.set("cookie", user.cookieHeader);
  }
  const method = (init.method ?? "GET").toUpperCase();
  if (method !== "GET" && method !== "HEAD" && !headers.has("origin")) {
    headers.set("origin", APP_ORIGIN);
  }

  return fetch(target, {
    ...init,
    method,
    headers,
    signal: init.signal ?? AbortSignal.timeout(15_000),
  });
}

export async function apiJson(user, routePath, { method = "GET", body, headers = {} } = {}) {
  const finalHeaders = { ...headers };
  let encodedBody = body;
  if (body !== undefined && !(body instanceof FormData) && typeof body !== "string") {
    finalHeaders["content-type"] = "application/json";
    encodedBody = JSON.stringify(body);
  }
  const res = await apiFetch(user, routePath, {
    method,
    headers: finalHeaders,
    body: encodedBody,
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  return { status: res.status, ok: res.ok, data, text, headers: res.headers };
}
