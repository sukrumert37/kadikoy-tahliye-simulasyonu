import { clock } from './format';
import { onResize } from './resize';

const NS = 'http://www.w3.org/2000/svg';
const el = (tag: string, attrs: Record<string, string | number>, text?: string) => {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, String(attrs[k]));
  if (text !== undefined) e.textContent = text;
  return e;
};

/** Tahliye eğrisi: zamana göre toplanma alanına varanların yüzdesi, engelsiz ve bu senaryo. */
export class EvacuationChart {
  private readonly svg = el('svg', { role: 'img' }) as SVGSVGElement;
  private readonly tip = document.createElement('p');
  private readonly key = document.createElement('div');
  private base: number[] = [];
  private now: number[] = [];
  private changed = false;
  private time = 0;
  private hover: number | null = null;
  private maxT = 600;
  private W = 0;
  /** Eksenler ve eğriler; yalnızca veri ya da genişlik değişince yeniden kurulur. Zaman çizgisi ayrıdır. */
  private readonly plot = el('g', {});
  private readonly marks = el('g', {});
  private stale = true;
  private waiting = 0;

  constructor(private readonly host: HTMLElement) {
    this.key.className = 'key';
    this.key.innerHTML = '<span><i></i>bu senaryo</span><span><i class="base"></i>engelsiz</span>';
    this.tip.className = 'chartTip';
    this.tip.hidden = true;
    this.svg.append(this.plot, this.marks);
    host.append(this.key, this.svg, this.tip);
    onResize(host, () => { this.W = host.clientWidth; this.stale = true; this.draw(); });
    this.svg.addEventListener('pointermove', (e) => {
      const r = this.svg.getBoundingClientRect();
      const t = ((e.clientX - r.left - 42) / (r.width - 54)) * this.maxT;
      this.hover = t >= 0 && t <= this.maxT ? t : null;
      this.draw();
    });
    this.svg.addEventListener('pointerleave', () => { this.hover = null; this.draw(); });
  }

  setData(base: number[], now: number[], changed: boolean): void {
    const sort = (a: number[]) => a.filter(Number.isFinite).sort((p, q) => p - q);
    this.base = sort(base);
    this.now = sort(now);
    this.changed = changed;
    const end = Math.max(this.base[this.base.length - 1] ?? 0, this.now[this.now.length - 1] ?? 0);
    this.maxT = Math.min(3600, Math.max(600, Math.ceil(end / 300) * 300));
    this.key.hidden = !changed;
    this.svg.setAttribute('aria-label', `Tahliye eğrisi. Engelsiz: 5. dakikada %${this.share(this.base, 300)}, 10. dakikada %${this.share(this.base, 600)}. Bu senaryo: 5. dakikada %${this.share(this.now, 300)}, 10. dakikada %${this.share(this.now, 600)}.`);
    this.stale = true;
    this.draw();
  }

  setTime(t: number): void { if (t !== this.time) { this.time = t; this.draw(); } }

  private total = 1000;
  setTotal(n: number): void { this.total = n; }

  private share(times: number[], t: number): number {
    let lo = 0, hi = times.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (times[m] <= t) lo = m + 1; else hi = m; }
    return Math.round((lo / this.total) * 100);
  }

  /** Aynı karede kaç kez istenirse istensin bir kez çizer. */
  private draw(): void {
    if (this.waiting) return;
    this.waiting = requestAnimationFrame(() => { this.waiting = 0; this.paint(); });
  }

  private paint(): void {
    const W = this.W || (this.W = this.host.clientWidth), H = 172; // gizli sekmede sıfırdır, sonra yeniden bakılır
    if (!W) return;
    const L = 42, R = 12, T = 10, B = 24;
    const x = (t: number) => L + (t / this.maxT) * (W - L - R);
    const y = (p: number) => T + (1 - p / 100) * (H - T - B);
    if (this.stale) this.paintPlot(W, H, L, R, x, y);
    this.stale = false;
    this.marks.textContent = '';
    if (this.time > 0 && this.time <= this.maxT) {
      this.marks.append(el('line', { x1: x(this.time), x2: x(this.time), y1: T, y2: H - B, class: 'cursor' }), el('circle', { cx: x(this.time), cy: y(this.share(this.now, this.time)), r: 5, class: 'dot' }));
    }
    this.tip.hidden = this.hover === null;
    if (this.hover !== null) {
      const t = this.hover;
      this.marks.append(el('line', { x1: x(t), x2: x(t), y1: T, y2: H - B, class: 'hair' }));
      this.tip.textContent = this.changed
        ? `${clock(t)}: bu senaryo %${this.share(this.now, t)}, engelsiz %${this.share(this.base, t)}`
        : `${clock(t)}: %${this.share(this.now, t)} vardı`;
    }
  }

  private paintPlot(W: number, H: number, L: number, R: number, x: (t: number) => number, y: (p: number) => number): void {
    this.svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    this.svg.setAttribute('height', String(H));
    this.plot.textContent = '';
    for (const p of [0, 50, 100]) {
      this.plot.append(el('line', { x1: L, x2: W - R, y1: y(p), y2: y(p), class: 'grid' }), el('text', { x: L - 6, y: y(p) + 4, 'text-anchor': 'end' }, `%${p}`));
    }
    const every = this.maxT > 1800 ? 600 : 300;
    for (let t = 0; t <= this.maxT; t += every) {
      this.plot.append(el('text', { x: x(t), y: H - 5, 'text-anchor': t === this.maxT ? 'end' : 'middle' }, t === this.maxT ? `${t / 60} dk` : `${t / 60}`));
    }
    const path = (times: number[]) => {
      let d = `M${x(0)} ${y(0)}`;
      times.forEach((t, i) => { if (t <= this.maxT && (i % 5 === 4 || i === times.length - 1)) d += `L${x(t).toFixed(1)} ${y(((i + 1) / this.total) * 100).toFixed(1)}`; });
      return d + `L${x(this.maxT)} ${y((times.length / this.total) * 100)}`;
    };
    if (this.changed) this.plot.append(el('path', { d: path(this.base), class: 'line base' }));
    this.plot.append(el('path', { d: path(this.now), class: 'line now' }));
  }
}
