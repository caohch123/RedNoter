import {
  clamp,
  ease,
  glow,
  gradient,
  illustration,
  orb,
  surface,
  spark,
  wave,
  type Brush,
  type Scene,
} from "./drawing";

// The manuscript only needs the 2 MB plate after a second pass over the corner.
export const prepareOcean = illustration("/star-effects/paper-whale.png");

// These two contours trace the gold rim and the underside in the original artwork.
const size = 1254;
const edge = `M0 1254 C46 1134 153 958 245 790
  C303 681 344 609 412 538 C475 471 572 402 678 348
  C782 294 897 257 997 206 C1105 153 1207 94 1254 0 L1254 1254 Z`;
const water = `M0 1254 C53 1150 150 989 211 878
  C304 722 420 664 580 563 C749 455 963 322 1088 214
  C1173 143 1221 77 1254 0 L1254 1254 Z`;
const stars = [[878, 896], [814, 868], [775, 856], [734, 837], [687, 830], [649, 807], [414, 715]];

function sparkle(c: Brush, t: number) {
  c.save();
  c.globalCompositeOperation = "screen";
  // A single travelling reflection follows the printed constellation to the pearl.
  stars.forEach(([x, y], i) => {
    const phase = clamp((t - 1.7 - i * 0.21) / 0.74);
    if (!phase || phase === 1) return;
    const pulse = Math.sin(phase * Math.PI) ** 2;
    const radius = i === stars.length - 1 ? 37 : 19;
    glow(c, x, y, radius * pulse * 1.7, "#ffb340ac");
    spark(c, x, y, radius * pulse, "#fff5c4");
  });
  // The painted star stays in its original bubble. Smaller beads rise into the light.
  for (let i = 0; i < 8; i++) {
    const p = (t - 4.38 - i * 0.16) / (1.98 + (i % 3) * 0.14);
    if (p <= 0 || p >= 1) continue;
    const x = 514 + 133 * p + Math.sin(p * 8 + i * 2.4) * 13;
    const y = 741 - 229 * p;
    const r = (i === 0 ? 14 : 3 + (i % 3) * 1.4) * Math.sin(Math.PI * p) ** 0.65;
    orb(c, x, y, r, gradient(c, x, y - r, 0, 2 * r, "#afffffa1", "#8be8ff0c", "#fff3ae5c"));
    wave(c, x, y, r, "#c0f9ff9e", 1.4);
    orb(c, x - r * 0.33, y - r * 0.44, r * 0.24, "#fff9dc");
    if (!i) spark(c, x, y, r * 0.82, "#ffdd90");
  }
  c.restore();
}

export function ocean(s: Scene, art: HTMLImageElement) {
  const { c, w, box, mouse } = s;
  const rim = new Path2D(edge);
  const paper = s.element?.parentElement;
  const backing = paper ? getComputedStyle(paper).backgroundColor : "#191816";
  const pixels = c.canvas.width / w;
  const counts = Array.from(s.element?.querySelectorAll("[data-star-count]") ?? [], (el) => {
    const r = el.getBoundingClientRect();
    return new DOMRect((r.x - box.right + w) * pixels, (r.y - box.bottom + w) * pixels, r.width * pixels, r.height * pixels);
  });
  const opening = new Path2D(water);
  const texture = surface(c.canvas.width, c.canvas.height);
  texture.imageSmoothingQuality = "high";
  texture.drawImage(art, 0, 0, texture.canvas.width, texture.canvas.height);
  let pull = 0;

  return () => {
    const { t } = s;
    const reach = clamp((box.right - mouse.x + box.bottom - mouse.y - 42) / (w * 0.75));
    pull += (reach - pull) * (1 - Math.exp(-s.dt * 8));
    const lift = Math.max(ease(t / 1.6), pull * ease(t / 0.83));
    const amount = s.reduced ? 1 : lift * ease((9 - t) / 1.42);
    if (amount * w < 1) return;

    const inset = (1 - amount) * size;
    c.scale(w / size, w / size);
    c.translate(inset, inset);
    c.scale(amount, amount);
    // Keep the live cover, title and text right up to the curved edge. Hide a counter
    // as a whole when the fold reaches it, rather than slicing through its digits.
    for (const r of counts) {
      if (!c.isPointInPath(rim, r.right, r.bottom)) continue;
      c.save();
      c.resetTransform();
      c.fillStyle = backing;
      c.fillRect(r.x - 1, r.y - 1, r.width + 2, r.height + 2);
      c.restore();
    }
    c.clip(rim);
    c.drawImage(texture.canvas, 0, 0, size, size);
    if (s.reduced) return;

    // Undo the hinge transform *after* clipping. The whale never scales with the fold.
    c.clip(opening);
    c.scale(1 / amount, 1 / amount);
    c.translate(-inset, -inset);
    if (amount < 1) {
      c.drawImage(texture.canvas, inset * 0.11, inset * 0.035, size, size);
      c.save();
      c.translate(inset, inset);
      c.scale(amount, amount);
      c.shadowColor = "#001629c9";
      c.shadowBlur = w * 0.024;
      c.lineWidth = 3;
      c.strokeStyle = "#06223236";
      c.stroke(opening);
      c.restore();
    } else {
      sparkle(c, t);
    }
  };
}
