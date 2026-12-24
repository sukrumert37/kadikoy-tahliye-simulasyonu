import { nearestEdge, pointAt, STEPS, type Edge, type Graph } from './graph';
import { computeRouting, exitFrom } from './routing';
import type { Blocks, MapData } from './types';

/** Yürüyüş hızları (m/sn): yetişkin simülasyondaki ortalama; diğerleri tahliye araştırmalarındaki düşük değerler. */
export const WALKERS = [
  { name: 'Yetişkin', speed: 1.3, stairs: true },
  { name: 'Yaşlı ya da çocuklu', speed: 0.8, stairs: true },
  { name: 'Tekerlekli sandalye', speed: 0.7, stairs: false },
];
export type Walker = (typeof WALKERS)[number];

export interface Plan {
  area: number;
  meters: number;
  seconds: number;
  /** Evden alana çizgi [x0, y0, x1, y1, …] */
  pts: number[];
  /** Sırayla geçilen adlı yollar */
  streets: string[];
}

const NO_STAIRS = new WeakMap<Graph, Graph>();
function withoutStairs(g: Graph): Graph {
  let h = NO_STAIRS.get(g);
  if (!h) NO_STAIRS.set(g, (h = { ...g, edges: g.edges.map((e) => (e.cls === STEPS ? { ...e, factor: Infinity } : e)) }));
  return h;
}

/** Bir noktadan, `open` ile izin verilen en yakın alana yol; ulaşılamıyorsa null. */
export function planRoute(map: MapData, graph: Graph, x: number, y: number, walker: Walker, blocks: Blocks, open: (area: number) => boolean): Plan | null {
  const g = walker.stairs ? graph : withoutStairs(graph);
  const r = computeRouting(g, map.areas.map((a, i) => (open(i) ? a.src : [])), blocks);
  const hit = nearestEdge(g, x, y, (e) => e.factor < Infinity);
  const { dir, cost } = exitFrom(g, r, blocks, hit.edge, hit.s);
  if (!dir) return null;

  const pts = [x, y, hit.x, hit.y];
  let meters = hit.dist;
  const passed: { name: number; len: number }[] = [];
  const pass = (e: Edge, len: number) => {
    meters += len;
    const last = passed[passed.length - 1];
    if (last && last.name === e.name) last.len += len; else passed.push({ name: e.name, len });
  };
  const first = g.edges[hit.edge], p = [0, 0];
  for (let k = dir < 0 ? first.cum.length - 1 : 0; k >= 0 && k < first.cum.length; k += dir) {
    if ((first.cum[k] - hit.s) * dir <= 0) continue;
    pointAt(first, first.cum[k], p);
    pts.push(p[0], p[1]);
  }
  pass(first, dir < 0 ? hit.s : first.len - hit.s);
  let node = dir < 0 ? first.u : first.v;
  for (let ei = r.next[node]; ei >= 0; ei = r.next[node]) {
    const e = g.edges[ei], back = e.v === node && e.u !== node, n = e.cum.length;
    for (let k = 1; k < n; k++) { const j = back ? n - 1 - k : k; pts.push(e.pts[2 * j], e.pts[2 * j + 1]); }
    pass(e, e.len);
    node = back ? e.u : e.v;
  }
  const streets: string[] = [];
  for (const { name, len } of passed) {
    if (name >= 0 && len >= 20 && streets[streets.length - 1] !== map.names[name]) streets.push(map.names[name]);
  }
  return { area: r.area[node], meters, seconds: (hit.dist + cost) / walker.speed, pts, streets };
}
