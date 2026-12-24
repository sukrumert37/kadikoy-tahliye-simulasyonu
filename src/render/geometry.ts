import * as THREE from 'three';
import { pointAt, type Edge } from '../sim/graph';

/** Harita (x doğu, y kuzey) → sahne (x, yukarı, −z kuzey). */
export const ring = (dm: number[]) => {
  const p: THREE.Vector2[] = [];
  for (let i = 0; i < dm.length; i += 2) p.push(new THREE.Vector2(dm[i] / 10, dm[i + 1] / 10));
  if (THREE.ShapeUtils.isClockWise(p)) p.reverse();
  return p;
};

const geometry = (pos: number[]) => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return g;
};

export function flatPolygons(polys: number[][], y = 0): THREE.BufferGeometry {
  const pos: number[] = [];
  for (const dm of polys) {
    const p = ring(dm);
    for (const tri of THREE.ShapeUtils.triangulateShape(p, [])) for (const k of tri) pos.push(p[k].x, y, -p[k].y);
  }
  return geometry(pos);
}

/** Delikli çokgenler: [dış çizgi, delikler…] */
export function flatRegions(regions: number[][][]): THREE.BufferGeometry {
  const pos: number[] = [];
  for (const [rim, ...inner] of regions) {
    const p = ring(rim), holes = inner.map(ring), all = holes.reduce((a, h) => a.concat(h), p);
    for (const tri of THREE.ShapeUtils.triangulateShape(p, holes)) for (const k of tri) pos.push(all[k].x, 0, -all[k].y);
  }
  return geometry(pos);
}

/** Yolların üstüne boyanacak şeritler; `owner` her köşenin hangi yola ait olduğunu verir. */
export function edgeRibbons(edges: Edge[]): { geometry: THREE.BufferGeometry; owner: number[] } {
  const pos: number[] = [], owner: number[] = [];
  edges.forEach((e, i) => {
    const w = Math.max(e.width, 4.5);
    for (let k = 0; k + 1 < e.cum.length; k++) {
      const L = e.cum[k + 1] - e.cum[k] || 1, x = e.pts[2 * k], y = e.pts[2 * k + 1], X = e.pts[2 * k + 2], Y = e.pts[2 * k + 3];
      const ox = ((X - x) / L) * w * 0.3, oy = ((Y - y) / L) * w * 0.3; // uçlar biraz uzar: köşede boşluk kalmaz
      quad(pos, x - ox, y - oy, X + ox, Y + oy, w);
      while (owner.length < pos.length / 3) owner.push(i);
    }
  });
  return { geometry: geometry(pos), owner };
}

/** Çokgenlerin kenarlarından aşağı inen duvarlar (maketin kesiti, rıhtım). */
export function skirts(polys: number[][], top: number, bottom: number): THREE.BufferGeometry {
  const pos: number[] = [];
  for (const dm of polys) {
    const p = ring(dm);
    p.forEach((a, i) => {
      const b = p[(i + 1) % p.length];
      pos.push(a.x, bottom, -a.y, b.x, bottom, -b.y, b.x, top, -b.y, a.x, bottom, -a.y, b.x, top, -b.y, a.x, top, -a.y);
    });
  }
  const g = geometry(pos);
  g.computeVertexNormals();
  return g;
}

export function roadRibbons(edges: Edge[], extra = 0): THREE.BufferGeometry {
  const pos: number[] = [];
  for (const e of edges) {
    const h = (e.width + extra) / 2, n = e.cum.length;
    for (let k = 0; k + 1 < n; k++) quad(pos, e.pts[2 * k], e.pts[2 * k + 1], e.pts[2 * k + 2], e.pts[2 * k + 3], 2 * h);
    if (e.width < 4) continue;
    for (let k = 0; k < n; k++) { // köşelerde boşluk kalmasın
      const x = e.pts[2 * k], y = e.pts[2 * k + 1];
      for (let a = 0; a < 8; a++) {
        const t = (a * Math.PI) / 4, u = t + Math.PI / 4;
        pos.push(x, 0, -y, x + h * Math.cos(t), 0, -(y + h * Math.sin(t)), x + h * Math.cos(u), 0, -(y + h * Math.sin(u)));
      }
    }
  }
  return geometry(pos);
}

/** Yol boyunca kesik çizgi. */
export function dashes(edges: Edge[], every: number, length: number, width: number): THREE.BufferGeometry {
  const pos: number[] = [], a = [0, 0], b = [0, 0];
  for (const e of edges) {
    for (let s = every / 2; s + length < e.len; s += every) {
      pointAt(e, s, a);
      pointAt(e, s + length, b);
      quad(pos, a[0], a[1], b[0], b[1], width);
    }
  }
  return geometry(pos);
}

/** Yaya geçidi çizgileri: yola paralel şeritler, yol boyunca enine dizilir. */
export function zebras(crossings: number[][]): THREE.BufferGeometry {
  const pos: number[] = [];
  for (const [xd, yd, deg, wd] of crossings) {
    const x = xd / 10, y = yd / 10, w = wd / 10, t = (deg * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t);
    for (let o = -w / 2 + 0.7; o < w / 2 - 0.3; o += 1.25) {
      quad(pos, x - s * o - c * 1.6, y + c * o - s * 1.6, x - s * o + c * 1.6, y + c * o + s * 1.6, 0.65);
    }
  }
  return geometry(pos);
}

export function ribbons(lines: number[][], width: number, offset = 0): THREE.BufferGeometry {
  const pos: number[] = [];
  for (const dm of lines) {
    for (let k = 0; k + 3 < dm.length; k += 2) {
      const x = dm[k] / 10, y = dm[k + 1] / 10, X = dm[k + 2] / 10, Y = dm[k + 3] / 10, L = Math.hypot(X - x, Y - y) || 1;
      const ox = (-(Y - y) / L) * offset, oy = ((X - x) / L) * offset;
      quad(pos, x + ox, y + oy, X + ox, Y + oy, width);
    }
  }
  return geometry(pos);
}

function quad(pos: number[], x: number, y: number, X: number, Y: number, width: number): void {
  const L = Math.hypot(X - x, Y - y);
  if (!L) return;
  const nx = (-(Y - y) / L) * (width / 2), ny = ((X - x) / L) * (width / 2);
  pos.push(x - nx, 0, -(y - ny), X - nx, 0, -(Y - ny), X + nx, 0, -(Y + ny));
  pos.push(x - nx, 0, -(y - ny), X + nx, 0, -(Y + ny), x + nx, 0, -(y + ny));
}

/** Uydu resminin çerçeveye oturması için doku koordinatları. */
export function photoUV(g: THREE.BufferGeometry, [x0, y0, x1, y1]: number[]): THREE.BufferGeometry {
  const p = g.attributes.position, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) { uv[2 * i] = (p.getX(i) - x0) / (x1 - x0); uv[2 * i + 1] = (-p.getZ(i) - y0) / (y1 - y0); }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}
