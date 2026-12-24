// Yayınlanan dosyayı gerçek tarayıcıda sınar: npm run build && node tests/browser.mjs [ekran-görüntüsü-klasörü] [sınama adı]
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright');
const [out, only] = process.argv.slice(2);
const url = new URL('../dist/index.html', import.meta.url).href;

/** 2017 dolaylarının telefonu: WebGL 2, işaretçi olayları, boyut gözlemcisi ve yeni dizi işlevleri yok. */
const oldPhone = () => {
  const get = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, ...a) { return type === 'webgl2' ? null : get.call(this, type, ...a); };
  delete window.WebGL2RenderingContext; delete window.PointerEvent; delete window.ResizeObserver; delete window.structuredClone;
  for (const k of ['at', 'flat', 'flatMap', 'findLast', 'toSorted']) delete Array.prototype[k];
  delete Element.prototype.replaceChildren; delete Object.fromEntries; delete Object.hasOwn; delete String.prototype.replaceAll;
  delete Promise.allSettled; delete navigator.share;
};

const CASES = [
  { name: 'masaustu', viewport: { width: 1360, height: 820 } },
  { name: 'yan-panel', viewport: { width: 720, height: 900 } },
  { name: 'telefon', viewport: { width: 390, height: 844 }, touch: true },
  { name: 'eski-telefon', viewport: { width: 320, height: 568 }, touch: true, old: true },
];

async function check({ name, viewport, touch = false, old = false }) {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch, geolocation: { latitude: 40.9852, longitude: 29.0268 }, permissions: ['geolocation'] });
  const page = await context.newPage();
  if (old) await page.addInitScript(oldPhone);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && !/ERR_|Failed to load/.test(m.text()) && errors.push(m.text()));
  await page.goto(url);
  await page.waitForFunction(() => window.__sim?.view, null, { timeout: 60000 });
  await page.evaluate(() => { window.__sim.view.adaptive = false; });
  const settle = (ms = 700) => page.waitForTimeout(ms);
  await settle(1500);
  const shot = async (s) => out && page.screenshot({ path: `${out}/${name}-${s}.png` });
  const text = (id) => page.textContent(`#${id}`);
  const state = (f) => page.evaluate(f);
  assert.equal(await state(() => window.__sim.view.constructor.name.length > 0 && document.getElementById('turn').hidden), old, 'eski telefonda 2B, ötekilerde 3B açılmalı');
  await shot('1-acilis');
  // Haritanın üstündeki her düğme bütünüyle görünmeli ve dokunulabilmeli
  const blocked = () => state(() => Array.from(document.querySelectorAll('#transport button, #camera button, #looks button, #tabs button')).filter((b) => {
    const r = b.getBoundingClientRect();
    if (!r.width) return false;
    return ![[r.left + 3, r.top + 6], [r.right - 3, r.bottom - 6], [(r.left + r.right) / 2, (r.top + r.bottom) / 2]].every(([x, y]) => b.contains(document.elementFromPoint(x, y)))
      || b.scrollWidth > b.clientWidth + 1 || r.height < 40;
  }).map((b) => b.textContent.trim() || b.id));
  assert.deepEqual(await blocked(), [], 'kapanan ya da kesilen düğme var');
  // Haritanın üstündeki kutular düğmelerin altına girmemeli
  const clash = () => state(() => {
    const box = (e) => e.getBoundingClientRect(), hit = (a, b) => a.width && b.width && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    const over = ['#hint', '#legend'].map((q) => document.querySelector(q)), under = ['#looks', '#camera', '#transport'].map((q) => document.querySelector(q));
    return over.reduce((l, o) => l.concat(under.filter((u) => hit(box(o), box(u))).map((u) => `${o.id}-${u.id}`)), hit(box(over[0]), box(over[1])) ? ['hint-legend'] : []);
  });
  assert.deepEqual(await clash(), [], 'harita üstündeki kutular çakışıyor');
  const before = await text('result');
  assert.match(before, /dk/);

  // Haritadaki gerçek bir yolun, açıkta kalan ekran yeri
  const road = (near) => page.evaluate((n) => {
    const { sim, view } = window.__sim, r = document.getElementById('view').getBoundingClientRect();
    let best = null;
    const signs = Array.from(document.querySelectorAll('.sign'), (s) => s.getBoundingClientRect());
    const free = (X, Y) => signs.every((s) => X < s.left - 18 || X > s.right + 18 || Y < s.top - 18 || Y > s.bottom + 18); // parmak yandaki tabelaya değmesin
    for (const e of sim.graph.edges) {
      if (e.cls > 2) continue;
      const [x, y] = view.project(e.pts[0], e.pts[1], 0), d = Math.hypot(x - n[0], y - n[1]), X = r.left + x * r.width, Y = r.top + y * r.height;
      if ((!best || d < best.d) && free(X, Y) && document.elementFromPoint(X, Y)?.tagName === 'CANVAS') best = { d, x: X, y: Y };
    }
    return best;
  }, near);
  const tap = (p) => (touch ? page.touchscreen.tap(p.x, p.y) : page.mouse.click(p.x, p.y));
  const piles = () => state(() => window.__sim.debris.length);
  const at = await road([0.5, 0.45]);
  await tap(at);
  assert.equal(await piles(), 1, 'dokununca enkaz düşmeli');
  assert.equal(await page.isHidden('#hint'), true, 'ipucu ilk enkazdan sonra kaybolmalı');
  await tap(at);
  assert.equal(await piles(), 0, 'yeniden dokununca kalkmalı');
  if (!touch) { // sürüklemek enkaz bırakmamalı
    await page.mouse.move(at.x, at.y); await page.mouse.down(); await page.mouse.move(at.x + 80, at.y + 30, { steps: 5 }); await page.mouse.up();
    assert.equal(await piles(), 0, 'sürükleme enkaz bırakmamalı');
  }

  // Simülasyon
  await page.click('#random'); await page.click('#random'); await page.click('#coast');
  assert.equal(await piles(), 20);
  assert.notEqual(await text('result'), before);
  await page.click('#speeds button:last-child');
  await page.click('#play');
  await page.waitForFunction(() => window.__sim.sim.time > 200, null, { timeout: 90000 });
  await page.click('#play');
  const [shown, time] = await state(() => [document.getElementById('clock').textContent, window.__sim.sim.time]);
  assert.equal(shown, `${String(Math.floor(time / 60)).padStart(2, '0')}:${String(Math.floor(time % 60)).padStart(2, '0')}`, 'duraklatınca saat güncel olmalı');
  await shot('2-senaryo');
  await state(() => { const { sim } = window.__sim; for (let i = 0; i < 400; i++) sim.step(20); });
  await page.click('#play'); // bitişi fark etmesi için bir an oynat
  await page.waitForFunction(() => /Baştan izle|Duraklat/.test(document.getElementById('play').textContent));
  await page.click('#restart');
  assert.equal(await state(() => window.__sim.sim.time), 0, 'başa al');
  await page.click('#clear');
  assert.equal(await text('result'), before, 'temizleyince ilk sonuca dönmeli');

  // Haritayı renklendirme
  for (const [layer, rows] of [['time', 5], ['risk', 3], ['low', 1]]) {
    await page.click(`#layers [data-layer=${layer}]`);
    assert.equal(await page.locator('#legend span').count(), rows, `${layer} açıklaması`);
    assert.equal(await page.isVisible('#legend'), true);
    assert.deepEqual(await clash(), [], `${layer} açıklaması düğmelerle çakışıyor`);
    await settle(300);
    if (layer !== 'low') await shot(`2-katman-${layer}`);
  }
  await page.click('#layers [data-layer=low]');
  assert.equal(await page.isHidden('#legend'), true, 'ikinci basışta renklendirme kapanmalı');

  // Görünümler
  await page.click('#uydu'); await settle();
  await shot('3-uydu');
  await page.click('#maket');
  await page.click('#home');

  // Kişisel plan: konumla, sonra haritaya dokunarak
  await page.click('#t-plan'); await settle();
  assert.equal(await page.isVisible('#hint'), true);
  await page.click('#locate');
  await page.waitForFunction(() => window.__sim.plan.home);
  await settle();
  const byGps = await text('planResult');
  assert.match(byGps, /.+, evinden yürüyerek yaklaşık \d+\sdk/);
  assert.equal(await state(() => window.__sim.plan.risky(window.__sim.plan.chosen)), false, 'önce denizden uzak alan önerilmeli');
  await shot('4-plan');
  assert.ok(await page.locator('#planWhy li').count() >= 4, 'önerinin nedenleri yazmalı');
  assert.equal(await page.isHidden('#planAuto'), true);
  await state(() => { const signs = document.querySelectorAll('.sign'); signs[(window.__sim.plan.chosen + 5) % signs.length].click(); });
  assert.notEqual(await text('planResult'), byGps, 'tabelaya dokununca o alanın yolu gelmeli');
  await page.click('#planAuto');
  assert.equal(await text('planResult'), byGps, 'öneriye geri dönmeli');
  if (out && viewport.width < 760) await page.screenshot({ path: `${out}/${name}-4-plan-tam.png`, fullPage: true });
  await page.evaluate(() => window.scrollTo(0, 0));
  await tap(await road([0.5, 0.35]));
  assert.notEqual(await state(() => window.__sim.plan.home.join()), '', 'dokununca ev taşınmalı');
  await page.click('#walkers button:nth-child(3)');
  assert.equal(await page.isVisible('#planWheel'), true);
  const shared = await state(() => window.__sim.plan.text());
  assert.match(shared, /Buluşma yeri: .+\nYol: .+\nOraya gidemezsek: .+\nHarita: https:\/\/www\.openstreetmap\.org\/\S+\nAcil çağrı: 112$/);

  // Rehber
  await page.click('#t-guide');
  assert.equal(await page.getAttribute('#call', 'href'), 'tel:112');
  await page.click('#bag li:first-child label');
  await shot('5-rehber');
  if (out && viewport.width < 760) await page.screenshot({ path: `${out}/${name}-5-rehber-tam.png`, fullPage: true });

  // Yeniden açınca ev, çanta ve görünüm hatırlanmalı
  await page.reload();
  await page.waitForFunction(() => window.__sim?.view, null, { timeout: 60000 });
  assert.ok(await state(() => window.__sim.plan.home), 'ev hatırlanmalı');
  await page.click('#t-guide');
  assert.equal(await page.isChecked('#bag li:first-child input'), true, 'çanta işareti hatırlanmalı');
  await page.click('#t-sim');

  if (!old) { // elle 2B'ye geçiş ve ekran kartı bağlantısının kopması
    await page.click('#flat'); await settle();
    assert.equal(await page.isHidden('#turn'), true);
    await shot('6-2b');
    await page.click('#flat');
    await page.waitForFunction(() => !document.getElementById('turn').hidden);
    await state(() => window.__sim.view.canvas.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext());
    await page.waitForFunction(() => document.getElementById('turn').hidden, null, { timeout: 5000 });
  }
  const wide = await state(() => document.documentElement.scrollWidth - innerWidth);
  assert.ok(wide <= 0, `yatay taşma ${wide}px`);
  assert.deepEqual(errors, []);
  await browser.close();
  console.log(`${name}: tamam`);
}

const results = await Promise.allSettled(CASES.filter((c) => !only || c.name === only).map(check));
for (const r of results) if (r.status === 'rejected') { console.error(r.reason); process.exitCode = 1; }
process.exit();
