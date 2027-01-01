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
import ornek from './data/ornek.json?url&no-inline';
import ornekPhoto from './data/ornek.jpg?url&no-inline';
import mustafakemal from './data/mustafakemal.json?url&no-inline';
import mustafakemalPhoto from './data/mustafakemal.jpg?url&no-inline';
import barbaros from './data/barbaros.json?url&no-inline';
import barbarosPhoto from './data/barbaros.jpg?url&no-inline';
import ataturk from './data/ataturk.json?url&no-inline';
import ataturkPhoto from './data/ataturk.jpg?url&no-inline';
import icerenkoy from './data/icerenkoy.json?url&no-inline';
import icerenkoyPhoto from './data/icerenkoy.jpg?url&no-inline';
import kayisdagi from './data/kayisdagi.json?url&no-inline';
import kayisdagiPhoto from './data/kayisdagi.jpg?url&no-inline';
import mevlana from './data/mevlana.json?url&no-inline';
import mevlanaPhoto from './data/mevlana.jpg?url&no-inline';
import ferhatpasa from './data/ferhatpasa.json?url&no-inline';
import ferhatpasaPhoto from './data/ferhatpasa.jpg?url&no-inline';
import { reach, type District, type Quarter, type Region } from './sim/region';
import type { MapData } from './sim/types';

export const DISTRICTS: District[] = list.districts;
export const REGIONS: Region[] = list.regions;
export const QUARTERS = list.quarters as unknown as Quarter[];

/** Merkez sayfanın içindedir; öteki bölgeler gerekince ayrı dosyadan yüklenir: [harita, uydu resmi]. */
const FILES: Record<string, [string, string]> = {
  kosuyolu: [kosuyolu, kosuyoluPhoto], goztepe: [goztepe, goztepePhoto], fenerbahce: [fenerbahce, fenerbahcePhoto],
  sahrayicedit: [sahrayicedit, sahrayiceditPhoto], erenkoy: [erenkoy, erenkoyPhoto], bostanci: [bostanci, bostanciPhoto],
  ornek: [ornek, ornekPhoto], mustafakemal: [mustafakemal, mustafakemalPhoto], barbaros: [barbaros, barbarosPhoto], ataturk: [ataturk, ataturkPhoto],
  icerenkoy: [icerenkoy, icerenkoyPhoto], kayisdagi: [kayisdagi, kayisdagiPhoto], mevlana: [mevlana, mevlanaPhoto], ferhatpasa: [ferhatpasa, ferhatpasaPhoto],
};
/** Ayrı dosyalar; `around` verilirse yalnızca o bölgenin ilçesi ve çerçevesi ona değen bölgeler. */
export const files = (around?: Region): string[] => (around ? reach(REGIONS, around) : REGIONS).reduce<string[]>((l, r) => l.concat(FILES[r.id] || []), []);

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
