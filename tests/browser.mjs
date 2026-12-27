// Yayınlanan dosyayı gerçek tarayıcıda sınar: npm run build && node tests/browser.mjs [ekran-görüntüsü-klasörü] [sınama adı]
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright');
const [out, only] = process.argv.slice(2);
const HOME = { latitude: 40.9852, longitude: 29.0268 };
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
  const context = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch, geolocation: HOME, permissions: ['geolocation'] });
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
  const blocked = () => state(() => Array.from(document.querySelectorAll('#transport button, #camera button, #looks button, #tabs button, #nowRow > *')).filter((b) => {
    const r = b.getBoundingClientRect();
    if (!r.width) return false;
    return ![[r.left + 3, r.top + 6], [r.right - 3, r.bottom - 6], [(r.left + r.right) / 2, (r.top + r.bottom) / 2]].every(([x, y]) => b.contains(document.elementFromPoint(x, y)))
      || b.scrollWidth > b.clientWidth + 1 || r.height < 40;
  }).map((b) => b.textContent.trim() || b.id));
  assert.deepEqual(await blocked(), [], 'kapanan ya da kesilen düğme var');
  // Haritanın üstündeki kutular düğmelerin altına girmemeli
  const clash = () => state(() => {
    const box = (e) => e.getBoundingClientRect(), hit = (a, b) => a.width && b.width && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    const over = ['#hint', '#legend', '#trial'].map((q) => document.querySelector(q)), under = ['#looks', '#camera', '#transport'].map((q) => document.querySelector(q));
    return over.reduce((l, o) => l.concat(under.filter((u) => hit(box(o), box(u))).map((u) => `${o.id}-${u.id}`)), [[0, 1], [0, 2], [1, 2]].filter(([i, j]) => hit(box(over[i]), box(over[j]))).map(([i, j]) => `${over[i].id}-${over[j].id}`));
  });
  assert.deepEqual(await clash(), [], 'harita üstündeki kutular çakışıyor');
  // Açılışta plan ve acil düğmeler gelir; deneme ayrı sekmededir ve deneme olduğu yazar
  assert.equal(await page.isVisible('#p-plan'), true);
  assert.equal(await page.isHidden('#transport'), true);
  await page.click('#t-sim'); await settle(300);
  assert.equal(await page.isVisible('#trial'), true);
  assert.deepEqual(await blocked(), [], 'deneme sekmesinde kapanan ya da kesilen düğme var');
  assert.deepEqual(await clash(), [], 'deneme sekmesinde kutular çakışıyor');
  await shot('2-deneme');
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
  for (const [layer, rows] of [['time', 5], ['risk', 3], ['evac', 1], ['low', 1]]) {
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
  assert.ok(await page.locator('#planWhy li').count() >= 2, 'önerinin nedenleri yazmalı');
  assert.equal(await page.isHidden('#planAuto'), true);
  await state(() => { const signs = document.querySelectorAll('.sign'); signs[(window.__sim.plan.chosen + 5) % signs.length].click(); });
  assert.notEqual(await text('planResult'), byGps, 'tabelaya dokununca o alanın yolu gelmeli');
  await page.click('#planAuto');
  assert.equal(await text('planResult'), byGps, 'öneriye geri dönmeli');
  if (out && viewport.width < 760) await page.screenshot({ path: `${out}/${name}-4-plan-tam.png`, fullPage: true });
  await page.evaluate(() => window.scrollTo(0, 0));
  const gpsHome = await state(() => window.__sim.plan.home.join());
  await state(() => window.__sim.plan.say('eski uyarı'));
  await tap(await road([0.5, 0.35]));
  assert.notEqual(await state(() => window.__sim.plan.home.join()), gpsHome, 'dokununca ev taşınmalı');
  assert.equal(await page.isHidden('#planNote'), true, 'ev seçilince eski uyarı silinmeli');
  await page.click('#walkers button:nth-child(3)');
  assert.equal(await page.isVisible('#planWheel'), true);
  const shared = await state(() => window.__sim.plan.text());
  assert.match(shared, /Buluşma yeri: .+\nYol: .+\nOraya gidemezsek: .+\nAlan listesi 24\.04\.2025.+garanti değil\.\nHarita: https:\/\/www\.openstreetmap\.org\/\S+\nAcil çağrı: 112$/);

  // Aile: yakının telefonu, mesaj ve yazdırılan sayfa
  await page.fill('#kinName', '<b>Ayşe</b>'); await page.fill('#kinPhone', '0555 000 00 00');
  await state(() => { window.print = () => { window.printed = (window.printed || 0) + 1; }; });
  await page.click('#print');
  await page.waitForFunction(() => window.printed === 1);
  const sheet = await state(() => ({ text: document.getElementById('sheet').textContent, tags: document.querySelectorAll('#sheet b').length, w: document.querySelector('#sheet img').naturalWidth }));
  assert.match(sheet.text, /Buluşma yeri.+Evden .+<b>Ayşe<\/b>, 0555 000 00 00/);
  assert.equal(sheet.tags, 0, 'yazılan ad sayfaya kod olarak girmemeli');
  assert.ok(sheet.w >= 1000, 'yazdırılan harita resmi oluşmalı');
  await page.emulateMedia({ media: 'print' });
  assert.equal(await page.isVisible('#map'), false);
  assert.equal(await page.isVisible('#sheet'), true);
  if (out && name === 'masaustu') await page.pdf({ path: `${out}/plan.pdf`, preferCSSPageSize: true, format: 'A4' });
  await page.emulateMedia({ media: null });
  assert.equal(await page.isVisible('#sheet'), false);
  assert.match(await state(() => window.__sim.plan.fineText(false)), /^İyiyim\. Buluşma yerimiz: .+\.$/);

  const setOff = async () => { await page.click('#go'); await page.click('text=Dışarıdayım, yolu göster'); };
  // Yola çıkınca: konum izlenir, hayalî enkaz sayılmaz, "önüm kapalı" yolu değiştirir
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.click('#walkers button:nth-child(1)');
  await setOff();
  await page.waitForFunction(() => /kaldı/.test(document.getElementById('planResult').textContent));
  assert.equal(await page.isHidden('#planHome'), true);
  assert.match(await text('walkWay'), /^Şimdi .+\./);
  assert.equal(await page.isVisible('#shake'), true, 'artçıda yönerge bir dokunuş uzakta olmalı');
  await settle();
  await shot('7-yolda');
  const route = () => state(() => JSON.stringify(window.__sim.plan.walk.plan.way));
  const straight = await route();
  await page.click('#walkBlocked');
  assert.notEqual(await route(), straight, 'önüm kapalı deyince yol değişmeli');
  await settle(300);
  await shot('8-kapali');
  assert.match(await state(() => window.__sim.plan.fineText(false)), /alanına yürüyorum\.$/);
  assert.match(await state(() => window.__sim.plan.fineText(true)), /alanına yürüyorum\. Konumum: https/);
  const goal = await state(() => { // alanın içindeki bir noktaya yürü
    const { plan, map } = window.__sim, { origin, perDegree } = map.meta, a = map.areas[plan.walk.target];
    return { latitude: origin[0] + a.c[1] / 10 / perDegree[1], longitude: origin[1] + a.c[0] / 10 / perDegree[0] };
  });
  await context.setGeolocation(goal);
  await page.waitForFunction(() => /toplanma alanındasın/.test(document.getElementById('planResult').textContent));
  assert.match(await state(() => window.__sim.plan.fineText(false)), /toplanma alanındayım\./);
  // Varınca başka alan seçilirse konum izlenmeye devam etmeli
  const other = await state(() => { // köprüsüz gidilebilen başka bir alan
    const { plan } = window.__sim, signs = Array.from(document.querySelectorAll('.sign')), from = plan.walk.target;
    for (let i = 0; i < signs.length; i++) { if (i === from) continue; signs[i].click(); if (plan.walk.target === i) return i; }
    return -1;
  });
  assert.ok(other >= 0, 'elle başka alan seçilebilmeli');
  await page.waitForFunction(() => /kaldı/.test(document.getElementById('planResult').textContent));
  const far = await text('planResult');
  await context.setGeolocation(HOME);
  await page.waitForFunction((t) => document.getElementById('planResult').textContent !== t, far, { timeout: 8000 });
  await page.click('#walkEnd');
  assert.equal(await page.isVisible('#planHome'), true);
  assert.match(await text('planResult'), /evinden yürüyerek/);
  await context.setGeolocation({ latitude: 41.2, longitude: 29.5 }); // harita dışı
  await settle(2200); // önceki konum bu süre geçerli sayılır
  await setOff();
  await page.waitForFunction(() => /Haritanın dışındasın/.test(document.getElementById('planResult').textContent));
  assert.equal(await page.isHidden('#walkBlocked'), true);
  assert.equal(await state(() => window.__sim.plan.fineText(false)), 'İyiyim.', 'harita dışındayken yanlış yer yazılmamalı');
  await context.setGeolocation(HOME); // haritaya dönünce yol gelmeli
  await page.waitForFunction(() => /kaldı/.test(document.getElementById('planResult').textContent));
  await context.setGeolocation({ ...HOME, accuracy: 70 });
  await page.waitForFunction(() => /yanılabilir/.test(document.getElementById('planNote').textContent));
  await context.setGeolocation(HOME);
  await page.waitForFunction(() => document.getElementById('planNote').hidden, null, { timeout: 5000 });
  await page.click('#walkEnd');

  // Rehber
  await page.click('#t-guide');
  assert.equal(await page.getAttribute('#call', 'href'), 'tel:112');
  await page.click('#bag li:first-child label');
  await page.click('#today li:nth-child(2) label');
  await page.click('#whistle');
  assert.equal(await text('whistle'), 'Düdüğü durdur');
  await page.click('#whistle');
  assert.equal(await text('whistle'), 'Düdük sesi çal');
  await shot('5-rehber');
  if (out && viewport.width < 760) await page.screenshot({ path: `${out}/${name}-5-rehber-tam.png`, fullPage: true });

  // Yeniden açınca ev, çanta ve görünüm hatırlanmalı
  await page.reload();
  await page.waitForFunction(() => window.__sim?.view, null, { timeout: 60000 });
  assert.ok(await state(() => window.__sim.plan.home), 'ev hatırlanmalı');
  await page.click('#t-guide');
  assert.equal(await page.isChecked('#bag li:first-child input'), true, 'çanta işareti hatırlanmalı');
  assert.equal(await page.isChecked('#today li:nth-child(2) input'), true, 'yapılacaklar hatırlanmalı');
  assert.equal(await page.inputValue('#kinPhone'), '0555 000 00 00');
  await page.click('#t-sim');

  if (!old) { // elle 2B'ye geçiş ve ekran kartı bağlantısının kopması
    const built = await state(async () => { // eski 3B ekran kapanırken harita ikinci kez kurulmamalı
      const seen = new Set([window.__sim.view]);
      document.getElementById('flat').click();
      for (let i = 0; i < 40; i++) { seen.add(window.__sim.view); await new Promise((r) => setTimeout(r, 10)); }
      return seen.size - 1;
    });
    assert.equal(built, 1, '2B harita bir kez kurulmalı');
    await settle();
    assert.equal(await page.isHidden('#turn'), true);
    await shot('6-2b');
    if (!touch) { // haritadan panele taşan sürükleme sonraki dokunmayı bozmamalı
      const m = await page.locator('#map').boundingBox(), x = m.x + m.width / 2, y = m.y + m.height / 2;
      await page.mouse.move(x, y); await page.mouse.down();
      await page.mouse.move(viewport.width - 20, viewport.height - 20, { steps: 4 }); await page.mouse.up();
      await settle(400);
      const n = await state(() => window.__sim.debris.length);
      await tap(await road([0.5, 0.5]));
      assert.equal(await state(() => window.__sim.debris.length), n + 1, 'dışarıda bırakılan sürüklemeden sonra dokunma çalışmalı');
    }
    // Yaklaşılan yer 2B ile 3B arasında korunmalı
    await page.click('#zoomIn'); await page.click('#zoomIn'); await page.click('#zoomIn'); await settle(400);
    const spot = await state(() => window.__sim.view.where());
    await page.click('#flat');
    await page.waitForFunction(() => !document.getElementById('turn').hidden);
    await settle(300);
    const kept = await state(() => window.__sim.view.where());
    assert.ok(Math.hypot(kept[0] - spot[0], kept[1] - spot[1]) < 30 && Math.abs(kept[2] / spot[2] - 1) < 0.05, `yer korunmalı: ${spot} → ${kept}`);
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
