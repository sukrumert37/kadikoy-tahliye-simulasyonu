import { describe, expect, it } from 'vitest';
import { arrivalAt, Simulation } from '../src/sim/simulation';
import type { MapData } from '../src/sim/types';
import real from '../src/data/kadikoy.json';
import { tinyMap } from './helpers';

const line = () => tinyMap({ nodes: [[0, 0], [500, 0]], edges: [[0, 1]], homes: [[0, 0]], areas: [[1]] });
const run = (s: Simulation, dt: number, until = 7200) => { while (s.time < until && s.counts().arrived < s.size) s.step(dt); return s; };

describe('simülasyon', () => {
  it('varış süresi = gecikme + mesafe / hız', () => {
    const s = run(new Simulation(line(), { count: 5, seed: 1 }), 1);
    for (let i = 0; i < 5; i++) expect(s.arrival[i]).toBeCloseTo(s.delay[i] + (500 + s.approach[i]) / s.speed[i], 6);
  });

  it('sonuç zaman adımının boyuna bağlı değildir', () => {
    const a = run(new Simulation(line(), { count: 20, seed: 2 }), 0.25);
    const b = run(new Simulation(line(), { count: 20, seed: 2 }), 37);
    a.arrival.forEach((t, i) => expect(b.arrival[i]).toBeCloseTo(t, 6));
  });

  it('aynı tohum aynı insanları üretir', () => {
    const a = new Simulation(line(), { count: 50, seed: 9 }), b = new Simulation(line(), { count: 50, seed: 9 });
    expect([...a.speed]).toEqual([...b.speed]);
    for (const v of a.speed) { expect(v).toBeGreaterThanOrEqual(0.6); expect(v).toBeLessThanOrEqual(2); }
  });

  it('tek yol kapanınca kişi bekler, enkaz kalkınca devam eder', () => {
    const s = new Simulation(line(), { count: 3, seed: 3 });
    s.setClosures([{ x: 250, y: 0, r: 15 }], []);
    expect(s.forecast().every((t) => t === Infinity)).toBe(true);
    s.step(1000);
    expect(s.counts()).toMatchObject({ arrived: 0, trapped: 3 });
    s.setClosures([], []);
    run(s, 10);
    expect(s.counts().arrived).toBe(3);
  });

  it('enkazın içinde kalan kişi dışarı çıkabilir', () => {
    const m = tinyMap({ nodes: [[0, 0], [500, 0]], edges: [[0, 1]], homes: [[250, 0]], areas: [[1]] });
    const s = new Simulation(m, { count: 2, seed: 4 });
    s.setClosures([{ x: 250, y: 0, r: 15 }], []);
    expect(run(s, 5).counts().arrived).toBe(2);
  });

  it('başa alınca aynı sonucu verir', () => {
    const s = new Simulation(line(), { count: 10, seed: 8 }), first = s.forecast();
    run(s, 7);
    s.reset();
    expect(s.time).toBe(0);
    expect(s.counts().arrived).toBe(0);
    expect(s.forecast()).toEqual(first);
  });

  it('enkaz kavşağı örtse de içindeki kişi yürüyüp çıkar, arkasındaki içinden geçemez', () => {
    const m = (x: number) => tinyMap({ nodes: [[0, 0], [300, 0], [-200, 0], [0, 200]], edges: [[0, 1], [0, 2], [0, 3]], homes: [[x, 0]], areas: [[1]] });
    const inside = new Simulation(m(-5), { count: 2, seed: 4 }), behind = new Simulation(m(-100), { count: 2, seed: 4 });
    for (const s of [inside, behind]) s.setClosures([{ x: 0, y: 0, r: 15 }], []);
    const f = inside.forecast();
    run(inside, 5);
    expect(inside.counts().arrived).toBe(2);
    f.forEach((t, i) => expect(inside.arrival[i]).toBeCloseTo(t, 6));
    expect(behind.counts().trapped).toBe(2);
  });

  it('bütün alanlar kapalıyken çökmez, kimse ulaşamaz', () => {
    const s = new Simulation(line(), { count: 4, seed: 5 });
    s.setClosures([], [0]);
    s.step(5000);
    expect(s.counts()).toMatchObject({ arrived: 0, trapped: 4 });
  });

  it('varmış kişinin süresi sonradan eklenen enkazla değişmez', () => {
    const s = run(new Simulation(line(), { count: 4, seed: 6 }), 5);
    const before = [...s.arrival];
    s.setClosures([{ x: 250, y: 0, r: 15 }], [0]);
    s.step(100);
    expect([...s.arrival]).toEqual(before);
    expect(s.forecast()).toEqual(before);
  });
});

describe('gerçek Kadıköy haritası', () => {
  const map = real as unknown as MapData;
  it('engelsiz durumda herkes ulaşır ve tahmin gerçekleşenle aynıdır', () => {
    const s = new Simulation(map, { count: 1000, seed: 7 });
    const f = s.forecast();
    run(s, 15);
    expect(s.counts().arrived).toBe(1000);
    f.forEach((t, i) => expect(s.arrival[i]).toBeCloseTo(t, 4));
    console.log('medyan dk', arrivalAt(f, 0.5) / 60, '%95 dk', arrivalAt(f, 0.95) / 60, 'son dk', Math.max(...f) / 60);
  });

  it('yolda enkaz bırakınca yeni tahmin de gerçekleşir', () => {
    const s = new Simulation(map, { count: 1000, seed: 7 });
    for (let i = 0; i < 20; i++) s.step(10);
    const g = s.graph;
    s.setClosures([100, 700, 1500, 2300].map((e) => ({ x: g.edges[e].pts[0], y: g.edges[e].pts[1], r: 15 })), [2, 4]);
    const f = s.forecast();
    run(s, 15, 6000);
    f.forEach((t, i) => t < 6000 ? expect(s.arrival[i]).toBeCloseTo(t, 4) : expect(s.arrival[i]).toBe(Infinity));
  });
});
