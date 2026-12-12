# Firma izolasyonu — uç nokta envanteri

Son güncelleme: 2026-12-11 (periyodik kontrol iş emri/muayene onayı/paylaşım uçları eklendi — `tests/test_periyodik.py`; ekstralar paylaşım linki ve giriş ekranı uçları eklendi — `tests/test_ekstralar.py`; metraj saha takibi uçları eklendi — `tests/test_metraj_saha.py`; metraj "Projeden hesapla" M4 hesap/aktarma uçları eklendi — `tests/test_metraj_hesap.py`; metraj "Projeden hesapla" okuma uçları eklendi — çapraz-firma testleri `tests/test_metraj_proje.py`; metraj proje özeti, Excel/PDF ve Excel'den geri yükleme eklendi; metraj listeleri/kalemleri/düzeltme geçmişi eklendi, eski cetvel yazma uçları kapatıldı; çapraz-firma testleri `tests/test_metraj_liste.py`, `tests/test_isolation_matrix.py`). Tablo `backend/routers/*.py` üzerinden AST taramasıyla üretildi, sonra elle
sınıflandırıldı. Kural seti: CLAUDE.md → "Kalıcı kurallar" madde 1.

Sütunlar:
- **Kimlik:** uç nokta `Depends(get_current_user)` istiyor mu (✔) / kimlik doğrulamasız mı (—).
- **Okuma scope:** fonksiyon (veya çağırdığı yardımcı) `firma_scope` / `apply_firma_scope` kullanıyor mu.
- **Yazma firma:** yazan uçlarda `require_write_firma` / `user_write_firma` ya da scope'lu filtre kullanılıyor mu (– = GET).
- **Matris:** ✔ = `tests/test_isolation_matrix.py` bu ucu çapraz-firma (A/B/firmasız/admin/anonim) olarak test ediyor.
- **Durum:** ✅ denetlendi · ❌ eksik · ⚪ firma verisi yok (referans/kullanıcıya ait veri).

Durum, güvenlik turu (2026-12-07) sonrası koda göredir. Otomatik tarama "fonksiyon scope yardımcısını çağırıyor mu" sorusuna bakar; doğruluğu çapraz-firma testleri
(`tests/test_isolation_matrix.py`) ile doğrulanır.

| Router | Uç nokta | Metot | Kimlik | Okuma scope | Yazma firma | Durum | Matris | Not |
|---|---|---|---|---|---|---|---|---|
| arsiv | `/api/arsiv/progress/{task_id}` | GET | ✔ | – | – | ✅ |  | yalnızca platform admin |
| arsiv | `/api/arsiv/start` | POST | ✔ | – | – | ✅ |  | yalnızca platform admin |
| arsiv | `/api/arsiv/download/{task_id}` | GET | ✔ | – | – | ✅ |  | yalnızca platform admin |
| auth | `/api/auth/register` | POST | — | – | – | ✅ |  | public (tasarım gereği) |
| auth | `/api/auth/verify-email` | POST | — | – | – | ✅ |  | public (tasarım gereği) |
| auth | `/api/auth/resend-code` | POST | — | – | – | ✅ |  | public (tasarım gereği) |
| auth | `/api/auth/login` | POST | — | – | – | ✅ |  | public (tasarım gereği) |
| auth | `/api/auth/me` | GET | ✔ | – | – | ⚪ |  |  |
| auth | `/api/auth/me/yetkili-bilgileri` | PUT | ✔ | – | – | ⚪ |  | Kendi periyodik kontrol yetkilisi bilgileri (services/yetkili.py) |
| auth | `/api/auth/logout` | POST | ✔ | – | – | ⚪ |  |  |
| auth | `/api/auth/admin/pending-users` | GET | ✔ | – | – | ⚪ |  |  |
| auth | `/api/auth/admin/pending-users/count` | GET | ✔ | – | – | ⚪ |  |  |
| auth | `/api/auth/admin/pending-users/{user_id}/approve` | POST | ✔ | – | – | ⚪ |  |  |
| auth | `/api/auth/admin/pending-users/{user_id}/reject` | DELETE | ✔ | – | – | ⚪ |  |  |
| auth | `/api/auth/admin/users` | GET | ✔ | – | – | ⚪ |  |  |
| auth | `/api/auth/admin/users/{user_id}/permissions` | PUT | ✔ | – | – | ⚪ |  |  |
| auth | `/api/auth/profile` | PUT | ✔ | – | – | ⚪ |  |  |
| auth | `/api/auth/change-password` | PUT | ✔ | – | – | ⚪ |  |  |
| auth | `/api/auth/admin/bootstrap` | POST | — | – | – | ✅ |  | public (tasarım gereği) |
| ayarlar | `/api/ayarlar/system-logo` | GET | — | – | – | ✅ |  | public (tasarım gereği) |
| ayarlar | `/api/ayarlar/system-logo` | PUT | ✔ | – | – | ⚪ |  |  |
| ayarlar | `/api/ayarlar/system-logo` | DELETE | ✔ | – | – | ⚪ |  |  |
| ayarlar | `/api/ayarlar/social-links` | GET | — | – | – | ✅ |  | public (tasarım gereği) |
| ayarlar | `/api/ayarlar/social-links` | PUT | ✔ | – | – | ⚪ |  |  |
| backup | `/api/backup/export` | GET | ✔ | – | – | ✅ |  | yalnızca platform admin |
| backup | `/api/backup/import` | POST | ✔ | – | – | ✅ |  | yalnızca platform admin |
| cephe_iskeleleri | `/api/cephe-iskeleleri` | GET | ✔ | ✔ | – | ✅ | ✔ | proje üzerinden scope |
| cephe_iskeleleri | `/api/cephe-iskeleleri/{iskele_id}` | GET | ✔ | ✔ | – | ✅ | ✔ |  |
| cephe_iskeleleri | `/api/cephe-iskeleleri` | POST | ✔ | ✔ | ✔ | ✅ | ✔ |  |
| cephe_iskeleleri | `/api/cephe-iskeleleri/{iskele_id}` | PUT | ✔ | ✔ | ✔ | ✅ | ✔ |  |
| cephe_iskeleleri | `/api/cephe-iskeleleri/{iskele_id}` | DELETE | ✔ | – | – | ✅ | ✔ | yalnızca platform admin |
| cephe_iskeleleri | `/api/cephe-iskeleleri/bulk-delete` | POST | ✔ | – | – | ✅ |  | yalnızca platform admin |
| dashboard | `/api/dashboard/stats` | GET | ✔ | ✔ | – | ✅ |  |  |
| dashboard | `/api/dashboard/storage-usage` | GET | ✔ | ✔ | – | ✅ |  |  |
| dashboard | `/api/dashboard/storage-quota` | PUT | ✔ | – | – | ✅ |  | yalnızca platform admin |
| draws | `/api/draws` | POST | ✔ | – | – | ✅ |  | kullanıcıya ait (user_id) |
| draws | `/api/draws` | GET | ✔ | – | – | ✅ |  | kullanıcıya ait (user_id) |
| draws | `/api/draws/{draw_id}` | GET | ✔ | – | – | ✅ |  | kullanıcıya ait (user_id) |
| draws | `/api/draws/{draw_id}/participants` | POST | ✔ | – | – | ✅ |  | kullanıcıya ait (user_id) |
| draws | `/api/draws/{draw_id}/participants/upload` | POST | ✔ | – | – | ✅ |  | kullanıcıya ait (user_id) |
| draws | `/api/draws/{draw_id}/participants` | GET | ✔ | – | – | ✅ |  | kullanıcıya ait (user_id) |
| draws | `/api/draws/{draw_id}/participants/{participant_id}` | DELETE | ✔ | – | – | ✅ |  | kullanıcıya ait (user_id) |
| draws | `/api/draws/{draw_id}/execute` | POST | ✔ | – | – | ✅ |  | kullanıcıya ait (user_id) |
| draws | `/api/draws/{draw_id}/results` | GET | ✔ | – | – | ✅ |  | kullanıcıya ait (user_id) |
| draws | `/api/draws/{draw_id}/export` | GET | ✔ | – | – | ✅ |  | kullanıcıya ait (user_id) |
| draws | `/api/draws/{draw_id}` | DELETE | ✔ | – | – | ✅ |  | kullanıcıya ait (user_id) |
| duyurular | `/api/duyurular/latest` | GET | — | – | – | ⚪ |  | public; yalnızca ortak (admin) duyurular |
| duyurular | `/api/duyurular` | GET | ✔ | – | – | ⚪ | ✔ | ortak + kendi firmasının duyuruları |
| duyurular | `/api/duyurular` | POST | ✔ | – | – | ⚪ | ✔ | firma kullanıcısının duyurusu kendi firmasına |
| duyurular | `/api/duyurular/{duyuru_id}` | PUT | ✔ | – | – | ⚪ |  |  |
| duyurular | `/api/duyurular/{duyuru_id}` | DELETE | ✔ | – | – | ⚪ |  |  |
| excel | `/api/excel/sutunlar` | GET | ✔ | – | – | ⚪ | test_excel_rapor | giriş yapmış herkes; firma verisi yok, yalnız sütun kataloğu (`services/rapor_excel.py`) |
| excel | `/api/excel/export` | POST | ✔ | ✔ | ✔ | ✅ | test_excel_rapor | `sutunlar` ile seçilen sütunlar; `firma_kapsaminda` |
| excel | `/api/excel/export-filtered` | POST | ✔ | ✔ | ✔ | ✅ |  |  |
| excel | `/api/excel/export-all` | GET | ✔ | ✔ | – | ✅ | test_excel_rapor | `?sutunlar=`; `apply_firma_scope` |
| excel | `/api/excel/template` | GET | — | – | – | ⚪ |  |  |
| excel | `/api/excel/import` | POST | ✔ | ✔ | ✔ | ✅ | test_excel_rapor | başlığa göre okur; `scoped_proje` + `require_write_firma`; satır `RaporCreate` ile doğrulanır; 9. bölüm içe aktaranın yetkili bilgileri |
| files | `/api/upload/{rapor_id}` | POST | ✔ | ✔ | ✔ | ✅ | ✔ |  |
| files | `/api/uploads/{filename}` | GET | ✔ | ✔ | – | ✅ | ✔ | imzalı bağlantı ya da Bearer + rapor firması; aksi 401 |
| files | `/api/dosyalar/{rapor_id}` | GET | ✔ | ✔ | – | ✅ | ✔ |  |
| files | `/api/dosyalar/{dosya_id}/indir` | GET | ✔ | ✔ | – | ✅ | ✔ |  |
| files | `/api/dosyalar/{dosya_id}` | DELETE | ✔ | ✔ | ✔ | ✅ | ✔ |  |
| fire_extinguisher | `/api/fire-extinguishers` | POST | ✔ | ✘ | ✔ | ✅ | ✔ |  |
| fire_extinguisher | `/api/fire-extinguishers` | GET | ✔ | ✔ | – | ✅ | ✔ |  |
| fire_extinguisher | `/api/fire-extinguishers/{inspection_id}` | GET | ✔ | ✔ | – | ✅ | ✔ |  |
| fire_extinguisher | `/api/fire-extinguishers/{inspection_id}` | PUT | ✔ | ✔ | ✔ | ✅ | ✔ |  |
| fire_extinguisher | `/api/fire-extinguishers/{inspection_id}` | DELETE | ✔ | ✔ | ✔ | ✅ | ✔ |  |
| fire_extinguisher | `/api/fire-extinguishers/{inspection_id}/pdf` | GET | ✔ | ✔ | – | ✅ |  |  |
| firmalar | `/api/admin/firmalar` | GET | ✔ | – | – | ✅ |  | yalnızca platform admin |
| firmalar | `/api/admin/denetim-kayitlari` | GET | ✔ | – | – | ✅ |  | yalnızca platform admin |
| gdraft | `/api/gdraft` | GET | ✔ | ✔ | – | ✅ | ✔ |  |
| gdraft | `/api/gdraft/{gdraft_id}` | GET | ✔ | ✔ | – | ✅ | ✔ |  |
| gdraft | `/api/gdraft` | POST | ✔ | ✔ | ✔ | ✅ | ✔ |  |
| gdraft | `/api/gdraft/{gdraft_id}` | PUT | ✔ | ✔ | ✔ | ✅ | ✔ |  |
| gdraft | `/api/gdraft/{gdraft_id}` | DELETE | ✔ | ✔ | ✔ | ✅ | ✔ |  |
| gdraft | `/api/gdraft/{gdraft_id}/pdf` | GET | ✔ | ✔ | – | ✅ | ✔ | imzalı bağlantı ya da Bearer + firma |
| iskele | `/api/iskele-bilesen-adlari` | GET | ✔ | – | – | ⚪ |  |  |
| iskele | `/api/iskele-bilesen-adlari` | POST | ✔ | – | – | ⚪ |  |  |
| iskele | `/api/iskele-bilesen-adlari/{bilesen_id}` | PUT | ✔ | – | – | ⚪ |  |  |
| iskele | `/api/iskele-bilesen-adlari/{bilesen_id}` | DELETE | ✔ | – | – | ⚪ |  |  |
| iskele | `/api/iskele-bilesen-adlari/template/excel` | GET | ✔ | – | – | ⚪ |  |  |
| iskele | `/api/iskele-bilesen-adlari/bulk-upload` | POST | ✔ | – | – | ⚪ |  |  |
| iskele | `/api/iskele-bilesen-adlari/bulk-create` | POST | ✔ | – | – | ⚪ |  |  |
| iskele | `/api/iskele-bilesenleri` | GET | ✔ | ✔ | – | ✅ | ✔ |  |
| iskele | `/api/iskele-bilesenleri` | POST | ✔ | ✘ | ✔ | ✅ | ✔ |  |
| iskele | `/api/iskele-bilesenleri/filter-options` | GET | ✔ | ✔ | – | ✅ |  |  |
| iskele | `/api/iskele-bilesenleri/{bilesen_id}` | GET | ✔ | ✔ | – | ✅ | ✔ |  |
| iskele | `/api/iskele-bilesenleri/{bilesen_id}` | PUT | ✔ | ✔ | ✔ | ✅ | ✔ |  |
| iskele | `/api/iskele-bilesenleri/{bilesen_id}` | DELETE | ✔ | ✔ | ✔ | ✅ | ✔ |  |
| iskele | `/api/iskele-bilesenleri/bulk-delete` | POST | ✔ | ✔ | ✔ | ✅ |  |  |
| iskele | `/api/iskele-bilesenleri/excel/export` | GET | ✔ | ✔ | – | ✅ |  |  |
| iskele | `/api/iskele-bilesenleri/export/zip` | GET | ✔ | ✔ | – | ✅ |  |  |
| iskele | `/api/iskele-bilesenleri/export/status/{task_id}` | GET | ✔ | – | – | ✅ |  | yalnızca platform admin |
| iskele | `/api/iskele-bilesenleri/export/download/{task_id}` | GET | ✔ | – | – | ✅ |  | yalnızca platform admin |
| iskele | `/api/iskele-bilesenleri/excel/template` | GET | — | – | – | ⚪ |  |  |
| iskele | `/api/iskele-bilesenleri/excel/import` | POST | ✔ | ✘ | ✔ | ✅ |  |  |
| iskele | `/api/iskele-bilesenleri/stats/filtered` | GET | ✔ | ✔ | – | ✅ |  |  |
| iskele | `/api/iskele-bilesenleri/stats/stok-detay` | GET | ✔ | ✔ | – | ✅ |  |  |
| iskele | `/api/iskele-bilesenleri/stats/stok-detay/excel` | GET | ✔ | ✔ | – | ✅ |  |  |
| iskele | `/api/iskele-bilesenleri/excel/export-filtered` | POST | ✔ | ✔ | ✔ | ✅ |  |  |
| kalibrasyon | `/api/kalibrasyon` | GET | ✔ | – | – | ⚪ |  | global cihaz listesi (firma alanı yok, yazma yalnızca admin) — karar: ortak |
| kalibrasyon | `/api/kalibrasyon` | POST | ✔ | – | – | ✅ |  | yalnızca platform admin |
| kalibrasyon | `/api/kalibrasyon/{cihaz_id}` | PUT | ✔ | – | – | ✅ |  | yalnızca platform admin |
| kalibrasyon | `/api/kalibrasyon/{cihaz_id}` | DELETE | ✔ | – | – | ✅ |  | yalnızca platform admin |
| kategoriler | `/api/kategoriler` | GET | ✔ | – | – | ⚪ |  |  |
| muayene_kriterleri | `/api/muayene-kriter-sablonlari` | GET | ✔ | – | – | ⚪ | test_muayene_kriterleri | global şablon; yalnız platform admin |
| muayene_kriterleri | `/api/muayene-kriter-sablonlari/bul` | GET | ✔ | – | – | ⚪ | test_muayene_kriterleri | giriş yapmış kullanıcı; global şablon (firma verisi yok) |
| muayene_kriterleri | `/api/muayene-kriter-sablonlari` | PUT | ✔ | – | – | ⚪ | test_muayene_kriterleri | yalnız platform admin; kategori+ekipman türü başına tek kayıt |
| muayene_kriterleri | `/api/muayene-kriter-sablonlari/{sablon_id}` | DELETE | ✔ | – | – | ⚪ | test_muayene_kriterleri | yalnız platform admin |
| kategoriler | `/api/kategoriler/excel/template` | GET | ✔ | – | – | ⚪ |  |  |
| kategoriler | `/api/kategoriler/excel/import` | POST | ✔ | – | – | ⚪ |  |  |
| kategoriler | `/api/kategoriler` | POST | ✔ | – | – | ⚪ |  |  |
| kategoriler | `/api/kategoriler/{kategori_id}` | PUT | ✔ | – | – | ⚪ |  |  |
| kategoriler | `/api/kategoriler/{kategori_id}` | DELETE | ✔ | – | – | ⚪ |  |  |
| kategoriler | `/api/kategoriler/bulk-delete` | POST | ✔ | – | – | ⚪ |  |  |
| makineler | `/api/makineler` | GET | ✔ | ✔ | – | ✅ | ✔ |  |
| makineler | `/api/makineler/{makine_id}` | GET | ✔ | ✔ | – | ✅ | ✔ |  |
| makineler | `/api/makineler` | POST | ✔ | ✔ | ✔ | ✅ | ✔ |  |
| makineler | `/api/makineler/{makine_id}` | PUT | ✔ | ✔ | ✔ | ✅ | ✔ |  |
| makineler | `/api/makineler/{makine_id}` | DELETE | ✔ | – | – | ✅ | ✔ | yalnızca platform admin |
| makineler | `/api/makineler/bulk-delete` | POST | ✔ | – | – | ✅ |  | yalnızca platform admin |
| makineler | `/api/makineler/excel/export` | GET | ✔ | ✔ | – | ✅ |  |  |
| makineler | `/api/makineler/excel/template` | GET | — | – | – | ⚪ |  |  |
| makineler | `/api/makineler/excel/import` | POST | ✔ | ✔ | ✔ | ✅ |  |  |
| mek_cihaz | `/api/mek/cihazlar` | POST | ✔ | ✔ | ✔ | ✅ | ✔ |  |
| mek_cihaz | `/api/mek/cihazlar` | GET | ✔ | ✔ | – | ✅ | ✔ |  |
| mek_cihaz | `/api/mek/cihazlar/ozet` | GET | ✔ | ✔ | – | ✅ |  |  |
| mek_cihaz | `/api/mek/cihazlar/{cid}` | GET | ✔ | ✔ | – | ✅ | ✔ |  |
| mek_cihaz | `/api/mek/cihazlar/{cid}` | PUT | ✔ | ✔ | ✔ | ✅ | ✔ |  |
| mek_cihaz | `/api/mek/cihazlar/{cid}` | DELETE | ✔ | ✔ | ✔ | ✅ | ✔ |  |
| mek_dxf | `/api/mek/dxf/katman-rolleri` | GET | ✔ | – | – | ⚪ |  | sabit rol listesi |
| mek_dxf | `/api/mek/dxf/isler` | POST | ✔ | ✔ | ✔ | ✅ | ✔ | `scoped_proje` + proje firmasıyla `require_write_firma`; pafta revizyonu scope'lu |
| mek_dxf | `/api/mek/dxf/isler` | GET | ✔ | ✔ | – | ✅ | ✔ |  |
| mek_dxf | `/api/mek/dxf/isler/{is_id}` | GET | ✔ | ✔ | – | ✅ | ✔ |  |
| mek_dxf | `/api/mek/dxf/isler/{is_id}` | PUT | ✔ | ✔ | ✔ | ✅ |  |  |
| mek_dxf | `/api/mek/dxf/isler/{is_id}` | DELETE | ✔ | ✔ | ✔ | ✅ | ✔ |  |
| mek_dxf | `/api/mek/dxf/esleme` | GET | ✔ | ✔ | – | ✅ | ✔ | proje bazlı katman eşlemesi |
| mek_dxf | `/api/mek/dxf/esleme` | PUT | ✔ | ✔ | ✔ | ✅ | ✔ | `scoped_proje` + `require_write_firma` |
| mek_dxf | `/api/mek/dxf/isler/{is_id}/genel` | GET | ✔ | ✔ | – | ✅ |  |  |
| mek_dxf | `/api/mek/dxf/isler/{is_id}/bolgeler/oto` | POST | ✔ | ✔ | ✔ | ✅ |  |  |
| mek_dxf | `/api/mek/dxf/isler/{is_id}/bolgeler` | PUT | ✔ | ✔ | ✔ | ✅ |  | blok scope'lu sorgulanır |
| mek_dxf | `/api/mek/dxf/isler/{is_id}/hesapla` | POST | ✔ | ✔ | ✔ | ✅ | ✔ | sonuç işin firmasıyla saklanır |
| mek_dxf | `/api/mek/dxf/sonuclar` | GET | ✔ | ✔ | – | ✅ | ✔ |  |
| mek_dxf | `/api/mek/dxf/sonuclar/{sonuc_id}` | GET | ✔ | ✔ | – | ✅ | ✔ |  |
| mek_dxf | `/api/mek/dxf/sonuclar/{sonuc_id}/pdf` | GET | ✔ | ✔ | – | ✅ | ✔ |  |
| mek_dxf | `/api/mek/dxf/sonuclar/{sonuc_id}/excel` | GET | ✔ | ✔ | – | ✅ | ✔ |  |
| mek_dxf | `/api/mek/dxf/sonuclar/{sonuc_id}/dxf` | GET | ✔ | ✔ | – | ✅ |  |  |
| mek_dxf | `/api/mek/dxf/sonuclar/{sonuc_id}/metraj-aktar` | POST | ✔ | ✔ | ✔ | ✅ | ✔ | sonuç ve metraj listesi ayrı ayrı scope'lu, aynı firma olmalı; `metraj_create` de gerekir |
| mek_imalat | `/api/mek-imalat/is-kalemleri` | GET | ✔ | ✔ | – | ✅ | ✔ |  |
| mek_imalat | `/api/mek-imalat/is-kalemleri` | POST | ✔ | ✔ | ✔ | ✅ | ✔ |  |
| mek_imalat | `/api/mek-imalat/is-kalemleri/{kid}` | PUT | ✔ | ✔ | ✔ | ✅ |  |  |
| mek_imalat | `/api/mek-imalat/is-kalemleri/{kid}` | DELETE | ✔ | ✔ | ✔ | ✅ |  |  |
| mek_imalat | `/api/mek-imalat/kayitlar` | POST | ✔ | ✔ | ✔ | ✅ | ✔ |  |
| mek_imalat | `/api/mek-imalat/kayitlar` | GET | ✔ | ✔ | – | ✅ | ✔ |  |
| mek_imalat | `/api/mek-imalat/kayitlar/{kid}` | DELETE | ✔ | ✔ | ✔ | ✅ |  |  |
| mek_imalat | `/api/mek-imalat/ilerleme` | GET | ✔ | ✔ | – | ✅ |  |  |
| mek_imalat | `/api/mek-imalat/kayitlar/upload-foto` | POST | ✔ | ✘ | ✔ | ✅ |  |  |
| mek_imalat | `/api/mek-imalat/foto` | GET | ✔ | ✔ | – | ✅ | ✔ | dosya_kayitlari / referans kayıt üzerinden firma kontrolü |
| mek_imalat | `/api/mek-imalat/vaziyet` | GET | ✔ | ✔ | – | ✅ |  |  |
| mek_imalat | `/api/mek-imalat/vaziyet/upload` | POST | ✔ | ✔ | ✔ | ✅ |  |  |
| mek_imalat | `/api/mek-imalat/vaziyet/image` | GET | ✔ | ✔ | – | ✅ | ✔ | dosya_kayitlari / referans kayıt üzerinden firma kontrolü |
| mek_imalat | `/api/mek-imalat/vaziyet` | PUT | ✔ | ✔ | ✔ | ✅ |  |  |
| mek_imalat | `/api/mek-imalat/rapor/gunluk` | GET | ✔ | ✔ | – | ✅ |  |  |
| mek_imalat | `/api/mek-imalat/rapor/haftalik` | GET | ✔ | ✔ | – | ✅ |  |  |
| mek_imalat | `/api/mek-imalat/rapor/vaziyet-a3` | GET | ✔ | ✔ | – | ✅ |  |  |
| mek_imalat | `/api/mek-imalat/qr-etiketleri` | GET | ✔ | ✔ | – | ✅ |  |  |
| mek_mahal | `/api/mek/mahal-maddeleri` | GET | ✔ | ✔ | – | ✅ | ✔ |  |
| mek_mahal | `/api/mek/mahal-maddeleri` | POST | ✔ | ✔ | ✔ | ✅ | ✔ |  |
| mek_mahal | `/api/mek/mahal-maddeleri/{mid}` | PUT | ✔ | ✔ | ✔ | ✅ | ✔ |  |
| mek_mahal | `/api/mek/mahal-maddeleri/tumu` | DELETE | ✔ | ✔ | ✔ | ✅ |  |  |
| mek_mahal | `/api/mek/mahal-maddeleri/{mid}` | DELETE | ✔ | ✔ | ✔ | ✅ | ✔ |  |
| mek_mahal | `/api/mek/mahal-maddeleri/import-docx` | POST | ✔ | ✔ | ✔ | ✅ |  |  |
| mek_mahal | `/api/mek/daire-tipi-malzeme` | GET | ✔ | ✔ | – | ✅ |  |  |
| mek_mahal | `/api/mek/daire-tipi-malzeme/excel` | GET | ✔ | ✔ | – | ✅ |  |  |
| mek_ncr_test | `/api/mek-ncr` | POST | ✔ | ✔ | ✔ | ✅ | ✔ |  |
| mek_ncr_test | `/api/mek-ncr` | GET | ✔ | ✔ | – | ✅ | ✔ |  |
| mek_ncr_test | `/api/mek-ncr/stats/summary` | GET | ✔ | ✔ | – | ✅ |  |  |
| mek_ncr_test | `/api/mek-ncr/{ncr_id}` | PUT | ✔ | ✔ | ✔ | ✅ | ✔ |  |
| mek_ncr_test | `/api/mek-ncr/{ncr_id}` | DELETE | ✔ | ✔ | ✔ | ✅ | ✔ |  |
| mek_ncr_test | `/api/mek-ncr/upload-foto` | POST | ✔ | ✘ | ✔ | ✅ |  |  |
| mek_ncr_test | `/api/mek-ncr/foto` | GET | ✔ | ✔ | – | ✅ | ✔ | dosya_kayitlari / referans kayıt üzerinden firma kontrolü |
| mek_ncr_test | `/api/mek-ncr/{ncr_id}` | GET | ✔ | ✔ | – | ✅ | ✔ |  |
| mek_ncr_test | `/api/mek-ncr/{ncr_id}/pdf` | GET | ✔ | ✔ | – | ✅ |  |  |
| mek_ncr_test | `/api/mek-ncr/bulk-pdf` | POST | ✔ | ✔ | ✔ | ✅ |  |  |
| mek_ncr_test | `/api/mek-ncr/bulk-excel` | POST | ✔ | ✔ | ✔ | ✅ |  |  |
| mek_ncr_test | `/api/mek-test/sablonlar` | GET | ✔ | ✔ | – | ✅ | ✔ |  |
| mek_ncr_test | `/api/mek-test/sablonlar` | POST | ✔ | ✘ | ✔ | ✅ | ✔ |  |
| mek_ncr_test | `/api/mek-test/sablonlar/{sid}` | PUT | ✔ | ✔ | ✔ | ✅ | ✔ |  |
| mek_ncr_test | `/api/mek-test/sablonlar/{sid}` | DELETE | ✔ | ✔ | ✔ | ✅ | ✔ |  |
| mek_ncr_test | `/api/mek-test/kayitlar` | POST | ✔ | ✔ | ✔ | ✅ | ✔ |  |
| mek_ncr_test | `/api/mek-test/kayitlar` | GET | ✔ | ✔ | – | ✅ | ✔ |  |
| mek_ncr_test | `/api/mek-test/kayitlar/{tid}` | GET | ✔ | ✔ | – | ✅ | ✔ |  |
| mek_ncr_test | `/api/mek-test/kayitlar/{tid}` | PUT | ✔ | ✔ | ✔ | ✅ | ✔ |  |
| mek_ncr_test | `/api/mek-test/kayitlar/{tid}` | DELETE | ✔ | ✔ | ✔ | ✅ | ✔ |  |
| mek_ncr_test | `/api/mek-test/kayitlar/bulk-floor` | POST | ✔ | ✔ | ✔ | ✅ |  |  |
| mek_ncr_test | `/api/mek-test/kayitlar/{tid}/to-ncr` | POST | ✔ | ✔ | ✔ | ✅ |  |  |
| mek_ncr_test | `/api/mek-test/kayitlar/{tid}/pdf` | GET | ✔ | ✔ | – | ✅ |  |  |
| mek_ncr_test | `/api/mek-test/blok-pdf` | GET | ✔ | ✔ | – | ✅ |  |  |
| mek_onay | `/api/mek/onay-dosyalari` | POST | ✔ | ✔ | ✔ | ✅ | ✔ |  |
| mek_onay | `/api/mek/onay-dosyalari` | GET | ✔ | ✔ | – | ✅ | ✔ |  |
| mek_onay | `/api/mek/onay-dosyalari/{dosya_id}` | GET | ✔ | ✔ | – | ✅ | ✔ |  |
| mek_onay | `/api/mek/onay-dosyalari/{dosya_id}` | PUT | ✔ | ✔ | ✔ | ✅ | ✔ |  |
| mek_onay | `/api/mek/onay-dosyalari/{dosya_id}` | DELETE | ✔ | ✔ | ✔ | ✅ | ✔ |  |
| mek_onay | `/api/mek/onay-dosyalari/{dosya_id}/onay-pdf` | POST | ✔ | ✔ | ✔ | ✅ |  |  |
| mek_onay | `/api/mek/onay-dosyalari/{dosya_id}/onay-pdf` | GET | ✔ | ✔ | – | ✅ |  |  |
| mek_onay | `/api/mek/onay-kalemleri` | POST | ✔ | ✔ | ✔ | ✅ |  |  |
| mek_onay | `/api/mek/onay-kalemleri/{kalem_id}` | PUT | ✔ | ✔ | ✔ | ✅ |  |  |
| mek_onay | `/api/mek/onay-kalemleri/{kalem_id}` | DELETE | ✔ | ✔ | ✔ | ✅ |  |  |
| mek_onay | `/api/mek/onay-kalemleri/{kalem_id}/markalar/{sira}/durum` | PUT | ✔ | ✔ | ✔ | ✅ |  |  |
| mek_onay | `/api/mek/onay-kalemleri/{kalem_id}/markalar/{sira}/belge` | POST | ✔ | ✔ | ✔ | ✅ |  |  |
| mek_onay | `/api/mek/onay-kalemleri/{kalem_id}/markalar/{sira}/belge` | GET | ✔ | ✔ | – | ✅ |  |  |
| mek_onay | `/api/mek/onay/excel/template` | GET | ✔ | – | – | ⚪ |  |  |
| mek_onay | `/api/mek/onay-dosyalari/{dosya_id}/excel/preview` | POST | ✔ | ✔ | ✔ | ✅ |  |  |
| mek_onay | `/api/mek/onay-dosyalari/{dosya_id}/excel/import` | POST | ✔ | ✔ | ✔ | ✅ |  |  |
| mek_onay | `/api/mek/onay-dosyalari/{dosya_id}/excel/export` | GET | ✔ | ✔ | – | ✅ |  |  |
| mek_onay | `/api/mek/onay/kullanilacak-markalar` | GET | ✔ | ✔ | – | ✅ |  |  |
| mek_onay | `/api/mek/onay/eksik-onay` | GET | ✔ | ✔ | – | ✅ |  |  |
| mek_onay | `/api/mek/onay/belge-ozet` | GET | ✔ | ✔ | – | ✅ |  |  |
| mek_pafta | `/api/mek/bloklar/generate-floors` | POST | ✔ | – | – | ⚪ |  |  |
| mek_pafta | `/api/mek/bloklar` | POST | ✔ | ✔ | ✔ | ✅ | ✔ |  |
| mek_pafta | `/api/mek/bloklar` | GET | ✔ | ✔ | – | ✅ | ✔ |  |
| mek_pafta | `/api/mek/bloklar/{blok_id}` | GET | ✔ | ✔ | – | ✅ | ✔ |  |
| mek_pafta | `/api/mek/bloklar/{blok_id}` | PUT | ✔ | ✔ | ✔ | ✅ | ✔ |  |
| mek_pafta | `/api/mek/bloklar/{blok_id}` | DELETE | ✔ | ✔ | ✔ | ✅ | ✔ |  |
| mek_pafta | `/api/mek/paftalar` | POST | ✔ | ✔ | ✔ | ✅ | ✔ |  |
| mek_pafta | `/api/mek/paftalar` | GET | ✔ | ✔ | – | ✅ | ✔ |  |
| mek_pafta | `/api/mek/paftalar/{pafta_id}` | GET | ✔ | ✔ | – | ✅ | ✔ |  |
| mek_pafta | `/api/mek/paftalar/{pafta_id}` | PUT | ✔ | ✔ | ✔ | ✅ | ✔ |  |
| mek_pafta | `/api/mek/paftalar/{pafta_id}` | DELETE | ✔ | ✔ | ✔ | ✅ | ✔ |  |
| mek_pafta | `/api/mek/paftalar/{pafta_id}/rev` | POST | ✔ | ✔ | ✔ | ✅ |  |  |
| mek_pafta | `/api/mek/paftalar/{pafta_id}/rev/{rev_no}/dosya` | GET | ✔ | ✔ | – | ✅ |  |  |
| mek_pafta | `/api/mek/pafta-notlari` | POST | ✔ | ✔ | ✔ | ✅ |  |  |
| mek_pafta | `/api/mek/pafta-notlari` | GET | ✔ | ✔ | – | ✅ |  |  |
| mek_pafta | `/api/mek/pafta-notlari/{not_id}` | PUT | ✔ | ✔ | ✔ | ✅ |  |  |
| mek_pafta | `/api/mek/pafta-notlari/{not_id}` | DELETE | ✔ | ✔ | ✔ | ✅ |  |  |
| mek_pafta | `/api/mek/pafta-notlari/upload-foto` | POST | ✔ | ✘ | ✔ | ✅ |  |  |
| mek_pafta | `/api/mek/pafta-notlari/foto` | GET | ✔ | ✔ | – | ✅ | ✔ | dosya_kayitlari / referans kayıt üzerinden firma kontrolü |
| mek_sevkiyat | `/api/mek/sevkiyatlar/validate` | POST | ✔ | ✔ | ✔ | ✅ |  |  |
| mek_sevkiyat | `/api/mek/sevkiyatlar` | POST | ✔ | ✔ | ✔ | ✅ | ✔ |  |
| mek_sevkiyat | `/api/mek/sevkiyatlar` | GET | ✔ | ✔ | – | ✅ | ✔ |  |
| mek_sevkiyat | `/api/mek/sevkiyatlar/{sid}` | GET | ✔ | ✔ | – | ✅ | ✔ |  |
| mek_sevkiyat | `/api/mek/sevkiyatlar/{sid}` | PUT | ✔ | ✔ | ✔ | ✅ | ✔ |  |
| mek_sevkiyat | `/api/mek/sevkiyatlar/{sid}` | DELETE | ✔ | ✔ | ✔ | ✅ | ✔ |  |
| mek_sevkiyat | `/api/mek/sevkiyatlar/{sid}/foto` | POST | ✔ | ✔ | ✔ | ✅ |  |  |
| mek_sevkiyat | `/api/mek/sevkiyatlar/{sid}/foto/{fid}` | GET | ✔ | ✔ | – | ✅ |  |  |
| mek_sevkiyat | `/api/mek/numuneler` | POST | ✔ | ✔ | ✔ | ✅ | ✔ |  |
| mek_sevkiyat | `/api/mek/numuneler` | GET | ✔ | ✔ | – | ✅ | ✔ |  |
| mek_sevkiyat | `/api/mek/numuneler/{nid}` | GET | ✔ | ✔ | – | ✅ | ✔ |  |
| mek_sevkiyat | `/api/mek/numuneler/{nid}` | PUT | ✔ | ✔ | ✔ | ✅ | ✔ |  |
| mek_sevkiyat | `/api/mek/numuneler/{nid}` | DELETE | ✔ | ✔ | ✔ | ✅ | ✔ |  |
| mek_sevkiyat | `/api/mek/numuneler/{nid}/rapor` | POST | ✔ | ✔ | ✔ | ✅ |  |  |
| mek_sevkiyat | `/api/mek/numuneler/{nid}/rapor` | GET | ✔ | ✔ | – | ✅ |  |  |
| mek_sevkiyat | `/api/mek/numuneler/{nid}/tutanak` | GET | ✔ | ✔ | – | ✅ |  |  |
| mek_sevkiyat | `/api/mek/numuneler/{nid}/red-ncr` | POST | ✔ | ✔ | ✔ | ✅ |  |  |
| mekanik_tesisat | `/api/mekanik-tesisat/checklist/defaults` | GET | ✔ | – | – | ⚪ |  |  |
| mekanik_tesisat | `/api/mekanik-tesisat` | POST | ✔ | ✘ | ✔ | ✅ | ✔ |  |
| mekanik_tesisat | `/api/mekanik-tesisat` | GET | ✔ | ✔ | – | ✅ | ✔ |  |
| mekanik_tesisat | `/api/mekanik-tesisat/{inspection_id}` | GET | ✔ | ✔ | – | ✅ | ✔ |  |
| mekanik_tesisat | `/api/mekanik-tesisat/{inspection_id}` | PUT | ✔ | ✔ | ✔ | ✅ | ✔ |  |
| mekanik_tesisat | `/api/mekanik-tesisat/{inspection_id}` | DELETE | ✔ | ✔ | ✔ | ✅ | ✔ |  |
| mekanik_tesisat | `/api/mekanik-tesisat/{inspection_id}/pdf` | GET | ✔ | ✔ | – | ✅ |  |  |
| metraj | `/api/metraj/` | POST | ✔ | ✔ | ✔ | ✅ | ✔ | 410 Gone (cetveller metraj listelerine taşındı; yazma kapalı, `tests/test_metraj.py`) |
| metraj | `/api/metraj/` | GET | ✔ | ✔ | – | ✅ | ✔ |  |
| metraj | `/api/metraj/{cetvel_id}` | GET | ✔ | ✔ | – | ✅ | ✔ |  |
| metraj | `/api/metraj/{cetvel_id}` | PUT | ✔ | ✔ | ✔ | ✅ | ✔ | 410 Gone (cetveller metraj listelerine taşındı; yazma kapalı, `tests/test_metraj.py`) |
| metraj | `/api/metraj/{cetvel_id}` | DELETE | ✔ | ✔ | ✔ | ✅ | ✔ | 410 Gone (cetveller metraj listelerine taşındı; yazma kapalı, `tests/test_metraj.py`) |
| metraj | `/api/metraj/{cetvel_id}/satir` | POST | ✔ | ✔ | ✔ | ✅ | ✔ | 410 Gone (cetveller metraj listelerine taşındı; yazma kapalı, `tests/test_metraj.py`) |
| metraj | `/api/metraj/{cetvel_id}/satir/{satir_id}` | PUT | ✔ | ✔ | ✔ | ✅ |  | 410 Gone (cetveller metraj listelerine taşındı; yazma kapalı, `tests/test_metraj.py`) |
| metraj | `/api/metraj/{cetvel_id}/satir/{satir_id}` | DELETE | ✔ | ✔ | ✔ | ✅ |  | 410 Gone (cetveller metraj listelerine taşındı; yazma kapalı, `tests/test_metraj.py`) |
| metraj | `/api/metraj/{cetvel_id}/satir/{satir_id}/duplicate` | POST | ✔ | ✔ | ✔ | ✅ |  | 410 Gone (cetveller metraj listelerine taşındı; yazma kapalı, `tests/test_metraj.py`) |
| metraj | `/api/metraj/{cetvel_id}/bulk-update` | PUT | ✔ | ✔ | ✔ | ✅ |  | 410 Gone (cetveller metraj listelerine taşındı; yazma kapalı, `tests/test_metraj.py`) |
| metraj | `/api/metraj/{cetvel_id}/export-excel` | GET | ✔ | ✔ | – | ✅ | ✔ |  |
| metraj | `/api/metraj/birimler/liste` | GET | — | – | – | ⚪ |  |  |
| metraj_liste | `/api/metraj/oneriler` | GET | ✔ | ✔ | – | ✅ | ✔ | öneri listeleri + firmanın kullandığı bölüm/malzeme (scope'lu distinct) |
| metraj_liste | `/api/metraj/listeler` | GET | ✔ | ✔ | – | ✅ | ✔ | `metraj_view`; filtreler (proje/blok tipi/sistem/durum) scope içinde |
| metraj_liste | `/api/metraj/listeler` | POST | ✔ | ✔ | ✔ | ✅ | ✔ | `metraj_create`; `scoped_proje` + proje firmasıyla `require_write_firma` |
| metraj_liste | `/api/metraj/listeler/{liste_id}` | GET | ✔ | ✔ | – | ✅ | ✔ | başka firma → 404 |
| metraj_liste | `/api/metraj/listeler/{liste_id}` | PUT | ✔ | ✔ | ✔ | ✅ | ✔ | başka firmanın projesine taşınamaz; onaylıysa `metraj_onay_create` |
| metraj_liste | `/api/metraj/listeler/{liste_id}` | DELETE | ✔ | ✔ | ✔ | ✅ | ✔ | yalnız taslak ve düzeltme geçmişi yoksa |
| metraj_liste | `/api/metraj/listeler/{liste_id}/durum` | PUT | ✔ | ✔ | ✔ | ✅ | ✔ | onaylı'ya geçiş / onaydan çıkış `metraj_onay_create` |
| metraj_liste | `/api/metraj/listeler/{liste_id}/gecmis` | GET | ✔ | ✔ | – | ✅ | ✔ | listenin düzeltme geçmişi |
| metraj_liste | `/api/metraj/listeler/{liste_id}/kalemler` | POST | ✔ | ✔ | ✔ | ✅ | ✔ | kalem firması = liste firması; başka firmanın liste_id'si → 404 |
| metraj_liste | `/api/metraj/listeler/{liste_id}/excel` | GET | ✔ | ✔ | – | ✅ | ✔ |  |
| metraj_liste | `/api/metraj/listeler/{liste_id}/pdf` | GET | ✔ | ✔ | – | ✅ | – | başka firmanın liste_id'si → 404 (`tests/test_metraj_ozet.py`) |
| metraj_liste | `/api/metraj/ozet` | GET | ✔ | ✔ | – | ✅ | – | `scoped_proje` + listeler `apply_firma_scope`; başka firmanın projesi → 404 (`tests/test_metraj_ozet.py`) |
| metraj_liste | `/api/metraj/ozet/excel` | GET | ✔ | ✔ | – | ✅ | – | özetle aynı scope |
| metraj_liste | `/api/metraj/ozet/pdf` | GET | ✔ | ✔ | – | ✅ | – | özetle aynı scope |
| metraj_liste | `/api/metraj/excel-ice-aktar/onizle` | POST | ✔ | ✔ | – | ✅ | – | yalnız okur; dosyadaki kalem id'leri `apply_firma_scope` ile aranır, başka firmanınki "bulunamadı" uyarısı |
| metraj_liste | `/api/metraj/excel-ice-aktar/uygula` | POST | ✔ | ✔ | ✔ | ✅ | – | `metraj_onay_create`; her satır düzeltme akışından (kalem scope + `require_write_firma`); başka firmanın kalemi atlanır |
| metraj_proje | `/api/metraj/proje-okuma/destek` | GET | ✔ | – | – | ⚪ |  | yalnızca sunucu yeteneği (DWG çevirici var mı) |
| metraj_proje | `/api/metraj/listeler/{liste_id}/proje-dosyalari` | POST | ✔ | ✔ | ✔ | ✅ | – | liste `apply_firma_scope`; okuma liste firmasıyla `require_write_firma`; GridFS metadata'sında firma |
| metraj_proje | `/api/metraj/listeler/{liste_id}/proje-dosyalari` | GET | ✔ | ✔ | – | ✅ | – | liste + okumalar `apply_firma_scope` |
| metraj_proje | `/api/metraj/listeler/{liste_id}/proje-dosyalari/aktif` | PUT | ✔ | ✔ | ✔ | ✅ | – | liste ve okuma scope'lu; okuma aynı listeye ait olmalı |
| metraj_proje | `/api/metraj/proje-okumalari/{okuma_id}` | GET | ✔ | ✔ | – | ✅ | – | `apply_firma_scope`; başka firma → 404 |
| metraj_proje | `/api/metraj/proje-okumalari/{okuma_id}/onizleme` | GET | ✔ | ✔ | – | ✅ | – | okuma scope'lu; GridFS dosyası okuma kaydından |
| metraj_proje | `/api/metraj/proje-okumalari/{okuma_id}/birim` | PUT | ✔ | ✔ | ✔ | ✅ | – | `metraj_create`; okuma firmasıyla `require_write_firma`; liste güncellemesi firma filtreli |
| metraj_proje | `/api/metraj/proje-okumalari/{okuma_id}/alanlar` | PUT | ✔ | ✔ | ✔ | ✅ | – | `metraj_create`; okuma firmasıyla `require_write_firma` |
| metraj_hesap | `/api/metraj/proje-hesaplari/{okuma_id}` | GET | ✔ | ✔ | – | ✅ | – | okuma + liste `apply_firma_scope`; şablon okuma firmasıyla aranır |
| metraj_hesap | `/api/metraj/proje-hesaplari/{okuma_id}/zincirler` | GET | ✔ | ✔ | – | ✅ | – | okuma scope'lu; hesap belgesi okuma firmasıyla |
| metraj_hesap | `/api/metraj/proje-hesaplari/{okuma_id}` | PUT | ✔ | ✔ | ✔ | ✅ | – | `metraj_create`; okuma firmasıyla `require_write_firma`; eşleme şablonu aynı firmaya yazılır |
| metraj_hesap | `/api/metraj/proje-hesaplari/{okuma_id}/cizgi-sec` | POST | ✔ | ✔ | – | ✅ | – | salt okuma; okuma scope'lu |
| metraj_hesap | `/api/metraj/proje-hesaplari/{okuma_id}/aktar` | POST | ✔ | ✔ | ✔ | ✅ | – | `metraj_create` (onaylı listede `metraj_onay_create`); kalemler liste firmasıyla, güncelleme firma filtreli |
| metraj_saha | `/api/metraj/saha/secenekler` | GET | ✔ | ✔ | – | ✅ | – | `scoped_proje`; listeler/kalemler `apply_firma_scope` |
| metraj_saha | `/api/metraj/gelen-malzeme` | POST | ✔ | ✔ | ✔ | ✅ | – | `metraj_create`; `scoped_proje` + proje firmasıyla `require_write_firma`; `mek_sevkiyatlar`'a yazar |
| metraj_saha | `/api/metraj/gelen-malzeme` | GET | ✔ | ✔ | – | ✅ | – | `scoped_proje`; sevkiyatlar `apply_firma_scope` |
| metraj_saha | `/api/metraj/gelen-malzeme/{gid}` | DELETE | ✔ | ✔ | ✔ | ✅ | – | yumuşak silme; kayıt scope'lu + `require_write_firma`; güncelleme firma filtreli |
| metraj_saha | `/api/metraj/gelen-malzeme/{gid}/foto` | POST | ✔ | ✔ | ✔ | ✅ | – | kayıt scope'lu + `require_write_firma`; GridFS `metraj_saha` metadata'sında firma |
| metraj_saha | `/api/metraj/gelen-malzeme/{gid}/foto/{fid}` | GET | ✔ | ✔ | – | ✅ | – | kayıt scope'lu; dosya kaydın `fotolar` listesinden |
| metraj_saha | `/api/metraj/saha-karsilastirma` | GET | ✔ | ✔ | – | ✅ | – | `scoped_proje`; listeler, kalemler, sevkiyatlar, imalat `apply_firma_scope` |
| metraj_saha | `/api/metraj/kalemler/{kalem_id}/benzerler` | GET | ✔ | ✔ | – | ✅ | – | kalem/liste scope'lu; aday listeler `apply_firma_scope` |
| metraj_saha | `/api/metraj/kalemler/{kalem_id}/benzerlere-uygula` | POST | ✔ | ✔ | ✔ | ✅ | – | yalnız scope'lu adaylar; her kalem M1 `duzelt` (metraj_onay_create, `require_write_firma`) |
| ekstralar | `/api/ekstralar/paylasimlar` | GET | ✔ | – | – | ✅ | – | yalnızca platform admin; firma verisi yok |
| ekstralar | `/api/ekstralar/paylasimlar` | POST | ✔ | – | – | ✅ | – | yalnızca platform admin; link kelime havuzu sahibi olarak oluşturanı saklar |
| ekstralar | `/api/ekstralar/paylasimlar/{uygulama}` | DELETE | ✔ | – | – | ✅ | – | yalnızca platform admin |
| ekstralar | `/api/ekstralar/giris-ekrani` | PUT | ✔ | – | – | ✅ | – | yalnızca platform admin |
| ekstralar | `/api/ekstralar/public/giris-ekrani` | GET | – | – | – | ✅ | – | anonim; yalnızca açık uygulama kodları; IP hız sınırı |
| ekstralar | `/api/ekstralar/public/erisim` | GET | – | – | – | ✅ | – | anonim; geçerli link token'ı ya da giriş ekranında açık uygulama |
| ekstralar | `/api/ekstralar/public/kelime/kelimeler` | GET | – | – | – | ✅ | – | anonim; yalnız linkin/ayarın kelime sahibi; salt-okunur alanlar (user_id, istatistik yok) |
| ekstralar | `/api/ekstralar/public/kelime/arama` | GET | – | – | – | ✅ | – | anonim; aynı sahip; salt-okunur |
| ekstralar | `/api/ekstralar/public/kelime/quiz` | GET | – | – | – | ✅ | – | anonim; doğru cevap gönderilmez |
| ekstralar | `/api/ekstralar/public/kelime/quiz/kontrol` | POST | – | – | – | ✅ | – | anonim; sahibin istatistiklerine yazmaz |
| ekstralar | `/api/ekstralar/public/kelime/pratik` | POST | – | – | – | ✅ | – | anonim; veritabanına yazmaz |
| periyodik | `/api/periyodik/personel` | GET | ✔ | ✔ | – | ✅ | test_periyodik | `periyodik_create`; `scoped_proje`; yalnız projenin PK firmasının (kendi ya da Müşteri Portalı ataması) `rapor_create` yetkili yetkilileri; non-admin yalnız kapsamındaki kullanıcılar (admin yetkililer hariç); iş emri oluşturma aynı listeyle doğrular |
| periyodik | `/api/periyodik/is-emirleri` | GET | ✔ | ✔ | – | ✅ | – | `kapsam=benim` → bana atananlar, aksi `periyodik_view`; `apply_firma_scope` |
| periyodik | `/api/periyodik/is-emirleri` | POST | ✔ | ✔ | ✔ | ✅ | – | `periyodik_create`; proje `scoped_proje`, firma `require_write_firma`; personel aynı firmadan |
| periyodik | `/api/periyodik/is-emirleri/{is_emri_id}` | GET | ✔ | ✔ | – | ✅ | – | scope'lu; görme: `periyodik_view`/`periyodik_onay_view`/atanmış personel |
| periyodik | `/api/periyodik/is-emirleri/{is_emri_id}` | DELETE | ✔ | ✔ | ✔ | ✅ | – | `periyodik_create`; muayenesi olan silinmez |
| periyodik | `/api/periyodik/is-emirleri/{is_emri_id}/kabul` | POST | ✔ | ✔ | ✔ | ✅ | – | yalnız atanmış personel |
| periyodik | `/api/periyodik/is-emirleri/{is_emri_id}/red` | POST | ✔ | ✔ | ✔ | ✅ | – | yalnız atanmış personel; gerekçe zorunlu |
| periyodik | `/api/periyodik/is-emirleri/{is_emri_id}/muayeneler` | POST | ✔ | ✔ | ✔ | ✅ | – | atanmış personel; rapor iş emri firmasından, tek iş emrine bağlanır |
| periyodik | `/api/periyodik/is-emirleri/{is_emri_id}/muayeneler/{muayene_id}` | DELETE | ✔ | ✔ | ✔ | ✅ | – | atanmış personel; onaydaki/onaylı çıkarılamaz |
| periyodik | `/api/periyodik/muayeneler/onaya-gonder` | POST | ✔ | ✔ | ✔ | ✅ | – | yalnız kendi taslak/iade muayeneleri; rapor kilitlenir |
| periyodik | `/api/periyodik/onay-bekleyenler` | GET | ✔ | ✔ | – | ✅ | – | `periyodik_onay_view`; scope'lu |
| periyodik | `/api/periyodik/muayeneler/{muayene_id}/onayla` | POST | ✔ | ✔ | ✔ | ✅ | – | `periyodik_onay_create`; scope'lu; kendi muayenesi 403 |
| periyodik | `/api/periyodik/muayeneler/{muayene_id}/iade` | POST | ✔ | ✔ | ✔ | ✅ | – | `periyodik_onay_create`; gerekçe zorunlu; kendi muayenesi 403 |
| periyodik | `/api/periyodik/ozet` | GET | ✔ | ✔ | – | ✅ | – | sayaçlar scope'lu |
| periyodik | `/api/periyodik/is-emirleri/{is_emri_id}/paylasim` | POST | ✔ | ✔ | ✔ | ✅ | – | `periyodik_create`; en az bir onaylı muayene; yeni token |
| periyodik | `/api/periyodik/is-emirleri/{is_emri_id}/paylasim` | DELETE | ✔ | ✔ | ✔ | ✅ | – | `periyodik_create`; linki iptal eder |
| periyodik | `/api/periyodik/is-emirleri/{is_emri_id}/eposta` | POST | ✔ | ✔ | ✔ | ✅ | – | `periyodik_create`; SMTP yoksa 503; e-postada yalnız link |
| periyodik | `/api/periyodik/public/{token}` | GET | – | – | – | ✅ | – | anonim; geçerli link token'ı; yalnız onaylı muayenelerin özet alanları; IP hız sınırı |
| periyodik | `/api/periyodik/public/{token}/pdf/{rapor_id}` | GET | – | – | – | ✅ | – | anonim; rapor o linkin onaylı muayenesi olmalı; IP hız sınırı |
| pk_firmalari | `/api/pk-firmalari` | GET | ✔ | – | – | ✅ | test_pk_firmalari | yalnız platform admin; liste, her firmada salt okunur `yetkililer` (firması bu PK firması olan yetkililer + `pk_firma_id` ile atanmış adminler) |
| pk_firmalari | `/api/pk-firmalari` | POST | ✔ | – | – | ✅ | test_pk_firmalari | yalnız platform admin; firma bilgileri + akreditasyon, ölçü aleti, muayene belgesi listeleri; tarih doğrulaması |
| pk_firmalari | `/api/pk-firmalari/olcu-aletleri` | GET | ✔ | – | – | ✅ | test_pk_firmalari | giriş yapmış kullanıcı; proje `scoped_proje` (başka firmanın projesi 404); önce formu dolduranın bağlı olduğu PK firması (admin `pk_firma_id`, diğerleri firması), sonra müşteri ataması, proje/kullanıcı firma adı eşleşmesi; o firmanın ölçü aletleri |
| pk_firmalari | `/api/pk-firmalari/{fid}` | GET | ✔ | – | – | ✅ | test_pk_firmalari | yalnız platform admin; tekil |
| pk_firmalari | `/api/pk-firmalari/{fid}` | PUT | ✔ | – | – | ✅ | test_pk_firmalari | yalnız platform admin; kayda bağlı olmayan yüklü dosyalar silinir; dosya_id yalnız bu firmanın dosyası olabilir |
| pk_firmalari | `/api/pk-firmalari/{fid}` | DELETE | ✔ | – | – | ✅ | test_pk_firmalari | yalnız platform admin; firma ve GridFS dosyaları silinir |
| pk_firmalari | `/api/pk-firmalari/{fid}/dosyalar` | POST | ✔ | – | – | ✅ | test_pk_firmalari | yalnız platform admin; logo (JPG/PNG/WEBP ≤2 MB) / belge (PDF/görsel ≤20 MB), GridFS `pk_firma` |
| pk_firmalari | `/api/pk-firmalari/{fid}/dosyalar/{dosya_id}` | GET | ✔ | – | – | ✅ | test_pk_firmalari | yalnız platform admin; yalnız o firmanın dosyası; nosniff |
| portal | `/api/portal/admin/firmalar` | GET | ✔ | – | – | ✅ | test_portal | yalnız platform admin; sistemdeki firmalar + firma kartları |
| portal | `/api/portal/admin/firmalar` | POST | ✔ | – | – | ✅ | test_portal | yalnız platform admin; firma kartı (unvan, adres, yetkili); ad mevcut firmayla eşleşirse kanonik yazım |
| portal | `/api/portal/admin/firmalar/{kart_id}` | PUT | ✔ | – | – | ✅ | test_portal | yalnız platform admin; firma adı değişmez |
| portal | `/api/portal/admin/firmalar/{kart_id}` | DELETE | ✔ | – | – | ✅ | test_portal | yalnız platform admin; aktif linki/hesabı olan firmanın kartı silinmez |
| portal | `/api/portal/admin/linkler` | GET | ✔ | – | – | ✅ | test_portal | yalnız platform admin |
| portal | `/api/portal/admin/linkler` | POST | ✔ | – | – | ✅ | test_portal | yalnız platform admin; firma mevcut olmalı; firmanın aktif linki varsa o döner |
| portal | `/api/portal/admin/linkler/{link_id}` | DELETE | ✔ | – | – | ✅ | test_portal | yalnız platform admin; link iptal |
| portal | `/api/portal/admin/hesaplar` | GET | ✔ | – | – | ✅ | test_portal | yalnız platform admin; şifre dönmez |
| portal | `/api/portal/admin/hesaplar` | POST | ✔ | – | – | ✅ | test_portal | yalnız platform admin; hesap bir firmaya bağlı |
| portal | `/api/portal/admin/hesaplar/{hesap_id}` | PUT | ✔ | – | – | ✅ | test_portal | yalnız platform admin; pasif/şifre değişimi oturumu düşürür |
| portal | `/api/portal/admin/hesaplar/{hesap_id}` | DELETE | ✔ | – | – | ✅ | test_portal | yalnız platform admin |
| portal | `/api/portal/giris/{token}` | GET | – | – | – | ✅ | test_portal | anonim; yalnız link geçerli mi (firma adı girişten önce dönmez); IP hız sınırı |
| portal | `/api/portal/giris/{token}` | POST | – | – | – | ✅ | test_portal | anonim giriş; hesap linkin firmasına ait olmalı; IP hız sınırı; portal token'ı (typ=portal) ana uygulamada geçersiz |
| portal | `/api/portal/me` | GET | portal | hesabın firması | – | ✅ | test_portal | portal token'ı |
| portal | `/api/portal/cikis` | POST | portal | – | – | ✅ | test_portal | portal oturumu kapatır |
| portal | `/api/portal/raporlar` | GET | portal | `raporlar.firma` = hesabın firması | – | ✅ | test_portal | yalnız periyodik_durum=Onaylandi; firmanın aktif linki yoksa 401 |
| portal | `/api/portal/raporlar/{rapor_id}/pdf` | GET | portal | `raporlar.firma` = hesabın firması | – | ✅ | test_portal | yalnız onaylı; başka firma 404 |
| metraj_liste | `/api/metraj/kalemler/{kalem_id}` | DELETE | ✔ | ✔ | ✔ | ✅ | ✔ | yalnız taslak listede, düzeltmesiz kalem |
| metraj_liste | `/api/metraj/kalemler/{kalem_id}/duzelt` | POST | ✔ | ✔ | ✔ | ✅ | ✔ | `metraj_onay_create`; sebep zorunlu; `metraj_duzeltmeleri`'ne yalnız ekleme |
| metraj_liste | `/api/metraj/kalemler/{kalem_id}/geri-al` | POST | ✔ | ✔ | ✔ | ✅ | ✔ | `metraj_onay_create`; geçmişe yeni kayıt |
| metraj_liste | `/api/metraj/kalemler/{kalem_id}/gecmis` | GET | ✔ | ✔ | – | ✅ | ✔ |  |
| notifications | `/api/notifications` | GET | ✔ | – | – | ✅ |  | kullanıcıya ait (user_id) |
| notifications | `/api/notifications/unread-count` | GET | ✔ | – | – | ✅ |  | kullanıcıya ait (user_id) |
| notifications | `/api/notifications/{notification_id}/read` | PUT | ✔ | – | – | ✅ |  | kullanıcıya ait (user_id) |
| notifications | `/api/notifications/mark-all-read` | PUT | ✔ | – | – | ✅ |  | kullanıcıya ait (user_id) |
| notifications | `/api/notifications/{notification_id}` | DELETE | ✔ | – | – | ✅ |  | kullanıcıya ait (user_id) |
| notifications | `/api/notifications/feedback` | POST | ✔ | – | – | ✅ |  | kullanıcıya ait (user_id) |
| notifications | `/api/notifications/admin-message` | POST | ✔ | – | – | ✅ |  | kullanıcıya ait (user_id) |
| notifications | `/api/notifications/users-for-message` | GET | ✔ | – | – | ✅ |  | kullanıcıya ait (user_id) |
| operatorler | `/api/operatorler` | GET | ✔ | ✔ | – | ✅ | ✔ | proje üzerinden scope |
| operatorler | `/api/operatorler/{operator_id}` | GET | ✔ | ✔ | – | ✅ | ✔ |  |
| operatorler | `/api/operatorler` | POST | ✔ | ✔ | ✔ | ✅ | ✔ |  |
| operatorler | `/api/operatorler/{operator_id}` | PUT | ✔ | ✔ | ✔ | ✅ | ✔ |  |
| operatorler | `/api/operatorler/{operator_id}` | DELETE | ✔ | – | – | ✅ | ✔ | yalnızca platform admin |
| operatorler | `/api/operatorler/bulk-delete` | POST | ✔ | – | – | ✅ |  | yalnızca platform admin |
| projeler | `/api/projeler` | GET | ✔ | ✔ | – | ✅ | ✔ | apply_firma_scope(projeler.firma_adi) |
| projeler | `/api/projeler/{proje_id}` | GET | ✔ | ✔ | – | ✅ | ✔ |  |
| projeler | `/api/projeler` | POST | ✔ | – | – | ✅ | ✔ | yalnızca platform admin |
| projeler | `/api/projeler/{proje_id}` | PUT | ✔ | – | – | ✅ | ✔ | yalnızca platform admin |
| projeler | `/api/projeler/{proje_id}` | DELETE | ✔ | – | – | ✅ | ✔ | yalnızca platform admin |
| projeler | `/api/projeler/migrate` | POST | ✔ | – | – | ✅ |  | yalnızca platform admin |
| projeler | `/api/projeler/bulk-delete` | POST | ✔ | – | – | ✅ |  | yalnızca platform admin |
| qr | `/api/qr` | POST | ✔ | ✔ | ✔ | ✅ |  |  |
| qr | `/api/qr/{qr_id}/image` | GET | — | – | – | ✅ |  | public (köprü URL'sinin QR görseli) |
| qr | `/api/qr/{qr_id}/info` | GET | ✔ | ✔ | – | ✅ | ✔ |  |
| qr | `/api/qr/rebind` | PUT | ✔ | ✔ | ✔ | ✅ | ✔ |  |
| qr | `/api/qr/{qr_id}` | GET | — | – | – | ✅ |  | public köprü (yalnızca yönlendirme) |
| raf_inspection | `/api/raf-inspections` | POST | ✔ | ✘ | ✔ | ✅ | ✔ |  |
| raf_inspection | `/api/raf-inspections` | GET | ✔ | ✔ | – | ✅ | ✔ |  |
| raf_inspection | `/api/raf-inspections/{inspection_id}` | GET | ✔ | ✔ | – | ✅ | ✔ |  |
| raf_inspection | `/api/raf-inspections/{inspection_id}` | PUT | ✔ | ✔ | ✔ | ✅ | ✔ |  |
| raf_inspection | `/api/raf-inspections/{inspection_id}` | DELETE | ✔ | ✔ | ✔ | ✅ | ✔ |  |
| raf_inspection | `/api/raf-inspections/{inspection_id}/pdf` | GET | ✔ | ✔ | – | ✅ |  |  |
| raporlar | `/api/raporlar` | GET | ✔ | ✔ | – | ✅ | ✔ |  |
| raporlar | `/api/raporlar/{rapor_id}` | GET | ✔ | ✔ | – | ✅ | ✔ |  |
| raporlar | `/api/raporlar` | POST | ✔ | ✔ | ✔ | ✅ | ✔ |  |
| raporlar | `/api/raporlar/{rapor_id}/duplicate` | POST | ✔ | ✔ | ✔ | ✅ | ✔ |  |
| raporlar | `/api/raporlar/{rapor_id}` | PUT | ✔ | ✔ | ✔ | ✅ | ✔ |  |
| raporlar | `/api/raporlar/{rapor_id}` | DELETE | ✔ | ✔ | ✔ | ✅ | ✔ |  |
| raporlar | `/api/raporlar/{rapor_id}/durum` | PATCH | ✔ | ✔ | ✔ | ✅ | ✔ |  |
| raporlar | `/api/raporlar/bulk-pdf` | POST | ✔ | ✔ | ✔ | ✅ |  |  |
| raporlar | `/api/raporlar/bulk-delete` | POST | ✔ | ✔ | ✔ | ✅ | ✔ |  |
| raporlar | `/api/raporlar/zip-export` | POST | ✔ | ✔ | ✔ | ✅ |  |  |
| raporlar | `/api/raporlar/proje-zip-export/{proje_id}` | GET | ✔ | ✔ | – | ✅ | ✔ |  |
| raporlar | `/api/raporlar/migrate` | POST | ✔ | – | – | ✅ |  | yalnızca platform admin |
| raporlar | `/api/raporlar/migrate-bulk` | POST | ✔ | – | – | ✅ |  | yalnızca platform admin |
| raporlar | `/api/raporlar/public/{rapor_id}` | GET | — | – | – | ✅ | ✔ | public; yalnızca doğrulama alanları + imzalı görseller |
| raporlar | `/api/raporlar/public/{rapor_id}/qr` | GET | — | – | – | ✅ |  | public (tasarım gereği) |
| raporlar | `/api/raporlar/public/{rapor_id}/share-info` | GET | — | – | – | ✅ |  | public (tasarım gereği) |
| static | `/api/sehirler` | GET | — | – | – | ⚪ |  |  |
| static | `/api/kategori-alt-kategoriler` | GET | — | – | – | ⚪ |  |  |
| sync | `/api/sync/batch` | POST | ✔ | ✔ | ✔ | ✅ | ✔ | entity bazlı firma/proje scope + require_write_firma; `mek_imalat_kayit` / `mek_ncr` / `mek_test_kayit` / `metraj_kalemler` / `metraj_duzeltme` / `metraj_geri_al` REST ucunun kendi fonksiyonuyla (eski `metraj` / `metraj_satirlar` işlemleri reddedilir; `tests/test_metraj_liste.py`) (aynı scope); çakışmada 409/`conflict` + scope'lu `server_doc` (`tests/test_sync_cakisma.py`); `owner_user_id` oturumla eşleşmeli (`tests/test_sync_mek.py`) |
| sync | `/api/sync/ping` | GET | ✔ | – | – | ⚪ |  |  |
| trash | `/api/admin/trash` | GET | ✔ | – | – | ✅ |  | yalnızca platform admin |
| trash | `/api/admin/trash/count` | GET | ✔ | – | – | ✅ |  | yalnızca platform admin |
| trash | `/api/admin/trash/restore/{item_type}/{item_id}` | POST | ✔ | – | – | ✅ |  | yalnızca platform admin |
| trash | `/api/admin/trash/permanent/{item_type}/{item_id}` | DELETE | ✔ | – | – | ✅ |  | yalnızca platform admin |
| trash | `/api/admin/trash/empty` | DELETE | ✔ | – | – | ✅ |  | yalnızca platform admin |
| trash | `/api/admin/trash/auto-purge` | POST | ✔ | – | – | ✅ |  | yalnızca platform admin |
| roller | `/api/roller` | GET | ✔ | – | – | ⚪ |  | yalnızca platform admin; roller global (firma verisi değil) |
| roller | `/api/roller` | POST | ✔ | – | – | ⚪ |  | yalnızca platform admin |
| roller | `/api/roller/{rol_id}` | PUT | ✔ | – | – | ⚪ |  | yalnızca platform admin; izinler roldeki kullanıcılara yayılır |
| roller | `/api/roller/{rol_id}` | DELETE | ✔ | – | – | ⚪ |  | yalnızca platform admin; kullanıcılar `hedef_rol_id`'ye taşınır |
| users | `/api/users` | GET | ✔ | – | – | ✅ |  | yalnızca platform admin |
| users | `/api/users` | POST | ✔ | – | – | ✅ |  | yalnızca platform admin |
| users | `/api/users/{user_id}` | PUT | ✔ | – | – | ✅ |  | yalnızca platform admin |
| users | `/api/users/{user_id}` | DELETE | ✔ | – | – | ✅ |  | yalnızca platform admin |
| users | `/api/users/bulk-delete` | POST | ✔ | – | – | ✅ |  | yalnızca platform admin |
| vocabulary | `/api/vocabulary` | POST | ✔ | – | – | ✅ |  | kullanıcıya ait (user_id) |
| vocabulary | `/api/vocabulary` | GET | ✔ | – | – | ✅ |  | kullanıcıya ait (user_id) |
| vocabulary | `/api/vocabulary/search` | GET | ✔ | – | – | ✅ |  | kullanıcıya ait (user_id) |
| vocabulary | `/api/vocabulary/quiz/generate` | GET | ✔ | – | – | ✅ |  | kullanıcıya ait (user_id) |
| vocabulary | `/api/vocabulary/quiz/submit` | POST | ✔ | – | – | ✅ |  | kullanıcıya ait (user_id) |
| vocabulary | `/api/vocabulary/practice/sentence` | POST | ✔ | – | – | ✅ |  | kullanıcıya ait (user_id) |
| vocabulary | `/api/vocabulary/statistics` | GET | ✔ | – | – | ✅ |  | kullanıcıya ait (user_id) |
| vocabulary | `/api/vocabulary/excel/template` | GET | ✔ | – | – | ✅ |  | kullanıcıya ait (user_id) |
| vocabulary | `/api/vocabulary/excel/export` | GET | ✔ | – | – | ✅ |  | kullanıcıya ait (user_id) |
| vocabulary | `/api/vocabulary/excel/import` | POST | ✔ | – | – | ✅ |  | kullanıcıya ait (user_id) |
| vocabulary | `/api/vocabulary/{word_id}` | GET | ✔ | – | – | ✅ |  | kullanıcıya ait (user_id) |
| vocabulary | `/api/vocabulary/{word_id}` | PUT | ✔ | – | – | ✅ |  | kullanıcıya ait (user_id) |
| vocabulary | `/api/vocabulary/{word_id}` | DELETE | ✔ | – | – | ✅ |  | kullanıcıya ait (user_id) |
| yasal | `/api/yasal/public/metinler` | GET | — | – | – | ✅ |  | public: yalnızca yayındaki/arşiv sürümler |
| yasal | `/api/yasal/public/{yol}` | GET | — | – | – | ✅ |  | public: yalnızca yayındaki/arşiv sürümler |
| yasal | `/api/yasal/public/{yol}/surumler` | GET | — | – | – | ✅ |  | public: yalnızca yayındaki/arşiv sürümler |
| yasal | `/api/yasal/public/{yol}/v/{no}` | GET | — | – | – | ✅ |  | public: yalnızca yayındaki/arşiv sürümler |
| yasal | `/api/yasal/dosya/{surum_id}` | GET | — | – | – | ✅ |  | public: yalnızca yayındaki/arşiv sürümler |
| yasal | `/api/yasal/bekleyen` | GET | ✔ | – | – | ✅ |  | kullanıcıya ait (kendi user_id'si) |
| yasal | `/api/yasal/onay` | POST | ✔ | – | – | ✅ |  | kullanıcıya ait (kendi user_id'si) |
| yasal | `/api/yasal/benim` | GET | ✔ | – | – | ✅ |  | kullanıcıya ait (kendi user_id'si) |
| yasal | `/api/yasal/geri-cek` | POST | ✔ | – | – | ✅ |  | kullanıcıya ait (kendi user_id'si) |
| yasal | `/api/yasal/admin/metinler` | GET | ✔ | – | – | ✅ |  | yalnızca platform admin |
| yasal | `/api/yasal/admin/metinler` | POST | ✔ | – | – | ✅ |  | yalnızca platform admin |
| yasal | `/api/yasal/admin/metinler/{metin_id}` | PATCH | ✔ | – | – | ✅ |  | yalnızca platform admin |
| yasal | `/api/yasal/admin/surumler/{surum_id}` | GET | ✔ | – | – | ✅ |  | yalnızca platform admin |
| yasal | `/api/yasal/admin/metinler/{metin_id}` | DELETE | ✔ | – | – | ✅ |  | yalnızca platform admin |
| yasal | `/api/yasal/admin/metinler/{metin_id}/surumler` | POST | ✔ | – | – | ✅ |  | yalnızca platform admin |
| yasal | `/api/yasal/admin/surumler/{surum_id}` | PUT | ✔ | – | – | ✅ |  | yalnızca platform admin |
| yasal | `/api/yasal/admin/surumler/{surum_id}` | DELETE | ✔ | – | – | ✅ |  | yalnızca platform admin |
| yasal | `/api/yasal/admin/surumler/{surum_id}/dosya` | POST | ✔ | – | – | ✅ |  | yalnızca platform admin |
| yasal | `/api/yasal/admin/surumler/{surum_id}/dosya` | DELETE | ✔ | – | – | ✅ |  | yalnızca platform admin |
| yasal | `/api/yasal/admin/surumler/{surum_id}/dosya` | GET | ✔ | – | – | ✅ |  | yalnızca platform admin |
| yasal | `/api/yasal/admin/surumler/{surum_id}/yayinla` | POST | ✔ | – | – | ✅ |  | yalnızca platform admin |
| yasal | `/api/yasal/admin/rapor` | GET | ✔ | – | – | ✅ |  | yalnızca platform admin |
| yasal | `/api/yasal/admin/kullanici/{user_id}` | GET | ✔ | – | – | ✅ |  | yalnızca platform admin |
| yasal | `/api/yasal/admin/disari-aktar` | GET | ✔ | – | – | ✅ |  | yalnızca platform admin |
| kvkk-basvuru | `/api/kvkk-basvuru/public` | POST | — | – | – | ✅ |  | public (e-posta doğrulamalı başvuru / sabit liste) |
| kvkk-basvuru | `/api/kvkk-basvuru/public/dogrula` | POST | — | – | – | ✅ |  | public (e-posta doğrulamalı başvuru / sabit liste) |
| kvkk-basvuru | `/api/kvkk-basvuru` | POST | ✔ | – | – | ✅ |  | kullanıcıya ait (kendi user_id'si) |
| kvkk-basvuru | `/api/kvkk-basvuru/benim` | GET | ✔ | – | – | ✅ |  | kullanıcıya ait (kendi user_id'si) |
| kvkk-basvuru | `/api/kvkk-basvuru/admin` | GET | ✔ | – | – | ✅ |  | yalnızca platform admin |
| kvkk-basvuru | `/api/kvkk-basvuru/admin/ozet` | GET | ✔ | – | – | ✅ |  | yalnızca platform admin |
| kvkk-basvuru | `/api/kvkk-basvuru/admin/{bid}` | GET | ✔ | – | – | ✅ |  | yalnızca platform admin |
| kvkk-basvuru | `/api/kvkk-basvuru/admin/{bid}/durum` | POST | ✔ | – | – | ✅ |  | yalnızca platform admin |
| kvkk-basvuru | `/api/kvkk-basvuru/admin/{bid}/dokum` | GET | ✔ | – | – | ✅ |  | yalnızca platform admin |
| kvkk-basvuru | `/api/kvkk-basvuru/admin/{bid}/silme-onayla` | POST | ✔ | – | – | ✅ |  | yalnızca platform admin |
| kvkk-basvuru | `/api/kvkk-basvuru/turler` | GET | — | – | – | ✅ |  | public (e-posta doğrulamalı başvuru / sabit liste) |
| saklama | `/api/saklama/politikalar` | GET | ✔ | – | – | ✅ |  | yalnızca platform admin |
| saklama | `/api/saklama/politikalar/{tur}` | PUT | ✔ | – | – | ✅ |  | yalnızca platform admin |
| saklama | `/api/saklama/calistir` | POST | ✔ | – | – | ✅ |  | yalnızca platform admin |
| saklama | `/api/saklama/imha-kayitlari` | GET | ✔ | – | – | ✅ |  | yalnızca platform admin |
| ziyaretci_mesajlari | `/api/public/mesaj` | POST | — | – | – | ✅ |  | public (tasarım gereği) |
| ziyaretci_mesajlari | `/api/admin/mesajlar` | GET | ✔ | – | – | ⚪ |  |  |
| ziyaretci_mesajlari | `/api/admin/mesajlar/unread-count` | GET | ✔ | – | – | ⚪ |  |  |
| ziyaretci_mesajlari | `/api/admin/mesajlar/{mesaj_id}/okundu` | PUT | ✔ | – | – | ⚪ |  |  |
| ziyaretci_mesajlari | `/api/admin/mesajlar/{mesaj_id}` | DELETE | ✔ | – | – | ⚪ |  |  |
| ziyaretci_mesajlari | `/api/admin/mesajlar/mail-config` | GET | ✔ | – | – | ⚪ |  |  |
| ziyaretci_mesajlari | `/api/admin/mesajlar/test-email` | POST | ✔ | – | – | ⚪ |  |  |
| ziyaretci_mesajlari | `/api/admin/mesajlar/{mesaj_id}/yanitla` | POST | ✔ | – | – | ⚪ |  |  |
