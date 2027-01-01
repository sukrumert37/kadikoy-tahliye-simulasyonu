# Kadıköy tahliye

Kadıköy ve Ataşehir için deprem rehberi, toplanma alanı bulucu ve tahliye denemesi. Tarayıcıda çalışır, internetsiz de açılır.

**Siteyi aç:** https://sukrumert37.github.io/kadikoy-tahliye-simulasyonu/ (deneme sürümü)

- **Acil durum:** "Yer sallanıyor" düğmesi çök, kapan, tutun yönergesini tam ekran gösterir. Sarsıntı sürerken yol
  gösterilmez. "Sarsıntı durdu" denince kişiye nerede olduğu sorulur: dışarıdaysa yol açılır, içerideyse önce çıkış
  adımları gelir, çıkamıyorsa 112 ve düdük.
- **Evimin planı:** Evine dokunan kişiye resmî listeden yakın ve uygun bir toplanma alanını, neden orası olduğunu,
  yolunu ve yedeğini gösterir. Plan yazdırılabilir ya da aileye gönderilebilir.
- **Ne yapmalı:** Kısa yönergeler ve hazırlık listeleri.
- **Dene ve öğren:** 1.000 hayalî kişi toplanma alanlarına yürür; yola enkaz bırakınca tahliyenin ne kadar uzadığı
  görülür. Buradaki hiçbir şey gerçek plana karışmaz.

> **Bu uygulama resmî değildir; belediye, Kaymakamlık ya da AFAD ile bağlantısı yoktur.** Resmî tahliye planının yerine
> geçmez, hiçbir uzman ya da kurum tarafından onaylanmadı. Alan listesi belediyenin yayımladığı listeden alındı. Görevlilerin
> ve AFAD'ın söyledikleri her zaman önce gelir. Kendi toplanma alanını
> [e-Devlet'ten](https://www.turkiye.gov.tr/afet-ve-acil-durum-yonetimi-baskanligi) doğrula. Acil durumda 112'yi ara.

![Masaüstünde ev planı: evden toplanma alanına çizilen yol ve nedenleri](docs/ekran.jpg)

![Telefonda: çök kapan tutun yönergesi, nerede olduğunu soran ekran ve yürürken yol gösterme](docs/telefon.jpg)

## Çalıştırma

```bash
npm install
npm run dev
```

| Komut | İş |
|---|---|
| `npm run build` | Web sitesi: `dist/index.html` ve bölge dosyaları. Ayrıca her şeyi içinde olan tek dosya: `dist/kadikoy-tahliye.html` |
| `npm test` | Simülasyon, rota, öneri ve harita verisi testleri |
| `npm run test:browser` | Dört ekran boyu, ağ kapalı ve 22 güvenlik senaryosu. Önce derle; Playwright kurulu olmalı |

## İnternetsiz kullanım

`dist/kadikoy-tahliye.html` (26 MB) on beş bölgenin haritasını, uydu resmini, kodu ve yazı tipini içerir. Bilgisayara ya
da telefona kopyalayıp açmak yeter. `dist/` klasörü bir web adresinde yayınlanırsa sayfa ilk açılışta kendini cihaza
kaydeder, sonra internetsiz açılır; bulunduğun ilçenin bütün bölgeleri ve değen komşu bölgeler saklanır. İnternet yokken bunu ve haritanın tarihini ekranda söyler.

Ev, yakının telefonu ve liste işaretleri yalnızca cihazda durur; "Hepsini sil" bunları siler. Program kendiliğinden
hiçbir yere veri ya da mesaj göndermez, 112'ye haber vermez. "İyiyim" mesajı gönderilmeden önce gösterilir, konum
ancak kişi kutuyu işaretlerse eklenir.

## Toplanma alanı nasıl öneriliyor

### Kadıköy

Alanlar, Kadıköy Belediyesinin afet sitesindeki
[24.04.2025 tarihli listedendir](https://afet.kadikoy.bel.tr/Uploads/afet.kadikoy.bel.tr/202504241313281.pdf).
01.01.2027'de bulunabilen en yeni resmî liste buydu. **Bugün de geçerli olduğu doğrulanmadı;** AFAD'ın güncel kaydı herkese
açık bir veri olarak bulunamadı. Tarih dosyanın hazırlandığı gündür, belgenin içinde tarih yazmıyor.
[Kaymakamlığın sitesindeki liste](https://www.kadikoy.gov.tr/afad-toplanma-alanlari) daha eski (18.10.2021) ve biraz farklıdır:
Eski Bostancı pazar yeri ile Şehit Orhun Göytan İlkokulu yalnızca onda, Raket Tenis Kulübü ile İhsan Sungu İlkokulu yalnızca
2025 listesinde var. Listede adres yok. Yerleri
Kadıköy Belediyesinin [açık veri haritasıyla](https://acikveri.kadikoy.bel.tr) eşleştirildi (`tools/alan_listesi.txt`):

- Listede 152 alan var, 151'i haritada. Merdivenköy'deki Eski Salı Pazarı'nın (DMO) yeri kesin bulunamadı: pazar 2015'te
  E-5 ile Kurbağalıdere arasındaki üniversite arsasına taşınacaktı, ama belediyenin haritasında orada işaretli alan yok. 137'sinin adı iki kaynakta da aynı.
- 14'ünün adı haritada yok, yeri elemeyle tahmin edildi. 6'sının bugünkü durumu belirsiz (şantiye, yapılaşma,
  kapalı otopark gibi). Biri ikisine de giriyor. Bu 19 alan haritada "?" ile görünür ve **hiçbir zaman önerilmez**; elle seçilirse uyarısı da görünür.

### Ataşehir

Alanlar [Ataşehir Belediyesinin sayfasındaki](https://www.atasehir.bel.tr/icerik/atasehir/afet-ve-acil-durum-toplanma-alanlari) PDF listeden ve haritalardandır.
PDF 13.08.2026'da hazırlanmış; bugün de geçerli olduğu doğrulanmadı. Belediye her alan için **bir nokta veriyor, sınırını vermiyor**.
Sınırlar OpenStreetMap'te arandı ve iki ayrı incelemede aynı çıkarsa alındı (`tools/alan_listesi_atasehir.txt`, her satırda nedeni):

- Listedeki 154 sıra haritada 152 kayıt oldu: 12, 13 ve 14. sıra tek parkta; 26. sıranın (Park 4) yeri bulunamadı; sayfada olup PDF'te
  olmayan Amfili Park uyarıyla eklendi.
- 92 alanın sınırı bulundu. 60 alanın sınırı bilinmiyor: haritada yalnızca belediyenin verdiği nokta "?" ile görünür, **önerilmez**, büyüklüğü yazılmaz.
- Sınırı bulunan 92 alanın 5'i de önerilmez: iki otopark, bir otobüs alanı, çoğu bir sitenin içinde çizili Açelya Parkı ve Amfili Park. Önerilebilen alan sayısı 87.
- Esatpaşa Anaokulunun noktası Ali Nihat Tarlan okulunun bahçesinde; haritada yalnızca okul görünür.
- Yerinde bakılmadı, e-Devlet ile karşılaştırılmadı.

### Seçim kuralları

Yol ve alan seçiminin kuralları (`src/sim/plan.ts`), önerilen alan, yedek ve "Önüm kapalı" için aynıdır:

| Kural | Ne yapar |
|---|---|
| Köprü, tünel, alt geçit | Yol bunlardan geçirilmez. Başka yol yoksa yol gösterilmez ve nedeni yazılır |
| Yolu bilinmeyen yer | En yakın yol 50 m'den uzaksa yol gösterilmez; karadaysa en yakın sokağın adı, uzaklığı ve yönü yazılır |
| Alçak bölge | Denizden 12 m'den az yüksekteki alan, ancak başka yer yoksa önerilir. Yüksekteki kişi alçağa indirilmez; mecbursa uyarılır |
| Dar sokak | İki yandaki bina yıkılınca kapanabilecek sokak daha uzun sayılır |
| Kapı | Açık olduğu bilinmeyen kapı 150 m uzunmuş gibi sayılır ve yazılır |
| Okul, cami gibi çevrili yer | 200 m uzakmış gibi sayılır, "kapısı kilitli olabilir" yazılır |
| Küçük alan | 1.000 m²'den küçükse 300 m uzakmış gibi sayılır |
| Yedek alan | Önerilenden en az 300 m uzakta olur, yolu mümkünse başka sokaktan geçer |
| Yürüyen kişi | Yetişkin 1,3 m/sn, yaşlı ya da çocuklu 0,8 m/sn, tekerlekli sandalye 0,7 m/sn ve merdivensiz yol |

Konum 100 m'den çok yanılabiliyorsa yol çizilmez. "Toplanma alanındasın" demek için en çok 30 m yanılan, üst üste iki
konum gerekir; kişi uzaklaşırsa yol geri gelir.

## Bilinen sınırlar

- **Program hasarı göremez.** Yalnızca haritayı bilir; yolun açık ve güvenli olduğunu garanti etmez. Canlı deprem, hasar ya da
  kapalı yol bilgisi yoktur.
- Köprü, geçit, kapı ve merdivenler OpenStreetMap'te işaretlendiği kadar bilinir.
- Alanların resmî kapasitesi bilinmiyor, bu yüzden yazılmaz. Büyüklükler harita sınırından hesaplanan yaklaşık değerlerdir.
- "Alçak bölge" denizden 12 m'den az yüksek demektir, tsunami taşkın haritası değildir; dışında kalan yer için güvence
  vermez. Sınır, İBB ve ODTÜ'nün 2020 Kadıköy raporundaki üç senaryonun mahalle su basma oranlarını karşılayacak
  biçimde seçildi. Yükseklikler birkaç metre yanılabilir. Resmî harita: [İBB ilçe tsunami kitapçıkları](https://depremzemin.ibb.istanbul/tr/ilce-tsunami-bilgi-kitapciklari).
- "Yardım yolları" katmanı, Kadıköy Belediyesinin haritasındaki bir resimden yaklaşık okunmuştur. O resim Ataşehir'in yalnızca batısını
  gösterir; Ataşehir'in kendi yardım yolu haritası bulunamadı.
- Öbür komşu ilçelerin alanları yoktur. Kadıköy ile Ataşehir'in dış sınırındaki evler için dışarıda daha yakın bir alan olabilir.
- Yönergeler AFAD'ın yayımladığı bilgilere göre özetlendi, uzman onayından geçmedi.
- 1.000 kişi temsilîdir. Denemede kalabalıkta yavaşlama, yokuş ve alan kapasitesi hesaba katılmaz.
- Kat bilgisi yaklaşık sekiz binadan birinde var; diğerleri komşu binalara bakılarak tahmin edilir.

**Gerçek cihazda sınanmadı:** açık havada GPS, iPhone, SMS uygulamasının açılması, 112 araması, düdüğün ses düzeyi,
ekran okuyucu ve pil tüketimi. Sınamalar masaüstü Chromium'da, taklit konumla yapıldı.

## Nasıl çalışıyor

| Bölüm | İş |
|---|---|
| `tools/` | Harita, uydu ve yükseklik verisini indirip bölge başına bir JSON'a ve resme çevirir (Python) |
| `src/sim/` | Ekrandan bağımsız çekirdek: yol ağı, rota, simülasyon, öneri, bölge seçimi |
| `src/render/` | three.js ile 3B maket; WebGL 2 olmayan telefonlar için 2B harita |
| `src/ui/`, `src/main.ts`, `src/app.ts` | Arayüz. `src/ui/now.ts` acil durum ekranıdır, harita kurulmadan da çalışır |
| `tests/` | Birim testleri, tarayıcı testi, ağ kapalı testi ve `guvenlik.mjs` güvenlik senaryoları |

- **Kadıköy yedi, Ataşehir sekiz bölgeye ayrılır.** Tek harita eski telefonlara ağır gelir. Bölgeler üst üste biner; yürüyen kişi kenara
  yaklaşınca yanındaki bölge kendiliğinden açılır ve yol sürer.
- **Rota kişi başına hesaplanmaz.** Bütün toplanma alanlarından aynı anda başlayan tek bir Dijkstra, her
  kavşak için en yakın alanı ve sıradaki adımı verir. Maliyet kişi sayısından bağımsızdır.
- **Enkaz bir yolu değil bir daireyi kapatır.** Yoksa caddeyi kapatınca herkes haritada ayrı çizilmiş
  kaldırımdan geçerdi.
- **Tahmin ile gerçekleşen aynıdır.** Kapanmalar değişmedikçe varış anları doğrudan hesaplanır. Testler, adım
  adım yürütülen simülasyonun bu anları gerçek haritada aynen verdiğini doğrular.
- **Eski telefonlar düşünülür.** Kod 2018 düzeyine çevrilir; ekran kartı 3B'yi kaldıramazsa harita 2B'ye geçer.

Dört kat yavaşlatılmış işlemcide 3B görünüm yaklaşık 3,3 saniyede, 2B görünüm 1,6 saniyede açılıyor.

## Veri

| Veri | Kaynak | Kullanım |
|---|---|---|
| Yollar, binalar, ağaç, su, park | [OpenStreetMap](https://www.openstreetmap.org/copyright), 01.01.2027 | Harita ve yürüme ağı |
| Toplanma alanları | [Kadıköy Belediyesi](https://afet.kadikoy.bel.tr/Uploads/afet.kadikoy.bel.tr/202504241313281.pdf), 24.04.2025 | `tools/resmi_alanlar.json` |
| Ataşehir'in toplanma alanları | [Ataşehir Belediyesi](https://www.atasehir.bel.tr/icerik/atasehir/afet-ve-acil-durum-toplanma-alanlari), 13.08.2026; sınırlar OpenStreetMap | `tools/resmi_alanlar_atasehir.json` |
| Alanların yeri ve sınırı, parklar | [Kadıköy Belediyesi Açık Veri](https://acikveri.kadikoy.bel.tr), CC BY 3.0 ve 4.0 | `tools/official_areas.py` |
| Uydu görüntüsü | Copernicus Sentinel-2, Haziran-Eylül 2026 | Uydu görünümü, çatı renkleri |
| Zemin yüksekliği | Copernicus DEM GLO-30 | Alçak bölge |
| Yönergeler | [AFAD: deprem anında](https://www.afad.gov.tr/deprem-aninda-neler-yapmalisiniz), [öncesi ve sonrası](https://www.afad.gov.tr/deprem-oncesi-ani-ve-sonrasi-onlemini-al-guvende-kal) | "Ne yapmalı" sekmesi |

Bir bölgeyi yenilemek için (`merkez` yerine `tools/regions.py` içindeki bölge adları):

```bash
pip install numpy pillow rasterio requests scipy shapely
python3 tools/fetch_osm.py 40.9490 29.0170 41.0165 29.2110 veri 8
python3 tools/official_areas.py veri/dagilim.jpg veri/parklar.json veri/osm.pkl
python3 tools/atasehir_areas.py veri/osm.pkl
python3 tools/regions.py veri/osm.pkl src/data/bolgeler.json
python3 tools/build_satellite.py merkez veri/merkez.png
for n in N40 N41; do curl -o veri/$n.tif https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_${n}_00_E029_00_DEM/Copernicus_DSM_COG_10_${n}_00_E029_00_DEM.tif; done
python3 tools/build_data.py merkez veri/osm.pkl veri/merkez.png veri/N40.tif,veri/N41.tif veri/tahliye.jpg src/data/merkez.json src/data/merkez.jpg
```

## Lisanslar

Harita verisi © OpenStreetMap katkıcıları; ondan türetilen `src/data/*.json` da
[ODbL](https://opendatacommons.org/licenses/odbl/) altındadır. Uydu resimleri ve yükseklik Copernicus verisinden
üretilmiştir (içerir: değiştirilmiş Copernicus Sentinel verisi, 2026). Toplanma alanı ve park sınırları Kadıköy
Belediyesi Açık Veri Portalı'ndan (CC BY 3.0 ve CC BY 4.0) uyarlanmıştır. Yazı tipi: Overpass, SIL Open Font License.

İncelenen benzer projeler: [Kadıköy deprem yardım rotası](https://github.com/kantoglubora-design/Kadik-y_deprem_yardim_rotasi),
[kadikoy-afet-gis](https://github.com/SezerKumtas/kadikoy-afet-gis).
