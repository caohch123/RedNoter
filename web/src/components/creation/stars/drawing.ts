export type Point = { x: number; y: number };
export type Brush = CanvasRenderingContext2D;
export type Scene = {
  c: Brush;
  w: number;
  h: number;
  dark: boolean;
  reduced: boolean;
  mouse: Point;
  box: DOMRect;
  element?: HTMLElement;
  trail: Point[];
  finds: number[];
  personalized: boolean;
  complete: boolean;
  length: number;
  t: number;
  dt: number;
  alpha: number;
  cleanup?: () => void;
};
export const tau = 2 * Math.PI;
export const clamp = (v: number, low = 0, high = 1) => Math.min(high, Math.max(low, v));
export function ease(x: number) {
  const u = clamp(x);
  return u * u * (3 - 2 * u);
}
export const center = (b: DOMRect) => ({ x: b.left + b.width / 2, y: b.top + b.height / 2 });
export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
// Start only on a gesture, share an in-flight decode and retry after failure.
export function illustration(src: string) {
  let ready: Promise<HTMLImageElement | null> | undefined;
  return () => {
    if (ready) return ready;
    const img = new Image();
    img.src = src;
    ready = img.decode().then(() => img, () => {
      ready = undefined;
      return null;
    });
    return ready;
  };
}
export function fill(c: Brush, color: string | CanvasGradient) {
  c.fillStyle = color;
  c.fill();
}
export function stroke(c: Brush, color: string | CanvasGradient, width = 1) {
  c.strokeStyle = color;
  c.lineWidth = width;
  c.stroke();
}
export function orb(c: Brush, x: number, y: number, r: number, color: string | CanvasGradient) {
  c.beginPath();
  c.arc(x, y, Math.max(0.01, r), 0, tau);
  fill(c, color);
}
export function glow(c: Brush, x: number, y: number, r: number, color: string) {
  const g = c.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color);
  g.addColorStop(1, color.slice(0, 7) + "00");
  c.fillStyle = g;
  c.fillRect(x - r, y - r, 2 * r, 2 * r);
}
export function spark(c: Brush, x: number, y: number, r: number, color: string | CanvasGradient, rotation = 0) {
  c.save();
  c.translate(x, y);
  c.rotate(rotation);
  c.beginPath();
  c.moveTo(0, -r);
  for (let i = 0; i < 4; i++) {
    c.bezierCurveTo(0.11 * r, -0.18 * r, 0.18 * r, -0.11 * r, r, 0);
    c.rotate(tau / 4);
  }
  fill(c, color);
  c.restore();
}
export function gradient(c: Brush, x: number, y: number, dx: number, dy: number, ...colors: string[]) {
  const g = c.createLinearGradient(x, y, x + dx, y + dy);
  colors.forEach((v, i) => g.addColorStop(i / (colors.length - 1), v));
  return g;
}
// Build expensive material maps once per scene, outside the animation loop.
export function surface(w: number, h: number) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(w);
  canvas.height = Math.ceil(h);
  return canvas.getContext("2d")!;
}
export function wave(c: Brush, x: number, y: number, r: number, color: string, width = 1) {
  c.beginPath();
  c.arc(x, y, r, 0, tau);
  stroke(c, color, width);
}
