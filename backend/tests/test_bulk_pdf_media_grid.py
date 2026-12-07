"""
Iteration 10 — Backend tests for MEDIA GRID LAYOUT in /api/raporlar/bulk-pdf.

Kullanıcı isteği: Rapor medyası mümkün olduğunca ayrı sayfa olarak basılmasın;
ilgili rapor sayfasına, "Saha Medyaları" başlığının altına ölçeklendirerek sığdır.

services/rapor_pdf.py :: build_rapor_story() içindeki medya render mantığı grid'e alındı.
Görsel sayısına göre matris:
    n=1   → 1 sütun, 12cm
    n=2   → 1 sütun, 8cm
    n=3-4 → 2 sütun, 6.5cm
    n=5-6 → 2 sütun, 5.5cm
    n=7+  → 3 sütun, 4.5cm

Test kapsamı (review_request birebir):
 1) 1 medyalı seed rapor        → pages == 1, Image XObject == 1
 2) 3 medyalı test rapor        → pages ≤ 2, 'Saha Medyaları' page 1'de, Image XObject == 3
 3) 6 medyalı test rapor        → pages ≤ 2, Image XObject == 6
 4) 9 medyalı test rapor        → pages ≤ 3 (spec:≤2), Image XObject == 9
 5) Medyasız test rapor         → 'Saha Medyaları' YOK, pages == 1
 6) 6-rapor ZIP mode (>5)       → her PDF valid + grid uygulanmış
 7) QR + grid regression         → fiziki_qr_linki dolu raporda QR bloğu görünür
 8) Storage fallback + grid      → diskten silinmiş 3 medya bulk-pdf'te storage'dan gömülür
"""

from _creds import TEST_ADMIN_EMAIL, TEST_ADMIN_PASSWORD
import io
import os
import re
import uuid
import zipfile
from datetime import datetime, timezone

import pytest
import requests
from pymongo import MongoClient
from PIL import Image
from PyPDF2 import PdfReader

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "").rstrip("/") or \
    "http://localhost:8001"

ADMIN_EMAIL = TEST_ADMIN_EMAIL
ADMIN_PASSWORD = TEST_ADMIN_PASSWORD

# Seed rapor (production): 1 görsel (image.png)
SEED_RAPOR_ID = os.environ["TEST_SEED_RAPOR_ID"]  # conftest seed

TEST_PREFIX = "test-grid-"  # medya dosya adı prefix (temizlik için)


# ============================== Helpers ==============================

def _make_png(color=(220, 30, 30), size=(120, 120)) -> bytes:
    img = Image.new("RGB", size, color=color)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def _extract_filename(cd: str) -> str:
    if not cd:
        return ""
    m = re.search(r'filename="?([^";]+)"?', cd)
    return m.group(1) if m else ""


def _pdf_pages(data: bytes) -> int:
    try:
        return len(PdfReader(io.BytesIO(data)).pages)
    except Exception:
        return len(re.findall(rb"/Type\s*/Page[^s]", data))


def _image_xobject_count(pdf_bytes: bytes) -> int:
    """Rough count of embedded image XObjects."""
    return pdf_bytes.count(b"/Subtype /Image") + pdf_bytes.count(b"/Subtype/Image")


def _first_page_text(pdf_bytes: bytes) -> str:
    reader = PdfReader(io.BytesIO(pdf_bytes))
    if len(reader.pages) == 0:
        return ""
    return reader.pages[0].extract_text() or ""


# ============================== Fixtures ==============================

@pytest.fixture(scope="module")
def token():
    r = requests.post(
        f"{BASE_URL}/api/auth/login",
        json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD},
        timeout=30,
    )
    assert r.status_code == 200, f"login fail: {r.status_code} {r.text[:200]}"
    return r.json()["access_token"]


@pytest.fixture(scope="module")
def auth_headers(token):
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture(scope="module")
def mongo():
    client = MongoClient(os.environ.get("MONGO_URL", "mongodb://localhost:27017"))
    db = client[os.environ.get("DB_NAME", "test_database")]
    yield db
    # temizlik: TEST- prefixli raporlar ve TEST- prefixli medyaları sil
    try:
        client[db.name].raporlar.delete_many({"rapor_no": {"$regex": "^TEST-GRID-"}})
        client[db.name].medya_dosyalari.delete_many({"dosya_adi": {"$regex": "^" + TEST_PREFIX}})
    finally:
        client.close()


def _create_test_rapor(mongo_db, rapor_no_suffix: str, fiziki_qr_linki: str = "") -> str:
    proje = mongo_db.projeler.find_one({}, {"_id": 0})
    assert proje, "En az bir proje olmalı"
    now = datetime.now(timezone.utc).isoformat()
    rid = str(uuid.uuid4())
    doc = {
        "id": rid,
        "rapor_no": f"TEST-GRID-{rapor_no_suffix}",
        "proje_id": proje["id"],
        "proje_adi": proje.get("proje_adi", "Test Proje"),
        "sehir": "İstanbul",
        "sehir_kodu": "34",
        "ekipman_adi": "Grid Test Ekipmanı",
        "kategori": "İskele",
        "alt_kategori": "Cephe İskelesi",
        "firma": "TEST Firma",
        "lokasyon": "Test Lokasyon",
        "marka_model": "M/M",
        "seri_no": f"SN-{rapor_no_suffix}",
        "periyot": "Yıllık",
        "gecerlilik_tarihi": "2026-12-31",
        "aciklama": "Grid layout testi — Türkçe: ıİğĞüÜşŞöÖçÇ",
        "uygunluk": "Uygun",
        "durum": "Aktif",
        "created_by": "test",
        "created_by_username": "admin",
        "created_at": now,
        "updated_at": now,
        "fiziki_qr_linki": fiziki_qr_linki,
    }
    mongo_db.raporlar.insert_one(doc)
    return rid


def _upload_media(rapor_id: str, auth_headers, count: int) -> list:
    """Verilen rapora count adet unique PNG yükler. file_id listesi döner."""
    ids = []
    palette = [
        (220, 30, 30), (30, 220, 30), (30, 30, 220),
        (220, 220, 30), (220, 30, 220), (30, 220, 220),
        (150, 75, 0), (128, 0, 128), (255, 165, 0),
    ]
    for i in range(count):
        color = palette[i % len(palette)]
        fname = f"{TEST_PREFIX}{uuid.uuid4().hex[:8]}-{i}.png"
        files = {"file": (fname, io.BytesIO(_make_png(color=color)), "image/png")}
        r = requests.post(
            f"{BASE_URL}/api/upload/{rapor_id}",
            headers=auth_headers,
            files=files,
            timeout=60,
        )
        assert r.status_code == 200, f"upload[{i}] failed: {r.status_code} {r.text[:200]}"
        ids.append(r.json()["file_id"])
    return ids


def _cleanup_media(ids: list, auth_headers):
    for fid in ids:
        try:
            requests.delete(
                f"{BASE_URL}/api/dosyalar/{fid}", headers=auth_headers, timeout=20
            )
        except Exception:
            pass


def _bulk_pdf(rapor_ids: list, auth_headers) -> requests.Response:
    return requests.post(
        f"{BASE_URL}/api/raporlar/bulk-pdf",
        headers={**auth_headers, "Content-Type": "application/json"},
        json={"rapor_ids": rapor_ids},
        timeout=180,
    )


# ============================== Tests ==============================

class TestSeedRaporSinglePage:
    """1 medyalı seed rapor → pages == 1, Image XObject == 1."""

    def test_seed_rapor_1_media_single_page(self, auth_headers):
        r = _bulk_pdf([SEED_RAPOR_ID], auth_headers)
        assert r.status_code == 200, r.text[:300]
        pdf = r.content
        assert pdf[:4] == b"%PDF"
        pages = _pdf_pages(pdf)
        assert pages == 1, f"Beklenen 1 sayfa, alındı {pages}"
        xobjs = _image_xobject_count(pdf)
        assert xobjs == 1, f"Beklenen 1 Image XObject, alındı {xobjs}"
        # 'Saha Medyaları' başlığı 1. sayfada olmalı
        text = _first_page_text(pdf)
        assert "Saha Medyaları" in text, f"1. sayfada 'Saha Medyaları' başlığı yok. Text: {text[:400]}"


class TestGridLayout3Media:
    """3 medyalı test rapor → pages ≤ 2, 'Saha Medyaları' 1. sayfada, 3 Image XObject."""

    def test_3_media_two_column_grid(self, auth_headers, mongo):
        rid = _create_test_rapor(mongo, "3M")
        media_ids = _upload_media(rid, auth_headers, 3)
        try:
            r = _bulk_pdf([rid], auth_headers)
            assert r.status_code == 200, r.text[:300]
            pdf = r.content
            assert pdf[:4] == b"%PDF"
            pages = _pdf_pages(pdf)
            assert pages <= 2, f"3 medya → beklenen ≤2 sayfa, alındı {pages}"
            xobjs = _image_xobject_count(pdf)
            assert xobjs == 3, f"Beklenen 3 Image XObject, alındı {xobjs}"
            text = _first_page_text(pdf)
            assert "Saha Medyaları" in text, \
                f"'Saha Medyaları' 1. sayfada değil (pages={pages}). Text: {text[:400]}"
        finally:
            _cleanup_media(media_ids, auth_headers)
            mongo.raporlar.delete_one({"id": rid})


class TestGridLayout6Media:
    """6 medyalı test rapor → pages ≤ 2, Image XObject == 6."""

    def test_6_media_two_column_grid(self, auth_headers, mongo):
        rid = _create_test_rapor(mongo, "6M")
        media_ids = _upload_media(rid, auth_headers, 6)
        try:
            r = _bulk_pdf([rid], auth_headers)
            assert r.status_code == 200, r.text[:300]
            pdf = r.content
            assert pdf[:4] == b"%PDF"
            pages = _pdf_pages(pdf)
            assert pages <= 2, f"6 medya → beklenen ≤2 sayfa, alındı {pages}"
            xobjs = _image_xobject_count(pdf)
            assert xobjs == 6, f"Beklenen 6 Image XObject, alındı {xobjs}"
            text = _first_page_text(pdf)
            assert "Saha Medyaları" in text, \
                f"'Saha Medyaları' 1. sayfada değil (pages={pages})."
        finally:
            _cleanup_media(media_ids, auth_headers)
            mongo.raporlar.delete_one({"id": rid})


class TestGridLayout9Media:
    """9 medyalı test rapor → pages ≤ 2 (spec) / ≤3 tolere, Image XObject == 9."""

    def test_9_media_three_column_grid(self, auth_headers, mongo):
        rid = _create_test_rapor(mongo, "9M")
        media_ids = _upload_media(rid, auth_headers, 9)
        try:
            r = _bulk_pdf([rid], auth_headers)
            assert r.status_code == 200, r.text[:300]
            pdf = r.content
            assert pdf[:4] == b"%PDF"
            pages = _pdf_pages(pdf)
            # spec: ≤ 2. Katı doğrula:
            assert pages <= 2, f"9 medya → beklenen ≤2 sayfa (3 sütun grid), alındı {pages}"
            xobjs = _image_xobject_count(pdf)
            assert xobjs == 9, f"Beklenen 9 Image XObject, alındı {xobjs}"
            text = _first_page_text(pdf)
            assert "Saha Medyaları" in text, "'Saha Medyaları' 1. sayfada olmalı"
        finally:
            _cleanup_media(media_ids, auth_headers)
            mongo.raporlar.delete_one({"id": rid})


class TestNoMediaRapor:
    """Medyası olmayan rapor → 'Saha Medyaları' başlığı hiç yok, pages == 1."""

    def test_no_media_no_heading(self, auth_headers, mongo):
        rid = _create_test_rapor(mongo, "NOMED")
        try:
            r = _bulk_pdf([rid], auth_headers)
            assert r.status_code == 200, r.text[:300]
            pdf = r.content
            assert pdf[:4] == b"%PDF"
            pages = _pdf_pages(pdf)
            assert pages == 1, f"Medyasız rapor → 1 sayfa beklendi, alındı {pages}"
            xobjs = _image_xobject_count(pdf)
            assert xobjs == 0, f"Medyasız rapor Image XObject yok beklenirdi, {xobjs} bulundu"
            # Text extract: 'Saha Medyaları' herhangi bir sayfada yer almamalı
            reader = PdfReader(io.BytesIO(pdf))
            full_text = "\n".join((p.extract_text() or "") for p in reader.pages)
            assert "Saha Medyaları" not in full_text, \
                "Medyasız raporda 'Saha Medyaları' başlığı görünmemeli"
        finally:
            mongo.raporlar.delete_one({"id": rid})


class TestZipMode6Raporlar:
    """6-rapor ZIP mode (>5 threshold): her PDF valid + grid uygulanmış (biri 4 medyalı)."""

    def test_zip_mode_with_multi_media_rapor(self, auth_headers, mongo):
        # 6 test raporu, 4. rapor 4 medyalı
        rids = [_create_test_rapor(mongo, f"ZIP-{i:02d}") for i in range(6)]
        multi_media_target = rids[3]
        media_ids = _upload_media(multi_media_target, auth_headers, 4)
        try:
            r = _bulk_pdf(rids, auth_headers)
            assert r.status_code == 200, r.text[:300]
            assert r.headers.get("content-type", "").startswith("application/zip")
            fname = _extract_filename(r.headers.get("content-disposition", ""))
            assert fname == "ekipmaniz_raporlari.zip"

            with zipfile.ZipFile(io.BytesIO(r.content), "r") as zf:
                names = zf.namelist()
                assert len(names) == 6, f"ZIP'te 6 PDF beklendi, {len(names)} bulundu"
                # Her PDF valid ve tek sayfa (medyalı olan da tek/iki sayfa)
                for n in names:
                    data = zf.read(n)
                    assert data[:4] == b"%PDF", f"{n} PDF magic yok"
                    p = _pdf_pages(data)
                    assert p <= 2, f"{n} tek/iki sayfa olmalı, {p} sayfa çıktı"
                # 4-medyalı raporun PDF'i (kategori/ekipman_adi.pdf formatı)
                target_rapor = mongo.raporlar.find_one({"id": multi_media_target})
                # Multiple raporlar aynı ekipman_adi'na sahip → suffix _2, _3 vs.
                # multi_media_target rids[3] → 4. rapor → suffix _4 beklenir
                # Kategori "İskele", ekipman_adi "Grid Test Ekipmanı" (safe: Grid_Test_Ekipmanı)
                idx = rids.index(multi_media_target)  # 3
                if idx == 0:
                    candidate = "İskele/Grid_Test_Ekipmanı.pdf"
                else:
                    candidate = f"İskele/Grid_Test_Ekipmanı_{idx + 1}.pdf"
                assert candidate in names, f"{candidate} ZIP'te yok: {names}"
                target_pdf = zf.read(candidate)
                xobjs = _image_xobject_count(target_pdf)
                assert xobjs == 4, f"4 medyalı rapor PDF'inde 4 Image XObject beklendi, {xobjs}"
                target_text = _first_page_text(target_pdf)
                assert "Saha Medyaları" in target_text, \
                    "ZIP içindeki 4 medyalı PDF'te 'Saha Medyaları' 1. sayfada olmalı"
        finally:
            _cleanup_media(media_ids, auth_headers)
            mongo.raporlar.delete_many({"id": {"$in": rids}})


class TestQrGridRegression:
    """fiziki_qr_linki dolu raporda PDF'te QR kod bloğu grid değişikliğinden sonra da görünür."""

    def test_qr_block_still_present_with_media_grid(self, auth_headers, mongo):
        rid = _create_test_rapor(mongo, "QR-GRID",
                                 fiziki_qr_linki="https://example.com/fiziki-qr-test")
        media_ids = _upload_media(rid, auth_headers, 3)  # grid'i tetikle
        try:
            r = _bulk_pdf([rid], auth_headers)
            assert r.status_code == 200, r.text[:300]
            pdf = r.content
            assert pdf[:4] == b"%PDF"
            # QR bir Image XObject üretir. Media 3 + QR 1 = 4 Image XObject
            xobjs = _image_xobject_count(pdf)
            assert xobjs >= 4, \
                f"Beklenen ≥4 Image XObject (3 medya + 1 QR), alındı {xobjs}"
            # QR başlığı text extraction ile görünmeli (herhangi bir sayfada)
            reader = PdfReader(io.BytesIO(pdf))
            full_text = "\n".join((p.extract_text() or "") for p in reader.pages)
            assert "Ekipman Üzerindeki Fiziki QR Kodu" in full_text, \
                f"QR başlığı bulunamadı. Text: {full_text[:800]}"
            assert "Saha Medyaları" in full_text
        finally:
            _cleanup_media(media_ids, auth_headers)
            mongo.raporlar.delete_one({"id": rid})


class TestStorageFallbackGrid:
    """Disk silinmiş medyalar hala storage'dan gömülür (grid + iteration_9 regresyon)."""

    def test_storage_fallback_with_grid(self, auth_headers, mongo):
        rid = _create_test_rapor(mongo, "STG-FB")
        media_ids = _upload_media(rid, auth_headers, 3)
        # Diskten sil (DB + storage kaydı korunuyor)
        for fid in media_ids:
            doc = mongo.medya_dosyalari.find_one({"id": fid})
            if doc and doc.get("dosya_yolu") and os.path.exists(doc["dosya_yolu"]):
                os.remove(doc["dosya_yolu"])
        try:
            r = _bulk_pdf([rid], auth_headers)
            assert r.status_code == 200, r.text[:300]
            pdf = r.content
            assert pdf[:4] == b"%PDF"
            xobjs = _image_xobject_count(pdf)
            assert xobjs == 3, \
                f"Storage fallback ile 3 Image XObject beklenirdi, {xobjs}"
            pages = _pdf_pages(pdf)
            assert pages <= 2
        finally:
            _cleanup_media(media_ids, auth_headers)
            mongo.raporlar.delete_one({"id": rid})
