import type { CityScene } from '../render/scene';
import type { MapData } from '../sim/types';
import { PERSON } from './crowd';

/** Haritanın üstünde duran toplanma alanı tabelaları ve semt adları. */
export class Labels {
  private readonly signs: { el: HTMLButtonElement; num: HTMLElement; x: number; y: number }[];
  private readonly places: { el: HTMLElement; x: number; y: number }[];

  constructor(host: HTMLElement, private readonly map: MapData, toggleArea: (i: number) => void) {
    this.signs = map.areas.map((a, i) => {
      const el = document.createElement('button');
      el.className = 'sign';
      const num = document.createElement('b');
      const name = document.createElement('span');
      name.textContent = a.name;
      el.insertAdjacentHTML('afterbegin', PERSON);
      el.append(num, name);
      el.onclick = () => toggleArea(i);
      host.append(el);
      return { el, num, x: a.c[0] / 10, y: a.c[1] / 10 };
    });
    this.places = map.places.map(([name, x, y]) => {
      const el = document.createElement('span');
      el.className = 'place';
      el.textContent = name;
      host.append(el);
      return { el, x: x / 10, y: y / 10 };
    });
  }

  setState(arrived: number[], closed: Set<number>): void {
    this.signs.forEach(({ el, num }, i) => {
      const off = closed.has(i);
      num.textContent = off ? 'Kapalı' : arrived[i] ? String(arrived[i]) : '';
      el.classList.toggle('off', off);
      el.setAttribute('aria-label', `${this.map.areas[i].name}: ${off ? 'kapalı, açmak için seç' : `${arrived[i]} kişi vardı, kapatmak için seç`}`);
    });
  }

  place(scene: CityScene, w: number, h: number): void {
    const put = (el: HTMLElement, x: number, y: number, up: number) => {
      const [px, py, d] = scene.project(x, y, up);
      const show = d < Infinity && px > 0 && px < 1 && py > 0 && py < 1;
      el.style.visibility = show ? 'visible' : 'hidden';
      if (show) el.style.transform = `translate(${(px * w).toFixed(1)}px,${(py * h).toFixed(1)}px) translate(-50%,-100%)`;
      return { d, x: px * w, y: py * h };
    };
    const taken = this.signs.map((s) => {
      const at = put(s.el, s.x, s.y, 12);
      s.el.classList.toggle('near', at.d < 1150);
      return at;
    });
    // Semt adı bir tabelayla çakışıyorsa tabela kalır.
    for (const p of this.places) {
      const at = put(p.el, p.x, p.y, 30);
      if (taken.some((s) => Math.abs(s.x - at.x) < 64 && Math.abs(s.y - at.y) < 30)) p.el.style.visibility = 'hidden';
    }
  }
}
