import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// Eski telefonlar için söz dizimi ve stiller geriye çevrilir (iOS 12, Android 7 dönemi).
const OLD = ['es2018', 'safari12', 'chrome64'];

// Çıktı tek HTML dosyasıdır: harita verisi, uydu resmi ve yazı tipi dahil her şey içindedir.
export default defineConfig({ base: './', plugins: [viteSingleFile()], build: { target: OLD, cssTarget: OLD.slice(1), chunkSizeWarningLimit: 4000 } });
