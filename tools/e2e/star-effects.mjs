import { chromium } from "playwright-core";
import { APP_ORIGIN, CHROME_PATH } from "./lib/env.mjs";
import { createIsolatedContext, registerDisposableUser } from "./lib/auth.mjs";
import { tmpdir } from "node:os";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import assert from "node:assert/strict";

const browser = await chromium.launch({ executablePath: CHROME_PATH, headless: true });
try {
  const user = await registerDisposableUser();
  const context = await createIsolatedContext(browser, { user });
  const page = await context.newPage();
  const errors = [];
  const bookRequests = new Set();
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith("/star-effects/book-")) bookRequests.add(path);
  });
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.error(e.message);
  });
  const active = [3, 5, 7, 10];
  const retired = [1, 2, 4, 6, 8, 9];
  const logoSelector = 'button[aria-label="播放摘星动画"]';
  const themeSelector = 'aside button[aria-label^="切换到"]';
  await page.goto(APP_ORIGIN + "/workspace/create");
  const shot = (name) => page.screenshot({ path: join(tmpdir(), "sp-" + name + ".png"), animations: "allow" });
  await page.locator(logoSelector).waitFor();
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(3300);
  if (process.argv.includes("shots")) await shot("after");
  assert.equal(await page.locator("canvas[data-star-effect]").count(), 0);
  const scene = page.locator("canvas[data-star-effect]");
  // Compare the composited text, artwork and canvas with the same region of the full design.
  async function checkFrame(id, clip, left, top, parts) {
    const shot = await page.screenshot({ clip, scale: "css" });
    const source = await readFile(new URL(`../../docs/star-concepts/frames/${id}.png`, import.meta.url));
    const errors = await page.evaluate(async ([actual, original, { width, height }, left, top, parts]) => {
      const ctx = new OffscreenCanvas(width, height).getContext("2d", { willReadFrequently: true });
      async function pixels(png, x, y) {
        const image = new Image();
        image.src = "data:image/png;base64," + png;
        await image.decode();
        ctx.drawImage(image, -x, -y);
        return ctx.getImageData(0, 0, width, height).data;
      }
      const a = await pixels(actual, 0, 0);
      const b = await pixels(original, left, top);
      function error(x0, y0, x1, y1) {
        let sum = 0;
        for (let y = y0; y < y1; y++) {
          for (let x = x0; x < x1; x++) {
            const i = (width * y + x) * 4;
            for (let k = i; k < i + 3; k++) sum += Math.abs(a[k] - b[k]);
          }
        }
        return sum / ((x1 - x0) * (y1 - y0) * 3);
      }
      return Object.fromEntries(Object.entries(parts).map(([name, rect]) => [name, error(...rect)]));
    }, [shot.toString("base64"), source.toString("base64"), clip, left, top, parts]);
    for (const [part, error] of Object.entries(errors))
      assert.ok(error < 12, `${id} ${part} differs from the reference artwork by ${error.toFixed(2)} per channel`);
    console.log(id, "artwork mean channel errors", errors);
  }
  async function checkSealArt() {
    const row = "#creation-panel-2 footer [data-star-seal]";
    assert.equal(await scene.getAttribute("data-phase"), "imprint");
    const saved = await box(row + " [data-star-save]");
    const count = await box(row + " [data-star-count]");
    const art = await box(row + " [data-seal-art] img");
    assert.equal((await page.locator(row + " [data-star-save]").innerText()).trim(), "已保存");
    assert.match(await page.locator(row + " [data-star-count]").innerText(), /810\s*字/);
    assert.ok(saved.x + saved.width <= art.x && art.x + art.width <= count.x, "03 obscures the status or word count");
    assert.ok(Math.abs(saved.cy - count.cy) < 1 && Math.abs(art.cy - saved.cy) < 4, "03 leaves the save row");
    const cx = Math.round(paper.cx), cy = Math.round(saved.cy);
    assert.ok(Math.abs(art.cx - cx) <= 1 && Math.abs(art.width - 100) <= 1, "03 seal size or alignment changed");
    await checkFrame("03", { x: cx - 50, y: cy - 33, width: 100, height: 66 }, 1228, 787, {
      relief: [25, 8, 75, 58],
      star: [32, 15, 68, 51],
    });
  }
  async function checkFoilArt() {
    const clip = { x: Math.round(title.x) - 10, y: Math.round(title.cy) - 24, width: 104, height: 48 };
    assert.equal(await scene.getAttribute("data-phase"), "foil");
    const area = await scene.boundingBox();
    const controls = await box('#creation-panel-2 [aria-label="画布视图"]');
    const sheet = await box("#creation-panel-2 [data-star-sheet]");
    assert.ok(area.x >= paper.x && area.x + area.width <= controls.x, "05 overlaps the conversation or controls");
    assert.ok(area.y >= 0 && area.y + area.height <= sheet.y, "05 extends beyond the header");
    await checkFrame("05", clip, 1116, 0, {
      title: [10, 17, 76, 33],
      star: [77, 6, 92, 20],
      arc: [20, 35, 65, 43],
      drop: [65, 37, 74, 46],
      bead: [75, 39, 81, 45],
    });
  }
  async function checkBookArt(phase, original) {
    const source = new URL("../../docs/star-concepts/art/" + original + ".png", import.meta.url);
    const runtime = new URL("../../web/public/star-effects/book-" + phase + ".png", import.meta.url);
    assert.ok((await readFile(source)).equals(await readFile(runtime)), "10 source mismatch " + phase);
    const frame = page.locator(`canvas[data-star-effect="10"][data-phase="${phase}"]`);
    await frame.waitFor({ timeout: 6000 });
    if (phase === "cover") await page.waitForTimeout(900);
    const error = await frame.evaluate(async (canvas, phase) => {
      const { width, height } = canvas;
      const cw = 480, ch = 300;
      const ctx = new OffscreenCanvas(cw, ch).getContext("2d", { willReadFrequently: true });
      const scale = Math.min(width / 1586, height / 992);
      const w = 1586 * scale, h = 992 * scale;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(canvas, (width - w) / 2, (height - h) / 2, w, h, 0, 0, cw, ch);
      const actual = ctx.getImageData(0, 0, cw, ch).data;
      const image = new Image();
      image.src = "/star-effects/book-" + phase + ".png";
      await image.decode();
      ctx.drawImage(image, 0, 0, cw, ch);
      const expected = ctx.getImageData(0, 0, cw, ch).data;
      let sum = 0;
      for (let i = 0; i < expected.length; i++) sum += Math.abs(expected[i] - actual[i]);
      return sum / expected.length;
    }, phase);
    assert.ok(error < 4, `10 ${phase} deviates from original art by ${error.toFixed(2)} per channel`);
    console.log("10 artwork mean channel error", phase, error.toFixed(2));
    if (process.argv.includes("shots")) await shot(phase === "sculpture" ? 10 : "10-" + phase);
  }
  async function checkWhaleArt() {
    const { spill, fold, head, tail } = await scene.evaluate(async (canvas) => {
      const art = new Image();
      art.src = "/star-effects/paper-whale.png";
      await art.decode();
      const sheet = document.querySelector("#creation-panel-2 [data-star-sheet]").getBoundingClientRect();
      const footer = document.querySelector("#creation-panel-2 footer").getBoundingClientRect();
      const area = canvas.getBoundingClientRect();
      // Compare in screen coordinates so a full-viewport canvas and a local one work at any DPR.
      const width = Math.ceil(innerWidth / 4);
      const height = Math.ceil(innerHeight / 4);
      const ctx = new OffscreenCanvas(width, height).getContext("2d", { willReadFrequently: true });
      ctx.imageSmoothingQuality = "high";
      ctx.scale(0.25, 0.25);
      ctx.globalAlpha = Number(getComputedStyle(canvas).opacity);
      ctx.drawImage(canvas, area.x, area.y, area.width, area.height);
      const actual = ctx.getImageData(0, 0, width, height).data;
      const size = Math.min(sheet.width, sheet.height, 560);
      const left = sheet.right - size;
      const top = sheet.bottom - size;
      ctx.globalAlpha = 1;
      ctx.drawImage(art, left, top, size, size);
      const expected = ctx.getImageData(0, 0, width, height).data;
      let spill = 0;
      for (let i = 0; i < width * height; i++) {
        const x = (i % width) * 4;
        const y = Math.floor(i / width) * 4;
        if ((x + 8 <= sheet.left || y >= footer.top + 4) && actual[i * 4 + 3] > 2) spill++;
      }
      // Check the fold and both ends of the whale separately, composited over white paper.
      function error(x0, y0, x1, y1) {
        let sum = 0;
        let samples = 0;
        for (let y = Math.ceil((top + size * y0) / 4); y < (top + size * y1) / 4; y++) {
          for (let x = Math.ceil((left + size * x0) / 4); x < (left + size * x1) / 4; x++) {
            const i = (y * width + x) * 4;
            const alpha = actual[i + 3] / 255;
            for (let k = i; k < i + 3; k++) sum += Math.abs(actual[k] * alpha + 255 * (1 - alpha) - expected[k]);
            samples += 3;
          }
        }
        return sum / samples;
      }
      return {
        spill,
        fold: error(0.36, 0.25, 0.69, 0.51),
        head: error(0.31, 0.55, 0.52, 0.72),
        tail: error(0.71, 0.58, 0.9, 0.73),
      };
    });
    assert.equal(spill, 0, "07 must keep the conversation and footer clear");
    for (const [part, error] of Object.entries({ fold, head, tail }))
      assert.ok(error < 10, `07 ${part} differs from the reference artwork (mean channel error ${error.toFixed(1)})`);
    console.log("07 artwork mean channel errors", { fold, head, tail });
  }
  async function check(id, delay = 450) {
    await page.locator(`canvas[data-star-effect="${id}"]`).waitFor({ timeout: 3600 });
    await page.waitForTimeout(delay);
    if (id === 3) await checkSealArt();
    if (id === 5) await checkFoilArt();
    if (id === 7) await checkWhaleArt();
    if (id === 10) await checkBookArt("sculpture", "10");
    if (process.argv.includes("shots")) await shot(id);
    await page.keyboard.press("Escape");
    await scene.waitFor({ state: "detached", timeout: 500 });
    console.log("pass", id);
  }
  const move = (x, y, steps = 1) => page.mouse.move(x, y, { steps });
  const drawStar = async () => {
    const x = page.viewportSize().width / 2 - 20;
    for (let i = 0; i <= 5; i++)
      await move(x + 104 * Math.sin(i * Math.PI * 0.8), 155 - 104 * Math.cos(i * Math.PI * 0.8), i ? 14 : 1);
  };
  const box = async (selector) => {
    const b = await page.locator(selector).first().boundingBox();
    assert.ok(b, selector);
    return { ...b, cx: b.x + b.width / 2, cy: b.y + b.height / 2 };
  };
  const logo = await box(logoSelector);
  const title = await box("[data-star-title]");
  const paper = await box("#creation-panel-2");
  const separator = await box("main [role=separator]");
  const theme = await box(themeSelector);
  const brand = await box("[data-star-brand]");

  const debug = async (id) =>
    page.evaluate((id) => window.dispatchEvent(new CustomEvent("starpick:preview", { detail: id })), id);
  const exercise = async (fn) => {
    try {
      await fn();
    } catch (e) {
      errors.push(e.message);
      console.error(e.message);
      await page.keyboard.press("Escape");
    }
  };

  await exercise(async () => {
    await move(logo.cx, logo.cy);
    await page.waitForTimeout(2810);
    for (const id of retired) {
      await debug(id);
      assert.equal(await scene.count(), 0, "retired preview " + id);
    }
  });

  await exercise(async () => {
    for (let i = 0; i <= 42; i++) {
      const a = (i / 42) * Math.PI * 2;
      await move(logo.cx + Math.cos(a) * 69, logo.cy + Math.sin(a) * 69);
    }
    await move(logo.cx + 140, logo.cy + 90, 7);
    assert.equal(await scene.count(), 0, "retired orbit");
  });
  await exercise(async () => {
    for (let i = 0; i < 4; i++) await move(title.x + 4 + (i % 2) * (title.width - 8), title.cy, 6);
    await check(5, 750);
  });
  await exercise(async () => {
    for (let i = 0; i < 4; i++) await move(separator.cx + 70 * (i % 2 ? 1 : -1), 450, 7);
    assert.equal(await scene.count(), 0, "retired harp");
  });
  await exercise(async () => {
    for (let i = 0; i < 4; i++)
      await move(paper.x + paper.width - 10 - (i % 2) * 51, paper.y + paper.height - 59, 6);
    await move(paper.cx, paper.cy, 12);
    await check(7, 4110);
  });
  await exercise(async () => {
    await move(theme.cx, theme.cy);
    await page.waitForTimeout(2160);
    await move(brand.cx, brand.cy, 15);
    await page.waitForTimeout(1200);
    assert.equal(await scene.count(), 0, "retired eclipse");
  });
  await exercise(async () => {
    await page.setViewportSize({ width: 1080, height: 1080 });
    await page.waitForTimeout(2300);
    assert.equal(await scene.count(), 0, "retired studio");
    console.log("retired previews & gestures inactive");
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(380);
  await exercise(async () => {
    assert.equal(bookRequests.size, 0, "10 waits for a book gesture before loading its plates");
    await drawStar();
    await check(10, 0);
    assert.deepEqual([...bookRequests].sort(), [
      "/star-effects/book-atlas.png", "/star-effects/book-cover.png", "/star-effects/book-sculpture.png",
    ]);
    await move(700, 206);
    await page.waitForTimeout(500);
    if (process.argv.includes("shots")) await shot("restored");
  });
  await exercise(async () => {
    await page.locator("[data-star-body]").fill("一颗星".repeat(270));
    await check(3, 1300);
    assert.equal((await page.locator("[data-star-body]").inputValue()).length, 810);
  });
  await exercise(async () => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await debug(7);
    await scene.waitFor({ timeout: 1500 });
    assert.equal(
      await page.evaluate(() => document.querySelector("canvas[data-star-effect]").getAttribute("aria-hidden")),
      "true",
    );
    await scene.waitFor({ state: "detached", timeout: 2400 });
    await page.emulateMedia({ reducedMotion: "no-preference" });
  });
  const ids = await page.evaluate(() => JSON.parse(localStorage.getItem("starpick.discoveries.v1")));
  assert.deepEqual(
    ids.sort((a, b) => a - b),
    active,
  );
  await page.goto(APP_ORIGIN + "/workspace/create?stars=9");
  await page.locator(logoSelector).waitFor();
  await page.waitForTimeout(1700);
  assert.equal(await scene.count(), 0);
  const before = await page.evaluate(() => localStorage.getItem("starpick.discoveries.v1"));
  for (const found of [0, 1, 2, 3, 8]) {
    await page.evaluate((n) => history.replaceState(null, "", "?found=" + n), found);
    await debug(10);
    assert.equal(
      await scene.getAttribute("data-edition"),
      found >= 3 ? "sculpture" : found >= 2 ? "personal" : "base",
    );
    await page.keyboard.press("Escape");
  }
  assert.equal(await page.evaluate(() => localStorage.getItem("starpick.discoveries.v1")), before);
  for (const [ids, expected, unlocked = false] of [
    [[1, 2, 4, 6, 8, 9, 10], "personal"],
    [[3, 10], "personal", true],
    [[1, 2, 2, 4, 6, 8, 10], "base"],
    [[3, 3, 10], "base"],
    [[5, 7, 10], "personal"],
    [[3, 5, 7], "sculpture"],
    [[1, 2, 3, 4, 5, 6, 7, 8, 9, 10], "sculpture"],
    [[], "base"],
  ]) {
    await page.evaluate(
      ({ ids, unlocked }) => {
        localStorage.setItem("starpick.discoveries.v1", JSON.stringify(ids));
        if (unlocked) localStorage.setItem("starpick.book.unlocked", "1");
        else localStorage.removeItem("starpick.book.unlocked");
      },
      { ids, unlocked },
    );
    await page.goto(APP_ORIGIN + "/workspace/create");
    await page.reload();
    await page.locator(logoSelector).waitFor();
    await drawStar();
    await scene.waitFor({ timeout: 2100 });
    assert.equal(await scene.getAttribute("data-edition"), expected);
    assert.deepEqual(
      await page.evaluate(() => JSON.parse(localStorage.getItem("starpick.discoveries.v1"))),
      active.filter((n) => n === 10 || ids.includes(n)),
    );
    if (!ids.length) {
      await checkBookArt("sculpture", "10");
      assert.equal(await page.evaluate(() => localStorage.getItem("starpick.book.unlocked")), null);
    }
    await page.keyboard.press("Escape");
    console.log("migrated", ids.length, expected);
  }
  const progress = () => page.evaluate(() => localStorage.getItem("starpick.discoveries.v1"));
  await page.evaluate(() => localStorage.removeItem("starpick.discoveries.v1"));
  const beforePreview = await progress();
  await page.goto(APP_ORIGIN + "/workspace/create?stars=10&found=3");
  await checkBookArt("cover", "10-cover");
  await checkBookArt("atlas", "10-atlas");
  await checkBookArt("sculpture", "10");
  await scene.waitFor({ state: "detached", timeout: 5400 });
  assert.equal(await progress(), beforePreview);
  // Replay by hand on the same preview URL with an empty real collection.
  await page.setViewportSize({ width: 1143, height: 769 });
  await page.waitForTimeout(380);
  await drawStar();
  await checkBookArt("sculpture", "10");
  assert.equal(await scene.getAttribute("data-edition"), "sculpture");
  assert.equal(await progress(), beforePreview);
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(APP_ORIGIN + "/workspace/create");
  await page.locator(logoSelector).waitFor();
  assert.equal(await scene.count(), 0);
  await page.mouse.move(660, 220);
  await page.mouse.down();
  await page.mouse.move(960, 230, { steps: 18 });
  assert.equal(await scene.count(), 0);
  await page.mouse.up();
  // The ordinary UI must be fully usable again after an interrupted scene.
  const geometry = () =>
    page.evaluate(() => {
      const els = Array.from(
        document.querySelectorAll(
          "aside:has([data-star-brand]),main [id^=creation-panel-],[data-star-composer],[data-star-title],[data-star-body]",
        ),
      );
      return els.map((el) => {
        const b = el.getBoundingClientRect();
        return [
          b.x,
          b.y,
          b.width,
          b.height,
          el.scrollTop,
          el.getAttribute("style"),
          getComputedStyle(el).transform,
        ];
      });
    });
  await page.mouse.move(684, 173);
  const body = page.locator("[data-star-body]");
  await body.focus();
  await body.evaluate((el) => {
    el.setSelectionRange(23, 35);
    el.scrollTop = 12;
  });
  await page.waitForTimeout(500);
  for (const mode of ["dark", "light"]) {
    if ((await page.locator("html").getAttribute("data-creation-mode")) !== mode) {
      await page.locator(themeSelector).click();
      await body.focus();
      await body.evaluate((el) => el.setSelectionRange(23, 35));
      await page.waitForTimeout(500);
    }
    const initial = await geometry();
    for (const id of active) {
      await debug(id);
      await page.waitForTimeout(id === 10 ? 1250 : 360);
      assert.equal(await scene.count(), 1);
      await page.keyboard.press("Escape");
      await page.waitForTimeout(200);
      assert.equal(await scene.count(), 0);
      assert.deepEqual(await geometry(), initial);
      assert.deepEqual(
        await body.evaluate((el) => [
          el === document.activeElement,
          el.selectionStart,
          el.selectionEnd,
          el.value.length,
        ]),
        [true, 23, 35, 810],
      );
    }
    console.log("restored", mode);
  }
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.evaluate(() => history.replaceState(null, "", "?found=3"));
  for (const id of active) {
    await debug(id);
    await scene.waitFor({ timeout: 2400 });
    await page.waitForTimeout(150);
    if (id === 10) assert.equal(await scene.getAttribute("data-phase"), "sculpture");
    const frozen = () => page.evaluate(() => document.querySelector("canvas[data-star-effect]").toDataURL());
    const first = await frozen();
    await page.waitForTimeout(96);
    assert.ok(first === (await frozen()));
    await page.keyboard.press("Escape");
  }
  await page.evaluate(() => history.replaceState(null, "", "?found=2"));
  await debug(10);
  await page.locator('canvas[data-star-effect="10"][data-phase="atlas"]').waitFor({ timeout: 2400 });
  const currentTheme = () => page.locator("html").getAttribute("data-creation-mode");
  const oldTheme = await currentTheme();
  const toggle = await box(themeSelector);
  await page.mouse.click(toggle.cx, toggle.cy);
  await scene.waitFor({ state: "detached", timeout: 500 });
  assert.equal(await currentTheme(), oldTheme, "a dismissal click must not toggle the theme underneath");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  console.log("all reduced-motion scenes static");
  await debug(7);
  await page.mouse.wheel(0, 20);
  await scene.waitFor({ state: "detached", timeout: 500 });
  await debug(10);
  await page.keyboard.type("A");
  assert.equal(await scene.count(), 0);
  await debug(7);
  await page.goto(APP_ORIGIN + "/workspace/topics");
  assert.equal(await scene.count(), 0);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
