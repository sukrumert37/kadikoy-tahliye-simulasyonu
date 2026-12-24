/** tools/build_data.py çıktısı. Bütün koordinatlar desimetre: x doğu, y kuzey. */
export interface MapData {
  meta: { place: string; date: string; bounds: number[]; buildings: number; buildingsWithLevels: number };
  names: string[];
  nodes: number[];
  /** [başlangıç düğümü, bitiş düğümü, sınıf 0-7, genişlik, ad indeksi, noktalar] */
  edges: [number, number, number, number, number, number[]][];
  /** [yükseklik, kat × 10, konut mu, dış çizgi, avlular] */
  buildings: [number, number, number, number[], number[][]][];
  land: number[][];
  /** [0 park, 1 spor sahası; noktalar] */
  greens: [number, number[]][];
  water: number[][];
  plazas: number[][];
  areas: AreaData[];
  places: [string, number, number][];
}

export interface AreaData {
  name: string;
  kind: string;
  m2: number;
  coastal: boolean;
  c: number[];
  /** Alana giriş sayılan yol düğümleri */
  src: number[];
  poly: number[];
}

/** Metre cinsinden, yola dökülmüş enkaz. */
export interface Debris { x: number; y: number; r: number }

/** Yol parçası numarası → parçanın kapalı kısımları [baş, son] (metre, sıralı, çakışmasız). */
export type Blocks = Map<number, [number, number][]>;
