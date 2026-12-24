import * as THREE from 'three';
import { MapControls } from 'three/addons/controls/MapControls.js';
import type { Graph } from '../sim/graph';
import { rng } from '../sim/random';
import type { Simulation } from '../sim/simulation';
import type { Debris, MapData } from '../sim/types';
import { buildingGeometry, buildingMaterial } from './buildings';
import { DebrisLayer } from './debris';
import { dashes, flatPolygons, photoUV, ribbons, roadRibbons, skirts, zebras } from './geometry';
import { People } from './people';
import { RouteLine } from './route';
import { streetLabels, type StreetLabel } from './streets';
import type { Look, MapView } from './view';

const SEA_LEVEL = -4, BASE = -34, FOV = 38;
const AREA_OPEN = '#2fa866', AREA_CLOSED = '#b98d94';

export interface SceneOptions { photo: string; people: number; onLost: () => void; onSlow: () => void }

/** Kadıköy maketi: deniz, kara, yollar, binalar, ağaçlar ve kamera. WebGL 2 ister; yoksa kurucu hata verir. */
export class CityScene implements MapView {
  readonly canvas = document.createElement('canvas');
  readonly controls: MapControls;
  readonly camera = new THREE.PerspectiveCamera(FOV, 1, 10, 9000);
  /** Kare süresine bakıp kaliteyi düşürsün mü (sınamalarda kapatılır). */
  adaptive = true;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly buildings: THREE.Mesh;
  private readonly look: { value: number };
  private readonly people: People;
  private readonly piles = new DebrisLayer();
  private readonly route = new RouteLine();
  private readonly areaMats: THREE.MeshBasicMaterial[] = [];
  /** Yalnızca maket görünümünde çizilen zemin katmanları */
  private readonly drawnGround: THREE.Object3D[] = [];
  private readonly roadsOnPhoto: THREE.MeshBasicMaterial[] = [];
  private readonly ground: { mesh: THREE.Mesh; maket: THREE.Material; uydu: THREE.Material }[] = [];
  private readonly trees: THREE.InstancedMesh;
  private readonly names: { mesh: THREE.Mesh; paint: (look: Look) => void };
  private readonly ray = new THREE.Raycaster();
  private readonly plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly half: [number, number];
  private dirty = true;
  private w = 1; private h = 1;
  private lastDraw = 0; private slow = 0; private level = 0;

  constructor(map: MapData, graph: Graph, private readonly opts: SceneOptions) {
    const small = Math.min(screen.width, screen.height) < 700 || ((navigator as { deviceMemory?: number }).deviceMemory ?? 8) <= 4;
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); opts.onLost(); });
    this.scene.background = new THREE.Color('#0f4553');
    const bounds = map.meta.bounds.map((v) => v / 10), [x0, y0, x1, y1] = bounds;
    this.half = [(x1 - x0) / 2, (y1 - y0) / 2];
    const frame = [x0, y0, x1, y0, x1, y1, x0, y1].map((v) => v * 10);

    const texture = new THREE.TextureLoader().load(opts.photo, () => { this.dirty = true; });
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    const photoMat = new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide });
    const solid = (g: THREE.BufferGeometry, color: string, order: number, photo = false) => {
      const maket = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(photo ? photoUV(g, bounds) : g, maket);
      mesh.renderOrder = order;
      if (photo) this.ground.push({ mesh, maket, uydu: photoMat });
      this.scene.add(mesh);
    };
    solid(flatPolygons([frame], SEA_LEVEL), '#2b8a9c', 0, true);
    solid(skirts([frame], SEA_LEVEL, BASE), '#1c6b7b', 0);
    solid(skirts(map.land, 0, BASE - 0.5), '#98a59f', 1);
    solid(flatPolygons(map.land), '#d3dad4', 2, true);

    // Zemin katmanları aynı düzlemdedir: derinlik yerine çizim sırası kullanılır, titreşim olmaz.
    let order = 3;
    const layer = (g: THREE.BufferGeometry, color: string, both = false) => {
      const mat = new THREE.MeshBasicMaterial({ color, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide });
      const m = new THREE.Mesh(g, mat);
      m.renderOrder = order++;
      this.scene.add(m);
      if (!both) this.drawnGround.push(m);
      return mat;
    };
    const roads = (f: (c: number) => boolean) => graph.edges.filter((e) => f(e.cls));
    layer(flatPolygons(map.greens.filter((g) => g[0] === 0).map((g) => g[1])), '#b4cfa6');
    for (const a of map.areas) this.areaMats.push(layer(flatPolygons([a.poly]), AREA_OPEN, true));
    layer(flatPolygons(map.greens.filter((g) => g[0] === 1).map((g) => g[1])), '#86b488');
    layer(flatPolygons(map.water), '#2b8a9c');
    layer(ribbons(map.rails, 4.4), '#b3aca2');
    layer(ribbons(map.rails, 0.45, 0.8), '#6f7674');
    layer(ribbons(map.rails, 0.45, -0.8), '#6f7674');
    layer(roadRibbons(roads((c) => c <= 4), 3.6), '#eceee8'); // kaldırım
    layer(flatPolygons(map.plazas), '#eceee8');
    layer(roadRibbons(roads((c) => c >= 5)), '#eceee8');
    this.roadsOnPhoto.push(layer(roadRibbons(roads((c) => c === 3 || c === 4)), '#bcc7c6', true));
    this.roadsOnPhoto.push(layer(roadRibbons(roads((c) => c < 3)), '#a9b6b6', true));
    layer(dashes(roads((c) => c < 3), 9, 3.2, 0.32), '#ffffff');
    layer(zebras(map.crossings), '#ffffff');
    this.names = this.streetNames(streetLabels(map, graph, small ? 60 : 120), order++);

    const shade = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, y1 - y0).rotateX(-Math.PI / 2),
      new THREE.ShadowMaterial({ color: '#23434a', opacity: 0.32, depthTest: false, depthWrite: false }));
    shade.receiveShadow = true;
    shade.renderOrder = order++;
    this.scene.add(shade);

    const { material, look } = buildingMaterial();
    this.look = look;
    this.buildings = new THREE.Mesh(buildingGeometry(map), material);
    this.buildings.castShadow = this.buildings.receiveShadow = true;
    this.buildings.renderOrder = order;
    this.trees = this.plant(map.trees, small ? 2 : 1);
    this.trees.renderOrder = order;
    this.scene.add(this.buildings, this.trees);

    const sun = new THREE.DirectionalLight('#fff3df', 2.5);
    sun.position.set(-800, 1900, 700);
    sun.castShadow = true;
    Object.assign(sun.shadow.camera, { left: -1450, right: 1450, top: 1250, bottom: -1250, near: 100, far: 3800 });
    sun.shadow.mapSize.setScalar(Math.min(small ? 2048 : 4096, this.renderer.capabilities.maxTextureSize));
    sun.shadow.normalBias = small ? 2 : 1.2;
    sun.shadow.radius = 1.3;
    this.scene.add(sun, new THREE.HemisphereLight('#e6f2f5', '#8fa3a0', 1.7));
    // Güneş ve binalar kıpırdamaz: gölge bir kez hesaplanır.
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;

    this.people = new People(opts.people);
    this.scene.add(this.people.group, this.piles.group, this.route.mesh);
    this.controls = new MapControls(this.camera, this.canvas);
    Object.assign(this.controls, { enableDamping: true, dampingFactor: 0.12, minDistance: 90, maxDistance: 5200, maxPolarAngle: 1.25, zoomToCursor: true });
    this.controls.addEventListener('change', () => { this.dirty = true; });
  }

  private plant(trees: number[], every: number): THREE.InstancedMesh {
    const n = Math.floor(trees.length / 2 / every), r = rng(5);
    const mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshLambertMaterial({ flatShading: true }), n);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const s = 2 + r() * 1.9, k = i * every * 2, tone = 0.82 + r() * 0.3;
      m.compose(new THREE.Vector3(trees[k] / 10, s * 1.35, -trees[k + 1] / 10), q.setFromAxisAngle(up, r() * 6), new THREE.Vector3(s, s * 1.3, s));
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, c.setRGB(tone, tone, tone * 0.96));
    }
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    return mesh;
  }

  /** Bütün sokak adları tek dokuda; her ad yolun üstüne yatırılmış bir dörtgendir. */
  private streetNames(list: StreetLabel[], order: number) {
    const cols = 4, rows = Math.ceil(list.length / cols), CW = 512, RH = 34;
    const atlas = document.createElement('canvas');
    atlas.width = CW * cols; atlas.height = RH * Math.max(1, rows);
    const c = atlas.getContext('2d')!, texture = new THREE.CanvasTexture(atlas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    const pos: number[] = [], uv: number[] = [];
    list.forEach((l, i) => {
      const w = (l.size * CW) / RH / 2, h = l.size / 2, cs = Math.cos(l.angle), sn = Math.sin(l.angle);
      const u0 = (i % cols) / cols, v1 = 1 - Math.floor(i / cols) / rows;
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) {
        pos.push(l.x + a * w * cs - b * h * sn, 0, -(l.y + a * w * sn + b * h * cs));
        uv.push(u0 + (a > 0 ? 1 : 0) / cols, v1 - (b > 0 ? 0 : 1) / rows);
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide }));
    mesh.renderOrder = order;
    this.scene.add(mesh);
    const paint = (look: Look) => {
      c.clearRect(0, 0, atlas.width, atlas.height);
      c.font = '600 25px Overpass, "Segoe UI", system-ui, sans-serif';
      c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineWidth = 5; c.lineJoin = 'round';
      c.strokeStyle = 'rgba(0,0,0,.6)';
      c.fillStyle = look === 'uydu' ? '#ffffff' : '#263c43';
      list.forEach((l, i) => {
        const x = ((i % cols) + 0.5) * CW, y = (Math.floor(i / cols) + 0.54) * RH;
        if (look === 'uydu') c.strokeText(l.text, x, y, CW - 8);
        c.fillText(l.text, x, y, CW - 8);
      });
      texture.needsUpdate = true;
      this.dirty = true;
    };
    return { mesh, paint };
  }

  setLook(look: Look): void {
    const photo = look === 'uydu';
    this.look.value = photo ? 1 : 0;
    for (const g of this.ground) g.mesh.material = photo ? g.uydu : g.maket;
    for (const o of this.drawnGround) o.visible = !photo;
    for (const m of this.roadsOnPhoto) m.opacity = photo ? 0.3 : 1;
    for (const m of this.areaMats) m.opacity = photo ? 0.5 : 1;
    (this.trees.material as THREE.MeshLambertMaterial).color.set(photo ? '#54713f' : '#93ba86');
    this.names.paint(look);
  }

  setClosures(debris: Debris[], closed: Set<number>): void {
    this.piles.update(debris);
    this.areaMats.forEach((m, i) => m.color.set(closed.has(i) ? AREA_CLOSED : AREA_OPEN));
    this.dirty = true;
  }

  setPeople(sim: Simulation | null): void {
    this.people.group.visible = !!sim;
    if (sim) this.people.update(sim);
    this.dirty = true;
  }

  setRoute(pts: number[] | null): void { this.route.set(pts); this.dirty = true; }

  show(pts: number[]): void {
    const box = new THREE.Box3();
    for (let k = 0; k < pts.length; k += 2) box.expandByPoint(new THREE.Vector3(pts[k], 0, -pts[k + 1]));
    const { target } = this.controls, away = this.camera.position.clone().sub(target).normalize();
    away.y = Math.max(away.y, 0.8);
    away.normalize();
    box.getCenter(target);
    for (let d = 420; d < 5200; d += 40) {
      this.camera.position.copy(away).multiplyScalar(d).add(target);
      this.controls.update();
      this.camera.updateMatrixWorld();
      let fits = true;
      for (let k = 0; k < pts.length; k += 2) {
        const [x, y] = this.project(pts[k], pts[k + 1], 0);
        if (x < 0.14 || x > 0.86 || y < 0.16 || y > 0.86) fits = false;
      }
      if (fits) break;
    }
  }

  resize(w: number, h: number): void {
    this.w = w; this.h = h;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.people.resize(this.canvas.height, FOV, this.renderer.getPixelRatio());
    this.dirty = true;
  }

  /** Bütün maketi kadraja alan başlangıç görünümü. */
  home(): void {
    this.controls.target.set(0, 0, 90);
    const [w, h] = this.half, wide = this.camera.aspect > 1;
    const fits = () => [[-w, -h], [w, -h], [w, h], [-w, h]].every(([x, y]) => {
      const [px, py] = this.project(x, y, 0);
      return px > -0.02 && px < 1.02 && py > 0.02 && py < (wide ? 0.98 : 0.9);
    });
    for (let d = 1400; d < 5200; d += 60) {
      this.camera.position.set(-0.2, 0.86, 0.6).normalize().multiplyScalar(d).add(this.controls.target);
      this.controls.update();
      this.camera.updateMatrixWorld();
      if (fits()) break;
    }
  }

  zoom(f: number): void { this.camera.position.sub(this.controls.target).multiplyScalar(f).add(this.controls.target); }

  turn(rad: number): void {
    this.camera.position.sub(this.controls.target).applyAxisAngle(new THREE.Vector3(0, 1, 0), rad).add(this.controls.target);
  }

  pick(x: number, y: number): [number, number] | null {
    this.ray.setFromCamera(new THREE.Vector2(x * 2 - 1, 1 - y * 2), this.camera);
    const p = this.ray.intersectObject(this.buildings)[0]?.point ?? this.ray.ray.intersectPlane(this.plane, new THREE.Vector3());
    return p && Math.abs(p.x) < this.half[0] + 20 && Math.abs(p.z) < this.half[1] + 20 ? [p.x, -p.z] : null;
  }

  project(x: number, y: number, h: number): [number, number, number] {
    const v = new THREE.Vector3(x, h, -y), d = v.distanceTo(this.camera.position);
    v.project(this.camera);
    return [(v.x + 1) / 2, (1 - v.y) / 2, v.z > 1 ? Infinity : d];
  }

  frame(now: number): boolean {
    this.controls.update(); // kamera kıpırdadıysa 'change' olayı gelir
    if (!this.dirty) { this.lastDraw = 0; return false; }
    this.dirty = false;
    const t = this.controls.target, [hx, hz] = this.half;
    t.set(Math.min(hx, Math.max(-hx, t.x)), 0, Math.min(hz, Math.max(-hz, t.z)));
    this.piles.scaleTo(this.camera.position.distanceTo(t));
    this.route.scaleTo(this.camera.position.distanceTo(t));
    this.renderer.render(this.scene, this.camera);
    if (this.lastDraw) this.watch(now - this.lastDraw);
    this.lastDraw = now;
    return true;
  }

  /** Üst üste yavaş karelerde sırayla çözünürlüğü düşürür, ağaçları kaldırır, sonra 2B haritayı önerir. */
  private watch(ms: number): void {
    this.slow = ms > 55 ? this.slow + 1 : Math.max(0, this.slow - 2);
    if (this.slow < 25 || !this.adaptive || this.level > 2) return;
    this.slow = 0;
    if (++this.level === 3) { this.opts.onSlow(); return; }
    this.renderer.setPixelRatio(this.level === 1 ? Math.min(devicePixelRatio, 1.25) : 1);
    if (this.level === 2) this.trees.visible = false;
    this.resize(this.w, this.h);
  }

  dispose(): void {
    this.controls.dispose();
    this.scene.traverse((o) => { if (o instanceof THREE.Mesh || o instanceof THREE.Points) { o.geometry.dispose(); ([] as THREE.Material[]).concat(o.material).forEach((m) => m.dispose()); } });
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.canvas.remove();
  }
}
