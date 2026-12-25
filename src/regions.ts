import { strFromU8, unzlibSync } from 'fflate';
import list from './data/bolgeler.json';
import merkez from './data/merkez.json';
import merkezPhoto from './data/merkez.jpg';
import kosuyolu from './data/kosuyolu.json?url&no-inline';
import kosuyoluPhoto from './data/kosuyolu.jpg?url&no-inline';
import goztepe from './data/goztepe.json?url&no-inline';
import goztepePhoto from './data/goztepe.jpg?url&no-inline';
import fenerbahce from './data/fenerbahce.json?url&no-inline';
import fenerbahcePhoto from './data/fenerbahce.jpg?url&no-inline';
import sahrayicedit from './data/sahrayicedit.json?url&no-inline';
import sahrayiceditPhoto from './data/sahrayicedit.jpg?url&no-inline';
import erenkoy from './data/erenkoy.json?url&no-inline';
import erenkoyPhoto from './data/erenkoy.jpg?url&no-inline';
import bostanci from './data/bostanci.json?url&no-inline';
import bostanciPhoto from './data/bostanci.jpg?url&no-inline';
import type { Quarter, Region } from './sim/region';
import type { MapData } from './sim/types';

export const REGIONS: Region[] = list.regions;
export const QUARTERS = list.quarters as unknown as Quarter[];

/** Merkez sayfanın içindedir; öteki bölgeler gerekince ayrı dosyadan yüklenir: [harita, uydu resmi]. */
const FILES: Record<string, [string, string]> = {
  kosuyolu: [kosuyolu, kosuyoluPhoto], goztepe: [goztepe, goztepePhoto], fenerbahce: [fenerbahce, fenerbahcePhoto],
  sahrayicedit: [sahrayicedit, sahrayiceditPhoto], erenkoy: [erenkoy, erenkoyPhoto], bostanci: [bostanci, bostanciPhoto],
};
export const files = (): string[] => Object.keys(FILES).reduce<string[]>((l, k) => l.concat(FILES[k]), []);

/** Tek dosyalık sürümde bölgeler sayfanın sonuna gömülüdür (tools/tek-dosya.mjs). */
const embedded = (url: string) => {
  const el = document.querySelector(`script[data-file="${url.replace(/^\.\//, '')}"]`);
  return el ? el.textContent! : null;
};
/** Sayfanın sonu daha okunmadıysa bekler. */
const parsed = () => new Promise<void>((done) => {
  if (document.readyState !== 'loading') done(); else document.addEventListener('DOMContentLoaded', () => done());
});

/** Bölgenin haritası; indirilemezse hata verir. */
export async function loadRegion(id: string): Promise<{ map: MapData; photo: string }> {
  const file = FILES[id];
  if (!file) return { map: merkez as unknown as MapData, photo: merkezPhoto };
  await parsed();
  const packed = embedded(file[0]);
  if (packed) {
    const raw = atob(packed), bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    return { map: JSON.parse(strFromU8(unzlibSync(bytes))), photo: embedded(file[1]) || '' };
  }
  const answer = await fetch(file[0]);
  if (!answer.ok) throw new Error(`${id}: ${answer.status}`);
  return { map: await answer.json(), photo: file[1] };
}
