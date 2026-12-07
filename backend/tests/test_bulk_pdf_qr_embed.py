"""
Tests for the NEW feature: `fiziki_qr_linki` → PDF QR embed in bulk-pdf output.

Feature under test:
- services/rapor_pdf.py:_qr_image_from_url() — helper üretir PNG QR + RLImage
- services/rapor_pdf.py:build_rapor_story() — info_table sonrası, rapor.fiziki_qr_linki
  set ise "Ekipman Üzerindeki Fiziki QR Kodu" başlığıyla QR bloğu insert.

Test coverage:
1. Seed rapor 94a60e02 without fiziki_qr_linki → PDF üretilir, "Fiziki QR Kodu" başlığı YOK,
   image XObject count = medya sayısı (regression preserved).
2. Seed rapor 94a60e02 with fiziki_qr_linki SET → PDF içinde "Fiziki QR Kodu" başlığı + URL
   metni okunabilir; image XObject count >= 2 (1 media + 1 QR).
3. 5 raporun ikisinde fiziki_qr_linki dolu, üçünde boş → merged PDF 200; içinde tam 2 QR
   embed edilir (image XObject count == 2, çünkü test raporlarında medya yok).
4. 6 raporlu ZIP modu → sadece fiziki_qr_linki'si olan PDF'ler içinde QR embed vardır,
   diğerleri temiz.
5. Geçersiz/URL olmayan string (ör. "not a url") verildiğinde bile bulk-pdf 200 döner (500
   dönmez); PDF içinde başlık + string görünür.
6. Boş string ("") fiziki_qr_linki için QR embed edilmez.

Cleanup: her testten sonra 94a60e02'nin fiziki_qr_linki'si boş stringe geri alınır.
"""

from __future__ import annotations
from _creds import TEST_ADMIN_EMAIL, TEST_ADMIN_PASSWORD

import io
import os
import re
import uuid
import zipfile
from datetime import datetime, timezone
from typing import Iterator, List

import pytest
import requests
from pymongo import MongoClient


# ---------------------------------------------------------------------------
# Env / constants
# ---------------------------------------------------------------------------

def _read_env(key: str) -> str:
    v = os.environ.get(key, "")
    if not v or v.startswith('"'):
        try:
            for line in open("/app/backend/.env"):
                if line.startswith(f"{key}="):
                    v = line.split("=", 1)[1].strip()
                    break
        except FileNotFoundError:
            pass
    return v.strip().strip('"').strip("'")


BASE_URL = (
    os.environ.get("REACT_APP_BACKEND_URL")
    or open("/app/frontend/.env").read().split("REACT_APP_BACKEND_URL=")[1].splitlines()[0].strip()
).rstrip("/")

MONGO_URL = _read_env("MONGO_URL")
DB_NAME = _read_env("DB_NAME")

ADMIN_EMAIL = TEST_ADMIN_EMAIL
ADMIN_PASS = TEST_ADMIN_PASSWORD

SEED_RAPOR_ID = "94a60e02-e328-4a66-a4e1-428709cfcc81"  # gerçek rapor + 1 medya görseli
QR_TITLE_TEXT = "Fiziki QR Kodu"  # Türkçe "ç,ı" varyantı için lower + substring kontrolü kullanacağız


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------

@pytest.fixture(scope="module")
def mongo():
    client = MongoClient(MONGO_URL)
    try:
        yield client[DB_NAME]
    finally:
        # Safety: seed rapor'un fiziki_qr_linki'sini temizle
        client[DB_NAME].raporlar.update_one(
            {"id": SEED_RAPOR_ID},
            {"$set": {"fiziki_qr_linki": ""}},
        )
        # Test-prefix raporları temizle
        client[DB_NAME].raporlar.delete_many({"rapor_no": {"$regex": "^TEST-BULK-QR-"}})
        client.close()


@pytest.fixture(scope="module")
def token() -> str:
    r = requests.post(
        f"{BASE_URL}/api/auth/login",
        json={"email": ADMIN_EMAIL, "password": ADMIN_PASS},
        timeout=15,
    )
    assert r.status_code == 200, f"login failed: {r.status_code} {r.text[:200]}"
    return r.json()["access_token"]


@pytest.fixture(scope="module")
def auth_headers(token) -> dict:
    return {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}


@pytest.fixture()
def set_seed_qr(mongo):
    """Context: seed rapora fiziki_qr_linki set/reset. Teardown otomatik temizler."""
    def _apply(val):
        mongo.raporlar.update_one(
            {"id": SEED_RAPOR_ID},
            {"$set": {"fiziki_qr_linki": val}},
        )

    try:
        yield _apply
    finally:
        # Teardown: her testte temiz duruma dön
        mongo.raporlar.update_one(
            {"id": SEED_RAPOR_ID},
            {"$set": {"fiziki_qr_linki": ""}},
        )


def _make_test_rapor(mongo, idx: int, qr_link: str = "") -> str:
    """Insert a lightweight test rapor. Return id."""
    proje = mongo.projeler.find_one({}, {"_id": 0})
    assert proje, "en az bir proje gerekli"
    now = datetime.now(timezone.utc).isoformat()
    rid = str(uuid.uuid4())
    doc = {
        "id": rid,
        "rapor_no": f"TEST-BULK-QR-{idx:03d}",
        "proje_id": proje["id"],
        "proje_adi": proje.get("proje_adi", "Test Proje"),
        "sehir": "İstanbul",
        "sehir_kodu": "34",
        "ekipman_adi": f"QR Embed Test {idx}",
        "kategori": "İskele",
        "firma": "TEST QR Firma",
        "uygunluk": "Uygun",
        "durum": "Aktif",
        "created_by": "test",
        "created_by_username": "admin",
        "created_at": now,
        "updated_at": now,
        "fiziki_qr_linki": qr_link,
    }
    mongo.raporlar.insert_one(doc)
    return rid


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _post_bulk_pdf(auth_headers, rapor_ids, timeout=90) -> requests.Response:
    return requests.post(
        f"{BASE_URL}/api/raporlar/bulk-pdf",
        headers=auth_headers,
        json={"rapor_ids": rapor_ids},
        timeout=timeout,
    )


def _count_image_xobjects(pdf_bytes: bytes) -> int:
    """
    Count `/Subtype/Image` (with optional whitespace) occurrences in PDF stream.
    ReportLab emits one for each embedded raster image.
    """
    return len(re.findall(rb"/Subtype\s*/Image", pdf_bytes))


def _extract_pdf_text(pdf_bytes: bytes) -> str:
    try:
        from PyPDF2 import PdfReader
        reader = PdfReader(io.BytesIO(pdf_bytes))
        return "\n".join((p.extract_text() or "") for p in reader.pages)
    except Exception:
        try:
            return pdf_bytes.decode("latin-1", errors="ignore")
        except Exception:
            return ""


# ---------------------------------------------------------------------------
# 1. Baseline: seed rapor WITHOUT fiziki_qr_linki (regression preserved)
# ---------------------------------------------------------------------------

class TestBaselineNoQr:
    def test_seed_rapor_without_qr_has_no_qr_block(self, auth_headers, set_seed_qr):
        # Explicitly clear qr link
        set_seed_qr("")

        r = _post_bulk_pdf(auth_headers, [SEED_RAPOR_ID])
        assert r.status_code == 200, r.text[:300]
        assert r.headers.get("content-type", "").startswith("application/pdf")
        assert r.content[:4] == b"%PDF"

        text = _extract_pdf_text(r.content).lower()
        # Title'da 'fiziki qr kodu' geçmemeli
        assert "fiziki qr kodu" not in text, (
            "fiziki_qr_linki boş olmasına rağmen PDF'de 'Fiziki QR Kodu' başlığı var"
        )
        # Regression: mevcut medya (47c50440.png) hala embed ediliyor olmalı
        img_count = _count_image_xobjects(r.content)
        assert img_count >= 1, f"seed medyası embed edilmedi (image XObject count={img_count})"

    def test_seed_rapor_empty_string_qr_no_embed(self, auth_headers, set_seed_qr):
        # None ile explicit empty davranışını doğrula (None → ekleme yok)
        set_seed_qr(None)

        r = _post_bulk_pdf(auth_headers, [SEED_RAPOR_ID])
        assert r.status_code == 200
        text = _extract_pdf_text(r.content).lower()
        assert "fiziki qr kodu" not in text


# ---------------------------------------------------------------------------
# 2. Seed rapor WITH fiziki_qr_linki set → QR embedded + title + URL visible
# ---------------------------------------------------------------------------

class TestSeedRaporQrEmbedded:
    def test_qr_title_and_url_present_in_pdf(self, auth_headers, set_seed_qr):
        test_url = "https://ekipmaniz.com/rapor/94a60e02-e328-4a66-a4e1-428709cfcc81"
        set_seed_qr(test_url)

        r = _post_bulk_pdf(auth_headers, [SEED_RAPOR_ID])
        assert r.status_code == 200, r.text[:300]
        assert r.content[:4] == b"%PDF"

        text = _extract_pdf_text(r.content)
        low = text.lower()
        # Title present
        assert "fiziki qr kodu" in low, (
            "PDF içinde 'Fiziki QR Kodu' başlığı bulunamadı — QR insert başarısız"
        )
        # URL substring should appear as visible text (Paragraph içinde)
        # PyPDF2 bazı Unicode/renkli fontlarda text extraction'ı bölerek çıkarabilir; substring kontrolü yapıyoruz
        assert "94a60e02" in text or test_url in text, (
            "PDF'de fiziki_qr_linki URL metni görünmüyor"
        )

    def test_image_xobject_count_at_least_2(self, auth_headers, set_seed_qr):
        """Seed rapor 1 medya + 1 QR → toplam >= 2 image XObject beklenir."""
        set_seed_qr("https://ekipmaniz.com/rapor/94a60e02")

        r = _post_bulk_pdf(auth_headers, [SEED_RAPOR_ID])
        assert r.status_code == 200
        count = _count_image_xobjects(r.content)
        assert count >= 2, (
            f"beklenen >=2 image XObject (1 medya + 1 QR), bulunan: {count}"
        )

    def test_arbitrary_string_still_encodes_no_500(self, auth_headers, set_seed_qr):
        """Geçerli URL olmayan bir string bile QR olarak encode edilebilir."""
        set_seed_qr("bu bir url degil - random string 123 !@#$%")

        r = _post_bulk_pdf(auth_headers, [SEED_RAPOR_ID])
        assert r.status_code == 200, (
            f"invalid-url string 500 döndürdü: {r.status_code} {r.text[:200]}"
        )
        text = _extract_pdf_text(r.content).lower()
        assert "fiziki qr kodu" in text, "Başlık yine görünmeli (QR encoded olarak)"
        # QR image de embed olmuş olmalı (medya + QR = >=2)
        count = _count_image_xobjects(r.content)
        assert count >= 2, f"invalid-url için QR embed olmadı: count={count}"


# ---------------------------------------------------------------------------
# 3. Merged PDF: 5 rapor, 2'si QR'lı, 3'ü değil → tam 2 QR embed
# ---------------------------------------------------------------------------

@pytest.fixture(scope="module")
def five_raporlar_mixed(mongo):
    """
    5 test raporu: idx 0 ve 2 fiziki_qr_linki dolu, diğerleri boş.
    Bu raporların medyası YOK, bu yüzden image XObject count = QR count.
    """
    ids: List[str] = []
    for i in range(5):
        qr = f"https://ekipmaniz.com/qr/mixed-{i}" if i in (0, 2) else ""
        rid = _make_test_rapor(mongo, i, qr_link=qr)
        ids.append(rid)
    yield ids
    mongo.raporlar.delete_many({"id": {"$in": ids}})


class TestMergedPdfMixedQr:
    def test_merged_pdf_only_two_qr_embeds(self, auth_headers, five_raporlar_mixed):
        r = _post_bulk_pdf(auth_headers, five_raporlar_mixed, timeout=120)
        assert r.status_code == 200, r.text[:300]
        assert r.headers.get("content-type", "").startswith("application/pdf")
        assert r.content[:4] == b"%PDF"

        # Bu raporların medyası yok, dolayısıyla image XObject count == QR count == 2
        count = _count_image_xobjects(r.content)
        assert count == 2, (
            f"merged PDF'de tam 2 QR bekleniyordu, bulunan image XObject: {count}"
        )

        # Text validation: iki QR URL substring görünmeli
        text = _extract_pdf_text(r.content).lower()
        assert "fiziki qr kodu" in text
        # 'mixed-0' ve 'mixed-2' geçmeli, mixed-1/3/4 GEÇMEMELİ
        assert "mixed-0" in text and "mixed-2" in text, (
            "beklenen QR URL substring'leri PDF text'inde bulunamadı"
        )
        assert "mixed-1" not in text and "mixed-3" not in text and "mixed-4" not in text, (
            "beklenmemiş QR URL substring'i (boş fiziki_qr_linki) PDF'de görünüyor"
        )


# ---------------------------------------------------------------------------
# 4. ZIP mode (6+ rapor): her PDF için kural aynı
# ---------------------------------------------------------------------------

@pytest.fixture(scope="module")
def six_raporlar_mixed(mongo):
    """6 test raporu: idx 1 ve 4 QR'lı, kalanı boş."""
    ids: List[str] = []
    for i in range(6):
        qr = f"https://ekipmaniz.com/qr/zip-{i}" if i in (1, 4) else ""
        rid = _make_test_rapor(mongo, 100 + i, qr_link=qr)
        ids.append(rid)
    yield ids
    mongo.raporlar.delete_many({"id": {"$in": ids}})


class TestZipModeQr:
    def test_zip_contains_six_pdfs_qr_per_flag(self, auth_headers, six_raporlar_mixed):
        r = _post_bulk_pdf(auth_headers, six_raporlar_mixed, timeout=180)
        assert r.status_code == 200, r.text[:300]
        assert r.headers.get("content-type", "").startswith("application/zip")

        with zipfile.ZipFile(io.BytesIO(r.content), "r") as zf:
            names = zf.namelist()
            assert len(names) == 6, f"ZIP'te 6 PDF beklendi, bulunan: {len(names)}"

            qr_pdf_count = 0
            no_qr_pdf_count = 0
            for n in names:
                data = zf.read(n)
                assert data[:4] == b"%PDF"
                text = _extract_pdf_text(data).lower()
                if "fiziki qr kodu" in text:
                    qr_pdf_count += 1
                    # Bu PDF'de en az 1 image XObject (QR) olmalı
                    assert _count_image_xobjects(data) >= 1, (
                        f"{n}: 'Fiziki QR Kodu' başlığı var ama image XObject yok"
                    )
                else:
                    no_qr_pdf_count += 1
                    # Medyası olmadığı için image XObject 0 olmalı
                    assert _count_image_xobjects(data) == 0, (
                        f"{n}: QR yok ama image XObject var — regresyon şüphesi"
                    )

            assert qr_pdf_count == 2, (
                f"ZIP içinde 2 QR'lı PDF bekleniyordu, bulunan: {qr_pdf_count}"
            )
            assert no_qr_pdf_count == 4, (
                f"ZIP içinde 4 QR'sız PDF bekleniyordu, bulunan: {no_qr_pdf_count}"
            )
