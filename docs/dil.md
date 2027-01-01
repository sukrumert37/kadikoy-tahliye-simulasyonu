# İngilizce ve Arapça (taslak)

**Bu dal ana dala alınmaz, siteye konmaz; önce akıcı konuşan biri bütün cümleleri okuyup onaylamalı.** Yanlış anlaşılan bir deprem yönergesi
zarar verebilir. Çeviriyi yapan program, çeviriyi onaylayamaz.

- Sözlük: `src/dil/metin.ts`. Anahtar Türkçe cümlenin kendisidir; Türkçe ekranda hiçbir yazı değişmez.
- Sokak, alan ve mahalle adları Türkçe kalır: tabelalarda öyle yazar.
- “Dene ve öğren” sekmesi yalnızca Türkçedir; öteki dillerde gizlenir.
- Haritanın yönü her dilde aynıdır; yazılı bölümler Arapçada sağdan sola akar.
- Düzeltme: sözlükte cümlenin karşılığını değiştir, `{0}` gibi işaretleri koru, sınamaları çalıştır.
- Sınamalar: `tests/dil.test.mjs` (eksik cümle, kaybolan sayı ya da işaret), `tests/dil.mjs` (iki dil, üç ekran boyu: çevrilmemiş ya da taşan yazı).
  Bunlar çevirinin **doğru** olduğunu göstermez.

Cümle cümle onay tablosu: `docs/ceviri-onay.xlsx`.

## Okuyana özellikle sorulacaklar

1. Arapça “انخفض، احتمِ، تمسّك” çök, kapan, tutun olarak hemen anlaşılıyor mu? ABD'nin Ready.gov sayfasının Arapçası başka başlıklar kullanıyor.
2. “منطقة التجمع” Türkiye'de yaşayan Arapça konuşanların kullandığı karşılık mı?
3. Gaz, elektrik teli ve enkaz cümlelerinde tersine anlaşılabilecek bir şey var mı?
4. Ad ve sayı giren cümleler akıyor mu?
