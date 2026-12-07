# Ekipmanİz - PRD

## Orijinal Problem Bildirimi
GitHub deposunun (`ibrahimznr/ekos2.git`) tam klonu: React frontend + FastAPI backend + MongoDB.
Email/şifre kaydı (Google login yok), varsayılan admin (`admin`/`<şifre-kaldırıldı>`).
Modüller: ekipman periyodik kontrol takibi, doğalgaz röleve (G-Draft) çizimleri, çekiliş, zeka oyunları, İngilizce kelime havuzu.
3. parti API bağımlılığı yok. Marka: "Ekipmanİz - Ekipmanın Dijital İzi". Production: https://ekipmaniz.com

## Mimari
- Backend: FastAPI (`/app/backend`), routers/ + models/ yapısı, MongoDB (Motor async)
- Frontend: React + Tailwind + shadcn/ui (`/app/frontend`), sayfalar `src/pages/`, bileşenler `src/components/`
- PDF: ReportLab (Türkçe font: Liberation Sans), ZIP export: zipstream-ng + BackgroundTasks
- Görseller: base64 olarak MongoDB'de saklanıyor (gorseller / medya alanları)

## Tamamlanan İşler
### Önceki oturumlar
- Repo klonu, ortam kurulumu, "EKOS" → "Ekipmanİz" rebranding, Kombinasyonlar modülü kaldırıldı
- G-Draft modülü: Canvas UI, modeller, ReportLab PDF (Türkçe karakter desteği)
- Modüler widget tabanlı Dashboard
- İskele bileşenleri: Excel toplu yükleme, async/streaming ZIP export (>200 kayıt → background task + progress polling)
- Kayıt akışı: firma adı `projeler` koleksiyonuna karşı doğrulama (case-insensitive)
- Production admin bootstrap endpoint (`POST /api/auth/admin/bootstrap`, env token ile)
- Dashboard İskele istatistikleri: `bileşen_adedi` toplamı (doküman sayısı değil)

### 10 Haziran 2026 (bu oturum)
1. **Mobil Kamera Entegrasyonu + Sıkıştırma** (`DragDropImageUpload.js`):
   - "Fotoğraf Çek" butonu: `input type=file accept=image/* capture=environment`
   - Yükleme öncesi otomatik sıkıştırma: max 1280px, JPEG %80 (canvas tabanlı)
   - Anlık önizleme; İskele Bileşen Ekle ve Yeni Rapor Ekle modallarında geçerli
2. **İskele Bileşenleri kart görünümü**: kartlarda görsel küçük resmi + belirgin "Toplam Adet" kutusu (`bileşen_adedi`)
3. **Duyurular Modülü** (Blogger tarzı):
   - Backend: `duyurular` koleksiyonu (baslik, metin, medya[], created_at), `/api/duyurular` CRUD
   - Yetki: tüm giriş yapanlar görüntüler; ekle/düzenle/sil sadece admin (403)
   - Frontend: sidebar "Duyurular" sekmesi, blogger akışı (en yeni üstte), çoklu fotoğraf, lightbox, admin düzenle/sil
   - Test: 14/14 backend, tüm frontend akışları geçti (`/app/test_reports/iteration_1.json`)
   - Test dosyası: `/app/backend/tests/test_duyurular.py`
4. **Giriş Sayfası Yeniden Tasarımı** (`Login.js`):
   - Navbar login: üstte tam genişlik şerit — solda logo+marka, sağda e-posta/şifre/Giriş Yap (inline) + Kayıt Ol
   - Ana içerik: solda yüklenen kurumsal logo (`/ekipmaniz-logo.jpeg`) + slogan; sağda en güncel duyuru kartı
   - Duyuru yoksa sağ alanda logo gösterilir (fallback)
   - Yeni public endpoint: `GET /api/duyurular/latest` (auth gerektirmez)
   - Responsive: mobilde navbar formu gizlenir, dikey login kartı gösterilir
   - Renk paleti: logoya uygun teal/cyan (#0e7490 → #06b6d4)
5. **Mobil Alt Menü Çakışma Düzeltmesi**:
   - `index.css`: `@media (max-width: 768px)` içinde `.main-mobile-bottom-safe` → `padding-bottom: calc(env(safe-area-inset-bottom) + 80px)`
   - `Layout.js`: `<main>` elemanına sınıf eklendi; alt sabit nav (z-50) artık içeriği kapatmıyor
6. **Bileşen Stok Detay Tablosu (Dashboard widget)**:
   - Backend: `GET /api/iskele-bilesenleri/stats/stok-detay` — `$group` by `bileşen_adi`, `$sum` (string→double `$convert` ile güvenli) `bileşen_adedi`, `$first` malzeme_kodu/firma_adi; viewer rolü kendi firmasıyla sınırlı
   - Frontend: `StokDetayWidget.js` — aranabilir tablo (bileşen/kod/firma), anlık filtrelenmiş toplam adet kutusu, sticky başlık, yatay+dikey scroll (mobil responsive), widget customizer'a eklendi (`stokDetay` anahtarı)

## API Uç Noktaları (önemli)
- `POST /api/auth/register` (firma doğrulamalı), `POST /api/auth/admin/bootstrap`
- `GET/POST /api/duyurular`, `PUT/DELETE /api/duyurular/{id}` (yazma: admin)
- `GET /api/duyurular/latest` (public, login sayfası duyuru kartı)
- `GET /api/iskele-bilesenleri/export/zip` (200 ya da 202 background), `/export/status/{task_id}`
- `GET /api/iskele-bilesenleri/stats/filtered`
- `GET /api/vocabulary/excel/template` — Boş import şablonu (örnek satırlar + Talimatlar sayfası)
- `GET /api/vocabulary/excel/export` — Kullanıcının tüm kelimelerini Excel olarak indirir
- `POST /api/vocabulary/excel/import` (multipart `file`) — Kelime import; mevcutları atlar, `word_type` ∈ {noun,verb,adjective,adverb}, geçersiz satırları rapor eder

### 22 Haziran 2026 (bu oturum)
7. **Kelime Havuzu Excel Import/Export + Şablon**:
   - `routers/vocabulary.py`: 3 yeni endpoint (template/export/import), `openpyxl` ile Workbook üretimi
   - Şablon: 4 sütun (`word, meaning, sentence, word_type`) + 3 örnek satır + "Talimatlar" sayfası
   - Export: 7 sütun (word, meaning, sentence, word_type, review_count, added_date, last_reviewed)
   - Import doğrulama: word/meaning zorunlu, uzunluk limitleri, `word_type` whitelist (noun/verb/adjective/adverb), mevcut kelimeler atlanır, satır bazlı hata raporu (ilk 50)
   - Frontend: `VocabularyPage.js` başlığında 3 buton (Şablon İndir / Excel'den İçe Aktar / Excel'e Aktar) + import sonuç paneli (eklenen/atlanan/hatalı satırlar)
   - `services/vocabularyService.js`: `downloadTemplate`, `exportExcel`, `importExcel` (FormData) metotları
   - Test: backend curl ile doğrulandı (template/export valid xlsx; import 3 ekledi, retry'da 3 atladı; karma test 2 ekle + 1 atla + 3 hata)

8. **Rapor Medya Erişim + Önizleme + İndirme Fix** (kırık ikon ve "Dosya önizlenemiyor" bug'ı):
   - Root cause: (a) Public rapor endpoint `url = /api/files/{rapor_id}/{filename}` döndürüyordu ama bu route yok; (b) frontend `${API}${img.url}` çift `/api` üretiyordu; (c) modal blob önizleme büyük dosyalarda ve auth header'sız iframe/img'de patlıyordu
   - `server.py`: `StaticFiles(directory=UPLOAD_DIR)` `/api/uploads` altında mount edildi (ingress `/api/*` backend'e yönlendirir; UUID dosya adları tahmin edilemez → auth gerekmiyor)
   - `routers/raporlar.py get_public_rapor` ve `routers/files.py get_dosyalar`: her medya için `url = /api/uploads/{basename}` alanı ekleniyor (ters slash normalize edilir)
   - `PublicRaporView.js`: image `src`, PDF ve diğer dosya `href`'leri artık `${BACKEND_URL}${img.url}` kullanıyor (çift `/api` fix)
   - `RaporDetailModal.js`: `handlePreviewFile` → `window.open(directUrl, '_blank')` (yeni sekmede aç); `handleDownloadFile` → `fetch(directUrl).blob()` + `<a download>` (HTML download attribute); artık kullanılmayan Dialog önizleme, `previewFile/showPreview` state ve `closePreview` kaldırıldı
   - Test: testing_agent_v3_fork iteration_2.json → 10/10 pytest pass (backend), `/api/uploads/<file>` public 200, public rapor URL formatı doğru, upload regression pass, download endpoint backward-compat çalışıyor

9. **Raporlar: Toplu PDF Üret ve İndir** (yeni özellik):
   - Backend: `POST /api/raporlar/bulk-pdf` (Content-Type application/json, body `{rapor_ids: []}`). Hibrit çıktı: **≤5 rapor → tek birleşik `toplu_raporlar.pdf`** (her rapor yeni sayfada `PageBreak`), **>5 rapor → `ekipmaniz_raporlari.zip`** (her rapor için `RaporNo.pdf`)
   - Servis modülü: `services/rapor_pdf.py` — `build_rapor_story()`, `render_single_pdf()`, `render_merged_pdf()`. ReportLab (DejaVu Sans, Türkçe destekli), PIL ile görsel boyutlandırma (orijinal en/boy oranı korunur, sayfa genişliğine sığdırılır), `KeepTogether` ile görsel + başlık aynı sayfada
   - Rapor içeriği: başlık (RaporNo, ekipman), Uygunluk rozeti (Uygun=yeşil / Uygun Değil=kırmızı), 4 sütunlu kurumsal bilgi tablosu (Firma/Ekipman/Kategori/Marka/Seri/Lokasyon + Proje/Şehir/Periyot/Geçerlilik/Uygunluk/Durum/Oluşturan), Açıklama paragrafı, saha görselleri (alt alta, orijinal oran), Ek PDF dosyaları listesi
   - Frontend: `pages/Raporlar.js` — mevcut checkbox mekanizmasının yanına yeni "Toplu PDF Yap" butonu (`bulk-pdf-button`, teal→cyan gradient, `FileDown` icon). Tooltip seçim sayısına göre dinamik: ≤5 "birleşik PDF" / >5 "ZIP olarak inecek". `handleBulkPdf` axios POST responseType=blob, filename Content-Disposition'dan çekilir; timeout 180s
   - Test: `testing_agent_v3_fork iteration_3.json` → **12/12 pytest pass (backend), tüm frontend testleri yeşil**. Validation (boş/101+/bulunamayan), regression (zip-export/bulk-delete/list/public etkilenmedi), image embedding doğrulandı

10. **Toplu PDF: Görsel çözümleme sağlamlaştırıldı** (production stale-path bug'ına karşı):
    - `services/rapor_pdf.py`: `_resolve_media_path()` yeni yardımcı — DB'deki `dosya_yolu` mevcut değilse basename'i `_UPLOAD_DIR_CANDIDATES` (/app/uploads, /app/backend/uploads) altında arıyor. Farklı pod/environment arasında yol değişse bile görsel bulunur.
    - `_sized_image()`: DPI-aware boyutlandırma — PIL `im.info['dpi']` okunuyor, yoksa 96dpi varsayılır. 300dpi telefon fotoğrafları artık doğru ölçekleniyor.
    - Try/except ile görsel eklenirken hata olsa bile diğer görsellere ve PDF üretimine devam ediliyor (kritik: tek bozuk dosya tüm PDF'yi çökertmez).
    - Test: yanlış absolute path simülasyonu → fallback ile basename üzerinden bulundu, image XObject gömüldü (12MB PDF, "dosya bulunamadı" metni YOK).

11. **QR Yönlendirme Mimarisi — Faz 1** (dinamik bridge URL + Rapor fiziki_qr_linki):
    - **Yeni MongoDB koleksiyonu**: `qr_yonlendirmeleri` (qr_id unique, hedef_tipi, hedef_id, created_by, timestamps); startup event'te index oluşturulur
    - **Model**: `models/qr_yonlendirme.py` — `QRYonlendirme`, `QRYonlendirmeCreate`, `QRYonlendirmeRebind`. `qr_id = uuid.uuid4().hex[:12]` (kısa, tarayıcıda okunabilir)
    - **Router**: `routers/qr.py` — `POST /api/qr` (bind, auth), `GET /api/qr/{qr_id}/info` (public JSON), `PUT /api/qr/rebind` (auth), `GET /api/qr/{qr_id}` (public 302 redirect); ALLOWED_HEDEF_TIPLERI = {rapor, iskele, makine, operator, gdraft, cephe_iskelesi}; frontend path mapping (rapor→/rapor/{id}, iskele→/iskele-bilesenleri?id={id}, vb.)
    - **Rapor modeli**: `Rapor/RaporCreate/RaporUpdate` üçüne de `fiziki_qr_linki: Optional[str]` eklendi
    - **Frontend**: `components/QRScanInput.js` (yeni) — html5-qrcode ile kamera scan overlay + galeriden görsel decode + manuel URL + linki temizle/aç butonları; yalnızca string URL kaydeder (görsel dosya sisteme yüklenmez)
    - **RaporModal**: import `QRScanInput`, formData'ya `fiziki_qr_linki`, Açıklama'nın altına yeni bölüm
    - **RaporDetailModal + PublicRaporView**: `fiziki_qr_linki` varsa "Ekipman Üzerindeki Orijinal Rapora Git" linki (teal card, `ExternalLink` + `QrCode` iconları)
    - Test: `testing_agent_v3_fork iteration_5.json` → **14/14 backend pytest + tüm frontend UI kontrolleri PASS**. Auth/validation/regression (mevcut `/public/{id}/qr` PNG endpoint dokunulmadı) doğrulandı.
    - Faz 2 (sıradaki iterasyon): Genel Share modaline "Mevcut QR'ı bu veriye bağla" seçeneği (kamera scan / manuel kod girme rebind flow)

12. **Bulk PDF: fiziki_qr_linki → PDF içine QR kod göm**:
    - `services/rapor_pdf.py`: `_qr_image_from_url()` yeni helper — `qrcode` lib ile PNG üretip 3.5x3.5cm `RLImage` döner (hata → None, PDF üretimi kesinlikle çökmez)
    - `build_rapor_story()` içinde info_table sonrası ve Açıklama öncesi: `fiziki_qr_linki` doluysa teal-bordered 2-column tablo (sol: QR görseli, sağ: "Bağlantı: <URL>" + açıklama metni), `KeepTogether` ile sayfada bölünmez
    - Boş/None ise QR bloğu hiç eklenmez (regression'a etki yok)
    - Test: `iteration_6.json` → **28/28 PASS** (7 yeni QR embed + 21 regression). Verifications: baseline (QR yok), URL set (title + URL text + Image XObject count=2), non-URL string (500 dönmez), merged 5-rapor karışık, ZIP 6-rapor karışık

13. **QR Boyut Ayarı + Faz 2 (Bridge QR + Rebind) + Duplicate Key Fix**:
    - **QR Boyut** (`Rapor.pdf_qr_boyutu: Optional[str]="orta"`): `QR_SIZE_MAP_CM = {kucuk:2.5, orta:3.5, buyuk:5.0}`; `_qr_size_cm()` helper; PDF içinde dinamik `colWidths` + boyut etiketi ("Küçük/Orta/Büyük — X.X × X.X cm")
    - **RaporModal**: `fiziki_qr_linki` set edildiğinde 3'lü radio grup (küçük/orta/büyük) teal card içinde görünür
    - **Faz 2 Backend**: `POST /api/qr` idempotent (aynı hedef için var olan `qr_id`'yi döner, `existing:true`); `GET /api/qr/{qr_id}/image` public PNG endpoint (bridge URL için QR image); `PUT /api/qr/rebind` (mevcuttu)
    - **Faz 2 Frontend**: `RaporDetailModal` share modalı 3-sekmeli — **Direkt QR** (mevcut, public URL), **Bridge QR** (auto-generateBridgeQr, teal-bordered, indir + kopyala), **QR Bağla** (QRScanInput ile kamera/galeri + manuel qr_id input; `extractQrId()` URL veya raw hex kabul eder; rebind öncesi `info()` ile guard)
    - **Duplicate Key Fix**: `constants.py`'da Kırşehir kodu `KRS` → `KSH` değişti (Kars ile çakışıyordu); RaporModal `SelectItem key` da `${sehir.kod}-${sehir.isim}` composite yapıldı
    - Test: `testing_agent_v3_fork iteration_7.json` → **57/57 backend pytest (15 iter7 + 42 regression) + 19/19 frontend UI = 76/76 PASS**. React duplicate-key warning tamamen elimine (0 count).

14. **QRScanInput: Multi-scale jsQR (küçük QR + büyük fotoğraf)**:
    - `components/QRScanInput.js`: `decodeQrFromFile()` yeni helper — `jsqr` lib ile 10 farklı ölçekte (orijinal → 1600 → 1400 → 1200 → 1000 → 900 → 800 → 700 → 600 → 2400) `inversionAttempts: 'attemptBoth'` ile decode denemesi. Bulamazsa son çare html5-qrcode (izole hidden region ile).
    - `handleFileChange`: MIME kontrolü (`image/*`), zenginleştirilmiş hata mesajı.
    - Kullanıcının sağladığı gerçek saha fotoğrafı (778×2000, QR fotoğrafın %10'u) → 1200px scale'de decode başarılı (bogazicirapor.com URL).
    - Test: `iteration_8.json` → **4/4 senaryo PASS** (valid QR / no-QR image / non-image / regression).

15. **Kalıcı Dosya Depolama (Emergent Object Storage)** — production ephemeral filesystem fix:
    - **Root cause**: production'da her redeploy'da `/app/uploads/` siliniyor → eski yüklenen medya dosyaları kayboluyor → `/api/uploads/<file>` StaticFiles 404
    - **Yeni modül**: `services/object_storage.py` — `init_storage()` (session-scoped key + lock), `put_object()` (403 retry ile), `get_object()`, `build_upload_path()` (APP_NAME='ekipmaniz' prefix)
    - **files.py**: `upload_file` artık HEM disk HEM storage'a yazıyor (dual-write); DB'ye `storage_path` alanı ekleniyor
    - **files.py**: yeni `GET /api/uploads/{filename}` dinamik endpoint — önce disk (backward compat), sonra storage fallback; path traversal koruması; StaticFiles mount kaldırıldı
    - **files.py**: `/dosyalar/{dosya_id}/indir` de storage fallback'e sahip
    - **services/rapor_pdf.py**: `_fetch_media_bytes()` helper (disk-then-storage); `_sized_image()` `BytesIO` desteği ile bulk-pdf storage'dan görsel gömüyor
    - **server.py**: startup event'te `init_storage()` çağrısı; `EMERGENT_LLM_KEY` `backend/.env`'e eklendi
    - Test: `testing_agent_v3_fork iteration_9.json` → **56/56 pytest PASS** (15 yeni object storage + 41 regression). Verifications: dual-write, storage fallback (disk silinse bile 200 PNG), path traversal 400, bulk-pdf storage fallback, backward compat, startup init log.

16. **Bulk PDF: Medya Grid Layout (aynı sayfaya sığdırma)**:
    - Kullanıcı: "Rapor medyasını mümkün olduğunca ayrı sayfa olarak basılmasın, ilgili rapor sayfasına, medya görselleri başlığının altına ölçeklendirerek sığdır."
    - Öncesi: her görsel 17cm×20cm max, `KeepTogether` ile sarılıyordu → sonraki görseller yeni sayfaya taşıyordu (6 görsel → 6-7 sayfa)
    - Sonrası: görsel sayısına göre 2D grid + dinamik `max_h`: **1→(1 sütun, 12cm), 2→(1, 8), 3-4→(2, 6.5), 5-6→(2, 5.5), 7+→(3, 4.5)**. `KeepTogether` kaldırıldı → akışkan yerleşim. Grid `Table` olarak render edilir (VALIGN TOP, CENTER align, minimal padding).
    - `cell_w = (_CONTENT_WIDTH_CM=17 - (cols-1)*0.4) / cols`. `build_image_cell()` iç helper disk-then-storage fallback korunuyor.
    - Test: `testing_agent_v3_fork iteration_10.json` → **51/51 pytest PASS** (8 yeni grid + 43 regression). Örnek: 6 görsel → 2 sayfa, "Saha Medyaları" 1. sayfada; 9 görsel → 2 sayfa (3 sütunlu grid).

17. **Bulk PDF ZIP: Kategori Klasörleri + Ekipman Adı Filename** + **rapor_no Edit Feature** + **RFC 5987 Türkçe Filename Fix**:
    - **ZIP yapısı** (`routers/raporlar.py`): ZIP artık `{kategori_klasoru}/{ekipman_adi}.pdf` yapısında (önceden `{rapor_no}.pdf` düz yapı). `_safe_name()` unsafe karakterleri underscore'a çevirir; Türkçe karakter (ç, ğ, ı, ö, ş, ü, İ) korunur. Aynı klasörde tekrar eden ekipman adları için `_2, _3, ...` suffix. Boş kategori → `Diger/` klasörü; boş ekipman → `rapor.pdf` fallback.
    - **Tek rapor filename** (≤5 senaryosunda len=1): `{ekipman_adi}.pdf` (önceden `{rapor_no}.pdf`).
    - **RFC 5987 Content-Disposition** (`_content_disposition()` helper): Türkçe karakterli filename için Latin-1 encoding 500 hatası düzeltildi. Format: `attachment; filename="<ascii-safe>"; filename*=UTF-8''<percent-encoded-utf8>`. Modern tarayıcılar UTF-8 kısmını okur, Türkçe karakter korunur.
    - **rapor_no Edit feature**: `RaporUpdate.rapor_no: Optional[str]` eklendi. Backend uniqueness kontrolü: boş → 400, cross-rapor duplicate → 409, self-collision → 200. Frontend: `RaporModal` edit modunda üstte mavi kart içinde `data-testid='rapor-no-input'` (create modunda gizli); Create payload'undan rapor_no destructure ile çıkarıldı (otomatik atama davranışı korunuyor).
    - Test: `testing_agent_v3_fork iteration_12.json` → **69/69 backend PASS + 3/3 frontend PASS** (9 yeni + 60 regression; 3 eski hardcoded assertion yeni davranışa uyarlandı — `TEST-BULK-*` → `kategori/ekipman.pdf`).

18. **ZIP Filename Revert: ekipman_adi → rapor_no** (kullanıcı isteği):
    - Kullanıcı: PDF dosya adları tekrar `rapor_no`'ya göre olsun, kategori klasör yapısı aynı kalsın.
    - Değişiklik (`routers/raporlar.py bulk-pdf`): ZIP writer `equip_name` → `base_name = _safe_name(rapor.get("rapor_no"))`. Tek rapor filename de aynı şekilde.
    - Test (curl): 6 test rapor ile doğrulandı — `Kaldırma-İletme/TEST-ZIP-2026-001.pdf` gibi doğru yol, Türkçe karakter korunuyor, unsafe karakterler temizleniyor.

19. **Raporlar: Google Tarzı Sayfalama Kontrolleri** (20 Temmuz 2026):
    - Kullanıcı: Raporlar listesine ilk/son sayfa butonları, numaralı sayfa butonları ve doğrudan sayfa numarası girerek gitme özelliği.
    - Değişiklik (`frontend/src/pages/Raporlar.js`): Basit "Önceki/Sonraki" pagination → Google tarzı tam kontrol paneli.
      - Yeni butonlar: `pagination-first-btn` («« ChevronsLeft), `pagination-prev-btn` (‹), numaralı butonlar `pagination-page-{n}` (aktif sayfa mavi arkaplan + aria-current='page'), `pagination-next-btn` (›), `pagination-last-btn` (»» ChevronsRight).
      - Ellipsis mantığı: delta=1 komşu, 1 ve totalPages sabit; aradaki büyük boşluklarda '…' gösterilir (`pagination-ellipsis-*`).
      - "Sayfaya git" formu (`pagination-goto-form`): number input + Git butonu. Geçersiz sayfa (0, negatif, >totalPages, boş, harf) için toast hata mesajı. Filtre değişimi mevcut ilk sayfaya dönme davranışını korur.
      - `pageInput` state ve `ChevronsLeft/ChevronsRight` lucide-react ikonları eklendi.
    - Test: `testing_agent_v3_fork iteration_13.json` → **13/13 pagination checks PASS** (Playwright: 45+60 rapor seed, ellipsis, disabled states, goto input, filtre reset dahil). Test verisi cleanup ile silindi.

20. **Dashboard: Proje Filtresi + Ekipman Dağılım Analizi (Pie + Stacked Bar)** (20 Temmuz 2026):
    - Kullanıcı: Dashboard'a global proje seçici + kategori dağılımı (donut) + alt kategori uygunluk (stacked bar) grafikleri.
    - **Backend** (`routers/dashboard.py`): `/api/dashboard/stats` endpoint'e `project_id: Optional[str]` query param eklendi. Filtre hem `raporlar` (base_query) hem `iskele_stats` (iskele_query) için uygulanır. `all` veya boş → filtresiz. Yeni response alanları:
      - `kategori_uygunluk_dagilim`: [{kategori, uygun, uygun_degil, bakim, total}, ...] — tüm kategoriler total desc.
      - `alt_kategori_dagilim`: [{kategori, alt_kategori, uygun, uygun_degil, bakim, total}, ...] — top 20.
      - `project_id`: echo (nil ise None).
      - "Bakım/Yaklaşan" hesabı: uygunluk='Uygun' iken gecerlilik_tarihi 30 gün içindeyse `bakim` bucket'ına düşer.
      - `expiring_30_days`, `expiring_7_days`, `kategori_dagilim`, `iskele_stats` mevcut davranışı korunur (backward compatible).
    - **Frontend**:
      - `recharts@3.10` eklendi.
      - `context/DashboardProjectContext.js`: `projectId` state (varsayılan `'all'`).
      - `components/dashboard/DashboardProjectSelector.js`: shadcn Select tabanlı gradient banner (`dashboard-project-selector-wrapper`, `dashboard-project-select-trigger`). `Tüm Projeler` + `/api/projeler` listesi.
      - `components/dashboard/widgets/EkipmanDagilimAnaliziWidget.js`: sol Donut (Recharts PieChart), sağ Stacked Bar (`uygun` yeşil, `uygun_degil` kırmızı, `bakim` sarı). Tooltip/legend özel. Empty state → `ekipman-dagilim-empty`.
      - `Dashboard.js` `<DashboardProjectProvider>` ile sarıldı; selector ve yeni widget üst tarafa yerleşti.
      - `EkipmanOzetWidget` ve `IskeleWidget` context'i tüketip `project_id`/`proje_id` query'lerini geçiriyor; projectId değişince refetch.
    - Test: `testing_agent iteration_14.json` → **Backend 10/10 pytest PASS + Frontend tüm testids ve etkileşim akışları PASS**.

21. **Raporlar: Kopyala (Duplicate) Özelliği** (24 Temmuz 2026):
    - Kullanıcı: Rapor kartına Görüntüle/Düzenle/Sil yanına 'Kopyala' butonu; raporun tüm alanlarıyla yeni bir rapor_no ile kopyasını oluştursun.
    - **Backend** (`routers/raporlar.py`): Yeni endpoint `POST /api/raporlar/{rapor_id}/duplicate`.
      - Admin/inspector için 200; viewer 403; olmayan id 404.
      - Yeni rapor_no `generate_rapor_no(sehir)` ile üretilir (sıralı artan).
      - Kopyalanan alanlar: proje_id, sehir, ekipman_adi, kategori, alt_kategori, firma, lokasyon, marka_model, seri_no, periyot, gecerlilik_tarihi, aciklama, uygunluk, fiziki_qr_linki, pdf_qr_boyutu + 6 teknik alan. `durum='Aktif'`, `created_by=current_user`, yeni `id`, yeni `created_at/updated_at`.
      - **Medya kopyalanmaz** (24 Temmuz 2026 kullanıcı isteği): Yeni raporun medya seti boş başlar; kullanıcı ihtiyaç halinde manuel medya ekler. Curl testi ile doğrulandı: kaynak 1 medya, kopya 0 medya.
    - **Frontend** (`pages/Raporlar.js`):
      - Buton yeşil çerçeveli (emerald), Copy ikonlu, loader destekli, `data-testid="duplicate-report-{id}"`; Düzenle ile Sil arasında konumlandı.
    - Test: `testing_agent iteration_15.json` → **Backend 7/7 pytest PASS** (admin başarı, medya fiziksel bağımsız kopya, orijinal silme sonrası kopya erişimi, medyasız rapor, 404, 401, 403). **Frontend %100** (buton görünürlük + tıklama + toast + refresh + cleanup). Kritik sorun yok.
    - Kod review tavsiyesi uygulandı: disk yazımı + storage upload her ikisi de başarısızsa medya kaydı insert edilmez; disk yazılamazsa `dosya_yolu=None` set edilir (bozuk kayıt önlendi).

22. **Raporlar: Seri No Filtresi + 6 Teknik Özellik + Excel Şablon Güncelleme** (24 Temmuz 2026):
    - Kullanıcı: (a) Filtrelere seri numarasına göre arama, (b) Rapor formuna 6 teknik özellik alanı (Üretim Yılı, Kapasite, Kaldırma Yüksekliği, En/Boy/Yükseklik mm), (c) Excel import şablonunun bu alanları içermesi.
    - **Backend**:
      - `models/rapor.py`: `Rapor`/`RaporCreate`/`RaporUpdate` modellerine 6 `Optional[str]` alan eklendi: `uretim_yili`, `kapasite`, `kaldirma_yuksekligi`, `en_mm`, `boy_mm`, `yukseklik_mm`.
      - `routers/raporlar.py`: `GET /raporlar` yeni `seri_no` query param + `arama` genişletildi (`seri_no` de $or listesinde). **Regex-injection önlemek için `re.escape()` uygulanır (arama ve seri_no)**. Create ve duplicate 6 yeni alanı geçirir.
      - `routers/excel.py`: Şablon başlıkları 12 → 18 sütun (yeni 6 sütun sonda), örnek satırlar güncellendi; import 12..17 indekslerinden yeni alanları okur ve rapor_data içine yazar.
    - **Frontend**:
      - `components/FiltrelemePanel.js`: Grid `lg:grid-cols-5`, yeni **Seri No** Input (`filter-seri-no-input`). `seriNoInput` local state + 400ms debounce. `handleClearFilters` seri_no dahil sıfırlar.
      - `pages/Raporlar.js`: `filters.seri_no` state, `fetchRaporlar` "effective filter" spread pattern (`{...filters, ...customFilters}`) — customFilters'daki '' explicit clear yapabilir. URLSearchParams'a `seri_no` eklendi.
      - `components/RaporModal.js`: `formData` 6 yeni alan, useEffect load, `resetOnlyEquipmentFields` da temizler. Ekipman bölümünde yeni **Teknik Özellikler** grid'i (`md:grid-cols-2 lg:grid-cols-3`) 6 Input (`uretim-yili-input`, `kapasite-input`, `kaldirma-yuksekligi-input`, `en-mm-input`, `boy-mm-input`, `yukseklik-mm-input`).
    - Test: `testing_agent iteration_16.json` → **Backend 8/8 pytest PASS + Frontend %100**. Regex-injection fix curl ile doğrulandı: `?seri_no=.%2A` → 0 sonuç (literal), `?seri_no=grttyuee` → 1 sonuç (substring). Excel template 18 sütun doğrulandı.

23. **Rapor Görüntüleme: Kartta Seri No + Detay Modalında/Public View'da Teknik Özellikler** (24 Temmuz 2026):
    - Kullanıcı: Yeni eklenen 6 teknik alan Detay ve Public görüntülerinde de yer alsın; ayrıca liste kartında Seri No gösterilsin.
    - **Frontend**:
      - `pages/Raporlar.js`: Rapor kartındaki bilgi grid'ine `Seri No: <val>` satırı eklendi (`data-testid="card-seri-no-{id}"`), rapor.seri_no varsa gösterilir.
      - `components/RaporDetailModal.js`: "Ek Bilgiler" kartının altına yeni **"Teknik Özellikler"** alt bölümü (`detail-teknik-ozellikler`) eklendi; 6 alanın herhangi biri doluysa görünür (Üretim Yılı, Kapasite, Kaldırma Yüksekliği, En/Boy/Yükseklik mm). Her alanın `detail-*-mm`/`detail-uretim-yili`/... testid'i var.
      - `pages/PublicRaporView.js`: Aynı 6 alan için ayrı emerald-tonlu bir "Teknik Özellikler" kartı eklendi (grid `md:grid-cols-3`), tüm alanlar `undefined-safe` conditional render.
    - Smoke: `/raporlar` sayfasında kartta "Seri No: grttyuee5yrg" doğrulandı; Görüntüle modalında Teknik Özellikler bölümünde Üretim Yılı=2027, Kapasite=TEST_240903 doğrulandı.

24. **Dashboard: Depolama Kullanım Göstergesi (Storage Usage)** (31 Temmuz 2026):
    - Kullanıcı: Bulut belleğinin ne kadarının dolu olduğunu, medya ve veritabanının ayrı ayrı ne kadar yer kapladığını, kalan alanı gösteren bir gösterge Dashboard üst bilgisine eklensin.
    - **Backend** (`routers/dashboard.py`): Yeni endpoint `GET /api/dashboard/storage-usage`.
      - `media_bytes`/`media_count`: `medya_dosyalari` koleksiyonunda `dosya_boyutu` sum ve count.
      - `db_bytes`/`db_storage_bytes`: MongoDB `dbStats` `dataSize` ve `storageSize`.
      - `rapor_count`: raporlar toplam sayısı.
      - `quota_bytes`/`quota_mb`: `.env` içindeki `STORAGE_QUOTA_MB` değeri (varsayılan **5120 MB = 5 GB**).
      - `total_used_bytes` = media + db; `free_bytes` = max(quota - used, 0); `usage_percent` (round 2).
      - Admin/inspector için 200; viewer 403.
    - **Frontend**:
      - `components/dashboard/StorageUsageIndicator.js`: Popover'lı kompakt gösterge. Header'da tarih satırının sonuna eklenir (`Dashboard.js` header flex-wrap).
      - Kompakt bar: `<used> / <quota> · %<pct>`; renk kodlu (yeşil <60, sarı 60–85, kırmızı ≥85). Tıklanınca 320px popover açılır: toplam kullanım barı + medya/DB breakdown + boş alan. %85 üstünde ek AlertTriangle uyarısı.
      - Kota belirtilmemişse (env yok) sarı ipucu kartıyla `STORAGE_QUOTA_MB` açıklaması gösterilir.
    - **Environment**: `backend/.env` → `STORAGE_QUOTA_MB=5120` (kullanıcının Emergent planına göre bu değer güncellenmelidir; backend hot restart yeterli).
    - Smoke: Curl ile endpoint doğrulandı — 1.4 MB kullanılıyor / 5 GB kota, %0.03. UI popover'da medya 1.1 MB (1 dosya), DB 241.2 KB (1 rapor), boş alan 5.00 GB doğru gösterildi.

25. **ZIP Export: Medya Görselleri + PDF Eklendi** (31 Temmuz 2026):
    - Bug: `POST /api/raporlar/zip-export` (rapor seçip klasörle ZIP indir) her rapor için sadece `bilgi.txt` (wordpad-yorumlanan text) koyuyor, medya görselleri ZIP'e girmiyordu. Aynı bug proje ZIP export'unda da vardı.
    - Sebep: Kod `dosya_yolu` (lokal diskteki geçici yol) üzerinden `shutil.copy2` yapıyordu; deploy sonrası ephemeral disk temizlendiği için dosya "yok" olarak görülüyor ve sessizce atlanıyordu. Object storage'a hiç fallback yoktu.
    - Fix (`routers/raporlar.py` zip-export + proje ZIP endpoint):
      - Her medya için önce diskten okumaya çalışır, olmazsa `services.object_storage.get_object(storage_path)` ile bulut belleğinden çeker; ikisi de erişilemezse o medya atlanır (rapor klasörü bozulmaz).
      - Her rapor klasörüne ayrıca **`<rapor_no>.pdf`** dosyası yazılır (`services.rapor_pdf.render_single_pdf` ile üretilir, medya görselleri PDF'e gömülür).
    - Test (curl): 1 raporlu ZIP export → `Forklift/RAPOR_PK2026-BAY001/` altında `bilgi.txt`, `PK2026-BAY001.pdf` (1.7 MB) ve `image.png` (1.1 MB) hep birlikte doğrulandı.

26. **Tüm İndirmeler için "Farklı Kaydet" Diyaloğu** (03 Ağustos 2026):
    - Kullanıcı: Program üzerinden yapılacak tüm indirmelerde (ZIP, toplu PDF, Excel export/template, QR) tarayıcı önce "nereye kaydedeyim?" penceresini göstersin.
    - **Utility** (`utils/fileDownload.js`): Zaten var olan `downloadWithSaveDialog` (File System Access API — `showSaveFilePicker`) genişletildi: yeni `downloadPdf` ve `downloadAny` helper'ları eklendi. Chromium tabanlı tarayıcılarda gerçek native Save As diyaloğu açılır; Firefox/Safari için klasik anchor-download fallback devrede (tarayıcı ayarı "her indirmede sor" ise yine popup çıkar).
    - Refactored download call sites:
      - `pages/Raporlar.js`: bulk-PDF (artık `downloadPdf`/`downloadZip` seçilir), Excel export ✓, ZIP export ✓ (zaten `downloadZip`).
      - `pages/IskeleBilesenleri.js`: ZIP export → `downloadZip`.
      - `components/ExportProgressDialog.js`: background ZIP → `downloadZip`.
      - `pages/MetrajCetveli.js`: Excel export → `downloadExcel`.
      - `pages/cekilis/VocabularyPage.js`: şablon/export → `downloadExcel`.
      - `pages/cekilis/DrawResultsPage.js`: sonuç Excel → `downloadExcel`.
      - `pages/Makineler.js`: Excel export → `downloadExcel`.
      - `components/ExcelImportModal.js`, `IskeleBileseniExcelImportModal.js`, `MakineExcelImportModal.js`: şablon indirme → `downloadExcel`.
      - `components/RaporDetailModal.js`: dosya indirme, QR/bridge-QR PNG indirme → `downloadAny`.
      - `components/dashboard/widgets/StokDetayWidget.js`: Excel export → `downloadExcel`.
    - AdminPanel (kategori/bileşen şablonları, arşiv ZIP) ve ProjeRaporlar (Excel + ZIP export) zaten utility'yi kullanıyordu — dokunulmadı.
    - Smoke: Playwright'ta `window.showSaveFilePicker` desteği doğrulandı. Kullanıcı Chrome/Edge kullanıyorsa gerçek "Farklı Kaydet" diyaloğu tüm bu akışlarda çıkacak; Firefox/Safari'de tarayıcı ayarına göre.

27. **Ziyaretçi İleti Formu + Admin Mesajlar Paneli + Sidebar Badge** (03 Ağustos 2026):
    - Backend (`routers/ziyaretci_mesajlari.py`): `POST /api/public/mesaj` (auth-free, IP başına 60sn/3 msg rate limit, EmailStr + 250 char validation). Yeni mesajda tüm admin'lere `db.notifications` içine `visitor_message` bildirimi düşer. Admin CRUD: `GET /api/admin/mesajlar`, `unread-count`, `PUT /okundu`, `DELETE`. Collection: `ziyaretci_mesajlari`.
    - Frontend: `VisitorContactForm.js` Login sayfası footer üstüne teal/cyan gradient yatay form (Ad Soyad + Email + Mesaj + canlı 250 sayaç + Gönder). `AdminZiyaretciMesajlari.js` yeni `/admin/mesajlar` sayfası — kart listesi, filtre, Okundu/Sil butonları, `mailto:`. `Layout.js` sidebar'a "Ziyaretçi Mesajları" (Mail ikonu) + kırmızı badge (ikon üstünde + satır sonunda). `fetchNotifications` her 30sn `/admin/mesajlar/unread-count` de çeker.
    - Test: Backend curl (201 create / 429 rate / 422 validation / admin CRUD ✓) + Playwright (form gönder → toast → admin sayfa 2 mesaj + badge "2" → mark-read filtre 1). Cleanup ✓.

28. **Bildirim Modal Dinamik Gönderen + SMTP E-Posta Yanıtlama** (03 Ağustos 2026):
    - Kullanıcı: (a) Bildirim pop-up'ta "Gönderen: Sistem" yerine ziyaretçi Ad Soyad + e-posta görünsün. (b) Kurumsal SMTP altyapısı .env ile kurulsun. (c) Admin panelinde "E-Posta ile Yanıtla" akışı; yanıtlanan mesaj DB'de işaretlensin ve yanıt geçmişi tutulsun.
    - **Backend**:
      - `services/mail.py` — stdlib smtplib tabanlı SMTP servisi. `send_reply_email(to_email, to_name, reply_text, original_message)` — SSL (465) veya STARTTLS (587) otomatik seçim, HTML+plain multipart, marka renkli şablon. `is_configured()`.
      - `.env` — `SMTP_HOST`, `SMTP_PORT=587`, `SMTP_USER=smtp-user@example.com`, `SMTP_PASSWORD`, `SMTP_USE_TLS=true`, `EMAILS_FROM_NAME='Ekipmanİz Destek / İbrahim Öznur'` (HOST/PASSWORD boş bırakıldı; canlıda doldurulacak).
      - `routers/ziyaretci_mesajlari.py`:
        - Notification: `sender_username`, `sender_email` alanları eklendi (bildirim modalının dinamik göstermesi için).
        - `GET /api/admin/mesajlar/mail-config` → `{configured: bool}`.
        - `POST /api/admin/mesajlar/{id}/yanitla` — SMTP üzerinden mail gönderir; başarıda `yanitlandi=True`, `okundu=True`, `last_replied_at` set + `yanitlar[]` diziye `{yanit_metni, gonderen_username, sent_at}` push. SMTP yoksa 503; gönderim hatası 502; boş yanıt 422; olmayan id 404; non-admin 403.
    - **Frontend**:
      - `Layout.js` notification modal — visitor_message tipinde `Gönderen: <Ad Soyad> (<mailto:email>)`; "Mesajları Aç" butonu `/admin/mesajlar`'a yönlendirir.
      - `AdminZiyaretciMesajlari.js` — Her karta `Yanıtla` butonu (mail-config false ise disabled), inline composer (textarea + 4000 sayaç + Yanıtı Gönder), `YANITLANDI` yeşil badge, yanıt geçmişi toggle, yeni `Yanıtlanan` filtresi.
    - Test: `testing_agent iteration_17.json` → **Backend 8/8 pytest PASS** (mail-config guard, 503/502/422/404/403, fake SMTP happy path — mail gönderildi, DB `yanitlandi=true` + `yanitlar[]` push doğrulandı) + **Frontend %100** (bildirim modal dinamik sender, mailto link, Mesajları Aç navigasyon, kart Yanıtla + composer + send validation, YANITLANDI badge, history toggle, Yanıtlanan filter). Test verisi ve .env temizlendi.
    - Öneri (kullanıcıya): `.env` içindeki `SMTP_HOST` ve `SMTP_PASSWORD` alanlarını kurumsal hosting SMTP bilgilerinizle doldurun; backend hot restart yeterli.

29. **BUG FIX — Bildirim ↔ Ziyaretçi Mesajları Senkronizasyonu + Orphan Cleanup** (03 Ağustos 2026):
    - Kullanıcı raporu: Bell'de mesajlar görünürken /admin/mesajlar boş; bell'e tıklayınca "kayboluyor" gibi görünüyor.
    - Kök sebep: `db.notifications` içinde meta.mesaj_id'si `ziyaretci_mesajlari`'nda karşılığı olmayan orphan visitor_message kayıtları vardı; bell yalnızca notif is_read=true yapıyor ama görünüş "silme" gibi algılanıyordu.
    - **Backend fixes**:
      - `routers/notifications.py`:
        - `GET /notifications` ve `GET /notifications/unread-count` her istekte visitor_message tipindeki orphan'ları otomatik siler (`meta.mesaj_id` yok ise cleanup).
        - `PUT /notifications/{id}/read` visitor_message tipindeyse ilgili `ziyaretci_mesajlari.okundu=true` de yapar (SİLMEZ — sadece iki koleksiyonu senkron tutar).
      - `routers/ziyaretci_mesajlari.py`:
        - `DELETE /admin/mesajlar/{id}` cascade olarak o mesaja bağlı tüm notification'ları da siler (`meta.mesaj_id` match).
        - `PUT /admin/mesajlar/{id}/okundu` mesajı işaretlerken visitor_message notifications is_read=true'ya güncellenir.
    - **Frontend fixes**:
      - `Layout.js` `handleViewNotification`: visitor_message tipindeyse doğrudan `/admin/mesajlar?mesaj=<id>` sayfasına yönlendirir (modal açmaz), popover kapatılır, notification okundu işaretlenir.
      - `AdminZiyaretciMesajlari.js`: `useLocation` ile `?mesaj=` query okunur, kart `cardRefs` ile smooth scroll, 4 sn boyunca teal ring highlight. Her kartta 3 durum etiketi — **OKUNMADI** (kırmızı), **OKUNDU** (gri), **YANITLANDI** (yeşil, CheckCircle2 ikon) — testid'leri `mesaj-status-unread-{id}` / `-read-` / `-replied-`. Ad Soyad + email + tarih + yanıtla + sil butonları eksiksiz.
    - Test: `testing_agent iteration_18.json` → **Backend 7/7 pytest PASS + Frontend %100 PASS**. Bell tıklaması mesajı SİLMİYOR, orphan cleanup çalışıyor, cascade delete + mark-read sync doğrulandı. Test dosyası regression için saklı: `/app/backend/tests/test_iter18_visitor_notif_sync.py`.

30. **Titan SMTP Konfigürasyonu + Test Endpoint + JWT Minor Fix** (03 Ağustos 2026):
    - `.env` güncellendi: `SMTP_HOST=smtp.titan.email`, `SMTP_PORT=587`, `SMTP_USER=smtp-user@example.com`, `SMTP_PASSWORD=<user>`, `EMAILS_FROM_NAME=Ekipmanİz`, `EMAILS_FROM_EMAIL=smtp-user@example.com`, `SMTP_USE_TLS=true`.
    - Backend: `services/mail.py` → yeni `send_test_email(to_email, to_name)` (marka renkli HTML+plain test şablonu). `routers/ziyaretci_mesajlari.py` → yeni `POST /api/admin/mesajlar/test-email` (admin-only). `routers/auth.py` → `except jwt.JWTError` (PyJWT'de yok) → `jwt.InvalidTokenError` + fallback Exception. Geçersiz token artık 500 yerine 401 dönüyor.
    - Test: `testing_agent iteration_19.json` → **Backend 8/9 pytest PASS** (test-email wiring, mail-config, reply, 422/403/401/503/502 branch'leri ✓). Kalan 1 fail JWT'ydi — anında düzeltildi, manuel curl ile 401 doğrulandı.
    - **⚠️ Titan gerçek SMTP kimlik doğrulaması BAŞARISIZ**: `535 5.7.8 authentication failed` — sunucu şifreyi reddetti. Kod bağlantı + STARTTLS %100 doğru. **Aksiyon (kullanıcıda)**: Titan control panel'den SMTP şifresini yeniden kontrol edin ya da uygulama şifresi (app-password) oluşturun; `.env` `SMTP_PASSWORD` değerini güncelleyin; backend hot restart otomatik uygular.

31. **Rapor Kartlarında Uzun Metin Kesilmesi Düzeltildi** (04 Ağustos 2026):
    - Kullanıcı raporu: Mobilde rapor kartında uzun ekipman adları / lokasyon / firma bilgileri "..." ile kesiliyor, alt satıra geçmiyor.
    - Fix (`pages/Raporlar.js`): `h3` ekipman_adi başlığında ve tüm bilgi satırlarında (Kategori, Firma, Lokasyon, Periyot, Geçerlilik, Marka, Seri No) `truncate` class'ı `break-words` ile değiştirildi; kullanıcı adı rozetindeki `truncate max-w-[100px]` de kaldırıldı. Artık uzun metinler alt satıra kayarak tam görünüyor.
    - Smoke test: Mobile viewport (390×844) ile "İÇ LOJ 13 Yarı Mamül Jant Depolama Rafı (Uzun İsim Test)" ve "Güvenlik A kapısı yanı, uzun konum bilgisi" tam görünüyor, kesilme yok.

47. **Login Sayfası Sosyal Medya İkonları + Admin Yönetim Sayfası** (27 Ağustos 2026):
    - Kullanıcı: Login sayfasına Facebook/Instagram/X ikonları ziyaretçi mesaj kutusunun altına, "Tüm hakları saklıdır" barının hemen üstüne satırı ortalayacak şekilde eklensin; admin yönetici bu linkleri güncelleyebilsin.
    - **Backend** (`routers/ayarlar.py`): DB'de `ayarlar.key="social_links"` üzerinde tutulan `{facebook, instagram, x}` dict. Endpoint'ler:
      - `GET /api/ayarlar/social-links` — public (auth gerekmez, login sayfası bunu okuyor).
      - `PUT /api/ayarlar/social-links` — admin-only, `http://`/`https://` eksikse otomatik `https://` prefix ekleniyor.
    - **Frontend**:
      - `components/SocialLinksBar.js`: Login'de kullanılan minimal bar. Public endpoint'ten okur, sadece dolu olan platformların ikonu görünür (lucide `Facebook`, `Instagram` + inline SVG `X`). Ortalanmış (`flex justify-center`), 6 puan aralıklı, hover'da marka rengi (Facebook mavi, Instagram pembe, X siyah). Yeni sekmede açar.
      - `pages/Login.js`: `<VisitorContactForm />` ile footer arasına `<SocialLinksBar />` eklendi.
      - `pages/SocialLinksAdminPage.js` (`/admin/social-links`, AdminRoute): 3 URL input'u + Kaydet + "Önizle" mini butonu, boş alan bırakılırsa o ikon login'de görünmez.
      - `components/Layout.js`: Admin sidebar'a "Sosyal Bağlantılar" (Share2 ikonu) eklendi.
    - **Doğrulama**: PUT → 3 URL kaydedildi (facebook http→https normalize edildi), GET public → 3 URL döndü, screenshot: login sayfası alt tarafında ortalanmış 3 sosyal ikon (Facebook/Instagram/X) + footer üstünde konumlanmış olarak render edildi.

46. **"Rapor" → "Ekipman" UI Yeniden Adlandırma** (09 Ağustos 2026):
    - Kullanıcı: "Rapor" kayıtları aslında resmi rapor statüsü kazanmıyor; sistemdeki tüm "Rapor / Raporlar / Rapor Oluştur" metinleri "Ekipman / Ekipmanlar / Ekipman Ekle" olarak değişsin.
    - **Kapsam kararı**: Sadece kullanıcı arayüzü metinleri güncellendi. Backend endpoint'leri (`/api/raporlar/*`), DB koleksiyonları, model/route adları, `data-testid`'ler ve JS/Python değişkenleri **KORUNDU** (breaking change riski).
    - **Değişen dosyalar**:
      - `i18n/locales/tr.json`: `reports` grubu tam güncellendi — `title`, `newReport`, `editReport`, `reportDetails`, `reportNo` ("Ekipman Kodu"), `noReports`, `reportsFound`, `searchPlaceholder`, `share.*` metinleri, `totalReports`, `pendingReports`, `completedReports`, `recentReports`, `projectReports`, ana `nav.reports`.
      - `pages/Raporlar.js`: Başlık, sayaç ("N ekipman bulundu"), "Yeni Ekipman", "Normal Ekipman Ekle", "Ekipmanı Sil", tüm toast mesajları (`Rapor kopyalanamadı → Ekipman kopyalanamadı`, `Rapor silinemedi → Ekipman silinemedi`, seçim uyarıları, ZIP/PDF hazırlanıyor metni, arama placeholder), tooltip/aria-label, boş durum metni, Excel confirm dialog.
      - `components/RaporModal.js`: Dialog başlığı ("Ekipman Düzenle" / "Yeni Ekipman Ekle"), "Ekipman Kodu" label, submit butonu ("Ekipman Ekle").
      - `components/RaporDetailModal.js`: Modal başlığı ("Ekipman Detayları"), QR bağlama toast'ları, prev/next nav aria-label + title.
      - `components/Layout.js`: Sidebar shortLabel "Ekipmanlar"; **mobil bottom-nav'da eski "Ekipmanlar" dropdown "Kategoriler" olarak yeniden adlandırıldı** (İskele/Makineler/Cephe İskelesi kategorileri altında toplanır — Ekipmanlar tab'ı ile karışmasın). FAB aria-label "Yeni Ekipman".
      - `components/dashboard/QuickActionsBar.js`: "Yeni Ekipman" quick action.
      - `components/dashboard/StorageUsageIndicator.js`: "Veritabanı (ekipman metadata)", "{N} ekipman".
      - `pages/TrashPage.js`: Rapor türü etiketi + trash sekmesi "Ekipmanlar".
      - `pages/UserPermissionsPage.js` + `services/permissions.py`: Yetki grup başlığı "Ekipman" ve backend `PERMISSION_LABELS` "Ekipman Görüntüleme / Ekipman Ekleme".
      - `pages/CepheIskeleleri.js` + `pages/ProjeRaporlar.js`: Modal başlığı ve buton metinleri güncellendi.
    - **Doğrulama** (preview screenshot): Ekipmanlar sayfası "Ekipmanlar" başlığı + "5 ekipman bulundu" + "Yeni Ekipman" butonu + "Ekipman kodu, adı veya firma ara..." placeholder + "Ekipmanı Sil" onayı. Sayfada "Yeni Rapor / rapor bulundu / Rapor Oluştur" metinleri kalmadı.

45. **Duyuru Bağlantı (URL) Alanı + Login Sayfası Devamını Oku + Link Preview** (09 Ağustos 2026):
    - **Backend** (`models/duyuru.py`): `Duyuru` ve `DuyuruCreate` modellerine `link: Optional[str]` alanı eklendi. `POST /api/duyurular` payload'ı `link` alanını kabul ediyor, `GET /api/duyurular/latest` yanıtı bu alanı içeriyor.
    - **Frontend**:
      - `components/LinkPreview.js`: Yeni reusable card component — favicon (Google s2 favicons), hostname, path/URL ve external-link ikonu; hover'da mavi border+shadow. Yeni sekmede açar (`target="_blank" rel="noopener noreferrer"`).
      - `pages/Duyurular.js`: Form'a "Bağlantı (URL)" input'u eklendi (basit `http(s)://` doğrulaması), FormData'ya `link` push edildi. Duyuru kartında `duyuru.link` doluysa metin ile medya arasında `LinkPreview` render ediliyor.
      - `pages/Login.js`: Metin 260 karakterde kesiliyor + **"Devamını Oku ▾" / "Daha Az Göster ▲"** toggle butonu (`duyuruExpanded` state). `latestDuyuru.link` varsa metin ile görsel arasında `LinkPreview` render ediliyor. Eski `line-clamp-6` kaldırıldı — kullanıcı istediği kadarını okuyabilir.
    - **Doğrulama**: `POST /api/duyurular` with `link=youtube.com/@isgum` + 509 karakter metin → id oluştu, `/latest` yanıtı `link` ile döndü. Login ekranı screenshot: collapsed'da 261 char + … + "Devamını Oku" + YouTube preview kartı; expanded'da 509 char + "Daha Az Göster" + preview korunuyor.

44. **Rapor Teknik Özelliklere Halat/Zincir/Kanca/Sapan Alanları** (08 Ağustos 2026):
    - Kullanıcı: Rapor oluştur/edit formunda Teknik Özellikler bölümüne 15 yeni alan (Halat Çapı, Zincir Bakla Çapı/İç Genişliği/İç Uzunluğu, Kanca Tipi/Sapı/Ağız Açıklığı/Çapı/S Kalınlığı/Et Kalınlığı, Zincir Sapan Uzunluğu/Kapasite, Bez Sapan Uzunluğu/Kapasite/Emniyet Faktörü).
    - **Backend** (`models/rapor.py` + `routers/raporlar.py`): 15 yeni `Optional[str]` alanı `Rapor`, `RaporCreate`, `RaporUpdate`'e eklendi. `create_rapor` konstrüktörü her yeni alanı explicit copy ediyor. `update_rapor` `model_dump()` kullandığı için otomatik pick eder.
    - **Frontend**:
      - `RaporModal.js`: formData init/reset/edit-load bloklarına 15 yeni anahtar eklendi. Teknik Özellikler bölümünde alt bir grup ("Halat, zincir, kanca ve sapan bilgileri — sadece ilgili ekipmanlar için doldurun") 3-sütun grid'de 15 input olarak eklendi (kanca_tipi metin, diğerleri numeric). Her input'a `data-testid` verildi.
      - `RaporDetailModal.js`: Görüntüleme paneli teknik bilgiler kısmına 15 yeni satır eklendi (dolu olanlar koşullu render).
    - **Test**: `POST /api/raporlar` payload'ıyla 15/15 alan kaydoldu (curl); UI "Düzenle" modalında 15/15 yeni input render edildi ve kaydedilen değerler doğru yüklendi.

43. **Kullanıcıya Özel Yetki Sistemi (Aç-Kapa)** (07 Ağustos 2026):
    - Kullanıcı isteği: Rapor, İskele Bileşeni, Cephe İskelesi, Metraj Cetveli, G-Draft Röleve, Duyurular için görüntüleme + oluşturma yetkilerinin kullanıcı bazlı aç-kapa yönetilmesi. Admin unrestricted.
    - **Backend**:
      - Yeni `services/permissions.py` — `PERMISSION_KEYS` (12 anahtar), `PERMISSION_LABELS`, `default_permissions()` (view=True, create=False), `has_permission(user, key)`, `require_permission(user, key)` helper'ları. Admin bypass.
      - `models/user.py`: `permissions: Optional[dict]` alanı `User` ve `UserResponse`'a eklendi. Login + `/me` yanıtları merged permissions içeriyor.
      - `routers/auth.py`: `GET /api/auth/admin/users` (admin dışı 3rd tarafları listeler, permissions dahil), `PUT /api/auth/admin/users/{id}/permissions` (yalnız valid key'ler bool olarak set edilir).
      - Enforcement: Aşağıdaki endpoint'lere `require_permission` çağrısı eklendi:
        - `raporlar.py` list (rapor_view), create (rapor_create).
        - `iskele.py` list (iskele_view), create (iskele_create).
        - `cephe_iskeleleri.py` list (cephe_view), create (cephe_create).
        - `metraj.py` list (metraj_view), create (metraj_create).
        - `gdraft.py` list (gdraft_view), create (gdraft_create).
        - `duyurular.py` GET (duyuru_view), POST — eski `_require_admin` yerine `require_permission("duyuru_create")` (admin bypass ile aynı davranış).
      - Yetki yoksa 403 + kullanıcı dostu Türkçe mesaj: "Bu işlem için yetkiniz yok (Rapor Görüntüleme). Yönetici ile iletişime geçin."
    - **Frontend**:
      - Yeni sayfa `pages/UserPermissionsPage.js` (`/admin/user-permissions`, AdminRoute). Sol: kullanıcı listesi (avatar, ad, email, firma; admin gizli; arama). Sağ: seçili kullanıcının 6 modülü için Görüntüleme + Oluşturma switch'leri. "Kaydet" ve "Değişiklikleri Geri Al" butonları.
      - Sidebar admin bölümüne "Kullanıcı Yetkileri" (ShieldCheck) navItem eklendi.
    - **Test (curl)**: `rapor_view=false` → `GET /api/raporlar` HTTP 403 + doğru mesaj; `rapor_view=true` sonrası aynı endpoint HTTP 200. UI: 12 kullanıcı listelendi, seçili kullanıcının 12 switch'i tüm izinleri gösteriyor.

42. **Kullanıcı Onay Akışı — Admin Approval + 3-Ret Otomatik Engelleme** (07 Ağustos 2026):
    - Kullanıcı: Yeni kayıtlar direkt aktifleşmesin; kayıt sonrası "Kullanıcı kaydınız alınmıştır, yönetici onayından sonra hesabınız aktif hale gelecektir" gibi profesyonel mesaj; admin onaylarsa aktif, reddederse silinsin; aynı email 3 kez üst üste reddedilirse otomatik engellensin.
    - **Backend** (`routers/auth.py`):
      - `register`: kayıt reddi kara listesi kontrolü (`db.rejected_registrations`, count>=3 → 403). Yeni user `approval_status="pending"`, `approval_requested_at` set. `email_verified=True` (admin onayı gate olduğu için email verification adımı atlandı). Yanıt: `{approval_pending: true, message, email, username}`.
      - `login`: `approval_status == "pending"` → 403 "Hesabınız yönetici onayı bekliyor…"; `rejected` → 403 "Kayıt talebiniz reddedilmiştir".
      - Yeni endpoint'ler:
        - `GET /api/auth/admin/pending-users` — onay bekleyenler listesi
        - `GET /api/auth/admin/pending-users/count` — badge için sayaç
        - `POST /api/auth/admin/pending-users/{id}/approve` — approved yapar; kullanıcının email'inin rejected sayacını sıfırlar
        - `DELETE /api/auth/admin/pending-users/{id}/reject` — kullanıcıyı siler + `rejected_registrations.count` +1 upsert; response `{reject_count, auto_blocked}` döner
      - `notify_admins_new_user`: bildirim başlığı "Yeni Kullanıcı Onay Talebi" olarak güncellendi.
      - Mevcut kullanıcılar için migration: `approval_status` alanı olmayan tüm kayıtlara `approved` set edildi (12 kullanıcı).
    - **Frontend**:
      - `Register.js`: Verification dialog yerine yeni `PendingApprovalDialog` — mavi başlık "Kaydınız Alındı" + kalkan ikonu + profesyonel bekleme mesajı + email/username özet + "Giriş Sayfasına Dön" butonu.
      - Yeni sayfa `pages/PendingUsersPage.js` (`/admin/pending-users`, AdminRoute). Bekleyen kullanıcıları kart görünümünde listeliyor (avatar, ad soyad, email, firma, telefon, şehir, talep tarihi) + **Onayla** (yeşil UserCheck) + **Reddet** (AlertDialog + "REDDET" onay yazımı zorunlu). Reddet response'una göre toast: "3 kez reddedildi — otomatik engellenecek" veya "ret sayısı: N/3".
      - `Layout.js`: Admin sidebar'ına "Kullanıcı Onayları" (UserCheck ikonu) navItem eklendi, `pendingUsers` badge'ı 30 sn'de bir `pending-users/count` API'sinden güncellenir.
    - **Test (curl)**:
      - Register → `{approval_pending: true, message: "Kullanıcı kaydınız alınmıştır…"}`. Login → 403 "Hesabınız yönetici onayı bekliyor…"
      - Admin approve → Login HTTP 200 ✓
      - 3 kez reddet: reject_count 1→2→3 (auto_blocked=true). 4. deneme → 403 otomatik engelleme mesajı ✓
      - UI screenshot: "Kaydınız Alındı" dialog + admin sidebar "Kullanıcı Onayları" badge `1` + sayfada 1 kullanıcı kartı Onayla/Reddet butonlarıyla.

41. **Register CAPTCHA — Firma Doğrulaması Kaldırıldı, Matematik Robot Doğrulaması Eklendi** (07 Ağustos 2026):
    - Kullanıcı: Sistemdeki projelerle firma-adı eşleştirme kaldırılsın, yerine her seferinde rastgele 4-işlem sorusu üreten robot doğrulama gelsin.
    - **Backend** (`routers/auth.py` register): `projeler` koleksiyonuna karşı yapılan case-insensitive firma-name lookup + "Ekipmanİz'de böyle bir firma yok" 404 error kaldırıldı. Şimdi yalnızca `firma_adi` boş olmama kontrolü var.
    - **Frontend** (`pages/Register.js`):
      - `generateCaptcha()`: +, −, ×, ÷ dört işlemden birini rastgele seçip 2-49 arası tamsayılarla soru üretiyor. Bölmede sonuç garantili tam sayı (a = answer × b).
      - Form üzerine "Robot Doğrulama *" kutusu eklendi: mavi zeminli monospace soru + yenile (RefreshCw) butonu + yanında cevap input'u.
      - Submit'te önce CAPTCHA kontrol ediliyor; yanlışsa toast + otomatik yeni soru. Başarısız API çağrılarında da soru yenileniyor.
      - Eski "Firma Not Found" dialog'u + `showFirmaNotFoundDialog` state + firma altındaki "sisteminde kayıtlı olmalıdır" hint yazısı kaldırıldı.
    - **Doğrulama**:
      - UI: 4 art arda yenilemede farklı sorular geldi: `35 - 7`, `31 + 38`, `42 - 34`, `48 ÷ 8`. Hint yazısı gitti.
      - API: `POST /api/auth/register {firma_adi: "YENI FIRMA XYZ"}` (sistemde olmayan firma) → **HTTP 200** ile viewer kullanıcı oluşturuldu.

40. **Firma Bazlı Veri İzolasyonu — Admin Dışı Herkes Kendi Firmasını Görsün** (07 Ağustos 2026):
    - Kullanıcı: "programda kayıtlı üyelere sadece programa kayıt olunurken hangi firma ile kayıt olunduysa sadece o firmanın raporlarını, iskele bileşenleri, makineler, cephe iskelesi verilerini göster. harici firmanın verilerini admin dışında kimse görmesin."
    - Kural: `role != "admin"` ise ve `user.firma_adi` set ise, tüm liste/detay/update/delete/export sorguları o firmayla scope'lanır. Admin unrestricted.
    - **Backend değişiklikleri**:
      - `raporlar.py`: List (`firma == user.firma_adi`), get_by_id, update, delete (soft), bulk-pdf, zip-export tüm sorgular scope'landı. Arama regex'i de firma-and'li.
      - `makineler.py`: List, get_by_id, excel-export scope'landı.
      - `iskele.py`: List, get_by_id, update, excel-export önceki `role == viewer` kontrolü → `role != admin`.
      - `cephe_iskeleleri.py`: `_user_scope_project_ids(current_user)` helper eklendi — admin dışı kullanıcının `firma_adi`'na sahip projelerin `proje_id` listesini bulup `cephe_iskeleleri.find({"proje_id": {"$in": ids}})` uyguluyor. List + get_by_id scope'landı.
      - `dashboard.py`: `base_query` ve `iskele_query` scope'ları `viewer` → `!= admin`.
      - `excel.py`: `POST /excel/export` (seçili), `POST /excel/export-filtered`, `GET /excel/export-all` hepsi admin dışı için `firma = user.firma_adi` enjekte ediyor.
    - **Doğrulama (curl + UI)**:
      - Inspector `inspector@example.com` (firma_adi=DORA YAPI): GET /raporlar → 1 kayıt (DORA YAPI); iskele/makine/cephe → 0 (o firmaya ait ekipman yok).
      - Cross-firma URL erişimi (`GET /api/raporlar/{TEST_Firma_id}`) → **HTTP 404 "Rapor bulunamadı"**; DELETE aynı → 404.
      - Admin: GET /raporlar → 5 kayıt, 3 firma (Trash Test / DORA YAPI / TEST Firma) — tümü görünüyor.
      - UI screenshot: aslankral loginli, sayfa "1 rapor bulundu", sadece PK2026-BAY001 (DORA YAPI) görünüyor.

39. **Depolama Kotası Dinamik + Excel Seçili Export Onaylı** (07 Ağustos 2026):
    - **Kota**: Kullanıcı Emergent panelinden bulut belleğini 2GB → 4GB'a çıkardı ama dashboard hâlâ 2GB gösteriyordu.
      - `backend/.env` `STORAGE_QUOTA_MB=4096` yapıldı.
      - `dashboard.py` artık önce `db.ayarlar.find_one({key: 'storage_quota_mb'})` DB ayarını okuyor, yoksa env'e fallback yapıyor.
      - Yeni endpoint `PUT /api/dashboard/storage-quota` (admin, 100 MB – 1 TB arası). Ayar DB'ye upsert edilir.
      - `StorageUsageIndicator` popover'ına admin için `Pencil` ikonlu inline edit paneli eklendi (GB girişi, Kaydet/İptal). Bulut planı büyüdüğünde kullanıcı env dokunmadan UI'dan güncelleyebilir.
    - **Excel Export**: Rapor seçmeden "Excel İndir" tıklanınca hepsi iniyordu, seçili raporları ignore ediyordu.
      - `handleExportExcel`: `selectedRaporlar.length > 0` iken `POST /api/excel/export` (`rapor_ids`) çağırıyor; seçim yoksa profesyonel `AlertDialog` açıyor. Onay verilince `GET /api/excel/export-all` çalışıyor.
      - Dialog: yeşil FileDown ikon + "Excel Aktarımı" başlığı + "Henüz aktarılacak bir **rapor seçmediniz**." + kalan rapor sayısıyla "**{N}** raporun tamamını aktararak indirmemi ister misiniz?" + kullanıcıya ipucu kutusu + "Vazgeç" / "Evet, Tümünü Aktar" butonları (loading state ile).
      - Backend `POST /excel/export` ve `GET /excel/export-all` sorgularına `is_deleted != true` filtresi eklendi.
    - **Doğrulama (preview)**: Dashboard indicator "1.4 MB / 4.00 GB" gösteriyor; PUT /storage-quota 200 döndü; POST /excel/export {rapor_ids: 2 id} → 3 satırlı xlsx (başlık+2 rapor); UI dialog 3 screenshot'ta doğru render edildi (varsayılan popover, edit paneli, excel dialog).

38. **Toplu PDF Cloudflare 524 Timeout Fix — Streaming ZIP** (05 Ağustos 2026):
    - Kullanıcı raporu (production ekipmaniz.com, 21 rapor seçili): "The origin web server did not respond to Cloudflare within the allowed time" — bulk PDF üretimi 100 sn'yi aşıyordu ve Cloudflare 524 döndürüyordu.
    - Root cause: `POST /api/raporlar/bulk-pdf` tüm PDF'leri in-memory `io.BytesIO` buffer'a yazıp bitirdikten sonra `StreamingResponse` dönüyordu → response bytes akmaya başlayana kadar tüm CPU-bound iş tamamlanıyor, Cloudflare timeout hitiyordu. Ayrıca senkron `render_single_pdf/render_merged_pdf` çağrıları asyncio event loop'u bloklıyordu.
    - Fix (`routers/raporlar.py`):
      - `zipstream-ng` kullanılarak gerçek streaming ZIP oluşturuldu. Her PDF üretildiği anda `zs.all_files()` yield edilerek bytes'lar hemen HTTP socket'ine akıtılıyor.
      - PDF üretimi `asyncio.to_thread(_build_entry_for, rapor, medyalar)` ile thread pool'a offload edildi — event loop bloklanmıyor.
      - Merged PDF path (`<=5 rapor`) da `asyncio.to_thread(render_merged_pdf, items)` ile offload edildi.
      - Response header'ları: `X-Accel-Buffering: no` (Nginx/proxy buffering kapalı, bytes anında flush), `Cache-Control: no-store`.
      - Ek: `raporlar_raw` sorgusuna `is_deleted != true` filtresi eklendi (yeni soft-delete altyapısıyla uyumlu, zip-export endpoint'i de aynı şekilde).
    - **Neden Cloudflare artık takılmaz**: TTFB ~50ms (ilk PDF üretilir üretilmez ZIP header'ı akmaya başlar). Cloudflare timeout, byte akışı devam ettiği sürece sıfırlanır → 21+ rapor için de hiç kesilmeden tam ZIP indirilir.
    - Doğrulama (preview, 8 dosya + duplicate suffix): HTTP 200, TTFB 50ms, total 838ms, 2 MB ZIP, integrity check (`zipfile.testzip()`) hatasız.
    - **Aksiyon (kullanıcıda)**: Bu değişiklik preview'da hazır — production'a yansıması için deploy gerekli.

37. **Geri Dönüşüm Kutusu (Soft Delete + Trash Modülü)** (05 Ağustos 2026):
    - Kullanıcı isteği: Yanlışlıkla veri silinmesini önlemek için Rapor/Makine/İskele Bileşeni/Cephe İskelesi/Ziyaretçi Mesajı silmeleri hard-delete yerine soft-delete yapılsın, silinenler /admin/trash sayfasında geri yüklenebilir/kalıcı silinebilir/toplu boşaltılabilir.
    - **Backend**:
      - Yeni router `/app/backend/routers/trash.py` — ITEM_TYPES mapping (rapor→raporlar/ekipman_adi/rapor_no, makine→makineler/makine_turu+aciklama/plaka_seri_no, iskele→iskele_bilesenleri/bileşen_adi/malzeme_kodu, cephe→cephe_iskeleleri/proje_adi+blok_yapi_adi/lokasyon, mesaj→ziyaretci_mesajlari/ad_soyad/email). AUTO_PURGE_DAYS=30.
      - Endpoint'ler: `GET /api/admin/trash?item_type=...`, `GET /api/admin/trash/count`, `POST /api/admin/trash/restore/{item_type}/{item_id}`, `DELETE /api/admin/trash/permanent/{item_type}/{item_id}` (yalnız zaten soft-delete olanlar), `DELETE /api/admin/trash/empty?item_type=...`, `POST /api/admin/trash/auto-purge` (30gün+ olanları kalıcı siler; scheduler'a manuel bağlanabilir).
      - Kalıcı silme rapor için medya dosyalarını (disk + medya_dosyalari koleksiyonu), mesaj için notifications cascade temizler.
      - Delete endpoint'leri artık `is_deleted=True, deleted_at=ISO, deleted_by=user.id, deleted_by_username=user.username` set eder (raporlar, makineler, iskele_bilesenleri, cephe_iskeleleri, ziyaretci_mesajlari + bulk-delete varyantları).
      - Aktif liste sorgularına `{"is_deleted": {"$ne": True}}` filtresi eklendi (raporlar list/get_one, makineler list/get_one/excel-export/unique-check, iskele_bilesenleri list/get_one/excel-export, cephe_iskeleleri list/get_one, ziyaretci_mesajlari list/unread-count/mark-read, dashboard.stats base_query+iskele_query+rapor_count).
    - **Frontend**:
      - Yeni sayfa `/app/frontend/src/pages/TrashPage.js`. AdminRoute korumalı `/admin/trash`. Info banner (30 gün otomatik silme), arama, 4 sekme (Tümü/Raporlar/Ekipman/Mesajlar) canlı sayaçlı, desktop tablo (Öge, Kod, Türü, Silinme, Silen, Kalan gün badge'i, Aksiyon) + mobil kart görünümü, ikon Trash2 aşağıdaki color-code'lu badge'ler.
      - Aksiyonlar: **Geri Yükle** (RotateCcw, yeşil, toast onay) + **Kalıcı Sil** (Trash2 kırmızı, AlertDialog + "SİL" yazma zorunlu) + üst sağ **Çöp Kutusunu Boşalt** (AlertDialog + "BOŞALT" yazma zorunlu).
      - Sol menüye admin için "Geri Dönüşüm Kutusu" (Trash2 ikonu) `Layout.js` navItems'e eklendi.
      - Raporlar delete confirmation dialog metni "Geri Dönüşüm Kutusuna taşınacak..." olarak güncellendi.
    - **Test**: `bug_testing_agent iteration_22.json` → **Backend %100 + Frontend %100 PASS**. Login → soft delete → trash list → restore → permanent delete + double confirm → empty trash + double confirm; İskele Bileşeni metadata (bileşen_adi/malzeme_kodu) doğru serialize; admin-only auth (viewer/inspector 403).

36. **Rapor Kartlarında Sil Butonu — Mobilde Kompakt Icon-Only** (05 Ağustos 2026):
    - Kullanıcı: Mobil rapor listesinde Sil butonu `flex-1` yüzünden geniş satır kaplıyor, yanlışlıkla basılıp veri silme riski yaratıyordu.
    - Fix (`pages/Raporlar.js`): Sil butonu className'i `flex-1 sm:flex-none h-9` → `w-9 h-9 p-0 sm:w-auto sm:h-9 sm:px-3 sm:flex-none shrink-0`. Mobilde 36×36 kırmızı çerçeveli kare (sadece Trash2 ikonu, aria-label="Raporu sil"), desktop (sm+) breakpointinde eski Trash + "Sil" metni yapısı korundu.
    - Doğrulama (preview 390×844): 2 rapor kartında Sil butonu 36×36 px; Göster/Düzen/Kopya `flex-1` ile üst satırda paylaşılmaya devam ediyor. Görsel hiyerarşi düzeldi, tehlikeli aksiyon net şekilde ayrıştı.

35. **Safe Area Margin — Mobil Bottom Bar iOS Home Indicator Uyumu** (05 Ağustos 2026):
    - Kullanıcı isteği: Mobil cihazların alt çubuğuyla (iPhone home indicator, Android gesture bar) çakışmasın diye `env(safe-area-inset-bottom)` padding eklensin.
    - Fix (`public/index.html` + `src/index.css`):
      - `<meta name="viewport" ... viewport-fit=cover />` eklendi. Bu olmadan iOS webview safe-area env değerlerini 0 döndürüyordu.
      - `.safe-bottom` (`padding-bottom: max(env(safe-area-inset-bottom), 16px)`) — max() ile hem baseline (desktop/Android) hem gerçek safe area (iPhone home bar ~34px) garantiye alındı.
      - `.main-mobile-bottom-safe` içerik padding'i `calc(max(env(safe-area-inset-bottom), 16px) + 80px)` olarak güncellendi ki nav'ın yeni yüksekliğini de kapsasın.
    - Doğrulama (preview 390×844):
      - Nav yüksekliği 65px → 81px (h-16 + 16px baseline safe area padding).
      - Main content padding-bottom 80px → 96px.
      - Nav ve içerik `bg-white border-t` görsel olarak home bar zonundan yukarı çekildi.
    - Frontend restart edildi (index.html değişikliği için gerekli).

34. **Mobil Bottom Bar Yeniden Düzenleme — 5 Slotlu Yerleşim + Dropdown Menüler** (05 Ağustos 2026):
    - Kullanıcı isteği: Soldan sağa `Ana Sayfa | Raporlar | + | Ekipmanlar | Profil`. `+` altındaki "Rapor" yazısı kaldırılsın. `Ekipmanlar` bir açılır menü (İskele Bileşenleri, Makineler, Cephe İskelesi). `Profil` bir açılır menü (Profil, Ayarlar, Çıkış).
    - Fix (`components/Layout.js`, `<nav className="md:hidden ...">`): Eski `navItems.slice(0,2)` + FAB + `navItems.slice(2,4)` + tek başına Çıkış butonu yapısı, sabit 5 slotluk yeni yerleşimle değiştirildi.
      - 1. `Ana Sayfa` (LayoutDashboard, `/`), 2. `Raporlar` (FileText, `/raporlar`), 3. FAB `+` (yalnız admin/inspector, label yok, aria-label="Yeni Rapor"), 4. `Ekipmanlar` DropdownMenu, 5. `Profil` DropdownMenu.
      - DropdownMenu'ler `side="top" sideOffset={8}` ile bottom bar'ın üzerine açılıyor.
      - Aktif rota mavi ring altı çubuğu ile gösteriliyor; Ekipmanlar açılır menüsü, alt sayfalardan biri aktifken parent buton da aktif renk alıyor.
      - Data-testid'ler eklendi: `mobile-nav-home`, `-raporlar`, `-new-rapor`, `-ekipmanlar`, `-iskele`, `-makineler`, `-cephe`, `-profil`, `-profil-item`, `-ayarlar-item`, `-cikis-item`.
    - Test: Preview 390×844 iPhone viewport'ta smoke test — 5 slotlu bar doğru sırayla göründü, FAB üstünde metin yok, Ekipmanlar ve Profil dropdown'ları yukarı açıldı ve tüm menü item'ları görüntülendi.

33. **RaporDetailModal Kapatma "X" Butonu — Mobilde Paylaş ile Çakışma + Kırmızı/Beyaz Tasarım** (05 Ağustos 2026):
    - Kullanıcı: Mobilde X kapatma butonu Paylaş butonuyla üst üste biniyor; ayrıca kırmızı-beyaz belirgin bir stil istendi. Önceki agent müdahalesinde `[&>button.absolute]:hidden` selector'ı hem Radix varsayılan X'i hem de yeni özel butonu gizlediğinden kullanıcı "X butonunu kaldırmışsın" bildirdi.
    - Fix (`components/RaporDetailModal.js`):
      - DialogContent className'de selector `[&>button.absolute]:hidden` → `[&>button.absolute:not([data-testid='rapor-detail-close-btn'])]:hidden` olarak daraltıldı. Böylece yalnızca Radix'in varsayılan close'u gizlenir, özel buton görünür kalır.
      - Özel close: sol üst köşe (`absolute left-3 top-3 sm:left-4 sm:top-4`), `z-[60]`, `w-9 h-9 rounded-full bg-red-600 hover:bg-red-700 text-white border-2 border-white shadow-lg` + hover/active transform. Paylaş butonu header'ın sağında olduğu için çakışma tamamen giderildi.
    - Test: `bug_testing_agent iteration_20.json` → Desktop 1920×800 + Mobile 375×667'de tek görünür X (kırmızı/beyaz), Paylaş ile çakışma yok, tıklayınca modal kapanıyor. **Frontend %100 PASS**.

32. **Rapor Detay Modalında Prev/Next Navigasyon (← → ok tuşları + on-screen butonlar)** (04 Ağustos 2026):
    - Kullanıcı: Görüntüle modalı açıkken raporlar arası sırayla gezinmek istiyor.
    - Fix (`components/RaporDetailModal.js` + `pages/Raporlar.js`):
      - Modal artık `raporList` (sıralı liste) ve `onNavigate(rapor)` prop'larını alıyor.
      - `currentIndex` `raporList.findIndex(id)` ile hesaplanıyor; `hasPrev` / `hasNext` bayrakları var.
      - On-screen butonlar: viewport'un sol ve sağ kenarında (`fixed left/right, top-1/2`) yuvarlak beyaz gölgeli navigasyon butonları (ChevronLeft / ChevronRight, mobil 40px / desktop 48px). Testid'ler `detail-nav-prev` / `detail-nav-next`.
      - Üst-orta konumda `1 / N` sayacı (`detail-nav-counter`).
      - **Klavye desteği**: window keydown listener ← / → tuşları için (input/textarea/select/contentEditable odaklıysa devre dışı — yorum yazarken kaymaz). E.preventDefault() ile default sayfa scroll'u engellenir.
      - Sonuncu/ilk raporda ilgili buton disabled (opacity-30, cursor not-allowed).
    - Smoke: 4 rapor seed + modalı aç → sayaç 1/4, ← → tuşuyla ve butonla 2/4 → 3/4 doğrulandı. Cleanup ✓.

33. **Fork oturumu - Lint hataları temizlendi (Şubat 2026)**:
    - `iskele.py`: `/iskele-bilesenleri/filter-options` route'u parametreli `/iskele-bilesenleri/{bilesen_id}` route'undan önce yeniden konumlandırıldı (route-shadowing giderildi).
    - `files.py`: Ephemeral pod-local disk yazımı kaldırıldı — dosyalar artık yalnızca Emergent Object Storage'a yazılıyor (`serve_upload` zaten storage fallback yapıyor).
    - `arsiv.py`, `excel.py` (x2), `iskele.py`, `test_metraj.py`: `except:` → `except Exception:` (5 adet bare except).
    - Backend restart temiz, `/api/auth/login` 200, `/api/iskele-bilesenleri/filter-options` 403 (auth-guarded → route resolve doğru).

## Backlog / Sonraki Adımlar
- P1: QR yönetim paneli (QR'ların hangi hedeflere yönlendirildiği, arama, binding geçmişi)
- P1: Saha kullanıcıları için offline taslak / yükleme kuyruğu
- P1: ZIP export background job için S3/Cloud Storage entegrasyonu (`_component_to_zip_entries` blob streaming)
- P1: Mekanik Tesisat — PDF'e medya/fotoğraf eki, kategori özet dashboard widget'ı, offline sync desteği, Trash router entegrasyonu
- P1: **Faz 2 (Mekanik Tesisat)** — İmalat kalemleri (sıhhi/ısıtma/havalandırma/yangın borusu, armatür, ekipman) blok/kat/daire bazlı tanımlama, metraj, ilerleme takibi.
- P1: **Faz 3** — Mahal tutanakları: inspection iş akışı, fotoğraflı eksik/kusur, imza, tarih; blok+daire bazlı.
- P1: **Faz 4** — Metraj modülü: paftadan/elle metraj girişi, birim/miktar, PDF export, imalat ile karşılaştırma.
- P1: **Faz 5** — DXF/DWG inline preview (web viewer), paftaya pin ile metraj noktası bağlama.
- P2: Object storage öncesi kayıp lokal medya için toplu migration/re-upload aracı
- P2: Görsellerin base64 yerine disk/S3'e taşınması (DB şişmesini önlemek için)
- P2: `IskeleBileseniModal` form alanlarına data-testid eklenmesi (test kolaylığı)

## 13 Kasım 2026 — Faz 3 (Uygunsuzluklar + Test Tutanakları)
### Kapsam
Sahada görülen hataları fotoğraf, konum ve dayanak maddesiyle NCR olarak kaydetmek, PDF tutanağı + kapanış PDF'i üretmek; basınç/sızdırmazlık/baca testlerini şablonlu formlarla kayda almak, "Uygun değil" testi tek tıkla uygunsuzluğa dönüştürmek, Faz 2 matrisini otomatik güncellemek.

### Backend
- **Koleksiyonlar**:
  - `mek_uygunsuzluklar`: `MEK-NCR-{yyyy}-{seq}` otomatik numarası (proje bazlı), konum (blok/kat/daire/pafta_pini/is_kalemi), dayanak (mahal/şartname/proje/yönetmelik/diğer + madde + alıntı), önem (Düşük/Orta/Yüksek/İş Güvenliği), termin, durum (Acik/Duzeltiliyor/KontrolBekliyor/Kapandi), tespit + kapanış fotoğrafları, gecmis[] (durum değişimi loglu).
  - `mek_test_sablonlari`: yönetici düzenleyebilir; 5 varsayılan şablon auto-seed (Temiz su / Isıtma / Pis su / Baca / Yangın) kontrol listesi maddeleriyle.
  - `mek_testler`: proje+şablon+konum+basınç/süre/başlangıç-bitiş+manometre bilgisi+akışkan+cevaplar[]+sonuc+fotograflar.
- **Router `/api/mek-ncr` + `/api/mek-test`** (`routers/mek_ncr_test.py`):
  - NCR CRUD + PDF (`?closure=true` ile önce-sonra karşılaştırmalı kapanış tutanağı) + 15MB foto upload + toplu PDF (pypdf merge) + toplu Excel (openpyxl) + `/stats/summary`.
  - Test şablon CRUD, test kayıt CRUD + PDF + blok-pdf (bloğun tüm testleri tek PDF) + `/bulk-floor` (kattaki daireler için toplu kayıt) + `/to-ncr` (UygunDegil testi NCR'a dönüştürür, ref_test_id'le izi kalır).
  - **Otomatik**: test sonucu değişince Faz 2 `mek_imalat_kayitlari`'nda "Basınç testleri" kalemi için upsert — Uygun→Kontrol edildi/%100, UygunDegil→Uygunsuz/%0.
- **RBAC**: `mek_ncr_view/create`, `mek_test_view/create` (default view=True). Firma izolasyonu + soft-delete.

### Frontend
- `pages/MekNcrListPage.js` → `/mek/uygunsuzluk`: proje/blok/durum/önem filtreleri, kart/tablo listesi, **termini geçenler kırmızı highlight + AlertCircle**, satırdan PDF/Düzenle; checkbox ile seçip "Toplu PDF" ve "Excel" indir.
- `pages/MekNcrFormPage.js` → `/mek/uygunsuzluk/yeni` + `:id`: Genel/Konum/Dayanak/Sorumlu-Termin/Tespit fotoğrafları + Durum-Kapanış kart yapısı; fotoğraf kamerasıyla çek (capture="environment"); "Uygunsuzluğu Kapat" butonuyla kapanış akışı; "Tutanak PDF" + "Kapanış PDF" indirme.
- `pages/MekTestlerPage.js` → `/mek/testler`: filtreler + "Toplu (Kat)" dialog (şablon/blok/kat/daire sayısı/basınç) + "Blok Tutanak PDF" indir; UygunDegil satırda **"NCR" dönüştürme butonu**.
- `pages/MekTestFormPage.js` → `/mek/test/yeni` + `:id`: Şablon seçince kontrol listesi otomatik Evet/Hayır ile render; **Manometre ekipman selector** → `/api/raporlar`'dan ekipman çek; kalibrasyon tarihi geçmişse toast error uyarısı; sonuç UygunDegil ise "Uygunsuzluk Aç" butonu belirir.
- Sidebar: "Uygunsuzluklar" (AlertCircle) + "Testler" (Gauge).
- `UserPermissionsPage` → 2 yeni grup (Mek. Uygunsuzluk + Mek. Testler).
- Dashboard: `MekNcrWidget` — açık NCR + termini geçen counter (customizer'da `mekNcr` key).

### Kabul kriterleri — doğrulandı
- ✅ Telefonda NCR oluşturuldu (test uygunsuzluk + Türkçe karakter Ş ı ğ ö), PDF tutanağı 53KB indirildi, "Kapandi"ya geçince kapanış tarihi + kapatan otomatik doldu, kapanış PDF (önce-sonra foto grid) 54KB.
- ✅ B Blok 1K katında 4 daire için Temiz su basınç testi toplu girildi; blok tutanak PDF'i 213KB, 4 test tek dosyada.
- ✅ D1 testi "UygunDegil" işaretlenip → NCR'a dönüştürüldü (MEK-NCR-2026-002, ref_test_id izlenebilir). Faz 2 matrisinde ilgili hücre otomatik "Uygunsuz / %0" oldu.
- ✅ Dashboard widget: total=2, acik=1, termin_gecen=1.

### Test
- `backend/tests/test_mek_ncr_test.py` → **4/4 PASS**: NCR CRUD+PDF+kapanış+stats+gecmis log, test seed (≥5)+bulk-floor (3 daire)+PUT+PDF+to-ncr+Faz 2 otomatik güncelleme+blok PDF, toplu PDF+Excel, unauth guard.
- Playwright smoke: 5 sayfa (list/form/tests/test-form/mobile) render, 2 NCR + 4 test + 1 NCR dönüştürme butonu.

## 13 Kasım 2026 — Faz 2 (Mekanik İmalat Takibi)
### Kapsam
Vaziyet A3 çıktısı + renkli kalem yaklaşımının dijital karşılığı: blok × kat matrisinde iş kalemleri için durum/yüzde/ekip/foto kayıtları, vaziyet planında renkli ilerleme, günlük/haftalık raporlar, QR konumlu saha girişi, dashboard widget'ı. Faz 1'deki `mek_bloklar` yapısını kullanır.

### Backend
- **Koleksiyonlar**:
  - `mek_is_kalemleri` (proje bazlı; 29 maddelik varsayılan liste 10 grupta otomatik seed edilir — Pis su / Yağmur suyu / Temiz su / Isıtma / Kazan ve baca / Vitrifiye ve armatür / Yangın / Havalandırma / Merkezi sistemler / Test ve yalıtım).
  - `mek_imalat_kayitlari` (proje_id, blok_id, kat_kod, daire_no?, is_kalemi_id, durum, yuzde, tarih, ekip, not, fotograflar, pafta_pini, gecmis[])
  - `mek_vaziyet_plan` (dosya + `blok_konumlari[]` normalized polygons)
- **Router `/api/mek-imalat`** (`routers/mek_imalat.py`):
  - `/is-kalemleri` CRUD + auto-seed (admin veya create yetkili ilk görüntülemede 29 madde)
  - `/kayitlar` **upsert** (aynı konum+iş kalemi tek güncel kayıt; her değişimde `gecmis` push: tarih/kullanıcı/eski→yeni durum/yüzde)
  - `/ilerleme` aggregate: blok başına ort_yuzde + state counts
  - `/kayitlar/upload-foto` (15MB/JPG-PNG-WEBP, Emergent Object Storage) + `/foto?p=…`
  - `/vaziyet` GET/upload/update, `/vaziyet/image?p=…`
  - `/rapor/gunluk?tarih=…` (A4 landscape), `/rapor/haftalik?bitis=…` (A3 blok × iş kalemi ortalama + ▲▼ delta)
  - `/rapor/vaziyet-a3?is_kalemi_id=…` — plan görseli + poligonlar + ilerleme rengi + efsane
  - `/qr-etiketleri?blok_id=…` — A4 2x4 grid QR kodları (deep link `MEKKONUM::proje::blok::kat`)
- **RBAC**: `mek_imalat_view/create` (default view=True, create=False, admin bypass).
- **QR hedef tipi genişletildi**: `mek_konum` eklendi; frontend yönlendirme `/mek/imalat?konum=…`.

### Frontend
- `pages/MekImalatMatrisPage.js` → `/mek/imalat`:
  - Proje/blok/grup filtresi, kat × iş kalemi matris (en üst kat yukarıda, 3B en altta), **sticky ilk sütun**, dikey başlıklar, renk kodlu hücreler (başlanmadı/devam/tamam/kontrol/uygunsuz + %yüzde), daire-seviye kalemlerde "3/4" özet.
  - Hücreye dokun → aşağıdan açılan sheet: 5 durum butonu, yüzde, ekip (datalist önerili), not, fotoğraf (camera=environment), geçmiş detayı. **İki dokunuşla kayıt** (hücre → Tamamlandı).
  - QR deep-link: `?konum=blok_id::kat_kod` otomatik scroll.
  - "QR Etiket" butonu → bloğa ait A4 PDF.
- `pages/MekVaziyetPage.js` → `/mek/vaziyet`:
  - Plan görseli yükleme (PNG/JPG/PDF, 30MB), **"Blok Çiz" modu** → bloğu seç, görsele 3+ noktaya tıkla, "Çizimi Bitir" → poligon oluşur. SVG overlay ile normalize koordinatlar (0-1).
  - İş kalemi seçilince bloklar gerçek ilerleme yüzdesine göre renklenir, üzerinde "A %45" yazar; renk efsanesi.
  - "A3 PDF" → sunucu tarafı reportlab canvas ile basılabilir çıktı.
- `pages/MekImalatRaporPage.js` → `/mek/raporlar` — günlük + haftalık PDF indirme.
- `components/dashboard/widgets/MekImalatWidget.js` — dashboard'da blok ilerleme çubukları + son 7 gün kayıt sayısı; Dashboard customizer'a eklendi (`mekImalat` key).
- Sidebar: "İmalat Takibi" (Factory) + "Vaziyet Planı" (MapPin) + "Mek. Raporlar" (FileText).
- `UserPermissionsPage` → Mek. İmalat grubu.

### Kabul kriterleri — doğrulandı
- ✅ B Blok matris 7 kat × 29 iş kalemi açılıyor; hücreye dokunup fotoğraf ekleyerek "Tamamlandı" **iki adımda** girildi (curl + Playwright).
- ✅ Vaziyet planına 2 blok poligon çizilip kaydedildi, A3 PDF 56KB alındı — renklendirme ilerlemeye göre çalışıyor.
- ✅ QR hedef tipi `mek_konum` kabul ediliyor; frontend `/mek/imalat?konum=…` deep-link scroll ediyor.
- ✅ Firma izolasyonu + unauth 403; pytest 7/7 PASS.
- ✅ Çevrimdışı: mevcut `axios + token` zinciri; sync engine localStorage kuyruğu zaten çalışıyor.

### Test
- `backend/tests/test_mek_imalat.py` → **7/7 PASS**: auto-seed 29 madde + grup doğrulaması, upsert+gecmis (aynı konum tek kayıt), ilerleme aggregate, vaziyet upload+polygon+A3, günlük/haftalık/QR PDF, QR hedef tipi, unauth guard.
- Frontend smoke (1920 + 390): matris 203 hücre render, sheet aç/kaydet, vaziyet/raporlar sayfaları, dashboard widget.

## 13 Kasım 2026 — Faz 1 (Blok/Kat & Paftalar Merkezi)
### Kapsam
Mekanik Tesisat'ın temeli: blokları/katları/daireleri modellemek, mekanik tesisat paftalarını (PDF/DWG/DXF) blok ve disiplin bazlı revizyonlu depolamak, sahada telefondan açmak, PDF üstüne fotoğraflı saha pin notları eklemek.

### Backend
- **Koleksiyonlar**:
  - `mek_bloklar` (proje_id, blok_adi, blok_tipi, referans_blok_id, katlar[], daireler[], akslar{dikey,yatay}, firma_adi, soft-delete)
  - `mek_paftalar` (proje_id, blok_idleri[], disiplin, pafta_adi, pafta_no, revizyonlar[], gecerli_rev_no, firma_adi, soft-delete)
  - `mek_pafta_notlari` (pafta_id, rev_no, sayfa, x/y oran 0-1, baslik, aciklama, fotograflar[], durum Acik/Cozuldu/Bilgi)
- **Router `/api/mek`** (`routers/mek_pafta.py`):
  - `POST /bloklar/generate-floors` — bodrum+zemin+normal+kat_yuksekligi → kat listesi önizleme
  - `/bloklar` CRUD + referans blok seçilince katlar/daireler/akslar otomatik kopyalanır
  - `/paftalar` CRUD + filtreler (proje/blok/disiplin/arama)
  - `POST /paftalar/{id}/rev` (multipart upload ≤200MB) — Rev-0/1/2… auto numaralama, Emergent Object Storage'a yazım, `gecerli_rev_no` yeni revizyona geçer
  - `GET /paftalar/{id}/rev/{rev_no}/dosya` — inline PDF/dosya indir
  - `/pafta-notlari` CRUD + `POST /pafta-notlari/upload-foto` (foto ≤30MB) + `GET /pafta-notlari/foto?p=…`
- **9 disiplin** (sihhi/isitma/havalandirma/yangin/dogalgaz/vaziyet/detaylar/mahal/diger) + validation 400.
- **RBAC**: `mek_blok_view/create`, `mek_pafta_view/create` (default view=True, create=False; admin bypass). Tüm endpoint'ler yetkili.
- **Firma izolasyonu**: non-admin kullanıcı `firma_adi` eşleşmesiyle sınırlı.

### Frontend (React + Tailwind + Shadcn UI, mobil-öncelikli)
- `pages/MekBlocksPage.js` → `/mek/bloklar`:
  - Proje seçici, blok kart grid, Yeni/Düzenle/Sil, "Kat Şablonu (hızlı üretim)" formu, kat/daire/aks editörleri, referans blok seçimi — seçildiğinde backend otomatik kopyalar.
- `pages/MekPaftalarPage.js` → `/mek/paftalar`:
  - Proje/blok/disiplin/arama filtreleri, pafta kart listesi (geçerli rev rozeti, mevcut revizyon sayısı/boyut/tipi), **"Yeni Rev" yükleme** (progress bar, accept pdf/dwg/dxf/docx/xlsx/jpg/png), İndir, Aç, Sil.
- `pages/MekPaftaViewerPage.js` → `/mek/paftalar/:id/viewer`:
  - **react-pdf** (pdf.js worker CDN) ile sayfa navigasyonu (◀ ▶), zoom (± %100), rev seçici (önceki revizyonlarda "önceki revizyon" rozeti).
  - **Pin modu**: toolbar'dan açılır, canvas üzerine tıklanan konuma (oran) pin konur; notu kaydet → fotoğraf yükle → durum (Açık/Çözüldü/Bilgi). Mevcut pine tıklama düzenleme açar.
  - Alt şerit: sayfadaki tüm notlar; tıklamak pine götürür.
  - DWG/DXF için "indir" bilgilendirme kartı (Faz 5'te inline önizleme).
- Sidebar: "Mek. Bloklar" (Layers ikon) + "Mek. Paftalar" (FileText ikon).
- `UserPermissionsPage` gruplamasına 2 yeni grup eklendi.

### Kabul kriterleri — doğrulandı
- ✅ A/A1/B/B1/C blokları eklenebiliyor; B1 "B'nin aynısı" → 7 kat (3B/2B/1B/Z/1K/2K/3K) ve kotlar kopyalandı (curl + pytest).
- ✅ B blok için Sıhhi Tesisat PDF yüklenip tarayıcıda açılabiliyor, yakınlaştırma çalışıyor; ikinci revizyon yüklenince geçerli rozet Rev-1'e geçti.
- ✅ Pin notu eklendi, aynı yerde kalıyor, yeniden açılabiliyor; önceki revizyonun notları "önceki revizyondan" etiketiyle görünüyor.
- ✅ Firma izolasyonu (ayrı firmaya ait kayıt 404), unauth 401/403, geçersiz disiplin 400 — pytest ile kapsandı.

### Test
- `backend/tests/test_mek_pafta.py` → **5/5 PASS**: generate-floors, reference copy, pafta rev upload+download+auto-numbering, unauth guard, disiplin validation.
- Frontend smoke (desktop + mobile 390px): blok kart grid, kat şablonu 7 kat üretimi, pafta kartı rev-1 rozeti, viewer toolbar+pdf+pin akışı, mobil wrap.

### Yeni paketler
- `react-pdf@9.1.1` (+ pdfjs-dist@4.4.168) — PDF viewer için.

## 13 Kasım 2026 — Bug fix + Mekanik Tesisat Modülü
### P0 Bug fixes
- **Yangın Tüpü formu "Ağırlık (kg)" alanı** (`FireExtinguisherFormPage.js`): Sütun `w-14 (56px)` → `min-w-[80px]`, başlık "Kg" → "Ağırlık (kg)", input'a `min-w-[72px]` + `data-testid=item-{idx}-agirlik` eklendi. 390px mobil görünümde test edildi, "6.5" değeri sorunsuz girilip korundu.
- **Türkçe karakter PDF sorunu** (`fire_extinguisher.py` + `raf_inspection.py`): Her iki PDF üreticide default Helvetica yerine `services.rapor_pdf._register_unicode_font()` (DejaVu/Liberation) kullanılıyor. `ParagraphStyle` title/normal/h3 ve tüm `TableStyle` (FONTNAME) komutlarına yeni font yönlendirildi. pypdf ile extract edilen metinlerde `Şİı ÖÜÇ şğöüç` karakterleri doğru render ediliyor.

### Mekanik Tesisat Modülü (TOKİ)
- Kullanıcı seçimleri: 4 bölüm (Sıhhi, Isıtma/Kazan, Havalandırma/Klima, Yangın Tesisatı); hazır checklist + serbest eksik/kusur; Proje > Blok > Daire hiyerarşisi.
- **Backend**:
  - `models/mekanik_tesisat.py`: `MekanikTesisatInspection/Create/Update`, `MekanikChecklistItem`, `MekanikDefect`; `SECTION_KEYS` = {sihhi, isitma, havalandirma, yangin}.
  - `routers/mekanik_tesisat.py` (`/api/mekanik-tesisat`): `GET /checklist/defaults` (4 bölüm × 6-9 madde = 34 varsayılan), `POST` (ilk oluşturmada boş items geldiyse defaults enjekte eder), `GET` list (q=proje/blok/daire/kontrolör, firma-scoped), `GET/:id`, `PUT/:id`, `DELETE/:id` (soft), `GET/:id/pdf` (Türkçe font + bölüm bazlı tablolar + defect listesi + notlar).
  - Firma izolasyonu: non-admin kullanıcı kendi `firma_adi`'na bağlanır; cross-firma erişim 404.
  - RBAC: `services/permissions.py`'a `mekanik_view`/`mekanik_create` eklendi (default view=True, create=False, admin bypass). CRUD endpoint'leri `require_permission` guard'lı.
- **Frontend**:
  - `pages/MekanikTesisatPage.js`: liste (`mekanik-tesisat-page`), arama, badge'li durum sütunu, PDF/Sil/Görüntüle aksiyonları.
  - `pages/MekanikTesisatFormPage.js`: proje seçici (dropdown projeler varsa, yoksa input), blok/daire/kontrolör/firma/tarih, 4 bölüm × madde tablosu (Kod/Metin/Sonuç U-UD-NA/Açıklama renk-kodlu butonlar), serbest "Eksik Ekle" (bölüm + önem düşük/orta/yüksek + açıklama), genel notlar, "Taslak Kaydet" ve "Tamamla ve Kaydet" butonları.
  - Her etkileşimli öge için data-testid eklendi (`mek-section-*`, `mek-item-{code}-{U|UD|NA}`, `mek-defect-*`, `new-mek-btn`, `mek-search` vb.).
  - `App.js`: 3 route eklendi — `/mekanik-tesisat`, `/mekanik-tesisat/yeni`, `/mekanik-tesisat/:id`.
  - `Raporlar.js`: yangın tüpü shortcut yanına "Mekanik Tesisat" kısayol butonu (Wrench ikonu, cyan border).
  - `UserPermissionsPage.js`: `PERMISSION_GROUPS` sonuna "Mekanik Tesisat" grubu eklendi.
- **Test**:
  - `backend/tests/test_mekanik_tesisat.py` (5 test) → **5/5 PASS**: unauth guard, defaults 4 bölüm × 24+ madde, CRUD cycle (create auto-loads defaults, update UD+aciklama, PDF %PDF + 5KB+), firma-scope (admin→other firma kaydı, inspector 404 + liste exclude), RBAC (mekanik_view=false → 403).
  - Frontend smoke: Playwright ile tüm 4 bölüm ve SH-01 madde render edildi, UD sonuç butonu tıklandı, "Eksik Ekle" formu açıldı.
- **Backlog devam**: PDF'e görsel/foto eki, Mekanik widget dashboard, offline sync, trash entegrasyonu.

## Notlar
- Production ortamı kullanıcı tarafından deploy edildi; hatalarda önce "preview mı production mı?" sorulmalı.

## 14 Kasım 2026 — FAZ 4 Malzeme Onayı & Belge Takibi (Frontend tamamlandı)
### Backend (önceki iterasyondan devrelenmişti, bu session'da UI'a bağlandı)
- Router: `/api/mek/onay-dosyalari` (CRUD + onay PDF), `/api/mek/onay-kalemleri` (CRUD + marka durum + belge PDF), `/api/mek/onay/excel/template`, `/api/mek/onay-dosyalari/{id}/excel/import`, `/api/mek/onay-dosyalari/{id}/excel/export`, `/api/mek/onay/kullanilacak-markalar`, `/api/mek/onay/belge-ozet`, `/api/mek/onay/eksik-onay`.
- Modeller: `mek_onay_dosyalari`, `mek_onay_kalemleri` (markalar[], marka_gecmisi[], belge_pdf_storage_path).
- Excel: openpyxl ile TOKİ formu formatında birleştirilmiş hücre desteği (sıra ve malzeme merge). Export'ta Reddedildi satırları üstü-çizili + kırmızı dolgu, Onaylandı yeşil dolgu.

### Frontend (bu session)
- **MekMalzemeOnayiPage** (`/mek/onay`): dosya listesi, proje seçici, durum filtresi, "Yeni Onay Dosyası", "Belge Takibi" quick link.
- **MekOnayDetayPage** (`/mek/onay/:id`): üst başlık + 3 özet kartı, Şablon İndir / Excel İçe Aktar (replace onayı) / Excel Dışa Aktar / Onay Yazısı PDF Yükle & Görüntüle / Kalem Ekle. Kalemler tablosu: Sıra No + Malzeme Cinsi (rowspan birleştirme), her marka satırı için firma/marka, standart, TSE belge no, geçerlilik + kalan gün rozeti (Geçerli / 60g / 30g / Süresi dolmuş), marka durumu dropdown (Önerildi/Onaylandı/Reddedildi), belge yükle/indir ve kalem sil.
- **MekBelgeTakibiPage** (`/mek/onay/belge-takibi`): 6 özet kartı (toplam/onaylı yok/dolmuş/30/60/geçerli), filtre, Kullanılacak Markalar tablosu (kritik önce). **Haftalık e-posta özeti placeholder**: Cuma 17:00 saatiyle Switch + email input, `localStorage.mekBelgeEmail` ile saklanır (gerçek SMTP yok — bir sonraki fazda).
- **SahaProjeBar.js**: "Malzeme Onayı" (ClipboardCheck, emerald) kısayolu eklendi. Grid 7 → 8 sütun.
- **App.js**: 3 route eklendi.

### Kabul kriterleri — doğrulandı
- ✅ Dashboard → SahaProjeBar → Malzeme Onayı → mevcut TEST FAZ4 dosyası görünüyor.
- ✅ Detay sayfası 2 kalem ve her markanın belge statüsünü (Süresi dolmuş -25g, Geçerli 93g, -344g) doğru gösterdi.
- ✅ Belge Takibi'nde özet kartları doğru sayılar (toplam 2, onaylı yok 1, süresi dolmuş 1), tablo kritik-önce sıralandı.
- ✅ Mobile 390px'de iki sayfa da sorunsuz render oldu (grid single-column, kaydırma yok).

### Test
- Backend `/api/mek/onay/*` endpoints kolayca curl ile daha önce test edildi (önceki session).
- Frontend: self-test (screenshot desktop + mobile) — kullanıcı testing_agent kullanımını yasakladı (kredi).

## Backlog (ROADMAP — Faz 4 devamı)
- 🟠 P0: Mahal Listesi — `.docx` import + parsing + kalemle ilişkilendirme (proje seçimi, atama UI).
- 🟠 P0: Daire Tipi Malzeme Listesi — tiplere göre hesaplama + Excel export.
- 🟠 P0: Sevkiyat, Numune ve Laboratuvar — onaylı markalara göre validation, numune PDF.
- 🟡 P1: Cihaz Listesi → Ekipmanlar entegrasyonu.
- 🟡 P1: Haftalık e-posta özetini gerçekten göndermek (SMTP + cron / APScheduler / Emergent crons.yml).
- ⚪ P2: Offline foto/dosya kuyruğu (pendingFiles IndexedDB).
- ⚪ P2: Legacy formları `offlineAwareRequest`'e taşıma.
- ⚪ P3: Object Storage'a legacy medya göçü.

## 14 Kasım 2026 — Backend FAZ 1-4 Regresyon & Güvenlik Düzeltmeleri
### Testing agent ile 24 test — 23 geçti / 1 geçti+fix yapıldı
- ✅ FIX-1 (CRITICAL): `_firma_scope` artık non-admin+firma_adi boş kullanıcı için `__NO_FIRMA_DENY__` sentinel dönüyor (5 router + mekanik_tesisat.py) → kullanıcı diğer firmaların verisini göremez.
- ✅ FIX-2 (HIGH): `assert_same_firma` eklendi → NCR/Test/Bulk-Floor POST'ta cross-firm yazım 403.
- ✅ FIX-3 (MEDIUM): NCR PUT'ta `durum` ve `onem` enum validasyonu → geçersiz değer 400.
- ✅ FIX-4: AdminUserCreate/Update'e `firma_adi` eklendi; UserResponse firma_adi dönüyor.
- ✅ FIX-5 (HIGH, 2. tur): `GET /api/users` 500 → `created_at` eksik eski docs KeyError veriyordu, now `datetime.now(utc)` fallback. Admin user list UI tekrar çalışıyor.
- 🟡 Bırakılanlar (bu turda yapılmadı):
  • `_firma_scope` hâlâ 5 router'da duplicate — services/permissions.firma_scope'a konsolide edilebilir (DRY).

## 30 Kasım 2026 — Paftalar: DXF Etkileşimli Görüntüleyici
### Kütüphane & varlıklar
- **dxf-viewer** 1.0.51 (MIT, three.js WebGL) + opentype.js + earcut yan bağımlılıklar.
- **Font**: `/public/fonts/LiberationSans.ttf` (OFL, Türkçe karakter + ½ ¼ ¾ ° ² Ø içerir).
- **Web Worker**: `/src/workers/dxfWorker.js` — `DxfViewer.SetupWorker()` çağrısı ile UI donmasını önler.

### Özellikler (hepsi UI tarafında, veri dışa gitmez)
- Yakınlaştırma/kaydırma (fare + dokunma), **Sığdır** butonu.
- **Katman paneli**: 260 katman, arama (Türkçe tr-TR), Tümünü aç/kapat, her katman için göster/gizle. Masaüstü sağ panel, mobil alt çekmece.
- **Arka plan**: koyu/açık toggle, `colorCorrection: true` ile beyaz/sarı çizgiler okunur kalır.
- **Ölçü aracı**: iki noktaya tıklanca world mesafesini ölçer; uç nokta/kesişim snap (10 px), birim cm/mm/m seçilebilir (varsayılan cm, pafta bazlı `localStorage`'da kalır). Sonuç metre olarak Türkçe virgüllü (ör. "2,65 m").
- **Koordinat göstergesi** alt sol köşede (world X, Y).
- **Yükleme durumu**: fontu/fetch/parse/prepare aşamaları ve yüzde; hata overlay'i + Dosyayı İndir butonu.
- Üst çubukta **İndir** + **Tam ekran**.
- **Rev seçimi** değişince aynı viewer'da yeni rev açılır; `dxfCameraByRev` ile her rev'e özel son kamera konumu hatırlanır.

### Encoding tespiti (önemli)
- Önce `$ACADVER`: AC1021 (R2007) ve üstü ise her zaman **UTF-8** (pratikte tüm güncel DXF'ler böyle; `$DWGCODEPAGE` yanıltıcı olabilir — test dosyası `ANSI_1254` deklare etse de içerik UTF-8 idi, bu kuralla düzeldi).
- Daha eski sürümlerde `$DWGCODEPAGE`'a bakılır; `ANSI_1254` → `windows-1254` TextDecoder'ı.

### Çevrimdışı önbellek
- `/src/lib/dxfCache.js`: IndexedDB `mek-pafta-cache/dxf` object store.
- Anahtar: `pafta_id::rev_no`. LRU; en fazla 10 dosya veya 300 MB, aşıldığında en eski silinir.
- Online fetch başarısız olursa önbellekten açılır; sayfada "Çevrimdışı önbellekten" rozeti görünür.

### Boyut ve DWG
- 50 MB üzeri DXF için açmadan önce `window.confirm` uyarısı.
- DWG revizyonunda viewer gösterilmez; "DWG önizlemesi yakında. AutoCAD'de 'Farklı kaydet > DXF' ile kaydedip yükleyebilirsiniz." + **Dosyayı indir** butonu.

### Kabul kriterleri — doğrulandı
- ✅ Test dosyası (45 MB `B BLOK-dxf (3B+Z+3)-ST.dxf`, AC1024, "ANSI_1254" deklare, içerik UTF-8) uyarı vermeden açıldı, 260 katman + Türkçe karakterler doğru ("RAST-PIS-YAĞMUR KOLON NO", "RAST-MEK-CİHAZ LİSTESİ", "TEFRİŞ-PRHN" ✓).
- ✅ Mobil 390px: viewer düzgün, alt çekmece olarak katman paneli açılıyor.
- ✅ Ölçü aracı birim cm/mm/m seçilebilir, snap 10 px.
- ✅ PDF revizyon akışı dokunulmadı (yalnız DXF/DWG dalları değişti), mevcut pin/not sistemi aynı.

## 30 Kasım 2026 — FAZ 4 Mahal Listesi (.docx) + Daire Tipi Malzeme Listesi
### Backend
- **Model** `MekMahalMaddesi` (koleksiyon: `mek_mahal_maddeleri`): proje_id, blok_id?, daire_tipi?, mahal_adi, sira_no, aciklama + firma_adi/is_deleted.
- **Router** `/api/mek/mahal-maddeleri` CRUD + özel endpoint'ler:
  - `POST /mahal-maddeleri/import-docx` (multipart: proje_id, replace, file) — `python-docx` ile .docx'i okur; TIP başlıkları ("A Tipi", "Tip A", "DAİRE A" vb.) + mahal başlıkları (ALLCAPS: BANYO, MUTFAK, SALON, YATAK ODASI, HOL, KORIDOR, BALKON, WC, LAVABO, ÇAMAŞIR, ÇOCUK ODASI, EBEVEYN YATAK ODASI, DEPO, KİLER... vb.) tespit edilir; altındaki satırlar/listeler o mahalin `aciklama`sına eklenir. Paragraflar + tablolar birlikte işlenir. Döndürür: `{ok, eklenen, tipler: {A:5,B:4}, uyarilar}`.
  - `DELETE /mahal-maddeleri/tumu?proje_id=` — proje temizlemek için toplu soft-delete.
- **Daire Tipi Malzeme hesabı** `/api/mek/daire-tipi-malzeme` — Mahal maddeleri `daire_tipi`'ne göre gruplanır; her `mek_onay_kalemi` için `mahal_maddesi_idleri` ile ilgili olduğu tipler bulunur; o kalemin "Kullanılacak marka"sı (en küçük sıralı Onaylandı; yoksa en küçük sıralı önerildi) seçilir; `tipler × satırlar` matrisi + `eksik_onay_mahaller` (hiçbir kaleme bağlanmamış) döndürülür.
- **Excel export** `/api/mek/daire-tipi-malzeme/excel` — openpyxl ile 1 **Özet** sheet (Malzeme × Tip matrisi, Onaylandı yeşil / Önerildi sarı dolgu) + her tip için ayrı sheet (Sıra/Malzeme/Mahaller/Marka/Firma/Durum). Donmuş başlık satırı, uygun sütun genişlikleri.

### Frontend
- **MekMahalListesiPage** (`/mek/mahal-listesi`): proje seçici, "Mevcut maddeleri silip yeniden oluştur" seçeneği, **.docx Yükle** + **Manuel Ekle**, daire tipi grubuna göre kartlanmış liste, her satır için düzenle/sil, hızlı bağlantı "Daire Tipi Malzeme Listesine Git".
- **MekDaireTipiMalzemePage** (`/mek/daire-tipi-malzeme`): proje seçici, 4 özet kartı (Daire Tipi, Malzeme Satırı, Toplam Mahal, Onay Bağlanmamış), Daire Tipi × Malzeme matrisi (her hücrede durum rozeti + marka + firma), uyarı listesi (bağlanmamış mahaller rozet olarak), **Excel İndir**.
- **SahaProjeBar**'a lime renkli "Mahal Listesi" (FolderOpen) kısayolu + grid 8→9 sütun.
- **App.js**: 2 yeni route.

### Kabul kriterleri — doğrulandı
- ✅ Örnek `.docx` (2 tip × 3-4 mahal) içe aktarıldı: 9 madde eklendi, tipler {A:5, B:4} doğru parse edildi.
- ✅ Daire Tipi Malzeme endpoint'i 2 tip, 9 toplam mahal, 9 eksik onay mahal döndürdü (henüz onay kalemleri mahallerle eşleşmediği için).
- ✅ Excel export 200 OK, geçerli .xlsx (6.4 KB), Özet + Tip A + Tip B sheet'leri.
- ✅ Frontend desktop + mobile (390px) her iki sayfa sorunsuz render oldu.

### Not — Mahal/Kalem Eşlemesi
Onay kalemleri (mek_onay_kalemleri) zaten `mahal_maddesi_idleri` dizi alanına sahipti; Daire Tipi Malzeme Listesi bu referansı kullanarak hesaplıyor. Kullanıcı Onay Detay sayfasında her kalem için ilgili mahal maddelerini seçtikçe matris dolmaya başlıyor. (UI'da mahal seçici henüz Onay Detay'a eklenmedi — bir sonraki iterasyonda eklenebilir.)

## 30 Kasım 2026 — Dashboard: "Bir İşlem" Oyunu (TRT tarzı)
### Yapı
- **Sayfa**: `/app/frontend/src/pages/cekilis/BirIslemPage.js` — route `/bir-islem` (Admin only, mevcut 3 oyunla aynı koruma).
- **Widget**: `BirIslemWidget.js` — mevcut Hafıza Oyunu kartıyla aynı yapı (border-l-4 + gradient + 3 cell stats + Oyna butonu). Amber/Orange/Rose renk paleti.
- **Dashboard.js** `UTILITY_WIDGETS`'a `birIslem` eklendi, "Kişisel Gelişim & Eğlence" bölümünde 4. kart olarak görünüyor.
- **Backend / DB / API / puan YOK** — tamamen istemci tarafı.

### Oyun mantığı
- 6 sayı: 5× rastgele (1–9, tekrar eder) + 1× {25,50,75,100}. Karıştırılır.
- Hedef: 101–999 arası. **Her soru çözücü tarafından doğrulanır**; çözülemezse yeniden üretilir (`genSolvableQuestion`, maks 400 deneme, pratikte ilk denemede bulur).
- **Çözücü**: DFS, oyunla aynı kurallar (negatif/sıfır yok, bölme tam, a+b=b+a tekrarı yok, ×1/÷1 atlanır). 50 soru üretim testi: **50/50 çözülebilir, 237 ms**.
- Örnek: `[7,4,5,2,2,75] → 451` → `11×82=902, 902÷2=451` çözümü bulur.

### Oynanış
- Sayı kutusu → işlem → ikinci sayı akışı. Aynı kutuya tekrar dokunuş seçimi kaldırır.
- Kullanılmış kutular soluk ve devre dışı, line-through. Kurallar ihlal edilirse 2 saniyelik toast (Sonuç sıfır/eksi olamaz | Tam bölünmüyor).
- **Süre: sabit 60 sn**, ayar UI'ı yok. `Date.now() - startedAt` ile hesaplanır — sekme arka plana alınıp gelince kalan süre doğru görünür. Son 10 sn'de kırmızı yanıp söner.
- **Geri al** / **Baştan başla** (süreyi sıfırlamaz).
- **Kazanma**: sonuç hedefe eşit → süre durur, konfeti CSS animasyonu (harici kütüphanesiz), "X saniyede bitirdin", "Aynı sayılarla" / "Yeni soru" düğmeleri.
- **Süre doldu**: tüm düğmeler kilitli, "En yakın sonucun: Y" (hiç adım yoksa gösterilmez), "Çözümü göster" düğmesi yalnızca burada.

### Çevrimdışı
- Service worker (`src/service-worker.js`) `precacheAndRoute(self.__WB_MANIFEST)` ile build çıktısının tamamını önbelleğe alır → yeni sayfa webpack bundle'ına dahil olduğu için uçak modunda otomatik açılır. SW değişikliği gerekmedi.

### Kabul kriterleri
- ✅ 50 soru üretildi, hepsinin gerçek bir çözümü var (ör. 451 için 5 adımlık çözüm).
- ✅ 1−25 → "Sonuç sıfır veya eksi olamaz" (screenshot ile doğrulandı).
- ✅ 4÷3 → "Tam bölünmüyor" (screenshot ile doğrulandı).
- ✅ Süre ayarı/değiştirici UI'da hiçbir yerde yok.
- ✅ Mobile 390px tek ekrana sığıyor, butonlar ≥48 px.
- ✅ Mevcut 3 oyun sayfasına dokunulmadı; dashboard grid otomatik 4 karta genişledi.

## 30 Kasım 2026 — FAZ 4 Bitişi: Sevkiyat, Numune ve Laboratuvar
### Backend
- Modeller: `mek_sevkiyat.py` → `MekSevkiyat` (proje_id, tarih, irsaliye_no, onay_kalemi_id, marka_sira + marka/firma snapshot'ı, miktar, birim, parti_lot_no, belge_kontrolu status, kabul_durumu, teslim_alan, fotolar[]), `MekNumune` (sevkiyat_id, numune_tarihi, alinan_miktar, muhur_no, sahit_numune{var,saklama_yeri}, laboratuvar_adi, istenen_deneyler[], rapor_no/tarihi, sonuc, rapor_pdf, ncr_id).
- Router `mek_sevkiyat.py` prefix `/api/mek`:
  - **Marka doğrulama**: `POST /sevkiyatlar/validate` — teslim tarihi+kalem+marka alıp Dolmus/OnaysizMarka/YokBilinmiyor/Gecerli döner; UI öncesinde kırmızı/sarı uyarı üretir.
  - Sevkiyat CRUD + foto yükleme/indirme (irsaliye/etiket, max 20 MB, JPG/PNG/WEBP). Kayıt sırasında `belge_kontrolu` snapshot'ı otomatik hesaplanır; tarih güncellemesinde yeniden hesaplanır.
  - Numune CRUD + rapor PDF yükleme/indirme (max 30 MB PDF).
  - **Tutanak PDF**: `GET /numuneler/{id}/tutanak` — reportlab + LiberationSans ile Türkçe destekli "Numune Alma Tutanağı" üretir (Proje, Firma, Malzeme, Marka, İrsaliye, Teslim/Lot/Miktar, Mühür no, Şahit, Lab, Deneyler + Yüklenici/Kontrol imza alanları).
  - **Red → NCR**: `POST /numuneler/{id}/red-ncr` — sonuc=UygunDegil ise sevkiyatı "Red" günceller + `mek_ncr` koleksiyonuna "Uygun değil laboratuvar raporu" başlığıyla NCR açar; numune.ncr_id dolar.
- Firma izolasyonu: `assert_same_firma` ile cross-firm yazım engelli, `_firma_scope` sentinel ile boş firma görünmez.

### Frontend
- `MekSevkiyatPage` (`/mek/sevkiyat`) — Sekme 1: **Sevkiyatlar**, Sekme 2: **Numune / Laboratuvar**.
  - Sevkiyat modalı: kalem seçince markalar dolar; her seçimde **canlı validate** (`/validate`) → onaysız/dolmuş marka için modal içinde **kırmızı uyarı**, geçerli belgede yeşil onay. Kayıt öncesi kırmızı uyarıda ek `confirm` sorar.
  - Kart: marka + firma + kabul rozeti + **belge kontrol rozeti** (Belge geçerli / dolmuş / onaysız marka), kabul durumu Select'ten anında değiştirilir, foto yükleme input'u, numune ekleme butonu, soft-delete.
  - Numune kartı: sonuç Select (Bekleniyor/Uygun/UygunDegil), **Tutanak** (PDF indirir), **Rapor** (yükle)/Göster (yeni sekmede açar), UygunDegil olunca **Red + NCR** butonu açılır.
- SahaProjeBar: 10. kart olarak **Sevkiyat** (Truck, indigo), grid 9→10 sütun.
- Route `App.js`'te.

### Kabul kriterleri — doğrulandı
- ✅ Validate: Belgesi 41 gün önce dolmuş marka için `Dolmus` + kırmızı uyarı.
- ✅ Create: Sevkiyat kaydında `belge_kontrolu: "Dolmus"` snapshot'ı saklandı.
- ✅ Tutanak PDF: 31 KB, 1 sayfa, Türkçe karakter + imza alanları doğru.
- ✅ Red→NCR: `sonuc=UygunDegil` → sevkiyat `Red`, `mek_ncr` kaydı oluşturuldu, ncr_id numuneye bağlandı.
- ✅ Frontend desktop + mobile (390px) her iki sekme sorunsuz render oldu.

### Not — Faz 4 Tamamlandı
Faz 4'ün son parçası bitti. Geriye kalan: Cihaz Listesi → Ekipmanlar entegrasyonu (P1), haftalık belge takibi e-postasının gerçeğe çıkarılması (P1), çevrimdışı mimari entegrasyonu (P2).

## 30 Kasım 2026 — FAZ 4 Tam Bitiş: Cihaz Listesi + Kabul Kriterleri Kapanışı
### Cihaz Listesi (Mekanik Ekipmanlar)
- **Backend** `mek_cihaz.py` + model `mek_cihazlar` koleksiyonu: cihaz_turu (Hidrofor/Kazan/AkumulasyonTanki/GenlesmeTanki/Isi Pompasi/Esanjor/Boyler/Pompa/Fan/Jenerator/Klima/Vana/Diger), cihaz_adi, marka, model, kapasite_metni (ör. "V=2000 Lt"), adet, blok_id (Mek. Bloklar'a bağlı), mahal_adi, basincli_kap, son_kontrol_tarihi, sonraki_kontrol_tarihi, seri_no.
- Endpointler: CRUD + `GET /cihazlar/ozet?proje_id=` basınçlı kaplar için {Gecerli, 60Gun, 30Gun, Gecmis, Yok} sayaçları + kontrol durumu otomatik hesaplama (bugünden kalan gün). Basınçlı kap seçilip sonraki tarih eksikse bugünden +365 gün varsayılır.
- **Frontend** `MekCihazListesiPage` (`/mek/cihazlar`): proje+blok+basınçlı filtreleri, 5 hücreli özet kart (toplam/geçmiş/30g/60g/geçerli), modal (tür+adet+kapasite+blok+mahal, basınçlı kap switch ile tarih alanları açılır), kart üstünde durum rozeti.
- **SahaProjeBar**: 10. kart "Cihaz Listesi" (Wrench, orange). Grid 10→11 sütun.

### Kabul kriterlerinin kapanışı
1. ✅ **Mahal `.docx` + Projede var=Hayır**: Mahal maddesine `projede_var` ("Evet"/"Hayır") + `poz_no` + `bolum` alanları eklendi. Modal'da Select ile değiştirilebilir, kartta "Projede yok" rozeti görünür, `/mek/onay/eksik-onay` endpoint'i `projede_var != "Hayir"` filtresiyle çalışıyor (SALON mahalini Hayır yaptıktan sonra eksik onay 9→8'e düştü ✓).
2. ✅ **İki markası reddedilen kalem**: Backend `_kullanilacak_marka` zaten None döndürüyordu; Daire Tipi matrisinde kırmızı **"Onaylı marka yok"** label'ı eklendi (durum=Reddedildi veya marka yoksa).
3. ✅ **Belgesi dolmuş marka sevkiyata seçilirse**: `/sevkiyatlar/validate` endpoint'i canlı modal uyarısı veriyor; numune tutanağı PDF üretilebiliyor (31 KB, Türkçe karakter, imza alanları).
4. ✅ **Daire tipi × daire adedi blok toplamı**: `/daire-tipi-malzeme?daire_adedi=A:20,B:10` parametresi + Excel export'ta "Blok Toplamı" sütunu ve "Daire Adedi" satırı. Frontend'de proje bazlı input + canlı matris toplamı.

### Not — FAZ 4 Tamamen Bitti
Mekanik Tesisat modülü FAZ 1-2-3-4'ün hepsi hazır (bloklar, paftalar+DXF viewer, imalat, NCR/test, malzeme onayı, mahal listesi, daire tipi malzeme, sevkiyat & numune + laboratuvar, cihaz listesi). Geriye kalan opsiyonlar: haftalık belge e-postası canlı (P1), mek modüllerinin çevrimdışı aware'e taşınması (P2), pendingFiles store aktifleştirmesi (P2).
