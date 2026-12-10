import { access } from "node:fs/promises";
import path from "node:path";

export const APP_ORIGIN = process.env.APP_ORIGIN ?? "http://localhost:3000";
export const API_ORIGIN = process.env.CREATION_API_ORIGIN ?? "http://127.0.0.1:3002";
export const PI_ORIGIN = process.env.PI_RUNNER_ORIGIN ?? "http://127.0.0.1:3013";
export const CHROME_PATH =
  process.env.CHROME_PATH ?? "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";

export const VIEWPORTS = Object.freeze({
  desktop: Object.freeze({ width: 1440, height: 900 }),
  compact: Object.freeze({ width: 1280, height: 800 }),
});

export const ARTIFACTS_DIR = path.resolve(process.cwd(), ".creation-pi", "e2e");

export async function probeHttp(url, { timeoutMs = 4000, headers = {} } = {}) {
  try {
    const res = await fetch(url, {
      method: "GET",
      headers,
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await res.text().catch(() => "");
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { reachable: true, status: res.status, ok: res.ok, json, text: text.slice(0, 300) };
  } catch (err) {
    return {
      reachable: false,
      status: 0,
      ok: false,
      json: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function checkServicesHealth() {
  const [web, api, pi] = await Promise.all([
    probeHttp(`${APP_ORIGIN}/login`),
    probeHttp(`${API_ORIGIN}/health/ready`),
    probeHttp(`${PI_ORIGIN}/health`),
  ]);

  let chromeExists = false;
  try {
    await access(CHROME_PATH);
    chromeExists = true;
  } catch {
    chromeExists = false;
  }

  return {
    chromeExists,
    chromePath: CHROME_PATH,
    web: { ...web, healthy: web.reachable && web.status === 200 },
    api: { ...api, healthy: api.reachable && api.status === 200 && api.json?.ok === true },
    pi: { ...pi, healthy: pi.reachable && pi.status === 200 && pi.json?.ok === true },
  };
}
