import type { Simulation } from '../sim/simulation';
import type { Debris } from '../sim/types';

export type Look = 'maket' | 'uydu';

/** Haritayı çizen iki yüzün ortak dili: CityScene (3B) ve FlatView (2B, eski cihazlar). Koordinatlar metre. */
export interface MapView {
  readonly canvas: HTMLCanvasElement;
  resize(w: number, h: number): void;
  home(): void;
  zoom(factor: number): void;
  /** Bakılan yer [x, y, uzaklık]; 2B ile 3B arasında geçerken aynı yerde kalınır. */
  where(): [number, number, number];
  goTo(place: [number, number, number]): void;
  turn(rad: number): void;
  setLook(look: Look): void;
  /** Uydu resmi; `uydu` görünümünden önce verilir. */
  setPhoto(img: HTMLImageElement): void;
  setClosures(debris: Debris[], closed: Set<number>): void;
  /** null: kişiler gizlenir. */
  setPeople(sim: Simulation | null): void;
  /** Her yol parçasını `colors[classes[i]]` rengine boyar, eksi sınıf boyanmaz; null: yollar kendi renginde. */
  setRoads(classes: ArrayLike<number> | null, colors: string[]): void;
  /** Alçak bölgeyi gösterir ya da gizler. */
  setLow(on: boolean): void;
  /** Evden toplanma alanına çizilecek yol [x0, y0, x1, y1, …]; null: çizgi yok. */
  setRoute(pts: number[] | null): void;
  /** Verilen noktaların hepsini kadraja alır. */
  show(pts: number[]): void;
  /** Ekran noktasının (0..1) haritadaki karşılığı; harita dışındaysa null. */
  pick(x: number, y: number): [number, number] | null;
  /** Harita noktasının ekrandaki yeri (0..1) ve bakış uzaklığı. */
  project(x: number, y: number, height: number): [number, number, number];
  /** Bir şey değiştiyse çizer; çizdiyse true döner. */
  frame(now: number): boolean;
  dispose(): void;
}

/** Kişi renkleri: binada, yolda, mahsur, alanda. Renk körlüğü sınamasından geçti. */
export const PHASE_COLORS = ['#4d5a63', '#f05a00', '#6d2fd8', '#00703c'];

export const ROUTE_COLOR = '#f05a00';
export const LOW_COLOR = '#1b62b5';
/** İlçe sınırı */
export const BORDER_COLOR = '#8a2f7a';

/** Yol kadraja alınırken üstte açıklama kutusuna ve ev etiketine kalan pay (0..1). */
export const headroom = (h: number) => Math.min(0.42, Math.max(0.24, 158 / h));

/** Ekran noktası başına piksel: ekranın kendi keskinliği, toplam `budget` pikseli aşmayacak kadar. */
export const sharpness = (w: number, h: number, budget: number) => Math.max(1, Math.min(window.devicePixelRatio || 1, 3, Math.sqrt(budget / (w * h || 1))));
