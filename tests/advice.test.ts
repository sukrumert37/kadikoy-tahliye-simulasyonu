import { describe, expect, it } from 'vitest';
import raw from '../src/data/merkez.json';
import official from '../tools/resmi_alanlar.json';
import { buildGraph, nearestEdge } from '../src/sim/graph';
import { advise, planRoute, unsafe, WALKERS, type Plan } from '../src/sim/plan';
import { insidePolygon, rng } from '../src/sim/random';
import { computeRouting } from '../src/sim/routing';
import { elevation, inLow } from '../src/sim/terrain';
import type { MapData } from '../src/sim/types';
import { tinyMap } from './helpers';

const map = raw as unknown as MapData, graph = buildGraph(map);
const [adult] = WALKERS;
const all = () => true;
/** Gerçekten yürünen parçalar; kavşaktan başlayan yolun sıfır uzunluktaki ilk parçası sayılmaz */
const walked = (p: Plan) => p.way.filter(([, from, to]) => from !== to).map((w) => w[0]);
const [x0, y0, x1, y1] = map.meta.bounds.map((v) => v / 10);

/** Ev ortada: solda 100 m'de Alan 0, sağda 300 m'de Alan 1 */
const line = () => tinyMap({ nodes: [[0, 0], [-100, 0], [300, 0]], edges: [[0, 1], [0, 2]], homes: [[0, 0]], areas: [[1], [2]] });

describe('yakın ve güvenli alan önerisi', () => {
  it('fark yoksa en yakını önerir, ötekini yedek gösterir', () => {
    const m = line(), a = advise(m, buildGraph(m), 0, 5, adult, new Map(), all);
    expect([a.best!.area, a.spare!.area, a.nearest!.area]).toEqual([0, 1, 0]);
  });

  it('yakındaki alan alçaktaysa uzaktaki yüksek alanı önerir', () => {
    const m = line();
    m.areas[0].low = true;
    const a = advise(m, buildGraph(m), 0, 5, adult, new Map(), all);
    expect([a.best!.area, a.spare!.area, a.nearest!.area]).toEqual([1, 0, 0]);
    // Yüksek alan kapalıysa alçak alan yine de gösterilir
    expect(advise(m, buildGraph(m), 0, 5, adult, new Map(), (i) => i === 0).best!.area).toBe(0);
  });

  it('dar sokak yerine biraz uzun ama geniş yolu seçer; süreyi gerçek uzunluktan hesaplar', () => {
    // 0→1 doğrudan 200 m ama iki yanı yüksek binalı; 0→2→1 dolambacı 240 m ve açık
    const y = Math.sqrt(120 ** 2 - 100 ** 2);
    const m = tinyMap({ nodes: [[0, 0], [200, 0], [100, y]], edges: [[0, 1, 3, 80], [0, 2], [2, 1]], homes: [], areas: [[1]] });
    const g = buildGraph(m), a = advise(m, g, 0, -5, adult, new Map(), all);
    expect(a.best!.narrow).toBe(0);
    expect(a.best!.meters).toBeCloseTo(245, 0);
    expect(a.best!.seconds).toBeCloseTo(a.best!.meters / adult.speed, 6);
    expect(a.direct!.narrow).toBeCloseTo(200, 6);
    expect(a.direct!.meters).toBeCloseTo(205, 6);
  });

  it('köprü, tünel ya da alt geçitten geçirmez: dolaşır, dolaşamıyorsa yol vermez ve nedenini söyler', () => {
    // 0→1 köprüden 100 m; 0→2→1 dolambacı 400 m
    const m = tinyMap({ nodes: [[0, 0], [100, 0], [50, 180]], edges: [[0, 1, 3, 0, 1], [0, 2], [2, 1]], homes: [], areas: [[1]] }), g = buildGraph(m);
    const a = advise(m, g, -20, 0, adult, new Map(), all);
    expect(walked(a.best!)).toEqual([1, 2]);
    expect(a.best!.passage).toBe(0);
    expect(a.direct!.passage).toBeCloseTo(100, 6);
    // Dolambaç da kapanırsa: "önüm kapalı" köprüye yönlendirmemeli
    expect(advise(m, g, -20, 0, adult, new Map([[1, [[40, 60]]]]), all)).toMatchObject({ best: null, spare: null, why: 'passage' });
  });

  it('köprünün üstündeki kişi köprüden çıkarılır, sonrasında başka köprüye sokulmaz', () => {
    const m = tinyMap({ nodes: [[0, 0], [200, 0], [400, 0], [600, 0]], edges: [[0, 1, 3, 0, 1], [1, 2], [2, 3, 3, 0, 1]], homes: [], areas: [[2], [3]] }), g = buildGraph(m);
    const a = advise(m, g, 60, 0, adult, new Map(), all);
    expect(a.best!.leaving).toBe(true);
    expect([a.best!.area, a.best!.passage]).toEqual([0, 0]);
    expect(a.spare).toBeNull();
  });

  it('yol 50 metreden uzaksa yol çizmez', () => {
    const m = line(), g = buildGraph(m);
    expect(advise(m, g, 0, 49, adult, new Map(), all).best).not.toBeNull();
    expect(advise(m, g, 0, 51, adult, new Map(), all)).toMatchObject({ best: null, why: 'far' });
  });

  it('yeri ya da durumu doğrulanmamış alan önerilmez, yalnızca elle seçilebilir', () => {
    for (const doubt of [{ guess: 1 }, { note: 'Şantiye' }, { kind: 'otopark' }]) {
      const m = line(), g = buildGraph(m);
      Object.assign(m.areas[0], doubt);
      const a = advise(m, g, 0, 5, adult, new Map(), all);
      expect([a.best!.area, a.spare, a.nearest!.area]).toEqual([1, null, 0]);
      expect(advise(m, g, 0, 5, adult, new Map(), all, 0).best!.area).toBe(0);
    }
  });

  it('yedek alan en az 300 m uzakta aranır ve yolu mümkünse başka sokaktan geçer', () => {
    // Alan 0 ve 1 yan yana; alan 2 uzakta. 2'ye ana yoldan (0-1) ya da biraz uzun yan yoldan (0-3-2) gidilir.
    const m = tinyMap({ nodes: [[0, 0], [150, 0], [250, 0], [600, 0], [300, 300]], edges: [[0, 1], [1, 2], [2, 3], [0, 4], [4, 3]], homes: [], areas: [[1], [2], [3]] }), g = buildGraph(m);
    const a = advise(m, g, -10, 0, adult, new Map(), all);
    expect([a.best!.area, a.spare!.area]).toEqual([0, 2]);
    const near = tinyMap({ nodes: [[0, 0], [150, 0], [250, 0]], edges: [[0, 1], [1, 2]], homes: [], areas: [[1], [2]] });
    expect(advise(near, buildGraph(near), -10, 0, adult, new Map(), all).spare).toBeNull();
  });

  it('yüksekten çıkanı alçak bölgeye indirmez, mecbursa ne kadar geçtiğini bildirir', () => {
    const y = 260;
    const m = tinyMap({ nodes: [[0, 0], [200, 0], [100, y]], edges: [[0, 1], [0, 2], [2, 1]], homes: [], areas: [[1]] });
    m.low = [[[400, -300, 1600, -300, 1600, 300, 400, 300]]]; // doğrudan yolun ortası
    const g = buildGraph(m), a = advise(m, g, -10, 0, adult, new Map(), all);
    expect(a.best!.low).toBe(0);
    expect(a.best!.meters).toBeGreaterThan(500);
    m.edges.splice(1, 2);
    expect(advise(m, buildGraph(m), -10, 0, adult, new Map(), all).best!.low).toBeGreaterThan(100);
  });

  it('tekerlekli sandalye, uygun değil diye işaretli yoldan geçmez; kapılı yol bildirilir', () => {
    const m = tinyMap({ nodes: [[0, 0], [100, 0], [0, 200], [100, 200]], edges: [[0, 1, 3, 0, 2], [0, 2], [2, 3], [3, 1, 3, 0, 4]], homes: [], areas: [[1]] }), g = buildGraph(m);
    expect(walked(advise(m, g, -10, 0, adult, new Map(), all).best!)).toEqual([0]);
    const a = advise(m, g, -10, 0, WALKERS[2], new Map(), all);
    expect(walked(a.best!)).toEqual([1, 2, 3]);
    expect(a.best!.gates).toBe(1);
  });

  it('elle seçilen alana yol verir; o alan kapalıysa öneriye döner', () => {
    const m = line(), g = buildGraph(m);
    expect(advise(m, g, 0, 5, adult, new Map(), all, 1).best!.area).toBe(1);
    expect(advise(m, g, 0, 5, adult, new Map(), (i) => i !== 1, 1).best!.area).toBe(0);
  });

  it('gerçek haritada her evden: öneri alçakta değil, en kısa yoldan aşırı uzun değil', () => {
    const r = rng(9);
    let tried = 0;
    for (let k = 0; k < 120; k++) {
      const [, , , p] = map.buildings[Math.floor(r() * map.buildings.length)], a = advise(map, graph, p[0] / 10, p[1] / 10, adult, new Map(), all);
      if (!a.best || !a.direct || !a.nearest) continue; // yolu uzak ya da ancak köprüyle ulaşılan yerler
      tried++;
      expect(unsafe(map.areas[a.best.area])).toBe(false);
      expect(a.spare!.area).not.toBe(a.best.area);
      expect(a.best.seconds).toBeGreaterThanOrEqual(a.direct.seconds - 1e-6); // en kısa yol, merdivenin yavaşlattığı süreye göredir
      if (!a.direct.passage && a.direct.low <= a.best.low) expect(a.best.meters).toBeLessThan(a.direct.meters * 1.8 + 60);
      expect(a.nearest.seconds).toBeLessThanOrEqual(a.direct.seconds + 1e-6);
      expect(a.best.narrow).toBeLessThanOrEqual(a.best.meters);
    }
    expect(tried).toBeGreaterThan(110);
  });

  it('alana eklenen pay yalnızca seçimi değiştirir', () => {
    const m = line(), g = buildGraph(m);
    expect(computeRouting(g, [[1], [2]], new Map()).area[0]).toBe(0);
    expect(computeRouting(g, [[1], [2]], new Map(), [500, 0]).area[0]).toBe(1);
  });
});

describe('harita verisi', () => {
  it('en yakın yol araması uzak yolları elese de aynı sonucu verir', () => {
    const r = rng(3);
    for (let k = 0; k < 250; k++) { // bir kısmı haritanın dışında
      const x = (x0 + r() * (x1 - x0)) * 1.3, y = (y0 + r() * (y1 - y0)) * 1.3, hit = nearestEdge(graph, x, y);
      let best = Infinity, first = -1;
      graph.edges.forEach((e, n) => { for (let i = 0; i + 1 < e.cum.length; i++) {
        const [ax, ay, bx, by] = [e.pts[2 * i], e.pts[2 * i + 1], e.pts[2 * i + 2], e.pts[2 * i + 3]], L = (bx - ax) ** 2 + (by - ay) ** 2 || 1;
        const t = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / L));
        const d = Math.hypot(x - (ax + t * (bx - ax)), y - (ay + t * (by - ay)));
        if (d < best) { best = d; first = n; }
      } });
      expect([hit.edge, hit.dist]).toEqual([first, best]);
    }
  });

  it('(0,0) çerçevenin tam ortasıdır; görünümler buna güvenir', () => {
    expect(Math.abs(map.meta.bounds[0] + map.meta.bounds[2])).toBeLessThanOrEqual(1);
    expect(Math.abs(map.meta.bounds[1] + map.meta.bounds[3])).toBeLessThanOrEqual(1);
  });

  it('bütün alanlar resmî listededir, girişleri kenarındadır ve ağa bağlıdır', () => {
    const listed = new Map(official.alanlar.map((a) => [a.no, a]));
    expect(new Set(map.areas.map((a) => a.no)).size).toBe(map.areas.length);
    for (const [i, a] of map.areas.entries()) {
      expect(a.name).toBe(listed.get(a.no)!.ad);
      expect(a.note).toBe((listed.get(a.no) as { uyari?: string }).uyari);
      expect(a.src.length).toBeGreaterThan(0);
      expect(insidePolygon(a.polys[0], a.c[0], a.c[1])).toBe(true);
      for (const n of a.src) expect(Math.min(...a.polys.flatMap((p) => edgeGaps(p, map.nodes[2 * n], map.nodes[2 * n + 1])))).toBeLessThan(600);
      expect(planRoute(map, graph, 0, 0, adult, new Map(), { open: (k) => k === i })).not.toBeNull();
    }
  });

  it('yükseklik ve alçak bölge birbiriyle uyumlu', () => {
    for (const a of map.areas) {
      expect(a.low).toBe(a.elev < 10);
      expect(inLow(map, a.c[0] / 10, a.c[1] / 10)).toBe(a.low);
    }
    expect(inLow(map, ...at(40.9826, 29.0268))).toBe(false); // Moda sırtı
    expect(inLow(map, ...at(40.9893, 29.0345))).toBe(true); // Kurbağalıdere, Kuşdili
    expect(elevation(map, ...at(40.9826, 29.0268))).toBeGreaterThan(20);
    expect(elevation(map, ...at(40.9893, 29.0345))).toBeLessThan(8);
  });

  it('harita dışındaki alanlar gerçekten dışarıda ama yakındadır', () => {
    for (const [, x, y] of map.outside) {
      const out = Math.max(x0 - x / 10, x / 10 - x1, y0 - y / 10, y / 10 - y1);
      expect(out).toBeGreaterThan(0);
      expect(out).toBeLessThan(1600);
    }
  });
});

const at = (lat: number, lon: number): [number, number] => [(lon - map.meta.origin[1]) * map.meta.perDegree[0], (lat - map.meta.origin[0]) * map.meta.perDegree[1]];

/** Noktanın çokgen kenarlarına uzaklıkları (dm) */
function edgeGaps(p: number[], x: number, y: number): number[] {
  if (insidePolygon(p, x, y)) return [0];
  return Array.from({ length: p.length / 2 }, (_, i) => {
    const [ax, ay, bx, by] = [p[2 * i], p[2 * i + 1], p[(2 * i + 2) % p.length], p[(2 * i + 3) % p.length]];
    const L = (bx - ax) ** 2 + (by - ay) ** 2 || 1, t = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / L));
    return Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay));
  });
}
