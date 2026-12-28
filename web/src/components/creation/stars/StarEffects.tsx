"use client";

import { useEffect, useRef } from "react";
import { center, distance } from "./drawing";
import { inside, pentagram, rubMotion, type Sample } from "./gestures";
import { glint } from "./foil";
import { prepareSeal } from "./seal";
import { prepareOcean } from "./ocean";
import { play, isEffect, prepareScene, type EffectId, type Anchor } from "./stage";

type Status = { draftId: string; saved: boolean; assistantBusy: boolean; blocked: boolean; length: number };
const inputSelector = 'textarea,input,select,[contenteditable="true"]';
const find = (selector: string) => document.querySelector<HTMLElement>(selector);
const paper = () => find("#creation-panel-2");
const title = () => find("[data-star-title]");
const targetFor = {
  3: () => find("#creation-panel-2 footer [data-star-seal]"),
  5: title,
  7: () => find("#creation-panel-2 [data-star-sheet]"),
};
const sealKey = (id: string) => "starpick.seal." + id;

function install(initial: Status) {
  let status = initial;
  const controller = new AbortController();
  const { signal } = controller;
  const preview = process.env.NODE_ENV === "development" ? new URLSearchParams(location.search) : null;
  const mouse = { x: innerWidth / 2, y: innerHeight / 2 };
  const cooldown = new Map<number, number>();
  let path: Sample[] = [],
    lastEdit = -Infinity,
    lastCross = -Infinity;
  let stop: (() => void) | undefined,
    reflection: Animation | undefined,
    sealTimer = 0;
  let stamped = false,
    pending = false,
    active = 0;
  let previousLength = Array.from(
    (document.querySelector<HTMLTextAreaElement>("[data-star-body]")?.value ?? "").replace(/\s/g, ""),
  ).length;
  const now = () => performance.now();
  function blocked() {
    const focused = document.activeElement;
    if (
      (focused instanceof HTMLTextAreaElement || focused instanceof HTMLInputElement) &&
      focused.selectionStart !== focused.selectionEnd
    )
      return true;
    return (
      document.hidden ||
      status.blocked ||
      status.assistantBusy ||
      now() - lastEdit < 700 ||
      Boolean(find('[aria-modal="true"],dialog[open],[role="menu"]')) ||
      window.getSelection()?.isCollapsed === false
    );
  }
  function clearGesture() {
    path = [];
    reflection?.cancel();
    reflection = undefined;
  }
  function reset() {
    clearGesture();
    stop?.();
  }
  function trigger(id: EffectId, anchor: Anchor = {}, debug = false) {
    if (!debug && (stop || blocked() || now() < (cooldown.get(id) ?? 0))) return false;
    if (debug) reset();
    if (id === 3 && (!status.saved || status.blocked)) return false;
    if (id === 3 && !debug) {
      try {
        if (localStorage.getItem(sealKey(status.draftId))) return false;
      } catch {}
    }
    const element = id === 10 ? undefined : targetFor[id]() ?? undefined;
    if (!element && id !== 10) return false;
    const box = element?.getBoundingClientRect() ?? new DOMRect(0, 0, innerWidth, innerHeight);
    if ((!debug || id === 7) && (!box.width || !box.height)) return false;
    clearGesture();
    if (!debug && id !== 3) cooldown.set(id, now() + 3000);
    active = id;
    const done = () => {
      stop = undefined;
      active = 0;
    };
    // A cancelled decode must not consume the one-time impression.
    let cancelled = false;
    stop = () => {
      cancelled = true;
      done();
    };
    void prepareScene(id, debug).then((prepared) => {
      if (cancelled) return;
      const bounds = element?.getBoundingClientRect() ?? box;
      if (!prepared || !bounds.width || !bounds.height || (!debug && blocked())) return done();
      if (id === 3 && (!status.saved || status.blocked || (!debug && !pending))) return done();
      stop = play(id, { ...anchor, box: bounds, element }, mouse, status.length, done, debug, prepared);
      if (stop && id === 3 && !debug) {
        pending = false;
        stamped = true;
        try {
          localStorage.setItem(sealKey(status.draftId), "1");
        } catch {}
      }
    });
    return true;
  }

  function onMove(e: PointerEvent) {
    mouse.x = e.clientX;
    mouse.y = e.clientY;
    if (stop || e.buttons || e.pointerType === "touch" || e.altKey || e.ctrlKey || e.metaKey) return;
    const t = now(),
      target = e.target as Element;
    if (blocked() || target.closest(inputSelector)) {
      clearGesture();
      return;
    }
    const last = path.at(-1);
    if (!last || distance(last, mouse) > 3) path.push({ ...mouse, time: t });
    while (path.length > 220 || path[0]?.time < t - 3200) path.shift();
    const short = path.filter((p) => p.time >= t - 1500);
    if (short.length >= 3) {
      const label = title();
      const header = label?.getBoundingClientRect();
      if (label && header && inside(mouse, header, 6) && t >= (cooldown.get(5) ?? 0)) {
        const { turns, reversal } = rubMotion(short, header, header.width * 0.54);
        if (turns >= 3 && trigger(5)) return;
        if (reversal && !reflection) reflection = glint(label, reversal);
        if (!reversal && reflection?.playState === "finished") reflection = undefined;
      } else {
        reflection?.cancel();
        reflection = undefined;
      }
      const sheet = paper()?.getBoundingClientRect();
      if (sheet) {
        const corner = new DOMRect(sheet.right - 75, sheet.bottom - 78, 75, 78);
        if (inside(mouse, corner)) {
          const { turns } = rubMotion(short, corner, 23);
          if (turns >= 3 && trigger(7)) return;
          if (turns >= 2) void prepareOcean();
        }
      }
    }
    if (path.length >= 6 && target.closest("main") && !target.closest("button,a,[role=separator]")) {
      const trail = pentagram(path);
      if (trail) trigger(10, { trail });
    }
  }
  const options = { passive: true, capture: true, signal };
  window.addEventListener("pointermove", onMove, options);
  window.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Escape" && active === 10) {
        e.stopPropagation();
        e.preventDefault();
      }
      reset();
    },
    { capture: true, signal },
  );
  window.addEventListener("pointerdown", (event) => {
    if (active === 10 && event.target instanceof HTMLCanvasElement && event.target.dataset.starEffect === "10") {
      event.preventDefault();
      event.stopPropagation();
    }
    reset();
  }, { capture: true, signal });
  window.addEventListener(
    "input",
    (e) => {
      reset();
      lastEdit = now();
      if (e.target instanceof HTMLTextAreaElement && e.target.matches("[data-star-body]")) {
        const n = Array.from(e.target.value.replace(/\s/g, "")).length;
        if (n > 800 && previousLength <= 800) pending = true;
        if (n <= 800) pending = false;
        previousLength = n;
        lastCross = now();
        window.clearTimeout(sealTimer);
      }
    },
    options,
  );
  for (const type of [
    "wheel",
    "dragstart",
    "dragover",
    "blur",
    "pagehide",
    "compositionstart",
    "touchstart",
    "pointercancel",
  ]) {
    window.addEventListener(type, reset, { signal, passive: true });
  }
  document.addEventListener("visibilitychange", reset, { signal });

  document.documentElement.addEventListener("pointerleave", reset, { signal });
  window.addEventListener("resize", reset, { signal });
  if (preview) {
    window.addEventListener(
      "starpick:preview",
      (e) => {
        const id = Number((e as CustomEvent).detail);
        if (isEffect(id)) trigger(id, {}, true);
      },
      { signal },
    );
    const id = Number(preview.get("stars"));
    if (isEffect(id)) {
      const timer = window.setTimeout(() => {
        const target = id === 5 ? title() : null;
        if (target) Object.assign(mouse, center(target.getBoundingClientRect()));
        trigger(id, {}, true);
      }, 1300);
      signal.addEventListener("abort", () => clearTimeout(timer));
    }
  }
  return {
    update(next: Status) {
      status = next;
      if (next.assistantBusy || next.blocked || (active === 3 && !next.saved)) reset();
      if (next.saved && pending && !stamped && !next.blocked) {
        void prepareSeal();
        window.clearTimeout(sealTimer);
        sealTimer = window.setTimeout(
          () => {
            if (status.saved && pending) trigger(3);
          },
          Math.max(80, 1500 - (now() - lastCross)),
        );
      }
    },
    dispose() {
      controller.abort();
      reset();
      clearTimeout(sealTimer);
    },
  };
}

export function StarEffects(props: Status) {
  const initial = useRef(props);
  const controller = useRef<ReturnType<typeof install> | null>(null);
  useEffect(() => {
    const runtime = install(initial.current);
    controller.current = runtime;
    return () => runtime.dispose();
  }, []);
  useEffect(() => {
    controller.current?.update(props);
  }, [props]);
  return null;
}
