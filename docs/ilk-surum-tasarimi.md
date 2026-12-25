# Kadıköy tahliye simülasyonu: tasarım (ilk sürüm)

> 24 Aralık 2026 tarihli ilk sürümün belgesidir. Güncel durum için [README](../README.md).

**Neden:** Kariyer portföyü. 30 saniyede anlaşılan, kodu da incelenmeye değer bir demo.
İleride 50.000 kişiye, başka ilçelere ve uzman doğrulamasına açılabilmeli.

**Ne:** Tarayıcıda Kadıköy merkezinin 3B haritası. 1.000 kişi binalardan çıkıp en çabuk
ulaşılan toplanma alanına yürür. Kullanıcı yola enkaz bırakır, tahliye süresinin nasıl
değiştiğini görür.

## Hedefler
- Yollar, binalar, kıyı ve parklar gerçek OpenStreetMap verisi.
- Enkaz bırakınca rotalar anında yeniden hesaplanır; "engelsiz" durumla karşılaştırılır.
- Simülasyon çekirdeği görüntüden bağımsız ve testli.
- Tek HTML dosyası olarak yayınlanabilir; telefonda da çalışır.

## Bu sürümde yok
Kalabalık sıkışması, alan kapasitesi, arazi eğimi, bina hasarı modeli, otomatik ilçe seçimi.

## Olmaması gereken
Gerçek tahliye aracı gibi sunulması. Resmî toplanma alanı listesi değil, haritadaki büyük
park ve okullar kullanılır; ekranda bu açıkça yazar.

## Kurallar
- Yürüme hızı kişiye göre: ortalama 1,34 m/sn, sapma 0,26, sınır 0,6-2,0. Merdivende hız yarıya iner.
- Binadan çıkış gecikmesi 0-120 sn (varsayım).
- Kişiler binalara taban alanı × kat sayısı oranında dağıtılır. Kat etiketi yoksa tahmin edilir.
- Enkaz 15 m yarıçaplı bir dairedir; içinden geçen bütün yolları (kaldırım dahil) keser.
- Kıyıdaki parklar için tsunami riski olduğundan kullanıcı toplanma alanını da kapatabilir.
- Aynı tohum, aynı sonuç: karşılaştırma aynı 1.000 kişiyle yapılır.

## Yaklaşımlar
| Yol | Artı | Eksi |
|---|---|---|
| **TypeScript + three.js, bağımsız çekirdek (seçilen)** | Testli, büyütülebilir, linkle paylaşılır | Kurulumu biraz daha uzun |
| Oyun motoru (Unity/Godot) | Hazır araçlar | Ağır web çıktısı, veri hattı dışarıda |
| Tek dosya düz JavaScript | En hızlı | İkinci sürümde dağılır, kod olarak zayıf vitrin |
