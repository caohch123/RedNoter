import { distance, tau, type Point } from "./drawing";

export type Sample = Point & { time: number };
export function inside(p: Point, r: DOMRect, margin = 0) {
  return p.x >= r.left - margin && p.x <= r.right + margin && p.y >= r.top - margin && p.y <= r.bottom + margin;
}

// Require full strokes, ignoring small reversals from hand tremor.
export function rubMotion(path: Sample[], rect: DOMRect, width: number) {
  let dir = 0,
    turns = 0,
    reversal = 0;
  let extreme: Sample | undefined;
  for (const p of path) {
    if (!inside(p, rect, 6)) {
      extreme = undefined;
      turns = dir = reversal = 0;
      continue;
    }
    extreme ??= p;
    const d = p.x - extreme.x;
    if (turns === 1 && d * dir < -5) reversal = -dir;
    if (dir * d > 0) extreme = p;
    else if (Math.abs(d) > width) {
      dir = Math.sign(d);
      extreme = p;
      turns++;
    }
  }
  return { turns, reversal };
}

// A pentagram winds twice. Check its five straight legs and alternating
// outer tips too, so two circles or a back-and-forth scribble cannot match.
export function pentagram(path: Sample[]) {
  // Sample the incoming/outgoing directions a little way from each tip.
  // This tolerates rounded corners and also bounds work per pointer event.
  const end = path.length - 1,
    corners: Sample[] = [];
  let lo = 0,
    hi = 1;
  for (let k = 1; k < end; k++) {
    const p = path[k];
    while (lo < k - 1 && distance(path[lo + 1], p) > 23) lo++;
    hi = Math.max(k + 1, hi);
    while (hi < end && distance(path[hi], p) < 23) hi++;
    const l = path[lo],
      r = path[hi];
    const dot = (l.x - p.x) * (r.x - p.x) + (l.y - p.y) * (r.y - p.y);
    if (
      dot > 0.32 * distance(p, l) * distance(p, r) &&
      (!corners.length || distance(corners[corners.length - 1], p) > 36)
    )
      corners.push(p);
  }
  if (corners.length < 4) return;
  const last = corners.slice(-4);
  for (let start = 0; start <= end - 5 && path[start].time < last[0].time; start++) {
    if (distance(path[start], path[end]) > 65) continue;
    const tips = [path[start], ...last];
    const o = tips.reduce((a, p) => ({ x: a.x + p.x / 5, y: a.y + p.y / 5 }), { x: 0, y: 0 });
    const radii = tips.map((p) => distance(o, p));
    const max = Math.max(...radii);
    if (max < 44 || Math.min(...radii) < max * 0.48 || distance(tips[0], path[end]) > max * 0.56) continue;
    let sum = 0;
    for (let i = 0; i < 5; i++) {
      const a = tips[i],
        b = tips[(i + 1) % 5];
      const diff = Math.atan2(b.y - o.y, b.x - o.x) - Math.atan2(a.y - o.y, a.x - o.x);
      sum += Math.atan2(Math.sin(diff), Math.cos(diff));
    }
    if (Math.abs(sum) > tau * 1.9) return [...tips, tips[0]];
  }
}
