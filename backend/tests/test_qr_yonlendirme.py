"""
QR Yönlendirme (Redirect) - Backend Tests (Faz 1)

Kapsam:
- POST /api/qr (auth): yeni qr_id + bridge_path üretimi
- GET  /api/qr/{qr_id}/info (public): binding JSON döner
- GET  /api/qr/{qr_id} (public): 302 redirect + Location header
- PUT  /api/qr/rebind (auth): mevcut qr_id'yi yeni hedefe bağlar
- Validation: geçersiz hedef_tipi → 400, bulunamayan qr_id → 404, auth yoksa → 401/403
- Rapor: fiziki_qr_linki PUT ile kayıt + GET/public/{id} JSON'da döner
- Regression: /api/raporlar/public/{id}/qr → 200 image/png

Playbook:
- Redirect testlerinde curl -L kullanmıyoruz. requests ile allow_redirects=False + Location header doğrulaması.
"""

from _creds import TEST_ADMIN_EMAIL, TEST_ADMIN_PASSWORD
import os
import pytest
import requests
from urllib.parse import urlparse

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL")
if BASE_URL is None:
    # fallback to frontend/.env when running locally
    try:
        with open("/app/frontend/.env", "r") as f:
            for line in f:
                if line.startswith("REACT_APP_BACKEND_URL="):
                    BASE_URL = line.split("=", 1)[1].strip()
                    break
    except Exception:
        pass
BASE_URL = (BASE_URL or "").rstrip("/")
API = f"{BASE_URL}/api"

ADMIN_EMAIL = TEST_ADMIN_EMAIL
ADMIN_PASS = TEST_ADMIN_PASSWORD

RAPOR_ID = os.environ["TEST_SEED_RAPOR_ID"]  # conftest seed


# ---------- Fixtures ----------

@pytest.fixture(scope="session")
def token():
    r = requests.post(
        f"{API}/auth/login",
        json={"email": ADMIN_EMAIL, "password": ADMIN_PASS},
        timeout=30,
    )
    if r.status_code != 200:
        pytest.skip(f"Login failed: {r.status_code} {r.text}")
    return r.json()["access_token"] if "access_token" in r.json() else r.json().get("token")


@pytest.fixture(scope="session")
def auth_headers(token):
    return {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}


@pytest.fixture(scope="session")
def created_qr(auth_headers):
    """Bir kez oluştur, birkaç test paylaşsın."""
    r = requests.post(
        f"{API}/qr",
        json={"hedef_tipi": "rapor", "hedef_id": RAPOR_ID},
        headers=auth_headers,
        timeout=30,
    )
    assert r.status_code == 200, f"Create QR failed: {r.status_code} {r.text}"
    data = r.json()
    assert "qr_id" in data
    assert data["hedef_tipi"] == "rapor"
    assert data["hedef_id"] == RAPOR_ID
    assert data["bridge_path"] == f"/api/qr/{data['qr_id']}"
    return data


# ---------- 1) POST /api/qr ----------

class TestCreateQrBinding:
    def test_create_qr_rapor_ok(self, created_qr):
        assert isinstance(created_qr["qr_id"], str)
        assert len(created_qr["qr_id"]) >= 8

    def test_create_qr_requires_auth(self):
        r = requests.post(
            f"{API}/qr",
            json={"hedef_tipi": "rapor", "hedef_id": RAPOR_ID},
            timeout=30,
        )
        assert r.status_code in (401, 403), f"Expected 401/403, got {r.status_code}"

    def test_create_qr_invalid_hedef_tipi(self, auth_headers):
        r = requests.post(
            f"{API}/qr",
            json={"hedef_tipi": "invalid_tipi_zzz", "hedef_id": "x"},
            headers=auth_headers,
            timeout=30,
        )
        assert r.status_code == 400
        assert "Geçersiz hedef_tipi" in r.text or "invalid" in r.text.lower()


# ---------- 2) GET /api/qr/{qr_id}/info ----------

class TestQrInfo:
    def test_info_requires_auth(self, created_qr, auth_headers):
        # QR info artık giriş ister ve hedef kaydın firmasına göre scope'lanır
        assert requests.get(f"{API}/qr/{created_qr['qr_id']}/info", timeout=30).status_code == 401
        r = requests.get(f"{API}/qr/{created_qr['qr_id']}/info", headers=auth_headers, timeout=30)
        assert r.status_code == 200
        data = r.json()
        assert data["qr_id"] == created_qr["qr_id"]
        assert data["hedef_tipi"] == "rapor"
        assert data["hedef_id"] == RAPOR_ID
        assert "created_at" in data
        # _id mongodb alanı sızmamalı
        assert "_id" not in data

    def test_info_404(self, auth_headers):
        r = requests.get(f"{API}/qr/does-not-exist-zzz/info", headers=auth_headers, timeout=30)
        assert r.status_code == 404


# ---------- 3) GET /api/qr/{qr_id} (redirect) ----------

class TestQrRedirect:
    def test_redirect_302_rapor(self, created_qr):
        r = requests.get(
            f"{API}/qr/{created_qr['qr_id']}",
            allow_redirects=False,
            timeout=30,
        )
        assert r.status_code == 302, f"Expected 302, got {r.status_code}: {r.text[:200]}"
        loc = r.headers.get("location") or r.headers.get("Location")
        assert loc, "Location header missing"
        parsed = urlparse(loc)
        expected_host = urlparse(BASE_URL).netloc
        assert parsed.netloc == expected_host, f"Redirect host mismatch: {loc} vs {expected_host}"
        assert parsed.path == f"/rapor/{RAPOR_ID}", f"Expected /rapor/{RAPOR_ID}, got {parsed.path}"

    def test_redirect_404(self):
        r = requests.get(f"{API}/qr/nope-nope-nope", allow_redirects=False, timeout=30)
        assert r.status_code == 404


# ---------- 4) PUT /api/qr/rebind ----------

def _gecici_iskele(hedef_id):
    """Rebind hedefi artık var olmalı ve kullanıcının firmasına ait olmalı → geçici iskele kaydı."""
    from pymongo import MongoClient
    db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
    db.iskele_bilesenleri.insert_one({"id": hedef_id, "bileşen_adi": "TEST rebind", "firma_adi": os.environ["TEST_SEED_FIRMA"],
                                      "is_deleted": False})
    return lambda: db.iskele_bilesenleri.delete_one({"id": hedef_id})


class TestQrRebind:
    def test_rebind_updates_target(self, auth_headers, created_qr):
        new_hedef_id = f"test-rebind-target-{os.getpid()}"
        temizle = _gecici_iskele(new_hedef_id)
        r = requests.put(
            f"{API}/qr/rebind",
            json={"qr_id": created_qr["qr_id"], "hedef_tipi": "iskele", "hedef_id": new_hedef_id},
            headers=auth_headers,
            timeout=30,
        )
        assert r.status_code == 200, f"Rebind failed: {r.status_code} {r.text}"
        # info güncellenmiş mi?
        info = requests.get(f"{API}/qr/{created_qr['qr_id']}/info", headers=auth_headers, timeout=30).json()
        assert info["hedef_tipi"] == "iskele"
        assert info["hedef_id"] == new_hedef_id

        # redirect yeni hedefe mi gidiyor?
        red = requests.get(f"{API}/qr/{created_qr['qr_id']}", allow_redirects=False, timeout=30)
        assert red.status_code == 302
        loc = red.headers.get("location") or red.headers.get("Location")
        parsed = urlparse(loc)
        # iskele mapping: /iskele-bilesenleri?id=<id>
        assert parsed.path == "/iskele-bilesenleri"
        assert f"id={new_hedef_id}" in (parsed.query or "")

        # Geri sar (sonraki testler için)
        requests.put(
            f"{API}/qr/rebind",
            json={"qr_id": created_qr["qr_id"], "hedef_tipi": "rapor", "hedef_id": RAPOR_ID},
            headers=auth_headers,
            timeout=30,
        )
        temizle()

    def test_rebind_requires_auth(self, created_qr):
        r = requests.put(
            f"{API}/qr/rebind",
            json={"qr_id": created_qr["qr_id"], "hedef_tipi": "rapor", "hedef_id": RAPOR_ID},
            timeout=30,
        )
        assert r.status_code in (401, 403)

    def test_rebind_invalid_hedef_tipi(self, auth_headers, created_qr):
        r = requests.put(
            f"{API}/qr/rebind",
            json={"qr_id": created_qr["qr_id"], "hedef_tipi": "xyz-not-allowed", "hedef_id": "abc"},
            headers=auth_headers,
            timeout=30,
        )
        assert r.status_code == 400

    def test_rebind_qr_not_found(self, auth_headers):
        r = requests.put(
            f"{API}/qr/rebind",
            json={"qr_id": "nonexistent-qr-999", "hedef_tipi": "rapor", "hedef_id": RAPOR_ID},
            headers=auth_headers,
            timeout=30,
        )
        assert r.status_code == 404


# ---------- 5) Rapor fiziki_qr_linki ----------

class TestRaporFizikiQrLinki:
    TEST_LINK = "https://example.com/test-fiziki-qr-link-abc"

    def test_put_and_get_returns_fiziki_qr_linki(self, auth_headers):
        # Rapor'a fiziki_qr_linki set et
        r = requests.put(
            f"{API}/raporlar/{RAPOR_ID}",
            json={"fiziki_qr_linki": self.TEST_LINK},
            headers=auth_headers,
            timeout=30,
        )
        assert r.status_code == 200, f"PUT rapor failed: {r.status_code} {r.text}"

        # GET auth: alan dönüyor mu?
        g = requests.get(f"{API}/raporlar/{RAPOR_ID}", headers=auth_headers, timeout=30)
        assert g.status_code == 200
        assert g.json().get("fiziki_qr_linki") == self.TEST_LINK

        # Public GET: 2026-12-07 itibarıyla yalnızca doğrulama alanları döner (fiziki_qr_linki dahil değil)
        p = requests.get(f"{API}/raporlar/public/{RAPOR_ID}", timeout=30)
        assert p.status_code == 200
        assert "fiziki_qr_linki" not in p.json()["rapor"]

    def test_clear_fiziki_qr_linki(self, auth_headers):
        # Temizle (empty string kabul edilmeli — Optional[str])
        r = requests.put(
            f"{API}/raporlar/{RAPOR_ID}",
            json={"fiziki_qr_linki": ""},
            headers=auth_headers,
            timeout=30,
        )
        assert r.status_code == 200


# ---------- 6) Regression: mevcut /public/{id}/qr endpoint ----------

class TestRaporQrPngRegression:
    def test_public_qr_png_still_works(self):
        r = requests.get(f"{API}/raporlar/public/{RAPOR_ID}/qr", timeout=30)
        assert r.status_code == 200
        assert r.headers.get("content-type", "").startswith("image/png")
        # PNG magic bytes
        assert r.content[:8] == b"\x89PNG\r\n\x1a\n"
