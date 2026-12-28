import { clamp, ease, illustration, type Scene } from "./drawing";
import { inside } from "./gestures";

export const prepareFoil = illustration("/star-effects/foil.svg");
const preparePrint = illustration("/star-effects/foil-print.png");

// First reversal only. A short reflection gives feedback before the third pass
// without starting a scene or recording a discovery.
export function glint(title: HTMLElement, direction: number) {
  const ink = title.querySelector("b");
  if (!ink || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  void prepareFoil();
  if (document.documentElement.dataset.creationMode !== "dark") void preparePrint();
  const stops = ["-26px", "78px"];
  if (direction < 0) stops.reverse();
  return ink.animate(stops.map((position) => ({
    color: "transparent",
    backgroundImage: "linear-gradient(112deg, transparent 12%, #1da3bc 40%, #ffe1a6 58%, transparent 88%), linear-gradient(var(--ink), var(--ink))",
    backgroundSize: "24px 100%, 100% 100%",
    backgroundPosition: position + " 0, 0 0",
    backgroundRepeat: "no-repeat",
  })), { duration: 280, easing: "ease-out" });
}

// Original 80 × 18 detail, registered to the end of 布 in the 48px header.
// Only the suspended ink moves. All four characters remain native text.
export function foil(s: Scene, swash: HTMLImageElement) {
  const { c, box, mouse, dark, reduced, element } = s;
  if (!element) throw new Error("Missing manuscript title");
  if (dark) c.canvas.style.filter = "brightness(1.65)";
  const style = element.style;
  // The texture is optional. A slow image must never delay the third stroke.
  let print: HTMLImageElement | null = null;
  if (!reduced && !dark) {
    void preparePrint().then((image) => {
      print = image;
    });
  }
  s.cleanup = () => {
    delete element.dataset.foil;
    for (const name of ["--foil", "--light-x", "--sheen", "--density", "--print"]) style.removeProperty(name);
    if (element.getAttribute("style") === "") element.removeAttribute("style");
  };

  let last = mouse.x;
  let x = last;
  let strength = 0;
  const forward = mouse.x >= box.left + box.width / 2;
  let direction = forward ? 1 : -1;
  return () => {
    const { t, dt, alpha } = s;
    const travel = mouse.x - last;
    last = mouse.x;
    if (!reduced && inside(mouse, box, 12) && Math.abs(travel) > 0.5) {
      direction = Math.sign(travel);
      strength = Math.min(1.4, strength + Math.abs(travel) / 11);
    }
    strength *= Math.exp(-dt * 10);
    x += (mouse.x - x) * (1 - Math.exp(-dt * 24));
    const sweep = ease(t / 0.48);
    const highlight = (forward ? sweep : 1 - sweep) * 98 - 18;
    const light = sweep < 1 ? highlight : clamp(x - box.left, -16, box.width + 18);
    const motion = strength < 0.01 ? 0 : clamp(strength);
    const intensity = Math.max(motion, ease((0.48 - t) / 0.12));
    const exposure = Math.max(motion, ease((0.62 - t) / 0.16)) * alpha;
    const flow = t < 0.46 ? ease((t - 0.06) / 0.4) : alpha;
    const phase = t < 0.46 ? "forming" : alpha < 1 ? "return" : "foil";
    if (c.canvas.dataset.phase !== phase) c.canvas.dataset.phase = phase;
    if (!element.hasAttribute("data-foil")) element.dataset.foil = "";
    style.setProperty("--foil", String(alpha));
    style.setProperty("--light-x", (light - 5.5).toFixed(2) + "px");
    style.setProperty("--sheen", (intensity * 0.55).toFixed(3));
    if (print && exposure > 0) {
      style.setProperty("--print", 'url("' + print.src + '")');
      style.setProperty("--density", (1 - exposure * 0.72).toFixed(3));
    } else {
      // Remove the backing layer too, so it cannot tint antialiased edges.
      style.removeProperty("--print");
      style.removeProperty("--density");
    }
    if (!flow) return;

    // Grow out from the nib at (53, 3), then reverse into that same point.
    c.translate(17 + 53, 29 + 3);
    c.transform(Math.sqrt(flow), 0, direction * intensity * 0.09, flow, 0, 0);
    c.translate(-53, -3);
    c.drawImage(swash, 0, 0);
  };
}
