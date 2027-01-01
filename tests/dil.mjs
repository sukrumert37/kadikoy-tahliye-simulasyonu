// İngilizce ve Arapça ekranlar: npm run build && node tests/dil.mjs [ekran-görüntüsü-klasörü]
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright');
const out = process.argv[2], url = new URL('../dist/index.html', import.meta.url).href;
const browser = await chromium.launch();
const NAMES = { en: 'English', ar: 'العربية' };

/** Görünen ama çevrilmemiş yazılar: yer adları, kaynak kurum adları ve adresler ayıklandıktan sonra kalan Türkçe (Arapçada her Latin sözcük) */
const leftovers = (page, lang) => page.evaluate((l) => {
  const { map } = window.__sim, names = new Set([...map.names, ...map.areas.map((a) => a.name), ...map.places.map((p) => p[0]), ...map.outside.map((p) => p.name || p[0]), ...Array.from(document.querySelectorAll('#quarter option'), (o) => o.textContent)].filter(Boolean));
  const sorted = Array.from(names).sort((a, b) => b.length - a.length), found = [];
  const clean = (s) => { s = s.replace(/https?:\S+/g, ''); for (const n of sorted) if (s.includes(n)) s = s.split(n).join(' '); return s.replace(/Kadıköy|Terminal|AFAD|e-Devlet|turkiye\.gov\.tr|OpenStreetMap|Copernicus|CC BY|[23]D/g, ' '); };
  const walk = (n) => {
    if (n.nodeType === 3) { const s = clean(n.nodeValue); if (l === 'ar' ? /[A-Za-zçğıöşü]{2}/i.test(s) : /[çğıöşüÇĞİÖŞÜ]|\b(ve|bir|yol|evin|değil|daha|dk|sn)\b/.test(s)) found.push(n.nodeValue.trim()); return; }
    if (n.nodeType !== 1 || n.hasAttribute('data-tr') || /^(SCRIPT|STYLE|OPTION)$/.test(n.tagName)) return;
    for (const a of ['aria-label', 'alt']) if (n.hasAttribute(a)) { const s = clean(n.getAttribute(a)); if (l === 'ar' ? /[A-Za-zçğıöşü]{2}/i.test(s) : /[çğıöşüÇĞİÖŞÜ]/.test(s)) found.push(`[${a}] ${n.getAttribute(a)}`); }
    n.childNodes.forEach(walk);
  };
  walk(document.body);
  return found;
}, lang);
const bad = (page) => page.evaluate(() => {
  const wide = document.documentElement.scrollWidth - innerWidth, seen = [];
  for (const b of document.querySelectorAll('button, a.act, #call, .choice button, h1, h2, li, p, span, label')) {
    const r = b.getBoundingClientRect();
    if (!r.width || b.closest('#labels, [data-tr]:not(#langs)')) continue;
    if (r.left < -1 || r.right > innerWidth + 1 || (b.tagName === 'BUTTON' && b.scrollWidth > b.clientWidth + 1)) seen.push(b.id || b.textContent.trim().slice(0, 40));
  }
  return wide > 0 ? [`yatay taşma ${wide}`, ...seen] : seen;
});

async function check(lang, [name, width, height]) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: width < 760, isMobile: width < 760, geolocation: { latitude: 40.9852, longitude: 29.0268, accuracy: 15 }, permissions: ['geolocation'] });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript(() => { localStorage.setItem('tahliye.2b', '1'); window.print = () => { window.printed = (window.printed || 0) + 1; }; });
  await page.goto(url);
  await page.waitForFunction(() => window.__sim?.view, null, { timeout: 60000 });
  const turkish = await page.evaluate(() => document.getElementById('panel').innerText);
  const look = async (step) => {
    await page.waitForTimeout(250);
    if (out) await page.screenshot({ path: `${out}/${lang}-${name}-${step}.png` });
    assert.deepEqual(await page.evaluate(() => Array.from(window.__dil)), [], `${step}: karşılığı olmayan cümle`);
    assert.deepEqual(await leftovers(page, lang), [], `${step}: çevrilmemiş yazı`);
    assert.deepEqual(await bad(page), [], `${step}: taşan ya da kesilen yazı`);
  };
  const again = (act) => page.evaluate(() => { window.__eski = window.__sim; }).then(act).then(() => page.waitForFunction(() => window.__sim !== window.__eski && document.getElementById('loading').hidden));
  await again(() => page.click(`#langs >> text=${NAMES[lang]}`));
  assert.equal(await page.getAttribute('html', 'lang'), lang);
  assert.equal(await page.isVisible('#draft'), true, 'taslak uyarısı görünmeli');
  assert.equal(await page.isHidden('#t-sim'), true);
  await look('1-acilis');
  await page.click('#locate');
  await page.waitForFunction(() => window.__sim.plan.home);
  await look('2-plan');
  for (const i of [1, 2, 0]) { await page.click(`#walkers button >> nth=${i}`); await look(`2-yuruyen${i}`); }
  // Her alan tek tek seçilir: bütün uyarı ve açıklama cümleleri görünsün
  const count = await page.evaluate(() => window.__sim.map.areas.length);
  for (let i = 0; i < count; i++) {
    await page.evaluate((k) => window.__sim.plan.pick(k), count - 1 - i);
    assert.deepEqual(await leftovers(page, lang), [], `alan ${i}`);
  }
  assert.deepEqual(await page.evaluate(() => Array.from(window.__dil)), []);
  await page.evaluate(() => { const { map, plan } = window.__sim; plan.pick(map.areas.findIndex((a) => a.no === 95)); });
  await page.click('#t-guide'); await look('3-rehber');
  await page.click('#shake'); await look('4-sarsinti');
  await page.click('#ask .act'); await look('5-nerede');
  await page.click('#ask .act >> nth=1'); await look('6-icerde');
  await page.click('#ask .act >> nth=1'); await look('7-enkaz');
  await page.click('#ask button.act'); await look('7-duduk');
  await page.click('#ask .shut');
  await page.click('#go'); await page.click('#ask .act');
  await page.waitForFunction(() => window.__sim.plan.walking);
  await page.waitForTimeout(800);
  assert.match(await page.textContent('#planNote'), lang === 'ar' ? /بدلًا منها/ : /instead/, 'bakılan alanın neden değiştiği yazmalı');
  await look('8-yuruyus');
  // Kaba konum, sonra varış
  await context.setGeolocation({ latitude: 40.9852, longitude: 29.0268, accuracy: 900 }); await page.waitForTimeout(400); await look('8-kaba');
  const there = await page.evaluate(() => { const { map, plan } = window.__sim, a = map.areas.find((k) => k.no === 48), { origin: o, perDegree: d } = map.meta; return plan && { latitude: o[0] + a.c[1] / 10 / d[1], longitude: o[1] + a.c[0] / 10 / d[0], accuracy: 8 }; });
  await context.setGeolocation(there); await page.waitForTimeout(600); await look('9-varis');
  await context.setGeolocation({ latitude: 41.2, longitude: 29.4, accuracy: 10 }); await page.waitForTimeout(600); await look('9-disarida');
  // Türkçeye dönünce sayfa ilk hâline gelmeli
  await page.evaluate(() => { localStorage.removeItem('tahliye.evim'); localStorage.setItem('tahliye.dil', 'tr'); });
  await page.reload();
  await page.waitForFunction(() => window.__sim?.view, null, { timeout: 60000 });
  assert.equal(await page.evaluate(() => document.getElementById('panel').innerText), turkish, 'Türkçe ekran değişmemeli');
  assert.equal(await page.isHidden('#draft'), true);
  assert.deepEqual(errors, []);
  await context.close();
  console.log('ok', lang, name);
}
const SIZES = [['telefon', 390, 844], ['eski-telefon', 320, 568], ['masaustu', 1360, 820]];
const results = await Promise.allSettled(Object.keys(NAMES).flatMap((l) => SIZES.map((s) => check(l, s).catch((e) => { throw new Error(`${l} ${s[0]}: ${e.message}`); }))));
await browser.close();
const failed = results.filter((r) => r.status === 'rejected');
for (const f of failed) console.error('\nHATA', f.reason.message);
process.exit(failed.length ? 1 : 0);
