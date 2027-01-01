import { canKeepScreenOn, keepScreenOn } from './screen';
import { nearestEdge, NO_WHEELS, pointAt, STEPS, type Edge, type Graph } from '../sim/graph';
import { advise, doubtful, fenced, nearestStreet, planRoute, unsafe, WALKERS, type Advice, type Plan } from '../sim/plan';
import { distanceTo, toLine } from '../sim/random';
import { elevation, inLow } from '../sim/terrain';
import type { AreaData, Debris, MapData } from '../sim/types';
import { closeAhead, closureBlocks, standing, type Closure } from '../sim/walk';
import { about, count } from './format';
import { memory } from './memory';
import { printSheet } from './sheet';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const meters = (m: number) => `${count(Math.max(10, Math.round(m / 10) * 10))}\u00a0m`;
/** "En yakın sokak Moda Caddesi, kuş uçuşu 60 m kuzeyde." Aradaki geçiş bilinmediği için yol çizilmez. */
const toStreet = (s: ReturnType<typeof nearestStreet>) => (s
  ? `${s.name ? `En yakın sokak ${s.name},` : 'En yakın yol'} kuş uçuşu ${meters(s.meters)} ${s.side}. Arada duvar olabilir, bulunduğun yerin çıkışını kullan.` : '');
const NOTHING: Advice = { best: null, spare: null, nearest: null, direct: null, why: '' };
const NOWHERE = new Map<number, [number, number][]>();
const anywhere = () => true;

export interface PlanHooks {
  /** Harita çizgisini ve ev işaretini günceller; `focus` ise yolu kadraja alır. */
  show(home: [number, number] | null, plan: Plan | null, focus: boolean): void;
  /** Yolun, yazdırılacak düz harita resmi */
  picture(plan: Plan): string;
  /** Konumu ya da evi bildirir; oraya daha uygun bir bölge haritası açılıyorsa true. */
  near(lat: number, lon: number): boolean;
  inDistrict(x: number, y: number): boolean;
  /** Cihazdaki bütün kayıtlar silindi */
  forgotten(): void;
}

type Place = [number, number]; // enlem, boylam
/** Gerekçe satırı: olumlu, dikkat ya da yalnızca bilgi */
type Reason = ['ok' | 'mind' | 'info', string];
/** Bölge değişince ya da sayfa yenilenince korunan durum; yerler enlem ve boylamdır. */
export interface PlanSaved {
  home: Place | null;
  /** at: enlem, boylam, yanılma payı; elle gösterilen yerde yanılma payı -1 */
  walk: null | { target: number; closures: [Place, Place, 1 | -1][]; at: [number, number, number] | null };
}

/** Yola çıkmış kişi. */
interface Walk {
  watch: number;
  /** Konumun eskidiğini yazan ve varınca seyrek seyrek bakan saatler */
  clock: number;
  guard: number;
  /** Gidilen alan; -1: henüz seçilmedi */
  target: number;
  at: [number, number] | null;
  plan: Plan | null;
  /** Yol verilmediyse nedeni */
  why: Advice['why'];
  /** Sokağa uzaksa en yakın sokak */
  street: string;
  closures: Closure[];
  /** Haritanın en son ortalandığı yer */
  framed: [number, number] | null;
  arrived: boolean;
  /** Alanın içinde üst üste alınan hassas konum sayısı */
  within: number;
  /** Konum haritanın dışında */
  outside: boolean;
  /** Son bilinen konum: enlem, boylam, yanılma payı */
  fix: [number, number, number] | null;
  /** Son konumun geldiği an */
  seen: number;
  /** Yeri haritaya dokunarak gösterdi */
  hand: boolean;
  /** Daha uygun bir bölgeye geçiliyor; `early`: ilk konumda, yani alan orada yeniden seçilmeli */
  moving: boolean;
  early: boolean;
  /** Planda bakılan ama yeri doğrulanmadığı ya da alçakta olduğu için götürülmeyen alan; bir kez söylenir */
  passed: string;
  /** Son konum denemesi sorunluydu: izin yok, sinyal yok ya da çok kaba */
  trouble: '' | 'denied' | 'lost' | 'vague';
}
const STEP = 5, REFRAME = 45; // m
const AWAY = 150; // m: evden bundan uzakta yola çıkana, bulunduğu yere göre alan seçilir
const SURE = 30; // m: "vardın" demek için konum en çok bu kadar yanılabilir
const GOOD = 50; // m: bundan kaba konum elle gösterilen yerin önüne geçmez
const VAGUE = 100; // m: konum bundan çok yanılabiliyorsa yol göstermek yanıltır
const NEAR = 30; // m: alana bu kadar kalınca tabelayı gözle aramak gerekir
const LEFT = 60; // m: varan kişi alandan bu kadar uzaklaşırsa yol yeniden gösterilir
const STALE = 20000; // ms: bundan eski konum "son bilinen" diye yazılır
const CHECKUP = 60000; // ms: varınca konuma bu aralıkla bakılır
const YARD: Record<string, string> = { okul: 'okulun bahçesi', 'üniversite': 'üniversitenin bahçesi', cami: 'caminin bahçesi', spor: 'spor tesisi' };

/** Yol verilmediğinde söylenecekler: [başlık, açıklama]. */
const NO_WAY: Record<'far' | 'passage' | 'none', [string, string]> = {
  far: ['Burası haritadaki sokaklara uzak.', 'Haritada en yakın sokak çok uzak, bu yüzden yol gösterilmiyor. Bulunduğun sokağa dokun.'],
  passage: ['Güvenle önerilebilecek bir yol bulunamadı.', 'Buradan toplanma alanına yalnızca köprü, tünel ya da alt geçitle varılıyor. Depremde zarar görmüş olabilirler, bu yüzden yol gösterilmiyor.'],
  none: ['Buradan toplanma alanına yol bulunamadı.', 'Haritada açık bir yol kalmadı.'],
};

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
      this.walker = 0;
      this.asked++;
      memory.clear();
      this.kin.forEach((i) => { i.value = ''; });
      hooks.forgotten();
      this.update(false);
      this.say('Bu cihazda saklanan her şey silindi.');
    };
    this.kin.forEach((input, i) => {
      const key = i ? 'yakinTel' : 'yakin';
      input.value = memory.get(key) ?? '';
      input.oninput = () => { memory.set(key, input.value.trim()); this.renderForget(); };
    });
    $('walkBlocked').onclick = () => this.blockAhead();
    $('walkEnd').onclick = () => { this.stopWalk(); this.say(''); this.update(true); };
    for (const id of ['fine', 'walkFine']) $(id).onclick = () => this.compose();
    $('msgPlace').onchange = () => this.renderMessage();
    $('msgClose').onclick = () => { $('message').hidden = true; };
    $('msgSend').onclick = () => { void this.fine(); };
    $('print').hidden = window !== window.top; // başka sayfaya gömülüyken tarayıcı yazdırmaya izin vermiyor
    $('print').onclick = () => this.print();
    $('screenRow').hidden = !canKeepScreenOn();
    $('screenOn').onchange = () => this.keepScreen(true);
    document.addEventListener('visibilitychange', this.awake);
    this.kept = saved ? saved.walk : null;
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

  private kept: PlanSaved['walk'];
  /** Başka bölgede başlayan yürüyüşü sürdürür; arayüzün geri kalanı kurulduktan sonra çağrılır. */
  resume(): void { if (this.kept) this.setOff(this.kept); this.kept = null; }

  stop(): void {
    this.asked++;
    document.removeEventListener('visibilitychange', this.awake);
    this.stopWalk();
  }
  /** Ekran kapalıyken konum gelmez; açılınca izleme yeniden başlatılır. */
  private readonly awake = (): void => {
    const w = this.walk;
    if (w && !document.hidden && !w.arrived && w.trouble !== 'denied') { this.track(w); this.renderWalk(w, false); }
    if (!document.hidden) this.keepScreen(false); // ekran kapanınca tarayıcı bunu kendiliğinden bırakır
  };

  /** Kutu işaretliyse ve kişi yoldaysa ekranı açık tutar, değilse bırakır. */
  private keepScreen(asked: boolean): void {
    const box = $<HTMLInputElement>('screenOn');
    void keepScreenOn(box.checked && !!this.walk && !this.walk.arrived).then((ok) => {
      if (ok || !asked) return;
      box.checked = false;
      this.say('Bu cihaz ekranı açık tutmaya izin vermedi. Ekran kararırsa dokun.');
    });
  }

  private readonly kin = [$<HTMLInputElement>('kinName'), $<HTMLInputElement>('kinPhone')];

  private renderForget(): void { $('forget').hidden = !this.address && !this.walker && !this.kin.some((i) => i.value); }

  get walking(): boolean { return !!this.walk; }
  /** Yola çıkmak istedi ama yeri daha bilinmiyor */
  get waiting(): boolean { return !!this.walk && !this.walk.at; }
  /** Haritaya dokunarak bulunduğu yeri gösterebilir */
  get tappable(): boolean { return !this.walk || !this.walk.at || this.walk.hand || !!this.walk.trouble; }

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

  /** Haritada bir yere dokunuldu: yoldaysa bulunduğu yer, değilse evi. Yoldayken kayıtlı eve dokunulmaz. */
  tap(x: number, y: number): void { if (this.walk) this.standHere(x, y); else this.settle(this.earth(x, y)); }

  private settle(place: Place): void {
    this.asked++;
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
      if (this.walk.arrived) this.track(this.walk); // varınca seyrekleşmişti
      Object.assign(this.walk, { target: area, arrived: false, within: 0 });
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
    document.body.classList.toggle('walking', !!w0);
    $('planHome').hidden = !!w0;
    for (const id of ['walkRow', 'walkWay', 'walkInfo']) $(id).hidden = !w0;
    $('planList').textContent = `Alan listesi ${this.map.meta.official} tarihli. Güncel olduğu doğrulanmadı, e-Devlet’ten bak.`;
    this.renderForget();
    if (w0) { this.renderWalk(w0, focus); return; }
    Array.from($('walkers').children).forEach((b, i) => b.setAttribute('aria-pressed', String(i === this.walker)));
    const { home } = this, w = WALKERS[this.walker], asked = this.picked;
    this.advice = home ? advise(this.map, this.graph, home[0], home[1], w, NOWHERE, anywhere, asked) : NOTHING;
    const { best, spare, why } = this.advice, area = best && this.map.areas[best.area];
    const street = home && why === 'far' ? toStreet(nearestStreet(this.map, this.graph, home[0], home[1], w, NOWHERE)) : '';
    this.chosen = best ? best.area : -1;
    if (asked >= 0 && this.chosen !== asked) {
      this.picked = -1;
      this.say(`${this.map.areas[asked].name} için köprü, tünel ya da alt geçitten geçmeyen bir yol bulunamadı.`);
    }

    $('planResult').textContent = !home ? 'Haritada evine dokun, yakınındaki resmî toplanma alanını gör.'
      : best && area ? `${area.name}, evinden yürüyerek ${about(best.seconds)}.` : NO_WAY[why || 'none'][0];
    $('planBody').hidden = !home;
    if (home) {
      const alert = this.alert(home, best);
      $('planCoast').textContent = alert;
      $('planCoast').hidden = !alert;
      $('planWhyHead').textContent = this.picked < 0 ? 'Neden burası?' : 'Bu alan nasıl?';
      $('planWhyHead').hidden = !best;
      $('planAuto').hidden = this.picked < 0;
      this.list('planWhy', best && area ? this.compared(home, best, area).concat(this.facts(best, home)) : []);
      $('planWay').textContent = best ? `${meters(best.meters)}. ${best.streets.length ? `Geçeceğin yollar: ${best.streets.join(', ')}.` : ''}` : street ? `${street} Yolu görmek için o sokağa dokun.` : NO_WAY[why || 'none'][1];
      $('planSpare').textContent = spare ? `${this.map.areas[spare.area].name}: ${meters(spare.meters)}, ${about(spare.seconds)}.`
        : 'Bu haritada uygun bir yedek bulunamadı. Ailenle yakındaki açık, geniş bir yeri yedek seç.';
      this.list('planSpareWhy', spare ? this.facts(spare, home).filter((r) => r[0] === 'mind') : []);
      $('planWheel').hidden = w.stairs;
    }
    this.hooks.show(home, best, focus);
  }

  private list(id: string, items: Reason[]): void {
    const host = $(id);
    host.textContent = '';
    for (const [kind, text] of items) host.append(Object.assign(document.createElement('li'), { className: kind, textContent: text }));
  }

  /** Evin yerine ve seçilen alana göre en önemli uyarı. */
  private alert([x, y]: [number, number], best: Plan | null): string {
    if (best && this.risky(best.area)) return `Dikkat: ${this.map.areas[best.area].name} alçakta. Kuvvetli depremden sonra deniz kabarabilir; resmî açıklamayı beklemeden denizden ve dereden uzağa, yükseğe yürü.`;
    if (inLow(this.map, x, y)) return `Evin alçak bölgede, denizden yaklaşık ${Math.max(1, elevation(this.map, x, y))}\u00a0m yüksekte. Kuvvetli depremden sonra deniz kabarabilir. Sarsıntı durunca uyarı bekleme, hemen yola çık.`;
    return '';
  }

  /** Evin yerine ve en yakın alana göre karşılaştırma. */
  private compared([x, y]: [number, number], best: Plan, area: AreaData): Reason[] {
    const { nearest, direct } = this.advice, out: Reason[] = [];
    if (!this.hooks.inDistrict(x, y)) out.push(['mind', 'Burası Kadıköy’ün ve Ataşehir’in dışında. Kendi ilçenin alanları bu haritada yok; sana daha yakın olanı e-Devlet’ten öğren.']);
    else if (this.toBorder(x, y) < Math.min(best.meters, 500)) out.push(['mind', 'İlçe sınırına yakınsın. Komşu ilçenin daha yakın bir alanı olabilir; onlar bu haritada yok, e-Devlet’ten bak.']);
    if (nearest) {
      const other = this.map.areas[nearest.area], gap = best.meters - nearest.meters;
      if (nearest.area === best.area) out.push(['ok', 'Listedeki alanlar içinde evine en yakın olanı.']);
      else if (this.picked >= 0) out.push(['mind', `En yakın alan değil: ${other.name} ${meters(gap)} daha yakın.`]);
      else {
        const why = doubtful(other) ? 'yeri ya da durumu doğrulanmadı' : unsafe(other) ? 'alçakta, deniz kabarırsa su basabilir'
          : nearest.passage ? 'yolu köprü, tünel ya da alt geçitten geçiyor' : nearest.low > best.low ? 'yolu alçak bölgeden geçiyor'
            : other.m2 < 1000 ? 'çok küçük' : fenced(other) && !fenced(area) ? 'çevrili, kapısı kilitli olabilir' : 'yolu daha dar sokaklardan geçiyor';
        out.push(['info', gap < 10 ? `${other.name} da aynı uzaklıkta, ama ${why}.` : `${other.name} ${meters(gap)} daha yakın, ama ${why}.`]);
      }
    }
    const longer = direct ? best.meters - direct.meters : 0;
    if (longer >= 30 && direct) {
      const why = direct.passage ? 'köprü, tünel ya da alt geçitten geçmiyor' : direct.low > best.low + 20 ? 'alçak bölgeden daha az geçiyor' : direct.narrow - best.narrow >= 30 ? 'daha geniş sokaklardan geçiyor' : '';
      if (why) out.push(['info', `Yol, en kısasından ${meters(longer)} uzun ama ${why}.`]);
    }
    const outside = this.map.outside.map(([name, ax, ay]) => ({ name, d: Math.hypot(ax / 10 - x, ay / 10 - y) })).sort((a, b) => a.d - b.d)[0];
    if (outside && outside.d * 1.3 < best.meters * 0.85) out.push(['mind', `Bu haritanın dışında daha yakın bir resmî alan olabilir: ${outside.name}, kuş uçuşu ${meters(outside.d)}.`]);
    return out;
  }

  /** Alan ve yolu hakkında bilinenler ve dikkat edilecekler. Önerilen, yedek ve elle seçilen alan için aynıdır. */
  private facts(plan: Plan, from: [number, number]): Reason[] {
    const area = this.map.areas[plan.area], out: Reason[] = [];
    if (area.guess) out.push(['mind', `Yeri doğrulanmadı: listede adı var, haritadaki yeri tahmin.${this.walk ? '' : ' Gitmeden e-Devlet’ten bak.'}`]);
    if (area.note) out.push(['mind', area.note]);
    if (unsafe(area)) out.push(['mind', `Alçakta, denizden yaklaşık ${Math.max(1, Math.round(area.elev))}\u00a0m yüksek. Deniz kabarırsa su basabilir.`]);
    if (YARD[area.kind]) out.push(['mind', `Toplanma yeri ${YARD[area.kind]}. Kapısı kilitli olabilir${this.walk ? '; öyleyse haritada başka bir tabelaya dokun' : ', önceden bak'}.`]);
    if (area.m2 && area.m2 < 1000) out.push(['mind', `Küçük: yaklaşık ${count(Math.round(area.m2 / 10) * 10)}\u00a0m². Dolu olabilir.`]);
    if (plan.leaving) out.push(['mind', 'Yol bir köprü, tünel ya da alt geçitten başlıyor. Sarsıntı durunca önce oradan çık.']);
    if (plan.low >= 20 && !inLow(this.map, from[0], from[1])) out.push(['mind', `Yolun ${meters(plan.low)} kadarı alçak bölgeden geçiyor, daha uygun yol bulunamadı. Orada oyalanma; deniz çekiliyorsa ya da su geliyorsa yükseğe dön.`]);
    if (plan.narrow >= 60) out.push(['mind', `Yolun ${meters(plan.narrow)} kadarı dar sokak. Bina yıkılırsa kapanabilir; binalardan uzak yürü.`]);
    if (plan.gates) out.push(['mind', 'Yolda bir kapı var, kapalı olabilir.']);
    const climb = Math.round(area.elev - elevation(this.map, from[0], from[1]));
    if (this.walker && climb >= 8) out.push(['mind', `Yolun sonu yaklaşık ${climb}\u00a0m yukarıda. Yokuşta süre uzar, yanında biri olsun.`]);
    if (area.m2 >= 1000) out.push(['info', `Alan yaklaşık ${count(Math.round(area.m2 / 100) * 100)}\u00a0m². Resmî kapasitesi bilinmiyor.`]);
    return out;
  }

  /** İlçe sınırına kuş uçuşu uzaklık (m); sınır bu haritada görünmüyorsa sonsuz. */
  private toBorder(x: number, y: number): number {
    return Math.min(...this.map.border.map((l) => toLine(l, x * 10, y * 10))) / 10;
  }

  // --- yola çıkınca ---

  /** Bulunulan yerden alana götürür; ev seçilmiş olması gerekmez. `kept`: başka bölgeden sürdürülen yürüyüş. */
  setOff(kept?: NonNullable<PlanSaved['walk']>): void {
    this.say('');
    this.asked++;
    if (this.walk) this.stopWalk();
    $('message').hidden = true;
    const w: Walk = {
      watch: 0, clock: 0, guard: 0, at: null, plan: null, why: '', street: '', framed: null, arrived: false, within: 0, outside: false, fix: null, seen: 0, hand: false,
      moving: false, early: false, passed: '', trouble: '',
      target: kept ? this.map.areas.findIndex((a) => a.no === kept.target) : this.chosen,
      closures: kept ? kept.closures.map(([a, b, dir]) => this.closure(a, b, dir)) : [],
    };
    this.walk = w;
    this.keepScreen(false);
    w.clock = window.setInterval(() => { if (this.walk === w && this.aged(w)) this.renderWalkText(w); }, 5000);
    window.scrollTo(0, 0); // telefonda harita ve yön yazısı birlikte görünsün
    if (!('geolocation' in navigator)) w.trouble = 'denied'; else this.track(w);
    if (kept && kept.at) {
      const [lat, lon, accuracy] = kept.at;
      if (accuracy < 0) { const [x, y] = this.fromEarth(lat, lon); this.standHere(x, y, true); } else this.arrive(w, lat, lon, accuracy, true);
    } else if (!w.trouble) {
      // Hassas konum gecikebilir; telefonun birkaç saniye önce bildiği yer hemen kullanılır.
      navigator.geolocation.getCurrentPosition(({ coords: c }) => {
        if (this.walk === w && !w.fix && c.accuracy <= VAGUE) this.arrive(w, c.latitude, c.longitude, c.accuracy);
      }, () => { /* izleme sürüyor */ }, { maximumAge: 10000, timeout: 5000 });
    }
    this.update(false);
  }

  /** Bulunduğu yeri haritaya dokunarak gösterdi. */
  private standHere(x: number, y: number, kept = false): void {
    const w = this.walk;
    if (!w) return;
    const first = !w.at, [lat, lon] = this.earth(x, y);
    Object.assign(w, { at: [x, y], hand: true, outside: false, arrived: false, within: 0, fix: [lat, lon, -1], seen: Date.now() });
    w.moving = this.hooks.near(lat, lon);
    if (w.moving && first && !kept) w.early = true;
    if (first && !kept) this.firstTarget(w);
    this.say(w.trouble === 'denied' ? 'Yol, dokunduğun yerden başlıyor. Yürüdükçe bulunduğun yere yeniden dokun.' : 'Yol, dokunduğun yerden başlıyor. Konumun gelince kendiliğinden düzelir.');
    this.reroute(true);
  }

  /** Başka bölgede kapatılmış yol kısmının bu haritadaki karşılığı. */
  private closure(a: Place, b: Place, dir: 1 | -1): Closure {
    const p = this.fromEarth(a[0], a[1]), q = this.fromEarth(b[0], b[1]);
    const mid = nearestEdge(this.graph, (p[0] + q[0]) / 2, (p[1] + q[1]) / 2), only = (e: Edge) => e === this.graph.edges[mid.edge];
    const s = nearestEdge(this.graph, p[0], p[1], only).s, t = nearestEdge(this.graph, q[0], q[1], only).s;
    return { edge: mid.edge, from: Math.min(s, t), to: Math.max(s, t), dir };
  }

  /** Konumu izlemeye (yeniden) başlar; her yeni konumda yolu yeniler. */
  private track(w: Walk): void {
    navigator.geolocation.clearWatch(w.watch);
    clearInterval(w.guard);
    w.watch = navigator.geolocation.watchPosition(({ coords }) => {
      if (this.walk !== w) return;
      if (coords.accuracy > VAGUE) {
        w.trouble = 'vague';
        this.say(`Konumun ${meters(coords.accuracy)} yanılabilir, bu kadar kaba konumla yol gösterilmez. Açık havada biraz bekle ya da haritada bulunduğun yere dokun.`);
        return;
      }
      this.arrive(w, coords.latitude, coords.longitude, coords.accuracy);
    }, (err) => {
      if (this.walk !== w) return;
      w.trouble = err.code === 1 ? 'denied' : 'lost';
      if (err.code === 1) navigator.geolocation.clearWatch(w.watch);
      this.say(err.code === 1 ? '' : w.at ? 'Konum alınamıyor. Sokak adlarını izle ya da haritada bulunduğun yere dokun; konum yeniden deneniyor.' : 'Konum alınamıyor, yeniden deneniyor. Haritada bulunduğun yere dokun, yolu oradan göstereyim.');
      this.renderWalk(w, false);
    }, { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
  }

  /** Yeni konum geldi. */
  private arrive(w: Walk, lat: number, lon: number, accuracy: number, kept = false): void {
    if (w.hand && accuracy > GOOD) return; // elle gösterilen yer daha doğru
    const first = !w.at;
    w.fix = [lat, lon, accuracy];
    w.seen = Date.now();
    const [x, y] = this.fromEarth(lat, lon), out = !this.inside(x, y), moving = this.hooks.near(lat, lon);
    if (moving && !w.moving && first && !kept) w.early = true;
    const changed = out !== w.outside || moving !== w.moving;
    w.outside = out;
    w.moving = moving;
    if (changed) this.update(false);
    if (accuracy <= GOOD) { if (w.trouble || w.hand) { w.trouble = ''; this.say(''); } } else {
      w.trouble = 'vague'; // doğru yeri haritada göstermesine izin verilir
      if (!out) this.say(`Konumun ${meters(accuracy)} kadar yanılabilir. Çizginin başladığı sokak seninki değilse haritada doğru yere dokun.`);
    }
    if (out) return;
    const moved = !w.at || w.hand || Math.hypot(x - w.at[0], y - w.at[1]) >= STEP;
    w.hand = false;
    if (moved) {
      if (accuracy <= GOOD && !w.arrived && w.at) this.say('');
      w.at = [x, y];
      if (first && !kept) this.firstTarget(w);
    }
    if (this.checkArrival(w, accuracy)) { this.update(true); return; }
    if (moved && !w.arrived) this.reroute(!w.framed || Math.hypot(x - w.framed[0], y - w.framed[1]) > REFRAME);
    else this.renderWalkText(w);
  }

  /**
   * Varış ancak hassas ve üst üste iki konum alanın içindeyse kabul edilir. Varınca konuma seyrek bakılır; kişi
   * alandan uzaklaştıysa yol yeniden gösterilir. Durum değiştiyse true.
   */
  private checkArrival(w: Walk, accuracy: number): boolean {
    if (!w.at || w.target < 0) return false;
    const gap = this.gap(w.target, w.at);
    if (w.arrived) {
      if (accuracy > GOOD || gap <= LEFT) return false;
      w.arrived = false;
      w.within = 0;
      this.keepScreen(false);
      this.track(w);
      this.reroute(true);
      this.say('Alandan uzaklaştın, yol yeniden gösteriliyor.');
      return true;
    }
    if (accuracy > SURE || gap > 0) { w.within = 0; return false; }
    if (++w.within === 1) {
      // Duran kişinin konumu kendiliğinden yenilenmez: izleme yeniden başlatılınca telefon yeni bir ölçüm yapar.
      setTimeout(() => { if (this.walk === w && !w.arrived && !w.hand && w.within === 1) this.track(w); }, 3000);
      return false;
    }
    w.arrived = true;
    this.say('');
    this.keepScreen(false);
    navigator.geolocation.clearWatch(w.watch); // pil boşa gitmesin
    w.guard = window.setInterval(() => {
      navigator.geolocation.getCurrentPosition(({ coords: c }) => { if (this.walk === w && c.accuracy <= VAGUE) this.arrive(w, c.latitude, c.longitude, c.accuracy); },
        () => { /* bir sonrakinde denenir */ }, { enableHighAccuracy: true, maximumAge: 20000, timeout: 20000 });
    }, CHECKUP);
    return true;
  }

  /** Noktanın alana uzaklığı (m); içindeyse 0 */
  private gap(area: number, [x, y]: [number, number]): number {
    return Math.min(...this.map.areas[area].polys.map((p) => distanceTo(p, x * 10, y * 10))) / 10;
  }

  /** Plandaki alan ancak evden çıkana uyar; uzaktaysa bulunduğu yere göre yeniden seçilir.
   * Elle seçilen alana dokunulmaz; ama yeri doğrulanmamış ya da alçaktaki alana, yalnızca önceden bakıldı diye götürülmez. */
  private firstTarget(w: Walk): void {
    if (!w.at) return;
    const seen = this.picked >= 0 ? this.map.areas[this.picked] : null;
    if (seen && (doubtful(seen) || unsafe(seen))) { w.target = -1; w.passed = seen.name; }
    if (seen) return;
    if (!this.home || Math.hypot(w.at[0] - this.home[0], w.at[1] - this.home[1]) > AWAY) w.target = -1;
  }

  private stopWalk(): void {
    const w = this.walk;
    this.walk = null;
    document.body.classList.remove('walking');
    if (!w) return;
    this.keepScreen(false);
    clearInterval(w.clock);
    clearInterval(w.guard);
    if ('geolocation' in navigator) navigator.geolocation.clearWatch(w.watch);
  }

  /** Bulunduğu yerden alana yolu yeniden hesaplar; o alana gösterilebilecek yol yoksa nedenini söyleyip başka alan seçer. */
  private reroute(focus: boolean): void {
    const w = this.walk;
    if (!w || !w.at || w.arrived) return;
    const who = WALKERS[this.walker], blocks = closureBlocks(w.closures);
    const [x, y] = standing(this.graph, w.closures, w.at[0], w.at[1], (e: Edge) => who.stairs || (e.cls !== STEPS && !(e.mark & NO_WHEELS)));
    let plan = w.target >= 0 ? planRoute(this.map, this.graph, x, y, who, blocks, { open: (a) => a === w.target, careful: true }) : null;
    w.why = w.street = '';
    if (!plan) {
      const advice = advise(this.map, this.graph, x, y, who, blocks, anywhere);
      plan = advice.best;
      w.why = advice.why;
      if (plan && w.passed) {
        const now = this.map.areas[plan.area].name;
        if (now !== w.passed) this.say(`Planda baktığın ${w.passed} doğrulanmadı ya da alçakta. Yerine ${now} gösteriliyor.`);
        w.passed = '';
      }
      if (w.why === 'far') w.street = toStreet(nearestStreet(this.map, this.graph, x, y, who, blocks));
      if (plan && w.target >= 0) {
        const bridge = planRoute(this.map, this.graph, x, y, who, blocks, { open: (a) => a === w.target });
        this.say(`${this.map.areas[w.target].name}: ${bridge && bridge.passage ? 'yolu yalnızca köprü, tünel ya da alt geçitten geçiyor, bu yüzden gösterilmiyor' : 'açık yol kalmadı'}. Şimdi ${this.map.areas[plan.area].name} gösteriliyor.`);
      }
    }
    w.plan = plan;
    if (plan) w.target = plan.area;
    if (focus) w.framed = w.at;
    this.update(focus);
  }

  private blockAhead(): void {
    const w = this.walk;
    if (!w || !w.at) return;
    this.say('');
    if (!w.plan) { w.closures = []; this.reroute(true); return; }
    const c = closeAhead(w.plan.way);
    if (!c) { this.say('Alana çok yakınsın. Başka bir giriş ara ya da haritada başka bir tabelaya dokun.'); return; }
    w.closures.push(c);
    this.reroute(true);
  }

  /** Konum eskidi mi: yeni konum gelmediği sürece kalan yol "son bilinen konuma göre" diye yazılır. */
  private aged(w: Walk): boolean { return !!w.at && !w.hand && !w.arrived && Date.now() - w.seen > STALE; }

  private renderWalkText(w: Walk): void {
    const area = w.target >= 0 ? this.map.areas[w.target] : null, { plan, at } = w;
    const old = this.aged(w), sec = Math.round((Date.now() - w.seen) / 10000) * 10, ago = sec < 60 ? `${sec}\u00a0sn` : `${Math.floor(sec / 60)}\u00a0dk`;
    const close = !!at && !!plan && !w.hand && w.target >= 0 && this.gap(w.target, at) <= Math.max(NEAR, w.fix ? w.fix[2] : 0);
    const left = plan && `${meters(plan.meters)} kaldı, ${about(plan.seconds)}`;
    const title = w.outside ? (w.moving ? 'Bulunduğun yerin haritası açılıyor.' : 'Haritanın dışındasın.')
      : !at ? (w.trouble === 'denied' ? 'Haritada bulunduğun yere dokun.' : 'Konumun bekleniyor.')
        : w.arrived && area ? `${area.name} toplanma alanındasın.`
          : !plan || !area ? NO_WAY[w.why || 'none'][0]
            : old ? `${area.name}: ${ago} önceki konumuna göre ${left}.` : close ? `${area.name} çok yakında.` : `${area.name}: ${left}.`;
    const now = plan && (plan.streets.length ? `Şimdi ${plan.streets[0]}${plan.streets[1] ? `, sonra ${plan.streets[1]}` : ''}.` : 'Turuncu çizgiyi izle.');
    const text = w.outside ? (w.moving ? '' : 'Harita yalnızca Kadıköy’ü ve Ataşehir’i kapsıyor. En yakın açık, geniş yere yürü; binalardan uzak dur.')
      : !at ? (w.trouble === 'denied' ? 'Konum izni yok ya da bu tarayıcı konum vermiyor. Yolu dokunduğun yerden göstereceğim.' : 'Açık havada birkaç saniye sürebilir. Beklemek istemezsen haritada bulunduğun yere dokun.')
        : w.arrived && area ? (unsafe(area) ? 'Bu alan alçakta. Sarsıntı kuvvetliyse burada bekleme, denizden ve dereden uzağa, yükseğe yürü.' : 'Burada kal, görevlileri dinle. Hasarlı binaya geri dönme.')
          : !plan && w.street ? `${w.street} ${w.hand ? 'Yolu görmek için o sokağa dokun.' : 'Sokağa yaklaşınca yol gösterilir.'} Çıkamıyorsan açık, geniş bir yerde bekle; binalardan uzak dur.`
          : !plan ? `${NO_WAY[w.why || 'none'][1]} En yakın açık, geniş yere yürü; binalardan uzak dur.`
            : close ? 'Alana yakınsın: tabelasını ve girişini gözünle ara. Kapalıysa haritada başka bir tabelaya dokun.' : now || '';
    if ($('planResult').textContent !== title) $('planResult').textContent = title;
    if ($('walkWay').textContent !== text) $('walkWay').textContent = text;
  }

  private renderWalk(w: Walk, focus: boolean): void {
    const { plan, at } = w;
    this.chosen = w.target;
    this.renderWalkText(w);
    $('walkBlocked').textContent = at && !plan ? 'İşaretleri sil' : 'Önüm kapalı';
    $('walkBlocked').hidden = !at || w.arrived || w.outside || (!plan && !w.closures.length);
    $('walkLow').hidden = !(at && !w.outside && !w.arrived && inLow(this.map, at[0], at[1]));
    const cares = plan && at && !w.outside ? this.facts(plan, at).filter((r) => r[0] === 'mind') : [];
    if (plan && !WALKERS[this.walker].stairs) cares.push(['mind', 'Kaldırım yüksekliği ve eğim haritada yok; geçemediğin yerde “Önüm kapalı”ya dokun.']);
    this.list('walkCare', cares);
    this.hooks.show(w.outside ? null : at, w.arrived || w.outside ? null : plan, focus);
  }

  say(text: string): void {
    $('planNote').textContent = text;
    $('planNote').hidden = !text;
  }

  private locate(): void {
    if (!('geolocation' in navigator)) { this.say('Bu tarayıcı konum vermiyor. Haritada evine dokun.'); return; }
    $('message').hidden = true;
    const turn = ++this.asked;
    this.say('Konumun bekleniyor');
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      if (turn !== this.asked) return;
      const place: Place = [coords.latitude, coords.longitude];
      if (coords.accuracy > VAGUE) { this.say(`Konumun ${meters(coords.accuracy)} yanılabilir, bu yüzden işaretlenmedi. Haritada evine dokun.`); return; }
      if (!this.onMap(place) && !this.hooks.near(place[0], place[1])) { this.say('Şu an haritanın dışındasın. Harita yalnızca Kadıköy’ü ve Ataşehir’i kapsıyor.'); return; }
      this.settle(place);
      if (coords.accuracy > GOOD) this.say(`Konumun yaklaşık ${meters(coords.accuracy)} yanılabilir. İşaret yanlış yerdeyse haritada doğru yere dokun.`);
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
      [best, spare].some((p) => p && this.risky(p.area)) ? 'Dikkat: alçaktaki alanı deniz kabarırsa su basabilir.' : '',
      `Alan listesi ${this.map.meta.official} tarihli; güncelliğini e-Devlet’ten doğrulayın. Bu plan resmî değildir. Yol otomatik hesaplandı, açık ve güvenli olduğu garanti değil.`,
      `Harita: https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=17/${lat}/${lon}`, 'Acil çağrı: 112',
    ].filter(Boolean).join('\n');
  }

  /** "İyiyim" mesajı. Konum yalnızca kişi kutuyu işaretlerse yazılır. */
  fineText(withPlace: boolean): string {
    const w = this.walk, place = w && w.target >= 0 ? this.map.areas[w.target].name : '', { best } = this.advice;
    const [lat, lon] = withPlace && w && w.at && !w.outside ? this.toEarth(w.at[0], w.at[1]) : ['', ''];
    return [
      'İyiyim.', w && w.outside ? '' : w && w.arrived ? `${place} toplanma alanındayım.` : place ? `${place} toplanma alanına yürüyorum.` : best ? `Buluşma yerimiz: ${this.map.areas[best.area].name}.` : '',
      lat ? `Konumum: https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=17/${lat}/${lon}` : '',
    ].filter(Boolean).join(' ');
  }

  /** Mesaj, gönderilmeden önce olduğu gibi gösterilir. */
  private compose(): void {
    const w = this.walk;
    $<HTMLInputElement>('msgPlace').checked = false;
    $('msgPlaceRow').hidden = !(w && w.at && !w.outside);
    $('msgSend').textContent = this.bySms() ? 'Mesaj uygulamasını aç' : 'Paylaş ya da kopyala';
    $('message').hidden = false;
    this.renderMessage();
    $('message').scrollIntoView({ block: 'nearest' });
  }
  private renderMessage(): void { $('msgText').textContent = this.fineText($<HTMLInputElement>('msgPlace').checked); }

  /** Mesaj uygulaması telefonda açılır; bilgisayarda ve başka sayfaya gömülüyken paylaşma ya da kopyalama çalışır. */
  private bySms(): boolean {
    const onPhone = window === window.top && 'ontouchstart' in window && !window.matchMedia('(pointer: fine)').matches;
    return onPhone && (!!this.phone() || !navigator.share);
  }
  private phone(): string { return this.kin[1].value.replace(/[^\d+]/g, ''); }

  private async fine(): Promise<void> {
    const text = this.fineText($<HTMLInputElement>('msgPlace').checked);
    if (this.bySms()) {
      this.say('Mesaj uygulaması açılmadıysa metni aşağıdan kopyala. Açıldıysa Gönder’e basmayı ve gittiğini kontrol etmeyi unutma.');
      location.href = `sms:${this.phone()}?&body=${encodeURIComponent(text)}`;
      return;
    }
    await this.send(text, 'Mesaj kopyalandı ama daha gönderilmedi. Yakınına yapıştırıp gönder.');
  }

  private print(): void {
    const { best, spare } = this.advice;
    if (!best) { this.say('Önce haritada evine dokun.'); return; }
    const line = (p: Plan) => [`${this.map.areas[p.area].name}. Evden ${meters(p.meters)}, ${about(p.seconds)}.`]
      .concat(this.facts(p, this.home!).filter((r) => r[0] === 'mind').map((r) => r[1])).join(' ');
    const [name, phone] = this.kin.map((i) => i.value.trim());
    printSheet({
      title: 'Deprem sonrası aile planımız', picture: this.hooks.picture(best), blanks: 4,
      rows: [['Buluşma yeri', line(best)], ['Yol', best.streets.join(', ')], ['Oraya gidilemezse', spare ? line(spare) : ''],
        ['Yürüyen', WALKERS[this.walker].name], ['Bölge dışındaki yakınımız', [name, phone].filter(Boolean).join(', ') || '______________________________'], ['Acil çağrı', '112']],
      notes: ['Sarsıntı sürerken yerinde kal: çök, kapan, tutun. Merdivene, asansöre koşma.',
        'Durunca gaz kokusu varsa hiçbir düğmeye dokunma; vanayı kapat, kapıyı pencereyi aç, hemen çık. Koku yoksa gazı, suyu, elektriği kapat; ayakkabını giy, çantanı al.',
        'Binalardan uzak yürü. Köprü, tünel ve alt geçitten geçme. Yol kapalıysa zorlama, dolaş. Asansöre ve arabaya binme.',
        'Deniz ya da dere kenarındaysan uyarı bekleme, yükseğe yürü.',
        'Arama yapma, mesaj yaz. Herkes bölge dışındaki yakınımıza haber versin.',
        `Alan listesi ${this.map.meta.official}, harita ${this.map.meta.date.split('-').reverse().join('.')} tarihli. Güncel olduğu doğrulanmadı: alanı e-Devlet’ten doğrula.`,
        'Bu plan resmî değildir; belediye, Kaymakamlık ya da AFAD hazırlamadı. Yol otomatik hesaplandı, uzman onayı yok; açık ve güvenli olduğu garanti değildir. Görevliler başka bir yön gösterirse onlara uy. Yolu birlikte yürüyüp dene.'],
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
