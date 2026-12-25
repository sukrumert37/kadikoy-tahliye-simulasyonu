import { pointAt, STEPS, type Edge, type Graph } from '../sim/graph';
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
}
const ARRIVED = 15, STEP = 5, REFRAME = 45; // m
const AWAY = 150; // m: evden bundan uzakta yola çıkana, bulunduğu yere göre alan seçilir
const VAGUE = 300; // m: konum bundan çok yanılabiliyorsa yol göstermek yanıltır

/** "Evimin planı" sekmesi: evin yerine göre hem yakın hem güvenli alan, nedenleri, yolu ve yedeği. */
export class PlanPanel {
  home: [number, number] | null = null;
  chosen = -1;
  private walker = 0;
  /** Haritadan elle seçilen alan; -1 ise öneri gösterilir */
  private picked = -1;
  private advice = NOTHING;
  private walk: Walk | null = null;
  /** Konum beklenirken eve elle dokunulursa geç gelen konum onu değiştirmesin */
  private asked = 0;

  constructor(private readonly map: MapData, private readonly graph: Graph, private readonly hooks: PlanHooks) {
    // Ev, enlem ve boylam olarak saklanır: harita büyüse de yeri kaymaz.
    const [lat, lon] = (memory.get('evim') ?? '').split(',').map(Number);
    if (lat && lon) { const p = this.fromEarth(lat, lon); if (this.inside(p[0], p[1])) this.home = p; }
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
      this.home = null;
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
    $('walk').onclick = () => this.setOff();
    $('walkBlocked').onclick = () => this.blockAhead();
    $('walkEnd').onclick = () => { this.stopWalk(); this.say(''); this.update(true); };
    for (const id of ['fine', 'walkFine']) $(id).onclick = () => { void this.fine(); };
    $('print').hidden = window !== window.top; // başka sayfaya gömülüyken tarayıcı yazdırmaya izin vermiyor
    $('print').onclick = () => this.print();
  }

  private readonly kin = [$<HTMLInputElement>('kinName'), $<HTMLInputElement>('kinPhone')];

  private renderForget(): void { $('stored').hidden = !this.home && !this.kin.some((i) => i.value); }

  get walking(): boolean { return !!this.walk; }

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

  private toEarth(x: number, y: number): [string, string] {
    const { origin, perDegree } = this.map.meta;
    return [(origin[0] + y / perDegree[1]).toFixed(5), (origin[1] + x / perDegree[0]).toFixed(5)];
  }

  /** Deniz kabarırsa güvenli sayılmayacak alan. */
  risky(area: number): boolean { return unsafe(this.map.areas[area]); }

  private inside(x: number, y: number): boolean {
    const [x0, y0, x1, y1] = this.map.meta.bounds.map((v) => v / 10);
    return x > x0 && x < x1 && y > y0 && y < y1;
  }

  setHome(x: number, y: number): void {
    this.asked++;
    this.say('');
    this.home = [x, y];
    this.picked = -1;
    memory.set('evim', this.toEarth(x, y).join(','));
    this.update(true);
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
    for (const id of ['planHome', 'walk']) $(id).hidden = !!w0;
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
    if (nearest) {
      const other = this.map.areas[nearest.area], gap = best.meters - nearest.meters;
      if (nearest.area === best.area) out.push([true, 'Evine en yakın resmî toplanma alanı.']);
      else if (this.picked >= 0) out.push([false, `En yakın alan değil: ${other.name} ${meters(gap)} daha yakın.`]);
      else {
        const why = unsafe(other) ? 'alçakta, deniz kabarırsa su basabilir' : other.approx ? 'haritadaki yeri kesin değil'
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
    if (area.approx) out.push([false, 'Resmî listede adresi yazmıyor, haritadaki yeri tahminî. Bugünden gidip bak.']);
    const outside = this.map.outside.map(([name, ax, ay]) => ({ name, d: Math.hypot(ax / 10 - x, ay / 10 - y) })).sort((a, b) => a.d - b.d)[0];
    if (outside && outside.d * 1.3 < best.meters * 0.85) out.push([false, `Haritanın dışında daha yakın bir resmî alan olabilir: ${outside.name}, kuş uçuşu ${meters(outside.d)}.`]);
    return out;
  }

  // --- yola çıkınca ---

  private setOff(): void {
    if (!('geolocation' in navigator)) { this.say('Bu tarayıcı konum vermiyor. Haritada evine dokunup yolu oradan izle.'); return; }
    this.say('');
    this.asked++;
    const w: Walk = { watch: 0, target: this.chosen, at: null, plan: null, closures: [], framed: null, arrived: false, outside: false };
    this.walk = w;
    window.scrollTo(0, 0); // telefonda harita ve yön yazısı birlikte görünsün
    this.track(w);
    this.update(false);
  }

  /** Konumu izlemeye başlar; her yeni konumda yolu yeniler. */
  private track(w: Walk): void {
    let trouble = false;
    w.watch = navigator.geolocation.watchPosition(({ coords }) => {
      if (this.walk !== w) return;
      if (coords.accuracy > VAGUE) {
        trouble = true;
        this.say(`Konumun ${meters(coords.accuracy)} yanılabilir, bu yüzden yol gösterilmiyor. Açık havada biraz bekle ya da “Bitir”e dokunup evinden çizilen yolu izle.`);
        return;
      }
      const [x, y] = this.fromEarth(coords.latitude, coords.longitude), out = !this.inside(x, y);
      if (out || w.outside) { w.outside = out; this.update(false); }
      if (trouble) { trouble = false; this.say(''); }
      if (out || (w.at && Math.hypot(x - w.at[0], y - w.at[1]) < STEP)) return;
      this.say(coords.accuracy > 60 ? `Konumun ${meters(coords.accuracy)} kadar yanılabilir. Sokak adlarına da bak.` : '');
      const first = !w.at;
      w.at = [x, y];
      if (first) this.firstTarget(w);
      this.reroute(!w.framed || Math.hypot(x - w.framed[0], y - w.framed[1]) > REFRAME);
    }, (err) => {
      if (this.walk !== w) return;
      trouble = true;
      if (err.code === 1) { this.stopWalk(); this.update(false); }
      this.say(err.code === 1 ? 'Konum izni verilmedi. Haritada evine dokunup yolu oradan izleyebilirsin.' : 'Konum alınamıyor. Turuncu çizgideki sokak adlarını izle; açık alanda yeniden denenir.');
    }, { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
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
      const { poly } = this.map.areas[plan.area];
      w.arrived = plan.meters < ARRIVED || insidePolygon(poly, w.at[0] * 10, w.at[1] * 10);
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
    $('planResult').textContent = w.outside ? 'Haritanın dışındasın.' : !at ? 'Konumun bekleniyor.'
      : w.arrived && area ? `${area.name} toplanma alanındasın.`
        : plan && area ? `${area.name}: ${meters(plan.meters)} kaldı, ${about(plan.seconds)}.` : 'Buradan açık bir yol kalmadı.';
    $('walkWay').textContent = w.outside ? 'Harita şimdilik yalnızca Kadıköy merkezini kapsıyor. En yakın açık, geniş yere yürü.' : !at ? 'Açık havada birkaç saniye sürebilir. İnternet gerekmez.'
      : w.arrived && area ? (unsafe(area) ? 'Bu alan alçakta. Sarsıntı kuvvetliyse burada bekleme, denizden ve dereden uzağa, yükseğe yürü.' : 'Burada kal, görevlileri dinle. Hasarlı binaya geri dönme.')
        : plan ? (plan.streets.length ? `Şimdi ${plan.streets[0]}${plan.streets[1] ? `, sonra ${plan.streets[1]}` : ''}.` : 'Turuncu çizgiyi izle.')
          : 'Binalardan uzak, en yakın açık yerde bekle ya da işaretlerini silip yeniden dene.';
    $('walkBlocked').textContent = at && !plan ? 'İşaretleri sil' : 'Önüm kapalı';
    $('walkBlocked').hidden = !at || w.arrived || w.outside;
    const wet = at && !w.outside && !w.arrived && inLow(this.map, at[0], at[1]);
    $('walkLow').hidden = !wet;
    this.hooks.show(w.outside ? null : at, w.arrived || w.outside ? null : plan, focus);
  }

  private say(text: string): void {
    $('planNote').textContent = text;
    $('planNote').hidden = !text;
  }

  private locate(): void {
    if (!('geolocation' in navigator)) { this.say('Bu tarayıcı konum vermiyor. Haritada evine dokun.'); return; }
    const turn = ++this.asked;
    this.say('Konumun bekleniyor');
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      if (turn !== this.asked) return;
      const [x, y] = this.fromEarth(coords.latitude, coords.longitude);
      if (!this.inside(x, y)) { this.say('Şu an haritanın dışındasın. Harita şimdilik yalnızca Kadıköy merkezini kapsıyor.'); return; }
      if (coords.accuracy > VAGUE) { this.say(`Konumun ${meters(coords.accuracy)} yanılabilir, bu yüzden işaretlenmedi. Haritada evine dokun.`); return; }
      this.setHome(x, y);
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
