import { defineConfig } from 'vitest/config';
import { viteSingleFile } from 'vite-plugin-singlefile';

// Eski telefonlar için söz dizimi ve stiller geriye çevrilir (iOS 12, Android 7 dönemi).
const OLD = ['es2018', 'safari12', 'chrome64'];

// index.html kod, yazı tipi ve Merkez haritasıyla tek başına çalışır; öteki bölgelerin dosyaları yanında durur ve
// gerekince yüklenir. Hepsini tek dosyada toplayan sürümü tools/tek-dosya.mjs üretir.
export default defineConfig({
  base: './', plugins: [viteSingleFile()],
  test: { testTimeout: 30000 }, // yüzlerce ev denenir; yoğun makinede varsayılan 5 saniye yetmiyor
  build: { target: OLD, cssTarget: OLD.slice(1), chunkSizeWarningLimit: 4000 },
  // Kod sayfanın içine gömüldüğü için dosya yolları sayfaya göre yazılır.
  experimental: { renderBuiltUrl: (file, { hostType }) => (hostType === 'js' ? { runtime: JSON.stringify(`./${file}`) } : { relative: true }) },
});
