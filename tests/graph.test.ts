import { describe, expect, it } from 'vitest';
import { blockIntervals, buildGraph, nearestEdge } from '../src/sim/graph';
import { computeRouting } from '../src/sim/routing';
import { tinyMap } from './helpers';

// 0 --100-- 1 --100-- 2(alan), ayrıca 0'dan 2'ye 300 m'lik dolambaç: 0-3-2
const map = tinyMap({
  nodes: [[0, 0], [100, 0], [200, 0], [100, 112]],
  edges: [[0, 1], [1, 2], [0, 3], [3, 2]],
  homes: [[0, 10]], areas: [[2]],
});

describe('yol ağı', () => {
  it('en yakın yolu ve yol üstündeki konumu bulur', () => {
    const hit = nearestEdge(buildGraph(map), 40, 5);
    expect(hit.edge).toBe(0);
    expect(hit.s).toBeCloseTo(40);
    expect(hit.dist).toBeCloseTo(5);
  });

  it('enkaz dairesinin kestiği aralığı verir', () => {
    const g = buildGraph(map);
    const b = blockIntervals(g, [{ x: 50, y: 0, r: 15 }]);
    expect(b.get(0)![0][0]).toBeCloseTo(35);
    expect(b.get(0)![0][1]).toBeCloseTo(65);
    expect(b.has(1)).toBe(false);
  });

  it('yan yana iki yolu tek enkaz birlikte keser', () => {
    const g = buildGraph(tinyMap({ nodes: [[0, 0], [100, 0], [0, 8], [100, 8]], edges: [[0, 1], [2, 3], [0, 2]], homes: [], areas: [[1]] }));
    expect([...blockIntervals(g, [{ x: 50, y: 0, r: 15 }]).keys()].sort()).toEqual([0, 1]);
  });

  it('çakışan enkazların aralıklarını birleştirir', () => {
    const b = blockIntervals(buildGraph(map), [{ x: 40, y: 0, r: 15 }, { x: 60, y: 0, r: 15 }]);
    expect(b.get(0)).toHaveLength(1);
  });
});

describe('rota', () => {
  it('kısa yolu, o kapanınca dolambacı seçer', () => {
    const g = buildGraph(map);
    expect(computeRouting(g, [[2]], new Map()).cost[0]).toBeCloseTo(200);
    const b = blockIntervals(g, [{ x: 50, y: 0, r: 15 }]);
    expect(computeRouting(g, [[2]], b).cost[0]).toBeCloseTo(2 * Math.hypot(100, 112), 1);
  });

  it('merdiveni iki kat uzun sayar', () => {
    const g = buildGraph(tinyMap({ nodes: [[0, 0], [100, 0]], edges: [[0, 1, 7]], homes: [], areas: [[1]] }));
    expect(computeRouting(g, [[1]], new Map()).cost[0]).toBeCloseTo(200);
  });

  it('açık alan yoksa her yer ulaşılamazdır', () => {
    const r = computeRouting(buildGraph(map), [], new Map());
    expect([...r.cost].every((c) => c === Infinity)).toBe(true);
  });
});
