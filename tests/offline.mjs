// İnternetsiz çalışmayı sınar: npm run build && node tests/offline.mjs
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright');
const dist = new URL('../dist/', import.meta.url);
const browser = await chromium.launch();

const works = async (page) => {
  await page.waitForFunction(() => window.__sim, null, { timeout: 60000 });
  await page.evaluate(() => document.fonts.ready);
  assert.ok(await page.evaluate(() => [...document.fonts].some((f) => f.family === 'Overpass' && f.status === 'loaded')), 'yazı tipi yüklenmeli');
  assert.match(await page.textContent('#state'), /Harita \d\d\.\d\d\.\d{4}, alan listesi/);
  await page.click('#t-sim');
  await page.click('#random');
  await page.click('#play');
  await page.waitForFunction(() => window.__sim.sim.time > 10, null, { timeout: 60000 });
};

// 1. İndirilen tek dosya, ağ tamamen kapalı
{
  const ctx = await browser.newContext({ offline: true });
  const page = await ctx.newPage(), outside = [], errors = [];
  page.on('request', (r) => /^https?:/.test(r.url()) && outside.push(r.url()));
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(new URL('index.html', dist).href);
  await works(page);
  assert.deepEqual(outside, [], 'dışarıya istek olmamalı');
  assert.deepEqual(errors, []);
  await ctx.close();
  console.log('tek dosya, ağ kapalı: tamam');
}

// 2. Web adresi: bir kez açılır, sunucu ve ağ gider, sayfa yeniden açılır
{
  const types = { html: 'text/html', js: 'text/javascript', webmanifest: 'application/manifest+json', png: 'image/png' };
  const server = createServer(async (q, r) => {
    const f = q.url === '/' ? 'index.html' : q.url.slice(1);
    try { r.writeHead(200, { 'content-type': types[f.split('.').pop()] }).end(await readFile(new URL(f, dist))); } catch { r.writeHead(404).end(); }
  }).listen(0);
  const url = `http://localhost:${server.address().port}/`;
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(url);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  server.close(); server.closeAllConnections();
  await ctx.setOffline(true);
  await page.goto('about:blank');
  await page.goto(url);
  await works(page);
  await ctx.close();
  console.log('web adresi, ikinci açılış ağsız: tamam');
}
await browser.close();
