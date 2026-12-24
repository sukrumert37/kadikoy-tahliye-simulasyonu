import * as THREE from 'three';
import { ROUTE_COLOR } from './view';

/** Evden toplanma alanına giden çizgi. Kalınlığı uzaklıkla artar, binaların arkasında kaybolmaz. */
export class RouteLine {
  readonly mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({
    uniforms: { width: { value: 5 }, color: { value: new THREE.Color(ROUTE_COLOR) } },
    vertexShader: `attribute vec3 off; uniform float width; varying float edge;
      void main() { edge = off.z; gl_Position = projectionMatrix * viewMatrix * vec4(position.x + off.x * width, .5, position.z + off.y * width, 1.); }`,
    fragmentShader: `uniform vec3 color; varying float edge;
      void main() { gl_FragColor = vec4(edge > .5 ? vec3(1.) : color, 1.);
        #include <colorspace_fragment>
      }`,
    depthTest: false, depthWrite: false, transparent: true, side: THREE.DoubleSide,
  }));

  constructor() {
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 60;
  }

  set(pts: number[] | null): void {
    this.mesh.visible = !!pts;
    if (!pts) return;
    const pos: number[] = [], off: number[] = [];
    const v = (x: number, y: number, ox: number, oy: number, rim: number) => { pos.push(x, 0, -y); off.push(ox, -oy, rim); };
    for (const [half, rim] of [[0.9, 1], [0.5, 0]]) { // önce beyaz kenar, üstüne turuncu
      for (let k = 0; k < pts.length; k += 2) {
        const x = pts[k], y = pts[k + 1];
        for (let a = 0; a < 10; a++) {
          const t = (a * Math.PI) / 5, u = t + Math.PI / 5;
          v(x, y, 0, 0, rim); v(x, y, half * Math.cos(t), half * Math.sin(t), rim); v(x, y, half * Math.cos(u), half * Math.sin(u), rim);
        }
        if (k + 3 >= pts.length) continue;
        const X = pts[k + 2], Y = pts[k + 3], L = Math.hypot(X - x, Y - y);
        if (!L) continue;
        const nx = (-(Y - y) / L) * half, ny = ((X - x) / L) * half;
        v(x, y, nx, ny, rim); v(X, Y, nx, ny, rim); v(X, Y, -nx, -ny, rim);
        v(x, y, nx, ny, rim); v(X, Y, -nx, -ny, rim); v(x, y, -nx, -ny, rim);
      }
    }
    this.mesh.geometry.dispose();
    const g = this.mesh.geometry = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('off', new THREE.Float32BufferAttribute(off, 3));
  }

  scaleTo(distance: number): void { (this.mesh.material as THREE.ShaderMaterial).uniforms.width.value = Math.max(5, distance * 0.0055); }
}
