import * as THREE from 'three';
import { MapControls } from 'three/addons/controls/MapControls.js';
import type { Graph } from '../sim/graph';
import type { MapData } from '../sim/types';
import { buildingMesh, flatPolygons, roadRibbons, skirts } from './geometry';

const SEA_LEVEL = -4, BASE = -34;
const AREA_OPEN = '#2fa866', AREA_CLOSED = '#b98d94';

/** Kadıköy maketi: deniz, kara, yollar, binalar ve kamera. */
export class CityScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(38, 1, 10, 9000);
  readonly controls: MapControls;
  private readonly buildings: THREE.Mesh;
  private readonly areaMats: THREE.MeshBasicMaterial[];
  private readonly ray = new THREE.Raycaster();
  private readonly ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly half: [number, number];

  constructor(canvas: HTMLCanvasElement, map: MapData, graph: Graph) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.scene.background = new THREE.Color('#0f4553');
    const [x0, y0, x1, y1] = map.meta.bounds.map((v) => v / 10);
    this.half = [(x1 - x0) / 2, (y1 - y0) / 2];
    const frame = [x0, y0, x1, y0, x1, y1, x0, y1].map((v) => v * 10);

    const solid = (g: THREE.BufferGeometry, color: string) => {
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }));
      this.scene.add(m);
      return m;
    };
    solid(flatPolygons([frame], SEA_LEVEL), '#2b8a9c').renderOrder = 0;
    solid(skirts([frame], SEA_LEVEL, BASE), '#1c6b7b').renderOrder = 0;
    solid(skirts(map.land, 0, BASE - 0.5), '#98a59f').renderOrder = 1;
    solid(flatPolygons(map.land), '#ccd5cf').renderOrder = 2;

    // Zemin katmanları aynı düzlemdedir: derinlik yerine çizim sırası kullanılır, titreşim olmaz.
    let order = 3;
    const layer = (g: THREE.BufferGeometry, color: string) => {
      const mat = new THREE.MeshBasicMaterial({ color, depthTest: false, depthWrite: false, side: THREE.DoubleSide });
      const m = new THREE.Mesh(g, mat);
      m.renderOrder = order++;
      this.scene.add(m);
      return mat;
    };
    layer(flatPolygons(map.greens.filter((g) => g[0] === 0).map((g) => g[1])), '#a9c79b');
    this.areaMats = map.areas.map((a) => layer(flatPolygons([a.poly]), AREA_OPEN));
    layer(flatPolygons(map.greens.filter((g) => g[0] === 1).map((g) => g[1])), '#86b488');
    layer(flatPolygons(map.water), '#2b8a9c');
    layer(flatPolygons(map.plazas), '#e4e8e4');
    layer(roadRibbons(graph.edges.filter((e) => e.cls >= 5)), '#e4e8e4');
    layer(roadRibbons(graph.edges.filter((e) => e.cls === 3 || e.cls === 4)), '#eef0ec');
    layer(roadRibbons(graph.edges.filter((e) => e.cls < 3)), '#fbf6e4');

    const shade = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, y1 - y0).rotateX(-Math.PI / 2),
      new THREE.ShadowMaterial({ color: '#23434a', opacity: 0.3, depthTest: false, depthWrite: false }));
    shade.receiveShadow = true;
    shade.renderOrder = order++;
    this.scene.add(shade);

    this.buildings = new THREE.Mesh(buildingMesh(map), new THREE.MeshLambertMaterial({ vertexColors: true }));
    this.buildings.castShadow = this.buildings.receiveShadow = true;
    this.buildings.renderOrder = order;
    this.scene.add(this.buildings);

    const sun = new THREE.DirectionalLight('#fff3df', 2.5);
    sun.position.set(-800, 1900, 700);
    sun.castShadow = true;
    Object.assign(sun.shadow.camera, { left: -1450, right: 1450, top: 1250, bottom: -1250, near: 100, far: 3800 });
    sun.shadow.mapSize.setScalar(4096);
    sun.shadow.normalBias = 1.2;
    sun.shadow.radius = 1.3;
    this.scene.add(sun, new THREE.HemisphereLight('#e6f2f5', '#8fa3a0', 1.7));
    // Güneş ve binalar kıpırdamaz: gölge bir kez hesaplanır.
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;

    this.controls = new MapControls(this.camera, canvas);
    Object.assign(this.controls, { enableDamping: true, dampingFactor: 0.12, minDistance: 120, maxDistance: 5200, maxPolarAngle: 1.25, zoomToCursor: true });
  }

  resize(w: number, h: number): void {
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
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

  setAreas(closed: Set<number>): void {
    this.areaMats.forEach((m, i) => m.color.set(closed.has(i) ? AREA_CLOSED : AREA_OPEN));
  }

  /** Ekran noktasının haritadaki karşılığı (m); makete denk gelmiyorsa null. */
  pick(nx: number, ny: number): [number, number] | null {
    this.ray.setFromCamera(new THREE.Vector2(nx, ny), this.camera);
    const p = this.ray.intersectObject(this.buildings)[0]?.point ?? this.ray.ray.intersectPlane(this.ground, new THREE.Vector3());
    return p && Math.abs(p.x) < this.half[0] + 20 && Math.abs(p.z) < this.half[1] + 20 ? [p.x, -p.z] : null;
  }

  /** Haritadaki noktanın ekrandaki yeri: [x, y, kameraya uzaklık], 0..1 aralığında. */
  project(x: number, y: number, h: number): [number, number, number] {
    const v = new THREE.Vector3(x, h, -y);
    const d = v.distanceTo(this.camera.position);
    v.project(this.camera);
    return [(v.x + 1) / 2, (1 - v.y) / 2, v.z > 1 ? Infinity : d];
  }

  get distance(): number { return this.camera.position.distanceTo(this.controls.target); }

  render(): void {
    const t = this.controls.target;
    t.set(THREE.MathUtils.clamp(t.x, -this.half[0], this.half[0]), 0, THREE.MathUtils.clamp(t.z, -this.half[1], this.half[1]));
    this.renderer.render(this.scene, this.camera);
  }
}
