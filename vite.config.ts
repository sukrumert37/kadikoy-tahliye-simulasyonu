import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// Çıktı tek HTML dosyasıdır: harita verisi dahil her şey içindedir.
export default defineConfig({ base: './', plugins: [viteSingleFile()], build: { target: 'es2022', chunkSizeWarningLimit: 3000 } });
