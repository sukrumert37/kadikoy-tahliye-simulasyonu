import type { Edge, Graph } from '../sim/graph';
import type { Simulation } from '../sim/simulation';
import type { Debris, MapData } from '../sim/types';
import { onPress } from '../ui/pointer';
import { streetLabels, type StreetLabel } from './streets';
import { BORDER_COLOR, LOW_COLOR, PHASE_COLORS, ROUTE_COLOR, headroom, sharpness, type Look, type MapView } from './view';

const FONT = 'Overpass, "Segoe UI", system-ui, sans-serif';
const VIEW = 2 * Math.tan((38 * Math.PI) / 360); // 3B kameranın görüş açısıyla aynı uzaklık ölçüsü

const line = (edges: Edge[]) => {
  const d: string[] = [];
  for (const e of edges) for (let k = 0; k < e.pts.length; k += 2) d.push(k ? 'L' : 'M', String(e.pts[k]), ' ', String(-e.pts[k + 1]));
  return new Path2D(d.join(''));
};

const signedArea = (p: number[]) => {
  let a = 0;
  for (let k = 0, j = p.length - 2; k < p.length; j = k, k += 2) a += p[j] * p[k + 1] - p[k] * p[j + 1];
  return a;
};

/** Yukarıdan bakan 2B harita. 3B desteklemeyen telefonlar ve pilini korumak isteyenler için. */
export class FlatView implements MapView {
  readonly canvas = document.createElement('canvas');
  private readonly ctx = this.canvas.getContext('2d')!;
  /**
   * Kişiler dışındaki her şey. Ayrı bir katmandır: kişiler yürürken yeniden çizilmez, sürüklerken ve
   * yakınlaştırırken tarayıcı hazır resmi kaydırır; harita durunca yeniden çizilir.
   */
  private readonly base = document.createElement('canvas');
  private readonly names: StreetLabel[];
  private readonly shapes: { path: Path2D; fill: string }[];
  private readonly roads: { path: Path2D; width: number; color: string }[];
  private readonly houses: { flat: Path2D; tiled: Path2D };
  /** Uydu görünümünde çatılar: aynı renktekiler tek yolda */
  private roofs: { path: Path2D; fill: string }[] | null = null;
  private readonly makeRoofs: () => { path: Path2D; fill: string }[];
  private readonly areas: Path2D[];
  private readonly low: Path2D;
  private readonly edges: Edge[];
  private painted: { path: Path2D; color: string }[] = [];
  private showLow = false;
  private photo: HTMLImageElement | null = null;
  private readonly border: Path2D;
  private readonly half: [number, number];
  private W = 1; private H = 1; private dpr = 1;
  private x = 0; private y = 0; private scale = 0.4;
  private drawn = { x: 0, y: 0, scale: 0 };
  private staleAt = 0;
  private stale = true;
  private dirty = true;
  private look: Look = 'maket';
  private debris: Debris[] = [];
  private closed = new Set<number>();
  private sim: Simulation | null = null;
  private route: number[] | null = null;

  constructor(map: MapData, graph: Graph) {
    if (!this.ctx) throw new Error('2B çizim açılamadı'); // her karede hata vermek yerine baştan söylenir
    const [x0, y0, x1, y1] = map.meta.bounds.map((v) => v / 10);
    this.half = [(x1 - x0) / 2, (y1 - y0) / 2];
    this.names = streetLabels(map, graph, 160);

    // Çizgiyi tek metin olarak vermek, noktaları tek tek eklemekten kat kat hızlıdır.
    const poly = (list: number[][]) => {
      const d: string[] = [];
      for (const dm of list) {
        for (let k = 0; k < dm.length; k += 2) d.push(k ? 'L' : 'M', String(dm[k] / 10), ' ', String(-dm[k + 1] / 10));
        d.push('Z');
      }
      return new Path2D(d.join(''));
    };
    const frame = [x0, y0, x1, y0, x1, y1, x0, y1].map((v) => v * 10);
    this.shapes = [
      { path: poly([frame]), fill: '#2b8a9c' },
      { path: poly(map.land), fill: '#d6ddd7' },
      { path: poly(map.greens.filter((g) => g[0] === 0).map((g) => g[1])), fill: '#b4cfa6' },
      { path: poly(map.greens.filter((g) => g[0] === 1).map((g) => g[1])), fill: '#86b488' },
      { path: poly(map.water), fill: '#2b8a9c' },
      { path: poly(map.plazas), fill: '#eaeee8' },
    ];
    const by = (f: (c: number) => boolean) => graph.edges.filter((e) => f(e.cls));
    this.roads = [
      { path: line(by((c) => c >= 5)), width: 2.6, color: '#eef1ea' },
      { path: line(by((c) => c === 3 || c === 4)), width: 6.5, color: '#fafbf8' },
      { path: line(by((c) => c < 3)), width: 11, color: '#fff1c9' },
    ];
    // Avlular dış çizginin ters yönünde dolaşır; böylece dolgu onları boş bırakır.
    const rings = (b: MapData['buildings'][number]) => {
      const spin = signedArea(b[3]) > 0;
      return [b[3]].concat(b[4].map((h) => {
        if (signedArea(h) > 0 !== spin) return h;
        const back: number[] = [];
        for (let k = h.length - 2; k >= 0; k -= 2) back.push(h[k], h[k + 1]);
        return back;
      }));
    };
    const houses = (tiled: boolean) => poly(map.buildings.filter((b) => (b[5] === 1) === tiled).reduce<number[][]>((a, b) => { a.push(...rings(b)); return a; }, []));
    this.houses = { flat: houses(false), tiled: houses(true) };
    this.makeRoofs = () => {
      const tones = new Map<number, number[][]>(), out: { path: Path2D; fill: string }[] = [];
      for (const b of map.buildings) {
        const tone = (b[6] & 0xf0f0f0) | 0x080808, list = tones.get(tone);
        if (list) list.push(...rings(b)); else tones.set(tone, rings(b));
      }
      tones.forEach((list, tone) => out.push({ path: poly(list), fill: `rgb(${tone >> 16},${(tone >> 8) & 255},${tone & 255})` }));
      return out;
    };
    this.areas = map.areas.map((a) => poly(a.polys));
    this.border = new Path2D(map.border.map((l) => l.reduce((d, v, k) => d + (k % 2 ? `${-v / 10}` : `${k ? 'L' : 'M'}${v / 10} `), '')).join(''));
    this.low = poly(map.low.reduce<number[][]>((a, r) => a.concat(r), []));
    this.edges = graph.edges;
    this.gestures();
  }

  resize(w: number, h: number): void {
    this.W = w; this.H = h;
    this.dpr = sharpness(w, h, 4e6);
    for (const c of [this.canvas, this.base]) { c.width = Math.round(w * this.dpr); c.height = Math.round(h * this.dpr); }
    this.stale = true;
  }

  home(): void {
    this.x = this.y = 0;
    this.scale = Math.min(this.W / (2 * this.half[0]), this.H / (2 * this.half[1])) * 0.98;
    this.moved(0);
  }

  zoom(f: number): void { this.zoomAt(1 / f, this.W / 2, this.H / 2); }
  where(): [number, number, number] { return [this.x, this.y, this.H / this.scale / VIEW]; }
  goTo([x, y, d]: [number, number, number]): void { this.x = x; this.y = y; this.scale = this.H / d / VIEW; this.moved(0); }
  turn(): void { /* 2B harita hep kuzeye bakar */ }
  setPhoto(img: HTMLImageElement): void { this.photo = img; this.stale = true; }
  setLook(look: Look): void { this.look = look; this.stale = true; }
  setClosures(debris: Debris[], closed: Set<number>): void { this.debris = debris; this.closed = closed; this.stale = true; }
  setPeople(sim: Simulation | null): void { this.sim = sim; this.dirty = true; }
  setRoute(pts: number[] | null): void { this.route = pts; this.stale = true; }
  setLow(on: boolean): void { this.showLow = on; this.stale = true; }
  setRoads(classes: ArrayLike<number> | null, colors: string[]): void {
    this.painted = classes ? colors.map((color, c) => ({ color, path: line(this.edges.filter((_, i) => classes[i] === c)) })) : [];
    this.stale = true;
  }
  show(pts: number[]): void {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let k = 0; k < pts.length; k += 2) {
      x0 = Math.min(x0, pts[k]); x1 = Math.max(x1, pts[k]);
      y0 = Math.min(y0, pts[k + 1]); y1 = Math.max(y1, pts[k + 1]);
    }
    const top = headroom(this.H), bottom = 0.9;
    this.scale = Math.min(2.5, (0.7 * this.W) / (x1 - x0 + 10), ((bottom - top) * this.H) / (y1 - y0 + 10));
    this.x = (x0 + x1) / 2; this.y = (y0 + y1) / 2 + ((top + bottom - 1) / 2) * (this.H / this.scale);
    this.moved(0);
  }
  dispose(): void { this.canvas.remove(); this.base.remove(); }

  /** Yazdırılacak resim: zemin ve üstüne yazılan yer adları [x, y, ad]. */
  image(names: [number, number, string][]): string {
    this.drawBase();
    for (const [x, y, text] of names) this.caption(x, y, text);
    return this.base.toDataURL('image/png');
  }

  private caption(x: number, y: number, text: string): void {
    const c = this.base.getContext('2d')!, [px, py] = this.project(x, y);
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.font = `800 22px ${FONT}`;
    c.textAlign = 'center'; c.textBaseline = 'middle';
    const w = c.measureText(text).width / 2 + 10, at = Math.min(this.W - w - 4, Math.max(w + 4, px * this.W)), top = py * this.H - 52;
    c.fillStyle = '#14272d';
    c.fillRect(at - w, top, 2 * w, 34);
    c.fillStyle = '#fff';
    c.fillText(text, at, top + 19);
  }

  pick(px: number, py: number): [number, number] | null {
    const x = this.x + ((px - 0.5) * this.W) / this.scale, y = this.y - ((py - 0.5) * this.H) / this.scale;
    return Math.abs(x) < this.half[0] && Math.abs(y) < this.half[1] ? [x, y] : null;
  }

  project(x: number, y: number): [number, number, number] {
    return [0.5 + ((x - this.x) * this.scale) / this.W, 0.5 - ((y - this.y) * this.scale) / this.H, this.H / this.scale / VIEW];
  }

  frame(now: number): boolean {
    if (this.staleAt && now > this.staleAt) this.stale = true;
    if (!this.stale && !this.dirty) return false;
    if (this.canvas.parentNode && !this.base.parentNode) this.canvas.parentNode.insertBefore(this.base, this.canvas);
    if (this.stale) this.drawBase();
    this.stale = this.dirty = false;
    const c = this.ctx, k = this.scale / this.drawn.scale;
    this.base.style.transform = `translate(${(this.drawn.x - this.x) * this.scale}px,${(this.y - this.drawn.y) * this.scale}px) scale(${k})`;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, this.canvas.width, this.canvas.height);
    if (this.sim) this.drawPeople(c, this.sim);
    return true;
  }

  private world(c: CanvasRenderingContext2D): void {
    const s = this.scale * this.dpr;
    c.setTransform(s, 0, 0, s, (this.W / 2) * this.dpr - this.x * s, (this.H / 2) * this.dpr + this.y * s);
  }

  private drawBase(): void {
    const c = this.base.getContext('2d')!, photo = this.look === 'uydu' ? this.photo : null;
    this.staleAt = 0;
    this.drawn = { x: this.x, y: this.y, scale: this.scale };
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = '#0f4553';
    c.fillRect(0, 0, this.base.width, this.base.height);
    this.world(c);
    c.lineCap = c.lineJoin = 'round';
    if (photo) {
      c.drawImage(photo, -this.half[0], -this.half[1], 2 * this.half[0], 2 * this.half[1]);
    } else {
      for (const s of this.shapes) { c.fillStyle = s.fill; c.fill(s.path); }
    }
    this.areas.forEach((a, i) => {
      c.fillStyle = this.closed.has(i) ? '#b98d94' : '#2fa866';
      c.globalAlpha = photo ? 0.45 : 1;
      c.fill(a);
      c.globalAlpha = 1;
    });
    if (this.showLow) {
      c.fillStyle = c.strokeStyle = LOW_COLOR;
      c.globalAlpha = 0.42;
      c.fill(this.low, 'evenodd');
      c.globalAlpha = 1;
      c.lineWidth = 2 / this.scale;
      c.stroke(this.low);
    }
    c.globalAlpha = photo ? 0.3 : 1;
    for (const r of this.roads.slice(photo ? 1 : 0)) { c.strokeStyle = r.color; c.lineWidth = photo ? r.width * 0.6 : r.width; c.stroke(r.path); }
    c.globalAlpha = 1;
    c.save();
    c.translate(2.2, 1.6);
    c.fillStyle = photo ? 'rgba(0,0,0,.4)' : 'rgba(35,67,74,.28)';
    c.fill(this.houses.flat); c.fill(this.houses.tiled);
    c.restore();
    if (photo) {
      if (!this.roofs) this.roofs = this.makeRoofs(); // yalnızca uyduya geçilince kurulur
      for (const r of this.roofs) { c.fillStyle = r.fill; c.fill(r.path); }
      c.lineWidth = 0.4;
      c.strokeStyle = 'rgba(0,0,0,.35)';
      if (this.scale > 0.9) { c.stroke(this.houses.flat); c.stroke(this.houses.tiled); }
    } else {
      c.lineWidth = 0.5;
      c.strokeStyle = 'rgba(80,90,92,.45)';
      for (const [p, fill] of [[this.houses.flat, '#f7f6f2'], [this.houses.tiled, '#ecd0c1']] as const) {
        c.fillStyle = fill; c.fill(p);
        if (this.scale > 0.9) c.stroke(p);
      }
    }
    c.setLineDash([26, 14]);
    c.lineWidth = Math.max(5, 2 / this.scale);
    c.strokeStyle = BORDER_COLOR;
    c.stroke(this.border);
    c.setLineDash([]);
    c.lineWidth = Math.max(5, 2.4 / this.scale);
    for (const p of this.painted) { c.strokeStyle = p.color; c.stroke(p.path); }
    if (this.route) {
      c.beginPath();
      for (let k = 0; k < this.route.length; k += 2) (k ? c.lineTo : c.moveTo).call(c, this.route[k], -this.route[k + 1]);
      const w = Math.max(4, 5 / this.scale);
      c.strokeStyle = '#fff'; c.lineWidth = w * 1.8; c.stroke();
      c.strokeStyle = ROUTE_COLOR; c.lineWidth = w; c.stroke();
    }
    this.drawNames(c, !!photo);
    for (const d of this.debris) {
      const r = Math.max(d.r, 8 / this.scale);
      c.beginPath(); c.arc(d.x, -d.y, r, 0, 7);
      c.fillStyle = 'rgba(255,255,255,.75)'; c.fill();
      c.lineWidth = r * 0.3; c.strokeStyle = '#d1003f'; c.stroke();
    }
  }

  private drawNames(c: CanvasRenderingContext2D, photo: boolean): void {
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineWidth = 1.6;
    c.fillStyle = photo ? '#fff' : '#2f474e';
    c.strokeStyle = photo ? 'rgba(0,0,0,.65)' : 'rgba(255,255,255,.85)';
    for (const n of this.names) {
      if (n.size * this.scale < 8) continue;
      c.save();
      c.translate(n.x, -n.y);
      c.rotate(-n.angle);
      c.font = `600 ${n.size}px ${FONT}`;
      c.strokeText(n.text, 0, 0); c.fillText(n.text, 0, 0);
      c.restore();
    }
  }

  private drawPeople(c: CanvasRenderingContext2D, sim: Simulation): void {
    const p = [0, 0], r = Math.min(9, Math.max(1.9, 1.6 * this.scale)) * this.dpr, s = this.scale * this.dpr;
    const ox = (this.W / 2) * this.dpr - this.x * s, oy = (this.H / 2) * this.dpr + this.y * s;
    c.strokeStyle = '#fff';
    c.lineWidth = r * 0.4;
    PHASE_COLORS.forEach((color, ph) => {
      const size = ph ? r : r * 0.6; // binadakiler haritayı örtmesin
      c.beginPath();
      for (let i = 0; i < sim.size; i++) {
        if (sim.phase(i) !== ph) continue;
        sim.position(i, p);
        const x = p[0] * s + ox, y = -p[1] * s + oy;
        c.moveTo(x + size, y); c.arc(x, y, size, 0, 6.3);
      }
      c.fillStyle = color;
      c.stroke(); c.fill();
    });
  }

  private moved(wait = 140): void {
    this.scale = Math.min(12, Math.max(0.12, this.scale));
    this.x = Math.min(this.half[0], Math.max(-this.half[0], this.x));
    this.y = Math.min(this.half[1], Math.max(-this.half[1], this.y));
    this.dirty = true;
    if (wait) this.staleAt = performance.now() + wait; else this.stale = true;
  }

  private zoomAt(f: number, px: number, py: number): void {
    const wx = this.x + (px - this.W / 2) / this.scale, wy = this.y - (py - this.H / 2) / this.scale;
    this.scale = Math.min(12, Math.max(0.12, this.scale * f));
    this.x = wx - (px - this.W / 2) / this.scale;
    this.y = wy + (py - this.H / 2) / this.scale;
    this.moved();
  }

  private gestures(): void {
    const on = new Map<number, { x: number; y: number }>();
    onPress(this.canvas, {
      down: (p) => { on.set(p.id, { x: p.x, y: p.y }); },
      up: (p) => { on.delete(p.id); },
      cancel: (p) => { on.delete(p.id); },
      move: (p) => {
        const old = on.get(p.id);
        if (!old || (p.mouse && !p.held)) { on.delete(p.id); return; }
        let other: { x: number; y: number } | null = null;
        on.forEach((v, id) => { if (id !== p.id) other = v; });
        const share = other ? 0.5 : 1;
        this.x -= ((p.x - old.x) * share) / this.scale;
        this.y += ((p.y - old.y) * share) / this.scale;
        if (other) {
          const o: { x: number; y: number } = other, r = this.canvas.getBoundingClientRect();
          const was = Math.hypot(old.x - o.x, old.y - o.y), is = Math.hypot(p.x - o.x, p.y - o.y);
          if (was > 0) this.zoomAt(is / was, (p.x + o.x) / 2 - r.left, (p.y + o.y) / 2 - r.top);
        }
        on.set(p.id, { x: p.x, y: p.y });
        this.moved();
      },
    });
    this.canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = this.canvas.getBoundingClientRect();
      this.zoomAt(Math.exp(-e.deltaY * 0.0014), e.clientX - r.left, e.clientY - r.top);
    }, { passive: false });
  }
}
