// İnternet varken güncel sürüm; yokken, sunucu yanıt vermezse ya da hata dönerse son görülen sürüm.
const CACHE = 'tahliye';
const FILES = ['./', './manifest.webmanifest', './icon.png'];
const PATIENCE = 3500; // ms

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  const saved = () => caches.match(e.request, { ignoreSearch: true })
    .then((r) => r || (e.request.mode === 'navigate' ? caches.match('./') : undefined));
  const live = fetch(e.request).then((r) => {
    if (!r.ok) return saved().then((s) => s || r);
    const copy = r.clone();
    return caches.open(CACHE).then((c) => c.put(e.request, copy)).then(() => r, () => r);
  });
  e.waitUntil(live.catch(() => {}));
  e.respondWith(new Promise((done, fail) => {
    const timer = setTimeout(() => saved().then((s) => s && done(s)), PATIENCE);
    live.then(
      (r) => { clearTimeout(timer); done(r); },
      (err) => { clearTimeout(timer); saved().then((s) => (s ? done(s) : fail(err)), fail); },
    );
  }));
});
