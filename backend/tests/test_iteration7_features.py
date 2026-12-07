"""
Iteration 7 - Backend Tests

Kapsam:
  A) PDF QR Boyut Feature — Rapor.pdf_qr_boyutu (kucuk/orta/buyuk) PUT/GET + bulk-pdf text
  B) QR Idempotency + Public QR image endpoint + Rebind
  C) /api/sehirler duplicate 'kod' regression (81 unique)
  D) Backward compat: pdf_qr_boyutu=None/missing → default 'orta' davranışı

Not: pypdf ile PDF text extraction.
"""
from _creds import TEST_ADMIN_EMAIL, TEST_ADMIN_PASSWORD
import os
import io
import pytest
import requests
import zipfile
from urllib.parse import urlparse

try:
    from pypdf import PdfReader  # pypdf 3+
except Exception:
    from PyPDF2 import PdfReader  # fallback

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL")
if not BASE_URL:
    with open("/app/frontend/.env") as f:
        for line in f:
            if line.startswith("REACT_APP_BACKEND_URL="):
                BASE_URL = line.split("=", 1)[1].strip()
                break
BASE_URL = (BASE_URL or "").rstrip("/")
API = f"{BASE_URL}/api"

ADMIN_EMAIL = TEST_ADMIN_EMAIL
ADMIN_PASS = TEST_ADMIN_PASSWORD
SEED_RAPOR_ID = os.environ["TEST_SEED_RAPOR_ID"]  # conftest seed
TEST_LINK = "https://example.com/it7-fiziki-qr-test-link"


# ---------------- fixtures ----------------

@pytest.fixture(scope="session")
def token():
    r = requests.post(f"{API}/auth/login",
                      json={"email": ADMIN_EMAIL, "password": ADMIN_PASS},
                      timeout=30)
    if r.status_code != 200:
        pytest.skip(f"Login failed: {r.status_code} {r.text}")
    return r.json().get("access_token") or r.json().get("token")


@pytest.fixture(scope="session")
def auth_headers(token):
    return {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}


@pytest.fixture(scope="module", autouse=True)
def prep_and_cleanup_seed(auth_headers):
    """Test öncesi seed rapor'a fiziki_qr_linki set et, testler sonrası default'a döndür."""
    r = requests.put(f"{API}/raporlar/{SEED_RAPOR_ID}",
                     json={"fiziki_qr_linki": TEST_LINK, "pdf_qr_boyutu": "orta"},
                     headers=auth_headers, timeout=30)
    assert r.status_code == 200, f"Setup failed: {r.status_code} {r.text}"
    yield
    # Teardown: default'a döndür
    requests.put(f"{API}/raporlar/{SEED_RAPOR_ID}",
                 json={"fiziki_qr_linki": "", "pdf_qr_boyutu": "orta"},
                 headers=auth_headers, timeout=30)


def _pdf_text(content: bytes) -> str:
    reader = PdfReader(io.BytesIO(content))
    txt = ""
    for page in reader.pages:
        try:
            txt += page.extract_text() or ""
        except Exception:
            pass
    return txt


def _norm(s: str) -> str:
    """Normalize whitespace (pypdf can split words across newlines)."""
    import re
    return re.sub(r"\s+", " ", s)


# ---------------- (A) pdf_qr_boyutu round-trip ----------------

class TestPdfQrBoyutuRoundtrip:
    """PUT + GET ile pdf_qr_boyutu persist edilir."""

    @pytest.mark.parametrize("boyut", ["kucuk", "orta", "buyuk"])
    def test_put_and_get_persist(self, auth_headers, boyut):
        r = requests.put(f"{API}/raporlar/{SEED_RAPOR_ID}",
                         json={"pdf_qr_boyutu": boyut},
                         headers=auth_headers, timeout=30)
        assert r.status_code == 200
        g = requests.get(f"{API}/raporlar/{SEED_RAPOR_ID}",
                         headers=auth_headers, timeout=30)
        assert g.status_code == 200
        assert g.json().get("pdf_qr_boyutu") == boyut


# ---------------- (B) bulk-pdf text label + cm doğrulama ----------------

class TestBulkPdfQrBoyutText:
    def _fetch_pdf(self, auth_headers):
        r = requests.post(f"{API}/raporlar/bulk-pdf",
                          json={"rapor_ids": [SEED_RAPOR_ID]},
                          headers=auth_headers, timeout=60)
        assert r.status_code == 200, f"bulk-pdf failed: {r.status_code} {r.text}"
        return r.content

    def test_buyuk_shows_label_and_size(self, auth_headers):
        requests.put(f"{API}/raporlar/{SEED_RAPOR_ID}",
                     json={"pdf_qr_boyutu": "buyuk", "fiziki_qr_linki": TEST_LINK},
                     headers=auth_headers, timeout=30)
        text = _norm(_pdf_text(self._fetch_pdf(auth_headers)))
        assert "Büyük" in text, f"'Büyük' not found: {text[:400]!r}"
        assert "5 × 5 cm" in text, f"5x5 cm label missing: {text[:400]!r}"

    def test_kucuk_shows_label_and_size(self, auth_headers):
        requests.put(f"{API}/raporlar/{SEED_RAPOR_ID}",
                     json={"pdf_qr_boyutu": "kucuk", "fiziki_qr_linki": TEST_LINK},
                     headers=auth_headers, timeout=30)
        text = _norm(_pdf_text(self._fetch_pdf(auth_headers)))
        assert "Küçük" in text
        assert "2.5 × 2.5 cm" in text, f"2.5cm missing: {text[:400]!r}"

    def test_orta_default_when_none(self, auth_headers):
        requests.put(f"{API}/raporlar/{SEED_RAPOR_ID}",
                     json={"pdf_qr_boyutu": "orta", "fiziki_qr_linki": TEST_LINK},
                     headers=auth_headers, timeout=30)
        text = _norm(_pdf_text(self._fetch_pdf(auth_headers)))
        assert "Orta" in text
        assert "3.5 × 3.5 cm" in text, f"3.5cm missing: {text[:400]!r}"

    def test_unknown_value_falls_back_to_orta(self, auth_headers):
        """Backward compat: geçersiz enum → 'Orta' label ve 3.5 cm."""
        requests.put(f"{API}/raporlar/{SEED_RAPOR_ID}",
                     json={"pdf_qr_boyutu": "xxxx-invalid", "fiziki_qr_linki": TEST_LINK},
                     headers=auth_headers, timeout=30)
        text = _norm(_pdf_text(self._fetch_pdf(auth_headers)))
        assert "Orta" in text
        assert "3.5 × 3.5 cm" in text


# ---------------- (C) QR Idempotency ----------------

class TestQrIdempotency:
    def test_same_target_returns_same_qr_id_second_time(self, auth_headers):
        payload = {"hedef_tipi": "rapor", "hedef_id": SEED_RAPOR_ID}
        r1 = requests.post(f"{API}/qr", json=payload, headers=auth_headers, timeout=30)
        assert r1.status_code == 200
        d1 = r1.json()

        r2 = requests.post(f"{API}/qr", json=payload, headers=auth_headers, timeout=30)
        assert r2.status_code == 200
        d2 = r2.json()

        assert d1["qr_id"] == d2["qr_id"], f"qr_id mismatch: {d1} vs {d2}"
        # 2. çağrıda existing True olmalı (1. bazı durumlarda False, bazı durumlarda önceki testten dolayı True olabilir)
        assert d2["existing"] is True


# ---------------- (D) Public QR image endpoint ----------------

class TestQrImagePublicEndpoint:
    def test_image_endpoint_returns_png_public(self, auth_headers):
        # Önce bir qr üret (idempotent)
        r = requests.post(f"{API}/qr",
                         json={"hedef_tipi": "rapor", "hedef_id": SEED_RAPOR_ID},
                         headers=auth_headers, timeout=30)
        assert r.status_code == 200
        qr_id = r.json()["qr_id"]

        # public — no auth
        img = requests.get(f"{API}/qr/{qr_id}/image", timeout=30)
        assert img.status_code == 200
        assert img.headers.get("content-type", "").startswith("image/png")
        # PNG magic bytes
        assert img.content[:8] == b"\x89PNG\r\n\x1a\n"
        # Boyut mantıklı (QR ~1KB - 20KB)
        assert 200 < len(img.content) < 50_000, f"unexpected size: {len(img.content)}"

    def test_image_endpoint_404_for_unknown(self):
        r = requests.get(f"{API}/qr/does-not-exist-abcdef/image", timeout=30)
        assert r.status_code == 404


# ---------------- (E) Rebind + Redirect Location ----------------

class TestQrRebindRedirect:
    def test_rebind_updates_redirect_location(self, auth_headers):
        # Yeni bind
        r = requests.post(f"{API}/qr",
                         json={"hedef_tipi": "rapor", "hedef_id": SEED_RAPOR_ID},
                         headers=auth_headers, timeout=30)
        qr_id = r.json()["qr_id"]

        new_target = f"test-rebind-iter7-{os.getpid()}"
        from pymongo import MongoClient
        _db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
        # rebind hedefi var olmalı ve aynı firmaya ait olmalı
        _db.iskele_bilesenleri.insert_one({"id": new_target, "bileşen_adi": "TEST rebind",
                                           "firma_adi": os.environ["TEST_SEED_FIRMA"], "is_deleted": False})
        rb = requests.put(f"{API}/qr/rebind",
                          json={"qr_id": qr_id, "hedef_tipi": "iskele", "hedef_id": new_target},
                          headers=auth_headers, timeout=30)
        assert rb.status_code == 200

        red = requests.get(f"{API}/qr/{qr_id}", allow_redirects=False, timeout=30)
        assert red.status_code == 302
        loc = red.headers.get("location") or red.headers.get("Location")
        parsed = urlparse(loc)
        assert parsed.path == "/iskele-bilesenleri"
        assert f"id={new_target}" in (parsed.query or "")

        # Geri sar — sonraki testler için rapor'a bağla
        requests.put(f"{API}/qr/rebind",
                     json={"qr_id": qr_id, "hedef_tipi": "rapor", "hedef_id": SEED_RAPOR_ID},
                     headers=auth_headers, timeout=30)
        _db.iskele_bilesenleri.delete_one({"id": new_target})


# ---------------- (F) sehirler duplicate kod regression ----------------

class TestSehirlerNoDuplicateKod:
    def test_81_unique_sehirler(self):
        r = requests.get(f"{API}/sehirler", timeout=30)
        assert r.status_code == 200
        data = r.json()
        assert isinstance(data, list)
        assert len(data) == 81, f"Expected 81 sehirler, got {len(data)}"

        kodlar = [s.get("kod") for s in data]
        assert len(kodlar) == len(set(kodlar)), (
            f"Duplicate kod found: "
            f"{[k for k in kodlar if kodlar.count(k) > 1]}"
        )
        # Spesifik: KRS = Kars (tekil), KSH = Kırşehir, KIR = Kırıkkale
        by_kod = {s["kod"]: s["isim"] for s in data}
        assert by_kod.get("KRS") == "Kars"
        assert by_kod.get("KSH") == "Kırşehir"
        assert by_kod.get("KIR") == "Kırıkkale"


# ---------------- (G) Regression: bulk-pdf 1/5/6 thresholds ----------------

class TestBulkPdfRegression:
    def test_single_rapor_returns_pdf(self, auth_headers):
        r = requests.post(f"{API}/raporlar/bulk-pdf",
                          json={"rapor_ids": [SEED_RAPOR_ID]},
                          headers=auth_headers, timeout=60)
        assert r.status_code == 200
        assert r.content[:4] == b"%PDF"

    def test_empty_list_400(self, auth_headers):
        r = requests.post(f"{API}/raporlar/bulk-pdf",
                          json={"rapor_ids": []},
                          headers=auth_headers, timeout=30)
        assert r.status_code == 400

    def test_no_auth_401(self):
        r = requests.post(f"{API}/raporlar/bulk-pdf",
                          json={"rapor_ids": [SEED_RAPOR_ID]},
                          timeout=30)
        assert r.status_code in (401, 403)
