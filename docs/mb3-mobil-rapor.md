# MB3 — Kalan sayfaların mobil uyarlaması (2026-12-09)

Kapsam: Ekipmanlar/Raporlar ve rapor formu, Metraj Cetveli, G-Draft Röleve, Duyurular, Yangın Tüpü, Raf Kontrol, İskele
(bileşenler + cephe), Makineler, Kalibrasyon, Ekstralar (çekiliş, kelime havuzu, zeka oyunu, bir işlem), Ayarlar,
Yönetim Paneli (bölümleri + alt sayfaları).

Ölçüm: tarayıcı içi emülasyon 360×800 ve 390×844. Her sayfada ve sekmede şunlar ölçüldü:
- belge genişliği (yatay taşma),
- görünür metnin yazı boyutu (12 px alt sınır),
- dokunma hedefleri (48×48; metin içi bağlantı ve 48 px etiket içindeki onay kutusu muaf),
- açık modalların ekrana sığması,
- alt menünün içerik altında pay bırakması.

Erişilebilirlik puanı, Lighthouse'un kullandığı axe-core (4.11) kurallarıyla ve Lighthouse ağırlıklarıyla hesaplandı
(Lighthouse CLI kurulmadı; puan Lighthouse'unkine yakın bir yaklaşık değerdir).

## Önce yapılan uyarlamalar (ölçümden önce)

- **Metraj Cetveli:** mobilde kalem kartları; dokununca alttan kalem düzenleme formu açılır (büyük alanlar,
  Kopyala / Sil / Tamam). Altta sabit "Kalem ekle / Kaydet" çubuğu ve genel toplam kartı var.
- **Yangın Tüpü ve Raf Kontrol listeleri:** mobilde kart. PDF / Sil düğmeleri kartta.
- **Yangın Tüpü ve Raf Kontrol formları:** her tüp / raf satırı bir kart. Alttan açılan formda her madde için
  büyük "Uygun / Değil (Kusur)" düğmeleri, risk için 3 büyük düğme; Kaydet altta sabit.
- **G-Draft kayıtları ve Çekiliş katılımcıları:** mobilde kart.

## Ölçüm — bulunan sorunlar (düzeltmeden önce listelendi)

| # | Sayfa | Sorun (360 / 390 px) |
|---|---|---|
| 1 | G-Draft | Başlıktaki "Yeni / Kaydet & PDF" düğme satırı taşıyor: belge 539 px (her iki genişlikte) |
| 2 | Raf Kontrol formu – Teknik Özellikler sekmesi | Kroki tuvali sabit genişlikte (~1000 px): belge 1002 px. Teknik özellik alanları 26 px genişliğe eziliyor. Kroki damga düğmeleri 32×48 |
| 3 | Raf Kontrol formu – Kontrol Listesi sekmesi | Sekme çubuğu taşıyor: 455 px |
| 4 | Yönetim → İletiler (`/admin/mesajlar`) | 360 px'te 381 px (390'da sorun yok) |
| 5 | Raporlar | Kart içindeki "Ekipmanı sil" düğmesi 36×48 |
| 6 | Erişilebilirlik | Yangın Tüpü formu **88** (< 90): adı olmayan açılır listeler, etiketi bağlı olmayan alanlar, Kaydet düğmesi kontrastı |
| 7 | Erişilebilirlik (90 ve üstü ama düzeltilebilir) | Etiketsiz açılır liste düğmeleri (G-Draft, Raf formu, İskele); etiketi bağlı olmayan alanlar (G-Draft 12, Raf formu 12, Çekiliş oluştur); simgeli sekmelerde ad yok (Ayarlar, Kelime Havuzu); gri sekme yazılarında düşük kontrast (G-Draft, Raf, Çöp Kutusu, Yasal, Saklama, Makineler, Raporlar etiketleri, Duyurular) |

Sorun bulunmayanlar:
- 12 px altı görünür metin: yok (MB1'in genel kuralı).
- Alt menü: her sayfada içerik altında yeterli pay var.
- Modallar: Rapor formu, Makine, Duyuru, Metraj cetveli, İskele bileşeni modalları ekrana sığıyor; içlerinde yatay kaydırma yok.
- Yönetim Paneli: bölümler (Kullanıcılar, Projeler, Kategoriler, Bileşen Adları, Kalibrasyon) ve alt sayfalar taşmıyor.

İlk ölçüm puanları (360 px):
- Ana sayfa, Cephe, Metraj, Yangın Tüpü listesi, Raf listesi, Zeka Oyunu, Bir İşlem, Bekleyen İşlemler, KVKK Başvuruları, Yedekleme: 100
- Yönetim, Çekiliş: 98
- Makineler: 97
- Çekiliş oluştur, İletiler: 96
- İskele, Duyurular, Yasal: 95
- Kelime Havuzu, Saklama: 94
- Ayarlar, Çöp Kutusu: 92
- Raporlar, G-Draft, Raf formu: 90
- Yangın Tüpü formu: 88

## Uygulanan düzeltmeler

| # | Düzeltme |
|---|---|
| 1 | G-Draft başlığı mobilde alt alta. "Yeni / Kaydet & PDF" düğmeleri tam genişlikte, 48 px |
| 2 | Raf kroki tuvali (960 px) kendi kutusunda yatay kayar; sayfa taşmaz. Kutu klavyeyle odaklanabilir ve adlandırılmış bir bölge. Araç / renk / damga grupları mobilde satır kırar; damga ve renk düğmeleri 48 px, hepsine erişilebilir ad verildi. Teknik özellik alanları mobilde "etiket – alan – birim" düzeninde ve etiketleri bağlı |
| 3 | Raf formu sekmeleri mobilde iki eşit sütun, kısa adlarla ("Teknik & Kroki", "Kontrol Listesi") |
| 4 | İletiler filtre düğmeleri mobilde satır kırar |
| 5 | Raporlar "Ekipmanı sil" mobilde 48 px; seçim kutuları, sıralama, arama ve filtre listeleri adlandırıldı; mobilde durum düğmesi ve kullanıcı etiketi kontrastı artırıldı |
| 6–7 | G-Draft, Yangın Tüpü, Raf, İskele formlarında etiketler alanlara bağlandı (`htmlFor` / `id`). Ayarlar ve Kelime Havuzu simgeli sekmelerine ad eklendi. Yangın Tüpü mobil Kaydet düğmesi koyulaştırıldı |

**Masaüstü (1280 px):**
- Mobil kartlar, alt çubuklar ve alt sayfalar görünmüyor; tablolar yerinde.
- Değişiklikler `max-md:` / `md:hidden` ile sınırlı. Tek bilinçli istisna Raf kroki tuvali.
- Raf kroki tuvali: önceden 1280 px'te de sayfa 1542 px'e taşıyordu ve lejant ekran dışında kalıyordu. Artık tuval kendi kutusunda kayıyor, lejant görünür. Daha geniş ekranlarda görünüm aynı.

## Son ölçüm

- 360 ve 390 px'te ölçülen tüm sayfalarda yatay taşma yok, 12 px altı görünür yazı yok, 48 px altı dokunma hedefi yok.
- Modallar ekrana sığıyor, alt menü içeriği kapatmıyor.

Erişilebilirlik (yaklaşık Lighthouse puanı, 360 px):
- **Tüm sayfalar ≥ 90.** En düşükler: Çöp Kutusu 92, Saklama 94, İskele 95.
- Raporlar 90 → 98
- Yangın Tüpü formu 88 → 97
- G-Draft 90 → 97
- Raf formu 90 → 97
- Ayarlar 92 → 97
- Kelime Havuzu 94 → 100

## Açık kalanlar (düşük öncelik)

- Pasif sekme yazılarının kontrastı (`components/ui/tabs`, shadcn): tüm uygulamayı etkiler, bu yüzden dokunulmadı.
- Çöp Kutusu / Saklama / Yasal'daki gri ikincil yazıların kontrastı.
- Bazı sayfalarda başlık sırası (h1 → h3 atlaması).
- Çekiliş oluşturma sayfasında etiketsiz iki alan.
- Lighthouse CLI ile resmi ölçüm yapılmadı. Puanlar, axe-core + Lighthouse ağırlıklarıyla hesaplanan yaklaşık değerler.
