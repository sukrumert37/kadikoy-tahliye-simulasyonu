# Komşu ilçeler: resmî liste araştırması (01.01.2027)

Yalnızca belediyelerin kendi siteleri açılıp okundu. Ataşehir `atasehir` dalında eklendi, henüz canlıda değil.

| İlçe | Bulunan resmî kaynak | Dosya tarihi | Konum var mı | Sonuç |
|---|---|---|---|---|
| Ataşehir | [Belediyenin sayfası](https://www.atasehir.bel.tr/icerik/atasehir/afet-ve-acil-durum-toplanma-alanlari) ve sayfadaki PDF | 13.08.2026 | 154 alanın hepsi için harita noktası | `atasehir` dalında eklendi; sonuç aşağıda |
| Maltepe | [Konumlu liste](https://www.maltepe.bel.tr/upload/files/AFAD_ToplanmaAlanlarListesi.pdf) | 21.12.2018 | Var | Eski; güncel diye kullanılamaz |
| Maltepe | [Kayıt numaralı liste](https://www.maltepe.bel.tr/upload/files/afettoplanmaalani.pdf) | 16.08.2021 | Yok | Konum olmadan kullanılamaz |
| Maltepe | Belediyenin harita raporu (webgis.maltepe.bel.tr) | Bilinmiyor | Bilinmiyor | Açılıp okunmadı; yalnızca arama sonucunda görüldü |
| Üsküdar | [Duyuru sayfası](https://www.uskudar.bel.tr/tr/main/announcement/afet-ve-acil-durum-toplanma-alanlari/1442) | Bilinmiyor | Liste görünmüyor | Liste bulunamadı |

PDF'lerin üstünde yayın tarihi yazmıyorsa tablodaki tarih dosyanın oluşturulma tarihidir.

## Ataşehir'de ne yapıldı (01.01.2027)

- 154 iğnenin hepsi okundu; hepsi listede yazan mahallenin sınırı içine düşüyor. 23 farktan 22'si yazım farkı çıktı.
- “Park 4” için iğne yok ve adındaki iki cadde haritada kesişmiyor: yeri boş bırakıldı. “Amfili Park” uyarıyla gösterilir, önerilmez. İkisi aynı yer olabilir, doğrulanmadı.
- 92 alanın sınırı bulundu, 60'ı yalnızca nokta. Kararların nedeni `tools/alan_listesi_atasehir.txt` içinde.
- Yapılmadı: yerinde bakma, e-Devlet ile karşılaştırma, belediyeye sorma (sınırlar ve Park 4).

## Başta görülen sorunlar

- PDF'te de sayfada da 154 alan var; 131'inin adı ve mahallesi birebir aynı. Kalan 23'ünün çoğu yazım farkı gibi duruyor, tek tek bakılmalı.
- PDF'teki “Park 4 (Meriç Cad. ve Ali Kuşçu Cd.)” sayfada yok, sayfadaki “Amfili Park” PDF'te yok.
- Kaynak nokta verir, sınır vermez. Alanın sınırı ve girişi haritadan bulunmalı; bulunamayan alan “?” ile gösterilmeli ve önerilmemeli.
- Esatpaşa İETT alanı aynı zamanda araç parkı ve transfer alanı diye yazılmış; okul bahçelerinin kapısı kapalı olabilir.
