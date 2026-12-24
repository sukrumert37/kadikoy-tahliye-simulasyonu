// Yayınlanan dosyayı gerçek tarayıcıda sınar: npm run build && node tests/browser.mjs [ekran-görüntüsü-klasörü]
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright');
const out = process.argv[2];
const url = new URL('../dist/index.html', import.meta.url).href;
const browser = await chromium.launch();

for (const [name, viewport, touch] of [['masaustu', { width: 1360, height: 820 }, false], ['yan-panel', { width: 720, height: 900 }, false], ['telefon', { width: 390, height: 844 }, true]]) {
  const page = await browser.newPage({ viewport, hasTouch: touch, isMobile: touch });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && !/ERR_|Failed to load/.test(m.text()) && errors.push(m.text()));
  await page.goto(url);
  await page.waitForFunction(() => window.__sim, null, { timeout: 60000 });
  await page.waitForTimeout(1500);
  const shot = async (s) => out && page.screenshot({ path: `${out}/${name}-${s}.png` });
  await shot('1-acilis');
  const before = await page.textContent('#result');
  assert.match(before, /dk/);

  // Haritadaki gerçek bir yolun ekrandaki yerine dokun
  const at = await page.evaluate(() => {
    const { sim, scene } = window.__sim, r = document.getElementById('view').getBoundingClientRect();
    let best = null;
    for (const e of sim.graph.edges) {
      if (e.cls > 2) continue;
      const [x, y] = scene.project(e.pts[0], e.pts[1], 0), d = Math.hypot(x - 0.5, y - 0.45);
      if (!best || d < best.d) best = { d, x: r.left + x * r.width, y: r.top + y * r.height };
    }
    return best;
  });
  const press = () => (touch ? page.touchscreen.tap(at.x, at.y) : page.mouse.click(at.x, at.y));
  await press();
  assert.equal(await page.evaluate(() => window.__sim.debris.length), 1, 'dokununca enkaz düşmeli');
  await press();
  assert.equal(await page.evaluate(() => window.__sim.debris.length), 0, 'yeniden dokununca kalkmalı');
  // Sürüklemek enkaz bırakmamalı
  if (!touch) {
    await page.mouse.move(at.x, at.y); await page.mouse.down(); await page.mouse.move(at.x + 80, at.y + 30, { steps: 5 }); await page.mouse.up();
    assert.equal(await page.evaluate(() => window.__sim.debris.length), 0, 'sürükleme enkaz bırakmamalı');
  }

  await page.click('#random'); await page.click('#random'); await page.click('#coast');
  assert.equal(await page.evaluate(() => window.__sim.debris.length), 20);
  assert.notEqual(await page.textContent('#result'), before);
  await page.click('#speeds button:last-child');
  await page.click('#play');
  await page.waitForFunction(() => window.__sim.sim.time > 200, null, { timeout: 60000 });
  await shot('2-senaryo');
  await page.evaluate(() => { const { scene } = window.__sim; scene.controls.target.set(-200, 0, -200); scene.camera.position.set(-330, 260, 60); });
  await page.waitForTimeout(600);
  await shot('3-yakin');
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert.ok(wide <= 0, `yatay taşma ${wide}px`);
  if (out && viewport.width < 760) await page.screenshot({ path: `${out}/${name}-4-tam.png`, fullPage: true });
  // Sonuna kadar hızla ilerlet: ekran "Baştan izle" demeli
  await page.evaluate(() => { const { sim } = window.__sim; for (let i = 0; i < 400; i++) sim.step(20); });
  await page.waitForFunction(() => document.getElementById('play').textContent === 'Baştan izle', null, { timeout: 10000 });
  await page.click('#clear');
  assert.deepEqual(errors, []);
  console.log(`${name}: tamam`);
  await page.close();
}
await browser.close();
