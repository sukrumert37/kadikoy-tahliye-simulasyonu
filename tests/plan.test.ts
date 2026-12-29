import { describe, expect, it } from 'vitest';
import raw from '../src/data/merkez.json';
import { blockIntervals, buildGraph, PASSAGE, STEPS } from '../src/sim/graph';
import { nearestStreet, planRoute, WALKERS } from '../src/sim/plan';
import { rng } from '../src/sim/random';
import { Simulation } from '../src/sim/simulation';
import type { MapData } from '../src/sim/types';
import { tinyMap } from './helpers';

const map = raw as unknown as MapData, graph = buildGraph(map);
const [adult, , wheel] = WALKERS;
const all = () => true;

describe('kişisel yol planı', () => {
  it('en yakın açık alanı, uzunluğu ve süreyi verir', () => {
    const m = tinyMap({ nodes: [[0, 0], [100, 0], [-300, 0]], edges: [[0, 1], [0, 2]], homes: [[0, 0]], areas: [[1], [2]] }), g = buildGraph(m);
    const near = planRoute(m, g, 20, 10, adult, new Map(), { open: all })!;
    expect(near.area).toBe(0);
    expect(near.meters).toBeCloseTo(90, 6);
    expect(near.seconds).toBeCloseTo(90 / 1.3, 6);
    expect(planRoute(m, g, 20, 10, adult, new Map(), { open: (a) => a !== 0 })!.area).toBe(1);
    expect(planRoute(m, g, 20, 10, adult, new Map(), { open: () => false })).toBeNull();
    // Enkaz yakındaki alanın yolunu kapatınca diğerine yönlendirir
    expect(planRoute(m, g, 20, 10, adult, blockIntervals(g, [{ x: 60, y: 0, r: 15 }]), { open: all })!.area).toBe(1);
  });

  it('gerçek haritada çizgi kesintisiz, uzunluğu tutarlı ve alanın girişinde bitiyor', () => {
    const r = rng(3), [x0, y0, x1, y1] = map.meta.bounds.map((v) => v / 10);
    for (let k = 0; k < 150; k++) {
      const w = WALKERS[k % 3], p = planRoute(map, graph, x0 + r() * (x1 - x0), y0 + r() * (y1 - y0), w, new Map(), { open: all });
      if (!p) { expect(w).toBe(wheel); continue; }
      let len = 0;
      for (let i = 2; i < p.pts.length; i += 2) len += Math.hypot(p.pts[i] - p.pts[i - 2], p.pts[i + 1] - p.pts[i - 1]);
      expect(Math.abs(len - p.meters)).toBeLessThan(0.01);
      expect(p.seconds).toBeGreaterThanOrEqual(p.meters / w.speed - 1e-6);
      const end = p.pts.slice(-2);
      expect(Math.min(...map.areas[p.area].src.map((n) => Math.hypot(map.nodes[2 * n] / 10 - end[0], map.nodes[2 * n + 1] / 10 - end[1])))).toBeLessThan(0.2);
    }
  });

  it('simülasyonla aynı alanı ve süreyi bulur', () => {
    const sim = new Simulation(map, { count: 60, seed: 11 }), f = sim.forecast();
    for (let i = 0; i < sim.size; i++) {
      const p = planRoute(map, graph, sim.homeX[i], sim.homeY[i], { name: '', speed: sim.speed[i], stairs: true }, new Map(), { open: all })!;
      expect(p.seconds + sim.delay[i]).toBeCloseTo(f[i], 5);
    }
  });

  it('tekerlekli sandalye yolu merdivenden geçmez', () => {
    const steps = new Set(graph.edges.filter((e) => e.cls === STEPS).map((e) => `${e.pts[0]},${e.pts[1]}|${e.pts[e.pts.length - 2]},${e.pts[e.pts.length - 1]}`));
    const m = tinyMap({ nodes: [[0, 0], [100, 0], [0, 300]], edges: [[0, 1], [0, 2]], homes: [[0, 0]], areas: [[1], [2]] });
    m.edges[0][2] = STEPS;
    const g = buildGraph(m);
    expect(steps.size).toBeGreaterThan(0);
    expect(planRoute(m, g, 0, 5, adult, new Map(), { open: all })!.area).toBe(0);
    expect(planRoute(m, g, 0, 5, wheel, new Map(), { open: all })!.area).toBe(1);
  });
});

describe('sokağa uzak yerde en yakın sokak', () => {
  // Kuzeyde köprü (en yakın), doğuda merdiven, güneyde sokak
  const map = tinyMap({ nodes: [[-100, 60], [100, 60], [70, -50], [70, 50], [-100, -80], [100, -80]], edges: [[0, 1, 3, 0, PASSAGE], [2, 3, STEPS], [4, 5]], homes: [], areas: [[5]] });
  map.names = ['Köprü', 'Merdiven', 'Sokak'];
  map.edges.forEach((e, i) => { e[4] = i; });
  const g = buildGraph(map), [adult, , wheels] = WALKERS;

  it('adını, uzaklığını ve yönünü verir; köprüyü ve kişinin geçemeyeceği yolu söylemez', () => {
    expect(nearestStreet(map, g, 0, 0, adult, new Map())).toEqual({ name: 'Merdiven', meters: 70, side: 'doğuda' });
    expect(nearestStreet(map, g, 0, 0, wheels, new Map())).toEqual({ name: 'Sokak', meters: 80, side: 'güneyde' });
    expect(nearestStreet(map, g, 0, 0, adult, new Map([[1, [[0, 100]]]]))!.name).toBe('Sokak');
  });

  it('yüksekteki kişiyi alçak bölgedeki sokağa göndermez', () => {
    const shore = tinyMap({ nodes: [[-100, -70], [100, -70]], edges: [[0, 1]], homes: [], areas: [[1]] });
    shore.low = [[[-2000, -2000, 2000, -2000, 2000, -300, -2000, -300]]];
    const h = buildGraph(shore);
    expect(nearestStreet(shore, h, 0, 0, adult, new Map())).toBeNull();
    expect(nearestStreet(shore, h, 0, -35, adult, new Map())!.meters).toBeCloseTo(35, 6);
  });

  it('denizdeki ya da çok uzaktaki noktaya sokak söylemez', () => {
    const coast = tinyMap({ nodes: [[0, 0], [0, 100]], edges: [[0, 1]], homes: [], areas: [[1]] }), h = buildGraph(coast);
    coast.land = [[-1000, -9000, 9000, -9000, 9000, 9000, -1000, 9000]]; // batısı deniz
    expect(nearestStreet(coast, h, 90, 50, adult, new Map())).not.toBeNull();
    expect(nearestStreet(coast, h, -120, 50, adult, new Map())).toBeNull();
    expect(nearestStreet(coast, h, 260, 50, adult, new Map())).toBeNull();
  });

  it('adı olmayan yolu adsız bildirir, sekiz yönü doğru ayırır', () => {
    const plain = tinyMap({ nodes: [[0, 0], [0, 10]], edges: [[0, 1]], homes: [], areas: [[1]] }), h = buildGraph(plain);
    const side = (x: number, y: number) => nearestStreet(plain, h, x, y, adult, new Map())!;
    expect(side(-80, 5).name).toBe('');
    expect([[0, -80], [-80, -80], [-80, 5], [-80, 90], [0, 90], [80, 90], [80, 5], [80, -80]].map(([x, y]) => side(x, y).side))
      .toEqual(['kuzeyde', 'kuzeydoğuda', 'doğuda', 'güneydoğuda', 'güneyde', 'güneybatıda', 'batıda', 'kuzeybatıda']);
  });
});
