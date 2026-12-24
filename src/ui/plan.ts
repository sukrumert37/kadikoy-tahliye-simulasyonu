import type { Graph } from '../sim/graph';
import { planRoute, WALKERS, type Plan } from '../sim/plan';
import type { Blocks, MapData } from '../sim/types';
import { about, count } from './format';
import { memory } from './memory';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const meters = (m: number) => `${count(Math.max(10, Math.round(m / 10) * 10))}\u00a0m`;
/** Rakımı bundan az olan alanlar deniz kabarmasında su altında kalabilecek kadar alçak sayılır. */
const LOW = 10;

export interface PlanHooks {
  blocks(): Blocks;
  closed(): Set<number>;
  /** Harita çizgisini ve ev işaretini günceller; `focus` ise yolu kadraja alır. */
  show(home: [number, number] | null, plan: Plan | null, focus: boolean): void;
}

/** "Evimin planı" sekmesi: evden, denizden uzak en yakın alana yol, süre ve yedek alan. */
export class PlanPanel {
  home: [number, number] | null = null;
  chosen = -1;
  private walker = 0;
  private plan: Plan | null = null;
  private spare: Plan | null = null;

  constructor(private readonly map: MapData, private readonly graph: Graph, private readonly hooks: PlanHooks) {
    const saved = (memory.get('ev') ?? '').split(',').map(Number);
    if (saved.length === 2 && saved.every(isFinite) && this.inside(saved[0], saved[1])) this.home = [saved[0], saved[1]];
    this.walker = Math.min(WALKERS.length - 1, Number(memory.get('kim')) || 0);
    WALKERS.forEach((w, i) => {
      const b = document.createElement('button');
      b.textContent = w.name;
      b.onclick = () => { this.walker = i; memory.set('kim', String(i)); this.update(true); };
      $('walkers').append(b);
    });
    $('locate').onclick = () => this.locate();
    $('share').onclick = () => { void this.share(); };
    $('forget').onclick = () => { this.home = null; memory.set('ev', ''); this.update(false); };
  }

  /** Denize yakın ya da alçaktaki alan: tsunami ihtimalinde güvenli sayılmaz. */
  risky(area: number): boolean {
    const a = this.map.areas[area];
    return a.coastal || a.elev < LOW;
  }

  private inside(x: number, y: number): boolean {
    const [x0, y0, x1, y1] = this.map.meta.bounds.map((v) => v / 10);
    return x > x0 && x < x1 && y > y0 && y < y1;
  }

  setHome(x: number, y: number): void {
    this.home = [x, y];
    memory.set('ev', `${x.toFixed(1)},${y.toFixed(1)}`);
    this.update(true);
  }

  update(focus: boolean): void {
    Array.from($('walkers').children).forEach((b, i) => b.setAttribute('aria-pressed', String(i === this.walker)));
    const home = this.home, closed = this.hooks.closed(), blocks = this.hooks.blocks(), w = WALKERS[this.walker];
    const find = (open: (a: number) => boolean) => home && planRoute(this.map, this.graph, home[0], home[1], w, blocks, (a) => !closed.has(a) && open(a));
    const nearest = find(() => true);
    this.plan = find((a) => !this.risky(a)) ?? nearest;
    const main = this.plan?.area ?? -1;
    this.spare = this.plan && (find((a) => a !== main && !this.risky(a)) ?? find((a) => a !== main));
    this.chosen = main;

    const { plan, spare } = this, name = (p: Plan) => this.map.areas[p.area].name;
    $('planResult').textContent = !home ? 'Haritada evine dokun, en yakın toplanma alanına yolunu gör.'
      : plan ? `${name(plan)}, evinden yürüyerek ${about(plan.seconds)}.` : 'Evinden açık bir toplanma alanına yol kalmadı.';
    $('planBody').hidden = !home;
    if (home) {
      $('planWay').textContent = plan ? `${meters(plan.meters)}. ${plan.streets.length ? `Geçeceğin yollar: ${plan.streets.join(', ')}.` : ''}`
        : 'Haritadaki enkazı temizle ya da kapattığın alanları aç.';
      const skipped = plan && nearest && nearest.area !== plan.area;
      $('planCoast').textContent = !plan ? ''
        : this.risky(plan.area) ? `Dikkat: ${name(plan)} deniz kenarında ya da alçakta. Kuvvetli depremden sonra deniz kabarabilir; resmî açıklamayı beklemeden içeriye ve yükseğe yürü.`
          : skipped ? `${name(nearest)} daha yakın (${meters(nearest.meters)}), ama deniz kenarında ya da alçakta. Deniz kabarabileceği için içerideki alan gösteriliyor.` : '';
      $('planCoast').hidden = !$('planCoast').textContent;
      $('planSpare').textContent = spare ? `${name(spare)}: ${meters(spare.meters)}, ${about(spare.seconds)}. ${this.risky(spare.area) ? 'Bu alan da deniz kenarında ya da alçakta.' : ''}`
        : 'Başka açık alana yol bulunamadı.';
      $('planWheel').hidden = w.stairs;
      $('planScene').hidden = !(blocks.size || closed.size);
    }
    this.hooks.show(home, plan, focus);
  }

  private say(text: string): void {
    $('planNote').textContent = text;
    $('planNote').hidden = !text;
  }

  private locate(): void {
    if (!('geolocation' in navigator)) { this.say('Bu tarayıcı konum vermiyor. Haritada evine dokun.'); return; }
    this.say('Konumun bekleniyor');
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      const { origin, perDegree } = this.map.meta;
      const x = (coords.longitude - origin[1]) * perDegree[0], y = (coords.latitude - origin[0]) * perDegree[1];
      if (!this.inside(x, y)) { this.say('Şu an haritanın dışındasın. Harita şimdilik yalnızca Kadıköy merkezini kapsıyor.'); return; }
      this.say(coords.accuracy > 60 ? `Konumun yaklaşık ${meters(coords.accuracy)} yanılabilir. İşaret yanlış yerdeyse haritada doğru yere dokun.` : '');
      this.setHome(x, y);
    }, () => this.say('Konum alınamadı. Haritada evine dokun.'), { enableHighAccuracy: true, timeout: 15000 });
  }

  /** Aileye gönderilecek kısa metin; evin yeri metne yazılmaz. */
  text(): string {
    const { plan, spare } = this;
    if (!plan) return '';
    const { origin, perDegree } = this.map.meta;
    const line = (p: Plan) => `${this.map.areas[p.area].name}, evden ${meters(p.meters)}, ${about(p.seconds)} (${WALKERS[this.walker].name.toLocaleLowerCase('tr')})`;
    const [cx, cy] = this.map.areas[plan.area].c.map((v) => v / 10);
    const lat = (origin[0] + cy / perDegree[1]).toFixed(5), lon = (origin[1] + cx / perDegree[0]).toFixed(5);
    return [
      'Deprem sonrası buluşma planımız', `Buluşma yeri: ${line(plan)}`,
      plan.streets.length ? `Yol: ${plan.streets.join(', ')}` : '',
      spare ? `Oraya gidemezsek: ${line(spare)}` : '',
      `Harita: https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=17/${lat}/${lon}`, 'Acil çağrı: 112',
    ].filter(Boolean).join('\n');
  }

  private async share(): Promise<void> {
    const text = this.text();
    if (!text) return;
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
