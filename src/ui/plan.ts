import type { Graph } from '../sim/graph';
import { advise, PER_PERSON, unsafe, WALKERS, type Advice, type Plan } from '../sim/plan';
import { elevation, inLow } from '../sim/terrain';
import type { AreaData, Blocks, MapData } from '../sim/types';
import { about, count } from './format';
import { memory } from './memory';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const meters = (m: number) => `${count(Math.max(10, Math.round(m / 10) * 10))}\u00a0m`;
const NOTHING: Advice = { best: null, spare: null, nearest: null, direct: null };

export interface PlanHooks {
  blocks(): Blocks;
  closed(): Set<number>;
  /** Harita çizgisini ve ev işaretini günceller; `focus` ise yolu kadraja alır. */
  show(home: [number, number] | null, plan: Plan | null, focus: boolean): void;
}

/** "Evimin planı" sekmesi: evin yerine göre hem yakın hem güvenli alan, nedenleri, yolu ve yedeği. */
export class PlanPanel {
  home: [number, number] | null = null;
  chosen = -1;
  private walker = 0;
  /** Haritadan elle seçilen alan; -1 ise öneri gösterilir */
  private picked = -1;
  private advice = NOTHING;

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
    $('forget').onclick = () => { this.home = null; this.picked = -1; memory.set('evim', ''); this.update(false); };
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
    this.home = [x, y];
    this.picked = -1;
    memory.set('evim', this.toEarth(x, y).join(','));
    this.update(true);
  }

  /** Tabelasına dokunulan alanın yolunu gösterir. */
  pick(area: number): void {
    if (!this.home) return;
    this.picked = area;
    this.update(true);
  }

  update(focus: boolean): void {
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

  private say(text: string): void {
    $('planNote').textContent = text;
    $('planNote').hidden = !text;
  }

  private locate(): void {
    if (!('geolocation' in navigator)) { this.say('Bu tarayıcı konum vermiyor. Haritada evine dokun.'); return; }
    this.say('Konumun bekleniyor');
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      const [x, y] = this.fromEarth(coords.latitude, coords.longitude);
      if (!this.inside(x, y)) { this.say('Şu an haritanın dışındasın. Harita şimdilik yalnızca Kadıköy merkezini kapsıyor.'); return; }
      this.say(coords.accuracy > 60 ? `Konumun yaklaşık ${meters(coords.accuracy)} yanılabilir. İşaret yanlış yerdeyse haritada doğru yere dokun.` : '');
      this.setHome(x, y);
    }, () => this.say('Konum alınamadı. Haritada evine dokun.'), { enableHighAccuracy: true, timeout: 15000 });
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

  private async share(): Promise<void> {
    const text = this.text();
    if (!text) { this.say('Önce haritada evine dokun.'); return; }
    try {
      if (navigator.share) { await navigator.share({ text }); return; }
      await navigator.clipboard.writeText(text);
      this.say('Plan kopyalandı. Mesaja yapıştırıp ailene gönderebilirsin.');
    } catch (err) {
      if ((err as Error).name === 'AbortError') return;
      this.say(text); // paylaşma ve kopyalama kapalıysa metin elle seçilebilsin
    }
  }
}
