import { FlatView } from './render/flat';
import { LOW_COLOR, type Look, type MapView } from './render/view';
import { nearestEdge } from './sim/graph';
import { insidePolygon, rng } from './sim/random';
import { bestRegion, betterRegion, quarterAt, type District, type Quarter, type Region } from './sim/region';
import { NARROW } from './sim/plan';
import { arrivalAt, Simulation } from './sim/simulation';
import type { Debris, MapData } from './sim/types';
import { EvacuationChart } from './ui/chart';
import { Crowd } from './ui/crowd';
import { clock, count, duration, within } from './ui/format';
import { guide } from './ui/guide';
import { Labels } from './ui/labels';
import { memory } from './ui/memory';
import { PlanPanel, type PlanSaved } from './ui/plan';
import { onPress, type Press } from './ui/pointer';
import { onResize } from './ui/resize';

const PEOPLE = 1000, SEED = 7, DEBRIS_RADIUS = 15, SNAP = 45;
const SPEEDS = [10, 30, 60];
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

type Tab = 'sim' | 'plan' | 'guide';
const TABS: Tab[] = ['plan', 'guide', 'sim'];
/** Haritanın üstüne boyanan bilgi. Renkler tek tonda açıktan koyuya gider: koyu olan daha uzun ya da daha riskli. */
type Layer = 'time' | 'risk' | 'low' | 'evac';
const LAYERS: Record<Layer, { button: string; title: string; steps: [string, string][] }> = {
  time: { button: 'Yürüme süresi', title: 'Denemede en yakın alana yürüme', steps: [['#5698db', '3 dk’dan az'], ['#2f6fbd', '3-6 dk'], ['#1b478b', '6-10 dk'], ['#081f4a', '10 dk’dan çok'], ['#d1003f', 'Ulaşılamıyor']] },
  risk: { button: 'Dar sokaklar', title: 'Bina yıkılırsa yolun kapanma ihtimali', steps: [['#cd78a2', 'Düşük'], ['#a53a70', 'Orta'], ['#560b31', 'Yüksek']] },
  low: { button: 'Alçak bölge', title: '', steps: [[LOW_COLOR, 'Denizden 12 m’den az yüksek: deniz kabarırsa su basabilir']] },
  evac: { button: 'Yardım yolları', title: '', steps: [['#1560d0', 'Tahliye ve yardım yolları, belediyenin resminden yaklaşık okundu; eksik ya da fazla olabilir. Arabayla çıkma, ambulansa yol bırak']] },
};
/** Sayfa yenilenince ya da başka bölgeye geçince korunan durum. Enkaz ve kapalı alanlar yalnızca aynı bölgede anlamlıdır. */
export interface Saved {
  region?: string; debris?: Debris[]; closed?: number[]; round?: number; tab?: Tab; layer?: Layer | null; plan?: PlanSaved;
  /** Bakılacak yer: enlem, boylam */
  place?: [number, number] | null;
  /** Açılınca gösterilecek not */
  note?: string;
}
export interface Shell {
  region: Region; regions: Region[]; districts: District[]; quarters: Quarter[];
  /** Başka bölgenin haritasını açar; indirilemezse false. */
  travel(to: Region, change: Saved): Promise<boolean>;
}
export interface Running { saved(): Saved; stop(): void; setOff(): void }
const CLOSE = 1300; // m: bir mahalleye bakarken görünen uzaklık

export function start(map: MapData, photo: string, saved: Saved, shell: Shell): Running {
  const stage = $('map'), holder = $('view'), tip = $('tip'), hint = $('hint');
  const sim = new Simulation(map, { count: PEOPLE, seed: SEED });
  const baseline = sim.forecast();
  const chart = new EvacuationChart($('chart'));
  const crowd = new Crowd($('crowd'), PEOPLE);

  let view: MapView | null = null;
  let look: Look = memory.get('look') === 'uydu' ? 'uydu' : 'maket';
  let tab: Tab = saved.tab ?? 'plan';
  const same = saved.region === shell.region.id;
  let debris: Debris[] = (same && saved.debris) || [];
  let closed = new Set<number>((same && saved.closed) || []);
  let layer: Layer | null = saved.layer ?? null;
  let playing = false, speed = 30, randomRound = saved.round ?? 0, touched = debris.length > 0, laggy = false, alive = true, leaving = false;

  // --- bölgeler arası geçiş ---
  const { origin, perDegree } = map.meta;
  const toMap = (lat: number, lon: number): [number, number] => [(lon - origin[1]) * perDegree[0], (lat - origin[0]) * perDegree[1]];
  function move(to: Region, change: Saved = {}): void {
    if (leaving) return;
    leaving = true;
    void shell.travel(to, change).then((ok) => {
      if (!alive) return;
      leaving = false;
      if (!ok) plan.say('Oranın haritası indirilemedi. İnternet gelince yeniden dene.');
      plan.update(false);
    });
  }
  const quarter = $<HTMLSelectElement>('quarter');
  shell.districts.forEach((d, i) => {
    const group = Object.assign(document.createElement('optgroup'), { label: d.name });
    for (const q of shell.quarters) if (q[4] === i) group.append(Object.assign(document.createElement('option'), { value: q[0], textContent: q[0] }));
    quarter.append(group);
  });
  quarter.value = shell.quarters.some((q) => q[0] === memory.get('mahalle')) ? memory.get('mahalle')! : '';
  quarter.onchange = () => {
    const [name, lat, lon] = shell.quarters.find((q) => q[0] === quarter.value)!, to = bestRegion(shell.regions, lat, lon)!;
    memory.set('mahalle', name);
    if (to.id !== shell.region.id) move(to, { place: [lat, lon] });
    else if (view) { const [x, y] = toMap(lat, lon); view.goTo([x, y, CLOSE]); }
  };

  // --- kişisel plan ---
  const plan = new PlanPanel(map, sim.graph, {
    near: (lat, lon) => {
      const to = betterRegion(shell.regions, shell.region, lat, lon), q = quarterAt(shell.quarters, lat, lon);
      if (q) { quarter.value = q[0]; memory.set('mahalle', q[0]); }
      if (to) move(to);
      return leaving;
    },
    forgotten: () => { quarter.value = ''; quiet.forget(); },
    inDistrict: (x, y) => map.district.some((p) => insidePolygon(p, x * 10, y * 10)),
    show: (home, way, focus) => {
      labels.setHome(home && tab === 'plan' ? home : null, plan.walking ? 'Sen' : 'Evin');
      view?.setRoute(tab === 'plan' && way ? way.pts : null);
      if (tab === 'plan' && way && focus) view?.show(way.pts.concat(map.areas[way.area].c.map((v) => v / 10)));
      // Yol yoksa çevresi görünür: söylenen sokağı bulabilsin.
      else if (tab === 'plan' && home && focus) view?.show([home[0] - 150, home[1] - 150, home[0] + 150, home[1] + 150]);
      renderHint();
      renderClosures();
      renderState();
    },
    picture: (way) => {
      // Yazdırmak için 2B harita: 3B görüntü kâğıtta okunmaz.
      const flat = new FlatView(map, sim.graph), W = 1000, H = 640;
      flat.resize(W, H);
      flat.setLook('maket');
      flat.setRoute(way.pts);
      const end = map.areas[way.area];
      flat.show(way.pts.concat(end.c.map((v) => v / 10)));
      return flat.image([[way.pts[0], way.pts[1], 'Ev'], [end.c[0] / 10, end.c[1] / 10, end.name]]);
    },
  }, saved.plan);
  const labels = new Labels($('labels'), map, (i) => { if (tab === 'sim') toggleArea(i); else if (tab === 'plan') plan.pick(i); });
  const lowland = map.areas.reduce<number[]>((l, _, i) => (plan.risky(i) ? l.concat(i) : l), []);

  // --- senaryo ---
  const finished = () => { const c = sim.counts(); return c.waiting + c.walking === 0; };

  function applyScenario(): void {
    // Tahliye bittikten sonraki değişiklik kimseyi etkilemezdi: yeni senaryo baştan başlar.
    if (!playing && sim.time > 0 && finished()) sim.reset();
    sim.setClosures(debris, Array.from(closed));
    renderClosures();
    const f = sim.forecast(), c = sim.counts();
    const lost = f.filter((t) => t === Infinity).length;
    const delays = f.map((t, i) => t - baseline[i]).filter((d) => d > 5 && d < Infinity);
    const changed = debris.length + closed.size > 0 || delays.length > 0;
    const p95 = arrivalAt(f, 0.95), diff = p95 - arrivalAt(baseline, 0.95), reachable = p95 < Infinity;
    const stranded = Array.from(sim.arrivedArea).filter((a) => closed.has(a)).length;

    $('result').textContent = reachable
      ? `${count(PEOPLE)} kişiden ${count(PEOPLE * 0.95)}’si ${within(p95)} toplanma alanına varıyor.`
      : `Bu denemede ${count(lost)} kişi toplanma alanına ulaşamıyor.`;
    const avg = delays.reduce((a, b) => a + b, 0) / (delays.length || 1);
    const news = [
      delays.length ? `${count(delays.length)} kişinin varışı ortalama ${duration(avg)} gecikiyor.` : lost ? '' : 'Gecikmesi belirgin olan kimse yok.',
      reachable && diff >= 1 ? `${count(PEOPLE * 0.95)} kişinin varması ${duration(diff)} uzuyor.` : '',
      lost && reachable ? `${count(lost)} kişi mahsur kalıyor.` : '',
      stranded ? `${count(stranded)} kişi, sonradan kapattığın alanda bekliyor.` : '',
      c.arrived ? `Değişiklik, henüz varmamış ${count(PEOPLE - c.arrived)} kişiyi etkiliyor. Tam etkiyi görmek için başa al.` : '',
    ].filter(Boolean).join(' ');
    $('impact').textContent = !changed ? 'Bu denemede henüz enkaz yok. Haritadaki bir yola dokunup ne değiştiğine bak.'
      : news && `Bu denemede ${news[0].toLocaleLowerCase('tr')}${news.slice(1)}`;
    chart.setData(baseline, f, changed);
    $<HTMLButtonElement>('clear').disabled = !(debris.length + closed.size);
    $('coast').setAttribute('aria-pressed', String(lowland.every((i) => closed.has(i))));
    if (debris.length) touched = true;
    setPlaying(playing);
    renderLayer();
  }

  /** Denemenin hayalî enkazı yalnızca kendi sekmesinde görünür; plan sekmesinde yürüyen kişinin kendi işaretleri görünür. */
  function renderClosures(): void {
    const real = tab === 'sim' ? null : tab === 'plan' && plan.obstacles || [];
    view?.setClosures(real ?? debris, real ? new Set() : closed);
  }

  // --- haritayı renklendirme ---
  const riskClass = sim.graph.edges.map((e) => (e.risk < 0.15 ? 0 : e.risk < NARROW ? 1 : 2));
  const evacClass = sim.graph.edges.map(() => -1);
  for (const i of map.evac) evacClass[i] = 0;
  const timeClass = (sec: number) => (sec === Infinity ? 4 : sec < 180 ? 0 : sec < 360 ? 1 : sec < 600 ? 2 : 3);
  /** Katmanın açıklaması, bu haritada gerçekten bulunana göre. Ataşehir’deki yollar Kadıköy Belediyesinin haritasında göründüğü kadardır. */
  const steps = (id: Layer): [string, string][] => {
    if (id === 'low' && !map.low.length) return [[LOW_COLOR, 'Bu haritada denizden 12 m’den az yüksek yer yok']];
    if (id !== 'evac' || !shell.region.district) return LAYERS[id].steps;
    return [[LAYERS.evac.steps[0][0], map.evac.length ? 'Kadıköy Belediyesinin haritasından yaklaşık okundu; Ataşehir’de eksik olabilir. Arabayla çıkma, ambulansa yol bırak' : 'Bu bölge için resmî yardım yolu haritası bulunamadı, çizgi yok']];
  };
  function renderLayer(): void {
    // Öneri alçak bölgeden kaçındığı için plan sekmesinde o bölge hep görünür.
    // "Yürüme süresi" denemedeki enkaza göre hesaplandığı için yalnızca deneme sekmesinde görünür.
    const shown = (tab === 'sim' || layer !== 'time' ? layer : null) ?? ((tab === 'plan' && map.low.length) || (tab === 'sim' && lowland.some((i) => closed.has(i))) ? 'low' : null);
    view?.setLow(shown === 'low');
    view?.setRoads(shown === 'time' ? sim.graph.edges.map((_, i) => timeClass(sim.walkFrom(i))) : shown === 'risk' ? riskClass : shown === 'evac' ? evacClass : null,
      shown ? steps(shown).map((s) => s[0]) : []);
    const legend = $('legend');
    legend.hidden = !shown || tab === 'guide';
    legend.textContent = '';
    if (shown) {
      if (LAYERS[shown].title) legend.append(Object.assign(document.createElement('b'), { textContent: LAYERS[shown].title }));
      for (const [color, text] of steps(shown)) {
        const row = document.createElement('span'), key = document.createElement('i');
        key.style.background = color;
        row.append(key, text);
        legend.append(row);
      }
    }
    Array.from($('layers').children).forEach((b) => b.setAttribute('aria-pressed', String((b as HTMLElement).dataset.layer === layer)));
  }
  for (const id of Object.keys(LAYERS) as Layer[]) {
    const b = document.createElement('button');
    b.textContent = LAYERS[id].button;
    b.dataset.layer = id;
    b.onclick = () => { layer = layer === id ? null : id; renderLayer(); };
    $('layers').append(b);
  }

  function toggleArea(i: number): void {
    if (!closed.delete(i)) closed.add(i);
    applyScenario();
  }

  // --- anlık durum ---
  const areaRows = map.areas.map((a, i) => {
    const li = document.createElement('li');
    const name = document.createElement('span'), num = document.createElement('b'), btn = document.createElement('button');
    name.textContent = a.name;
    const note = [a.guess ? 'Yeri doğrulanmadı' : '', plan.risky(i) ? `Alçakta, denizden yaklaşık ${Math.round(a.elev)}\u00a0m yüksek` : '', a.note ? a.note.replace(/\.$/, '') : ''].filter(Boolean).join('. ');
    if (note) name.append(Object.assign(document.createElement('small'), { textContent: note }));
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
      const people = count(arrived[i]);
      if (num.textContent !== people) num.textContent = people;
      if (li.classList.contains('off') === off && btn.textContent) return;
      btn.textContent = off ? 'Aç' : 'Kapat';
      btn.setAttribute('aria-label', `${map.areas[i].name}: ${off ? 'aç' : 'kapat'}`);
      li.classList.toggle('off', off);
    });
    labels.setState(tab === 'sim' ? arrived : null, tab === 'sim' ? closed : new Set(), tab === 'plan' ? plan.chosen : -1);
    chart.setTime(sim.time);
    $('clock').textContent = clock(sim.time);
    view?.setPeople(tab === 'sim' ? sim : null);
  }

  // --- zaman ---
  function setPlaying(on: boolean): void {
    playing = on;
    $('play').textContent = on ? 'Duraklat' : !sim.time ? 'Denemeyi başlat' : finished() ? 'Baştan izle' : 'Devam et';
    renderHint();
    renderState();
  }
  function restart(): void {
    sim.reset();
    applyScenario();
  }
  $('play').onclick = () => { if (!playing && sim.time && finished()) restart(); setPlaying(!playing); };
  $('restart').onclick = () => { playing = false; restart(); };
  for (const v of SPEEDS) {
    const b = document.createElement('button');
    b.textContent = `${v}×`;
    b.setAttribute('aria-pressed', String(v === speed));
    b.onclick = () => {
      speed = v;
      Array.from($('speeds').children).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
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
    const all = lowland.every((i) => closed.has(i));
    for (const i of lowland) if (all) closed.delete(i); else closed.add(i);
    applyScenario();
  };
  $('clear').onclick = () => { debris = []; closed = new Set(); applyScenario(); };

  // --- sekmeler ---
  function renderHint(): void {
    const text = laggy ? 'Harita takılıyorsa sağdaki 2B düğmesine dokun'
      : tab === 'plan' && plan.waiting ? 'Haritada bulunduğun yere dokun'
        : tab === 'plan' && !plan.home && !plan.walking ? 'Haritada evine dokun'
          : tab === 'sim' && !touched && !playing && !sim.time ? 'Bir yola dokun, oraya enkaz düşsün' : '';
    hint.textContent = text;
    hint.hidden = !text || !view;
  }
  function setTab(next: Tab): void {
    tab = next;
    if (tab !== 'sim' && playing) playing = false;
    if (tab !== 'plan') plan.stopWaiting();
    for (const t of TABS) {
      const on = t === tab, b = $(`t-${t}`);
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
      $(`p-${t}`).hidden = !on;
    }
    $('transport').hidden = $('trial').hidden = tab !== 'sim';
    stage.classList.toggle('trying', tab === 'sim');
    tip.hidden = true;
    $('panel').scrollTop = 0;
    renderLayer();
    if (tab === 'plan') { plan.update(true); return; } // haritayı ve sayıları da yeniler
    view?.setRoute(null);
    labels.setHome(null);
    renderClosures();
    setPlaying(playing);
  }
  for (const t of TABS) $(`t-${t}`).onclick = () => { setTab(t); if (t === 'plan') plan.goHome(); };
  $('tabs').onkeydown = (e) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? 2 : 0;
    if (!step) return;
    setTab(TABS[(TABS.indexOf(tab) + step) % 3]);
    $(`t-${tab}`).focus();
  };

  // --- haritaya dokunma: sürüklemek haritayı kaydırır; dokunmak enkaz bırakır ya da evi seçer ---
  function target(e: Press) {
    const r = holder.getBoundingClientRect();
    const p = view?.pick((e.x - r.left) / r.width, (e.y - r.top) / r.height);
    if (!p) return null;
    const old = tab === 'sim' ? debris.findIndex((d) => Math.hypot(d.x - p[0], d.y - p[1]) < d.r * 1.5) : -1;
    const hit = nearestEdge(sim.graph, p[0], p[1]);
    return { p, old, hit: hit.dist < (tab === 'sim' ? SNAP : 120) ? hit : null };
  }
  function say(text: string, e: Press): void {
    const r = stage.getBoundingClientRect();
    tip.hidden = false;
    tip.textContent = text;
    tip.style.left = `${Math.min(r.width - 110, Math.max(110, e.x - r.left))}px`;
    tip.style.top = `${Math.max(48, e.y - r.top - 16)}px`;
  }
  // Basılı parmaklar numarayla tutulur: farenin bırakıldığı an kaçırılsa bile sonraki dokunma yeni sayılır.
  const fingers = new Set<number>();
  let press: { id: number; x: number; y: number } | null = null, hovering = 0;
  function listen(canvas: HTMLCanvasElement): void {
    fingers.clear();
    onPress(canvas, {
      down: (e) => { fingers.add(e.id); press = fingers.size === 1 ? e : null; tip.hidden = true; }, // iki parmak: yakınlaştırma
      cancel: (e) => { fingers.delete(e.id); press = null; },
      move: (e) => {
        if (!e.mouse || e.held || tab === 'guide' || (tab === 'plan' && !plan.tappable)) return;
        cancelAnimationFrame(hovering);
        hovering = requestAnimationFrame(() => {
          const t = target(e);
          canvas.style.cursor = t && (t.hit || t.old >= 0) ? 'pointer' : 'grab';
          if (!t || (!t.hit && t.old < 0)) { tip.hidden = true; return; }
          const road = t.hit && map.names[sim.graph.edges[t.hit.edge].name];
          say(tab === 'plan' ? (plan.walking ? 'Buradayım' : 'Evim burada') : t.old >= 0 ? 'Enkazı kaldır' : road ? `${road}: enkaz bırak` : 'Buraya enkaz bırak', e);
        });
      },
      up: (e) => {
        fingers.delete(e.id);
        const p = press;
        press = null;
        if (!p || p.id !== e.id || tab === 'guide' || (tab === 'plan' && !plan.tappable) || Math.hypot(e.x - p.x, e.y - p.y) > (e.mouse ? 6 : 12)) return;
        const t = target(e);
        if (!t) return;
        if (tab === 'plan') {
          if (t.hit) plan.tap(t.p[0], t.p[1]); else say('Burada yol yok. Bir sokağa dokun.', e);
          return;
        }
        if (t.old >= 0) debris.splice(t.old, 1);
        else if (t.hit) debris.push({ x: t.hit.x, y: t.hit.y, r: DEBRIS_RADIUS });
        else { say('Burada yol yok. Bir yola dokun.', e); return; }
        applyScenario();
      },
    });
    canvas.addEventListener('mouseleave', () => { cancelAnimationFrame(hovering); tip.hidden = true; });
  }

  // --- görünüm: 3B maket ya da 2B harita, çizim ya da uydu ---
  const canDo3D = () => { try { return !!document.createElement('canvas').getContext('webgl2'); } catch { return false; } };
  let W = 0, H = 0;
  function resize(): void {
    W = stage.clientWidth; H = stage.clientHeight;
    if (W && H) view?.resize(W, H);
  }
  // Uydu resmi büyüktür; ancak istenince yüklenir. O gelene kadar maket görünür.
  let picture: HTMLImageElement | null = null, ready = false;
  function setLook(l: Look): void {
    look = l;
    if (l === 'uydu' && !picture) {
      const img = picture = new Image();
      img.onload = () => { ready = true; if (alive) setLook(look); };
      img.onerror = () => { picture = null; if (alive && look === 'uydu') { setLook('maket'); hint.hidden = false; hint.textContent = 'Uydu resmi indirilemedi. İnternet gelince yeniden dene.'; } };
      img.src = photo;
    }
    memory.set('look', l);
    if (ready) view?.setPhoto(picture!);
    view?.setLook(ready ? l : 'maket');
    stage.classList.toggle('photo', l === 'uydu');
    for (const id of ['maket', 'uydu']) $(id).setAttribute('aria-pressed', String(id === l));
  }
  let mounting = 0;
  async function mount(flat: boolean): Promise<void> {
    if (!alive) return;
    const turn = ++mounting;
    let next: MapView | null = null;
    if (!flat) {
      try {
        const { CityScene } = await import('./render/scene');
        if (turn !== mounting) return;
        next = new CityScene(map, sim.graph, {
          people: PEOPLE,
          onLost: () => { void mount(true); },
          onSlow: () => { laggy = true; renderHint(); },
        });
      } catch (err) {
        console.warn('3B harita açılamadı, 2B gösteriliyor', err);
      }
    }
    // Kullanıcı bir yere yaklaştıysa yeni görünüm de orayı göstersin.
    let place = view?.where();
    if (view && place) {
      view.home();
      const whole = view.where();
      if (Math.hypot(place[0] - whole[0], place[1] - whole[1]) < 20 && Math.abs(place[2] / whole[2] - 1) < 0.02) place = undefined;
    }
    view?.dispose();
    try { view = next ?? new FlatView(map, sim.graph); } catch (err) {
      console.warn('Harita çizilemedi', err);
      view = null;
      plan.say('Bu cihazda harita çizilemedi. Yol yazıyla gösterilir; “Ne yapmalı” bölümü ve 112 düğmesi çalışır.');
      return;
    }
    laggy = false;
    holder.append(view.canvas);
    listen(view.canvas);
    const is3D = !!next;
    $('flat').textContent = is3D ? '2B' : '3B';
    $('flat').setAttribute('aria-label', is3D ? '2B haritaya geç' : '3B haritaya geç');
    $('flat').hidden = !is3D && !canDo3D();
    $('turn').hidden = !is3D;
    resize();
    view.home();
    const wish = !place && saved.place ? toMap(saved.place[0], saved.place[1]) : null;
    saved.place = null;
    if (wish) place = [wish[0], wish[1], CLOSE];
    if (place) view.goTo(place);
    setLook(look);
    applyScenario();
    if (tab === 'plan') plan.update(!place);
    // Yazı tipi haritadan sonra yüklenirse sokak adları yeniden yazılır.
    const drawn = view;
    void document.fonts?.ready.then(() => { if (view === drawn) setLook(look); });
  }
  $('maket').onclick = () => setLook('maket');
  $('uydu').onclick = () => setLook('uydu');
  $('flat').onclick = () => {
    const flat = $('flat').textContent === '2B';
    memory.set('2b', flat ? '1' : '');
    void mount(flat);
  };
  $('home').onclick = () => view?.home();
  $('zoomIn').onclick = () => view?.zoom(0.72);
  $('zoomOut').onclick = () => view?.zoom(1 / 0.72);
  $('turn').onclick = () => view?.turn(Math.PI / 6);

  const m = map.meta;
  const source = $('source');
  source.textContent = 'Bu uygulama resmî değildir; belediye, Kaymakamlık ya da AFAD ile bağlantısı yoktur. Resmî tahliye planının yerine geçmez. Toplanma alanları ';
  const [kadikoy, atasehir] = shell.districts;
  source.append(link(kadikoy.url, `Kadıköy Belediyesinin ${kadikoy.date} tarihli listesinden`), ' ve ', link(atasehir.url, `Ataşehir Belediyesinin ${atasehir.date} tarihli listesinden`),
    ' alındı. Bulunan en yeni resmî listeler bunlar, ama bugün de geçerli oldukları doğrulanmadı. ',
    link('https://www.turkiye.gov.tr/afet-ve-acil-durum-yonetimi-baskanligi', 'Kendi alanını e-Devlet’ten doğrula'), '. Yeri ya da durumu belirsiz alanlar haritada “?” ile görünür, önerilmez. Kadıköy’de ',
    link('https://www.kadikoy.gov.tr/afad-toplanma-alanlari', 'Kaymakamlığın sitesindeki liste'), ' daha eski (18.10.2021) ve biraz farklı. Alanların çoğunun yeri ',
    link('https://acikveri.kadikoy.bel.tr', 'belediyenin açık veri haritasıyla'), ` aynı adla eşleşiyor; ${kadikoy.guessed} alanın yeri adıyla bulunamadı, tahmin edildi. Yoğurtçu ve Kalamış gibi listede olmayan parklar bilerek alınmadı. `,
    `Ataşehir’de belediye alanların sınırını değil, yalnızca birer noktasını veriyor. ${atasehir.areas} alanın ${atasehir.areas - atasehir.points} tanesinin sınırı OpenStreetMap haritasından bulundu; öteki ${atasehir.points} alanın sınırı bilinmiyor, yalnızca noktası görünür.`);
  $('facts').textContent = `Yollar ve ${count(m.buildings)} bina gerçek harita verisi (${m.date.split('-').reverse().join('.')}). Kat bilgisi yalnızca ${count(m.buildingsWithLevels)} binada var; diğerleri komşu binalara bakılarak tahmin edildi. Uydu resminde bir nokta 10 metredir; kenarlar haritadaki çizgilerle keskinleştirildi. Çatı türü ve ağaçlar bu resimden okundu; pencereler ve cami kubbeleri temsilîdir. Yükseklikler birkaç metre yanılabilir; “alçak bölge” bunlardan hesaplandı, resmî tsunami haritası değildir. Köprü, tünel, kapı ve merdivenler haritada işaretlendiği kadar bilinir. ${count(PEOPLE)} kişi temsilîdir, gerçek nüfus değildir. Kalabalıkta yavaşlama, yokuşlar, alan kapasitesi ve bina hasarı hesaba katılmıyor.`;
  const quiet = guide();

  onResize(stage, resize);
  setTab(tab);
  plan.resume();
  void mount(memory.get('2b') === '1' || !canDo3D()).then(() => {
    if (!alive) return;
    $('loading').hidden = true;
    if (saved.note) { hint.textContent = saved.note; hint.hidden = false; }
  });

  let last = performance.now(), panelAt = 0;
  const loop = (now: number) => {
    if (!alive) return;
    requestAnimationFrame(loop);
    const dt = Math.min(0.25, (now - last) / 1000);
    last = now;
    if (!view) return;
    if (playing) {
      sim.step(dt * speed);
      view.setPeople(sim);
      if (now - panelAt > 100) {
        panelAt = now;
        if (finished()) setPlaying(false); else renderState();
      }
    }
    if (view.frame(now)) labels.place(view, W, H);
  };
  requestAnimationFrame(loop);

  // Tarayıcı sınamaları için kanca (tests/browser.mjs); yalnızca otomatik sınama tarayıcısında açılır.
  if (navigator.webdriver) Object.assign(window, { __sim: { sim, map, plan, region: shell.region.id, get debris() { return debris; }, get view() { return view; } } });
  return {
    setOff: () => { setTab('plan'); plan.setOff(); },
    saved: () => ({ region: shell.region.id, debris, closed: Array.from(closed), round: randomRound, tab, layer, plan: plan.saved() }),
    stop: () => { alive = false; mounting++; quiet.stop(); plan.stop(); cancelAnimationFrame(hovering); view?.dispose(); view = null; },
  };
}

function link(href: string, text: string): HTMLAnchorElement {
  return Object.assign(document.createElement('a'), { href, textContent: text, target: '_blank', rel: 'noopener' });
}
