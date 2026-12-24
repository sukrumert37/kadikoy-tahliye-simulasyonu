import { inLow } from './terrain';
import type { Blocks, Debris, MapData } from './types';

export const STEPS = 7;
/** Merdivende yürüme hızı düz yolun yarısı. */
const STEPS_FACTOR = 2;

export interface Edge {
  u: number;
  v: number;
  cls: number;
  width: number;
  name: number;
  len: number;
  /** Etkin uzunluk çarpanı: süre = uzunluk × factor / hız */
  factor: number;
  /** İki yandaki binalar yıkılırsa yolun ne kadarı kapanabilir (0-1) */
  risk: number;
  /** Alçak bölgeden mi geçiyor */
  low: boolean;
  pts: Float64Array;
  /** Her noktanın baştan uzaklığı */
  cum: Float64Array;
  /** Yolu çevreleyen kutu: [batı, güney, doğu, kuzey] */
  box: [number, number, number, number];
}

export interface Graph { n: number; edges: Edge[]; adj: number[][] }

export function buildGraph(map: MapData): Graph {
  const n = map.nodes.length / 2;
  const adj: number[][] = Array.from({ length: n }, () => []);
  const edges = map.edges.map(([u, v, cls, width, name, dm, risk], i) => {
    const pts = Float64Array.from(dm, (d) => d / 10);
    const cum = new Float64Array(pts.length / 2);
    for (let k = 1; k < cum.length; k++) {
      cum[k] = cum[k - 1] + Math.hypot(pts[2 * k] - pts[2 * k - 2], pts[2 * k + 1] - pts[2 * k - 1]);
    }
    adj[u].push(i);
    adj[v].push(i);
    const box: Edge['box'] = [Infinity, Infinity, -Infinity, -Infinity];
    for (let k = 0; k < pts.length; k += 2) {
      box[0] = Math.min(box[0], pts[k]); box[1] = Math.min(box[1], pts[k + 1]);
      box[2] = Math.max(box[2], pts[k]); box[3] = Math.max(box[3], pts[k + 1]);
    }
    const mid = (cum.length >> 1) * 2;
    return {
      u, v, cls, width: width / 10, name, len: cum[cum.length - 1], factor: cls === STEPS ? STEPS_FACTOR : 1, risk: risk / 100,
      low: inLow(map, (pts[mid] + pts[mid - 2]) / 2, (pts[mid + 1] + pts[mid - 1]) / 2), pts, cum, box,
    };
  });
  return { n, edges, adj };
}

export interface EdgeHit { edge: number; s: number; dist: number; x: number; y: number }

export function nearestEdge(g: Graph, x: number, y: number, usable: (e: Edge) => boolean = () => true): EdgeHit {
  const best: EdgeHit = { edge: -1, s: 0, dist: Infinity, x, y };
  g.edges.forEach((e, i) => {
    // Kutusu bile bulunandan uzaksa noktalarına bakmaya gerek yok
    if (e.box[0] - x >= best.dist || x - e.box[2] >= best.dist || e.box[1] - y >= best.dist || y - e.box[3] >= best.dist || !usable(e)) return;
    for (let k = 0; k + 1 < e.cum.length; k++) {
      const ax = e.pts[2 * k], ay = e.pts[2 * k + 1];
      const dx = e.pts[2 * k + 2] - ax, dy = e.pts[2 * k + 3] - ay;
      const L2 = dx * dx + dy * dy;
      const t = L2 ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / L2)) : 0;
      const px = ax + t * dx, py = ay + t * dy;
      const d = Math.hypot(x - px, y - py);
      if (d < best.dist) Object.assign(best, { edge: i, s: e.cum[k] + t * Math.sqrt(L2), dist: d, x: px, y: py });
    }
  });
  return best;
}

/** Yolun `s` metresindeki nokta; `out` dizisine [x, y] yazar. */
export function pointAt(e: Edge, s: number, out: number[]): void {
  let k = 0;
  while (k + 2 < e.cum.length && e.cum[k + 1] < s) k++;
  const L = e.cum[k + 1] - e.cum[k];
  const t = L ? Math.min(1, Math.max(0, (s - e.cum[k]) / L)) : 0;
  out[0] = e.pts[2 * k] + t * (e.pts[2 * k + 2] - e.pts[2 * k]);
  out[1] = e.pts[2 * k + 1] + t * (e.pts[2 * k + 3] - e.pts[2 * k + 1]);
}

/** Enkaz dairelerinin her yol parçasında kapattığı aralıklar. */
export function blockIntervals(g: Graph, debris: Debris[]): Blocks {
  const out: Blocks = new Map();
  if (!debris.length) return out;
  g.edges.forEach((e, i) => {
    const iv: [number, number][] = [];
    for (const c of debris) {
      for (let k = 0; k + 1 < e.cum.length; k++) {
        const ax = e.pts[2 * k] - c.x, ay = e.pts[2 * k + 1] - c.y;
        const L = e.cum[k + 1] - e.cum[k];
        if (!L) continue;
        const ux = (e.pts[2 * k + 2] - e.pts[2 * k]) / L, uy = (e.pts[2 * k + 3] - e.pts[2 * k + 1]) / L;
        const b = ax * ux + ay * uy;
        const disc = b * b - (ax * ax + ay * ay - c.r * c.r);
        if (disc <= 0) continue;
        const q = Math.sqrt(disc);
        const a0 = Math.max(0, -b - q), a1 = Math.min(L, -b + q);
        if (a1 > a0) iv.push([e.cum[k] + a0, e.cum[k] + a1]);
      }
    }
    if (!iv.length) return;
    iv.sort((p, q) => p[0] - q[0]);
    const merged = [iv[0]];
    for (const [a, b] of iv.slice(1)) {
      const last = merged[merged.length - 1];
      if (a <= last[1] + 1e-6) last[1] = Math.max(last[1], b);
      else merged.push([a, b]);
    }
    out.set(i, merged);
  });
  return out;
}
