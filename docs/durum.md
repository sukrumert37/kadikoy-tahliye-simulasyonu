# Durum

Son güncelleme: 01.01.2027. Her adımdan sonra yenilenir.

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

## 27.12.2026: toplanma alanı listesi 2025'e geçti

- Kaymakamlığın 18.10.2021 listesi yerine Kadıköy Belediyesinin afet sitesindeki 24.04.2025 listesi kullanılıyor. 2026 tarihli resmî
  liste arandı (belediye, Kaymakamlık, açık veri portalı, web), bulunamadı; belediyenin sitesi hâlâ 2025 dosyasına bağlantı veriyor.
- Çıkan: Eski Bostancı pazar yeri, Şehit Orhun Göytan İlkokulu. Eklenen: Raket Tenis Kulübü (alçakta, önerilmez),
  İhsan Sungu İlkokulu. İkisi de belediyenin haritasında çizili. 11 alanın adı değişti; öbür alanların sınırı aynı.
- Türk Kadınlar Birliği Parkı'nın yeri haritada adıyla yazmıyor, "tahmin" sayıldı ve önerilmiyor.
- AFAD'ın iki sayfası bu kez okundu (28.02.2018 ve 19.03.2018 tarihli); uygulamadaki yönergelerle çelişki bulunmadı (01.01.2027'de eksik olduğu görüldü, aşağıda). AFAD'ın sunucusu ara
  sertifikasını göndermiyor, bu yüzden bazı araçlar bağlanamıyor.

- 28.12.2026 kontrolünde bulunan hata: Özgecan Aslan Parkı (belediyenin Yeşilçeşme spor alanı) geçişte "park" yapılmıştı, "kapısı kilitli
  olabilir" uyarısı kalkmış ve öne geçmişti. Türü yeniden spor; sınaması eklendi.

- 29.12.2026: yol verilemeyen evler incelendi. Uygulamanın o evde açacağı bölgeyle ölçülünce 19.320 evin 222'si (%1,1) haritadaki
  sokaklara 50 m'den uzak; çoğu kapısı özel sitelerin içinde ya da çevresinde çizili yol yok. Ayrıca denenen 6.300 başlangıcın 22'sinde (%0,35) yol
  yalnızca köprüden, tünelden geçiyor ya da hiç yok. Yol uydurulmuyor; sokağa uzak yerde en yakın sokağın adı, uzaklığı ve yönü yazılıyor, harita
  çevreye yaklaşıyor.

- 01.01.2027: harita OpenStreetMap'in o günkü hâline yenilendi. Yedi bölgede alanların sayısı, yeri, rakımı aynı; alçak bölge yalnızca Göztepe'de 0,4 hektar
  değişti. Eski ve yeni haritada aynı 4.361 evden yol istendi: yolunu kaybeden ev yok, önerilen alanı değişen 1 ev var (daha yakını bulundu).
  Bu karşılaştırmada bir hata çıktı ve düzeltildi: yanından yol geçmeyen Öğretmenler Parkı'nın girişi, arkadaki yeni çizilmiş servis yoluna
  kayıyordu. Artık az ötede sokak varsa giriş sokağa bağlanır; sınaması eklendi.
- 01.01.2027: belediyenin sitesindeki liste yeniden indirildi, 24.04.2025 dosyasıyla bayt bayt aynı. Kaymakamlık hâlâ 2021 listesine bağlantı veriyor.

- 01.01.2027: yönergeler AFAD metniyle cümle cümle karşılaştırıldı, üç eksik bulundu ve düzeltildi. En önemlisi: AFAD, bina, ağaç, direk ya da üst geçit
  yanındaki araçtan inip açık alana gidilmesini söylüyor; uygulamanın ilk ekranı binadan söz etmeden "içinde bekle" diyordu. Öbürleri: yatakta devrilebilecek eşya varsa
  güvenli yere geçmek, enkaz altında toz kaldırmamak. Yurt dışı kaynaklar (USGS, Ready.gov) araçta kalmayı öneriyor; uzman dosyasında soruldu.

- 01.01.2027, `atasehir` dalı (canlıda değil): Ataşehir eklendi, sekiz yeni bölge. Kadıköy'ün yolları, binaları ve alanları değişmedi; yalnızca sınırdaki dört
  haritaya Ataşehir'in alanları geldi. Denenen 818 Kadıköy evinin hiçbirinde önerilen alan değişmedi. Denenen 976 Ataşehir evinin 972'sine yol verildi:
  yarısı 342 m'den, onda dokuzu 676 m'den yakın, en uzağı 1.362 m. 4 ev çizili yola uzak. 379 evde listedeki en yakın alan önerilmiyor; çoğunlukla (244) sınırı
  bilinmediği için.

## Sırada

- [ ] Ataşehir: e-Devlet'te birkaç adres sorulup karşılaştırılmalı; belediyeye 60 alanın sınırı ve Park 4'ün yeri sorulmalı; "?" alanlardan yakın olanlara gidilip bakılmalı.

- [ ] İBB'nin tsunami raporunun aslı (27.12.2026'da site bağlantıyı kesiyordu). Caddebostan (%23,49) ve Suadiye (%18,93) oranları tek kaynaktan.
- [ ] Eski Salı Pazarı'nın (DMO) kesin yeri. İpucu: E-5 ile Kurbağalıdere arasındaki Medeniyet Üniversitesi arsası.
- [ ] Eski (Papyon) kurban pazarı alanı 28.12.2026'da elemeyle yerleştirildi (belediyenin 2019 toplantı notu da aynı yeri anlatıyor), "?" ile görünür ve önerilmez. Yerinde bakılmalı.

## 01.01.2027: acil düğmesi ve önceden bakılan alan

- Bulunan hata: planda yeri doğrulanmamış (“?”) ya da alçaktaki bir tabelaya bakmış kişi sonra acil düğmeye basarsa oraya yönlendiriliyordu. Artık
  güvenle önerilebilen alana götürür ve bunu yazar. Ailece seçilen, doğrulanmış ve alçakta olmayan alan korunur; yürürken tabelaya bilerek dokunan kişi yine oraya gidebilir.
- `docs/afis/`: karekodlu A4 afiş. Gerçek telefon sınaması ve binanın ya da okulun izni olmadan asılmamalı.
- İngilizce ve Arapça taslak `dil-taslagi` dalında. Akıcı konuşan biri bütün cümleleri onaylamadan ana dala alınmaz.

## İnsan gerektirenler

- Gerçek telefonda GPS, iPhone, mesaj uygulaması, düdüğün sesi, pil.
- AFAD'ın güncel toplanma alanı kaydı.
- Yönergeler ve yol kuralları için afet uzmanı, kişisel veri için KVKK uzmanı incelemesi.
