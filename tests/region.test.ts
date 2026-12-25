import { describe, expect, it } from 'vitest';
import list from '../src/data/bolgeler.json';
import official from '../tools/resmi_alanlar.json';
import { buildGraph } from '../src/sim/graph';
import { advise, planRoute, unsafe, WALKERS } from '../src/sim/plan';
import { insidePolygon, rng } from '../src/sim/random';
import { bestRegion, betterRegion, margin, quarterAt, type Quarter, type Region } from '../src/sim/region';
import { inLow } from '../src/sim/terrain';
import type { MapData } from '../src/sim/types';

const regions = list.regions as Region[], quarters = list.quarters as unknown as Quarter[];
const raw = import.meta.glob<{ default: unknown }>('../src/data/*.json', { eager: true });
const maps = regions.map((r) => raw[`../src/data/${r.id}.json`].default as MapData);
const adult = WALKERS[0];

describe('bölgeler', () => {
  it('konuma göre seçilir: çevresi en geniş görünen bölge açılır', () => {
    expect(bestRegion(regions, 40.9852, 29.0268)!.id).toBe('merkez'); // Moda
    expect(bestRegion(regions, 40.9594, 29.0999)!.id).toBe('bostanci');
    expect(bestRegion(regions, 41.0045, 29.0344)!.id).toBe('kosuyolu');
    expect(bestRegion(regions, 41.2, 29.5)).toBeNull();
  });

  it('kenara yaklaşınca geçer, geçtikten sonra geri dönmez', () => {
    const r = rng(5);
    for (let k = 0; k < 4000; k++) {
      const lat = 40.95 + r() * 0.065, lon = 29.016 + r() * 0.095, open = regions[Math.floor(r() * regions.length)];
      const to = betterRegion(regions, open, lat, lon);
      if (!to) continue;
      expect(margin(to, lat, lon)).toBeGreaterThan(margin(open, lat, lon) + 100);
      expect(betterRegion(regions, to, lat, lon)).toBeNull();
    }
  });

  it('ilçedeki her yer en az bir bölgede çevresiyle görünür', () => {
    const r = rng(8);
    let tried = 0, tight = 0;
    while (tried < 3000) {
      const lat = 40.949 + r() * 0.067, lon = 29.017 + r() * 0.097;
      if (!quarterAt(quarters, lat, lon)) continue;
      tried++;
      const best = bestRegion(regions, lat, lon);
      expect(best, `${lat},${lon}`).not.toBeNull();
      if (margin(best!, lat, lon) < 350) tight++;
    }
    expect(tight / tried).toBeLessThan(0.03); // yalnızca ilçenin uçları
  });

  it('21 mahalle vardır; hepsinin ortası kendi sınırındadır', () => {
    expect(quarters.length).toBe(21);
    for (const [name, lat, lon] of quarters) expect(quarterAt(quarters, lat, lon)![0]).toBe(name);
  });

  it('yeri bilinen her resmî alan en az bir bölgede vardır', () => {
    const shown = new Set(maps.flatMap((m) => m.areas.map((a) => a.no)));
    const twin = new Set([129, 130]); // listede başka mahallede bir daha yazılan yerler bir kez gösterilir
    const missing = official.alanlar.filter((a) => !shown.has(a.no));
    for (const a of missing) {
      const same = official.alanlar.find((b) => b.no !== a.no && shown.has(b.no) && JSON.stringify(b.sinir) === JSON.stringify(a.sinir));
      expect(same || twin.has(a.no), `${a.no} ${a.ad}`).toBeTruthy();
    }
  });
});

describe.each(regions.map((r, i) => [r.id, r, maps[i]] as const))('%s haritası', (id, region, map) => {
  const graph = buildGraph(map), listed = new Map(official.alanlar.map((a) => [a.no, a as { ad: string; uyari?: string }]));
  const [x0, y0, x1, y1] = map.meta.bounds.map((v) => v / 10);

  it('çerçevesi bölge tanımıyla aynıdır, (0,0) ortasıdır', () => {
    expect(map.meta.region).toBe(id);
    const { origin, perDegree } = map.meta, [s, w, n, e] = region.box;
    expect(origin[0]).toBeCloseTo((s + n) / 2, 6);
    expect(origin[1]).toBeCloseTo((w + e) / 2, 6);
    expect(Math.abs((e - origin[1]) * perDegree[0] - x1)).toBeLessThan(0.2);
    expect(Math.abs((n - origin[0]) * perDegree[1] - y1)).toBeLessThan(0.2);
    expect(Math.abs(x0 + x1) + Math.abs(y0 + y1)).toBeLessThan(0.3);
  });

  it('sayılar geçerlidir ve çerçevenin içindedir', () => {
    expect(JSON.stringify(map)).not.toMatch(/null|NaN/);
    for (let k = 0; k < map.nodes.length; k += 2) {
      expect(Math.abs(map.nodes[k])).toBeLessThan(x1 * 10 + 2500);
      expect(Math.abs(map.nodes[k + 1])).toBeLessThan(y1 * 10 + 2500);
    }
    for (const b of map.buildings) if (!(b[0] >= 15 && b[0] < 2000 && b[1] >= 10 && b[3].length >= 6 && b[7].length === b[3].length / 2)) throw new Error(`bina ${b[3].slice(0, 2)}: ${b[0]} ${b[1]}`);
    for (const i of map.evac) expect(i).toBeLessThan(map.edges.length);
    for (const n of map.edges) expect(Math.max(n[0], n[1])).toBeLessThan(map.nodes.length / 2);
  });

  it('alanlar resmî listeyle aynıdır, içleri doğrudur ve ortadan ulaşılır', () => {
    expect(new Set(map.areas.map((a) => a.no)).size).toBe(map.areas.length);
    const home = map.buildings.reduce((a, b) => (Math.hypot(b[3][0], b[3][1]) < Math.hypot(a[3][0], a[3][1]) ? b : a))[3];
    map.areas.forEach((a, i) => {
      expect([a.name, a.note]).toEqual([listed.get(a.no)!.ad, listed.get(a.no)!.uyari]);
      expect(insidePolygon(a.polys[0], a.c[0], a.c[1])).toBe(true);
      expect(a.m2, a.name).toBeGreaterThan(80);
      expect(a.src.length).toBeGreaterThan(0);
      if (a.elev < 9) expect(a.low || a.coastal || !inLow(map, a.c[0] / 10, a.c[1] / 10), a.name).toBe(true);
      expect(planRoute(map, graph, home[0] / 10, home[1] / 10, adult, new Map(), { open: (k) => k === i }), a.name).not.toBeNull();
    });
  });

  it('rastgele evlerden öneri: ulaşılır, güvenli alan varken alçak alan önermez, süresi yola uyar', () => {
    const r = rng(11);
    let tried = 0;
    for (let k = 0; k < 60; k++) {
      const p = map.buildings[Math.floor(r() * map.buildings.length)][3], a = advise(map, graph, p[0] / 10, p[1] / 10, adult, new Map(), () => true);
      if (!a.best || !a.nearest || !a.direct) continue;
      tried++;
      expect(unsafe(map.areas[a.best.area])).toBe(false);
      expect(map.areas[a.best.area].kind).not.toBe('otopark');
      expect(a.nearest.seconds).toBeLessThanOrEqual(a.best.seconds + 1e-6);
      expect(a.best.seconds).toBeGreaterThanOrEqual(a.best.meters / adult.speed - 1e-6);
      expect(a.best.pts.every(Number.isFinite)).toBe(true);
    }
    expect(tried).toBeGreaterThan(54);
  });
});
