"""
Tests for POST /api/raporlar/bulk-pdf (toplu PDF üretimi).

Requirements:
- 1 rapor  -> application/pdf, filename=<RaporNo>.pdf
- 2..5 rapor -> application/pdf (merged), filename=toplu_raporlar.pdf, sayfa sayısı == rapor sayısı
- >5 rapor -> application/zip, filename=ekipmaniz_raporlari.zip, ZIP içinde her rapor için tek PDF
- boş liste -> 400
- >100 rapor -> 400
- bulunmayan id -> 404
- mevcut medya PDF'e gömülür; medyası olmayan raporlar hata vermez

Ayrıca regresyon: /api/raporlar (list), /api/raporlar/zip-export, /api/raporlar/bulk-delete,
/api/raporlar/public/{id} etkilenmez.
"""

from _creds import TEST_ADMIN_EMAIL, TEST_ADMIN_PASSWORD
import io
import os
import uuid
import zipfile
import asyncio
from datetime import datetime, timezone

import pytest
import requests
from pymongo import MongoClient

BASE_URL = os.environ["REACT_APP_BACKEND_URL"].rstrip("/") \
    if os.environ.get("REACT_APP_BACKEND_URL") \
    else open("/app/frontend/.env").read().split("REACT_APP_BACKEND_URL=")[1].splitlines()[0].strip()

def _read_env(key: str) -> str:
    v = os.environ.get(key, "")
    if not v or v.startswith('"'):
        for line in open("/app/backend/.env"):
            if line.startswith(f"{key}="):
                v = line.split("=", 1)[1].strip()
                break
    return v.strip().strip('"').strip("'")

MONGO_URL = _read_env("MONGO_URL")
DB_NAME = _read_env("DB_NAME")

ADMIN_EMAIL = TEST_ADMIN_EMAIL
ADMIN_PASS = TEST_ADMIN_PASSWORD

SEED_RAPOR_ID = "94a60e02-e328-4a66-a4e1-428709cfcc81"  # gerçek rapor + 1 görsel

# ---------- Fixtures ----------

@pytest.fixture(scope="module")
def mongo():
    client = MongoClient(MONGO_URL)
    yield client[DB_NAME]
    # cleanup safety
    client[DB_NAME].raporlar.delete_many({"rapor_no": {"$regex": "^TEST-BULK-"}})
    client.close()


@pytest.fixture(scope="module")
def token():
    r = requests.post(f"{BASE_URL}/api/auth/login",
                      json={"email": ADMIN_EMAIL, "password": ADMIN_PASS},
                      timeout=15)
    assert r.status_code == 200, f"login failed: {r.status_code} {r.text}"
    return r.json()["access_token"]


@pytest.fixture(scope="module")
def auth_headers(token):
    return {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}


@pytest.fixture(scope="module")
def seed_raporlar(mongo):
    """8 tane TEST- raporu oluştur (id'leri döndür). Modül sonunda temizler."""
    proje = mongo.projeler.find_one({}, {"_id": 0})
    assert proje, "En az bir proje olmalı"
    now = datetime.now(timezone.utc).isoformat()
    ids = []
    for i in range(8):
        rid = str(uuid.uuid4())
        doc = {
            "id": rid,
            "rapor_no": f"TEST-BULK-{i:03d}",
            "proje_id": proje["id"],
            "proje_adi": proje.get("proje_adi", "Test Proje"),
            "sehir": "İstanbul",
            "sehir_kodu": "34",
            "ekipman_adi": f"Test Ekipman {i}",
            "kategori": "İskele",
            "alt_kategori": "Cephe İskelesi",
            "firma": "TEST Firma",
            "lokasyon": "Test Lokasyon",
            "marka_model": "Marka/Model",
            "seri_no": f"SN-{i}",
            "periyot": "Yıllık",
            "gecerlilik_tarihi": "2026-12-31",
            "aciklama": "Toplu PDF için test raporu — Türkçe: ıİğĞüÜşŞöÖçÇ",
            "uygunluk": "Uygun" if i % 2 == 0 else "Uygun Değil",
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


# ---------- Helpers ----------

def _pdf_page_count(pdf_bytes: bytes) -> int:
    """Basit pdf sayfa sayacı (dependency-free): '/Type /Page' occurrences hariç Pages)."""
    # PyPDF2 varsa kullan
    try:
        from PyPDF2 import PdfReader
        return len(PdfReader(io.BytesIO(pdf_bytes)).pages)
    except Exception:
        pass
    # Fallback: '/Type /Page' say (Pages değil)
    import re
    return len(re.findall(rb"/Type\s*/Page[^s]", pdf_bytes))


def _extract_filename(content_disposition: str) -> str:
    if not content_disposition:
        return ""
    import re
    m = re.search(r'filename="?([^";]+)"?', content_disposition)
    return m.group(1) if m else ""


# ---------- Tests ----------

class TestBulkPdfHappyPath:
    def test_single_rapor_returns_pdf(self, auth_headers):
        r = requests.post(f"{BASE_URL}/api/raporlar/bulk-pdf",
                          headers=auth_headers,
                          json={"rapor_ids": [SEED_RAPOR_ID]},
                          timeout=60)
        assert r.status_code == 200, r.text[:400]
        assert r.headers.get("content-type", "").startswith("application/pdf")
        fname = _extract_filename(r.headers.get("content-disposition", ""))
        assert fname.endswith(".pdf"), f"filename hatalı: {fname}"
        # tek rapor için toplu_raporlar.pdf DEĞİL, RaporNo.pdf beklenir
        assert fname != "toplu_raporlar.pdf", "tek rapor filename RaporNo.pdf olmalı"
        assert len(r.content) > 1000, "PDF çok küçük"
        assert r.content[:4] == b"%PDF", "PDF magic bytes yok"

    def test_five_raporlar_returns_merged_pdf_5_pages(self, auth_headers, seed_raporlar):
        ids = seed_raporlar[:5]
        r = requests.post(f"{BASE_URL}/api/raporlar/bulk-pdf",
                          headers=auth_headers,
                          json={"rapor_ids": ids},
                          timeout=120)
        assert r.status_code == 200, r.text[:400]
        assert r.headers.get("content-type", "").startswith("application/pdf")
        fname = _extract_filename(r.headers.get("content-disposition", ""))
        assert fname == "toplu_raporlar.pdf", f"filename yanlış: {fname}"
        assert r.content[:4] == b"%PDF"
        pages = _pdf_page_count(r.content)
        assert pages == 5, f"Beklenen 5 sayfa, alındı {pages}"

    def test_six_raporlar_returns_zip_with_six_pdfs(self, auth_headers, seed_raporlar):
        ids = seed_raporlar[:6]
        r = requests.post(f"{BASE_URL}/api/raporlar/bulk-pdf",
                          headers=auth_headers,
                          json={"rapor_ids": ids},
                          timeout=180)
        assert r.status_code == 200, r.text[:400]
        assert r.headers.get("content-type", "").startswith("application/zip")
        fname = _extract_filename(r.headers.get("content-disposition", ""))
        assert fname == "ekipmaniz_raporlari.zip", f"filename yanlış: {fname}"
        # ZIP integrity
        zbuf = io.BytesIO(r.content)
        with zipfile.ZipFile(zbuf, "r") as zf:
            names = zf.namelist()
            assert len(names) == 6, f"ZIP'te 6 PDF beklendi, {len(names)} bulundu: {names}"
            for n in names:
                assert n.endswith(".pdf"), f"ZIP entry PDF değil: {n}"
                data = zf.read(n)
                assert data[:4] == b"%PDF", f"{n} PDF magic bytes yok"
            # Beklenen naming: kategori/EkipmanAdı.pdf (ör: İskele/Test_Ekipman_0.pdf)
            for n in names:
                assert n.endswith(".pdf"), f"beklenmedik isim: {n}"
                assert "/" in n, f"kategori klasörü yok: {n}"

    def test_seeded_rapor_image_embedded_smoke(self, auth_headers):
        """Görselli seed rapor için PDF üretilir ve PDF içinde image XObject var mı basit kontrol."""
        r = requests.post(f"{BASE_URL}/api/raporlar/bulk-pdf",
                          headers=auth_headers,
                          json={"rapor_ids": [SEED_RAPOR_ID]},
                          timeout=60)
        assert r.status_code == 200
        # ReportLab image embed = "/Subtype/Image" varlığı
        assert b"/Subtype/Image" in r.content or b"/Subtype /Image" in r.content, \
            "PDF içinde image XObject bulunamadı — görsel gömme başarısız görünüyor"


class TestBulkPdfValidation:
    def test_empty_list_returns_400(self, auth_headers):
        r = requests.post(f"{BASE_URL}/api/raporlar/bulk-pdf",
                          headers=auth_headers,
                          json={"rapor_ids": []},
                          timeout=30)
        assert r.status_code == 400
        assert "en az" in (r.json().get("detail", "").lower())

    def test_over_100_returns_400(self, auth_headers):
        ids = [str(uuid.uuid4()) for _ in range(101)]
        r = requests.post(f"{BASE_URL}/api/raporlar/bulk-pdf",
                          headers=auth_headers,
                          json={"rapor_ids": ids},
                          timeout=30)
        assert r.status_code == 400
        assert "100" in r.json().get("detail", "")

    def test_unknown_ids_returns_404(self, auth_headers):
        r = requests.post(f"{BASE_URL}/api/raporlar/bulk-pdf",
                          headers=auth_headers,
                          json={"rapor_ids": [str(uuid.uuid4()), str(uuid.uuid4())]},
                          timeout=30)
        assert r.status_code == 404, r.text[:200]

    def test_unauthorized_returns_401_or_403(self):
        r = requests.post(f"{BASE_URL}/api/raporlar/bulk-pdf",
                          json={"rapor_ids": [SEED_RAPOR_ID]},
                          timeout=15)
        assert r.status_code in (401, 403), f"auth zorunlu olmalı, {r.status_code} döndü"


class TestRegression:
    def test_get_raporlar_still_works(self, auth_headers):
        r = requests.get(f"{BASE_URL}/api/raporlar?limit=10",
                         headers={"Authorization": auth_headers["Authorization"]},
                         timeout=15)
        assert r.status_code == 200
        assert isinstance(r.json(), list)

    def test_zip_export_still_works(self, auth_headers):
        r = requests.post(f"{BASE_URL}/api/raporlar/zip-export",
                          headers=auth_headers,
                          json={"rapor_ids": [SEED_RAPOR_ID]},
                          timeout=60)
        assert r.status_code == 200
        assert r.headers.get("content-type", "").startswith("application/zip")

    def test_public_rapor_still_works(self):
        r = requests.get(f"{BASE_URL}/api/raporlar/public/{SEED_RAPOR_ID}", timeout=15)
        assert r.status_code == 200
        body = r.json()
        assert body.get("rapor", {}).get("id") == SEED_RAPOR_ID
        assert isinstance(body.get("medya_dosyalari", []), list)

    def test_bulk_delete_endpoint_reachable(self, auth_headers):
        # sadece boş bir çağrı -> 200 with deleted_count=0
        r = requests.post(f"{BASE_URL}/api/raporlar/bulk-delete",
                          headers=auth_headers,
                          json=[],
                          timeout=15)
        assert r.status_code == 200
        assert r.json().get("deleted_count") == 0
