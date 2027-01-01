// dist/index.html ve yanındaki bölge dosyalarını tek dosyada toplar: dist/kadikoy-tahliye.html
// Bilgisayara ya da telefona kopyalanan bu dosya, internet olmadan Kadıköy'ün ve Ataşehir'in tamamını açar.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const dist = new URL('../dist/', import.meta.url), page = readFileSync(new URL('index.html', dist), 'utf8');
const code = /<script type="module"[^>]*>([\s\S]*?)<\/script>/.exec(page);
if (!code) throw new Error('index.html içinde kod bulunamadı');
const files = readdirSync(dist).filter((f) => /-[\w-]{8}\.(json|jpg)$/.test(f));
if (files.length !== 28) throw new Error(`28 bölge dosyası beklenirken ${files.length} bulundu`);
const blocks = files.map((f) => {
  const bytes = readFileSync(new URL(f, dist));
  const text = f.endsWith('.json') ? deflateSync(bytes, { level: 9 }).toString('base64') : `data:image/jpeg;base64,${bytes.toString('base64')}`;
  return `<script type="text/plain" data-file="${f}">${text}</script>`;
});
// Kod bölgelerden önce gelir ve `async` olduğu için hemen çalışır: harita, dosyanın geri kalanı okunmadan açılır.
const at = page.indexOf(code[0]), rest = page.slice(0, at) + page.slice(at + code[0].length), end = rest.lastIndexOf('</body>');
const all = `${rest.slice(0, end)}<script type="module" async>${code[1]}</script>\n${blocks.join('\n')}\n${rest.slice(end)}`;
writeFileSync(new URL('kadikoy-tahliye.html', dist), all);
console.log(`dist/kadikoy-tahliye.html: ${(all.length / 1e6).toFixed(1)} MB, ${files.length} bölge dosyası içinde`);
