# Durum

Son güncelleme: 27.12.2026. Her adımdan sonra yenilenir.

## Bitti

- Güvenlik denetimindeki 31 bulgunun kodla çözülebilenleri düzeltildi; 17 güvenlik senaryosu kalıcı sınama oldu (`tests/guvenlik.mjs`).
- Bütün Kadıköy: yedi bölge, konuma göre kendiliğinden geçiş.
- Site yayında: https://sukrumert37.github.io/kadikoy-tahliye-simulasyonu/ `main` dalına her gönderimde sınanır ve yenilenir.
- Tarayıcı ve güvenlik sınamaları GitHub'da da çalışır; geçmeden site yenilenmez.

## 27.12.2026'da bulunan ve düzeltilen hatalar

1. **Alçak alan uyarısız önerilebiliyordu.** Alçak bölge hesabı denizle bağlantıyı yalnızca bölgenin kendi çerçevesinde arıyordu.
   Koşuyolu haritasında Kurbağalıdere çevresi bu yüzden atlanmıştı: denenen 300 evin 47'si alçak bir alana gönderiliyordu.
   Merkezde 6, Göztepe'de 1 ev de etkileniyordu. Şimdi yedi bölgede de 0.
2. **Alçak bölge sınırı dardı.** 10 m, Caddebostan ve Suadiye'de İBB-ODTÜ raporundaki (2020) en kötü su basma oranının altında
   kalıyordu. 12 m, sekiz mahallenin hepsini karşılıyor.
3. **Yükseklikler 10-20 m kaymıştı.** Dosyalar birleştirilirken nokta ızgarasına oturtulmuyordu; yamaçta 11 m'ye varan hata vardı.
4. **"Önüm kapalı" denen yerden geçirebiliyordu.** Kişi kapalı parçanın öbür ucundaki kavşağa dolaşıp gelirse olabiliyordu.
5. **Bir sınama birinci hatayı gizliyordu**, gevşek yazılmıştı. Yerine beş sıkı sınama kondu.
6. Araç yönergesi eksikti (üste düşen elektrik teli, kapalı otopark) ve ilk ekrandaki "tünelde bekleme" sözü iki anlama geliyordu.

Mahalle oranları raporun kendisinden değil, onu elle aktaran açık bir depodan alındı; Gazete Kadıköy'ün rapordan aktardığı
rakamlarla aynı. İBB sitesi bağlantıyı kestiği için raporun aslı açılamadı.

## Sırada

- [ ] İBB'nin tsunami raporunun ve AFAD sayfalarının aslıyla karşılaştırma (27.12.2026'da ikisi de açılmıyordu).
- [ ] AFAD yönergeleri şimdilik Anadolu Ajansı ve Gazete Kadıköy'ün aktardığı metinle karşılaştırıldı.

## İnsan gerektirenler

- Gerçek telefonda GPS, iPhone, mesaj uygulaması, düdüğün sesi, pil.
- AFAD'ın güncel toplanma alanı kaydı.
- Yönergeler ve yol kuralları için afet uzmanı, kişisel veri için KVKK uzmanı incelemesi.
