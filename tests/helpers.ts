import type { MapData } from '../src/sim/types';

/** Merkezleri verilen küçük evler ve düz yollarla elle kurulmuş harita. Birimler metre. */
export function tinyMap(opts: {
  nodes: [number, number][];
  edges: [number, number, number?][]; // u, v, sınıf
  homes: [number, number][];
  areas: number[][]; // her alanın giriş düğümleri
}): MapData {
  const d = (v: number) => Math.round(v * 10);
  const sq = (x: number, y: number) => [d(x - 5), d(y - 5), d(x + 5), d(y - 5), d(x + 5), d(y + 5), d(x - 5), d(y + 5)];
  return {
    meta: { place: 'Test', date: '2026-01-01', bounds: [-10000, -10000, 10000, 10000], origin: [41, 29], perDegree: [84000, 111000], buildings: opts.homes.length, buildingsWithLevels: 0 },
    names: [],
    nodes: opts.nodes.flatMap(([x, y]) => [d(x), d(y)]),
    edges: opts.edges.map(([u, v, c = 3]) => [u, v, c, 70, -1, [...opts.nodes[u], ...opts.nodes[v]].map(d)]),
    buildings: opts.homes.map(([x, y]) => [100, 30, 1, sq(x, y), [], 0, 0, '0000']),
    land: [], greens: [], water: [], plazas: [], places: [], trees: [], rails: [], crossings: [],
    areas: opts.areas.map((src, i) => {
      const [x, y] = opts.nodes[src[0]];
      return { name: `Alan ${i}`, kind: 'park', m2: 100, coastal: false, elev: 20, c: [d(x), d(y)], src, poly: sq(x, y) };
    }),
  };
}
