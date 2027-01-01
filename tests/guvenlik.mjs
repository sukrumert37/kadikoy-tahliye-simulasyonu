// Güvenlik senaryoları: npm run build && node tests/guvenlik.mjs [senaryo adı]
// Güvenlik denetiminde (25.12.2026) hata veren durumlar bir daha geri gelmesin diye.
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright');
const only = process.argv[2], dist = new URL('../dist/', import.meta.url);
const TYPES = { html: 'text/html', js: 'text/javascript', json: 'application/json', jpg: 'image/jpeg', png: 'image/png', webmanifest: 'application/manifest+json' };
const server = createServer(async (q, r) => {
  const f = q.url === '/' ? 'index.html' : q.url.slice(1).split('?')[0];
  try { const body = await readFile(new URL(f, dist)); r.writeHead(200, { 'content-type': TYPES[f.split('.').pop()] || 'text/plain' }).end(body); } catch { r.writeHead(404).end(); }
});
await new Promise((ok) => { server.listen(0, ok); });
const url = `http://localhost:${server.address().port}/`;
const browser = await chromium.launch();

async function open({ init, ...options } = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true, permissions: ['geolocation'], ...options });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript(() => { try { localStorage.setItem('tahliye.2b', '1'); } catch { /* yok */ } window.print = () => { window.printed = true; }; });
  if (init) await page.addInitScript(init);
  await page.goto(url);
  return { context, page, errors };
}
const ready = (page) => page.waitForFunction(() => window.__sim?.view, null, { timeout: 60000 });
/** Numarası verilen alanın içinden (dx, dy) metre öteki yer */
const place = (page, no, dx = 0, dy = 0) => page.evaluate(([n, x, y]) => {
  const { map } = window.__sim, a = map.areas.find((k) => k.no === n), { origin: o, perDegree: d } = map.meta;
  return { latitude: o[0] + (a.c[1] / 10 + y) / d[1], longitude: o[1] + (a.c[0] / 10 + x) / d[0] };
}, [no, dx, dy]);
const text = (page, id) => page.textContent(`#${id}`);
const says = (page, id, re, timeout = 15000) => page.waitForFunction(([i, r]) => new RegExp(r, 'i').test(document.getElementById(i).textContent), [id, re.source], { timeout });
const outside = async (page) => { await page.click('#go'); await page.click('text=Dışarıdayım, yolu göster'); };
const walking = (page) => page.evaluate(() => window.__sim.plan.walking);
const onScreen = (page, sel) => page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return r.width > 0 && r.top >= 0 && r.bottom <= innerHeight; }, sel);
const MODA = 48; // Moda Parkı

const CASES = {
  async 'ilk ekranda acil durum var, deneme yok'() {
    const { page } = await open();
    await ready(page);
    for (const b of ['#shake', '#call', '#go']) assert.ok(await onScreen(page, b), b);
    assert.equal(await page.getAttribute('#call', 'href'), 'tel:112');
    assert.equal(await page.isHidden('#p-sim'), true);
    assert.equal(await page.isHidden('#transport'), true);
    assert.match(await text(page, 'state'), /Harita \d\d\.\d\d\.\d{4}, alan listesi 24\.04\.2025 tarihli\. Canlı hasar bilgisi yok/);
    assert.match(await text(page, 'planList'), /24\.04\.2025.+doğrulanmadı/);
    assert.ok(await onScreen(page, '#unofficial'), 'resmî olmadığı ilk ekranda görünmeli');
    assert.match(await text(page, 'unofficial'), /^Resmî uygulama değildir\..+AFAD ile bağlantısı yoktur/);
    assert.match(await text(page, 'source'), /^Bu uygulama resmî değildir/);
    assert.match(await text(page, 'source'), /Kadıköy Belediyesinin 24\.04\.2025 tarihli.+14 alanın yeri adıyla bulunamadı/);
  },

  async 'sarsıntı sürerken yol gösterilmez; dışarıdaki iki dokunuşta yola çıkar'() {
    const { page, context } = await open();
    await ready(page);
    await context.setGeolocation({ ...(await place(page, MODA, 260, 150)), accuracy: 12 });
    await page.click('#shake');
    assert.match(await text(page, 'ask'), /Çök.+Kapan.+Tutun.+Koşma/);
    assert.match(await text(page, 'ask'), /Çevren açıksa içinde bekle; bina, köprü.+anahtarı üstünde bırak/, 'AFAD: bina yanındaki araçta beklenmez');
    for (const step of ['.act', '#go']) if (step === '.act') assert.ok(await onScreen(page, '#ask .act'), 'düğme ekranda');
    assert.equal(await walking(page), false);
    await page.click('text=Sarsıntı durdu >> nth=-1');
    assert.equal(await walking(page), false, 'nerede olduğu sorulmadan yola çıkarmamalı');
    await page.click('text=Bina içindeyim');
    assert.match(await text(page, 'ask'), /Gaz kokusu varsa hiçbir düğmeye dokunma.+Asansöre binme/);
    assert.equal(await walking(page), false, 'bina içindekine yol gösterilmemeli');
    await page.click('text=Haritaya dön');
    await outside(page);
    await says(page, 'planResult', /kaldı/);
    assert.ok(await page.isVisible('#shake') && await page.isVisible('#call'), 'yürürken de sarsıntı ve 112 düğmesi görünmeli');
    assert.match(await text(page, 'walkInfo'), /Görevliler başka bir yön gösterirse onlara uy/);
  },

  async 'harita kurulmadan da acil düğmeler çalışır'() {
    const { page } = await open({ init: () => { window.requestAnimationFrame = () => 0; } });
    await page.waitForSelector('#shake');
    await page.click('#shake');
    assert.match(await text(page, 'askHead'), /Yerinde kal/);
  },

  async 'kaba konum varış sayılmaz; varan kişi uzaklaşınca yol geri gelir'() {
    const { page, context } = await open();
    await ready(page);
    const inPark = await place(page, MODA);
    await context.setGeolocation({ ...inPark, accuracy: 290 });
    await outside(page);
    await says(page, 'planNote', /yanılabilir/);
    assert.doesNotMatch(await text(page, 'planResult'), /alanındasın|kaldı/);
    await context.setGeolocation({ ...inPark, accuracy: 80 });
    await says(page, 'planResult', /yakında|kaldı/);
    await page.waitForTimeout(2500);
    assert.doesNotMatch(await text(page, 'planResult'), /alanındasın/, '80 m yanılabilen konumla vardın denmemeli');
    await context.setGeolocation({ ...inPark, accuracy: 10 });
    await says(page, 'planResult', /Moda Parkı toplanma alanındasın/);
    // Varış yanlışsa düzeltilmeli
    await context.setGeolocation({ ...(await place(page, MODA, 280, 0)), accuracy: 8 });
    await page.evaluate(() => { const { plan } = window.__sim, w = plan.walk; navigator.geolocation.getCurrentPosition(({ coords: c }) => plan.arrive(w, c.latitude, c.longitude, c.accuracy), () => {}, { maximumAge: 0 }); });
    await says(page, 'planResult', /kaldı/);
    await says(page, 'planNote', /uzaklaştın/);
  },

  async 'denizde ve yoldan uzakta yol çizilmez'() {
    const { page, context } = await open();
    await ready(page);
    const sea = await page.evaluate(() => { const { bounds: b, origin: o, perDegree: d } = window.__sim.map.meta; return { latitude: o[0] + (b[1] / 10 + 40) / d[1], longitude: o[1] + (b[0] / 10 + 40) / d[0] }; });
    await context.setGeolocation({ ...sea, accuracy: 10 });
    await outside(page);
    await says(page, 'planResult', /sokaklara uzak/);
    assert.match(await text(page, 'walkWay'), /en yakın açık, geniş yere yürü/i);
    assert.doesNotMatch(await text(page, 'walkWay'), /kuş uçuşu/, 'denizdekine sokak tarif edilmemeli');
    assert.equal(await page.evaluate(() => window.__sim.plan.walk.plan), null);
  },

  async 'konum kesilince eski uzaklık güncelmiş gibi yazılmaz'() {
    const { page, context } = await open();
    await ready(page);
    await context.setGeolocation({ ...(await place(page, MODA, 260, 150)), accuracy: 12 });
    await outside(page);
    await says(page, 'planResult', /kaldı/);
    await page.evaluate(() => { const { plan } = window.__sim; navigator.geolocation.clearWatch(plan.walk.watch); plan.walk.seen -= 40000; });
    await says(page, 'planResult', /\d+\s*sn önceki konumuna göre/, 9000);
    await context.setGeolocation(null);
    await page.evaluate(() => { const { plan } = window.__sim; plan.track(plan.walk); });
    await says(page, 'planNote', /Konum alınamıyor/, 30000);
  },

  async 'izin yoksa haritaya dokunarak yol alınır, kayıtlı ev değişmez'() {
    const { page } = await open({ permissions: [] });
    await ready(page);
    await page.evaluate(() => { const { plan, map } = window.__sim, c = map.areas.find((a) => a.no === 48).c; plan.tap(c[0] / 10 + 260, c[1] / 10 + 150); });
    const home = await page.evaluate(() => localStorage.getItem('tahliye.evim'));
    assert.ok(home);
    await outside(page);
    await says(page, 'planResult', /Haritada bulunduğun yere dokun/);
    await says(page, 'walkWay', /Konum izni yok/);
    const r = await page.locator('#view').boundingBox();
    await page.touchscreen.tap(r.x + r.width * 0.45, r.y + r.height * 0.55);
    await says(page, 'planResult', /kaldı|yol/);
    assert.equal(await page.evaluate(() => window.__sim.plan.walk.hand), true);
    assert.equal(await page.evaluate(() => localStorage.getItem('tahliye.evim')), home, 'yoldayken dokunmak evi değiştirmemeli');
  },

  async 'denemedeki enkaz ve kapalı alan evin planına, mesaja ve kâğıda sızmaz'() {
    const { page } = await open();
    await ready(page);
    const plan = () => page.evaluate(() => { const { plan: p } = window.__sim; return { alan: p.chosen, mesaj: p.text() }; });
    await page.evaluate(() => { const { plan: p, map } = window.__sim, c = map.areas.find((a) => a.no === 48).c; p.tap(c[0] / 10 + 260, c[1] / 10 + 150); });
    const before = await plan();
    assert.match(before.mesaj, /24\.04\.2025.+garanti değil/);
    await page.click('#t-sim');
    assert.equal(await page.isVisible('#trial'), true, 'deneme olduğu yazmalı');
    assert.match(await text(page, 'impact'), /Bu denemede henüz enkaz yok/);
    await page.evaluate((i) => document.querySelectorAll('#areas button')[i].click(), before.alan);
    await page.click('#random');
    assert.match(await text(page, 'impact'), /^Bu denemede \d/);
    await page.click('#t-plan');
    assert.equal(await page.isHidden('#trial'), true);
    assert.deepEqual(await plan(), before);
    await page.click('#print');
    await page.waitForFunction(() => window.printed);
    assert.match(await text(page, 'sheet'), /24\.04\.2025.+garanti değildir/s);
  },

  async 'iyiyim mesajı gönderilmeden görünür, konum ancak istenince eklenir'() {
    const { page, context } = await open();
    await ready(page);
    await context.setGeolocation({ ...(await place(page, MODA, 260, 150)), accuracy: 12 });
    await outside(page);
    await says(page, 'planResult', /kaldı/);
    await page.click('#walkFine');
    assert.match(await text(page, 'msgText'), /^İyiyim\. .+ yürüyorum\.$/);
    assert.equal(await page.isChecked('#msgPlace'), false);
    await page.check('#msgPlace');
    assert.match(await text(page, 'msgText'), /Konumum: https/);
    assert.match(await text(page, 'message'), /Gönder’e sen basarsın.+kontrol et/);
    await page.click('#msgClose');
    await page.click('#walkFine');
    assert.equal(await page.isChecked('#msgPlace'), false, 'her mesajda yeniden sorulmalı');
  },

  async 'sokağa uzaktayken yol uydurulmaz, en yakın sokak söylenir; yaklaşınca yol gelir'() {
    const at = { latitude: 40.98799, longitude: 29.0419 }, { page, context, errors } = await open({ geolocation: { ...at, accuracy: 8 } });
    await ready(page);
    await outside(page);
    await says(page, 'walkWay', /En yakın .+ kuş uçuşu 70.m (kuzey|güney|doğu|batı).*da\. Arada duvar olabilir.+Sokağa yaklaşınca yol gösterilir/);
    assert.equal(await page.evaluate(() => window.__sim.plan.walk.plan), null, 'çizgi çizilmemeli');
    await page.waitForFunction(({ latitude, longitude }) => { // harita kişinin çevresine yaklaşır: 100 m yandaki yer ekranda belirgin uzaktadır
      const { map, view } = window.__sim, { origin: o, perDegree: d } = map.meta, x = (longitude - o[1]) * d[0], y = (latitude - o[0]) * d[1];
      const [a, b] = [view.project(x, y, 0), view.project(x + 100, y, 0)];
      return Math.abs(b[0] - a[0]) > 0.15 && a[0] > 0 && a[0] < 1 && a[1] > 0 && a[1] < 1;
    }, at, { timeout: 5000 });
    if (process.env.RESIM) await page.screenshot({ path: process.env.RESIM });
    const corner = await page.evaluate(({ latitude, longitude }) => {
      const { map } = window.__sim, { origin: o, perDegree: d } = map.meta, x = (longitude - o[1]) * d[0] * 10, y = (latitude - o[0]) * d[1] * 10;
      let best = 0;
      for (let k = 0; k < map.nodes.length; k += 2) if (Math.hypot(map.nodes[k] - x, map.nodes[k + 1] - y) < Math.hypot(map.nodes[best] - x, map.nodes[best + 1] - y)) best = k;
      return { latitude: o[0] + map.nodes[best + 1] / 10 / d[1], longitude: o[1] + map.nodes[best] / 10 / d[0] };
    }, at);
    await context.setGeolocation({ ...corner, accuracy: 8 });
    await says(page, 'planResult', /kaldı/);
    assert.deepEqual(errors, []);
  },

  async 'uyarılı alan önerilmez; elle seçilirse uyarısı varışta da görünür'() {
    const { page, context } = await open();
    await ready(page);
    for (const [no, warns] of [[95, /Terminal Kadıköy/], [135, /kapalı bir otopark/], [136, /Yeri doğrulanmadı/]]) {
      await context.setGeolocation({ ...(await place(page, no)), accuracy: 8 });
      await outside(page);
      await page.waitForFunction(() => window.__sim.plan.walk?.at);
      assert.notEqual(await page.evaluate(() => { const { plan, map } = window.__sim; return map.areas[plan.walk.target]?.no; }), no, `${no} kendiliğinden önerilmemeli`);
      await page.evaluate((n) => { const { plan, map } = window.__sim; plan.pick(map.areas.findIndex((a) => a.no === n)); }, no);
      await says(page, 'walkCare', warns);
      await context.setGeolocation({ ...(await place(page, no, 1, 1)), accuracy: 8 });
      await page.waitForTimeout(300);
      assert.match(await text(page, 'walkCare'), warns);
      await page.click('#walkEnd');
    }
  },

  async 'planda bakılan “?” ya da alçaktaki alana acil düğmesi götürmez; güvenilir seçim korunur'() {
    const { page, context, errors } = await open();
    await ready(page);
    await context.setGeolocation({ ...(await place(page, MODA, 260, 150)), accuracy: 12 });
    await page.click('#locate');
    await page.waitForFunction(() => window.__sim.plan.home);
    // Evden yolu bulunan ilk "?" alanı, ilk alçaktaki alan ve ikisi de olmayan, önerilenden başka bir alan
    const picks = await page.evaluate(() => {
      const { plan, map } = window.__sim, auto = plan.chosen, got = {};
      map.areas.forEach((a, i) => {
        const kind = a.guess || a.note || a.kind === 'otopark' ? 'soru' : a.low || a.coastal ? 'alcak' : 'iyi';
        if (got[kind] !== undefined || i === auto) return;
        plan.pick(i);
        if (plan.chosen === i) got[kind] = i;
      });
      return got;
    });
    assert.deepEqual(Object.keys(picks).sort(), ['alcak', 'iyi', 'soru']);
    for (const [kind, i] of Object.entries(picks)) {
      await page.evaluate((k) => window.__sim.plan.pick(k), i);
      await outside(page);
      await says(page, 'planResult', /kaldı/);
      const at = await page.evaluate(() => window.__sim.plan.walk.target);
      if (kind === 'iyi') assert.equal(at, i, 'ailece seçilen güvenilir alan değişmemeli');
      else {
        assert.notEqual(at, i, `${kind}: kendiliğinden oraya götürmemeli`);
        assert.ok(await page.evaluate((k) => { const a = window.__sim.map.areas[k]; return !a.guess && !a.note && a.kind !== 'otopark' && !a.low && !a.coastal; }, at));
        assert.match(await text(page, 'planNote'), /Yerine .+ gösteriliyor/, 'neden değiştiği yazmalı');
        await page.evaluate((k) => window.__sim.plan.pick(k), i); // yürürken bilerek dokunursa gidebilir
        assert.equal(await page.evaluate(() => window.__sim.plan.walk.target), i);
      }
      await page.click('#walkEnd');
    }
    assert.deepEqual(errors, []);
  },

  async 'ekran yalnızca istenirse ve yürürken açık tutulur; izin yoksa söylenir'() {
    const lock = () => { window.locks = 0; Object.defineProperty(navigator, 'wakeLock', { value: { request: async () => { if (window.noLock) throw new Error('izin yok'); window.locks++; return { released: false, async release() { if (!this.released) { this.released = true; window.locks--; } } }; } } }); };
    const { page, context } = await open({ init: lock });
    await ready(page);
    await context.setGeolocation({ ...(await place(page, MODA, 260, 150)), accuracy: 12 });
    await outside(page);
    await says(page, 'planResult', /kaldı/);
    const held = (n) => page.waitForFunction((k) => window.locks === k, n, { timeout: 5000 });
    await held(0);
    assert.equal(await page.isChecked('#screenOn'), false);
    await page.check('#screenOn'); await held(1);
    await page.click('#walkEnd'); await held(0);
    await outside(page); await held(1);
    await page.uncheck('#screenOn'); await held(0);
    await page.evaluate(() => { window.noLock = true; });
    await page.click('#screenOn');
    await says(page, 'planNote', /açık tutmaya izin vermedi/);
    assert.equal(await page.isChecked('#screenOn'), false);
  },

  async '"Hepsini sil" cihazda hiçbir kayıt bırakmaz'() {
    const { page } = await open({ init: () => { /* 2b tercihi de silinmeli */ } });
    await ready(page);
    await page.evaluate(() => window.__sim.plan.tap(0, 0));
    await page.click('#walkers button:nth-child(3)');
    await page.fill('#kinPhone', '0555 000 00 00');
    await page.click('#t-guide'); await page.click('#bag li:first-child label'); await page.click('#t-plan');
    await page.click('#forget');
    assert.deepEqual(await page.evaluate(() => Object.keys(localStorage).filter((k) => /^tahliye/.test(k))), []);
    assert.equal(await page.inputValue('#kinPhone'), '');
    assert.equal(await page.getAttribute('#walkers button:nth-child(1)', 'aria-pressed'), 'true');
    assert.equal(await page.isChecked('#bag li:first-child input'), false);
    assert.equal(await page.evaluate(() => window.__sim.plan.home), null);
  },

  async 'internet yokken açılır, bunu ve verinin tarihini söyler'() {
    const { page, context } = await open();
    await ready(page);
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.waitForFunction(() => navigator.serviceWorker.controller);
    await context.setOffline(true);
    await page.goto('about:blank'); await page.goto(url);
    await ready(page);
    assert.match(await text(page, 'state'), /İnternet yok, kayıtlı harita kullanılıyor\. Harita \d\d\.\d\d\.\d{4}/);
    await context.setOffline(false);
    await says(page, 'state', /^Harita/);
  },

  async 'harita çizilemezse söylenir, rehber ve 112 çalışır'() {
    const { page } = await open({ init: () => { HTMLCanvasElement.prototype.getContext = () => null; } });
    await says(page, 'planNote', /harita çizilemedi/i);
    await page.click('#t-guide');
    assert.ok(await page.isVisible('#whistle'));
    await page.click('#shake');
    assert.match(await text(page, 'askHead'), /Yerinde kal/);
  },

  async 'bozuk kayıt programı düşürmez'() {
    const { page, errors } = await open({ init: () => { localStorage.setItem('tahliye.evim', '99999,abc'); localStorage.setItem('tahliye.kim', '-5'); localStorage.setItem('tahliye.mahalle', '<b>'); } });
    await ready(page);
    assert.match(await text(page, 'planResult'), /evine dokun/);
    assert.deepEqual(errors, []);
  },

  async 'düdük çalamazsa söyler'() {
    const { page } = await open({ init: () => { window.AudioContext = window.webkitAudioContext = function broken() { throw new Error('ses yok'); }; } });
    await ready(page);
    await page.click('#shake'); await page.click('text=Sarsıntı durdu >> nth=-1'); await page.click('text=Çıkamıyorum'); await page.click('#ask button:has-text("Düdük sesi çal")');
    assert.match(await page.textContent('#ask .say'), /Ses başlamadı/);
    assert.equal(await page.getAttribute('#ask .call', 'href'), 'tel:112');
  },

  async 'başka bölgeye geçince yürüyüş ve acil düğmeler sürer'() {
    const { page, context, errors } = await open({ geolocation: { latitude: 40.9594, longitude: 29.0999, accuracy: 10 } });
    await ready(page);
    await outside(page);
    await page.waitForFunction(() => window.__sim?.region === 'bostanci' && window.__sim.view, null, { timeout: 60000 });
    await says(page, 'planResult', /kaldı/);
    assert.equal(await page.isHidden('#go'), true);
    await page.click('#walkEnd');
    assert.equal(await page.isVisible('#go'), true);
    assert.equal(await page.locator('#quarter option').count(), 39);
    assert.deepEqual(await page.locator('#quarter optgroup').evaluateAll((g) => g.map((e) => [e.label, e.children.length])), [['Kadıköy', 21], ['Ataşehir', 17]]);
    assert.deepEqual(errors, []);
    await context.close();
  },
};

Object.assign(CASES, {
  async 'Ataşehir: başlık ve açıklamalar en dar telefonda da sığar'() {
    const { page } = await open({ viewport: { width: 320, height: 568 }, init: () => localStorage.setItem('tahliye.mahalle', 'Atatürk') });
    await ready(page);
    const box = (sel) => page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; }, sel);
    const name = await page.evaluate(() => { const r = document.createRange(); r.selectNodeContents(document.querySelector('h1')); return r.getBoundingClientRect().right; });
    assert.ok(name <= (await box('#quarter'))[0], 'başlık mahalle seçimine girmemeli');
    await page.click('#t-sim');
    for (const layer of ['time', 'risk', 'evac', 'low']) {
      await page.click(`#layers [data-layer=${layer}]`);
      const a = await box('#legend');
      for (const id of ['#trial', '#zoomIn', '#flat', '#maket']) { const b = await box(id); assert.ok(b[2] - b[0] === 0 || a[2] <= b[0] || a[0] >= b[2] || a[3] <= b[1] || a[1] >= b[3], `${layer} açıklaması ${id} ile çakışıyor`); }
    }
  },

  async 'Ataşehir: sınırı bilinmeyen alan önerilmez, seçilirse söylenir, büyüklük uydurulmaz'() {
    const { page, context, errors } = await open({ init: () => localStorage.setItem('tahliye.mahalle', 'Atatürk') });
    await ready(page);
    assert.equal(await page.evaluate(() => window.__sim.region), 'ataturk');
    assert.match(await text(page, 'state'), /alan listesi 24\.04\.2025 \(Kadıköy\) ve 13\.08\.2026 \(Ataşehir\) tarihli|alan listesi 13\.08\.2026 tarihli/);
    assert.match(await text(page, 'source'), /Ataşehir Belediyesinin 13\.08\.2026 tarihli listesinden.+152 alanın 92 tanesinin sınırı.+60 alanın sınırı bilinmiyor/);
    for (const no of [1024, 1031, 1016]) {
      await context.setGeolocation({ ...(await place(page, no, 3, 3)), accuracy: 8 });
      await outside(page);
      await page.waitForFunction(() => window.__sim.plan.walk?.plan);
      const to = await page.evaluate(() => { const { plan, map } = window.__sim, a = map.areas[plan.walk.target]; return [a.no, a.m2, a.note || '']; });
      assert.ok(to[0] !== no && to[1] > 0 && !to[2], `${no} yerine güvenilir alan önerilmeli: ${to}`);
      await page.evaluate((n) => { const { plan, map } = window.__sim; plan.pick(map.areas.findIndex((a) => a.no === n)); }, no);
      await says(page, 'walkCare', /Sınırı bilinmiyor, belediyenin verdiği nokta/);
      assert.doesNotMatch(await text(page, 'walkCare'), /[^\d]0\s*m²/);
      await page.click('#walkEnd');
    }
    assert.deepEqual(errors, []);
  },

  async 'Ataşehir: internet kesilince ilçenin öteki bölgesi açılır'() {
    const { page, context, errors } = await open({ init: () => localStorage.setItem('tahliye.mahalle', 'Kayışdağı') });
    await ready(page);
    const kept = () => page.evaluate(async () => (await (await caches.open('tahliye')).keys()).map((r) => r.url).filter((u) => /\.json$/.test(u)).map((u) => u.split('/').pop().split('-')[0]).sort());
    for (let k = 0; k < 60 && (await kept()).length < 8; k++) await page.waitForTimeout(1000);
    const names = await kept();
    for (const id of ['ornek', 'mustafakemal', 'barbaros', 'ataturk', 'icerenkoy', 'kayisdagi', 'mevlana', 'ferhatpasa']) assert.ok(names.includes(id), `${id} saklanmalı: ${names}`);
    assert.ok(!names.includes('kosuyolu'), 'uzaktaki bölge boşuna indirilmez');
    await context.setOffline(true);
    await page.selectOption('#quarter', 'Ferhatpaşa');
    await page.waitForFunction(() => window.__sim?.region === 'ferhatpasa' && window.__sim.view, null, { timeout: 60000 });
    assert.equal(await page.isHidden('#legend'), true, 'alçak bölge yokken açıklaması da yok');
    await page.click('#t-sim');
    await page.click('#layers [data-layer=evac]');
    assert.match(await text(page, 'legend'), /resmî yardım yolu haritası bulunamadı/);
    await page.click('#t-plan');
    await page.selectOption('#quarter', 'Koşuyolu');
    await says(page, 'planNote', /haritası indirilemedi/);
    assert.equal(await page.evaluate(() => window.__sim.region), 'ferhatpasa');
    assert.deepEqual(errors, []);
  },
});

const names = Object.keys(CASES).filter((n) => !only || n.includes(only)), failed = [];
const queue = names.slice();
await Promise.all([1, 2, 3, 4].map(async () => {
  for (let n = queue.shift(); n; n = queue.shift()) {
    try { await CASES[n](); console.log(`tamam: ${n}`); } catch (e) { failed.push(n); console.error(`HATA: ${n}\n  ${String(e.message).split('\n').slice(0, 14).join('\n  ')}`); }
  }
}));
await browser.close();
server.close(); server.closeAllConnections();
console.log(`${names.length - failed.length}/${names.length} güvenlik senaryosu geçti`);
process.exit(failed.length ? 1 : 0);
