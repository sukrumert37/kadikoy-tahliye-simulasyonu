import './style.css';
import { start, type Running, type Saved } from './app';
import { choose, direct, language, LANGS, missing, translate, type Lang } from './dil';
import { files, loadRegion, QUARTERS, REGIONS } from './regions';
import { bestRegion, type Region } from './sim/region';
import { memory } from './ui/memory';
import { emergency } from './ui/now';

const $ = (id: string) => document.getElementById(id)!;
/** Sayfanın hiç dokunulmamış hâli: bölge değişince arayüz bundan yeniden kurulur. */
const blank = ['map', 'panel'].map((id) => $(id).cloneNode(true) as HTMLElement);

/** Hazır yazıları seçili dile çevirir; Türkçede sayfaya dokunulmaz. */
const local = (el: HTMLElement) => { translate(el); if (el.id !== 'map') direct(el); return el; };
if (language() !== 'tr') { document.documentElement.lang = language(); for (const id of ['now', 'map', 'panel']) local($(id)); direct($('ask')); }

// Önce acil durum düğmeleri: harita kurulmadan da, hiç kurulmasa da çalışırlar.
let wanted = false;
const now = emergency(() => { if (running) running.setOff(); else wanted = true; });

let open: Region = REGIONS[0], heading = open, running: Running | null = null, turn = 0;
/** Açık bölgenin verisi: dil değişince internet gerekmeden yeniden kurulabilsin. */
let data: Awaited<ReturnType<typeof loadRegion>> | null = null;
/** İndirilemeyen bölge ve denendiği an: her konumda yeniden denenmesin. */
let failed: { id: string; at: number } | null = null;
const RETRY = 20000; // ms
const painted = () => new Promise((done) => requestAnimationFrame(() => setTimeout(done)));

/** Bölgenin haritasını açar; indirilemezse açık harita kalır ve false döner. */
async function travel(to: Region, change: Saved): Promise<boolean> {
  if (failed && failed.id === to.id && Date.now() - failed.at < RETRY) return false;
  const mine = ++turn;
  heading = to;
  $('loading').hidden = false;
  try {
    const [got] = await Promise.all([data && to === open ? data : loadRegion(to.id), painted()]), { map, photo } = got;
    if (mine !== turn) return true; // bu arada başka bölge istendi
    const saved = Object.assign(running ? running.saved() : {}, change);
    if (running) {
      running.stop();
      for (const el of blank) { const fresh = el.cloneNode(true) as HTMLElement; $(el.id).replaceWith(language() === 'tr' ? fresh : local(fresh)); }
      await painted();
    }
    open = to;
    data = got;
    failed = null;
    running = start(map, photo, saved, { region: to, regions: REGIONS, quarters: QUARTERS, travel });
    now.dates(map.meta.date.split('-').reverse().join('.'), map.meta.official);
    if (wanted) { wanted = false; running.setOff(); }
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

function speak(next: Lang): void {
  if (next === language()) return;
  choose(next);
  local($('now'));
  direct($('ask'));
  now.redraw();
  langs();
  if (running) void travel(heading, {}).then((ok) => ok || travel(open, {})); else for (const id of ['map', 'panel']) local($(id)); // harita daha kurulmadıysa yazılar yerinde çevrilir
}
function langs(): void {
  $('langs').textContent = '';
  for (const [id, name] of LANGS) {
    const b = Object.assign(document.createElement('button'), { textContent: name, lang: id, onclick: () => speak(id) });
    b.setAttribute('aria-pressed', String(id === language()));
    $('langs').append(b);
  }
}
langs();
if (navigator.webdriver) Object.assign(window, { __dil: missing });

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

/** Öteki bölgeler de cihazda dursun: internet kesildiğinde bütün Kadıköy açılabilsin. */
async function keepOffline(): Promise<void> {
  const cache = await caches.open('tahliye'), wanted = files().map((f) => new URL(f, location.href).href);
  for (const old of await cache.keys()) if (/-[\w-]{8}\.(json|jpg)$/.test(old.url) && wanted.indexOf(old.url) < 0) await cache.delete(old);
  for (const url of wanted) if (!(await cache.match(url))) await cache.add(url);
}

// Bir web adresinden açıldıysa sonraki açılışlar internetsiz de çalışsın (public/sw.js).
// Tek dosya olarak bilgisayardan açıldığında ya da başka bir sayfaya gömülüyken gerek yok.
if (import.meta.env.PROD && location.protocol.startsWith('http') && window === window.top && 'serviceWorker' in navigator) {
  document.head.insertAdjacentHTML('beforeend', '<meta http-equiv="Content-Security-Policy" content="default-src \'self\' data: blob: \'unsafe-inline\'; object-src \'none\'; base-uri \'none\'; form-action \'none\'"><link rel="manifest" href="./manifest.webmanifest"><link rel="apple-touch-icon" href="./icon.png">');
  navigator.serviceWorker.register('./sw.js').catch(() => { /* çevrimdışı kopya olmadan da çalışır */ });
  const saving = (navigator as { connection?: { saveData?: boolean } }).connection?.saveData;
  if (!saving) setTimeout(() => { keepOffline().catch(() => { /* bir sonraki açılışta sürer */ }); }, 6000);
}
