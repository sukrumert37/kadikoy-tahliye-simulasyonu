import './style.css';
import { start, type Running, type Saved } from './app';
import { DISTRICTS, files, loadRegion, QUARTERS, REGIONS } from './regions';
import { bestRegion, type Region } from './sim/region';
import { memory } from './ui/memory';
import { emergency } from './ui/now';

const $ = (id: string) => document.getElementById(id)!;
/** Sayfanın hiç dokunulmamış hâli: bölge değişince arayüz bundan yeniden kurulur. */
const blank = ['map', 'panel'].map((id) => $(id).cloneNode(true) as HTMLElement);

// Önce acil durum düğmeleri: harita kurulmadan da, hiç kurulmasa da çalışırlar.
let wanted = false;
const now = emergency(() => { if (running) running.setOff(); else wanted = true; });

let open: Region = REGIONS[0], running: Running | null = null, turn = 0, offline = false;
/** İndirilemeyen bölge ve denendiği an: her konumda yeniden denenmesin. */
let failed: { id: string; at: number } | null = null;
const RETRY = 20000; // ms
const painted = () => new Promise((done) => requestAnimationFrame(() => setTimeout(done)));

/** Bölgenin haritasını açar; indirilemezse açık harita kalır ve false döner. */
async function travel(to: Region, change: Saved): Promise<boolean> {
  if (failed && failed.id === to.id && Date.now() - failed.at < RETRY) return false;
  const mine = ++turn;
  $('loading').hidden = false;
  try {
    const [{ map, photo }] = await Promise.all([loadRegion(to.id), painted()]);
    if (mine !== turn) return true; // bu arada başka bölge istendi
    const saved = Object.assign(running ? running.saved() : {}, change);
    if (running) {
      running.stop();
      for (const el of blank) $(el.id).replaceWith(el.cloneNode(true));
      await painted();
    }
    open = to;
    failed = null;
    running = start(map, photo, saved, { region: to, regions: REGIONS, districts: DISTRICTS, quarters: QUARTERS, travel });
    now.dates(map.meta.date.split('-').reverse().join('.'), map.meta.official);
    if (wanted) { wanted = false; running.setOff(); }
    if (offline) keepSoon();
    return true;
  } catch (err) {
    console.warn('Bölge açılamadı', to.id, err);
    if (mine === turn) $('loading').hidden = !!running;
    failed = { id: to.id, at: Date.now() };
    return false;
  }
}

/** İlk açılacak yer: evin, yoksa son seçilen mahallenin haritası. */
function first(): Region {
  const [lat, lon] = (memory.get('evim') ?? '').split(',').map(Number), name = memory.get('mahalle');
  const quarter = QUARTERS.find((q) => q[0] === name);
  return (lat && lon && bestRegion(REGIONS, lat, lon)) || (quarter && bestRegion(REGIONS, quarter[1], quarter[2])) || REGIONS[0];
}

interface Kept extends Saved { region?: string }
async function boot(kept: Kept): Promise<void> {
  const to = REGIONS.find((r) => r.id === kept.region) || first();
  if (await travel(to, kept) || to === REGIONS[0]) return;
  await travel(REGIONS[0], { note: 'Evinin çevresindeki harita indirilemedi. İnternet gelince sayfayı yenile.' });
}

interface Hot { snapshot(f: () => unknown): void; ready?(f: (d?: Kept) => void): void; data?: Kept }
const hot = (window as unknown as { claude?: { hot?: Hot } }).claude?.hot;
hot?.snapshot(() => (running ? Object.assign({ region: open.id }, running.saved()) : {}));
if (hot?.ready) hot.ready((d) => { void boot(d ?? {}); }); else void boot(hot?.data ?? {});

/** Öteki bölgeler de cihazda dursun: internet kesildiğinde bulunduğun ilçenin tamamı ve komşu bölgeler açılabilsin. İki ilçe birden indirilmez: 28 dosya. */
async function keepOffline(): Promise<void> {
  const cache = await caches.open('tahliye'), link = (f: string) => new URL(f, location.href).href, known = files().map(link), wanted = files(open).map(link);
  for (const old of await cache.keys()) if (/-[\w-]{8}\.(json|jpg)$/.test(old.url) && known.indexOf(old.url) < 0) await cache.delete(old);
  for (const url of wanted) if (!(await cache.match(url))) await cache.add(url);
}

let timer = 0, keeping: Promise<void> = Promise.resolve();
/** Harita oturunca, teker teker: aynı dosya iki kez indirilmez. */
function keepSoon(): void {
  clearTimeout(timer);
  timer = window.setTimeout(() => { keeping = keeping.then(keepOffline).catch(() => { /* bir sonraki açılışta sürer */ }); }, 6000);
}

// Bir web adresinden açıldıysa sonraki açılışlar internetsiz de çalışsın (public/sw.js).
// Tek dosya olarak bilgisayardan açıldığında ya da başka bir sayfaya gömülüyken gerek yok.
if (import.meta.env.PROD && location.protocol.startsWith('http') && window === window.top && 'serviceWorker' in navigator) {
  document.head.insertAdjacentHTML('beforeend', '<meta http-equiv="Content-Security-Policy" content="default-src \'self\' data: blob: \'unsafe-inline\'; object-src \'none\'; base-uri \'none\'; form-action \'none\'"><link rel="manifest" href="./manifest.webmanifest"><link rel="apple-touch-icon" href="./icon.png">');
  navigator.serviceWorker.register('./sw.js').catch(() => { /* çevrimdışı kopya olmadan da çalışır */ });
  const saving = (navigator as { connection?: { saveData?: boolean } }).connection?.saveData;
  offline = !saving;
  if (offline) keepSoon();
}
