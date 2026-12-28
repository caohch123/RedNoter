import { clamp, ease, glow, illustration, spark, type Scene } from "./drawing";

export const prepareSeal = illustration("/star-effects/inspiration-seal.png");

// The 100px-wide print has its gold axis at (768, 485) on the original
// 1536 × 1024 sheet. Centre the print by that axis, not by the paper margins.
export function seal(s: Scene, print: HTMLImageElement) {
  const { element, c, box, w, h, reduced, mouse } = s;
  const holder = element?.querySelector<HTMLElement>("[data-seal-art]");
  if (!element || !holder) throw new Error("Missing save row");
  const canvas = c.canvas;
  canvas.style.position = "absolute";
  canvas.style.top = "50%";
  canvas.style.transform = "translateY(-50%)";
  print.alt = "";
  print.style.opacity = "0";
  holder.append(print, canvas);
  const style = element.style;
  style.setProperty("--row-height", box.height + "px");
  element.dataset.imprint = "";
  const cx = w / 2, cy = h / 2;
  const height = box.bottom - Math.round(box.bottom - 67);
  const startX = mouse.x, startY = mouse.y;
  s.cleanup = () => {
    print.remove();
    print.removeAttribute("style");
    delete element.dataset.imprint;
    for (const property of ["--row-height", "--left-rule", "--right-rule", "--gold-opacity"]) {
      style.removeProperty(property);
    }
    if (element.getAttribute("style") === "") element.removeAttribute("style");
  };

  return () => {
    const { t } = s;
    const open = ease(t / 0.32) * ease((3 - t) / 0.32);
    const enter = ease((t - 0.25) / 0.52);
    const fade = ease((2.77 - t) / 0.67);
    const pressure = 1 - ease((t - 0.33) / 0.54);
    const phase = t < 0.9 ? "press" : t < 2.1 ? "imprint" : "release";
    if (canvas.dataset.phase !== phase) canvas.dataset.phase = phase;
    style.setProperty("--row-height", (box.height + (height - box.height) * open) + "px");
    print.style.opacity = String(enter * fade);
    // Land on the CSS size so the browser samples the original paper fibres
    // at rest, including on fractional display scales.
    print.style.width = pressure ? (100 + pressure * 10) + "px" : "";
    print.style.top = pressure ? `calc(50% - ${pressure * 4}px)` : "";
    print.style.maskImage = pressure ? "radial-gradient(ellipse, black 48%, transparent 71%)" : "";

    // The right hairline leads from the count. Its reflection then travels
    // through the diagonal orbit to the left, leaving the still print intact.
    style.setProperty("--gold-opacity", String(fade));
    style.setProperty("--right-rule", String(ease((t - 0.06) / 0.36)));
    style.setProperty("--left-rule", String(ease((t - 0.47) / 0.36)));
    if (reduced || t < 0.1 || t >= 2.1) return;
    const touch = Math.hypot(mouse.x - startX, mouse.y - startY) > 2;
    const near = Math.abs(mouse.x - box.left - cx) < 105 && Math.abs(mouse.y - box.bottom + cy) < 68;
    const follow = touch && near && t >= 0.9;
    const k = follow ? clamp((box.left + cx + 22 - mouse.x) / 44) : ease((t - 0.26) / 0.62);
    const shine = follow ? 0.72 : Math.sin(k * Math.PI);
    if (shine < 0.01) return;
    const x = cx + (0.5 - k) * 42;
    const y = cy + (k - 0.5) * 23;
    c.globalAlpha = shine;
    glow(c, x, y, 8, "#ffdb8d94");
    spark(c, x, y, 2.7, "#fff5d1");
  };
}
