# MB2 — Mekanik Tesisat sayfaları mobil uyarlama raporu (2026-12-08)

Ölçüm: tarayıcı içi emülasyon, 360×800 (ayrıca 390×844, yatay 800×360). Masaüstü 1280×800.
Görseller: [`docs/mb2-ekran/`](mb2-ekran/) (`once-*` = değişiklikten önce, `sonra-*` = sonra).

## 360 px ölçüm özeti

| Sayfa | Önce (scrollWidth) | Sonra | 48 px altı dokunma hedefi (sonra) | 12 px altı metin (sonra) |
|---|---|---|---|---|
| İmalat Takibi | 433 (matris taşıyor) | 360 | 0 | 0 |
| Testler | 472 ("Yeni Test" ekran dışında) | 360 | 0 | 0 |
| Paftalar, Vaziyet, NCR liste/form, Test formu, Malzeme Onayı, Belge Takibi, Mahal, Daire Tipi, Sevkiyat, Cihaz, Raporlar, Bloklar | 360 | 360 | 0 (Belge Takibi'ndeki anahtar 36×20, ama 48 px yüksekliğindeki etiketin içinde) | 0 |

390 px'te de tüm Mekanik sayfalarında yatay kaydırma yok. Pafta görüntüleyicisi ve vaziyet planı kendi içinde kayar (kabul kapsamı dışı).

## Yapılanlar

1. **Paftalar** — kartta pafta adı, no, son revizyon tarihi, disiplin rozeti, cihazda kayıtlıysa çevrimdışı simgesi; üstte yatay kayan disiplin ve blok filtre çipleri (mobilde açılır listelerin yerini alır). Simgesiz düğmelere erişilebilir ad eklendi.
2. **Pafta görüntüleyici** — dar ekranda ve yatay çevrilmiş telefonda (yükseklik ≤ 500 px) tam ekran; ince üst çubuk (geri, pafta adı, Rev seçimi); katman paneli alt çekmece; ölçü aracı için 64 px yuvarlak düğme; PDF'te alt araç şeridi (sayfa, yakınlaştırma, büyük "Not ekle" düğmesi), ilk sayfa ekran genişliğine sığdırılır. PDF revizyonları da DXF gibi cihazda saklanır (çevrimdışı açılır).
3. **İmalat Takibi** — mobilde önce blok seçimi (arama + liste), sonra katlar dikey liste; her katta disiplin bazında renkli durum çipleri (gri 0, sarı kısmi, yeşil tamam, kırmızı uygunsuz); kata dokununca iş kalemleri; ilerleme girişi alt formda büyük kaydırıcı ve %25/50/75/100 hızlı düğmeleri. Masaüstü matris aynen duruyor.
4. **Vaziyet Planı** — plan tam genişlikte, iki parmakla ve +/− düğmeleriyle yakınlaştırma; blok listesi alt çekmecede (ilerleme %, çizili/çizilmedi); çizimde büyük "Nokta ekle / Geri al / Bitir" düğmeleri ve ekran ortasında artı işareti ("Nokta ekle" artının altındaki noktayı ekler, plana dokunmak da çalışır).
5. **NCR** — liste kartında başlık, blok/kat, renkli önem, durum, NCR no; açma formu tam ekran (alt menü gizlenir), en üstte büyük kamera düğmesi ve küçük resim şeridi, önem renkli düğmelerle, Kaydet altta sabit. Fotoğraf silme düğmesi dokunmatik ekranda artık görünür.
6. **Testler, Belge Takibi** tabloları mobilde kart (ResponsiveTable); **Daire Tipi Malzeme** matrisi mobilde malzeme başına kart; **Mahal Listesi** içe aktarma bölümü mobilde katlanır; **Sevkiyat + Numune, Cihaz Listesi, Malzeme Onayı** dar ekranda tam genişlik seçiciler, 48 px hedefler, 14 px metin.
7. **Mek. Raporlar** — mobilde rapor listesi; seçenekler alt formda; PDF indikten sonra `navigator.share` varsa telefonun paylaş menüsü açılır (tarayıcı izin vermezse formda "Paylaş" düğmesi kalır).

## Masaüstü doğrulaması

Değişiklikler geçici olarak geri alınıp 17 Mekanik sayfasında 1280×800'de her görünür öğenin konumu/boyutu ve sayfa yüksekliği karşılaştırıldı. Saat metni dışında tek fark: NCR listesinde sunucuda silinmiş eski bir çevrimdışı kaydın artık listelenmemesi (aşağıdaki düzeltme). Paftalar'daki çevrimdışı simgesi masaüstünde gizli.

## Ek düzeltme

O3'te eklenen yerel kayıt birleştirmesi, gönderilmiş (synced) kayıtları da "Gönderilmedi" olarak gösteriyordu; sunucuda silinen bir NCR listede kalıyordu. NCR listesi ve İmalat artık gönderilmiş kayıtları yalnızca sunucu listesinde hâlâ varsa üstüne yazıyor.

## Doğrulanamayanlar

- Daire Tipi matrisi kartları verisiz projede çizilmediği için yalnızca kodla kontrol edildi.
- `navigator.share` ve gerçek iki parmak yakınlaştırma emülasyonda denenemedi; gerçek telefonda kontrol edilmeli.
