import { describe, expect, it } from 'vitest';
import list from '../src/data/bolgeler.json';
import areaList from '../tools/alan_listesi.txt?raw';
import atasehirList from '../tools/alan_listesi_atasehir.txt?raw';
import official from '../tools/resmi_alanlar.json';
import atasehir from '../tools/resmi_alanlar_atasehir.json';
import { buildGraph, nearestEdge, NO_WHEELS, PASSAGE, STEPS } from '../src/sim/graph';
import { advise, APART, doubtful, OFF_ROAD, planRoute, unsafe, WALKERS } from '../src/sim/plan';
import { insidePolygon, rng } from '../src/sim/random';
import { bestRegion, betterRegion, margin, quarterAt, reach, type Quarter, type Region } from '../src/sim/region';
import { elevation, inLow } from '../src/sim/terrain';
import type { MapData } from '../src/sim/types';

const regions = list.regions as Region[], quarters = list.quarters as unknown as Quarter[];
const raw = import.meta.glob<{ default: unknown }>('../src/data/*.json', { eager: true });
const maps = regions.map((r) => raw[`../src/data/${r.id}.json`].default as MapData);
const adult = WALKERS[0];
const kadikoyNames = new Set(official.alanlar.map((a) => a.ad));
interface Listed { ad: string; uyari?: string; dayanak: string; sinir: number[][][][] }
/** İki ilçenin resmî alanları, programın numarasıyla. Kadıköy'de de olan adın yanına ilçesi yazılır. */
const listed = new Map<number, Listed>((official.alanlar as unknown as (Listed & { no: number })[]).map((a) => [a.no, a] as [number, Listed])
  .concat((atasehir.alanlar as unknown as (Listed & { no: number })[]).map((a) => [a.no, { ...a, ad: kadikoyNames.has(a.ad) ? `${a.ad} (Ataşehir)` : a.ad }] as [number, Listed])));
const LOW = 12; // m, tools/build_data.py ile aynı

describe('bölgeler', () => {
  it('konuma göre seçilir: çevresi en geniş görünen bölge açılır', () => {
    expect(bestRegion(regions, 40.9852, 29.0268)!.id).toBe('merkez'); // Moda
    expect(bestRegion(regions, 40.9594, 29.0999)!.id).toBe('bostanci');
    expect(bestRegion(regions, 41.0045, 29.0344)!.id).toBe('kosuyolu');
    expect(bestRegion(regions, 40.9905, 29.1244)!.id).toBe('ataturk');
    expect(bestRegion(regions, 40.9835, 29.1850)!.id).toBe('ferhatpasa');
    expect(bestRegion(regions, 41.2, 29.5)).toBeNull();
  });

  it('kenara yaklaşınca geçer, geçtikten sonra geri dönmez', () => {
    const r = rng(5);
    for (let k = 0; k < 8000; k++) {
      const lat = 40.95 + r() * 0.065, lon = 29.016 + r() * 0.195, open = regions[Math.floor(r() * regions.length)];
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
      const lat = 40.949 + r() * 0.067, lon = 29.017 + r() * 0.192;
      if (!quarterAt(quarters, lat, lon)) continue;
      tried++;
      const best = bestRegion(regions, lat, lon);
      expect(best, `${lat},${lon}`).not.toBeNull();
      if (margin(best!, lat, lon) < 350) tight++;
    }
    expect(tight / tried).toBeLessThan(0.06); // yalnızca ilçelerin uçları ve kıyısı
  });

  it('internetsiz kullanım için ilçenin bütün bölgeleri ve değen komşular saklanır', () => {
    const ids = (id: string) => reach(regions, regions.find((r) => r.id === id)!).map((r) => r.id);
    expect(ids('merkez')).toEqual(['merkez', 'kosuyolu', 'goztepe', 'fenerbahce', 'sahrayicedit', 'erenkoy', 'bostanci']);
    for (const r of regions) for (const s of regions) if (s.district === r.district) expect(ids(r.id)).toContain(s.id);
    expect(ids('bostanci')).toContain('icerenkoy');
    expect(ids('ornek')).toContain('goztepe');
  });

  it('Kadıköy’ün 21, Ataşehir’in 17 mahallesi vardır; hepsinin ortası kendi sınırındadır', () => {
    expect([0, 1].map((d) => quarters.filter((q) => q[4] === d).length)).toEqual([21, 17]);
    expect(new Set(quarters.map((q) => q[0])).size).toBe(38);
    for (const [name, lat, lon] of quarters) expect(quarterAt(quarters, lat, lon)![0]).toBe(name);
  });

  it('yanında yol olmayan alanın girişi, az ötede sokak varken arkadaki servis yoluna bağlanmaz', () => {
    const SERVICE = 4, wrong: string[] = [];
    for (const m of maps) {
      const street = new Set<number>();
      for (const e of m.edges) if (e[2] !== SERVICE) { street.add(e[0]); street.add(e[1]); }
      const gap = (k: number, poly: number[]) => { // düğümün alan kenarına uzaklığı (m)
        let d = Infinity;
        for (let i = 0, j = poly.length - 2; i < poly.length; j = i, i += 2) {
          const ax = poly[j], ay = poly[j + 1], bx = poly[i] - ax, by = poly[i + 1] - ay, px = m.nodes[2 * k] - ax, py = m.nodes[2 * k + 1] - ay;
          const t = Math.max(0, Math.min(1, (px * bx + py * by) / (bx * bx + by * by || 1)));
          d = Math.min(d, Math.hypot(px - t * bx, py - t * by) / 10);
        }
        return d;
      };
      for (const a of m.areas) {
        if (a.src.length !== 1 || street.has(a.src[0])) continue;
        const far = (k: number) => Math.min(...a.polys.map((p) => gap(k, p))), own = far(a.src[0]);
        if (own <= 13) continue; // servis yolu alanın dibinden geçiyor
        if ([...street].some((k) => far(k) < own + 55)) wrong.push(`${m.meta.region} ${a.name}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('yeri bilinen her resmî alan en az bir bölgede vardır', () => {
    const shown = new Set(maps.flatMap((m) => m.areas.map((a) => a.no)));
    // 1052'nin noktası 1047 numaralı okulun bahçesinde: aynı yere ikinci tabela konmaz.
    expect([...listed].filter(([no]) => !shown.has(no)).map(([no]) => no)).toEqual([1052]);
    expect(shown.has(1047)).toBe(true);
  });

  it('belediyenin 24.04.2025 listesinin 152 sırası da vardır; çıkan alanlar gösterilmez, numaralar kaymaz', () => {
    const rows = areaList.split('\n').filter((l) => l && l[0] !== '#').map((l) => l.split('|').map((w) => w.trim()));
    expect(rows.map((r) => +r[1])).toEqual(Array.from({ length: 152 }, (_, i) => i + 1));
    expect(new Set(rows.map((r) => r[0])).size).toBe(152);
    expect(official.alanlar.length + official.yeri_bulunamayan.length).toBe(152);
    for (const map of maps) {
      const two = map.areas.some((a) => a.no > 1000), one = map.areas.some((a) => a.no < 1000);
      expect(map.meta.official).toBe(two && one ? '24.04.2025 (Kadıköy) ve 13.08.2026 (Ataşehir)' : two ? '13.08.2026' : '24.04.2025');
      for (const a of map.areas) expect([38, 45, 134]).not.toContain(a.no); // listeden çıkanlar
    }
    // Yarım kalan yürüyüş bu numarayla saklanır; kayarsa kişi başka bir alana yönlendirilir.
    const name = new Map(official.alanlar.map((a) => [a.no, a.ad]));
    expect([1, 48, 78, 153, 154, 155].map((n) => name.get(n))).toEqual(['Akasya Parkı', 'Moda Parkı', 'Özgürlük Parkı', '23 Nisan Parkı', 'Raket Tenis Kulübü', 'İhsan Sungu İlkokulu']);
    // Ad değişince tür kaybolmasın: "kapısı kilitli olabilir" uyarısı ve seçimdeki payı türe bağlı.
    const kind = new Map(official.alanlar.map((a) => [a.no, a.tur]));
    expect([39, 40, 41, 54, 74, 88, 105, 154].map((n) => kind.get(n))).toEqual(Array(8).fill('spor'));
  });

  it('Ataşehir’in 13.08.2026 listesinin 154 sırası da vardır; numaralar Kadıköy ile çakışmaz', () => {
    const rows = atasehirList.split('\n').filter((l) => l && l[0] !== '#').map((l) => l.split('|').map((w) => w.trim()));
    // 12, 13 ve 14. sıra haritada tek park; 1155 yalnızca belediyenin sayfasında var
    expect(rows.map((r) => +r[1]).filter(Boolean)).toEqual(Array.from({ length: 154 }, (_, i) => i + 1).filter((n) => n !== 13 && n !== 14));
    for (const r of rows) expect(+r[0]).toBe(r[1] === '-' ? 1155 : 1000 + +r[1]);
    expect(atasehir.alanlar.length + atasehir.yeri_bulunamayan.length).toBe(rows.length);
    expect(atasehir.yeri_bulunamayan.map((a) => a.no)).toEqual([1026]);
    expect(Math.max(...official.alanlar.map((a) => a.no))).toBeLessThan(1000);
  });

  it('sınırı bilinmeyen alan büyüklüğü varmış gibi gösterilmez, önerilmez', () => {
    let points = 0;
    for (const m of maps) for (const a of m.areas) {
      if (listed.get(a.no)!.sinir.length) { expect(a.m2, a.name).toBeGreaterThan(80); continue; }
      points++;
      expect([a.m2, doubtful(a), /^Sınırı bilinmiyor/.test(a.note!)], a.name).toEqual([0, true, true]);
    }
    expect(points).toBeGreaterThan(60);
  });

  it('sayfadaki ilçe bilgisi listelerle aynıdır', () => {
    for (const [d, file] of [[list.districts[0], official], [list.districts[1], atasehir]] as const) {
      const all = file.alanlar as unknown as Listed[];
      expect(d).toMatchObject({ date: file.tarih, url: file.adres, areas: all.length, points: all.filter((a) => !a.sinir.length).length });
    }
    expect(list.districts[0].guessed).toBe(official.alanlar.filter((a) => a.dayanak !== 'ad').length);
    expect(list.districts[1].guessed).toBe(0);
  });
});

describe.each(regions.map((r, i) => [r.id, r, maps[i]] as const))('%s haritası', (id, region, map) => {
  const graph = buildGraph(map);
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
    for (const b of map.buildings) if (!(b[0] >= 15 && b[0] < 2200 && b[1] >= 10 && b[3].length >= 6 && b[7].length === b[3].length / 2)) throw new Error(`bina ${b[3].slice(0, 2)}: ${b[0]} ${b[1]}`);
    for (const i of map.evac) expect(i).toBeLessThan(map.edges.length);
    for (const n of map.edges) expect(Math.max(n[0], n[1])).toBeLessThan(map.nodes.length / 2);
  });

  it('alanlar resmî listeyle aynıdır, içleri doğrudur ve ortadan ulaşılır', () => {
    expect(new Set(map.areas.map((a) => a.no)).size).toBe(map.areas.length);
    const home = map.buildings.reduce((a, b) => (Math.hypot(b[3][0], b[3][1]) < Math.hypot(a[3][0], a[3][1]) ? b : a))[3];
    map.areas.forEach((a, i) => {
      expect([a.name, a.note, !!a.guess]).toEqual([listed.get(a.no)!.ad, listed.get(a.no)!.uyari, a.no < 1000 && listed.get(a.no)!.dayanak !== 'ad']);
      expect(insidePolygon(a.polys[0], a.c[0], a.c[1])).toBe(true);
      expect(a.src.length).toBeGreaterThan(0);
      if (a.elev < LOW) expect(a.low, `${a.name} ${a.elev} m`).toBe(true);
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

describe('alçak bölge', () => {
  const dry = (m: MapData, x: number, y: number) => m.land.some((p) => insidePolygon(p, x * 10, y * 10));
  /** İlçenin her 80 metresi: [enlem, boylam, o noktayı gösteren bölgelerin sonuçları] */
  const spots: { lat: number; lon: number; seen: { id: string; low: boolean; z: number }[] }[] = [];
  for (let lat = 40.9495; lat < 41.013; lat += 0.00072) for (let lon = 29.0175; lon < 29.207; lon += 0.00095) {
    const seen = maps.map((m) => ({ m, x: (lon - m.meta.origin[1]) * m.meta.perDegree[0], y: (lat - m.meta.origin[0]) * m.meta.perDegree[1] }))
      .filter(({ m, x, y }) => Math.abs(x) < m.meta.bounds[2] / 10 - 30 && Math.abs(y) < m.meta.bounds[3] / 10 - 30 && dry(m, x, y))
      .map(({ m, x, y }) => ({ id: m.meta.region, low: inLow(m, x, y), z: elevation(m, x, y) }));
    if (seen.length) spots.push({ lat, lon, seen });
  }

  it('denize uzak görünen bölgede de işaretlenir: belirgin alçak yer atlanmaz', () => {
    expect(spots.length).toBeGreaterThan(3000);
    // Yükseklik ızgarası 40 m aralıklıdır; falezde nokta bölgenin kenarına düşebilir, bu yüzden 20 m çevresinde aranır
    const beside = (id: string, lat: number, lon: number) => { const m = maps.find((q) => q.meta.region === id)!;
      const x = (lon - m.meta.origin[1]) * m.meta.perDegree[0], y = (lat - m.meta.origin[0]) * m.meta.perDegree[1];
      return [[20, 0], [-20, 0], [0, 20], [0, -20], [14, 14], [-14, 14], [14, -14], [-14, -14]].some(([dx, dy]) => inLow(m, x + dx, y + dy)); };
    const missed = spots.flatMap((s) => s.seen.filter((v) => v.z < LOW - 2 && !v.low && !beside(v.id, s.lat, s.lon)).map((v) => `${v.id} ${s.lat.toFixed(4)},${s.lon.toFixed(4)} ${v.z} m`));
    expect(missed).toEqual([]);
  });

  it('aynı resmî alan bütün bölge haritalarında aynı değerlendirilir', () => {
    const first = new Map<number, MapData['areas'][0]>();
    for (const m of maps) for (const a of m.areas) {
      const other = first.get(a.no);
      if (!other) { first.set(a.no, a); continue; }
      expect(a.low, `${a.name}: ${a.elev} m ve ${other.elev} m`).toBe(other.low);
      if (a.m2 === other.m2) expect(Math.abs(a.elev - other.elev), a.name).toBeLessThan(a.m2 && a.elev < 40 ? 1 : 2); // yüksek ve dik yerde, ya da yalnızca noktası bilinen alanda ızgara farkı // çerçevenin kestiği alanda görünen parça farklıdır
    }
  });

  it('İBB ve ODTÜ raporundaki en kötü su basma oranlarının altında kalmaz', () => {
    // Kadıköy Tsunami Risk Analizi ve Eylem Planı (2020): üç senaryonun en büyüğü, mahalle alanının yüzdesi
    const report: Record<string, number> = { Fenerbahçe: 34.76, Zühtüpaşa: 28.22, Caferağa: 27.17, Rasimpaşa: 23.89, Caddebostan: 23.49, Suadiye: 18.93, Osmanağa: 17.58, Bostancı: 14.83 };
    const total: Record<string, [number, number]> = {};
    for (const s of spots) {
      const q = quarterAt(quarters, s.lat, s.lon);
      if (!q || !(q[0] in report)) continue;
      const t = total[q[0]] = total[q[0]] || [0, 0];
      t[0]++; if (s.seen.every((v) => v.low)) t[1]++;
    }
    for (const name of Object.keys(report)) expect(100 * total[name][1] / total[name][0], name).toBeGreaterThan(report[name]);
  });
});
