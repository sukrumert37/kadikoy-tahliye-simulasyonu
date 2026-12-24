import * as THREE from 'three';
import { Phase, type Simulation } from '../sim/simulation';

/** Haritadaki durum renkleri: binada, yolda, mahsur, alanda. Beyaz zeminde renk körlüğü sınamasından geçti. */
export const PHASE_COLORS = ['#4d5a63', '#f05a00', '#6d2fd8', '#00703c'];

const vertex = /* glsl */ `
  attribute vec3 tint;
  attribute float big;
  uniform float scale, minPx, maxPx;
  varying vec3 vTint;
  varying float vPx;
  void main() {
    vTint = tint;
    vec4 mv = modelViewMatrix * vec4(position + vec3(0., 2.5, 0.), 1.);
    gl_PointSize = clamp(5. * scale / -mv.z, minPx, maxPx) * big;
    vPx = gl_PointSize;
    gl_Position = projectionMatrix * mv;
  }`;
// Uzaktan nokta, yaklaşınca toplanma alanı tabelasındaki insan figürü.
const fragment = /* glsl */ `
  uniform float alpha;
  varying vec3 vTint;
  varying float vPx;
  float box(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; }
  void main() {
    vec2 p = gl_PointCoord * 2. - 1.;
    float dotD = length(p) - .72;
    float man = min(length(p - vec2(0., -.62)) - .2, min(box(p - vec2(0., .02), vec2(.3, .38), .14), box(p - vec2(0., .5), vec2(.18, .4), .08)));
    float d = mix(dotD, man, smoothstep(16., 24., vPx));
    float aa = 2. / vPx;
    float edge = 1. - smoothstep(.16 - aa, .16 + aa, d);
    if (edge < .02) discard;
    vec3 c = mix(vec3(1.), vTint, 1. - smoothstep(-aa, aa, d));
    gl_FragColor = vec4(c, edge * alpha);
    #include <colorspace_fragment>
  }`;

export class People {
  readonly group = new THREE.Group();
  private readonly geo = new THREE.BufferGeometry();
  private readonly uniforms = { scale: { value: 1 }, minPx: { value: 7 }, maxPx: { value: 60 } };
  private readonly colors = PHASE_COLORS.map((c) => new THREE.Color(c));
  private readonly p = [0, 0];

  constructor(size: number) {
    const attr = (n: number) => new THREE.BufferAttribute(new Float32Array(size * n), n).setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('position', attr(3));
    this.geo.setAttribute('tint', attr(3));
    this.geo.setAttribute('big', attr(1));
    // İlk geçiş bina arkasında kalanları soluk gösterir, ikincisi görünenleri tam çizer.
    for (const [alpha, depthTest] of [[0.38, false], [1, true]] as const) {
      const m = new THREE.ShaderMaterial({
        vertexShader: vertex, fragmentShader: fragment, transparent: true, depthWrite: false, depthTest,
        uniforms: { ...this.uniforms, alpha: { value: alpha } },
      });
      const pts = new THREE.Points(this.geo, m);
      pts.frustumCulled = false;
      pts.renderOrder = depthTest ? 52 : 51;
      this.group.add(pts);
    }
  }

  resize(heightPx: number, fov: number, dpr: number): void {
    this.uniforms.scale.value = heightPx / (2 * Math.tan((fov * Math.PI) / 360));
    this.uniforms.minPx.value = 7 * dpr;
    this.uniforms.maxPx.value = 60 * dpr;
  }

  update(sim: Simulation): void {
    const { position, tint, big } = this.geo.attributes as Record<string, THREE.BufferAttribute>;
    for (let i = 0; i < sim.size; i++) {
      sim.position(i, this.p);
      position.setXYZ(i, this.p[0], 0, -this.p[1]);
      const ph = sim.phase(i), c = this.colors[ph];
      tint.setXYZ(i, c.r, c.g, c.b);
      big.setX(i, ph === Phase.Trapped ? 1.35 : 1);
    }
    position.needsUpdate = tint.needsUpdate = big.needsUpdate = true;
  }
}
