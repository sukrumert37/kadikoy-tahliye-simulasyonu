# Kadıköy tahliye simülasyonu: uygulama planı

> 24 Aralık 2026 tarihli ilk sürümün belgesidir. Güncel durum için [README](../README.md).

**Goal:** Gerçek harita üstünde 1.000 kişilik, enkaz bırakılabilen tahliye simülasyonu.
**Architecture:** Python veri hattı → tek JSON → saf TypeScript çekirdek (`src/sim`) → three.js görünümü ve arayüz.
**Tech Stack:** TypeScript, Vite, Vitest, three.js, Python + shapely.
**Spec:** `docs/ilk-surum-tasarimi.md`

## Review Focus
- Enkazla tamamen kapanan bölge: kişiler donmaz, "yolu kapalı" sayılır, enkaz kalkınca devam eder.
- Enkazın içinde kalan kişi: dışarı çıkabilir.
- Bütün toplanma alanları kapalı: çökme yok, sonuç "ulaşılamıyor".
- Simülasyon bittikten sonra enkaz ekleme: varmış kişinin süresi değişmez.
- Yüksek hızda (60×) büyük zaman adımı: sonuç adım boyuna bağlı değildir.

## Görevler
- [x] **1. Veri:** `tools/build_data.py` → `src/data/kadikoy.json`. Tek bağlı yol ağı, bina, kıyı, alan.
- [x] **2. Ağ ve enkaz:** `src/sim/graph.ts` `buildGraph`, `nearestEdge`, `blockIntervals(graph, debris)`.
- [x] **3. Rota:** `src/sim/routing.ts` `computeRouting(graph, sources, blocks) → {cost, next, area}`.
- [x] **4. Simülasyon:** `src/sim/simulation.ts` `Simulation.step(dt)`, `setClosures`, `forecast()`.
  Testler: tahmin = gerçekleşen, adım boyundan bağımsızlık, Review Focus satırları.
- [x] **5. Görünüm:** `src/render/*`: arazi, bina, yol, kişi, enkaz, alan etiketi.
- [x] **6. Arayüz:** `src/ui/*`, `src/main.ts`: saat, sayaç, karşılaştırma, eğri, araçlar.
- [x] **7. Sınama ve yayın:** tarayıcıda masaüstü ve telefon görüntüsü, tek dosya çıktı, README.
