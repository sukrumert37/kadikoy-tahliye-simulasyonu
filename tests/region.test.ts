import { describe, expect, it } from 'vitest';
import list from '../src/data/bolgeler.json';
import official from '../tools/resmi_alanlar.json';
import { buildGraph, nearestEdge, NO_WHEELS, PASSAGE, STEPS } from '../src/sim/graph';
import { advise, APART, doubtful, OFF_ROAD, planRoute, unsafe, WALKERS } from '../src/sim/plan';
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
    expect(tight / tried).toBeLessThan(0.06); // yalnızca ilçenin uçları ve kıyısı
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
      const same = official.alanlar.find((b) => b.no !== a.no && shown.has(b.no) && (b.ad === a.ad || JSON.stringify(b.sinir) === JSON.stringify(a.sinir)));
      expect(same || twin.has(a.no), `${a.no} ${a.ad}`).toBeTruthy();
    }
  });
});

describe.each(regions.map((r, i) => [r.id, r, maps[i]] as const))('%s haritası', (id, region, map) => {
  const graph = buildGraph(map), listed = new Map(official.alanlar.map((a) => [a.no, a as { ad: string; uyari?: string; dayanak: string }]));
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
      expect([a.name, a.note, !!a.guess]).toEqual([listed.get(a.no)!.ad, listed.get(a.no)!.uyari, listed.get(a.no)!.dayanak !== 'ad']);
      expect(insidePolygon(a.polys[0], a.c[0], a.c[1])).toBe(true);
      expect(a.m2, a.name).toBeGreaterThan(80);
      expect(a.src.length).toBeGreaterThan(0);
      if (a.elev < 9) expect(a.low || a.coastal || !inLow(map, a.c[0] / 10, a.c[1] / 10), a.name).toBe(true);
      expect(planRoute(map, graph, home[0] / 10, home[1] / 10, adult, new Map(), { open: (k) => k === i }), a.name).not.toBeNull();
    });
  });

  it('aynı yer iki ayrı alan sayılmaz', () => {
    map.areas.forEach((a, i) => map.areas.forEach((b, j) => {
      if (j <= i) return;
      expect(insidePolygon(b.polys[0], a.c[0], a.c[1]) && insidePolygon(a.polys[0], b.c[0], b.c[1]), `${a.name} ${a.no} ile ${b.no}`).toBe(false);
    }));
  });

  it('evlerden öneri güvenlik kurallarına uyar: önerilen, yedek ve "önüm kapalı" yollarında', () => {
    const r = rng(11), all = () => true;
    let tried = 0, none = 0;
    const homes = map.buildings.filter((b) => b[2] && map.district.some((d) => insidePolygon(d, b[3][0], b[3][1]))); // komşu ilçelerin alanları haritada yok
    for (let k = 0; k < 90; k++) {
      const p = homes[Math.floor(r() * homes.length)][3], [x, y] = [p[0] / 10, p[1] / 10], who = WALKERS[k % 3];
      const a = advise(map, graph, x, y, who, new Map(), all);
      if (!a.best) { // yol verilmiyorsa nedeni söylenir
        expect(a.why).not.toBe('');
        expect(a.spare).toBeNull();
        if (a.why === 'far') expect(nearestEdge(graph, x, y, (e) => who.stairs || (e.cls !== STEPS && !(e.mark & NO_WHEELS))).dist).toBeGreaterThan(OFF_ROAD);
        none++;
        continue;
      }
      tried++;
      const second = a.best.way[Math.min(1, a.best.way.length - 1)][0];
      const round = advise(map, graph, x, y, who, new Map([[second, [[0, graph.edges[second].len]]]]), all);
      for (const plan of [a.best, a.spare, round.best, round.spare]) {
        if (!plan) continue;
        const area = map.areas[plan.area];
        expect(doubtful(area), area.name).toBe(false);
        expect(plan.passage).toBe(0);
        if (!plan.leaving) for (const [e] of plan.way) expect(graph.edges[e].mark & PASSAGE).toBe(0);
        if (!who.stairs) for (const [e] of plan.way) expect(graph.edges[e].cls === STEPS || !!(graph.edges[e].mark & NO_WHEELS)).toBe(false);
        expect(plan.pts.every(Number.isFinite)).toBe(true);
        expect(Math.hypot(plan.pts[2] - x, plan.pts[3] - y)).toBeLessThanOrEqual(OFF_ROAD);
        expect(plan.seconds).toBeGreaterThanOrEqual(plan.meters / who.speed - 1e-6);
      }
      expect(unsafe(map.areas[a.best.area]), 'yüksekte alan varken alçaktaki önerilmez').toBe(false);
      if (a.spare) {
        const [p1, p2] = [map.areas[a.best.area].c, map.areas[a.spare.area].c];
        expect(Math.hypot(p1[0] - p2[0], p1[1] - p2[1]) / 10).toBeGreaterThanOrEqual(APART);
      }
    }
    expect(none).toBeLessThan(9);
    expect(tried).toBeGreaterThan(80);
  });

  it('yolu uzak ya da haritada yolu olmayan yerden yol çizmez', () => {
    const lost = [[x0 - 400, y0 - 400], [x1 + 400, y1 + 400], [x0 - 60, y0 + 100]].filter(([x, y]) => nearestEdge(graph, x, y).dist > OFF_ROAD);
    expect(lost.length).toBeGreaterThan(0);
    for (const [x, y] of lost) expect(advise(map, graph, x, y, adult, new Map(), () => true)).toMatchObject({ best: null, spare: null, why: 'far' });
  });
});
