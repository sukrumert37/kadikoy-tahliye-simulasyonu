# Kadıköy tahliye simülasyonu

Kadıköy merkezinin gerçek harita verisinden kurulmuş 3B maketi. 1.000 kişi binalardan çıkıp en
çabuk ulaştığı toplanma alanına yürür. Bir yola dokununca oraya enkaz düşer, herkesin rotası
yeniden hesaplanır ve tahliye süresinin ne kadar değiştiği görülür.

![Simülasyon ekranı](docs/ekran.png)

## Çalıştırma

```bash
npm install
npm run dev
```

`npm run build` tek bir `dist/index.html` üretir; sunucu gerekmez. `npm test` simülasyon
testlerini, `npm run test:browser` tarayıcı testlerini çalıştırır (ikincisi için önce derle,
Playwright kurulu olmalı).

## İnternetsiz kullanım

Harita, kod ve yazı tipi `dist/index.html` içindedir; dosya hiçbir adrese bağlanmaz. Dosyayı
bilgisayara kopyalayıp açmak yeterlidir. Bir web adresinde yayınlanırsa (`dist/` klasörünün
tamamı) sayfa ilk açılışta kendini kaydeder, sonraki açılışlarda internet gerekmez ve telefonda
ana ekrana eklenebilir. `tests/offline.mjs` iki durumu da ağı kapatarak sınar.

## Nasıl çalışıyor

| Bölüm | İş |
|---|---|
| `tools/` | OpenStreetMap verisini indirir, tek bağlı yürüme ağına ve sade bir JSON'a çevirir |
| `src/sim/` | Ekrandan bağımsız simülasyon çekirdeği |
| `src/render/` | three.js sahnesi |
| `src/ui/`, `src/main.ts` | Arayüz |

- **Rota kişi başına hesaplanmaz.** Bütün toplanma alanlarından aynı anda başlayan tek bir
  Dijkstra, her kavşak için en yakın alanı ve sıradaki adımı verir. Maliyet kişi sayısından bağımsızdır.
- **Enkaz bir yolu değil bir daireyi kapatır.** Yoksa caddeyi kapatınca herkes haritada ayrı
  çizilmiş kaldırımdan geçerdi.
- **Tahmin ile gerçekleşen aynıdır.** Kapanmalar değişmedikçe varış anları doğrudan hesaplanır.
  Testler, adım adım yürütülen simülasyonun bu anları gerçek haritada aynen verdiğini doğrular.
- **Karşılaştırma aynı insanlarla yapılır.** Rastgelelik tohumludur, fark yalnızca senaryodan gelir.

## Varsayımlar ve sınırlar

Bu bir gösterimdir, tahliye planlamasında kullanılamaz.

- Toplanma alanları **resmî liste değildir**: haritadaki 4.000 m² üstü parklar ve 3.500 m² üstü okullar.
- Yürüme hızı ortalama 1,34 m/sn (sapma 0,26), merdivende yarısı; binadan çıkış gecikmesi 0-120 sn.
- Binaların çoğunda kat bilgisi yok, taban alanından tahmin edilir.
- Kalabalıkta yavaşlama, eğim, alan kapasitesi ve bina hasarı hesaba katılmaz.
- Harita dışındaki alanlar yok sayılır, kenarlardaki süreler olduğundan uzun çıkabilir.

## Veriyi yenileme

```bash
pip install requests shapely
python3 tools/fetch_osm.py 40.978 29.018 40.996 29.045 veri 3
python3 tools/build_data.py veri/osm.pkl src/data/kadikoy.json
```

Harita verisi © [OpenStreetMap katkıcıları](https://www.openstreetmap.org/copyright), ODbL lisansıyla.
Yazı tipi: Overpass, SIL Open Font License.
