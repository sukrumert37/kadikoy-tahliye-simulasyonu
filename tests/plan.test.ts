import { describe, expect, it } from 'vitest';
import raw from '../src/data/kadikoy.json';
import { blockIntervals, buildGraph, STEPS } from '../src/sim/graph';
import { planRoute, WALKERS } from '../src/sim/plan';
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
