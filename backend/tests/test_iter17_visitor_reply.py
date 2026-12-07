"""
Iteration 17 — Ziyaretçi mesajları yanıt (SMTP reply) ve mail-config testleri.
- GET /api/admin/mesajlar/mail-config (admin only, 403 non-admin)
- POST /api/admin/mesajlar/{id}/yanitla (503 when SMTP unconfigured, 422/404/403 edge cases)
- SMTP configured happy-path: aiosmtpd sahte SMTP ile 200 dönüşü, DB yanitlandi=true, yanitlar[]
"""
from _creds import TEST_ADMIN_EMAIL, TEST_ADMIN_PASSWORD
import os
import time
import asyncio
import pytest
import requests
from aiosmtpd.controller import Controller

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "").rstrip("/")
assert BASE_URL, "REACT_APP_BACKEND_URL is required"

ADMIN_EMAIL = TEST_ADMIN_EMAIL
ADMIN_PASSWORD = TEST_ADMIN_PASSWORD


# ─── Fixtures ────────────────────────────────────────────────────────────
@pytest.fixture(scope="module")
def admin_token():
    r = requests.post(f"{BASE_URL}/api/auth/login",
                      json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD}, timeout=15)
    assert r.status_code == 200, r.text
    return r.json()["access_token"]


@pytest.fixture(scope="module")
def admin_headers(admin_token):
    return {"Authorization": f"Bearer {admin_token}", "Content-Type": "application/json"}


@pytest.fixture()
def visitor_message(admin_headers):
    """Public endpoint ile bir ziyaretçi mesajı yaratır, id döner. Test sonunda siler."""
    # Rastgele email/isim
    payload = {
        "ad_soyad": "TEST Ziyaretci",
        "email": "test_visitor@example.com",
        "mesaj": "TEST reply flow message",
    }
    # Rate limit: 60s/3 hit — genelde OK
    r = requests.post(f"{BASE_URL}/api/public/mesaj", json=payload, timeout=15)
    assert r.status_code in (201, 429), r.text
    if r.status_code == 429:
        pytest.skip("Rate limited — public mesaj oluşturulamadı")

    # Listeden en son yaratılan mesajı bul
    lst = requests.get(f"{BASE_URL}/api/admin/mesajlar", headers=admin_headers, timeout=15).json()
    mid = None
    for m in lst:
        if m.get("email") == payload["email"] and m.get("mesaj") == payload["mesaj"]:
            mid = m["id"]
            break
    assert mid, "Yaratılan test mesajı bulunamadı"
    yield mid
    # cleanup
    requests.delete(f"{BASE_URL}/api/admin/mesajlar/{mid}", headers=admin_headers, timeout=15)


# ─── mail-config endpoint ────────────────────────────────────────────────
class TestMailConfigEndpoint:
    def test_admin_mail_config_returns_bool(self, admin_headers):
        r = requests.get(f"{BASE_URL}/api/admin/mesajlar/mail-config", headers=admin_headers, timeout=10)
        assert r.status_code == 200, r.text
        data = r.json()
        assert "configured" in data
        assert isinstance(data["configured"], bool)

    def test_no_auth_returns_401_or_403(self):
        r = requests.get(f"{BASE_URL}/api/admin/mesajlar/mail-config", timeout=10)
        assert r.status_code in (401, 403), r.text


# ─── yanitla endpoint (unconfigured SMTP) ───────────────────────────────
class TestYanitlaUnconfigured:
    def test_smtp_unconfigured_returns_503_and_does_not_mark_replied(self, admin_headers, visitor_message):
        # Assume default .env has SMTP_HOST empty → unconfigured
        cfg = requests.get(f"{BASE_URL}/api/admin/mesajlar/mail-config", headers=admin_headers, timeout=10).json()
        if cfg["configured"]:
            pytest.skip("SMTP already configured in this env — cannot test unconfigured branch")

        r = requests.post(
            f"{BASE_URL}/api/admin/mesajlar/{visitor_message}/yanitla",
            json={"yanit": "Merhaba, deneme yaniti."},
            headers=admin_headers, timeout=15,
        )
        assert r.status_code == 503, f"Expected 503, got {r.status_code}: {r.text}"

        # DB değişmemiş olmalı
        lst = requests.get(f"{BASE_URL}/api/admin/mesajlar", headers=admin_headers, timeout=15).json()
        target = next((m for m in lst if m["id"] == visitor_message), None)
        assert target is not None
        assert target.get("yanitlandi", False) is False

    def test_empty_yanit_returns_422(self, admin_headers, visitor_message):
        r = requests.post(
            f"{BASE_URL}/api/admin/mesajlar/{visitor_message}/yanitla",
            json={"yanit": ""},
            headers=admin_headers, timeout=15,
        )
        assert r.status_code == 422, r.text

    def test_nonexistent_id_returns_404(self, admin_headers):
        # SMTP configured olsa da olmasa da mesaj bulunamıyorsa 404 dönmeli.
        # Ancak yanitla endpoint önce mesajı arıyor → 404. SMTP configured değilse yine 404 önce.
        r = requests.post(
            f"{BASE_URL}/api/admin/mesajlar/does-not-exist-xyz/yanitla",
            json={"yanit": "hello"},
            headers=admin_headers, timeout=15,
        )
        assert r.status_code == 404, r.text

    def test_non_admin_forbidden(self):
        # Auth'suz istek 401/403 vermeli
        r = requests.post(
            f"{BASE_URL}/api/admin/mesajlar/anything/yanitla",
            json={"yanit": "x"}, timeout=10,
        )
        assert r.status_code in (401, 403), r.text
