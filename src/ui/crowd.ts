import type { Counts } from '../sim/simulation';
import { count } from './format';

/** Toplanma alanı tabelasındaki insan figürü. */
export const PERSON = '<svg class="person" viewBox="0 0 12 22" aria-hidden="true"><circle cx="6" cy="3.4" r="2.9"/><path d="M3 7.4h6a2 2 0 0 1 2 2v5a1 1 0 0 1-2 0v6a1.4 1.4 0 0 1-2.7 0h-.6a1.4 1.4 0 0 1-2.7 0v-6a1 1 0 0 1-2 0v-5a2 2 0 0 1 2-2z"/></svg>';

const FIGURES = 40;
const STATES = [['arrived', 'Alanda'], ['walking', 'Yolda'], ['trapped', 'Mahsur'], ['waiting', 'Binada']] as const;

/** Levhadaki kalabalık: her figür eşit sayıda kişidir ve o kişilerin durumunu gösterir. */
export class Crowd {
  private readonly figures: Element[];
  private readonly nums: HTMLElement[];

  constructor(host: HTMLElement, private readonly total: number) {
    host.innerHTML = `<div class="figures" aria-hidden="true">${PERSON.repeat(FIGURES)}</div>
      <dl>${STATES.map(([k, name]) => `<div><dt>${PERSON.replace('person', `person ${k}`)}${name}</dt><dd></dd></div>`).join('')}</dl>`;
    this.figures = Array.from(host.querySelectorAll('.figures svg'));
    this.nums = Array.from(host.querySelectorAll<HTMLElement>('dd'));
  }

  update(c: Counts): void {
    const per = this.total / FIGURES;
    // Sınırlar yuvarlanır; mahsur kalan tek kişi bile en az bir figürle görünür.
    let trapped = c.trapped ? Math.max(1, Math.round(c.trapped / per)) : 0;
    let arrived = Math.min(FIGURES - trapped, Math.floor(c.arrived / per + 1e-9));
    const rest = FIGURES - trapped - arrived;
    // Yürüyen kalmadıysa artan figür "yolda" görünmesin; varan ya da mahsur sayılır.
    const walking = c.waiting ? Math.min(rest, Math.round(c.walking / per)) : c.walking ? rest : 0;
    if (!c.waiting && !c.walking) { if (c.arrived >= per) arrived += rest; else trapped += rest; }
    this.figures.forEach((f, i) => f.setAttribute('class', `person ${i < arrived ? 'arrived' : i < arrived + walking ? 'walking' : i < arrived + walking + trapped ? 'trapped' : 'waiting'}`));
    STATES.forEach(([k], i) => { this.nums[i].textContent = count(c[k]); });
  }
}
