# Kadıköy tahliye simülasyonu

Kadıköy merkezinin gerçek harita verisinden kurulmuş, tarayıcıda çalışan 3B maketi. Üç işi var:

- **Simülasyon:** 1.000 kişi binalardan çıkıp toplanma alanlarına yürür. Bir yola dokununca oraya
  enkaz düşer, rotalar yeniden hesaplanır, tahliyenin ne kadar uzadığı görülür.
- **Evimin planı:** Evine dokunan kişiye hem yakın hem güvenli toplanma alanını, nedenlerini, yolunu
  ve yedeğini gösterir. Yola çıkınca konumu izler, "Önüm kapalı" denince başka yol bulur.
- **Ne yapmalı:** AFAD kaynaklı kısa yönergeler, işaretlenebilen hazırlık listeleri ve enkaz altındaki
  kişi için düdük.

> **Bu bir gösterimdir, resmî tahliye planı değildir.** Kendi toplanma alanını
> [e-Devlet'ten](https://www.turkiye.gov.tr/afet-ve-acil-durum-yonetimi-baskanligi) doğrula.

![Masaüstünde simülasyon: on enkaz düşmüş, kişiler toplanma alanlarına yürüyor](docs/ekran.jpg)

![Telefonda: uydu görünümünde ev planı, yürürken yol gösterme, yürüme süresi haritası](docs/telefon.jpg)

## Çalıştırma

```bash
npm install
npm run dev
```

| Komut | İş |
|---|---|
| `npm run build` | Her şeyi içinde olan tek dosya üretir: `dist/index.html`. Sunucu gerekmez |
| `npm test` | Simülasyon, rota ve öneri testleri |
| `npm run test:browser` | Dört ekran boyunda tarayıcı testi ve ağ kapalı testi. Önce derle; Playwright kurulu olmalı |

## İnternetsiz kullanım

Harita, uydu resmi, kod ve yazı tipi `dist/index.html` içindedir (yaklaşık 3 MB) ve dosya hiçbir adrese
bağlanmaz. Bilgisayara kopyalayıp açmak yeter. `dist/` klasörü bir web adresinde yayınlanırsa sayfa ilk
açılışta kendini cihaza kaydeder; sonra internetsiz açılır ve telefonda ana ekrana eklenebilir.

Ev, yakının telefonu ve liste işaretleri yalnızca cihazda durur. Program kendiliğinden hiçbir yere veri
ya da mesaj göndermez.

## Toplanma alanı nasıl öneriliyor

Alanlar, Kadıköy Kaymakamlığının
[18.10.2021 tarihli listesindendir](https://www.kadikoy.gov.tr/afad-toplanma-alanlari). Listede çoğunun adresi yok;
yerleri ve sınırları Kadıköy Belediyesinin [açık veri haritasıyla](https://acikveri.kadikoy.bel.tr) tek tek
eşleştirildi (`tools/alan_listesi.txt`). 153 alanın 151'inin yeri kesinleşti. Bugünkü durumu değişmiş olanlarda
(şantiye, yapılaşma, kapalı otopark) arayüz uyarı gösterir.

En yakın alan her zaman en uygun alan değildir. Öneri şunlara bakar:

| Ölçüt | Etkisi |
|---|---|
| Deniz kabarması | Kıyıdaki ve denizden 10 m'den az yüksekteki alan, ancak başka yer kalmadıysa önerilir |
| Yolun darlığı | İki yandaki bina yıkılınca kapanabilecek sokak daha uzun sayılır |
| Alçaktan geçen yol | Yarı kat daha uzun sayılır |
| Alanın büyüklüğü | 1.000 m²'den küçükse 150 m uzakmış gibi sayılır |
| Alanın bugünkü durumu | Şantiye ya da yapılaşma varsa 300 m uzakmış gibi sayılır |
| Yürüyen kişi | Yetişkin 1,3 m/sn, yaşlı ya da çocuklu 0,8 m/sn, tekerlekli sandalye 0,7 m/sn ve merdivensiz yol |

Arayüz önerinin nedenlerini de yazar: daha yakın bir alan elendiyse hangisi olduğunu ve niye elendiğini söyler.

## Nasıl çalışıyor

| Bölüm | İş |
|---|---|
| `tools/` | Harita, uydu ve yükseklik verisini indirip tek bir JSON'a ve resme çevirir (Python) |
| `src/sim/` | Ekrandan bağımsız çekirdek: yol ağı, rota, simülasyon, öneri, yürüyüş |
| `src/render/` | three.js ile 3B maket; WebGL 2 olmayan telefonlar için 2B harita |
| `src/ui/`, `src/main.ts` | Arayüz |

- **Rota kişi başına hesaplanmaz.** Bütün toplanma alanlarından aynı anda başlayan tek bir Dijkstra, her
  kavşak için en yakın alanı ve sıradaki adımı verir. Maliyet kişi sayısından bağımsızdır.
- **Enkaz bir yolu değil bir daireyi kapatır.** Yoksa caddeyi kapatınca herkes haritada ayrı çizilmiş
  kaldırımdan geçerdi.
- **Tahmin ile gerçekleşen aynıdır.** Kapanmalar değişmedikçe varış anları doğrudan hesaplanır. Testler, adım
  adım yürütülen simülasyonun bu anları gerçek haritada aynen verdiğini doğrular.
- **Karşılaştırma aynı insanlarla yapılır.** Rastgelelik tohumludur, fark yalnızca senaryodan gelir.
- **Gerçek yürüyüş simülasyona karışmaz.** Simülasyonda bırakılan hayalî enkaz, yola çıkan kişinin rotasını
  etkilemez.
- **Eski telefonlar düşünülür.** Kod 2018 düzeyine çevrilir; ekran kartı 3B'yi kaldıramazsa harita 2B'ye geçer.

Dört kat yavaşlatılmış işlemcide 3B görünüm yaklaşık 3,2 saniyede, 2B görünüm 2,1 saniyede açılıyor; enkaz
bırakınca yeni sonuç yaklaşık 30 milisaniyede hesaplanıyor.

## Veri

| Veri | Kaynak | Kullanım |
|---|---|---|
| 4.687 yol parçası (194 km), 8.717 bina, ağaç, su, park | [OpenStreetMap](https://www.openstreetmap.org/copyright), 24.12.2026 | Harita ve yürüme ağı |
| Toplanma alanları | [Kadıköy Kaymakamlığı](https://www.kadikoy.gov.tr/afad-toplanma-alanlari), 18.10.2021 | `tools/resmi_alanlar.json` |
| Alanların yeri ve sınırı, parklar | [Kadıköy Belediyesi Açık Veri](https://acikveri.kadikoy.bel.tr), CC BY 3.0 ve 4.0 | `tools/official_areas.py` |
| Uydu görüntüsü | Copernicus Sentinel-2, Haziran-Eylül 2026, 37 karenin ortancası | Uydu görünümü, çatı renkleri |
| Zemin yüksekliği | Copernicus DEM GLO-30 | Alçak bölge |
| Yönergeler | [AFAD: deprem anında](https://www.afad.gov.tr/deprem-aninda-neler-yapmalisiniz), [öncesi ve sonrası](https://www.afad.gov.tr/deprem-oncesi-ani-ve-sonrasi-onlemini-al-guvende-kal) | "Ne yapmalı" sekmesi |

Yenilemek için:

```bash
pip install numpy pillow rasterio requests scipy shapely
python3 tools/fetch_osm.py 40.9490 29.0170 41.0165 29.1150 veri 5
python3 tools/official_areas.py veri/dagilim.jpg veri/parklar.json veri/osm.pkl
python3 tools/build_satellite.py merkez veri/merkez.png
curl -o veri/dem.tif https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N40_00_E029_00_DEM/Copernicus_DSM_COG_10_N40_00_E029_00_DEM.tif
python3 tools/build_data.py merkez veri/osm.pkl veri/merkez.png veri/dem.tif veri/tahliye.jpg src/data/merkez.json src/data/merkez.jpg
```

## Varsayımlar ve sınırlar

- Program hasarı göremez, yalnızca haritayı bilir. Süreler hasarsız yollara göredir.
- 1.000 kişi temsilîdir. Yürüme hızı ortalama 1,34 m/sn (sapma 0,26), merdivende yarısı; binadan çıkış
  gecikmesi 0-120 sn.
- Kalabalıkta yavaşlama, yokuş ve alan kapasitesi simülasyonda hesaba katılmaz.
- Kat bilgisi yaklaşık sekiz binadan birinde var; diğerleri komşu binalara bakılarak tahmin edilir.
- Alçak bölge "denizden 10 m'den az yüksek" demektir, tsunami taşkın haritası değildir. Yükseklikler birkaç metre
  yanılabilir. Resmî harita: [İBB ilçe tsunami kitapçıkları](https://depremzemin.ibb.istanbul/tr/ilce-tsunami-bilgi-kitapciklari).
- Uydu resminde bir piksel 10 metredir; kenarlar harita çizgileriyle keskinleştirilir.
- Yalnızca Kadıköy merkezi vardır. Haritanın kenarındaki evler için dışarıda daha yakın bir alan olabilir;
  program bu durumda uyarır.

## Lisanslar

Harita verisi © OpenStreetMap katkıcıları; ondan türetilen `src/data/merkez.json` da
[ODbL](https://opendatacommons.org/licenses/odbl/) altındadır. Uydu resmi ve yükseklik Copernicus verisinden
üretilmiştir (içerir: değiştirilmiş Copernicus Sentinel verisi, 2026). Toplanma alanı ve park sınırları Kadıköy
Belediyesi Açık Veri Portalı'ndan (CC BY 3.0 ve CC BY 4.0) uyarlanmıştır. Yazı tipi: Overpass, SIL Open Font License.

İncelenen benzer projeler: [Kadıköy deprem yardım rotası](https://github.com/kantoglubora-design/Kadik-y_deprem_yardim_rotasi),
[kadikoy-afet-gis](https://github.com/SezerKumtas/kadikoy-afet-gis).
