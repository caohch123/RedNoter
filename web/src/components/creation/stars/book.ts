import { ease, glow, gradient, spark, stroke, tau, type Brush, type Scene } from "./drawing";
import { bindingMotion, sculptureMotion } from "./bookMotion";

export type BookArt = { cover: HTMLImageElement; atlas: HTMLImageElement; sculpture?: HTMLImageElement };

const plates = new Map<string, Promise<HTMLImageElement>>();
function plate(name: "cover" | "atlas" | "sculpture") {
  const cached = plates.get(name);
  if (cached) return cached;
  const img = new Image();
  img.src = `/star-effects/book-${name}.png`;
  const request = img.decode().then(() => img).catch((error) => {
    plates.delete(name);
    throw error;
  });
  plates.set(name, request);
  return request;
}

export async function prepareBook(includeSculpture: boolean): Promise<BookArt | null> {
  try {
    const [cover, atlas, sculpture] = await Promise.all([
      plate("cover"), plate("atlas"), includeSculpture ? plate("sculpture") : undefined,
    ]);
    return { cover, atlas, sculpture };
  } catch {
    return null;
  }
}

// Keep the whole plate, down to the ribbon and the tips of the star. Continue
// just the unprinted edges of the night sky into the unused part of the screen.
const W = 1586, H = 992;
function photograph(c: Brush, img: HTMLImageElement, dx: number, dy: number) {
  if (dx > 0) {
    c.drawImage(img, 0, 0, 1, H, -dx, 0, dx + 1, H);
    c.drawImage(img, W - 1, 0, 1, H, W - 1, 0, dx + 1, H);
  }
  if (dy > 0) {
    c.drawImage(img, 0, 0, W, 1, 0, -dy, W, dy + 1);
    c.drawImage(img, 0, H - 1, W, 1, 0, H - 1, W, dy + 1);
  }
  c.drawImage(img, 0, 0);
}

function shine(c: Brush, x: number, y: number, size: number, phase: number) {
  if (phase <= 0 || phase >= 1) return;
  const k = Math.sin(phase * Math.PI) ** 2;
  c.save();
  c.globalCompositeOperation = "screen";
  c.globalAlpha *= k;
  glow(c, x, y, size * 2.5, "#ffb54284");
  spark(c, x, y, k * size, "#fff0b8");
  c.restore();
}

function traceStar(scene: Scene, fit: number) {
  const { c, w, h, t } = scene;
  const r = Math.min(w, h) * 0.14;
  const points = scene.trail.length ? scene.trail : Array.from({ length: 6 }, (_, i) => ({
    x: w / 2 + r * Math.sin(i * tau * 0.4),
    y: h / 2 - r * Math.cos(i * tau * 0.4),
  }));
  c.save();
  // Carry the user's stroke directly into the foil at (817, 390).
  const gather = ease((t - 0.32) / 0.42);
  c.translate((w / 2 + (817 - W / 2) * fit) * gather, (h / 2 + (390 - H / 2) * fit) * gather);
  c.scale(1 - gather, 1 - gather);
  c.globalAlpha = 1 - ease((t - 0.61) / 0.13);
  c.shadowColor = "#ffc277";
  c.shadowBlur = 9;
  const ink = gradient(c, 0, 0, w, h, "#b77134", "#ffdd8e", "#f0a458");
  for (let i = 0; i < 5; i++) {
    const a = points[i], b = points[i + 1];
    const k = ease(t / 0.085 - i);
    if (!k) break;
    c.beginPath();
    c.moveTo(a.x, a.y);
    c.lineTo(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k);
    stroke(c, ink, 1.7);
    spark(c, a.x, a.y, k * r * 0.09, ink);
  }
  c.restore();
}

const chart = [[949,588],[1045,509],[1037,481],[1030,428],[1149,359],[1261,341],[1289,258],[1230,277],[1215,308]];
function lightChart(s: Scene, seed: number, hasSculpture: boolean) {
  const { c, t, finds, personalized } = s;
  const speed = hasSculpture ? 0.57 : 1.7;
  const phase = (t - 2.37) / speed;
  if (personalized && finds.includes(3)) shine(c, 448, 402, 52, phase * 1.7);
  if (personalized && finds.includes(5) && phase > 0 && phase < 1) {
    const k = ease(phase);
    c.save();
    c.globalCompositeOperation = "screen";
    const x = 610 + k * 360;
    c.strokeStyle = gradient(c, x - 60, 0, 120, 0, "#ffffff00", "#fffadb", "#ffffff00");
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(612,402);
    c.bezierCurveTo(694,399,738,468,825,465);
    c.bezierCurveTo(898,465,921,400,969,401);
    c.stroke();
    c.restore();
  }
  // Vary the order of the light on the printed stars, never the engraving.
  if (!hasSculpture) {
    for (let i = 0; i < chart.length; i++) {
      const [x,y] = chart[(seed + i) % chart.length];
      shine(c, x, y, personalized ? 24 : 14, (t - 3.12 - i * 0.34) / 0.86);
    }
  }
}

function lightSculpture(c: Brush, t: number) {
  const constellation = [[1231,263],[921,245],[788,119],[932,79],[901,433],[834,375],[652,264],[564,261]];
  constellation.forEach(([x,y], i) => shine(c, x, y, 14, (t - 4.16 - i * 0.195) / 0.55));
  shine(c, 291, 82, 43, (t - 5.7) / 0.94);
}

export function book(s: Scene, art: BookArt) {
  const { c, w, h, reduced } = s;
  const fit = Math.min(w / W, h / H);
  const dx = Math.max(0, (w / fit - W) * 0.5), dy = Math.max(0, (h / fit - H) * 0.5);
  const still = (img: HTMLImageElement) => photograph(c, img, dx, dy);
  const frame = () => {
    c.scale(fit, fit);
    c.translate(dx, dy);
    c.imageSmoothingQuality = "high";
  };
  if (reduced) {
    return () => {
      frame();
      c.canvas.dataset.phase = art.sculpture ? "sculpture" : "atlas";
      still(art.sculpture ?? art.atlas);
    };
  }
  const turn = bindingMotion(art);
  const rise = sculptureMotion(art);
  const seed = Math.floor(Date.now() / 60000) + s.length * 71 + s.finds.reduce((a, b) => a + b * b, 0);
  return () => {
    const { t } = s;
    const open = ease((t - 1.52) / 0.83) * ease((7.76 - t) / (rise ? 0.46 : 0.78));
    const pop = rise ? ease((t - 3.14) / 0.86) * ease((7.30 - t) / 0.36) : 0;
    const phase = open === 0 ? "cover" : open < 1 ? "binding" : !pop ? "atlas" : pop < 1 ? "unfold" : "sculpture";
    if (c.canvas.dataset.phase !== phase) c.canvas.dataset.phase = phase;
    c.save();
    frame();
    c.globalAlpha = ease((t - 0.16) / 0.56) * ease((8 - t) / 0.26);
    if (!open) {
      still(art.cover);
      shine(c, 817, 390, 50, (t - 0.69) / 0.45);
      if (s.personalized && s.finds.includes(7)) {
        const phase = (t - 0.92) / 0.58;
        const k = ease(phase);
        shine(c, 1145 + 178 * k, 567 - 182 * k + 151 * k * k, 16, phase);
      }
    } else if (open === 1 && !pop) {
      still(art.atlas);
      lightChart(s, seed, Boolean(rise));
    } else if (pop === 1 && art.sculpture) {
      still(art.sculpture);
      if (s.complete) lightSculpture(c, t);
    } else {
      c.imageSmoothingQuality = "medium";
      c.fillStyle = gradient(c, 0, 0, W, H, "#141120", "#080818", "#0a0916");
      c.fillRect(-dx, -dy, W + 2 * dx, H + 2 * dy);
      if (pop && rise) rise(c, pop);
      else turn(c, open);
      // Match the photographic contact shadows as the hinged leaves settle.
      const p = pop || open;
      const blend = ease(1 - Math.min(p, 1 - p) / (pop && p > 0.5 ? 0.14 : 0.022));
      if (blend) {
        c.globalAlpha *= blend;
        if (pop) still(p > 0.5 && art.sculpture ? art.sculpture : art.atlas);
        else still(p < 0.5 ? art.cover : art.atlas);
      }
    }
    c.restore();
    if (t < 0.74) traceStar(s, fit);
  };
}
