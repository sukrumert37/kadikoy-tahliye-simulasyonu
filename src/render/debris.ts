import * as THREE from 'three';
import { rng } from '../sim/random';
import type { Debris } from '../sim/types';

const ROCKS = 26;
const ringGeo = new THREE.RingGeometry(0.74, 1, 40).rotateX(-Math.PI / 2);
const discGeo = new THREE.CircleGeometry(0.74, 40).rotateX(-Math.PI / 2);
const discMat = new THREE.MeshBasicMaterial({ color: '#ffffff', depthTest: false, transparent: true, opacity: 0.72 });
const rockGeo = new THREE.BoxGeometry(1, 1, 1);
const ringMat = new THREE.MeshBasicMaterial({ color: '#d1003f', depthTest: false, transparent: true });
const rockMat = new THREE.MeshLambertMaterial({ color: '#59504c' });

export class DebrisLayer {
  readonly group = new THREE.Group();

  update(list: Debris[]): void {
    for (const c of this.group.children) c.traverse((o) => { if (o instanceof THREE.InstancedMesh) o.dispose(); });
    this.group.clear();
    for (const d of list) this.group.add(this.pile(d));
  }

  /** İşaretin ekrandaki boyu uzaklaşınca küçülüp kaybolmasın. */
  scaleTo(distance: number): void {
    for (const g of this.group.children) g.getObjectByName('mark')!.scale.setScalar(Math.max(18, distance * 0.0105));
  }

  private pile(d: Debris): THREE.Group {
    const g = new THREE.Group();
    const r = rng(Math.round(d.x * 31 + d.y * 17));
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, ROCKS);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    for (let i = 0; i < ROCKS; i++) {
      const a = r() * 7, rad = d.r * 0.8 * Math.sqrt(r()), s = 2.5 + r() * 5;
      q.setFromEuler(e.set(r() * 3, r() * 3, r() * 3));
      m.compose(new THREE.Vector3(Math.cos(a) * rad, s * 0.3 + (1 - rad / d.r) * 4, Math.sin(a) * rad), q, new THREE.Vector3(s, s * 0.4, s * 0.8));
      rocks.setMatrixAt(i, m);
    }
    const mark = new THREE.Group();
    mark.name = 'mark';
    const ring = new THREE.Mesh(ringGeo, ringMat), disc = new THREE.Mesh(discGeo, discMat);
    disc.renderOrder = 49;
    ring.renderOrder = 50;
    mark.add(disc, ring);
    g.add(mark, rocks);
    g.position.set(d.x, 0, -d.y);
    return g;
  }
}
