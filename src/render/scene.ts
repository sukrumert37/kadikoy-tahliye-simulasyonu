import * as THREE from 'three';
import { MapControls } from 'three/addons/controls/MapControls.js';
import type { Edge, Graph } from '../sim/graph';
import { rng } from '../sim/random';
import type { Simulation } from '../sim/simulation';
import type { Debris, MapData } from '../sim/types';
import { buildingMaterial, buildingTiles } from './buildings';
import { DebrisLayer } from './debris';
import { dashes, edgeRibbons, flatPolygons, flatRegions, photoUV, ribbons, roadRibbons, skirts, zebras } from './geometry';
import { People } from './people';
import { RouteLine } from './route';
import { streetLabels, type StreetLabel } from './streets';
import { BORDER_COLOR, headroom, LOW_COLOR, sharpness, type Look, type MapView } from './view';

// Saydam malzemeler üç boyutlu nesnelerden sonra çizilir ve binaların üstüne taşardı. Zemin katmanları bu yüzden
// "saydam" işaretlenmez; karışım elle açılır, sıraları `renderOrder` ile binalardan öncedir.
const ON_GROUND = { transparent: false, blending: THREE.CustomBlending, depthTest: false, depthWrite: false } as const;

const SEA_LEVEL = -4, BASE = -34, FOV = 38;
const AREA_OPEN = '#2fa866', AREA_CLOSED = '#b98d94';

export interface SceneOptions { people: number; onLost: () => void; onSlow: () => void }

/** Kadıköy maketi: deniz, kara, yollar, binalar, ağaçlar ve kamera. WebGL 2 ister; yoksa kurucu hata verir. */
export class CityScene implements MapView {
  readonly canvas = document.createElement('canvas');
  readonly controls: MapControls;
  readonly camera = new THREE.PerspectiveCamera(FOV, 1, 12, 15000);
  /** Kare süresine bakıp kaliteyi düşürsün mü (sınamalarda kapatılır). */
  adaptive = true;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly buildings: THREE.Mesh[];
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
  private readonly low: THREE.Object3D[] = [];
  private readonly edges: Edge[];
  private painted: { mesh: THREE.Mesh; owner: number[]; whole: boolean } | null = null;
  private readonly photo = new THREE.Texture();
  private readonly names: { mesh: THREE.Mesh; paint: (look: Look) => void };
  private readonly ray = new THREE.Raycaster();
  private readonly plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly half: [number, number];
  private dirty = true;
  private w = 1; private h = 1;
  private lastDraw = 0; private slow = 0; private level = 0;
  /** Hareket ederken ve dururken ekran noktası başına piksel */
  private moving = 1; private still = 1;
  private crisp = false; private restAt = 0;
  private checked = false;
  private readonly budget: number;

  constructor(map: MapData, graph: Graph, private readonly opts: SceneOptions) {
    const small = Math.min(screen.width, screen.height) < 700 || ((navigator as { deviceMemory?: number }).deviceMemory ?? 8) <= 4;
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, stencil: true, powerPreference: 'high-performance' });
    this.renderer.debug.checkShaderErrors = false; // sonucu sormak ekran kartını bekletir, açılışı uzatır
    this.budget = small ? 3e6 : 9e6;
    this.edges = graph.edges;
    this.canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.fail(); });
    this.scene.background = new THREE.Color('#0f4553');
    const bounds = map.meta.bounds.map((v) => v / 10), [x0, y0, x1, y1] = bounds;
    this.half = [(x1 - x0) / 2, (y1 - y0) / 2];
    const frame = [x0, y0, x1, y0, x1, y1, x0, y1].map((v) => v * 10);

    const texture = this.photo;
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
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
    const layer = (g: THREE.BufferGeometry, color: string, both = false, group?: THREE.Object3D[]) => {
      const mat = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, ...ON_GROUND });
      const m = new THREE.Mesh(g, mat);
      m.renderOrder = order++;
      this.scene.add(m);
      if (!both) this.drawnGround.push(m);
      if (group) { group.push(m); m.visible = false; }
      return mat;
    };
    const roads = (f: (c: number) => boolean) => graph.edges.filter((e) => f(e.cls));
    layer(flatPolygons(map.greens.filter((g) => g[0] === 0).map((g) => g[1])), '#b4cfa6');
    for (const a of map.areas) this.areaMats.push(layer(flatPolygons(a.polys), AREA_OPEN, true));
    layer(flatPolygons(map.greens.filter((g) => g[0] === 1).map((g) => g[1])), '#86b488');
    layer(flatPolygons(map.water), '#2b8a9c');
    const low = layer(flatRegions(map.low), LOW_COLOR, true, this.low), shore = map.low.reduce<number[][]>((a, r) => a.concat(r), []).map((q) => q.concat(q.slice(0, 2)));
    low.opacity = 0.42;
    layer(ribbons(shore, 5), LOW_COLOR, true, this.low);
    layer(ribbons(map.rails, 4.4), '#b3aca2');
    layer(ribbons(map.rails, 0.45, 0.8), '#6f7674');
    layer(ribbons(map.rails, 0.45, -0.8), '#6f7674');
    layer(roadRibbons(roads((c) => c <= 4), 3.6), '#eceee8'); // kaldırım
    layer(flatPolygons(map.plazas), '#eceee8');
    layer(roadRibbons(roads((c) => c >= 5)), '#eceee8');
    this.roadsOnPhoto.push(layer(roadRibbons(roads((c) => c === 3 || c === 4)), '#bcc7c6', true));
    this.roadsOnPhoto.push(layer(roadRibbons(roads((c) => c < 3)), '#a9b6b6', true));
    for (const m of this.roadsOnPhoto) Object.assign(m, { stencilRef: 1, stencilFunc: THREE.NotEqualStencilFunc, stencilZPass: THREE.ReplaceStencilOp });
    layer(dashes(roads((c) => c < 3), 9, 3.2, 0.32), '#ffffff');
    layer(zebras(map.crossings), '#ffffff');

    layer(ribbons(map.border, 7), BORDER_COLOR, true);

    const shade = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, y1 - y0).rotateX(-Math.PI / 2),
      new THREE.ShadowMaterial({ color: '#23434a', opacity: 0.32, ...ON_GROUND }));
    shade.receiveShadow = true;
    shade.renderOrder = order++;
    this.scene.add(shade);
    this.names = this.streetNames(streetLabels(map, graph, small ? 100 : 200), order++, small ? 40 : 48);

    const { material, look } = buildingMaterial();
    this.look = look;
    this.buildings = buildingTiles(map).map((g) => {
      const mesh = new THREE.Mesh(g, material);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.renderOrder = order;
      return mesh;
    });
    this.trees = this.plant(map.trees, small ? 2 : 1);
    this.trees.renderOrder = order;
    this.scene.add(...this.buildings, this.trees);

    const sun = new THREE.DirectionalLight('#fff3df', 2.5);
    sun.position.set(-800, 1900, 700).multiplyScalar(1.6);
    sun.castShadow = true;
    // Gölge resmi haritaya tam otursun: boşa giden her piksel gölgeyi bulanıklaştırır.
    const eye = new THREE.Matrix4().lookAt(sun.position, new THREE.Vector3(), new THREE.Vector3(0, 1, 0)).setPosition(sun.position).invert(), fit = new THREE.Box3();
    for (const [x, z] of [[x0, -y0], [x1, -y0], [x1, -y1], [x0, -y1]]) for (const y of [0, 90]) fit.expandByPoint(new THREE.Vector3(x, y, z).applyMatrix4(eye));
    Object.assign(sun.shadow.camera, { left: fit.min.x, right: fit.max.x, top: fit.max.y, bottom: fit.min.y, near: -fit.max.z - 20, far: -fit.min.z + 20 });
    const memory = (navigator as { deviceMemory?: number }).deviceMemory ?? 4;
    sun.shadow.mapSize.setScalar(Math.min(small ? (memory <= 2 ? 2048 : 3072) : 4096, this.renderer.capabilities.maxTextureSize));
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
    Object.assign(this.controls, { enableDamping: true, dampingFactor: 0.12, minDistance: 90, maxDistance: 9000, maxPolarAngle: 1.25, zoomToCursor: true });
    this.controls.addEventListener('change', () => { this.dirty = true; });
  }

  private failed = false;
  /** 3B sürdürülemiyor: bir kez haber verir. Ekran bilerek kapatıldıysa sessiz kalır. */
  private fail(): void {
    if (this.failed) return;
    this.failed = true;
    this.opts.onLost();
  }

  /** Eski bir ekran kartı çizim programını derleyemediyse harita boş kalır; o zaman 2B'ye geçilir. */
  private checkPrograms(): void {
    const gl = this.renderer.getContext();
    if (this.failed || gl.isContextLost()) return;
    for (const p of this.renderer.info.programs || []) if (!gl.getProgramParameter((p as unknown as { program: WebGLProgram }).program, gl.LINK_STATUS)) { this.fail(); return; }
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

  /** Bütün sokak adları tek dokuda; her ad yolun üstüne yatırılmış bir dörtgendir. `px`: harf yüksekliği. */
  private streetNames(list: StreetLabel[], order: number, px: number) {
    const atlas = document.createElement('canvas'), c = atlas.getContext('2d')!, texture = new THREE.CanvasTexture(atlas);
    const width = 2048, row = Math.round(px * 1.4), pad = 8;
    atlas.width = width;
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide, ...ON_GROUND }));
    mesh.renderOrder = order;
    this.scene.add(mesh);
    const paint = (look: Look) => {
      const style = () => {
        c.font = `600 ${px}px Overpass, "Segoe UI", system-ui, sans-serif`;
        c.textBaseline = 'middle'; c.lineWidth = px * 0.2; c.lineJoin = 'round';
        c.strokeStyle = look === 'uydu' ? 'rgba(0,0,0,.6)' : 'rgba(255,255,255,.8)';
        c.fillStyle = look === 'uydu' ? '#ffffff' : '#1d343b';
      };
      style();
      let x = 0, line = 0;
      const spots = list.map((l) => {
        const w = Math.min(width, Math.ceil(c.measureText(l.text).width) + 2 * pad);
        if (x + w > width) { x = 0; line++; }
        x += w;
        return { x: x - w, y: line * row, w };
      });
      atlas.height = (line + 1) * row; // boyut değişince tuval temizlenir ve ayarları sıfırlanır
      style();
      const pos: number[] = [], uv: number[] = [];
      list.forEach((l, i) => {
        const s = spots[i], m = (l.size * 0.735) / px, w = (s.w * m) / 2, h = (row * m) / 2, cs = Math.cos(l.angle), sn = Math.sin(l.angle);
        c.strokeText(l.text, s.x + pad, s.y + row * 0.54);
        c.fillText(l.text, s.x + pad, s.y + row * 0.54);
        for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) {
          pos.push(l.x + a * w * cs - b * h * sn, 0, -(l.y + a * w * sn + b * h * cs));
          uv.push((s.x + (a > 0 ? s.w : 0)) / width, 1 - (s.y + (b > 0 ? 0 : row)) / atlas.height);
        }
      });
      mesh.geometry.dispose();
      mesh.geometry = new THREE.BufferGeometry();
      mesh.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      mesh.geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      texture.dispose();
      texture.needsUpdate = true;
      this.dirty = true;
    };
    return { mesh, paint };
  }

  setPhoto(img: HTMLImageElement): void {
    if (this.photo.image === img) return;
    this.photo.image = img;
    this.photo.needsUpdate = true;
    this.dirty = true;
  }

  setLook(look: Look): void {
    const photo = look === 'uydu';
    this.look.value = photo ? 1 : 0;
    for (const g of this.ground) g.mesh.material = photo ? g.uydu : g.maket;
    for (const o of this.drawnGround) o.visible = !photo;
    for (const m of this.roadsOnPhoto) {
      m.opacity = photo ? 0.3 : 1;
      m.stencilWrite = photo; // yarı saydam yollar kavşakta üst üste binip leke yapmasın: her noktaya bir kez boya
    }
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

  setLow(on: boolean): void { for (const m of this.low) m.visible = on; this.dirty = true; }

  setRoads(classes: ArrayLike<number> | null, colors: string[]): void {
    this.dirty = true;
    // Boyalı yollar bilgi katmanıdır: binaların arkasında kaybolmasın diye en son çizilir, sokak adları da üstüne.
    const names = this.names.mesh.material as THREE.MeshBasicMaterial;
    if (names.transparent !== !!classes) { names.transparent = !!classes; names.needsUpdate = true; }
    if (!classes) { if (this.painted) this.painted.mesh.visible = false; return; }
    const list = this.edges.map((_, i) => i).filter((i) => classes[i] >= 0), whole = list.length === this.edges.length;
    if (this.painted && !(whole && this.painted.whole)) {
      this.scene.remove(this.painted.mesh);
      this.painted.mesh.geometry.dispose();
      (this.painted.mesh.material as THREE.Material).dispose();
      this.painted = null;
    }
    if (!this.painted) {
      const { geometry, owner: at } = edgeRibbons(list.map((i) => this.edges[i])), owner = at.map((k) => list[k]);
      geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(owner.length * 3), 3));
      const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide }));
      this.scene.add(mesh);
      this.painted = { mesh, owner, whole };
    }
    const { mesh, owner } = this.painted, at = mesh.geometry.getAttribute('color') as THREE.BufferAttribute, rgb = colors.map((c) => new THREE.Color(c));
    owner.forEach((e, i) => { const c = rgb[classes[e]]; at.setXYZ(i, c.r, c.g, c.b); });
    at.needsUpdate = true;
    mesh.visible = true;
  }

  show(pts: number[]): void {
    const box = new THREE.Box3(), at: [number, number][] = [];
    for (let k = 0; k < pts.length; k += 2) { at.push([pts[k], pts[k + 1]]); box.expandByPoint(new THREE.Vector3(pts[k], 0, -pts[k + 1])); }
    const away = this.camera.position.clone().sub(this.controls.target).normalize(), top = headroom(this.h), bottom = 0.88;
    away.y = Math.max(away.y, 0.8);
    away.normalize();
    box.getCenter(this.controls.target);
    for (let d = 420; d < 9000; d += 40) {
      const [x0, x1, y0, y1] = this.centre(at, away, d, (top + bottom) / 2);
      if (x0 > 0.12 && x1 < 0.88 && y0 > top - 0.01 && y1 < bottom + 0.01) break;
    }
  }

  /** Kamerayı `d` uzaklığa koyar ve noktaları ekranda yatayda ortaya, dikeyde `middle` hizasına getirir; ekrandaki sınırlarını verir. */
  private centre(pts: [number, number][], from: THREE.Vector3, d: number, middle: number): [number, number, number, number] {
    const { target } = this.controls;
    let out: [number, number, number, number] = [0, 1, 0, 1];
    for (let k = 0; ; k++) {
      this.camera.position.copy(from).multiplyScalar(d).add(target);
      this.controls.update();
      this.camera.updateMatrixWorld();
      const p = pts.map(([x, y]) => this.project(x, y, 0)), xs = p.map((q) => q[0]), ys = p.map((q) => q[1]);
      out = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      if (k === 3) return out;
      // Şu an ekranın bu noktasında duran yer, yeni hedef olur
      this.ray.setFromCamera(new THREE.Vector2(out[0] + out[1] - 1, 1 - (out[2] + out[3] + 1 - 2 * middle)), this.camera);
      this.ray.ray.intersectPlane(this.plane, target);
    }
  }

  resize(w: number, h: number): void {
    this.w = w; this.h = h;
    this.still = sharpness(w, h, this.budget);
    this.moving = Math.min(this.still, [2, 1.25, 1, 1][this.level]);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.setRatio(this.moving);
    this.crisp = false;
    this.dirty = true;
  }

  private setRatio(ratio: number): void {
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(this.w, this.h, false);
    this.people.resize(this.canvas.height, FOV, ratio);
  }

  /** Bütün maketi kadraja alan ve ortalayan başlangıç görünümü. Dar ekranda harita kuzeye bakar, kare biçimi ekrana oturur. */
  home(): void {
    const { target } = this.controls, [w, h] = this.half, wide = this.camera.aspect > 1;
    const from = (wide ? new THREE.Vector3(-0.2, 0.86, 0.6) : new THREE.Vector3(0, 0.95, 0.42)).normalize();
    target.set(0, 0, 0);
    for (let d = 1400; d < 9000; d += 60) {
      const [x0, x1, y0, y1] = this.centre([[-w, -h], [w, -h], [w, h], [-w, h]], from, d, 0.5);
      if (x1 - x0 < 0.98 && y1 - y0 < (wide ? 0.95 : 0.84)) break;
    }
  }

  zoom(f: number): void { this.camera.position.sub(this.controls.target).multiplyScalar(f).add(this.controls.target); }

  where(): [number, number, number] {
    const { target } = this.controls;
    return [target.x, -target.z, this.camera.position.distanceTo(target)];
  }

  goTo([x, y, d]: [number, number, number]): void {
    const { target } = this.controls, away = this.camera.position.clone().sub(target).setLength(d);
    target.set(x, 0, -y);
    this.camera.position.copy(target).add(away);
  }

  turn(rad: number): void {
    this.camera.position.sub(this.controls.target).applyAxisAngle(new THREE.Vector3(0, 1, 0), rad).add(this.controls.target);
  }

  pick(x: number, y: number): [number, number] | null {
    this.ray.setFromCamera(new THREE.Vector2(x * 2 - 1, 1 - y * 2), this.camera);
    const p = this.ray.intersectObjects(this.buildings, false)[0]?.point ?? this.ray.ray.intersectPlane(this.plane, new THREE.Vector3());
    return p && Math.abs(p.x) < this.half[0] + 20 && Math.abs(p.z) < this.half[1] + 20 ? [p.x, -p.z] : null;
  }

  project(x: number, y: number, h: number): [number, number, number] {
    const v = new THREE.Vector3(x, h, -y), d = v.distanceTo(this.camera.position);
    v.project(this.camera);
    return [(v.x + 1) / 2, (1 - v.y) / 2, v.z > 1 ? Infinity : d];
  }

  frame(now: number): boolean {
    this.controls.update(); // kamera kıpırdadıysa 'change' olayı gelir
    if (!this.dirty) {
      this.lastDraw = 0;
      if (this.crisp || this.moving >= this.still || now < this.restAt) return false;
      this.setRatio(this.still); // harita durdu: aynı kareyi ekranın tam keskinliğinde bir kez daha çiz
      this.crisp = true;
      this.renderer.render(this.scene, this.camera);
      if (!this.checked) { this.checked = true; setTimeout(() => this.checkPrograms(), 1000); }
      return false;
    }
    if (this.crisp) { this.setRatio(this.moving); this.crisp = false; }
    this.dirty = false;
    this.restAt = now + 180;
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
    if (this.level === 2) this.trees.visible = false;
    this.resize(this.w, this.h);
  }

  dispose(): void {
    this.failed = true; // aşağıdaki bağlantı kapanışı hata sayılmasın
    this.controls.dispose();
    this.scene.traverse((o) => { if (o instanceof THREE.Mesh || o instanceof THREE.Points) { o.geometry.dispose(); ([] as THREE.Material[]).concat(o.material).forEach((m) => m.dispose()); } });
    this.photo.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.canvas.remove();
  }
}
