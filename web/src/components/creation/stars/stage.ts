import { clamp, distance, ease, type Scene, type Point } from "./drawing";
import { prepareSeal, seal } from "./seal";
import { foil, prepareFoil } from "./foil";
import { inside } from "./gestures";
import { ocean, prepareOcean } from "./ocean";
import { book, prepareBook } from "./book";

export type Anchor = { trail?: Point[] };
const collectibles = [3, 5, 7] as const;
export type EffectId = (typeof collectibles)[number] | 10;
type Render = (s: Scene) => () => void;
// Stable public IDs: retired IDs must never be reused for other scenes.
const scenes: Record<EffectId, { seconds: number; still: number }> = {
  3: { seconds: 3, still: 1.3 },
  5: { seconds: 7, still: 1.5 },
  7: { seconds: 9, still: 4.4 },
  10: { seconds: 8, still: 5.25 },
};
export function isEffect(id: number): id is EffectId {
  return Object.hasOwn(scenes, id);
}
const key = "starpick.discoveries.v1";
const badge = "starpick.book.unlocked";
const memory = new Set<number>();
let memoryBadge = false;
type Edition = Pick<Scene, "finds" | "personalized" | "complete"> & { save?: () => void };
function discoveries(id: EffectId, preview: URLSearchParams | null): Edition {
  if (preview) {
    const count = Math.floor(Number(preview.get("found")) || 0);
    const finds = collectibles.slice(0, clamp(count, 0, collectibles.length));
    return { finds, personalized: finds.length >= 2, complete: finds.length === collectibles.length };
  }
  let saved: unknown;
  try {
    saved = JSON.parse(localStorage.getItem(key) || "[]");
  } catch {}
  const ids = Array.isArray(saved)
    ? new Set<number>(saved.filter((n) => Number.isInteger(n) && n >= 1 && n <= 10))
    : new Set(memory);
  // Read previous entitlement before adding today's discovery. The book never counts.
  let personalized = ids.size - Number(ids.has(10)) >= 6;
  try {
    personalized ||= localStorage.getItem(badge) === "1";
  } catch {
    personalized ||= memoryBadge;
  }
  for (const n of ids) if (!isEffect(n)) ids.delete(n);
  ids.add(id);
  const finds = collectibles.filter((n) => ids.has(n));
  personalized ||= finds.length >= 2;
  return {
    finds, personalized, complete: finds.length === collectibles.length,
    save() {
      try {
        if (personalized) localStorage.setItem(badge, "1");
        localStorage.setItem(key, JSON.stringify([...ids]));
      } catch {
        ids.forEach((n) => memory.add(n));
        memoryBadge = personalized;
      }
    },
  };
}

const illustrations = {
  3: [prepareSeal, seal],
  5: [prepareFoil, foil],
  7: [prepareOcean, ocean],
} as const;

// Resolve only the art used by this edition. Starting the clock and committing
// the discovery both wait until decode has succeeded and the gesture is still live.
export async function prepareScene(id: EffectId, debug: boolean) {
  // Drawing another star on a book preview reuses its simulated collection.
  const params = process.env.NODE_ENV === "development" ? new URLSearchParams(location.search) : null;
  const preview = debug || (id === 10 && params?.get("stars") === "10") ? params : null;
  const edition = discoveries(id, preview);
  let render: Render;
  if (id === 10) {
    // Every hand-drawn star reaches the whale. Only an explicit atlas preview stops early.
    const atlasOnly = debug && preview?.has("found") && !edition.complete;
    const art = await prepareBook(!atlasOnly);
    if (!art) return null;
    render = (s) => book(s, art);
  } else {
    const [load, paint] = illustrations[id];
    const art = await load();
    if (!art) return null;
    render = (s) => paint(s, art);
  }
  return { edition, render };
}

export function play(
  id: EffectId,
  anchor: Anchor & { box: DOMRect; element?: HTMLElement },
  mouse: Point,
  length: number,
  done: () => void,
  debug: boolean,
  { edition, render }: { edition: Edition; render: Render },
) {
  const spec = scenes[id];
  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  canvas.dataset.starEffect = String(id);
  // The page curl belongs to the scrollable manuscript, never the conversation or the action bar.
  const box = anchor.box;
  const side = Math.min(box.width, box.height, 560);
  let bounds = new DOMRect(0, 0, innerWidth, innerHeight);
  if (id === 3) bounds = new DOMRect(0, 0, box.width, 66);
  if (id === 7) bounds = new DOMRect(box.right - side, box.bottom - side, side, side);
  if (id === 5) bounds = new DOMRect(box.left - 10, box.top + box.height / 2 - 24, 104, 48);
  const { width: w, height: h } = bounds;
  canvas.style.cssText = "position:fixed;pointer-events:none;z-index:2147483600";
  if (id === 10) canvas.style.pointerEvents = "auto";
  canvas.style.left = bounds.x + "px";
  canvas.style.top = bounds.y + "px";
  canvas.style.width = w + "px";
  canvas.style.height = h + "px";
  const lite = navigator.hardwareConcurrency <= 4;
  const scale = id === 5 ? devicePixelRatio : Math.min(devicePixelRatio, lite ? 1 : 2, Math.sqrt(3200000 / (w * h)));
  canvas.width = Math.ceil(w * scale);
  canvas.height = Math.ceil(h * scale);
  const c = canvas.getContext("2d");
  if (!c) {
    queueMicrotask(done);
    return;
  }
  if (id !== 3) document.body.append(canvas);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let raf = 0,
    timeout = 0,
    ended = false;
  function finish() {
    if (ended) return;
    ended = true;
    cancelAnimationFrame(raf);
    clearTimeout(timeout);
    scene.cleanup?.();
    canvas.remove();
    done();
  }
  const scene: Scene = {
    c,
    w,
    h,
    box,
    element: anchor.element,
    mouse,
    trail: anchor.trail ?? [],
    length,
    finds: edition.finds,
    personalized: edition.personalized,
    complete: edition.complete,
    t: 0,
    dt: 0,
    alpha: 1,
    reduced,
    dark: document.documentElement.dataset.creationMode === "dark",
  };
  if (id === 10) canvas.dataset.edition = scene.complete ? "sculpture" : scene.personalized ? "personal" : "base";
  const start = performance.now(),
    lastMouse = { ...mouse };
  let last = start - 16,
    moved = start,
    until = spec.seconds;
  let draw: () => void;
  try {
    draw = render(scene);
    edition.save?.();
  } catch (error) {
    finish();
    throw error;
  }
  function frame(now: number) {
    if (ended || !c) return;
    if (lite && now - last < 31 && !reduced) {
      raf = requestAnimationFrame(frame);
      return;
    }
    const elapsed = Math.max(0, (now - start) / 1000);
    if (id === 5 && inside(mouse, box, 12) && distance(mouse, lastMouse) > 1) {
      moved = now;
      Object.assign(lastMouse, mouse);
    }
    if (!reduced) {
      if (id === 5 && elapsed >= (debug ? 2.5 : 1.6) && now - moved > 250) until = Math.min(until, elapsed + 0.6);
      if (elapsed >= until || (anchor.element && !anchor.element.isConnected)) {
        finish();
        return;
      }
    }
    scene.dt = clamp((now - last) / 1000, 0.001, 0.05);
    last = now;
    scene.t = reduced ? spec.still : elapsed;
    // The paper physically covers the water on exit. An opacity fade would show text through it.
    if (!reduced && id === 5) {
      scene.alpha = ease(elapsed / 0.22) * ease((until - elapsed) / 0.6);
    }
    c.save();
    c.scale(canvas.width / w, canvas.height / h);
    c.clearRect(0, 0, w, h);
    c.globalAlpha = scene.alpha;
    try {
      draw();
    } catch (error) {
      finish();
      throw error;
    } finally {
      c.restore();
    }
    if (reduced) timeout = window.setTimeout(finish, 1400);
    else raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);
  return finish;
}
