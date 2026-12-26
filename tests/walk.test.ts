import { describe, expect, it } from 'vitest';
import { buildGraph, nearestEdge, PASSAGE, pointAt } from '../src/sim/graph';
import { planRoute, WALKERS } from '../src/sim/plan';
import { insidePolygon, rng } from '../src/sim/random';
import type { MapData } from '../src/sim/types';
import { closeAhead, closureBlocks, standing, type Closure } from '../src/sim/walk';
import { tinyMap } from './helpers';

const all = import.meta.glob<{ default: unknown }>(['../src/data/*.json', '!../src/data/bolgeler.json'], { eager: true });
const [adult] = WALKERS, any = () => true;
const homesOf = (m: MapData) => m.buildings.filter((b) => b[2] && m.district.some((d) => insidePolygon(d, b[3][0], b[3][1])));
// 0 --100-- 1 --100-- 2(alan 0); 1'den kuzeye 3, oradan alana dolambaç
const map = tinyMap({ nodes: [[0, 0], [100, 0], [200, 0], [100, 80], [200, 80]], edges: [[0, 1], [1, 2], [1, 3], [3, 4], [4, 2]], homes: [], areas: [[2]] });
const g = buildGraph(map);
const go = (x: number, y: number, list: Closure[]) => {
  const [px, py] = standing(g, list, x, y, any);
  return planRoute(map, g, px, py, adult, closureBlocks(list), { open: any });
};

describe('yürürken kapalı yol', () => {
  it('kavşağa yakınken sonraki sokağı kapatır ve yan sokaktan dolaştırır', () => {
    const c = closeAhead(go(97, 1, [])!.way)!;
    expect(c).toEqual({ edge: 1, from: 3, to: 33, dir: 1 });
    const round = go(97, 1, [c])!;
    expect(round.way.map((w) => w[0])).toEqual([0, 2, 3, 4]);
    expect(round.meters).toBeCloseTo(3 + 80 + 100 + 80 + 1, 6);
  });

  it('sokağın ortasındayken önündeki kısmı kapatır, geri döndürür', () => {
    const c = closeAhead(go(120, 0, [])!.way)!;
    expect(c).toEqual({ edge: 1, from: 23, to: 53, dir: 1 });
    expect(go(120, 0, [c])!.way[0]).toEqual([1, 20, 0]);
  });

  it('konum oynayıp kapalı kısmın içine ya da ötesine düşse de yol vermeyi sürdürür', () => {
    const c = closeAhead(go(120, 0, [])!.way)!;
    expect(standing(g, [c], 130, 2, any)[0]).toBeCloseTo(122.5, 6);
    expect(go(130, 2, [c])!.way[0][2]).toBe(0);
    // Engeli gerçekten aşan kişi yoluna devam eder
    expect(go(170, 0, [c])!.way).toEqual([[1, 70, 100]]);
  });

  it('ters yönden gelirken de geldiği yana çeker', () => {
    const back = tinyMap({ nodes: [[0, 0], [100, 0]], edges: [[0, 1]], homes: [], areas: [[0]] }), b = buildGraph(back);
    const c = closeAhead(planRoute(back, b, 80, 0, adult, new Map(), { open: any })!.way)!;
    expect(c).toEqual({ edge: 0, from: 47, to: 77, dir: -1 });
    expect(standing(b, [c], 60, 0, any)[0]).toBeCloseTo(77.5, 6);
    expect(planRoute(back, b, 80, 0, adult, closureBlocks([c]), { open: any })).toBeNull();
  });

  it('alanın dibinde kapatacak yol yoktur; üst üste kapatmalar birleşir', () => {
    expect(closeAhead(go(196, 0, [])!.way)).toBeNull();
    expect(closureBlocks([{ edge: 4, from: 10, to: 40, dir: 1 }, { edge: 4, from: 30, to: 60, dir: 1 }, { edge: 2, from: 1, to: 2, dir: -1 }]))
      .toEqual(new Map([[4, [[10, 60]]], [2, [[1, 2]]]]));
  });

  it('kapalı parçanın öbür ucundaki kavşağa dolaşıp gelen kişi o parçadan geçirilmez', () => {
    const c = closeAhead(go(20, 0, [])!.way)!; // 0-1 parçasının sonu, 1. kavşağa kadar kapalı değil
    const corner = closeAhead([[0, 90, 100]])!;
    expect(c.to).toBeLessThan(g.edges[0].len);
    expect(corner.to).toBeLessThan(g.edges[0].len);
    for (const list of [[c], [corner]]) for (const [e, a, b] of go(100, 0, list)!.way) for (const k of list) {
      if (k.edge === e) expect(Math.min(a, b) >= k.to || Math.max(a, b) <= k.from).toBe(true);
    }
  });

  it.each(Object.keys(all))('gerçek haritada art arda "önüm kapalı" hiçbir zaman kapalı yerden geçirmez: %s', (file) => {
    const real = all[file].default as unknown as MapData, rg = buildGraph(real), r = rng(21), homes = homesOf(real);
    let rerouted = 0;
    for (let k = 0; k < 40; k++) {
      const p = homes[Math.floor(r() * homes.length)][3], list: Closure[] = [];
      let me = [p[0] / 10, p[1] / 10];
      for (let n = 0; n < 6; n++) {
        const [x, y] = standing(rg, list, me[0], me[1], any), blocks = closureBlocks(list);
        const plan = planRoute(real, rg, x, y, adult, blocks, { open: any, careful: true });
        if (!plan) break;
        for (const [e, a, b] of plan.way) for (const c of list) if (c.edge === e) expect(Math.min(a, b) >= c.to - 1e-6 || Math.max(a, b) <= c.from + 1e-6).toBe(true);
        if (n) rerouted++;
        const c = closeAhead(plan.way);
        if (!c) break;
        expect(c.to).toBeLessThanOrEqual(rg.edges[c.edge].len + 1e-6);
        expect(c.from).toBeGreaterThanOrEqual(-1e-6);
        list.push(c);
        // Dolaşıp biraz yürüdükten sonra yeni bir engelle karşılaşsın
        const next = planRoute(real, rg, ...standing(rg, list, me[0], me[1], any), adult, closureBlocks(list), { open: any, careful: true });
        if (next) { const at = 2 * Math.floor(r() * (next.pts.length / 2)); me = next.pts.slice(at, at + 2); }
      }
    }
    expect(rerouted).toBeGreaterThan(50);
  });

  it.each(Object.keys(all))('"yol yok" yalnızca gerçekten çıkış yoksa söylenir (ayrı bir aramayla denetlenir): %s', (file) => {
    const real = all[file].default as unknown as MapData, rg = buildGraph(real), r = rng(5), homes = homesOf(real);
    const near: number[][] = Array.from({ length: real.nodes.length / 2 }, () => []);
    rg.edges.forEach((e, i) => { near[e.u].push(i); near[e.v].push(i); });
    const goal = new Set(real.areas.reduce<number[]>((l, a) => l.concat(a.src), []));
    const reach = (edge: number, s: number, c: Closure) => {
      const cut = (i: number, a: number, b: number) => i === c.edge && Math.min(a, b) < c.to && Math.max(a, b) > c.from;
      const e = rg.edges[edge], queue = (cut(edge, 0, s) ? [] : [e.u]).concat(cut(edge, s, e.len) ? [] : [e.v]), seen = new Set(queue);
      while (queue.length) {
        const n = queue.pop()!;
        if (goal.has(n)) return true;
        for (const i of near[n]) {
          const x = rg.edges[i], m = x.u === n ? x.v : x.u;
          if (!(x.mark & PASSAGE) && !cut(i, 0, x.len) && !seen.has(m)) { seen.add(m); queue.push(m); }
        }
      }
      return false;
    };
    let tried = 0;
    for (let k = 0; k < 100; k++) {
      const p = homes[Math.floor(r() * homes.length)][3], plan = planRoute(real, rg, p[0] / 10, p[1] / 10, adult, new Map(), { open: any, careful: true });
      if (!plan) continue;
      const rest = plan.way.slice(Math.floor(r() * plan.way.length)), c = closeAhead(rest), [edge, from] = rest[0], me = [0, 0];
      if (!c) continue;
      pointAt(rg.edges[edge], from, me);
      const [x, y] = standing(rg, [c], me[0], me[1], any);
      if (!planRoute(real, rg, x, y, adult, closureBlocks([c]), { open: any, careful: true })) expect(reach(edge, from, c), JSON.stringify([edge, from, c])).toBe(false);
      tried++;
    }
    expect(tried).toBeGreaterThan(60);
  });

  it('yolun parçaları uç uca eklenir ve toplamı uzunluğu verir', () => {
    const plan = go(20, 30, [])!, hit = nearestEdge(g, 20, 30);
    expect(plan.way.reduce((a, [, from, to]) => a + Math.abs(to - from), hit.dist)).toBeCloseTo(plan.meters, 6);
  });
});
