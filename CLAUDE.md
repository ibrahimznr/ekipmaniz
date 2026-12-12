# CLAUDE.md — Ekipmanİz

Ekipmanİz ("Ekipmanın Dijital İzi"): inşaat şantiyeleri için saha ekipmanı ve mekanik tesisat kontrol PWA'sı.
Arayüz dili **Türkçe** (i18n ile İngilizce de var). Proje önce Emergent platformunda geliştirildi;
artık yerelde (Windows) geliştiriliyor. Emergent kalıntıları için aşağıdaki "Emergent kalıntıları" bölümüne bakın.

## Mimari özet

```
React 19 PWA (CRA + CRACO, Tailwind, shadcn/ui)  ──HTTP/JSON + Bearer JWT──►  FastAPI (uvicorn)  ──Motor──►  MongoDB
   │ IndexedDB (idb) + Workbox service worker                                  │
   └─ çevrimdışı okuma önbelleği + bekleyen işlemler kuyruğu (/api/sync)          └─ dosyalar: Object Storage (Emergent) veya yerel uploads/
```

- **Kimlik doğrulama:** Kendi JWT'si (`backend/routers/auth.py`, PyJWT HS256, bcrypt/passlib). Clerk vb. harici auth **yok**.
  Token frontend'de `localStorage.token` içinde tutulur; `frontend/src/utils/api.js` ve `utils/axios.js` header'a ekler.
- **Yetki:** `backend/services/permissions.py` — rol (`admin` / diğerleri) + kullanıcı bazlı `*_view` / `*_create` izinleri
  (`PERMISSION_KEYS`, frontend UI ile birebir eşleşmeli) + **firma izolasyonu** (aşağıdaki kurallara bakın).
- **Router kaydı:** `backend/server.py`. Bir kısmı `/api` prefix'li `api_router` altında, `mek_*`, `sync`, `backup`,
  `ayarlar`, `raf_inspection`, `fire_extinguisher` router'ları doğrudan `app`'e eklenir (prefix'lerini kendi tanımlar).
- **Startup:** `server.py` `startup_db` → object storage init, index oluşturma, varsayılan kategori/proje seed'i (admin OLUŞTURMAZ; bkz. `scripts/create_admin.py`).
- **PDF/Excel:** ReportLab (Türkçe font LiberationSans: `frontend/public/fonts/`), openpyxl, zipstream-ng; DXF: ezdxf (backend), dxf-viewer (frontend, web worker).
- **Çevrimdışı:** `frontend/src/services/` (`offlineDB.js`, `offlineAwareApi.js`, `offlineReadApi.js`, `syncEngine.js`, `prefetchRefData.js`), `src/service-worker.js`.

## Klasörler

| Yol | İçerik |
|---|---|
| `backend/server.py` | FastAPI app, CORS, router kaydı, startup seed |
| `backend/database.py` | Motor client (`MONGO_URL`, `DB_NAME`) |
| `backend/routers/` | Endpoint modülleri (raporlar, iskele, cephe_iskeleleri, makineler, metraj, gdraft, duyurular, trash, backup, sync, `mek_*` mekanik tesisat modülleri…) |
| `backend/models/` | Pydantic modelleri |
| `backend/services/` | `permissions.py` (yetki + firma scope), `object_storage.py`, `mail.py` (SMTP), `rapor_pdf.py`, `rapor_service.py` |
| `backend/tests/` | pytest entegrasyon testleri (çalışan backend'e HTTP + doğrudan Mongo) |
| `backend/scripts/create_admin.py` | İlk admin'i oluşturan tek seferlik komut (`python -m scripts.create_admin`) |
| `backend/seed_admin.py`, `update_projects.py` | Bakım scriptleri (`seed_admin.py --list` / `--reset`) |
| `frontend/src/pages/` | Sayfalar (`Mek*` = mekanik tesisat, `cekilis/` = çekiliş/oyun/kelime modülleri) |
| `frontend/src/components/` | Uygulama bileşenleri; `components/ui/` = shadcn/ui (elle düzenleme gerekmedikçe dokunma) |
| `frontend/src/i18n/locales/` | `tr.json`, `en.json` |
| `frontend/plugins/` | Emergent'e özel CRACO eklentileri (visual-edits, health-check) — env ile kapalı |
| `uploads/` | Yerel dosya deposu (backend `ROOT/uploads`; git'te değil, kişisel veri içerebilir) |
| `memory/PRD.md` | Emergent dönemi ürün gereksinim/iş günlüğü (yerelde; git'te değil) |
| `test_reports/`, `test_result.md`, `backend_test.py`, `tests/` (kök) | Emergent test ajanı çıktıları/eski scriptler (yerelde; git'te değil) |
| `.emergent/` | Emergent pod yapılandırması (cron vb.) — yerelde kullanılmaz; git'te değil (`.gitignore`) |

## Yerelde çalıştırma (Windows, PowerShell)

Ön koşullar: Python 3.11, Node (yarn 1.22), MongoDB servisi `localhost:27017`'de çalışıyor.

Backend (port 8001):
```powershell
cd backend
python -m venv venv            # ilk kez
.\venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env     # ilk kez; SECRET_KEY'i doldurun (≥32 karakter, yoksa backend başlamaz)
uvicorn server:app --reload --host 127.0.0.1 --port 8001
```
İlk admin (veritabanında hiç admin yokken, tek seferlik):
```powershell
$env:ADMIN_EMAIL = "..."; $env:ADMIN_PASSWORD = "..."   # en az 12 karakter
python -m scripts.create_admin
Remove-Item env:ADMIN_PASSWORD
```
Sağlık kontrolü: `GET http://localhost:8001/health`

Frontend (port 3000):
```powershell
cd frontend
yarn install
yarn start
```
`yarn build` → üretim derlemesi (service worker yalnızca production build'de devrede).

## Testler

Backend testleri **entegrasyon testidir**: çalışan bir backend'e (`REACT_APP_BACKEND_URL`, varsayılan
`http://localhost:8001`) HTTP ile gider ve `MONGO_URL`/`DB_NAME` ile doğrudan Mongo'ya yazar/siler. Önce backend ve MongoDB çalışıyor olmalı.
`tests/conftest.py` otomatik olarak `backend/.env` ve `backend/.env.test` dosyalarını yükler. Test hesapları
`tests/_creds.py` üzerinden **yalnızca** ortamdan okunur (`TEST_ADMIN_EMAIL`, `TEST_ADMIN_PASSWORD`, `TEST_INSPECTOR_*`, …);
şablon: `backend/.env.test.example`. `TEST_ADMIN_*` eksikse pytest açık bir hatayla durur.

```powershell
cd backend
$env:PYTHONIOENCODING = "utf-8"
.\venv\Scripts\python.exe -m pytest tests -q -rfEs
```
Tek dosya: `... -m pytest tests/test_iter25_firma_scope_consolidation.py -q`
Frontend: `yarn test` (CRA/Jest; şu an anlamlı test yok).

Yerel başlangıç durumu (2026-12-07): 162 geçti, 77 başarısız, 59 hata, 9 atlandı (~17 dk). Başarısızlıkların çoğu ortam kaynaklı:
Emergent object storage yok, SMTP yok, testlerin beklediği gerçek kullanıcı hesapları/seed veriler yerel DB'de yok,
tek-oturum kuralı (`SESSION_EXPIRED_OTHER_DEVICE`) ve hız sınırı (429). Yeni bir hatayı bu başlangıç durumuna göre değerlendir.

## Ortam değişkenleri

Şablonlar: `backend/.env.example`, `backend/.env.test.example`, `frontend/.env.example`. Gerçek değerleri buraya veya commit'e yazma
(`.env` dosyaları `.gitignore`'da).

`backend/.env`
| Değişken | Zorunlu | Açıklama |
|---|---|---|
| `MONGO_URL` | evet | Mongo bağlantı adresi (yerelde `mongodb://localhost:27017`) |
| `DB_NAME` | evet | Veritabanı adı |
| `CORS_ORIGINS` | hayır | Tanımlı ama kod şu an `allow_origins=["*"]` kullanıyor |
| `SECRET_KEY` | **evet** | JWT imza anahtarı, ≥32 karakter; yoksa/kısaysa backend başlamaz. Değiştirmek tüm oturumları düşürür |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_USERNAME` | hayır | Yalnızca `scripts.create_admin` okur; iş bitince kaldırın |
| `ADMIN_BOOTSTRAP_TOKEN` | hayır | `POST /api/auth/admin/bootstrap` için |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_USE_TLS`, `EMAILS_FROM_NAME` | hayır | E-posta gönderimi (`services/mail.py`); boşsa mail özellikleri hata verir |
| `STORAGE_QUOTA_MB` | hayır | Dashboard depolama göstergesi kotası |
| `EMERGENT_LLM_KEY` | hayır | Emergent Object Storage anahtarı; yoksa object storage kapalı (bkz. aşağı) |
| `DWG2DXF_PATH` | hayır | LibreDWG `dwg2dxf` yolu (boşsa PATH); yoksa metraj DWG yüklemesi "DXF olarak kaydedin" der |
| `METRAJ_PROJE_ISCI` | hayır | Aynı anda çalışan DXF okuma süreci sayısı (varsayılan 1) |

`frontend/.env`
| Değişken | Açıklama |
|---|---|
| `REACT_APP_BACKEND_URL` | Backend kök adresi (yerelde `http://localhost:8001`) |
| `REACT_APP_ENABLE_VISUAL_EDITS`, `ENABLE_HEALTH_CHECK`, `DISABLE_HOT_RELOAD` | Emergent CRACO eklentileri; yerelde boş/false bırak |

## Kalıcı kurallar (her oturumda uy)

1. **Firma izolasyonu (deny-by-default).** Tüm veri erişimi `backend/services/permissions.py` içindeki
   `firma_scope` / `apply_firma_scope` / `user_write_firma` ile yapılır. Router içinde kendi firma filtresini yazma.
   - Okuma/listeleme: Mongo filtresine `apply_firma_scope(flt, user)` uygula (legacy koleksiyonlarda alan adı `firma`:
     `apply_firma_scope(flt, user, "firma")`). Tekil kayıt başka firmaya aitse 404 dön.
   - Yazma: belgeye yazılacak firma her zaman `user_write_firma(user, istenen)` ile belirlenir; non-admin'in gönderdiği firma yok sayılır.
     Oluşturma/güncelleme uç noktalarında `require_write_firma(user, istenen)` kullan (firmasız non-admin → 403). Güncelleme
     gövdesindeki `firma_adi` de bundan geçmeli; aksi halde kayıt başka firmaya taşınabilir. Silme filtreleri de scope'lanmalı.
   - `if role != "admin" and user.get("firma_adi"): ...` desenini KULLANMA: firmasız kullanıcıda filtre hiç uygulanmaz (sızıntı).
     `?firma=` gibi filtre parametreleri yalnızca `firma_scope(user) is None` (admin) iken uygulanır.
   - Admin → filtre yok. `firma_adi` boş non-admin kullanıcı **hiçbir veriyi göremez** (`__NO_FIRMA_DENY__` sentinel) ve yazamaz (403).
   - **PK firması kapsamı:** kullanıcının firması bir periyodik kontrol firmasıysa (`pk_firmalari` kısa adı/unvanı),
     Müşteri Portalı'nda o firmaya atanmış müşteriler (`portal_firmalari.pk_firma_id`) de kapsamına girer:
     `get_current_user` `user["_firma_kapsami"]`'nı doldurur, `firma_scope` o zaman `{"$in": [...]}` döner (tek firmada
     eskisi gibi metin). Bu yüzden scope'u Python'da `==` ile karşılaştırma; `firma_kapsaminda(user, firma)` kullan.
     `user_write_firma` istenen firmayı yalnız kapsamdaysa yazar. Kapsam tek yönlü: müşteri kullanıcısı PK firmasını görmez.
   - Yeni endpoint/koleksiyon eklerken bu kuralı uygula ve `tests/test_firma_iskele_isolation.py` tarzında çapraz-firma testi ekle.
2. **Test verileri:** Yeni test/seed verilerinde yalnızca `@example.com` e-posta adresleri kullan. Şifreleri ve
   kimlik bilgilerini dosyalara (test, seed, md, json) yazma; ortam değişkeninden veya çalışma anında üret.
3. **KVKK:** KVKK aydınlatma/açık rıza vb. metinlerin hukuki içeriğini yazma; `[KVKK METNİ — HUKUK BİRİMİ TARAFINDAN DOLDURULACAK]`
   gibi açık bir yer tutucu bırak.
4. **Tasarım:** Mobil öncelikli tasarla (sahada telefonla kullanılıyor), ama masaüstü görünümünü bozma; değişiklikleri
   hem dar (≈375px) hem geniş ekranda kontrol et. Tailwind breakpoint'leri (`sm:`/`md:`/`lg:`) ile genişlet.
5. **Git:** Her anlamlı iş adımından sonra açıklayıcı bir commit at (küçük, odaklı commit'ler; `.env`/sırları commit'leme).

## Bilinen tuzaklar / Emergent kalıntıları

- **Object storage:** `services/object_storage.py` Emergent'in `integrations.emergentagent.com` servisine bağlı ve
  `EMERGENT_LLM_KEY` ister. Anahtar yokken: `mek_*` yüklemeleri 500 döner; `routers/files.py` rapor medyası yüklemesi
  dosya içeriğini **hiçbir yere yazmadan** `persisted: false` ile başarılı döner. Okuma yolu önce yerel `uploads/`a bakar.
- Sabit `/app/...` yolları: `services/rapor_pdf.py` (`/app/uploads` adayı — diğer adaylar göreli, sorun değil),
  `routers/mek_sevkiyat.py` (font yolu `/app/frontend/public/fonts/...` — Windows'ta Türkçe font bulunamayabilir), testler (`/app/backend/.env`).
- `frontend/public/index.html`'e izleme/analitik script'i (Emergent, rrweb, PostHog vb.) eklemeyin; eklenecekse KVKK onayı gerekir.
- `requirements.txt` Emergent imajından gelen kullanılmayan paketler içeriyor (litellm, openai, google-genai, stripe, boto3, huggingface…).
- **Metraj "Projeden hesapla":** DXF okuma API sürecinde değil, `python -m services.metraj_proje_isci` alt sürecinde yapılır
  (ilerleme/nabız Mongo'ya). DWG yalnızca LibreDWG `dwg2dxf` kuruluysa (`DWG2DXF_PATH` ya da PATH) okunur; çeviri EOF ile
  bitmiyorsa ya da model alanında çizgi yoksa hata verilir. Geometri Mongo belgesine gömülmez, GridFS'e yazılır.
  M4 hesabı (`services/metraj_hesap.py`) API sürecinde `to_thread` ile çalışır; sonuç yalnızca `.../aktar` ile listeye
  yazılır. Yeniden aktarımda otomatik kalemin yalnız `proje_miktari`'sı güncellenir, `duzeltilmis_miktar` ve elle girilen kalemler korunur.
- **Metraj saha takibi:** gelen malzeme ayrı koleksiyon değil, `mek_sevkiyatlar` belgesidir (`metraj` alanı dolu, `onay_kalemi_id`
  boş olabilir → `belge_kontrolu: "OnayKalemiYok"`). Fotoğraf `storage_path` `gridfs:` önekliyse sevkiyat foto ucu GridFS'ten okur.
- `frontend/plugins/visual-edits` ve `health-check` Emergent CRACO eklentileridir (env ile kapalı); visual-edits açılırsa otomatik git commit atar.
- Firma izolasyonu durumu için aşağıdaki "İzolasyon envanteri" bölümüne bakın.

## İzolasyon envanteri

Uç nokta bazında tam tablo: [`docs/izolasyon-envanteri.md`](docs/izolasyon-envanteri.md) (493 uç nokta).
Yeni uç nokta eklerken o tabloya da satır ekleyin. Router özeti (2026-12-12; ✅435 · ⚪58 · ❌0):

| Router | Durum | Not |
|---|---|---|
| dashboard, iskele, fire_extinguisher, raf_inspection, mekanik_tesisat | ✅ | scope + `require_write_firma` |
| mek_* (cihaz, sevkiyat, pafta, imalat, ncr_test, onay, mahal, dxf) | ✅ | oluşturmada `scoped_proje` + proje firmasıyla `require_write_firma`; foto uçları `assert_storage_access` (`dosya_kayitlari`) |
| files (`/api/uploads`, `/api/dosyalar`) | ✅ | `/api/uploads/{dosya}` imzalı bağlantı (`services/file_access.py`) ya da Bearer + rapor firması; aksi 401 |
| raporlar, qr | ✅ | tüm uçlar scope'lu; public yanıt yalnızca doğrulama alanları + imzalı görseller; qr info giriş ister |
| projeler, cephe_iskeleleri, operatorler | ✅ | `apply_proje_scope` / `scoped_proje` (cephe ve operatörde firma alanı yok) |
| makineler, excel import, metraj, gdraft, sync | ✅ | ekipman Excel sütunları tek katalogda (`services/rapor_excel.py`): dışa aktarmada kullanıcı seçer, içe aktarma şablonu ve okuma (başlığa göre) aynı listeden; firma `require_write_firma` ile zorlanır; metraj/gdraft `firma_adi` saklar (eski kayıtlar: `scripts/backfill_firma.py`) |
| metraj_liste (`/api/metraj/listeler`, `/kalemler`) | ✅ | kalem/düzeltme liste firmasıyla yazılır; düzeltme/onay `metraj_onay_create`; eski cetvel yazma uçları 410 (geçiş: `scripts/metraj_gecis.py`, başlangıçta da çalışır); proje özeti/Excel/PDF `scoped_proje`, Excel'den yükleme düzeltme akışından |
| metraj_proje (`/api/metraj/.../proje-dosyalari`, `/proje-okumalari`) | ✅ | "Projeden hesapla" okuma adımı: okuma liste firmasıyla yazılır; geometri GridFS `metraj_proje` kovasında; okuma ayrı süreçte (`services/metraj_proje_isci.py`) |
| metraj_saha (`/api/metraj/gelen-malzeme`, `/saha-karsilastirma`) | ✅ | gelen malzeme mevcut `mek_sevkiyatlar` kaydına (`metraj` alanı, onay kalemi isteğe bağlı) proje firmasıyla yazılır; foto GridFS `metraj_saha` |
| metraj_hesap (`/api/metraj/proje-hesaplari`) | ✅ | M4: katman eşleme (şablon firma+proje), zincir/çap (`services/metraj_hesap.py`), aktarma okuma firmasıyla; kalemler yalnız onayla yazılır |
| duyurular | ✅ | admin duyurusu global; firma kullanıcısının duyurusu yalnızca kendi firmasına |
| kalibrasyon | ⚪ karar | global cihaz listesi (admin yönetir) |
| trash, backup, arsiv, users, firmalar | ✅ | yalnızca platform admin (firma yöneticisi rolü yok) |
| draws, vocabulary, notifications | ✅ | kullanıcıya ait (`user_id` / alıcı) |
| ekstralar (`/api/ekstralar`) | ✅ | link/giriş ekranı yönetimi yalnızca platform admin; `/public/*` anonim: geçerli link token'ı ya da giriş ekranında açık uygulama, kelime havuzu salt-okunur (sahibi linki oluşturan admin), IP hız sınırı |
| periyodik (`/api/periyodik`) | ✅ | iş emri/muayene `firma_adi` (proje firmasıyla `require_write_firma`); muayene personeli yalnız projenin PK firmasının yetkilileri (`services/yetkili.pk_yetkili_haritasi`); kabul/muayene yalnız atanmış personel; onay `periyodik_onay_create`, kendi muayenesi onaylanamaz; onaydaki rapor kilitli; `/public/*` geçerli iş emri linki ile yalnız onaylı raporlar |
| portal (`/api/portal`) | ✅ | müşteri portalı: firma kartı (`portal_firmalari`), firmaya süresiz link + admin'in açtığı hesap; yalnız `raporlar.firma` = hesabın firması ve onaylı raporlar; portal token'ı (`typ: portal`) ana uygulamada geçersiz, yönetim yalnız platform admin |
| pk_firmalari (`/api/pk-firmalari`) | ✅ | periyodik kontrol (muayene) firmaları: bilgiler, logo, akreditasyon, ölçü aletleri/kalibrasyon, ekipman muayene belgeleri; global, yalnız platform admin (istisna: `/olcu-aletleri?proje_id=` ekipman formu için `scoped_proje` ile); dosyalar GridFS `pk_firma`; kayıtta (`/auth/register`) firma adı aktif bir PK firmasıyla eşleşmeli (kısa ad/unvan başı yeterli), kullanıcıya kısa ad (yoksa unvan) yazılır; bir yetkili en fazla bir PK firmasında: platform admin `users.pk_firma_id` (yalnız admin'de tutulur), diğerleri firma adıyla; rapor 9. bölüm yetkili alanları oluşturanın `yetkili_bilgileri` değerinden yazılır, güncellemede değişmez (`services/yetkili.py`) |
| yasal (KVKK) | ✅ | public uçlar yalnızca yayındaki/arşiv sürümler; kullanıcı uçları kendi `user_id`'si; yönetim yalnızca platform admin; `user_consents` yalnızca eklenir |
| kvkk-basvuru, saklama | ✅ | public başvuru e-posta doğrulamalı; kullanıcı kendi başvuruları; yönetim/döküm/silme onayı ve saklama süreleri yalnızca platform admin |
| auth, ayarlar, kategoriler, static, ziyaretci_mesajlari | ⚪ | firma verisi yok / global ya da admin |
| muayene_kriterleri (`/api/muayene-kriter-sablonlari`) | ⚪ | kategori + ekipman türü başına global kriter şablonu; yönetim yalnız platform admin, `/bul` (ekipman formu) giriş yapmış herkese |
| roller | ⚪ | global rol tanımları, yalnızca platform admin (`services/roller.py`: iç kod rolden türetilir); `yetkili_bilgisi_zorunlu` rolünde bilgiler girilmeden 403 `YETKILI_BILGI_GEREKLI` (`services/yetkili.py`) |

Çapraz-firma testleri: `tests/test_isolation_matrix.py` (A/B firması, firmasız kullanıcı, admin, anonim);
PK firması → atanmış müşteri kapsamı: `tests/test_pk_kapsam.py`.
