import { nearestEdge, pointAt, STEPS, type Edge, type Graph } from '../sim/graph';
import { advise, PER_PERSON, planRoute, unsafe, WALKERS, type Advice, type Plan } from '../sim/plan';
import { insidePolygon } from '../sim/random';
import { elevation, inLow } from '../sim/terrain';
import type { AreaData, Blocks, Debris, MapData } from '../sim/types';
import { closeAhead, closureBlocks, standing, type Closure } from '../sim/walk';
import { about, count } from './format';
import { memory } from './memory';
import { printSheet } from './sheet';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const meters = (m: number) => `${count(Math.max(10, Math.round(m / 10) * 10))}\u00a0m`;
const NOTHING: Advice = { best: null, spare: null, nearest: null, direct: null };

export interface PlanHooks {
  blocks(): Blocks;
  closed(): Set<number>;
  /** Harita çizgisini ve ev işaretini günceller; `focus` ise yolu kadraja alır. */
  show(home: [number, number] | null, plan: Plan | null, focus: boolean): void;
  /** Yolun, yazdırılacak düz harita resmi */
  picture(plan: Plan): string;
  /** Konumu ya da evi bildirir; oraya daha uygun bir bölge haritası açılıyorsa true. */
  near(lat: number, lon: number): boolean;
  inDistrict(x: number, y: number): boolean;
}

type Place = [number, number]; // enlem, boylam
/** Bölge değişince ya da sayfa yenilenince korunan durum; yerler enlem ve boylamdır. */
export interface PlanSaved {
  home: Place | null;
  walk: null | { target: number; closures: [Place, Place, 1 | -1][]; at: [number, number, number] | null };
}

/** Yola çıkmış kişi. Simülasyondaki enkaz ve kapalı alanlar burada yok sayılır: onlar gerçek değil. */
interface Walk {
  watch: number;
  /** Gidilen alan; -1: henüz seçilmedi */
  target: number;
  at: [number, number] | null;
  plan: Plan | null;
  closures: Closure[];
  /** Haritanın en son ortalandığı yer */
  framed: [number, number] | null;
  arrived: boolean;
  /** Konum haritanın dışında */
  outside: boolean;
  /** Son bilinen konum: enlem, boylam, yanılma payı */
  fix: [number, number, number] | null;
  /** Daha uygun bir bölgeye geçiliyor; `early`: ilk konumda, yani alan orada yeniden seçilmeli */
  moving: boolean;
  early: boolean;
  /** Son konum denemesi sorunluydu */
  trouble?: boolean;
}
const ARRIVED = 15, STEP = 5, REFRAME = 45; // m
const AWAY = 150; // m: evden bundan uzakta yola çıkana, bulunduğu yere göre alan seçilir
const VAGUE = 300; // m: konum bundan çok yanılabiliyorsa yol göstermek yanıltır

/** "Evimin planı" sekmesi: evin yerine göre hem yakın hem güvenli alan, nedenleri, yolu ve yedeği. */
export class PlanPanel {
  /** Evin haritadaki yeri; ev yoksa ya da başka bölgedeyse null */
  home: [number, number] | null = null;
  private address: Place | null = null;
  chosen = -1;
  private walker = 0;
  /** Haritadan elle seçilen alan; -1 ise öneri gösterilir */
  private picked = -1;
  private advice = NOTHING;
  private walk: Walk | null = null;
  /** Konum beklenirken eve elle dokunulursa geç gelen konum onu değiştirmesin */
  private asked = 0;

  constructor(private readonly map: MapData, private readonly graph: Graph, private readonly hooks: PlanHooks, saved?: PlanSaved) {
    // Ev, enlem ve boylam olarak saklanır: harita büyüse de yeri kaymaz.
    const [lat, lon] = (memory.get('evim') ?? '').split(',').map(Number);
    this.address = saved && saved.home ? saved.home : lat && lon ? [lat, lon] : null;
    this.home = this.address && this.onMap(this.address);
    this.walker = Math.min(WALKERS.length - 1, Number(memory.get('kim')) || 0);
    WALKERS.forEach((w, i) => {
      const b = document.createElement('button');
      b.textContent = w.name;
      b.onclick = () => { this.walker = i; memory.set('kim', String(i)); this.update(true); };
      $('walkers').append(b);
    });
    $('locate').onclick = () => this.locate();
    $('share').onclick = () => { void this.share(); };
    $('planAuto').onclick = () => { this.picked = -1; this.update(true); };
    $('forget').onclick = () => {
      this.home = this.address = null;
      this.picked = -1;
      this.asked++;
      this.say('');
      for (const k of ['evim', 'yakin', 'yakinTel']) memory.set(k, '');
      this.kin.forEach((i) => { i.value = ''; });
      this.update(false);
    };
    this.kin.forEach((input, i) => {
      const key = i ? 'yakinTel' : 'yakin';
      input.value = memory.get(key) ?? '';
      input.oninput = () => { memory.set(key, input.value.trim()); this.renderForget(); };
    });
    $('walkBlocked').onclick = () => this.blockAhead();
    $('walkEnd').onclick = () => { this.stopWalk(); this.say(''); this.update(true); };
    for (const id of ['fine', 'walkFine']) $(id).onclick = () => { void this.fine(); };
    $('print').hidden = window !== window.top; // başka sayfaya gömülüyken tarayıcı yazdırmaya izin vermiyor
    $('print').onclick = () => this.print();
    if (saved && saved.walk) this.setOff(saved.walk);
  }

  saved(): PlanSaved {
    const w = this.walk, spot = (c: Closure, s: number): Place => {
      const p = [0, 0];
      pointAt(this.graph.edges[c.edge], s, p);
      return this.earth(p[0], p[1]);
    };
    return {
      home: this.address,
      walk: w && !w.arrived ? {
        target: w.target >= 0 && !w.early ? this.map.areas[w.target].no : -1, at: w.fix,
        closures: w.closures.map((c): [Place, Place, 1 | -1] => [spot(c, c.from), spot(c, c.to), c.dir]),
      } : null,
    };
  }

  stop(): void { this.asked++; this.stopWalk(); }

  private readonly kin = [$<HTMLInputElement>('kinName'), $<HTMLInputElement>('kinPhone')];

  private renderForget(): void { $('stored').hidden = !this.address && !this.kin.some((i) => i.value); }

  get walking(): boolean { return !!this.walk; }
  /** Yola çıkmak istedi ama konumu daha gelmedi */
  get waiting(): boolean { return !!this.walk && !this.walk.at; }

  /** Yürürken "önüm kapalı" denen yerler; yürünmüyorsa null. */
  get obstacles(): Debris[] | null {
    return this.walk && this.walk.closures.map((c) => {
      const p = [0, 0];
      pointAt(this.graph.edges[c.edge], (c.from + c.to) / 2, p);
      return { x: p[0], y: p[1], r: 9 };
    });
  }

  private fromEarth(lat: number, lon: number): [number, number] {
    const { origin, perDegree } = this.map.meta;
    return [(lon - origin[1]) * perDegree[0], (lat - origin[0]) * perDegree[1]];
  }

  private earth(x: number, y: number): Place {
    const { origin, perDegree } = this.map.meta;
    return [origin[0] + y / perDegree[1], origin[1] + x / perDegree[0]];
  }

  private toEarth(x: number, y: number): [string, string] {
    const [lat, lon] = this.earth(x, y);
    return [lat.toFixed(5), lon.toFixed(5)];
  }

  /** Yerin haritadaki karşılığı; bu bölgede değilse null. */
  private onMap([lat, lon]: Place): [number, number] | null {
    const p = this.fromEarth(lat, lon);
    return this.inside(p[0], p[1]) ? p : null;
  }

  /** Deniz kabarırsa güvenli sayılmayacak alan. */
  risky(area: number): boolean { return unsafe(this.map.areas[area]); }

  private inside(x: number, y: number): boolean {
    const [x0, y0, x1, y1] = this.map.meta.bounds.map((v) => v / 10);
    return x > x0 && x < x1 && y > y0 && y < y1;
  }

  setHome(x: number, y: number): void { this.settle(this.earth(x, y)); }

  private settle(place: Place): void {
    this.asked++;
    if (this.walk) this.stopWalk(); // konum beklerken yerini elle gösterdi
    this.say('');
    this.address = place;
    this.home = this.onMap(place);
    this.picked = -1;
    memory.set('evim', place.map((v) => v.toFixed(5)).join(','));
    if (this.hooks.near(place[0], place[1])) this.say('Çevresi daha iyi görünen harita açılıyor.');
    this.update(true);
  }

  /** Sekme açılınca: ev başka bölgedeyse onun haritasına geçer. */
  goHome(): void {
    if (!this.walk && this.address && !this.home) this.hooks.near(this.address[0], this.address[1]);
  }

  /** Konum daha gelmeden başka sekmeye geçildiyse yola çıkmaktan vazgeçilir. */
  stopWaiting(): void {
    if (!this.waiting) return;
    this.stopWalk();
    this.say('');
  }

  /** Tabelasına dokunulan alanın yolunu gösterir. */
  pick(area: number): void {
    if (this.walk) {
      if (!this.walk.at) return;
      if (this.walk.arrived) this.track(this.walk); // varınca durmuştu
      Object.assign(this.walk, { target: area, arrived: false });
      this.say('');
      this.reroute(true);
      return;
    }
    if (!this.home) return;
    this.picked = area;
    this.update(true);
  }

  update(focus: boolean): void {
    const w0 = this.walk;
    for (const id of ['planHome', 'go']) $(id).hidden = !!w0;
    for (const id of ['walkRow', 'walkWay', 'walkInfo']) $(id).hidden = !w0;
    this.renderForget();
    if (w0) { this.renderWalk(w0, focus); return; }
    Array.from($('walkers').children).forEach((b, i) => b.setAttribute('aria-pressed', String(i === this.walker)));
    const home = this.home, closed = this.hooks.closed(), blocks = this.hooks.blocks(), w = WALKERS[this.walker];
    this.advice = home ? advise(this.map, this.graph, home[0], home[1], w, blocks, (a) => !closed.has(a), this.picked) : NOTHING;
    const { best, spare } = this.advice, area = best && this.map.areas[best.area];
    this.chosen = best ? best.area : -1;
    if (this.chosen !== this.picked) this.picked = -1;

    $('planResult').textContent = !home ? 'Haritada evine dokun, sana en uygun toplanma alanını gör.'
      : best && area ? `${area.name}, evinden yürüyerek ${about(best.seconds)}.` : 'Evinden açık bir toplanma alanına yol kalmadı.';
    $('planBody').hidden = !home;
    if (home) {
      const alert = this.alert(home, best);
      $('planCoast').textContent = alert;
      $('planCoast').hidden = !alert;
      $('planWhyHead').textContent = this.picked < 0 ? 'Neden burası?' : 'Bu alan nasıl?';
      $('planAuto').hidden = this.picked < 0;
      $('planWhy').textContent = '';
      for (const [good, text] of best && area ? this.reasons(home, best, area) : []) {
        const li = document.createElement('li');
        li.className = good ? 'ok' : 'mind';
        li.textContent = text;
        $('planWhy').append(li);
      }
      $('planWhyHead').hidden = !best;
      $('planWay').textContent = best ? `${meters(best.meters)}. ${best.streets.length ? `Geçeceğin yollar: ${best.streets.join(', ')}.` : ''}`
        : 'Haritadaki enkazı temizle ya da kapattığın alanları aç.';
      $('planSpare').textContent = spare ? `${this.map.areas[spare.area].name}: ${meters(spare.meters)}, ${about(spare.seconds)}. ${this.risky(spare.area) ? 'Dikkat, bu alan alçakta.' : ''}`
        : 'Başka açık alana yol bulunamadı.';
      $('planWheel').hidden = w.stairs;
      $('planScene').hidden = !(blocks.size || closed.size);
    }
    this.hooks.show(home, best, focus);
  }

  /** Evin yerine ve seçilen alana göre en önemli uyarı. */
  private alert([x, y]: [number, number], best: Plan | null): string {
    if (best && this.risky(best.area)) return `Dikkat: ${this.map.areas[best.area].name} alçakta. Kuvvetli depremden sonra deniz kabarabilir; resmî açıklamayı beklemeden denizden ve dereden uzağa, yükseğe yürü.`;
    if (inLow(this.map, x, y)) return `Evin alçak bölgede, denizden yaklaşık ${Math.max(1, elevation(this.map, x, y))}\u00a0m yüksekte. Kuvvetli depremden sonra deniz kabarabilir. Uyarı bekleme, sarsıntı durunca hemen yola çık.`;
    return '';
  }

  /** Önerinin gerekçeleri: [olumlu mu, cümle]. */
  private reasons([x, y]: [number, number], best: Plan, area: AreaData): [boolean, string][] {
    const { nearest, direct } = this.advice, out: [boolean, string][] = [];
    if (!this.hooks.inDistrict(x, y)) out.push([false, 'Burası Kadıköy’ün dışında. Kendi ilçenin alanları bu haritada yok; sana daha yakın olanı e-Devlet’ten öğren.']);
    else if (this.toBorder(x, y) < Math.min(best.meters, 500)) out.push([false, 'İlçe sınırına yakınsın. Komşu ilçenin daha yakın bir alanı olabilir; onlar bu haritada yok, e-Devlet’ten bak.']);
    if (nearest) {
      const other = this.map.areas[nearest.area], gap = best.meters - nearest.meters;
      if (nearest.area === best.area) out.push([true, 'Evine en yakın resmî toplanma alanı.']);
      else if (this.picked >= 0) out.push([false, `En yakın alan değil: ${other.name} ${meters(gap)} daha yakın.`]);
      else {
        const why = unsafe(other) ? 'alçakta, deniz kabarırsa su basabilir' : other.note ? 'durumu belirsiz'
          : other.m2 < 1000 ? 'çok küçük' : 'yolu daha dar sokaklardan geçiyor';
        out.push([true, gap < 10 ? `${other.name} da aynı uzaklıkta, ama ${why}.` : `${other.name} ${meters(gap)} daha yakın, ama ${why}.`]);
      }
    }
    out.push(unsafe(area) ? [false, `Alçakta, denizden yaklaşık ${Math.max(1, Math.round(area.elev))}\u00a0m yüksek. Deniz kabarırsa su basabilir.`]
      : [true, `Denizden yaklaşık ${Math.round(area.elev)}\u00a0m yüksekte, alçak bölgenin dışında.`]);
    const saved = direct ? best.meters - direct.meters : 0;
    if (saved >= 30 && direct && direct.narrow - best.narrow >= 30) out.push([true, `Yol, en kısasından ${meters(saved)} uzun ama daha geniş sokaklardan geçiyor.`]);
    const climb = Math.round(area.elev - elevation(this.map, x, y));
    if (this.walker && climb >= 8) out.push([false, `Yolun sonu evinden yaklaşık ${climb}\u00a0m yukarıda. Yokuşta süre uzar, yanında biri olsun.`]);
    if (best.narrow >= 60) out.push([false, `Yolun ${meters(best.narrow)} kadarı dar sokak. Bina yıkılırsa kapanabilir; oyalanma, binalardan uzak yürü.`]);
    else out.push([true, 'Yolun neredeyse tamamı geniş ya da binalardan uzak.']);
    const people = Math.floor(area.m2 / PER_PERSON / 100) * 100;
    out.push([people >= 1000, people >= 1000 ? `Yaklaşık ${count(people)} kişi sığar.` : `Küçük: yaklaşık ${count(people)} kişi sığar. Doluysa yedek alana yürü.`]);
    if (area.kind === 'okul') out.push([false, 'Toplanma yeri okulun bahçesi. Kapısı kapalıysa yedek alana yürü.']);
    if (area.note) out.push([false, area.note]);
    const outside = this.map.outside.map(([name, ax, ay]) => ({ name, d: Math.hypot(ax / 10 - x, ay / 10 - y) })).sort((a, b) => a.d - b.d)[0];
    if (outside && outside.d * 1.3 < best.meters * 0.85) out.push([false, `Haritanın dışında daha yakın bir resmî alan olabilir: ${outside.name}, kuş uçuşu ${meters(outside.d)}.`]);
    return out;
  }

  /** İlçe sınırına kuş uçuşu uzaklık (m); sınır bu haritada görünmüyorsa sonsuz. */
  private toBorder(x: number, y: number): number {
    let least = Infinity;
    for (const l of this.map.border) for (let k = 0; k + 3 < l.length; k += 2) {
      const ax = l[k] / 10, ay = l[k + 1] / 10, dx = l[k + 2] / 10 - ax, dy = l[k + 3] / 10 - ay;
      const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
      least = Math.min(least, Math.hypot(x - ax - t * dx, y - ay - t * dy));
    }
    return least;
  }

  // --- yola çıkınca ---

  /** Bulunulan yerden alana götürür; ev seçilmiş olması gerekmez. `kept`: başka bölgeden sürdürülen yürüyüş. */
  setOff(kept?: NonNullable<PlanSaved['walk']>): void {
    if (!('geolocation' in navigator)) { this.say('Bu tarayıcı konum vermiyor. Haritada bulunduğun yere dokun, yolu oradan göstereyim.'); this.update(false); return; }
    this.say('');
    this.asked++;
    if (this.walk) this.stopWalk();
    const w: Walk = {
      watch: 0, at: null, plan: null, framed: null, arrived: false, outside: false, fix: null, moving: false, early: false,
      target: kept ? this.map.areas.findIndex((a) => a.no === kept.target) : this.chosen,
      closures: kept ? kept.closures.map(([a, b, dir]) => this.closure(a, b, dir)) : [],
    };
    this.walk = w;
    window.scrollTo(0, 0); // telefonda harita ve yön yazısı birlikte görünsün
    this.track(w);
    if (kept && kept.at) this.arrive(w, kept.at[0], kept.at[1], kept.at[2], true);
    else {
      // Hassas konum gecikebilir; telefonun az önce bildiği yer hemen kullanılır.
      navigator.geolocation.getCurrentPosition(({ coords: c }) => {
        if (this.walk === w && !w.fix && c.accuracy <= VAGUE) this.arrive(w, c.latitude, c.longitude, c.accuracy);
      }, () => { /* izleme sürüyor */ }, { maximumAge: 60000, timeout: 5000 });
    }
    this.update(false);
  }

  /** Başka bölgede kapatılmış yol kısmının bu haritadaki karşılığı. */
  private closure(a: Place, b: Place, dir: 1 | -1): Closure {
    const p = this.fromEarth(a[0], a[1]), q = this.fromEarth(b[0], b[1]);
    const mid = nearestEdge(this.graph, (p[0] + q[0]) / 2, (p[1] + q[1]) / 2), only = (e: Edge) => e === this.graph.edges[mid.edge];
    const s = nearestEdge(this.graph, p[0], p[1], only).s, t = nearestEdge(this.graph, q[0], q[1], only).s;
    return { edge: mid.edge, from: Math.min(s, t), to: Math.max(s, t), dir };
  }

  /** Konumu izlemeye başlar; her yeni konumda yolu yeniler. */
  private track(w: Walk): void {
    w.watch = navigator.geolocation.watchPosition(({ coords }) => {
      if (this.walk !== w) return;
      if (coords.accuracy > VAGUE) {
        w.trouble = true;
        this.say(`Konumun ${meters(coords.accuracy)} yanılabilir, bu yüzden yol gösterilmiyor. Açık havada biraz bekle ya da haritada bulunduğun yere dokun.`);
        return;
      }
      this.arrive(w, coords.latitude, coords.longitude, coords.accuracy);
    }, (err) => {
      if (this.walk !== w) return;
      w.trouble = true;
      if (err.code === 1) { this.stopWalk(); this.update(false); }
      this.say(err.code === 1 ? 'Konum izni verilmedi. Haritada bulunduğun yere dokun, yolu oradan göstereyim.' : 'Konum alınamıyor. Turuncu çizgideki sokak adlarını izle; açık alanda yeniden denenir.');
    }, { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
  }

  /** Yeni konum geldi. */
  private arrive(w: Walk, lat: number, lon: number, accuracy: number, kept = false): void {
    const first = !w.at;
    w.fix = [lat, lon, accuracy];
    const [x, y] = this.fromEarth(lat, lon), out = !this.inside(x, y), moving = this.hooks.near(lat, lon);
    if (moving && !w.moving && first && !kept) w.early = true;
    const changed = out !== w.outside || moving !== w.moving;
    w.outside = out;
    w.moving = moving;
    if (changed) this.update(false);
    if (w.trouble) { w.trouble = false; this.say(''); }
    if (out || (w.at && Math.hypot(x - w.at[0], y - w.at[1]) < STEP)) return;
    this.say(accuracy > 60 ? `Konumun ${meters(accuracy)} kadar yanılabilir. Sokak adlarına da bak.` : '');
    w.at = [x, y];
    if (first && !kept) this.firstTarget(w);
    this.reroute(!w.framed || Math.hypot(x - w.framed[0], y - w.framed[1]) > REFRAME);
  }

  /**
   * Plandaki alan ancak evden çıkana uyar. Uzaktaysa ya da plan simülasyondaki hayalî enkaza göre
   * yapıldıysa, bulunduğu yere göre yeniden seçilir. Elle seçilen alana dokunulmaz.
   */
  private firstTarget(w: Walk): void {
    if (this.picked >= 0 || !w.at) return;
    const away = !this.home || Math.hypot(w.at[0] - this.home[0], w.at[1] - this.home[1]) > AWAY;
    if (away || this.hooks.blocks().size || this.hooks.closed().size) w.target = -1;
  }

  private stopWalk(): void {
    if (this.walk) navigator.geolocation.clearWatch(this.walk.watch);
    this.walk = null;
  }

  /** Bulunduğu yerden alana yolu yeniden hesaplar; o alana yol kalmadıysa başka alan seçer. */
  private reroute(focus: boolean): void {
    const w = this.walk;
    if (!w || !w.at || w.arrived) return;
    const who = WALKERS[this.walker], blocks = closureBlocks(w.closures), open = () => true;
    const [x, y] = standing(this.graph, w.closures, w.at[0], w.at[1], (e: Edge) => who.stairs || e.cls !== STEPS);
    let plan = w.target >= 0 ? planRoute(this.map, this.graph, x, y, who, blocks, { open: (a) => a === w.target, careful: true }) : null;
    if (!plan) {
      plan = advise(this.map, this.graph, x, y, who, blocks, open).best;
      if (plan && w.target >= 0) this.say(`${this.map.areas[w.target].name} için yol kalmadı. Şimdi ${this.map.areas[plan.area].name} gösteriliyor.`);
    }
    w.plan = plan;
    if (plan) {
      w.target = plan.area;
      const { polys } = this.map.areas[plan.area];
      w.arrived = plan.meters < ARRIVED || polys.some((p) => insidePolygon(p, w.at![0] * 10, w.at![1] * 10));
      if (w.arrived) { navigator.geolocation.clearWatch(w.watch); this.say(''); } // pil boşa gitmesin
    }
    if (focus) w.framed = w.at;
    this.update(focus);
  }

  private blockAhead(): void {
    const w = this.walk;
    if (!w || !w.at) return;
    this.say('');
    if (!w.plan) { w.closures = []; this.reroute(true); return; }
    const c = closeAhead(w.plan.way);
    if (!c) { this.say('Alana çok yakınsın, başka bir girişten dolaş.'); return; }
    w.closures.push(c);
    this.reroute(true);
  }

  private renderWalk(w: Walk, focus: boolean): void {
    const area = w.target >= 0 ? this.map.areas[w.target] : null, { plan, at } = w;
    this.chosen = w.target;
    $('planResult').textContent = w.outside ? (w.moving ? 'Bulunduğun yerin haritası açılıyor.' : 'Haritanın dışındasın.') : !at ? 'Konumun bekleniyor.'
      : w.arrived && area ? `${area.name} toplanma alanındasın.`
        : plan && area ? `${area.name}: ${meters(plan.meters)} kaldı, ${about(plan.seconds)}.` : 'Buradan açık bir yol kalmadı.';
    $('walkWay').textContent = w.outside ? (w.moving ? '' : 'Harita yalnızca Kadıköy’ü kapsıyor. En yakın açık, geniş yere yürü.') : !at ? 'Açık havada birkaç saniye sürebilir. Beklemek istemezsen haritada bulunduğun yere dokun.'
      : w.arrived && area ? (unsafe(area) ? 'Bu alan alçakta. Sarsıntı kuvvetliyse burada bekleme, denizden ve dereden uzağa, yükseğe yürü.' : 'Burada kal, görevlileri dinle. Hasarlı binaya geri dönme.')
        : plan ? (plan.streets.length ? `Şimdi ${plan.streets[0]}${plan.streets[1] ? `, sonra ${plan.streets[1]}` : ''}.` : 'Turuncu çizgiyi izle.')
          : 'Binalardan uzak, en yakın açık yerde bekle ya da işaretlerini silip yeniden dene.';
    $('walkBlocked').textContent = at && !plan ? 'İşaretleri sil' : 'Önüm kapalı';
    $('walkBlocked').hidden = !at || w.arrived || w.outside;
    const wet = at && !w.outside && !w.arrived && inLow(this.map, at[0], at[1]);
    $('walkLow').hidden = !wet;
    this.hooks.show(w.outside ? null : at, w.arrived || w.outside ? null : plan, focus);
  }

  say(text: string): void {
    $('planNote').textContent = text;
    $('planNote').hidden = !text;
  }

  private locate(): void {
    if (!('geolocation' in navigator)) { this.say('Bu tarayıcı konum vermiyor. Haritada evine dokun.'); return; }
    const turn = ++this.asked;
    this.say('Konumun bekleniyor');
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      if (turn !== this.asked) return;
      const place: Place = [coords.latitude, coords.longitude];
      if (coords.accuracy > VAGUE) { this.say(`Konumun ${meters(coords.accuracy)} yanılabilir, bu yüzden işaretlenmedi. Haritada evine dokun.`); return; }
      if (!this.onMap(place) && !this.hooks.near(place[0], place[1])) { this.say('Şu an haritanın dışındasın. Harita yalnızca Kadıköy’ü kapsıyor.'); return; }
      this.settle(place);
      if (coords.accuracy > 60) this.say(`Konumun yaklaşık ${meters(coords.accuracy)} yanılabilir. İşaret yanlış yerdeyse haritada doğru yere dokun.`);
    }, () => { if (turn === this.asked) this.say('Konum alınamadı. Haritada evine dokun.'); }, { enableHighAccuracy: true, timeout: 15000 });
  }

  /** Aileye gönderilecek kısa metin; evin yeri metne yazılmaz. */
  text(): string {
    const { best, spare } = this.advice;
    if (!best) return '';
    const line = (p: Plan) => `${this.map.areas[p.area].name}, evden ${meters(p.meters)}, ${about(p.seconds)} (${WALKERS[this.walker].name.toLocaleLowerCase('tr')})`;
    const [cx, cy] = this.map.areas[best.area].c, [lat, lon] = this.toEarth(cx / 10, cy / 10);
    return [
      'Deprem sonrası buluşma planımız', `Buluşma yeri: ${line(best)}`,
      best.streets.length ? `Yol: ${best.streets.join(', ')}` : '',
      spare ? `Oraya gidemezsek: ${line(spare)}` : '',
      `Harita: https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=17/${lat}/${lon}`, 'Acil çağrı: 112',
    ].filter(Boolean).join('\n');
  }

  /** "İyiyim" mesajı. Konum yalnızca yürürken ve gönderen kişi istediği için yazılır. */
  fineText(): string {
    const w = this.walk, place = w && w.target >= 0 ? this.map.areas[w.target].name : '', { best } = this.advice;
    const [lat, lon] = w && w.at && !w.outside ? this.toEarth(w.at[0], w.at[1]) : ['', ''];
    return [
      'İyiyim.', w && w.outside ? '' : w && w.arrived ? `${place} toplanma alanındayım.` : place ? `${place} toplanma alanına yürüyorum.` : best ? `Buluşma yerimiz: ${this.map.areas[best.area].name}.` : '',
      lat ? `Konumum: https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=17/${lat}/${lon}` : '',
    ].filter(Boolean).join(' ');
  }

  private async fine(): Promise<void> {
    const text = this.fineText(), phone = this.kin[1].value.replace(/[^\d+]/g, '');
    // Mesaj uygulaması telefonda açılır; bilgisayarda ve başka sayfaya gömülüyken paylaşma ya da kopyalama çalışır.
    const onPhone = window === window.top && 'ontouchstart' in window && !window.matchMedia('(pointer: fine)').matches;
    if (onPhone && (phone || !navigator.share)) { location.href = `sms:${phone}?&body=${encodeURIComponent(text)}`; return; }
    await this.send(text, 'Mesaj kopyalandı. Yakınına yapıştırıp gönderebilirsin.');
  }

  private print(): void {
    const { best, spare } = this.advice;
    if (!best) { this.say('Önce haritada evine dokun.'); return; }
    const line = (p: Plan) => `${this.map.areas[p.area].name}. Evden ${meters(p.meters)}, ${about(p.seconds)}.${this.risky(p.area) ? ' Dikkat, alçakta.' : ''}`;
    const [name, phone] = this.kin.map((i) => i.value.trim());
    printSheet({
      title: 'Deprem sonrası aile planımız', picture: this.hooks.picture(best), blanks: 4,
      rows: [['Buluşma yeri', line(best)], ['Yol', best.streets.join(', ')], ['Oraya gidilemezse', spare ? line(spare) : ''],
        ['Yürüyen', WALKERS[this.walker].name], ['Bölge dışındaki yakınımız', [name, phone].filter(Boolean).join(', ') || '______________________________'], ['Acil çağrı', '112']],
      notes: ['Sarsıntı sürerken çök, kapan, tutun. Durunca gazı, suyu, elektriği kapat; ayakkabını giy, çantanı al.',
        'Gaz kokusu varsa düğmelere dokunma, kapıyı pencereyi aç, hemen çık.',
        'Binalardan uzak yürü. Yol kapalıysa zorlama, dolaş. Asansöre ve arabaya binme.',
        'Deniz ya da dere kenarındaysan uyarı bekleme, yükseğe yürü.',
        'Arama yapma, mesaj yaz. Herkes bölge dışındaki yakınımıza haber versin.',
        `Bu yol harita verisinden hesaplandı, resmî plan değildir. Toplanma alanını e-Devlet’ten doğrula, yolu birlikte yürü.`],
    });
  }

  private async share(): Promise<void> {
    const text = this.text();
    if (!text) { this.say('Önce haritada evine dokun.'); return; }
    await this.send(text, 'Plan kopyalandı. Mesaja yapıştırıp ailene gönderebilirsin.');
  }

  private async send(text: string, copied: string): Promise<void> {
    try {
      if (navigator.share) { await navigator.share({ text }); return; }
      await navigator.clipboard.writeText(text);
      this.say(copied);
    } catch (err) {
      if ((err as Error).name === 'AbortError') return;
      this.say(text); // paylaşma ve kopyalama kapalıysa metin elle seçilebilsin
    }
  }
}
