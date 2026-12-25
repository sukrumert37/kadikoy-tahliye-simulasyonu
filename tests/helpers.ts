import type { MapData } from '../src/sim/types';

/** Merkezleri verilen küçük evler ve düz yollarla elle kurulmuş harita. Birimler metre. */
export function tinyMap(opts: {
  nodes: [number, number][];
  edges: [number, number, number?, number?, number?][]; // u, v, sınıf, enkaz riski, işaretler
  homes: [number, number][];
  areas: number[][]; // her alanın giriş düğümleri
}): MapData {
  const d = (v: number) => Math.round(v * 10);
  const sq = (x: number, y: number) => [d(x - 5), d(y - 5), d(x + 5), d(y - 5), d(x + 5), d(y + 5), d(x - 5), d(y + 5)];
  return {
    meta: { region: 'test', place: 'Test', date: '2026-01-01', official: '', bounds: [-10000, -10000, 10000, 10000], origin: [41, 29], perDegree: [84000, 111000], buildings: opts.homes.length, buildingsWithLevels: 0 },
    names: [],
    nodes: opts.nodes.flatMap(([x, y]) => [d(x), d(y)]),
    edges: opts.edges.map(([u, v, c = 3, risk = 0, mark = 0]) => [u, v, c, 70, -1, [...opts.nodes[u], ...opts.nodes[v]].map(d), risk, mark]),
    buildings: opts.homes.map(([x, y]) => [100, 30, 1, sq(x, y), [], 0, 0, '0000']),
    land: [], greens: [], water: [], plazas: [], places: [], trees: [], rails: [], crossings: [], low: [], outside: [], district: [], border: [], evac: [], ground: { step: 2000, nx: 2, z: [20, 20, 20, 20] },
    areas: opts.areas.map((src, i) => {
      const [x, y] = opts.nodes[src[0]];
      return { name: `Alan ${i}`, no: i, kind: 'park', m2: 2000, coastal: false, elev: 20, low: false, c: [d(x), d(y)], src, polys: [sq(x, y)] };
    }),
  };
}
