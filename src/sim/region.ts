import { insidePolygon } from './random';

/** Haritanın bir bölgesi; box: [güney, batı, kuzey, doğu] derece. Tanımlar tools/regions.py içinde. */
export interface Region { id: string; name: string; box: number[]; district: number }
/** İlçe ve resmî listesi: areas yeri bilinen alanlar, points sınırı bilinmeyip yalnızca nokta olanlar, guessed yeri tahmin edilenler. */
export interface District { name: string; date: string; url: string; areas: number; points: number; guessed: number }
/** [ad, enlem, boylam, sınır (enlem, boylam sırayla), ilçenin sırası] */
export type Quarter = [string, number, number, number[], number];

const NORTH = 111050, EAST = 84050; // m, Kadıköy ve Ataşehir'de bir derece

/** Noktanın çerçeve kenarına en kısa uzaklığı (m); dışarıdaysa eksi. */
export function margin({ box: [s, w, n, e] }: Region, lat: number, lon: number): number {
  return Math.min((lat - s) * NORTH, (n - lat) * NORTH, (lon - w) * EAST, (e - lon) * EAST);
}

/** Çevresi en geniş görünen bölge; hiçbiri kapsamıyorsa null. */
export function bestRegion(all: Region[], lat: number, lon: number): Region | null {
  let best: Region | null = null, most = 0;
  for (const r of all) { const m = margin(r, lat, lon); if (m > most) { most = m; best = r; } }
  return best;
}

/** Yer, açık haritanın kenarına yakınsa ve başka bölgede çevresi belirgin biçimde daha geniş görünüyorsa o bölge; yoksa null. */
export function betterRegion(all: Region[], open: Region, lat: number, lon: number): Region | null {
  const here = margin(open, lat, lon), best = bestRegion(all, lat, lon);
  return best && best.id !== open.id && here < 500 && margin(best, lat, lon) > here + 100 ? best : null;
}

/** İnternet kesilince gerekebilecek bölgeler: aynı ilçe ve çerçevesi bu bölgeye değen komşular. */
export function reach(all: Region[], at: Region): Region[] {
  const [s, w, n, e] = at.box;
  return all.filter((r) => r.district === at.district || (r.box[0] < n && r.box[2] > s && r.box[1] < e && r.box[3] > w));
}

export function quarterAt(all: Quarter[], lat: number, lon: number): Quarter | null {
  return all.find((q) => insidePolygon(q[3], lat, lon)) || null;
}
