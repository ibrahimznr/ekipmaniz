"""
Regression + hardening tests for backend PDF üretici (bulk-pdf) after
`_resolve_media_path()`, DPI-aware `_sized_image()`, and try/except robustness
additions in /app/backend/services/rapor_pdf.py.

Covered scenarios:
1. Regression: seed rapor 94a60e02 produces a PDF with an embedded
   image XObject and does NOT contain 'dosya bulunamadı' text.
2. Fallback: DB dosya_yolu changed to a wrong absolute path (but same
   basename exists in /app/uploads) → bulk-pdf STILL embeds the image.
3. Resilience: DB dosya_yolu changed to a totally unknown basename →
   bulk-pdf still returns 200 (not 500), skips image with a note, other
   content (info table) is produced.
4. Regression: /api/uploads/<uuid>.png returns 200 image/png.
5. Regression: bulk-pdf 1/5/6 count triggers (single PDF / merged / ZIP)
   are preserved.

The DB `dosya_yolu` is mutated only inside a `restore_media_path` fixture
that GUARANTEES restore even on failure.
"""

from __future__ import annotations
from _creds import TEST_ADMIN_EMAIL, TEST_ADMIN_PASSWORD

import io
import os
import re
import uuid
import zipfile
from datetime import datetime, timezone
from typing import Iterator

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

SEED_RAPOR_ID = os.environ["TEST_SEED_RAPOR_ID"]  # conftest seed
SEED_MEDIA_ID = os.environ["TEST_SEED_MEDIA_ID"]  # conftest seed
SEED_MEDIA_ORIGINAL_PATH = os.environ["TEST_SEED_MEDIA_PATH"]  # conftest seed


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------

@pytest.fixture(scope="module")
def mongo():
    client = MongoClient(MONGO_URL)
    try:
        yield client[DB_NAME]
    finally:
        # Extra safety: make sure the seed media path is restored, no matter what.
        client[DB_NAME].medya_dosyalari.update_one(
            {"id": SEED_MEDIA_ID},
            {"$set": {"dosya_yolu": SEED_MEDIA_ORIGINAL_PATH}},
        )
        client[DB_NAME].raporlar.delete_many({"rapor_no": {"$regex": "^TEST-HARD-"}})
        client[DB_NAME].medya_dosyalari.delete_many({"rapor_id": {"$regex": "^TEST-HARD-"}})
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
def set_media_path(mongo) -> Iterator:
    """
    Context-fixture: allows a test to mutate the seed media `dosya_yolu`
    and guarantees it is restored to the original value at teardown even
    if the test raises.
    """
    original = mongo.medya_dosyalari.find_one({"id": SEED_MEDIA_ID}, {"_id": 0, "dosya_yolu": 1})
    assert original, f"seed media {SEED_MEDIA_ID} not found in DB"
    original_path = original.get("dosya_yolu") or SEED_MEDIA_ORIGINAL_PATH

    applied = {"path": None}

    def _apply(new_path: str):
        mongo.medya_dosyalari.update_one(
            {"id": SEED_MEDIA_ID}, {"$set": {"dosya_yolu": new_path}}
        )
        applied["path"] = new_path
        # sanity check
        got = mongo.medya_dosyalari.find_one({"id": SEED_MEDIA_ID}, {"_id": 0, "dosya_yolu": 1})
        assert got["dosya_yolu"] == new_path

    try:
        yield _apply
    finally:
        mongo.medya_dosyalari.update_one(
            {"id": SEED_MEDIA_ID}, {"$set": {"dosya_yolu": original_path}}
        )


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


def _pdf_has_image_xobject(pdf_bytes: bytes) -> bool:
    return b"/Subtype/Image" in pdf_bytes or b"/Subtype /Image" in pdf_bytes


def _pdf_page_count(pdf_bytes: bytes) -> int:
    try:
        from PyPDF2 import PdfReader
        return len(PdfReader(io.BytesIO(pdf_bytes)).pages)
    except Exception:
        return len(re.findall(rb"/Type\s*/Page[^s]", pdf_bytes))


def _extract_pdf_text(pdf_bytes: bytes) -> str:
    """Best-effort ASCII text extraction from PDF for substring checks."""
    try:
        from PyPDF2 import PdfReader
        reader = PdfReader(io.BytesIO(pdf_bytes))
        return "\n".join((p.extract_text() or "") for p in reader.pages)
    except Exception:
        # Fallback: decode raw bytes ignoring binary streams
        try:
            return pdf_bytes.decode("latin-1", errors="ignore")
        except Exception:
            return ""


# ---------------------------------------------------------------------------
# 1. Regression: seed rapor embeds image, no "dosya bulunamadı" note
# ---------------------------------------------------------------------------

class TestSeedRaporImageEmbedded:
    def test_pdf_contains_image_xobject(self, auth_headers):
        r = _post_bulk_pdf(auth_headers, [SEED_RAPOR_ID])
        assert r.status_code == 200, r.text[:300]
        assert r.headers.get("content-type", "").startswith("application/pdf")
        assert r.content[:4] == b"%PDF"
        assert _pdf_has_image_xobject(r.content), (
            "seed rapor PDF içinde /Subtype /Image XObject bulunamadı — image embedding regressed"
        )

    def test_pdf_does_not_contain_dosya_bulunamadi(self, auth_headers):
        r = _post_bulk_pdf(auth_headers, [SEED_RAPOR_ID])
        assert r.status_code == 200
        text = _extract_pdf_text(r.content)
        # "dosya bulunamadı" note geldiyse görsel gömülemedi demektir
        assert "dosya bulunamadı" not in text.lower(), (
            "PDF içinde 'dosya bulunamadı' notu var — image embedding başarısız"
        )
        assert "okunamadı" not in text.lower(), (
            "PDF içinde 'okunamadı' notu var — _sized_image başarısız"
        )


# ---------------------------------------------------------------------------
# 2. Fallback: wrong absolute path but basename resolvable via /app/uploads
# ---------------------------------------------------------------------------

class TestBasenameFallback:
    def test_wrong_path_but_basename_found_still_embeds_image(
        self, auth_headers, set_media_path
    ):
        # Set a broken absolute path with the SAME basename
        broken_path = f"/tmp/nonexistent/dir/{SEED_MEDIA_ID}.png"
        set_media_path(broken_path)

        r = _post_bulk_pdf(auth_headers, [SEED_RAPOR_ID])
        assert r.status_code == 200, r.text[:300]
        assert r.content[:4] == b"%PDF"
        assert _pdf_has_image_xobject(r.content), (
            "basename fallback beklenirken image embed edilmedi"
        )
        text = _extract_pdf_text(r.content)
        assert "dosya bulunamadı" not in text.lower(), (
            "fallback aktif olmasına rağmen 'dosya bulunamadı' notu üretildi"
        )

    def test_windows_style_wrong_path_but_basename_found(
        self, auth_headers, set_media_path
    ):
        # Windows-style path (backslashes) with the same basename
        broken_path = f"C:\\legacy\\uploads\\{SEED_MEDIA_ID}.png"
        set_media_path(broken_path)

        r = _post_bulk_pdf(auth_headers, [SEED_RAPOR_ID])
        assert r.status_code == 200, r.text[:300]
        assert r.content[:4] == b"%PDF"
        assert _pdf_has_image_xobject(r.content), (
            "windows-style path fallback beklenirken image embed edilmedi"
        )


# ---------------------------------------------------------------------------
# 3. Resilience: unknown basename → PDF still 200, image skipped with note
# ---------------------------------------------------------------------------

class TestResilienceUnknownBasename:
    def test_missing_media_does_not_crash_pdf(self, auth_headers, set_media_path):
        # Random UUID as basename — no such file exists anywhere
        missing_path = f"/tmp/nope/{uuid.uuid4()}.png"
        set_media_path(missing_path)

        r = _post_bulk_pdf(auth_headers, [SEED_RAPOR_ID])
        assert r.status_code == 200, (
            f"missing media için 500 dönüyor — resilience regressed: {r.status_code} {r.text[:200]}"
        )
        assert r.content[:4] == b"%PDF"

        text = _extract_pdf_text(r.content)
        # Rapor bilgi tablosu üretilmiş olmalı (rapor_no, ekipman görünmeli)
        assert "PK2026-BAY001" in text or "Rapor" in text, (
            "PDF görsel yok diye info tablosunu da atlıyor — regression"
        )
        # 'dosya bulunamadı' notu görülmeli (görsel skip edildi anlamına)
        assert "bulunamadı" in text.lower() or "okunamadı" in text.lower(), (
            "resilience notu (skip) PDF içinde beklenirdi"
        )


# ---------------------------------------------------------------------------
# 4. Regression: /api/uploads/<uuid>.png still 200
# ---------------------------------------------------------------------------

class TestUploadsStaticRegression:
    def test_seed_media_reachable_via_uploads_route(self, auth_headers):
        url = f"{BASE_URL}/api/uploads/{os.environ['TEST_SEED_MEDIA_FILENAME']}"
        # kimliksiz erişim kapalı (imzalı bağlantı ya da Bearer gerekir)
        assert requests.get(url, timeout=30).status_code == 401
        r = requests.get(
            url,
            headers=auth_headers,
            timeout=30,
            stream=True,
        )
        assert r.status_code == 200, (
            f"/api/uploads/... 200 dönmedi: {r.status_code} {r.text[:200]}"
        )
        ct = r.headers.get("content-type", "").lower()
        assert ct.startswith("image/"), f"Content-Type image/* bekleniyordu, alındı: {ct}"
        # Read a small chunk to confirm it's actually PNG
        chunk = next(r.iter_content(chunk_size=16), b"")
        assert chunk.startswith(b"\x89PNG"), "PNG magic bytes yok"


# ---------------------------------------------------------------------------
# 5. Regression: 1/5/6 trigger behaviour preserved
# ---------------------------------------------------------------------------

@pytest.fixture(scope="module")
def seed_hard_raporlar(mongo):
    """Insert 8 lightweight TEST-HARD- raporlar (no media). Cleaned up in teardown."""
    proje = mongo.projeler.find_one({}, {"_id": 0})
    assert proje, "En az bir proje gerekli"
    now = datetime.now(timezone.utc).isoformat()
    ids = []
    for i in range(8):
        rid = str(uuid.uuid4())
        doc = {
            "id": rid,
            "rapor_no": f"TEST-HARD-{i:03d}",
            "proje_id": proje["id"],
            "proje_adi": proje.get("proje_adi", "Test Proje"),
            "sehir": "İstanbul",
            "sehir_kodu": "34",
            "ekipman_adi": f"Hard Test Ekipman {i}",
            "kategori": "İskele",
            "firma": "TEST Firma",
            "uygunluk": "Uygun",
            "durum": "Aktif",
            "created_by": "test",
            "created_by_username": "admin",
            "created_at": now,
            "updated_at": now,
        }
        mongo.raporlar.insert_one(doc)
        ids.append(rid)
    yield ids
    mongo.raporlar.delete_many({"id": {"$in": ids}})


class TestBulkPdfTriggerRegression:
    def test_single_rapor_returns_pdf(self, auth_headers):
        r = _post_bulk_pdf(auth_headers, [SEED_RAPOR_ID])
        assert r.status_code == 200
        assert r.headers.get("content-type", "").startswith("application/pdf")

    def test_five_raporlar_returns_merged_pdf(self, auth_headers, seed_hard_raporlar):
        ids = seed_hard_raporlar[:5]
        r = _post_bulk_pdf(auth_headers, ids, timeout=120)
        assert r.status_code == 200
        assert r.headers.get("content-type", "").startswith("application/pdf")
        pages = _pdf_page_count(r.content)
        assert pages == 5, f"Beklenen 5 sayfa, alındı {pages}"

    def test_six_raporlar_returns_zip(self, auth_headers, seed_hard_raporlar):
        ids = seed_hard_raporlar[:6]
        r = _post_bulk_pdf(auth_headers, ids, timeout=180)
        assert r.status_code == 200
        assert r.headers.get("content-type", "").startswith("application/zip")
        with zipfile.ZipFile(io.BytesIO(r.content), "r") as zf:
            names = zf.namelist()
            assert len(names) == 6, f"ZIP'te 6 PDF beklendi, {len(names)} bulundu"
            for n in names:
                assert n.endswith(".pdf")
                assert zf.read(n)[:4] == b"%PDF"
