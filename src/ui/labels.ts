import { t } from '../dil';
import type { MapView } from '../render/view';
import { doubtful } from '../sim/plan';
import type { MapData } from '../sim/types';
import { PERSON } from './crowd';

interface Label { el: HTMLElement; x: number; y: number; up: number; w: number; h: number }

const KINDS = ['place', 'place known', 'place known care', 'place known fire'];

/** Haritanın üstündeki toplanma alanı tabelaları, ev işareti, tanınan yerler ve semt adları. */
export class Labels {
  private readonly signs: (Label & { num: HTMLElement; size: string })[];
  private readonly names: Label[];
  private readonly home: Label;
  private readonly spoken: string[] = [];

  constructor(host: HTMLElement, private readonly map: MapData, pick: (area: number) => void) {
    this.signs = map.areas.map((a, i) => {
      const el = document.createElement('button');
      // Yeri ya da durumu doğrulanmamış alan yeşil "güvenli yer" tabelası gibi görünmez.
      el.className = doubtful(a) ? 'sign unsure' : 'sign';
      const num = document.createElement('b'), name = document.createElement('span');
      name.textContent = a.name;
      el.insertAdjacentHTML('afterbegin', PERSON);
      el.append(num, name);
      el.onclick = () => pick(i);
      host.append(el);
      return { el, num, x: a.c[0] / 10, y: a.c[1] / 10, up: 12, w: 0, h: 0, size: '' };
    });
    // Tanınan yerler önce: çakışmada semt adı gizlenir.
    this.names = map.places.slice().sort((a, b) => b[3] - a[3]).map(([name, x, y, kind]) => {
      const el = document.createElement('span');
      el.className = KINDS[kind];
      el.textContent = name;
      host.append(el);
      return { el, x: x / 10, y: y / 10, up: 24, w: 0, h: 0 };
    });
    const el = document.createElement('span');
    el.className = 'place known mine';
    el.textContent = t('Evin');
    el.style.visibility = 'hidden';
    host.append(el);
    this.home = { el, x: NaN, y: 0, up: 8, w: 0, h: 0 };
  }

  /** `counts` null ise tabelalarda sayı yerine yalnızca alan simgesi görünür. */
  setState(counts: number[] | null, closed: Set<number>, chosen: number): void {
    this.signs.forEach((s, i) => {
      const off = closed.has(i), text = off ? 'Kapalı' : counts && counts[i] ? String(counts[i]) : '';
      if (s.num.textContent !== text) { s.num.textContent = text; s.w = 0; }
      s.el.classList.toggle('off', off);
      if (s.el.classList.contains('chosen') !== (i === chosen)) { s.el.classList.toggle('chosen', i === chosen); s.w = 0; }
      const name = this.map.areas[i].name;
      const spoken = !counts ? t(doubtful(this.map.areas[i]) ? '{0}: yolu göster, yeri ya da durumu doğrulanmadı' : '{0}: yolu göster', name) : off ? `${name}: kapalı, açmak için seç` : `${name}: ${counts[i]} kişi vardı, kapatmak için seç`;
      if (this.spoken[i] !== spoken) s.el.setAttribute('aria-label', this.spoken[i] = spoken);
    });
  }

  /** Evin ya da yürüyen kişinin işareti */
  setHome(at: [number, number] | null, text = t('Evin')): void {
    [this.home.x, this.home.y] = at ?? [NaN, 0];
    if (this.home.el.textContent !== text) { this.home.el.textContent = text; this.home.w = 0; }
  }

  place(view: MapView, w: number, h: number): void {
    // Önce bütün boylar değişir, sonra hepsi ölçülür, en son yerleştirilir: sayfa düzeni bir kez hesaplanır.
    for (const s of this.signs) {
      const d = view.project(s.x, s.y, s.up)[2], size = d < 1150 ? 'near' : d > 3800 ? 'far' : '';
      if (size === s.size) continue;
      s.size = size;
      s.el.classList.toggle('near', size === 'near');
      s.el.classList.toggle('far', size === 'far');
      s.w = 0;
    }
    for (const list of [[this.home], this.signs, this.names]) for (const l of list) if (!l.w) { l.w = l.el.offsetWidth; l.h = l.el.offsetHeight; }

    const taken: number[][] = [];
    const put = (l: Label, always: boolean) => {
      const [px, py, d] = view.project(l.x, l.y, l.up), y = py * h;
      const x = Math.min(w - l.w / 2 - 4, Math.max(l.w / 2 + 4, px * w)); // kenarda yazı kesilmesin
      const box = [x - l.w / 2 - 4, y - 24, x + l.w / 2 + 4, y + 2];
      const show = d < Infinity && px > 0 && px < 1 && py > 0 && py < 1
        && (always || !taken.some((t) => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1]));
      l.el.style.visibility = show ? 'visible' : 'hidden';
      if (show) {
        l.el.style.transform = `translate(${Math.round(x - l.w / 2)}px,${Math.round(y - l.h)}px)`; // tam piksel: yazı keskin kalır
        taken.push(box);
      }
    };
    put(this.home, true);
    for (const s of this.signs) put(s, true);
    for (const n of this.names) put(n, false);
  }
}
