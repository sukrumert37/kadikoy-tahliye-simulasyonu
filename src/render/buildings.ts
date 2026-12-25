import * as THREE from 'three';
import { insidePolygon, polygonArea } from '../sim/random';
import type { MapData } from '../sim/types';
import { ring } from './geometry';

// Yüzey türleri; gölgelendirici bunlara göre pencere, vitrin ya da kiremit çizer.
const ROOF = 0, WINDOWS = 1, BLIND = 2, SHOP = 3, TILES = 4, PLAIN = 5;
const WALLS: Record<string, number> = { '0': WINDOWS, '1': BLIND, '3': SHOP };
const HIDDEN = '2';
const FLAT_ROOF = 0, TILED_ROOF = 1, MOSQUE = 2;

const PLASTER = ['#f5f3ee', '#f0ede6', '#ebe7de', '#f3eee4', '#e9ebe8', '#f1e9df'];
const CLAY = ['#dfb8a4', '#d8ad98', '#e4c2b0', '#d2a58f'];
const ROOFS = ['#dcdfdb', '#d3d7d4', '#e4e5e0'];

/** Büyüyen, sıkı paketli köşe dizisi: eski telefonlarda bellek yükü düşük kalır. */
class Writer {
  n = 0;
  private cap = 1 << 15;
  pos = new Float32Array(this.cap * 3);
  nor = new Int8Array(this.cap * 4);
  maket = new Uint8Array(this.cap * 4);
  uydu = new Uint8Array(this.cap * 4);
  wall = new Uint16Array(this.cap * 4);
  private normal = [0, 0, 0];
  private a = [0, 0, 0, 0];
  private b = [0, 0, 0, 0];
  private size = [0, 0];

  private grow(): void {
    this.cap *= 2;
    for (const k of ['pos', 'nor', 'maket', 'uydu', 'wall'] as const) {
      const old = this[k];
      const next = new (old.constructor as Float32ArrayConstructor)(old.length * 2);
      next.set(old);
      (this as unknown as Record<string, unknown>)[k] = next;
    }
  }

  paint(kind: number, maket: number[], uydu: number[], seed: number): void {
    this.a = [...maket, kind * 25];
    this.b = [...uydu, seed];
  }

  face(nx: number, ny: number, nz: number, length = 0, height = 0): void {
    this.normal = [nx * 127, ny * 127, nz * 127];
    this.size = [length * 10, height * 10];
  }

  v(x: number, y: number, z: number, u = 0, w = 0): void {
    if (this.n === this.cap) this.grow();
    // Yüz binlerce kez çalışır: geçici dizi kurmadan, tek tek yazılır.
    const i = this.n++, p = i * 3, q = i * 4, { pos, nor, maket, uydu, wall, normal, a, b, size } = this;
    pos[p] = x; pos[p + 1] = y; pos[p + 2] = z;
    nor[q] = normal[0]; nor[q + 1] = normal[1]; nor[q + 2] = normal[2];
    maket[q] = a[0]; maket[q + 1] = a[1]; maket[q + 2] = a[2]; maket[q + 3] = a[3];
    uydu[q] = b[0]; uydu[q + 1] = b[1]; uydu[q + 2] = b[2]; uydu[q + 3] = b[3];
    wall[q] = u * 10; wall[q + 1] = w * 10; wall[q + 2] = size[0]; wall[q + 3] = size[1];
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry(), n = this.n;
    g.setAttribute('position', new THREE.BufferAttribute(this.pos.slice(0, n * 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(this.nor.slice(0, n * 4), 4, true));
    g.setAttribute('aMaket', new THREE.BufferAttribute(this.maket.slice(0, n * 4), 4, true));
    g.setAttribute('aUydu', new THREE.BufferAttribute(this.uydu.slice(0, n * 4), 4, true));
    g.setAttribute('aWall', new THREE.BufferAttribute(this.wall.slice(0, n * 4), 4));
    return g;
  }
}

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** En küçük çevreleyen dikdörtgen: merkez, uzun eksen yönü, boy, en. */
function box(p: THREE.Vector2[]) {
  let best = { area: Infinity, cx: 0, cy: 0, ux: 1, uy: 0, L: 0, W: 0 };
  p.forEach((a, i) => {
    const b = p[(i + 1) % p.length], l = Math.hypot(b.x - a.x, b.y - a.y);
    if (l < 1) return;
    const ux = (b.x - a.x) / l, uy = (b.y - a.y) / l;
    let s0 = Infinity, s1 = -Infinity, t0 = Infinity, t1 = -Infinity;
    for (const q of p) {
      const s = q.x * ux + q.y * uy, t = -q.x * uy + q.y * ux;
      s0 = Math.min(s0, s); s1 = Math.max(s1, s); t0 = Math.min(t0, t); t1 = Math.max(t1, t);
    }
    const area = (s1 - s0) * (t1 - t0);
    if (area >= best.area) return;
    const s = (s0 + s1) / 2, t = (t0 + t1) / 2, long = s1 - s0 >= t1 - t0;
    best = { area, cx: s * ux - t * uy, cy: s * uy + t * ux, ux: long ? ux : -uy, uy: long ? uy : ux, L: Math.max(s1 - s0, t1 - t0), W: Math.min(s1 - s0, t1 - t0) };
  });
  return best;
}

/** Binalar kare kare ayrı parçalardır: ekranda görünmeyen parça çizilmez, yakından bakarken telefon rahatlar. */
export function buildingTiles(map: MapData, size = 550): THREE.BufferGeometry[] {
  const tiles = new Map<string, number[]>();
  map.buildings.forEach((b, i) => {
    const key = `${Math.floor(b[3][0] / 10 / size)},${Math.floor(b[3][1] / 10 / size)}`;
    (tiles.get(key) ?? tiles.set(key, []).get(key)!).push(i);
  });
  return Array.from(tiles.values()).map((list) => buildingGeometry(map, list));
}

function buildingGeometry(map: MapData, list: number[]): THREE.BufferGeometry {
  const w = new Writer();
  list.forEach((bi) => {
    const [hdm, , housing, dm, holes, roof, photo, kinds] = map.buildings[bi];
    const p = ring(dm), h = hdm / 10, area = polygonArea(dm) / 100;
    const inner = holes.map((q) => ring(q).reverse());
    const seed = (bi * 7919) % 256;
    const sat = [photo >> 16, (photo >> 8) & 255, photo & 255];
    const plaster = rgb(housing ? PLASTER[seed % PLASTER.length] : '#e6ebec');
    const facade = plaster.map((c, k) => c * 0.72 + sat[k] * 0.22);
    const stadium = !housing && area > 15000;
    const b = box(p);
    const hip = roof === TILED_ROOF && p.length <= 14 && area / (b.L * b.W) > 0.8 && b.W > 3;
    const parapet = roof === FLAT_ROOF && area > 40 ? 0.8 : 0;

    [p, ...inner].forEach((line, li) => line.forEach((a, i) => {
      const code = li ? '0' : kinds[i];
      if (code === HIDDEN) return;
      const c = line[(i + 1) % line.length], L = Math.hypot(c.x - a.x, c.y - a.y);
      if (L < 0.1) return;
      const kind = stadium || L < 1.8 ? BLIND : WALLS[code];
      const top = h + parapet;
      w.paint(kind, plaster, facade, seed);
      w.face((c.y - a.y) / L, 0, (c.x - a.x) / L, L, h);
      w.v(a.x, 0, -a.y, 0, 0); w.v(c.x, 0, -c.y, L, 0); w.v(c.x, top, -c.y, L, top);
      w.v(a.x, 0, -a.y, 0, 0); w.v(c.x, top, -c.y, L, top); w.v(a.x, top, -a.y, 0, top);
    }));

    const roofTone = rgb(roof === TILED_ROOF ? CLAY[seed % CLAY.length] : stadium ? '#f7f7f4' : ROOFS[seed % ROOFS.length]);
    if (hip) {
      const half = (b.L - b.W) / 2, rise = Math.min(b.W * 0.24, 3.4);
      const ridge = p.map((q) => {
        const s = Math.max(-half, Math.min(half, (q.x - b.cx) * b.ux + (q.y - b.cy) * b.uy));
        return [b.cx + s * b.ux, b.cy + s * b.uy];
      });
      w.paint(TILES, roofTone, sat, seed);
      p.forEach((a, i) => {
        const j = (i + 1) % p.length, c = p[j], ra = ridge[i], rc = ridge[j];
        const n = new THREE.Vector3(c.x - a.x, 0, -(c.y - a.y)).cross(new THREE.Vector3(ra[0] - a.x, rise, -(ra[1] - a.y))).normalize();
        const la = Math.hypot(ra[0] - a.x, ra[1] - a.y, rise), lc = Math.hypot(rc[0] - c.x, rc[1] - c.y, rise);
        w.face(n.x, n.y, n.z);
        w.v(a.x, h, -a.y, 0, 0); w.v(c.x, h, -c.y, 0, 0); w.v(rc[0], h + rise, -rc[1], 0, lc);
        w.v(a.x, h, -a.y, 0, 0); w.v(rc[0], h + rise, -rc[1], 0, lc); w.v(ra[0], h + rise, -ra[1], 0, la);
      });
    } else {
      const all = [...p, ...inner.reduce<THREE.Vector2[]>((x, y) => x.concat(y), [])];
      w.paint(ROOF, roofTone, sat, seed);
      w.face(0, 1, 0);
      for (const tri of THREE.ShapeUtils.triangulateShape(p, inner)) for (const k of tri) w.v(all[k].x, h, -all[k].y);
      if (roof === FLAT_ROOF && area > 110 && !stadium) stairBox(w, b, dm, h, plaster, facade, seed);
    }
    if (roof === MOSQUE && area > 90) mosque(w, p, b, area, h, sat);
  });
  return w.build();
}

/** Teras çatıdaki merdiven kulesi. */
function stairBox(w: Writer, b: ReturnType<typeof box>, dm: number[], h: number, maket: number[], uydu: number[], seed: number): void {
  const s = Math.min(2, b.W * 0.18), off = b.L * 0.12;
  const cx = b.cx + b.ux * off, cy = b.cy + b.uy * off;
  const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => [cx + (i * b.ux * 1.4 - j * b.uy) * s, cy + (i * b.uy * 1.4 + j * b.ux) * s]);
  if (!c.every(([x, y]) => insidePolygon(dm, x * 10, y * 10))) return;
  const t = h + 2.6;
  w.paint(PLAIN, maket, uydu, seed);
  c.forEach((a, i) => {
    const d = c[(i + 1) % 4], L = Math.hypot(d[0] - a[0], d[1] - a[1]);
    w.face((d[1] - a[1]) / L, 0, (d[0] - a[0]) / L);
    w.v(a[0], h, -a[1]); w.v(d[0], h, -d[1]); w.v(d[0], t, -d[1]);
    w.v(a[0], h, -a[1]); w.v(d[0], t, -d[1]); w.v(a[0], t, -a[1]);
  });
  w.face(0, 1, 0);
  for (const k of [0, 1, 2, 0, 2, 3]) w.v(c[k][0], t, -c[k][1]);
}

/** Kubbe ve minare temsilîdir: haritada ölçüleri yoktur. */
function mosque(w: Writer, p: THREE.Vector2[], b: ReturnType<typeof box>, area: number, h: number, sat: number[]): void {
  const lead = rgb('#c3cfd0'), stone = rgb('#f3f1ea'), r = Math.min(9, 0.3 * Math.sqrt(area));
  const lathe = (cx: number, cy: number, profile: [number, number][], sides: number) => {
    for (let k = 0; k + 1 < profile.length; k++) {
      const [r0, y0] = profile[k], [r1, y1] = profile[k + 1], l = Math.hypot(r1 - r0, y1 - y0);
      for (let i = 0; i < sides; i++) {
        const t = (i / sides) * 2 * Math.PI, u = ((i + 1) / sides) * 2 * Math.PI, m = (t + u) / 2;
        w.face((Math.cos(m) * (y1 - y0)) / l, (r0 - r1) / l, (-Math.sin(m) * (y1 - y0)) / l);
        const q = (rad: number, y: number, a: number) => w.v(cx + rad * Math.cos(a), y, -(cy + rad * Math.sin(a)));
        q(r0, y0, t); q(r0, y0, u); q(r1, y1, u); q(r0, y0, t); q(r1, y1, u); q(r1, y1, t);
      }
    }
  };
  w.paint(PLAIN, lead, sat.map((c) => c * 0.5 + 75), 0);
  const dome: [number, number][] = [[r, h], [r, h + 1.2]];
  for (let k = 1; k <= 5; k++) dome.push([r * Math.cos((k * Math.PI) / 10), h + 1.2 + r * 0.85 * Math.sin((k * Math.PI) / 10)]);
  lathe(b.cx, b.cy, dome, 14);
  const v = p[0], tall = Math.max(h + r + 9, 24);
  w.paint(PLAIN, stone, [225, 220, 210], 0);
  lathe(v.x, v.y, [[1.3, 0], [1.1, tall * 0.68], [1.8, tall * 0.7], [1.8, tall * 0.74], [0.9, tall * 0.74], [0.9, tall]], 8);
  w.paint(PLAIN, lead, [110, 120, 122], 0);
  lathe(v.x, v.y, [[1.15, tall], [0.02, tall + 5]], 8);
}

/**
 * Cepheyi doku resmi olmadan çizer: pencere, balkon, vitrin ve kiremit sıraları duvar üstündeki
 * metre cinsinden konumdan hesaplanır. Uzakta desen ortalama rengine karışır, titremez.
 */
export function buildingMaterial(): { material: THREE.MeshLambertMaterial; look: { value: number } } {
  const look = { value: 0 };
  const material = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  material.onBeforeCompile = (s) => {
    s.uniforms.uLook = look;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec4 aMaket, aUydu, aWall;
        varying vec4 vMaket, vUydu, vWall;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vMaket = aMaket; vUydu = aUydu; vWall = aWall * .1;`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uLook;
        varying vec4 vMaket, vUydu, vWall;
        float rect(vec2 c, vec2 lo, vec2 hi, vec2 e) {
          vec2 q = smoothstep(lo - e, lo + e, c) * (1. - smoothstep(hi - e, hi + e, c));
          return q.x * q.y;
        }`)
      .replace('#include <color_fragment>', `
        float kind = floor(vMaket.a * 255. / 25. + .5), seed = vUydu.a;
        vec3 paint = pow(mix(vMaket.rgb, vUydu.rgb, uLook), vec3(2.2));
        float up = vWall.y, H = max(vWall.w, 1.);
        if (kind == 1. || kind == 3.) {
          float floors = max(1., floor(H / 3. + .15)), bays = max(1., floor(vWall.z / 2.7));
          vec2 g = vec2(vWall.x / vWall.z * bays, up / H * floors), fw = fwidth(g);
          vec2 c = fract(g), e = fw * .7 + .002, id = floor(g);
          float sharp = 1. - smoothstep(.4, 1.1, max(fw.x, fw.y));
          vec3 glass = mix(paint * vec3(.50, .58, .64), vec3(.03, .045, .06), uLook);
          float below = step(up, H);
          float street = step(id.y, .5);
          float balcony = step(.62, fract(sin(id.x * 12.9 + seed * 311.) * 437.5)) * step(.5, id.y);
          float win = rect(c, vec2(.25, mix(.3, .06, balcony)), vec2(.75, .82), e);
          float door = step(abs(id.x - floor(bays * .5)), .4) * rect(c, vec2(.28, -.1), vec2(.72, .74), e);
          float shop = step(2.5, kind) * street;
          float hole = mix(win, door, street * step(abs(id.x - floor(bays * .5)), .4));
          hole = mix(hole, rect(c, vec2(.07, .06), vec2(.93, .66), e), shop);
          hole = mix(mix(.26, .5, shop), hole, sharp) * below;
          vec3 col = mix(paint, glass, hole);
          float rail = balcony * rect(c, vec2(.12, -.1), vec2(.88, .3), e) * sharp * below;
          col = mix(col, paint * .84, rail);
          vec3 cloth = .5 + .5 * cos(6.283 * (seed * 3. + vec3(0., .33, .67)));
          float awning = shop * rect(c, vec2(.03, .69), vec2(.97, .88), e) * sharp;
          col = mix(col, mix(paint, cloth * .55 + .1, .42), awning);
          col *= 1. - .09 * (1. - smoothstep(.0, .05 + e.y, c.y)) * sharp * below;
          paint = col;
        } else if (kind == 4.) {
          float t = up * 2.2, soft = 1. - smoothstep(.3, .9, fwidth(t));
          paint *= mix(.95, .86 + .18 * fract(t), soft);
        }
        if (kind >= 1. && kind <= 3.) paint *= mix(.66, 1., smoothstep(0., 10., up));
        diffuseColor.rgb = paint;`);
  };
  return { material, look };
}
