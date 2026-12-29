import { GATE, nearestEdge, NO_WHEELS, PASSAGE, pointAt, STEPS, type Edge, type Graph } from './graph';
import { computeRouting, exitFrom } from './routing';
import { insidePolygon } from './random';
import { inLow } from './terrain';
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
/** Haritadaki en yakın yol bundan uzaktaysa kişinin nereden yürüyeceği bilinmez: yol önerilmez (m). */
export const OFF_ROAD = 50;
/** Yedek alan önerilenden en az bu kadar uzakta olur (m): aynı yeri kapatan engel onu da kapatmasın. */
export const APART = 300;

export interface Plan {
  area: number;
  meters: number;
  seconds: number;
  /** Yolun, binaların kapatabileceği dar sokaklardan geçen kısmı (m) */
  narrow: number;
  /** Alçak bölgeden geçen kısmı (m) */
  low: number;
  /** Köprü, tünel ve alt geçitlerden geçen kısmı (m); yola çıkılan yerdeki sayılmaz */
  passage: number;
  /** Üstünde kapı olan parça sayısı */
  gates: number;
  /** Yola çıkılan yer bir köprü, tünel ya da alt geçit */
  leaving: boolean;
  /** Evden alana çizgi [x0, y0, x1, y1, …] */
  pts: number[];
  /** Sırayla geçilen adlı yollar */
  streets: string[];
  /** Sırayla geçilen yol parçaları: [parça, girilen metre, çıkılan metre] */
  way: [number, number, number][];
}

export interface Search {
  open(area: number): boolean;
  /**
   * Yalnızca en kısa yolu değil, güvenli olanı ara: geniş sokak, yüksek zemin, yeterli büyüklükte alan. Köprü, tünel
   * ve alt geçitten geçmeden varılamıyorsa ya da başlangıç hiçbir yola yakın değilse yol verilmez.
   */
  careful?: boolean;
  /** Mümkünse kullanılmayacak yol parçaları */
  avoid?: Set<number>;
}

/**
 * Güvenli aramada uzunluk çarpanları. Köprü ve tünel ancak başka hiç yol yoksa çıkar, o zaman da reddedilir. Yüksekten
 * yola çıkan alçak bölgeye ancak çok zorunluysa iner; zaten alçakta olan oradan makul bir yoldan çıkar.
 */
const SPAN = 1e6, INTO_LOW = 30, WITHIN_LOW = 5, REUSED = 3;
const GATE_PAY = 150; // m: açık olup olmadığı bilinmeyen kapı

const variants = new WeakMap<Graph, Graph[]>();
/** Aynı ağın, tekerlekli sandalyeye uygun ve/veya riskli parçaları uzun sayan hâli; `lowland` alçak bölgenin çarpanı, 0 ise yalnızca en kısa yol. */
function variant(g: Graph, stairs: boolean, lowland: number): Graph {
  const careful = lowland > 0, k = (stairs ? 0 : 1) + (!careful ? 0 : lowland === INTO_LOW ? 2 : 4);
  if (!k) return g;
  let list = variants.get(g);
  if (!list) variants.set(g, (list = []));
  return list[k] ?? (list[k] = {
    ...g,
    edges: g.edges.map((e) => {
      if (!stairs && (e.cls === STEPS || e.mark & NO_WHEELS)) return { ...e, factor: Infinity };
      if (!careful) return e;
      return { ...e, factor: e.factor * (1 + e.risk) * (e.low ? lowland : 1) * (e.mark & PASSAGE ? SPAN : 1) + (e.mark & GATE ? GATE_PAY / Math.max(1, e.len) : 0) };
    }),
  });
}

/** Deniz kabarırsa güvenli sayılmayacak alan. */
export const unsafe = (a: AreaData): boolean => a.low || a.coastal;
/** Yeri ya da bugünkü durumu doğrulanmamış alan: haritada görünür ama önerilmez. */
export const doubtful = (a: AreaData): boolean => !!a.guess || !!a.note || a.kind === 'otopark';
/** Çevrili ve kapısı kilitli olabilecek alan. */
export const fenced = (a: AreaData): boolean => a.kind === 'okul' || a.kind === 'üniversite' || a.kind === 'cami' || a.kind === 'spor';

/** Alan seçerken yürüme uzaklığına eklenen pay (m): alçak alan ancak başka yer kalmadıysa seçilir. */
const handicap = (a: AreaData) => (unsafe(a) ? 1e5 : 0) + (a.m2 < 1000 ? 300 : 0) + (fenced(a) ? 200 : 0);

/** Bir noktadan, izin verilen alanlardan birine yol; ulaşılamıyorsa null. */
export function planRoute(map: MapData, graph: Graph, x: number, y: number, walker: Walker, blocks: Blocks, { open, careful = false, avoid }: Search): Plan | null {
  let g = variant(graph, walker.stairs, !careful ? 0 : inLow(map, x, y) ? WITHIN_LOW : INTO_LOW);
  if (avoid && avoid.size) g = { ...g, edges: g.edges.map((e, i) => (avoid.has(i) ? { ...e, factor: e.factor * REUSED } : e)) };
  const usable = (e: Edge) => e.factor < Infinity;
  let hit = nearestEdge(g, x, y, usable), leaving = false;
  if (careful && hit.edge >= 0 && g.edges[hit.edge].mark & PASSAGE) {
    // Yanındaki sokaktan mı yoksa gerçekten köprüden, tünelden mi çıkıyor?
    const street = nearestEdge(g, x, y, (e) => usable(e) && !(e.mark & PASSAGE));
    if (street.dist > hit.dist + 10) leaving = true; else hit = street;
  }
  if (hit.edge < 0 || (careful && hit.dist > OFF_ROAD)) return null;
  const r = computeRouting(g, map.areas.map((a, i) => (open(i) ? a.src : [])), blocks, careful ? map.areas.map(handicap) : undefined);
  const { dir } = exitFrom(g, r, blocks, hit.edge, hit.s);
  if (!dir) return null;

  const pts = [x, y, hit.x, hit.y];
  let meters = hit.dist, effort = hit.dist, narrow = 0, low = 0, passage = 0, gates = 0, out = !leaving;
  const passed: { name: number; len: number }[] = [], way: Plan['way'] = [];
  const pass = (i: number, len: number) => {
    const e: Edge = graph.edges[i];
    meters += len;
    effort += len * e.factor;
    if (e.risk >= NARROW) narrow += len;
    if (e.low) low += len;
    if (e.mark & GATE) gates++;
    if (!(e.mark & PASSAGE)) out = true; else if (out) passage += len;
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
  if (careful && passage > 0) return null;
  const streets: string[] = [];
  for (const { name, len } of passed) {
    if (name >= 0 && len >= 20 && streets[streets.length - 1] !== map.names[name]) streets.push(map.names[name]);
  }
  return { area: r.area[node], meters, seconds: effort / walker.speed, narrow, low, passage, gates, leaving, pts, streets, way };
}

/** Bundan uzaktaki yol "en yakın sokak" diye söylenmez (m). */
const FAR_OFF = 250;
const SIDES = ['doğuda', 'kuzeydoğuda', 'kuzeyde', 'kuzeybatıda', 'batıda', 'güneybatıda', 'güneyde', 'güneydoğuda'];

/**
 * Sokağa uzak olduğu için yol verilmeyen kişiye haritadaki en yakın yol: adı (yoksa boş), kuş uçuşu uzaklığı ve yönü. Köprü ve
 * tünel, kapalı işaretlenen ve kişinin geçemeyeceği yol, yüksekteyken de alçak bölgedeki yol söylenmez. Başkası yoksa, nokta
 * denizdeyse ya da yol FAR_OFF'tan uzaksa null.
 */
export function nearestStreet(map: MapData, graph: Graph, x: number, y: number, walker: Walker, blocks: Blocks): { name: string; meters: number; side: string } | null {
  const wet = inLow(map, x, y), shut = new Set([...blocks.keys()].map((i) => graph.edges[i]));
  const hit = nearestEdge(graph, x, y, (e) => !(e.mark & PASSAGE) && (walker.stairs || (e.cls !== STEPS && !(e.mark & NO_WHEELS))) && (wet || !e.low) && !shut.has(e));
  const sea = map.land.length > 0 && !map.land.some((ring) => insidePolygon(ring, x * 10, y * 10));
  if (hit.edge < 0 || hit.dist > FAR_OFF || sea) return null;
  const turn = Math.round(Math.atan2(hit.y - y, hit.x - x) / (Math.PI / 4));
  return { name: map.names[graph.edges[hit.edge].name] ?? '', meters: hit.dist, side: SIDES[(turn + 8) % 8] };
}

export interface Advice {
  /** Önerilen: yakın ve bilinen risklerden uzak */
  best: Plan | null;
  /** Oraya gidilemezse */
  spare: Plan | null;
  /** Risklere bakmadan en yakın alan */
  nearest: Plan | null;
  /** Önerilen alana en kısa yol */
  direct: Plan | null;
  /** Yol verilmediyse nedeni: yakında yol yok; ancak köprü, tünel ya da alt geçitle varılıyor; hiç yol yok */
  why: '' | 'far' | 'passage' | 'none';
}

/**
 * Evin yerine göre öneri. `picked` 0 ya da büyükse o alana yol verir. Yeri ya da durumu doğrulanmamış alan
 * kendiliğinden önerilmez, yalnızca elle seçilebilir.
 */
export function advise(map: MapData, graph: Graph, x: number, y: number, walker: Walker, blocks: Blocks, open: (a: number) => boolean, picked = -1): Advice {
  const find = (s: Search) => planRoute(map, graph, x, y, walker, blocks, s);
  const good = (a: number) => open(a) && !doubtful(map.areas[a]);
  const best = (picked >= 0 && open(picked) && find({ open: (a) => a === picked, careful: true })) || find({ open: good, careful: true });
  const nearest = find({ open });
  if (!best) {
    const near = nearestEdge(graph, x, y, (e) => walker.stairs || (e.cls !== STEPS && !(e.mark & NO_WHEELS)));
    return { best, nearest, spare: null, direct: null, why: near.dist > OFF_ROAD ? 'far' : find({ open: good }) ? 'passage' : 'none' };
  }
  const [bx, by] = map.areas[best.area].c;
  const apart = (a: number) => a !== best.area && Math.hypot(map.areas[a].c[0] - bx, map.areas[a].c[1] - by) >= APART * 10;
  return {
    best, nearest, direct: find({ open: (a) => a === best.area }), why: '',
    spare: find({ open: (a) => good(a) && apart(a), careful: true, avoid: new Set(best.way.slice(1).map((w) => w[0])) }),
  };
}
