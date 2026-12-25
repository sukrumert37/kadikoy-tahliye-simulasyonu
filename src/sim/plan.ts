import { nearestEdge, pointAt, STEPS, type Edge, type Graph } from './graph';
import { computeRouting, exitFrom } from './routing';
import type { AreaData, Blocks, MapData } from './types';

/** Yürüyüş hızları (m/sn): yetişkin simülasyondaki ortalama; diğerleri tahliye araştırmalarındaki düşük değerler. */
export const WALKERS = [
  { name: 'Yetişkin', speed: 1.3, stairs: true },
  { name: 'Yaşlı ya da çocuklu', speed: 0.8, stairs: true },
  { name: 'Tekerlekli sandalye', speed: 0.7, stairs: false },
];
export type Walker = (typeof WALKERS)[number];

/** Bu değerin üstünde iki yandaki binaların enkazı yolun ortasına ulaşabilir. */
export const NARROW = 0.35;
/** Bir kişiye en az bu kadar yer (m²); toplanma alanı araştırmalarındaki alt sınır. */
export const PER_PERSON = 1.5;

export interface Plan {
  area: number;
  meters: number;
  seconds: number;
  /** Yolun, binaların kapatabileceği dar sokaklardan geçen kısmı (m) */
  narrow: number;
  /** Evden alana çizgi [x0, y0, x1, y1, …] */
  pts: number[];
  /** Sırayla geçilen adlı yollar */
  streets: string[];
  /** Sırayla geçilen yol parçaları: [parça, girilen metre, çıkılan metre] */
  way: [number, number, number][];
}

export interface Search {
  open(area: number): boolean;
  /** Yalnızca en kısa yolu değil, güvenli olanı ara: geniş sokak, yüksek zemin, yeterli büyüklükte alan. */
  careful?: boolean;
}

const variants = new WeakMap<Graph, Graph[]>();
/** Aynı ağın, merdivensiz ve/veya riskli parçaları uzun sayan hâli. */
function variant(g: Graph, stairs: boolean, careful: boolean): Graph {
  const k = (stairs ? 0 : 1) + (careful ? 2 : 0);
  if (!k) return g;
  let list = variants.get(g);
  if (!list) variants.set(g, (list = []));
  return list[k] ?? (list[k] = {
    ...g,
    edges: g.edges.map((e) => ({
      ...e, factor: !stairs && e.cls === STEPS ? Infinity : e.factor * (careful ? (1 + e.risk) * (e.low ? 1.5 : 1) : 1),
    })),
  });
}

/** Deniz kabarırsa güvenli sayılmayacak alan. */
export const unsafe = (a: AreaData): boolean => a.low || a.coastal;

/** Alan seçerken yürüme uzaklığına eklenen pay (m): alçak alan ancak başka yer kalmadıysa seçilir. */
const handicap = (a: AreaData) => (unsafe(a) ? 1e5 : 0) + (a.note ? 300 : 0) + (a.kind === 'otopark' ? 2000 : 0) + (a.m2 < 1000 ? 150 : 0);

/** Bir noktadan, izin verilen alanlardan birine yol; ulaşılamıyorsa null. */
export function planRoute(map: MapData, graph: Graph, x: number, y: number, walker: Walker, blocks: Blocks, { open, careful = false }: Search): Plan | null {
  const g = variant(graph, walker.stairs, careful);
  const r = computeRouting(g, map.areas.map((a, i) => (open(i) ? a.src : [])), blocks, careful ? map.areas.map(handicap) : undefined);
  const hit = nearestEdge(g, x, y, (e) => e.factor < Infinity);
  const { dir } = exitFrom(g, r, blocks, hit.edge, hit.s);
  if (!dir) return null;

  const pts = [x, y, hit.x, hit.y];
  let meters = hit.dist, effort = hit.dist, narrow = 0;
  const passed: { name: number; len: number }[] = [], way: Plan['way'] = [];
  const pass = (i: number, len: number) => {
    const e: Edge = graph.edges[i];
    meters += len;
    effort += len * e.factor;
    if (e.risk >= NARROW) narrow += len;
    const last = passed[passed.length - 1];
    if (last && last.name === e.name) last.len += len; else passed.push({ name: e.name, len });
  };
  const first = g.edges[hit.edge], p = [0, 0];
  for (let k = dir < 0 ? first.cum.length - 1 : 0; k >= 0 && k < first.cum.length; k += dir) {
    if ((first.cum[k] - hit.s) * dir <= 0) continue;
    pointAt(first, first.cum[k], p);
    pts.push(p[0], p[1]);
  }
  pass(hit.edge, dir < 0 ? hit.s : first.len - hit.s);
  way.push([hit.edge, hit.s, dir < 0 ? 0 : first.len]);
  let node = dir < 0 ? first.u : first.v;
  for (let ei = r.next[node]; ei >= 0; ei = r.next[node]) {
    const e = g.edges[ei], back = e.v === node && e.u !== node, n = e.cum.length;
    for (let k = 1; k < n; k++) { const j = back ? n - 1 - k : k; pts.push(e.pts[2 * j], e.pts[2 * j + 1]); }
    pass(ei, e.len);
    way.push([ei, back ? e.len : 0, back ? 0 : e.len]);
    node = back ? e.u : e.v;
  }
  const streets: string[] = [];
  for (const { name, len } of passed) {
    if (name >= 0 && len >= 20 && streets[streets.length - 1] !== map.names[name]) streets.push(map.names[name]);
  }
  return { area: r.area[node], meters, seconds: effort / walker.speed, narrow, pts, streets, way };
}

export interface Advice {
  /** Önerilen: yakın ve güvenli */
  best: Plan | null;
  /** Oraya gidilemezse */
  spare: Plan | null;
  /** Güvenliğe bakmadan en yakın alan */
  nearest: Plan | null;
  /** Önerilen alana en kısa yol */
  direct: Plan | null;
}

/** Evin yerine göre öneri; `picked` 0 ya da büyükse o alana (açıksa) yol verir. */
export function advise(map: MapData, graph: Graph, x: number, y: number, walker: Walker, blocks: Blocks, open: (a: number) => boolean, picked = -1): Advice {
  const find = (s: Search) => planRoute(map, graph, x, y, walker, blocks, s);
  const best = (picked >= 0 && open(picked) && find({ open: (a) => a === picked, careful: true })) || find({ open, careful: true });
  return {
    best, nearest: find({ open }),
    spare: best && find({ open: (a) => a !== best.area && open(a), careful: true }),
    direct: best && find({ open: (a) => a === best.area }),
  };
}
