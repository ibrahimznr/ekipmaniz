"""
Tests for POST /api/raporlar/bulk-pdf ZIP mode category folder + ekipman_adi filename fix.

New behavior (iteration_11):
- Rapor sayısı > 5 → ZIP; her rapor ilgili KATEGORİ klasörüne yerleşir.
- ZIP entry adı = <ekipman_adi>.pdf (rapor_no değil).
- Kategori boş/None → "Diger" klasörü.
- Ekipman_adi boş/None → "rapor.pdf" fallback.
- Unsafe karakterler (/, \\, ?, *, boşluk vs) underscore'a çevrilir; Türkçe karakter korunur.
- Aynı klasörde aynı ekipman_adi → suffix (_2, _3, ...).
- Tek rapor (<=5, len=1) → application/pdf, filename={ekipman_adi}.pdf (rapor_no değil).
- Merged (2..5) → filename toplu_raporlar.pdf (davranış değişmedi).

Cleanup: TEST-ZIP- prefix'li tüm raporlar module teardown'da silinir.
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

SEED_RAPOR_ID = os.environ["TEST_SEED_RAPOR_ID"]  # conftest seed


# ---------- Fixtures ----------

@pytest.fixture(scope="module")
def mongo():
    client = MongoClient(MONGO_URL)
    yield client[DB_NAME]
    client[DB_NAME].raporlar.delete_many({"rapor_no": {"$regex": "^TEST-ZIP-"}})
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


def _insert_rapor(mongo, proje, suffix, ekipman_adi, kategori, extra=None):
    now = datetime.now(timezone.utc).isoformat()
    rid = str(uuid.uuid4())
    doc = {
        "id": rid,
        "rapor_no": f"TEST-ZIP-{suffix}",
        "proje_id": proje["id"],
        "proje_adi": proje.get("proje_adi", "Test Proje"),
        "sehir": "İstanbul",
        "sehir_kodu": "34",
        "ekipman_adi": ekipman_adi,
        "kategori": kategori,
        "alt_kategori": "",
        "firma": "TEST Firma",
        "lokasyon": "Test Lokasyon",
        "marka_model": "M/M",
        "seri_no": f"SN-{suffix}",
        "periyot": "Yıllık",
        "gecerlilik_tarihi": "2026-12-31",
        "aciklama": "ZIP kategori & ekipman_adi filename test",
        "uygunluk": "Uygun",
        "durum": "Aktif",
        "created_by": "test",
        "created_by_username": "admin",
        "created_at": now,
        "updated_at": now,
    }
    if extra:
        doc.update(extra)
    mongo.raporlar.insert_one(doc)
    return rid


@pytest.fixture(scope="module")
def proje(mongo):
    p = mongo.projeler.find_one({}, {"_id": 0})
    assert p, "En az bir proje olmalı"
    return p


@pytest.fixture(scope="module")
def zip_seed(mongo, proje):
    """
    6 rapor:
      1. Kategori "Kaldırma ve İletme Ekipmanları", ekipman "Kule Vinç A"
      2. Kategori "Kaldırma ve İletme Ekipmanları", ekipman "Kule Vinç A"  (duplicate → suffix _2)
      3. Kategori "Kaldırma ve İletme Ekipmanları", ekipman ""              (fallback rapor.pdf)
      4. Kategori "Elektrikli/Basınçlı Ekipmanlar", ekipman "El Aleti (Matkap)"
      5. Kategori "Yangın Güvenliği", ekipman "Yangın Söndürücü"
      6. Kategori "" (empty), ekipman "İskele X"                            (Diger/İskele_X.pdf)
    """
    ids = []
    ids.append(_insert_rapor(mongo, proje, "001", "Kule Vinç A", "Kaldırma ve İletme Ekipmanları"))
    ids.append(_insert_rapor(mongo, proje, "002", "Kule Vinç A", "Kaldırma ve İletme Ekipmanları"))
    ids.append(_insert_rapor(mongo, proje, "003", "", "Kaldırma ve İletme Ekipmanları"))
    ids.append(_insert_rapor(mongo, proje, "004", "El Aleti (Matkap)", "Elektrikli/Basınçlı Ekipmanlar"))
    ids.append(_insert_rapor(mongo, proje, "005", "Yangın Söndürücü", "Yangın Güvenliği"))
    ids.append(_insert_rapor(mongo, proje, "006", "İskele X", ""))
    yield ids
    mongo.raporlar.delete_many({"id": {"$in": ids}})


def _extract_filename(cd: str) -> str:
    if not cd:
        return ""
    m = re.search(r'filename="?([^";]+)"?', cd)
    return m.group(1) if m else ""


# ---------- Tests ----------

class TestZipCategoryFolders:
    """>5 rapor → ZIP, kategori klasörü + ekipman_adi filename."""

    def test_six_raporlar_zip_structure(self, auth_headers, zip_seed):
        r = requests.post(f"{BASE_URL}/api/raporlar/bulk-pdf",
                          headers=auth_headers,
                          json={"rapor_ids": zip_seed},
                          timeout=240)
        assert r.status_code == 200, r.text[:400]
        assert r.headers.get("content-type", "").startswith("application/zip")
        fname = _extract_filename(r.headers.get("content-disposition", ""))
        assert fname == "ekipmaniz_raporlari.zip", f"filename yanlış: {fname}"

        zbuf = io.BytesIO(r.content)
        with zipfile.ZipFile(zbuf, "r") as zf:
            names = zf.namelist()

        # 6 entry beklenir
        assert len(names) == 6, f"ZIP entry count 6 olmalı, {len(names)}: {names}"

        # Hepsi PDF olmalı ve klasör içinde olmalı (kategori/dosya.pdf)
        for n in names:
            assert n.endswith(".pdf"), f"Entry PDF değil: {n}"
            assert "/" in n, f"Entry kategori klasöründe değil: {n}"

        # Kategoriler için klasör prefiksleri
        folders = {n.split("/", 1)[0] for n in names}
        print(f"ZIP folders: {folders}")
        print(f"ZIP entries: {sorted(names)}")

        # Beklenen klasörler
        # "Kaldırma ve İletme Ekipmanları" → boşluk _ olur ⇒ "Kaldırma_ve_İletme_Ekipmanları"
        assert "Kaldırma_ve_İletme_Ekipmanları" in folders, folders
        # "Elektrikli/Basınçlı Ekipmanlar" → / _ ⇒ "Elektrikli_Basınçlı_Ekipmanlar"
        assert "Elektrikli_Basınçlı_Ekipmanlar" in folders, folders
        # "Yangın Güvenliği" → boşluk _ ⇒ "Yangın_Güvenliği"
        assert "Yangın_Güvenliği" in folders, folders
        # Boş kategori → "Diger"
        assert "Diger" in folders, folders

    def test_duplicate_ekipman_adi_suffix(self, auth_headers, zip_seed):
        """Aynı klasörde aynı ekipman_adi → _2 suffix."""
        r = requests.post(f"{BASE_URL}/api/raporlar/bulk-pdf",
                          headers=auth_headers,
                          json={"rapor_ids": zip_seed},
                          timeout=240)
        assert r.status_code == 200
        with zipfile.ZipFile(io.BytesIO(r.content), "r") as zf:
            names = set(zf.namelist())

        folder = "Kaldırma_ve_İletme_Ekipmanları"
        # 2 tane "Kule Vinç A" var (Türkçe karakter korunmalı, boşluk _ olur)
        assert f"{folder}/Kule_Vinç_A.pdf" in names, sorted(names)
        assert f"{folder}/Kule_Vinç_A_2.pdf" in names, sorted(names)
        # Boş ekipman_adi fallback
        assert f"{folder}/rapor.pdf" in names, sorted(names)

    def test_unsafe_chars_and_turkish_preserved(self, auth_headers, zip_seed):
        r = requests.post(f"{BASE_URL}/api/raporlar/bulk-pdf",
                          headers=auth_headers,
                          json={"rapor_ids": zip_seed},
                          timeout=240)
        assert r.status_code == 200
        with zipfile.ZipFile(io.BytesIO(r.content), "r") as zf:
            names = set(zf.namelist())

        # "El Aleti (Matkap)" → boşluk _ olur, ( ) kabul edilmiyor (alnum/-/_/./boşluk allow-list) → _
        # ⇒ "El_Aleti_Matkap.pdf"
        assert "Elektrikli_Basınçlı_Ekipmanlar/El_Aleti_Matkap.pdf" in names, sorted(names)

        # "Yangın Söndürücü" → Türkçe karakter korunur, boşluk _
        assert "Yangın_Güvenliği/Yangın_Söndürücü.pdf" in names, sorted(names)

        # "İskele X" boş kategoride → Diger/İskele_X.pdf
        assert "Diger/İskele_X.pdf" in names, sorted(names)

    def test_zip_entries_are_valid_pdfs(self, auth_headers, zip_seed):
        r = requests.post(f"{BASE_URL}/api/raporlar/bulk-pdf",
                          headers=auth_headers,
                          json={"rapor_ids": zip_seed},
                          timeout=240)
        assert r.status_code == 200
        with zipfile.ZipFile(io.BytesIO(r.content), "r") as zf:
            for n in zf.namelist():
                data = zf.read(n)
                assert data[:4] == b"%PDF", f"{n} geçerli PDF değil"
                assert len(data) > 500, f"{n} çok küçük: {len(data)}B"


class TestSingleRaporFilename:
    """Tek rapor indirme (<=5, len=1) → filename ekipman_adi.pdf, rapor_no.pdf değil."""

    def test_single_rapor_filename_uses_ekipman_adi(self, auth_headers, mongo, proje):
        rid = _insert_rapor(mongo, proje, "SINGLE-001", "Test Ekipman A",
                            "Kaldırma ve İletme Ekipmanları")
        try:
            r = requests.post(f"{BASE_URL}/api/raporlar/bulk-pdf",
                              headers=auth_headers,
                              json={"rapor_ids": [rid]},
                              timeout=60)
            assert r.status_code == 200
            assert r.headers.get("content-type", "").startswith("application/pdf")
            fname = _extract_filename(r.headers.get("content-disposition", ""))
            # Yeni davranış: ekipman_adi bazlı; rapor_no bazlı OLMAMALI
            assert fname == "Test_Ekipman_A.pdf", f"Filename ekipman_adi bazlı olmalı, {fname}"
            assert "TEST-ZIP-SINGLE-001" not in fname, "rapor_no filename'de olmamalı"
            assert r.content[:4] == b"%PDF"
        finally:
            mongo.raporlar.delete_one({"id": rid})

    def test_single_rapor_empty_ekipman_fallback(self, auth_headers, mongo, proje):
        rid = _insert_rapor(mongo, proje, "SINGLE-EMPTY", "", "İskele")
        try:
            r = requests.post(f"{BASE_URL}/api/raporlar/bulk-pdf",
                              headers=auth_headers,
                              json={"rapor_ids": [rid]},
                              timeout=60)
            assert r.status_code == 200
            fname = _extract_filename(r.headers.get("content-disposition", ""))
            # fallback = "rapor.pdf"
            assert fname == "rapor.pdf", f"Boş ekipman_adi fallback beklenir, {fname}"
        finally:
            mongo.raporlar.delete_one({"id": rid})

    def test_single_rapor_turkish_chars_preserved(self, auth_headers, mongo, proje):
        """RFC 5987: ASCII filename= is safe-fallback (Turkish → _); UTF-8 filename*= preserves."""
        from urllib.parse import unquote
        rid = _insert_rapor(mongo, proje, "SINGLE-TR", "Öğütücü Şaftı", "İskele")
        try:
            r = requests.post(f"{BASE_URL}/api/raporlar/bulk-pdf",
                              headers=auth_headers,
                              json={"rapor_ids": [rid]},
                              timeout=60)
            assert r.status_code == 200
            cd = r.headers.get("content-disposition", "")
            # filename*=UTF-8''<encoded> Turkish chars preserved
            import re as _re
            m = _re.search(r"filename\*=UTF-8''(\S+)", cd)
            assert m, f"filename*=UTF-8'' missing: {cd}"
            decoded = unquote(m.group(1))
            assert decoded == "Öğütücü_Şaftı.pdf", \
                f"UTF-8 filename Turkish korunmalı, alındı: {decoded}"
        finally:
            mongo.raporlar.delete_one({"id": rid})


class TestMergedPdfUnchanged:
    """2..5 rapor merged mode filename hala 'toplu_raporlar.pdf' olmalı (davranış değişmedi)."""

    def test_five_raporlar_merged_filename(self, auth_headers, mongo, proje):
        ids = []
        for i in range(5):
            ids.append(_insert_rapor(mongo, proje, f"MERGE-{i:03d}", f"Ekipman {i}", "İskele"))
        try:
            r = requests.post(f"{BASE_URL}/api/raporlar/bulk-pdf",
                              headers=auth_headers,
                              json={"rapor_ids": ids},
                              timeout=180)
            assert r.status_code == 200
            assert r.headers.get("content-type", "").startswith("application/pdf")
            fname = _extract_filename(r.headers.get("content-disposition", ""))
            assert fname == "toplu_raporlar.pdf", f"Merged filename değişmemeli, {fname}"
        finally:
            mongo.raporlar.delete_many({"id": {"$in": ids}})


class TestRegressionSeedRapor:
    """Prod seed rapor ile tek rapor indirme (image embed hala çalışıyor mu)."""

    def test_seed_single_pdf_still_works(self, auth_headers):
        r = requests.post(f"{BASE_URL}/api/raporlar/bulk-pdf",
                          headers=auth_headers,
                          json={"rapor_ids": [SEED_RAPOR_ID]},
                          timeout=60)
        assert r.status_code == 200
        assert r.headers.get("content-type", "").startswith("application/pdf")
        fname = _extract_filename(r.headers.get("content-disposition", ""))
        # Seed raporun ekipman_adi'ne dayalı olmalı
        assert fname.endswith(".pdf")
        assert fname != "toplu_raporlar.pdf"
        # Image embed regression
        assert (b"/Subtype/Image" in r.content) or (b"/Subtype /Image" in r.content), \
            "PDF içinde image XObject yok"
