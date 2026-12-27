/** tools/build_data.py çıktısı. Bütün koordinatlar desimetre: x doğu, y kuzey. */
export interface MapData {
  /** origin: [enlem, boylam] (0,0) noktası; perDegree: [bir derece boylam, bir derece enlem] metre */
  meta: { region: string; place: string; date: string; official: string; bounds: number[]; origin: number[]; perDegree: number[]; buildings: number; buildingsWithLevels: number };
  names: string[];
  nodes: number[];
  /** [başlangıç düğümü, bitiş düğümü, sınıf 0-7, genişlik, ad indeksi, noktalar, yandaki binaların enkaz riski 0-100,
   *  işaretler: 1 köprü, tünel ya da alt geçit; 2 tekerlekli sandalyeye uygun değil; 4 kapıdan geçiyor] */
  edges: [number, number, number, number, number, number[], number, number][];
  /** [yükseklik, kat × 10, konut mu, dış çizgi, avlular, çatı (0 düz, 1 kiremit, 2 cami), uydudaki çatı rengi, duvar türleri] */
  buildings: [number, number, number, number[], number[][], number, number, string][];
  land: number[][];
  /** [0 park, 1 spor sahası; noktalar] */
  greens: [number, number[]][];
  water: number[][];
  plazas: number[][];
  /** Alçak bölge: deniz kabarırsa su basabilecek yerler; [dış çizgi, delikler…] */
  low: number[][][];
  /** Zemin yüksekliği ızgarası (m); güneybatı köşeden doğuya, sonra kuzeye */
  ground: { step: number; nx: number; z: number[] };
  areas: AreaData[];
  /** Çerçevenin hemen dışındaki resmî alanlar [ad, x, y] */
  outside: [string, number, number][];
  /** İlçe sınırı; resmî liste yalnızca bunun içini kapsar */
  district: number[][];
  /** Aynı sınırın karadaki çizgileri */
  border: number[][];
  /** Belediyenin tahliye yolu olarak işaretlediği yol parçaları */
  evac: number[];
  /** [ad, x, y, tür: 0 semt, 1 tanınan yer, 2 hastane, 3 itfaiye] */
  places: [string, number, number, number][];
  trees: number[];
  rails: number[][];
  /** [x, y, yolun açısı (derece), yol genişliği] */
  crossings: number[][];
}

export interface AreaData {
  name: string;
  /** Programın değişmeyen alan numarası (tools/alan_listesi.txt) */
  no: number;
  kind: string;
  m2: number;
  coastal: boolean;
  /** Zeminin deniz seviyesinden yüksekliği (m), uydu radarından; birkaç metre yanılabilir */
  elev: number;
  /** Alçak bölgede mi */
  low: boolean;
  /** Gitmeden bilinmesi gereken: şantiye, yapılaşma, kapalı bina… */
  note?: string;
  /** Yeri adıyla değil, eleme yoluyla bulundu: kesin değil */
  guess?: number;
  c: number[];
  /** Alana giriş sayılan yol düğümleri */
  src: number[];
  /** Alanın parçaları, en büyüğü başta */
  polys: number[][];
}

/** Metre cinsinden, yola dökülmüş enkaz. */
export interface Debris { x: number; y: number; r: number }

/** Yol parçası numarası → parçanın kapalı kısımları [baş, son] (metre, sıralı, çakışmasız). */
export type Blocks = Map<number, [number, number][]>;
