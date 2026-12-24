import './style.css';
import raw from './data/kadikoy.json';
import { DebrisLayer } from './render/debris';
import { People } from './render/people';
import { CityScene } from './render/scene';
import { nearestEdge } from './sim/graph';
import { rng } from './sim/random';
import { arrivalAt, Simulation } from './sim/simulation';
import type { Debris, MapData } from './sim/types';
import { EvacuationChart } from './ui/chart';
import { Crowd } from './ui/crowd';
import { clock, count, duration, within } from './ui/format';
import { Labels } from './ui/labels';

const PEOPLE = 1000, SEED = 7, DEBRIS_RADIUS = 15, SNAP = 45;
const SPEEDS = [10, 30, 60];
const map = raw as unknown as MapData;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

function start(saved: { debris?: Debris[]; closed?: number[] }): void {
  const stage = $('map'), canvas = $<HTMLCanvasElement>('view'), tip = $('tip');
  let sim = new Simulation(map, { count: PEOPLE, seed: SEED });
  const baseline = sim.forecast();
  const scene = new CityScene(canvas, map, sim.graph);
  const people = new People(PEOPLE);
  const piles = new DebrisLayer();
  scene.scene.add(people.group, piles.group);
  const labels = new Labels($('labels'), map, toggleArea);
  const chart = new EvacuationChart($('chart'));

  let debris: Debris[] = saved.debris ?? [];
  let closed = new Set<number>(saved.closed ?? []);
  let playing = false, speed = 30, randomRound = 0;
  let dirty = true; // yalnızca bir şey değişince çizilir
  const coastal = map.areas.flatMap((a, i) => (a.coastal ? [i] : []));

  // --- senaryo ---
  function applyScenario(): void {
    sim.setClosures(debris, [...closed]);
    piles.update(debris);
    scene.setAreas(closed);
    const f = sim.forecast();
    const lost = f.filter((t) => t === Infinity).length;
    const delays = f.map((t, i) => t - baseline[i]).filter((d) => d > 5 && d < Infinity);
    const changed = debris.length + closed.size > 0 || delays.length > 0;
    const p95 = arrivalAt(f, 0.95), diff = p95 - arrivalAt(baseline, 0.95);

    $('result').textContent = Number.isFinite(p95)
      ? `${count(PEOPLE)} kişiden ${count(PEOPLE * 0.95)}’si ${within(p95)} toplanma alanına varıyor.`
      : `${count(lost)} kişi toplanma alanına ulaşamıyor.`;
    const avg = delays.reduce((a, b) => a + b, 0) / (delays.length || 1);
    $('impact').textContent = !changed
      ? 'Şu an bütün yollar açık. Haritadaki bir yola dokunup ne değiştiğine bak.'
      : [
        delays.length ? `${count(delays.length)} kişinin varışı ortalama ${duration(avg)} gecikiyor.` : 'Gecikmesi belirgin olan kimse yok.',
        Number.isFinite(diff) && diff >= 1 ? `${count(PEOPLE * 0.95)} kişinin varması ${duration(diff)} uzuyor.` : '',
        lost && Number.isFinite(p95) ? `${count(lost)} kişi mahsur kalıyor.` : '',
      ].filter(Boolean).join(' ');
    chart.setData(baseline, f, changed);
    $<HTMLButtonElement>('clear').disabled = !(debris.length + closed.size);
    $('coast').setAttribute('aria-pressed', String(coastal.every((i) => closed.has(i))));
    renderState();
  }

  function toggleArea(i: number): void {
    if (!closed.delete(i)) closed.add(i);
    applyScenario();
  }

  // --- anlık durum ---
  const crowd = new Crowd($('crowd'), PEOPLE);
  const areaRows = map.areas.map((a, i) => {
    const li = document.createElement('li');
    const name = document.createElement('span'), num = document.createElement('b'), btn = document.createElement('button');
    name.textContent = a.name + (a.coastal ? ' (kıyıda)' : '');
    btn.onclick = () => toggleArea(i);
    li.append(name, num, btn);
    $('areas').append(li);
    return { num, btn, li };
  });

  function renderState(): void {
    crowd.update(sim.counts());
    const arrived = map.areas.map(() => 0);
    sim.arrivedArea.forEach((a) => { if (a >= 0) arrived[a]++; });
    areaRows.forEach(({ num, btn, li }, i) => {
      const off = closed.has(i);
      num.textContent = count(arrived[i]);
      btn.textContent = off ? 'Aç' : 'Kapat';
      btn.setAttribute('aria-label', `${map.areas[i].name}: ${off ? 'aç' : 'kapat'}`);
      li.classList.toggle('off', off);
    });
    labels.setState(arrived, closed);
    chart.setTime(sim.time);
    $('clock').textContent = clock(sim.time);
    people.update(sim);
    dirty = true;
  }

  // --- zaman ---
  const finished = () => { const c = sim.counts(); return c.waiting + c.walking === 0; };
  function setPlaying(on: boolean): void {
    playing = on;
    $('play').textContent = on ? 'Duraklat' : finished() ? 'Baştan izle' : sim.time ? 'Devam et' : 'Tahliyeyi başlat';
  }
  function restart(): void {
    sim = new Simulation(map, { count: PEOPLE, seed: SEED });
    applyScenario();
  }
  $('play').onclick = () => { if (!playing && finished() && sim.time) restart(); setPlaying(!playing); };
  $('restart').onclick = () => { restart(); setPlaying(false); };
  for (const v of SPEEDS) {
    const b = document.createElement('button');
    b.textContent = `${v}×`;
    b.setAttribute('aria-pressed', String(v === speed));
    b.onclick = () => {
      speed = v;
      [...$('speeds').children].forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    };
    $('speeds').append(b);
  }

  // --- hazır senaryolar ---
  $('random').onclick = () => {
    const r = rng(100 + randomRound++);
    const roads = sim.graph.edges.filter((e) => e.cls <= 4 && e.len > 25);
    for (let k = 0; k < 10; k++) {
      const e = roads[Math.floor(r() * roads.length)], m = (e.cum.length >> 1) * 2;
      debris.push({ x: (e.pts[m] + e.pts[m - 2]) / 2, y: (e.pts[m + 1] + e.pts[m - 1]) / 2, r: DEBRIS_RADIUS });
    }
    applyScenario();
  };
  $('coast').onclick = () => {
    const all = coastal.every((i) => closed.has(i));
    for (const i of coastal) if (all) closed.delete(i); else closed.add(i);
    applyScenario();
  };
  $('clear').onclick = () => { debris = []; closed = new Set(); applyScenario(); };

  // --- haritaya dokunma: sürüklemek haritayı kaydırır, dokunmak enkaz bırakır ---
  function target(e: PointerEvent) {
    const r = canvas.getBoundingClientRect();
    const p = scene.pick(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2);
    if (!p) return null;
    const old = debris.findIndex((d) => Math.hypot(d.x - p[0], d.y - p[1]) < d.r * 1.5);
    const hit = nearestEdge(sim.graph, p[0], p[1]);
    return { old, hit: hit.dist < SNAP ? hit : null };
  }
  function say(text: string, e: PointerEvent): void {
    const r = stage.getBoundingClientRect();
    tip.hidden = false;
    tip.textContent = text;
    tip.style.left = `${Math.min(r.width - 110, Math.max(110, e.clientX - r.left))}px`;
    tip.style.top = `${Math.max(48, e.clientY - r.top - 16)}px`;
  }
  let down: [number, number] | null = null, hovering = 0;
  canvas.addEventListener('pointerdown', (e) => { down = e.isPrimary && e.button === 0 ? [e.clientX, e.clientY] : null; tip.hidden = true; });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse' || e.buttons) return;
    cancelAnimationFrame(hovering);
    hovering = requestAnimationFrame(() => {
      const t = target(e);
      canvas.style.cursor = t && (t.hit || t.old >= 0) ? 'pointer' : 'grab';
      if (!t || (!t.hit && t.old < 0)) { tip.hidden = true; return; }
      const road = t.hit && map.names[sim.graph.edges[t.hit.edge].name];
      say(t.old >= 0 ? 'Enkazı kaldır' : road ? `${road}: enkaz bırak` : 'Buraya enkaz bırak', e);
    });
  });
  canvas.addEventListener('pointerleave', () => { cancelAnimationFrame(hovering); tip.hidden = true; });
  canvas.addEventListener('pointercancel', () => { down = null; });
  canvas.addEventListener('pointerup', (e) => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return;
    down = null;
    const t = target(e);
    if (!t) return;
    if (t.old >= 0) debris.splice(t.old, 1);
    else if (t.hit) debris.push({ x: t.hit.x, y: t.hit.y, r: DEBRIS_RADIUS });
    else { say('Burada yol yok. Bir yola dokun.', e); return; }
    applyScenario();
  });

  $('zoomIn').onclick = () => scene.zoom(0.72);
  $('zoomOut').onclick = () => scene.zoom(1 / 0.72);
  $('turn').onclick = () => scene.turn(Math.PI / 6);

  const m = map.meta;
  $('facts').textContent = `Yollar ve ${count(m.buildings)} bina gerçek harita verisi (${m.date.split('-').reverse().join('.')}). Kat bilgisi yalnızca ${count(m.buildingsWithLevels)} binada var, diğerleri tahmin. ${count(PEOPLE)} kişi temsilîdir, gerçek nüfus değildir. Kalabalıkta yavaşlama, yokuşlar, alan kapasitesi ve bina hasarı hesaba katılmıyor.`;

  scene.controls.addEventListener('change', () => { dirty = true; });
  let W = 0, H = 0;
  function resize(): void {
    W = stage.clientWidth; H = stage.clientHeight;
    if (!W || !H) return;
    scene.resize(W, H);
    people.resize(canvas.height, scene.camera.fov, scene.renderer.getPixelRatio());
    dirty = true;
  }
  new ResizeObserver(resize).observe(stage);
  resize();
  scene.home();
  applyScenario();
  $('loading').remove();

  let last = performance.now(), panelAt = 0;
  scene.renderer.setAnimationLoop((now: number) => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (playing) {
      sim.step(dt * speed);
      people.update(sim);
      if (now - panelAt > 100) {
        panelAt = now;
        if (finished()) setPlaying(false);
        renderState();
      }
    }
    scene.controls.update(); // kamera kıpırdadıysa 'change' olayı gelir
    if (!dirty && !playing) return;
    dirty = false;
    piles.scaleTo(scene.distance);
    scene.render();
    labels.place(scene, W, H);
  });

  hot?.snapshot(() => ({ debris, closed: [...closed] }));
  // Tarayıcı sınamaları için kanca (tests/browser.mjs)
  Object.assign(window, { __sim: { get sim() { return sim; }, get debris() { return debris; }, scene } });
}

interface Hot { snapshot(f: () => unknown): void; ready?(f: (d: never) => void): void; data?: never }
const hot = (window as unknown as { claude?: { hot?: Hot } }).claude?.hot;
// Giriş yazıları çizildikten sonra kur.
requestAnimationFrame(() => setTimeout(() => (hot?.ready ? hot.ready((d) => start(d ?? {})) : start(hot?.data ?? {}))));

// Bir web adresinden açıldıysa sonraki açılışlar internetsiz de çalışsın (public/sw.js).
// Tek dosya olarak bilgisayardan açıldığında ya da başka bir sayfaya gömülüyken gerek yok.
if (import.meta.env.PROD && location.protocol.startsWith('http') && window === window.top && 'serviceWorker' in navigator) {
  document.head.insertAdjacentHTML('beforeend', '<link rel="manifest" href="./manifest.webmanifest"><link rel="apple-touch-icon" href="./icon.png">');
  navigator.serviceWorker.register('./sw.js').catch(() => { /* çevrimdışı kopya olmadan da çalışır */ });
}
