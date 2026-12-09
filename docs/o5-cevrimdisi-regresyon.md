# O5 — Çevrimdışı regresyon testi (2026-12-09)

Kapsam: O1 kullanıcı değişimi / 401, O2 çevrimdışı fotoğraflı rapor, O3 Mekanik Tesisat çevrimdışı okuma/yazma,
O4 çakışma, mevcut çevrimdışı sayfalar (Raporlar, Makineler, Metraj, …).
Yöntem: backend entegrasyon testleri + kod yolu incelemesi (test ajanı) + O4 için tarayıcıda telefon/bilgisayar senaryosu.

## Pytest

8 dosya: 62 geçti, 4 başarısız. Başarısızlıklar çevrimdışıyla ilgisiz:
- `test_rapor_duplicate.py` (2): Emergent object storage yok, medya fiziksel kopyalanamıyor (ortam).
- `test_rapor_no_edit_and_disposition.py` (2): test, PDF adında ekipman adını bekliyor; sunucu rapor no veriyor (eski beklenti, O4 öncesi de vardı).
- `test_sync.py`, `test_sync_mek.py`, `test_sync_cakisma.py`, `test_metraj.py`, `test_uploads_static.py`, `test_iter18_visitor_notif_sync.py`: geçti.

## Bulunan hatalar (düzeltmeden önce listelendi; önem sırasıyla)

| # | Alan | Yer | Sorun | Kesinlik |
|---|---|---|---|---|
| 1 | O3/O4 | `syncEngine.js` senkron sonrası | Gönderilen işlemin sunucu kopyası yerelde `synced` olarak kalıyor; İmalat/NCR listeleri bu eski kopyayı sunucu verisinin üstüne yazıyor → eski durum ve eski `updated_at`, sonraki kayıtta kullanıcı kendi değişikliğiyle çakışıyor | kesin |
| 2 | O2 | `RaporModal.js` dosya yükleme | Çevrimdışıyken rapor fotoğrafları kuyruğa girmiyor, sessizce kayboluyor; yine de "N dosya yüklendi" deniyor | kesin |
| 3 | O2/O5 | `Raporlar.js` | Liste yerel kayıtları `rapor` adıyla arıyor, kayıtlar `raporlar` adıyla yazılıyor → çevrimdışı oluşturulan rapor listede görünmüyor | kesin |
| 4 | O3 | `mek_ncr_test.py` `update_ncr` | Önem "İş Güvenliği" (`IsGuvenligi`) olan NCR düzenlenemiyor/kapatılamıyor (400); kuyruktan gelirse "geçersiz" olarak takılıyor | kesin |
| 5 | O3/O4 | `MekNcrFormPage`, `MekTestFormPage` | Aynı kaydın ikinci çevrimdışı düzenlemesi, form önbellekteki eski sürümü açtığı için birincisini siliyor | kesin |
| 6 | O4 | `offlineAwareApi.js` | Kuyrukta bekleyen işlem varken çevrimiçi yapılan kayıt kuyruğu atlıyor → sonra kuyruktaki işlem kendi değişikliğiyle çakışıyor (oluşturma kuyruktaysa 404) | kesin |
| 7 | O2/O3 | Mekanik foto küçük resimleri | `<img src=/api/mek-ncr/foto…>` kimlik gönderemiyor → 401, foto görünmüyor | kesin |
| 8 | O2 | `syncEngine.js`, Bekleyen İşlemler | Başarısız/geçersiz işlemler "Tekrar dene" ile yeniden denenmiyor; tek seçenek atmak (veri kaybı) | kesin |
| 9 | O5 | `prefetchRefData.js`, `MetrajCetveli.js` | Ön yükleme adresleri/parametreleri sayfalarınkiyle eşleşmiyor (Raporlar, Metraj); cetvel çevrimdışı açılmıyor; test kayıtları ön yüklenmiyor | kesin |
| 10 | O1 | `prefetchRefData.js` | Ön yükleme zamanı cihaz geneli; A çıkıp B 30 dk içinde girerse B için ön yükleme atlanıyor | kesin |
| 11 | O4 | İmalat | Yanıt ağda kaybolursa kuyruğa giren aynı giriş kendi kaydıyla çakışabilir | olası |
| 12 | O4 | Test kaydı güncelleme | Çakışma kontrolü yok (son yazan kazanır) | kesin (tasarım boşluğu) |
| 13 | O5 | `sync.py` `ENTITY_PERMS["metraj"]` | Koleksiyon adı `metraj_cetveli`, gerçeği `metraj_cetvelleri` (şu an kullanılmıyor, gizli hata) | kesin |
| 14 | O4 | `sync.py` `_http_sonuc` | Kod içermeyen 409 ("id başka kayıtta kullanılıyor") çakışma sayılıyor; "Benimkini kullan" döngüye girer | olası, nadir |
| 15 | O1 | `oturumTemizligi.js` | Çıkışta kuyruk korunuyor ama yerel kayıtlar siliniyor; aynı kullanıcı çevrimdışı dönünce bekleyen kayıtları listede göremiyor | kesin, düşük |
| 16 | O1 | `syncEngine.js` `kullaniciyaAit` | Kullanıcının firması değişirse eski firmada kuyruğa alınan işlemler yeni oturumla gönderilir | olası, düşük |
| 17 | — | `create_ncr` | Admin var olmayan projeye NCR açabiliyor (firmasız NCR) | kesin (önceden biliniyordu) |
| 18 | O3 | `FormEylemCubugu` | Telefonda klavye açıkken Kaydet'e ilk dokunuş bazen boşa gidiyor (odak kaybı yapışkan çubuğu kaydırıyor) | olası (tarayıcıda 1 kez görüldü) |

Sağlam bulunanlar: `owner_user_id` sahiplik kontrolü (sunucu + istemci), okuma önbelleği anahtarı kullanıcı|firma içeriyor,
service worker `/api/*` yanıtlarını saklamıyor, 401'de kuyruk korunuyor, O4 telefon/bilgisayar senaryosu (çakışma ekranı, iki seçim).

## Uygulanan düzeltmeler

| # | Düzeltme |
|---|---|
| 1 | Senkron sonrası yerel kopya silinir (`synced` kopya yazılmaz); İmalat/NCR/Raporlar eski `synced` kayıtları yok sayar |
| 2 | Rapor fotoğraf/belgeleri: rapor kuyruktaysa, cihaz çevrimdışıysa ya da yükleme ağ hatası verirse `rapor_medya` işlemiyle cihazda saklanır; senkronizasyon raporu gönderdikten **sonra** yükler (`syncEngine.yalnizDosyaIslemleri`). Mesajlar gerçek sonucu söyler |
| 3 | Raporlar listesi yerel kayıtları `raporlar` adıyla okur |
| 4 | `update_ncr` önem kümesine `IsGuvenligi` eklendi (`Kritik` eski kayıtlar için kalır) |
| 5 | NCR / test formu açılırken bekleyen yerel değişiklik üstüne konur (`yerelDegisikligiUygula`); kuyruk birleştirme tüm işlemlerin verisini sırayla birleştirir |
| 6 | Aynı kayıt için kuyrukta işlem varsa çevrimiçi kayıt da kuyruğa girer ve sırayla gönderilir |
| 7 | Mekanik foto küçük resimleri `KimlikliGorsel` ile Bearer başlığıyla indirilir |
| 8 | Bekleyen İşlemler → "Tekrar dene" başarısız/geçersiz işlemleri yeniden kuyruğa alır (çakışma/yetki hariç) |
| 9 | Ön yükleme adresleri sayfalarla eşlendi (Raporlar `{limit:'500'}` + parametresiz, `/api/metraj/`, test şablonları ve kayıtları); cetvel önbellekten açılır |
| 10 | Son ön yükleme zamanı kullanıcı+firma bazında |
| 12 | Test kaydı güncellemesine çakışma kontrolü (REST + sync + form) |
| 13 | `ENTITY_PERMS["metraj"]` koleksiyonu `metraj_cetvelleri` |
| 14 | Yalnızca `code=CONFLICT` olan 409 çakışmadır; diğer 409'lar geçersiz |
| 15 | Çıkışta kuyruk korunuyorsa kullanıcının yerel kayıtları da korunur (yalnızca kendisine görünür) |
| 17 | Olmayan projeye NCR açma 404 |
| 18 | Form eylem çubuğundaki düğmeye basınca açık alan odağını kaybetmez (çubuk kaymaz) |

Testler: `tests/test_sync_cakisma.py` (+4 test: İş Güvenliği önemi, olmayan proje, kodsuz 409, test kaydı çakışması);
`test_sync*.py` 22/22 geçti.

## Açık kalanlar (karar / gerçek cihaz gerekir)

- **11** (olası): imalat girişinin yanıtı ağda kaybolursa aynı giriş kuyruktan kendi kaydıyla çakışabilir. Çakışma ekranında
  "Benimkini kullan" ile veri kaybı olmadan çözülür; idempotency anahtarı ayrı iş.
- **16** (davranış kararı): kullanıcının firması değiştiğinde eski firmada kuyruğa alınmış işlemler ne olmalı
  (beklet + sor / gönder / at)? Şu an gönderiliyor; yazılacak firmayı sunucu belirlediği için başka firmaya veri sızmaz.
- Rapor belgeleri: arayüz DOC/DOCX kabul ediyor, sunucu yalnız JPG/PNG/PDF kabul ediyor (önceden var; ayrı iş).
- Tarayıcıda doğrulanacaklar: çevrimdışı fotoğraflı rapor → senkron, gerçek telefonda klavye açıkken Kaydet.
