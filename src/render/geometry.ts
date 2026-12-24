import * as THREE from 'three';
import type { Edge } from '../sim/graph';
import type { MapData } from '../sim/types';

/** Harita (x doğu, y kuzey) → sahne (x, yukarı, −z kuzey). */
const ring = (dm: number[]) => {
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

export function roadRibbons(edges: Edge[]): THREE.BufferGeometry {
  const pos: number[] = [];
  for (const e of edges) {
    const h = e.width / 2, n = e.cum.length;
    for (let k = 0; k + 1 < n; k++) {
      const x = e.pts[2 * k], y = e.pts[2 * k + 1], X = e.pts[2 * k + 2], Y = e.pts[2 * k + 3];
      const L = Math.hypot(X - x, Y - y);
      if (!L) continue;
      const nx = (-(Y - y) / L) * h, ny = ((X - x) / L) * h;
      pos.push(x - nx, 0, -(y - ny), X - nx, 0, -(Y - ny), X + nx, 0, -(Y + ny));
      pos.push(x - nx, 0, -(y - ny), X + nx, 0, -(Y + ny), x + nx, 0, -(y + ny));
    }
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

export function buildingMesh(map: MapData): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], col: number[] = [];
  const wall = new THREE.Color(), roof = new THREE.Color();
  map.buildings.forEach(([hdm, , housing, dm, holes], bi) => {
    const p = ring(dm), h = hdm / 10;
    const inner = holes.map((q) => ring(q).reverse());
    const tone = 0.9 + (((bi * 7919) % 100) / 100) * 0.1;
    wall.set(housing ? '#f3f2ee' : '#dfe4e6').multiplyScalar(tone);
    roof.set(housing ? '#fbfaf7' : '#e9edee').multiplyScalar(tone);
    for (const line of [p, ...inner]) line.forEach((a, i) => {
      const b = line[(i + 1) % line.length];
      const L = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const nx = (b.y - a.y) / L, nz = (b.x - a.x) / L;
      pos.push(a.x, 0, -a.y, b.x, 0, -b.y, b.x, h, -b.y, a.x, 0, -a.y, b.x, h, -b.y, a.x, h, -a.y);
      for (let k = 0; k < 6; k++) { nor.push(nx, 0, nz); col.push(wall.r, wall.g, wall.b); }
    });
    const all = [...p, ...inner.flat()];
    for (const tri of THREE.ShapeUtils.triangulateShape(p, inner)) {
      for (const k of tri) { pos.push(all[k].x, h, -all[k].y); nor.push(0, 1, 0); col.push(roof.r, roof.g, roof.b); }
    }
  });
  const g = geometry(pos);
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}
