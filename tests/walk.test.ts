import { describe, expect, it } from 'vitest';
import raw from '../src/data/kadikoy.json';
import { buildGraph, nearestEdge } from '../src/sim/graph';
import { planRoute, WALKERS } from '../src/sim/plan';
import { rng } from '../src/sim/random';
import type { MapData } from '../src/sim/types';
import { closeAhead, closureBlocks, standing, type Closure } from '../src/sim/walk';
import { tinyMap } from './helpers';

const [adult] = WALKERS, any = () => true;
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

  it('gerçek haritada art arda "önüm kapalı" hiçbir zaman kapalı yerden geçirmez', () => {
    const real = raw as unknown as MapData, rg = buildGraph(real), r = rng(21);
    let rerouted = 0;
    for (let k = 0; k < 25; k++) {
      const [, , , p] = real.buildings[Math.floor(r() * real.buildings.length)], list: Closure[] = [];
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
    expect(rerouted).toBeGreaterThan(60);
  });

  it('yolun parçaları uç uca eklenir ve toplamı uzunluğu verir', () => {
    const plan = go(20, 30, [])!, hit = nearestEdge(g, 20, 30);
    expect(plan.way.reduce((a, [, from, to]) => a + Math.abs(to - from), hit.dist)).toBeCloseTo(plan.meters, 6);
  });
});
