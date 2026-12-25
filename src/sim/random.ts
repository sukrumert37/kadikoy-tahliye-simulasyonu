/** Tohumlu sayı üreteci (mulberry32): aynı tohum, aynı insanlar. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const normal = (r: () => number) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());

export function polygonArea(p: ArrayLike<number>): number {
  let a = 0;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) a += p[j] * p[i + 1] - p[i] * p[j + 1];
  return Math.abs(a) / 2;
}

export function insidePolygon(p: ArrayLike<number>, x: number, y: number): boolean {
  let c = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    if (p[i + 1] > y !== p[j + 1] > y && x < ((p[j] - p[i]) * (y - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]) c = !c;
  }
  return c;
}

/** Noktanın çizgiye en kısa uzaklığı; `closed` ise son nokta ilkine bağlanır. */
export function toLine(p: ArrayLike<number>, x: number, y: number, closed = false): number {
  let least = Infinity;
  for (let i = closed ? 0 : 2, j = closed ? p.length - 2 : 0; i < p.length; j = i, i += 2) {
    const dx = p[i] - p[j], dy = p[i + 1] - p[j + 1], L2 = dx * dx + dy * dy;
    const t = L2 ? Math.min(1, Math.max(0, ((x - p[j]) * dx + (y - p[j + 1]) * dy) / L2)) : 0;
    least = Math.min(least, Math.hypot(x - p[j] - t * dx, y - p[j + 1] - t * dy));
  }
  return least;
}

/** Noktanın çokgene uzaklığı; içindeyse 0. */
export const distanceTo = (p: ArrayLike<number>, x: number, y: number): number => (insidePolygon(p, x, y) ? 0 : toLine(p, x, y, true));

/** Çokgenin içinde rastgele nokta; bulunamazsa verilen yedek nokta. */
export function pointInside(p: ArrayLike<number>, r: () => number, fallback: number[]): [number, number] {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < p.length; i += 2) {
    x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]);
    y0 = Math.min(y0, p[i + 1]); y1 = Math.max(y1, p[i + 1]);
  }
  for (let k = 0; k < 40; k++) {
    const x = x0 + r() * (x1 - x0), y = y0 + r() * (y1 - y0);
    if (insidePolygon(p, x, y)) return [x, y];
  }
  return [fallback[0], fallback[1]];
}
