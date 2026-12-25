import { blockIntervals, buildGraph, nearestEdge, pointAt, type Graph } from './graph';
import { normal, pointInside, polygonArea, rng } from './random';
import { computeRouting, exitFrom, type Exit, type Routing } from './routing';
import type { Blocks, Debris, MapData } from './types';

export const enum Phase { Waiting, Walking, Trapped, Arrived }

export interface Counts { waiting: number; walking: number; trapped: number; arrived: number }

const SPEED = { mean: 1.34, sd: 0.26, min: 0.6, max: 2 }; // m/sn
const MAX_DELAY = 120; // sn, binadan çıkmaya başlamadan önce

/**
 * Kişileri yol ağı üstünde yürütür. Ekrandan habersizdir.
 *
 * Her kişinin konumu (yol parçası, baştan uzaklık) çiftidir. Kapanmalar değişmedikçe hızlar
 * sabit olduğundan kalan süre doğrudan hesaplanabilir: `forecast()` bunu yapar, `step()` ise
 * aynı sonuca adım adım varır.
 */
export class Simulation {
  readonly graph: Graph;
  readonly size: number;
  time = 0;

  readonly homeX: Float64Array;
  readonly homeY: Float64Array;
  readonly speed: Float64Array;
  readonly delay: Float64Array;
  /** Bina ortasından en yakın yola uzaklık */
  readonly approach: Float64Array;
  /** Alana varış anı (sn); varmadıysa Infinity */
  readonly arrival: Float64Array;
  readonly arrivedArea: Int32Array;

  private readonly edge: Int32Array;
  private readonly s: Float64Array;
  /** Yola çıkana kadar kalan süre (gecikme + binadan yola yürüyüş) */
  private readonly prep: Float64Array;
  private readonly spotX: Float64Array;
  private readonly spotY: Float64Array;
  private readonly start: { edge: Int32Array; s: Float64Array; prep: Float64Array };
  /** Enkazın kapattığı yol kısımları */
  blocks: Blocks = new Map();
  private routing: Routing;

  constructor(private readonly map: MapData, opts: { count: number; seed: number }) {
    const n = (this.size = opts.count);
    this.graph = buildGraph(map);
    const f = () => new Float64Array(n);
    this.homeX = f(); this.homeY = f(); this.speed = f(); this.delay = f(); this.approach = f();
    this.s = f(); this.prep = f(); this.spotX = f(); this.spotY = f();
    this.arrival = f().fill(Infinity);
    this.edge = new Int32Array(n);
    this.arrivedArea = new Int32Array(n).fill(-1);
    this.populate(opts.seed);
    this.start = { edge: this.edge.slice(), s: this.s.slice(), prep: this.prep.slice() };
    this.routing = this.route([]);
  }

  /** Kişileri konutlara taban alanı × kat oranında dağıtır. */
  private populate(seed: number): void {
    const r = rng(seed);
    const cum: number[] = [];
    let total = 0;
    for (const [, levels, housing, pts] of this.map.buildings) cum.push((total += housing * levels * polygonArea(pts)));
    for (let i = 0; i < this.size; i++) {
      const target = r() * total;
      let lo = 0, hi = cum.length - 1;
      while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] > target) hi = m; else lo = m + 1; }
      const pts = this.map.buildings[lo][3];
      let x = 0, y = 0;
      for (let k = 0; k < pts.length; k += 2) { x += pts[k]; y += pts[k + 1]; }
      x /= pts.length * 5; y /= pts.length * 5; // köşe ortalaması, dm → m
      const hit = nearestEdge(this.graph, x, y);
      this.homeX[i] = x; this.homeY[i] = y;
      this.edge[i] = hit.edge; this.s[i] = hit.s;
      this.approach[i] = hit.dist;
      this.speed[i] = Math.min(SPEED.max, Math.max(SPEED.min, SPEED.mean + SPEED.sd * normal(r)));
      this.delay[i] = r() * MAX_DELAY;
      this.prep[i] = this.delay[i] + hit.dist / this.speed[i];
    }
  }

  /** Aynı kişilerle başa döner; kapanmalar korunur. */
  reset(): void {
    this.time = 0;
    this.edge.set(this.start.edge);
    this.s.set(this.start.s);
    this.prep.set(this.start.prep);
    this.arrival.fill(Infinity);
    this.arrivedArea.fill(-1);
  }

  private route(closedAreas: number[]): Routing {
    return computeRouting(this.graph, this.map.areas.map((a, i) => (closedAreas.includes(i) ? [] : a.src)), this.blocks);
  }

  setClosures(debris: Debris[], closedAreas: number[]): void {
    this.blocks = blockIntervals(this.graph, debris);
    this.routing = this.route(closedAreas);
  }

  private exit(i: number): Exit {
    return exitFrom(this.graph, this.routing, this.blocks, this.edge[i], this.s[i]);
  }

  step(dt: number): void {
    for (let i = 0; i < this.size; i++) if (this.arrival[i] === Infinity) this.advance(i, dt);
    this.time += dt;
  }

  private advance(i: number, dt: number): void {
    let left = dt;
    if (this.prep[i] > 0) {
      const used = Math.min(left, this.prep[i]);
      this.prep[i] -= used;
      left -= used;
      if (this.prep[i] > 0) return;
    }
    const { edges } = this.graph;
    let { dir } = this.exit(i);
    while (dir !== 0) {
      const e = edges[this.edge[i]];
      const togo = ((dir < 0 ? this.s[i] : e.len - this.s[i]) * e.factor) / this.speed[i];
      if (togo > left) {
        this.s[i] += (dir * left * this.speed[i]) / e.factor;
        return;
      }
      left -= togo;
      const node = dir < 0 ? e.u : e.v;
      this.s[i] = dir < 0 ? 0 : e.len;
      if (this.routing.cost[node] === 0) {
        this.arrival[i] = this.time + dt - left;
        this.arrivedArea[i] = this.routing.area[node];
        this.pickSpot(i);
        return;
      }
      const ne = this.routing.next[node];
      dir = edges[ne].u === node ? 1 : -1;
      this.edge[i] = ne;
      this.s[i] = dir > 0 ? 0 : edges[ne].len;
    }
  }

  private pickSpot(i: number): void {
    const a = this.map.areas[this.arrivedArea[i]];
    const [x, y] = pointInside(a.polys[0], rng(i + 1), a.c);
    this.spotX[i] = x / 10; this.spotY[i] = y / 10;
  }

  phase(i: number): Phase {
    if (this.arrival[i] < Infinity) return Phase.Arrived;
    if (this.exit(i).dir === 0) return Phase.Trapped;
    return this.prep[i] > this.approach[i] / this.speed[i] ? Phase.Waiting : Phase.Walking;
  }

  counts(): Counts {
    const c = [0, 0, 0, 0];
    for (let i = 0; i < this.size; i++) c[this.phase(i)]++;
    return { waiting: c[0], walking: c[1], trapped: c[2], arrived: c[3] };
  }

  /** Kapanmalar böyle kalırsa herkesin varış anı (sn). */
  forecast(): number[] {
    return Array.from({ length: this.size }, (_, i) =>
      this.arrival[i] < Infinity ? this.arrival[i] : this.time + this.prep[i] + this.exit(i).cost / this.speed[i]);
  }

  /** Yolun ortasından en yakın açık alana yürüme süresi (sn); ulaşılamıyorsa Infinity. */
  walkFrom(edge: number): number {
    return exitFrom(this.graph, this.routing, this.blocks, edge, this.graph.edges[edge].len / 2).cost / SPEED.mean;
  }

  /** Çizim konumu (m). Varanlar girişten alanın içindeki yerlerine yürür. */
  position(i: number, out: number[]): void {
    pointAt(this.graph.edges[this.edge[i]], this.s[i], out);
    const mix = (x: number, y: number, t: number) => { out[0] += (x - out[0]) * t; out[1] += (y - out[1]) * t; };
    if (this.arrival[i] < Infinity) {
      const d = Math.hypot(this.spotX[i] - out[0], this.spotY[i] - out[1]);
      mix(this.spotX[i], this.spotY[i], d ? Math.min(1, ((this.time - this.arrival[i]) * this.speed[i]) / d) : 1);
    } else if (this.prep[i] > 0) {
      const walk = this.approach[i] / this.speed[i];
      mix(this.homeX[i], this.homeY[i], walk ? Math.min(1, this.prep[i] / walk) : 1);
    }
  }
}

/** Kişilerin `share` kadarının vardığı an; o kadar kişi varamıyorsa Infinity. */
export function arrivalAt(times: ArrayLike<number>, share: number): number {
  const sorted = Float64Array.from(times).sort();
  return sorted[Math.max(0, Math.ceil(share * sorted.length) - 1)];
}
