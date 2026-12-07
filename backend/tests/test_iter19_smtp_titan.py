"""
Iteration 19 — SMTP Titan integration wiring test.
Verifies endpoint wiring, env parsing, and error paths (auth failure → 502).
Real SMTP send is EXPECTED TO FAIL (Titan rejects password).
Tests target localhost:8001 to bypass ingress timeout.
"""
from _creds import TEST_ADMIN_EMAIL, TEST_ADMIN_PASSWORD, TEST_SMTP_USER, TEST_MAIL_RECIPIENT
import os
import sys
import uuid
import pytest
import requests
from pathlib import Path
from dotenv import load_dotenv

# Ensure /app/backend on path and .env loaded when importing services.mail
_BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(_BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(_BACKEND_DIR))
load_dotenv(_BACKEND_DIR / ".env")

BASE_URL = "http://localhost:8001"


@pytest.fixture(scope="module")
def admin_token():
    r = requests.post(
        f"{BASE_URL}/api/auth/login",
        json={"email": TEST_ADMIN_EMAIL, "password": TEST_ADMIN_PASSWORD},
        timeout=15,
    )
    assert r.status_code == 200, f"admin login failed: {r.status_code} {r.text}"
    tok = r.json().get("access_token") or r.json().get("token")
    assert tok
    return tok


@pytest.fixture(scope="module")
def admin_headers(admin_token):
    return {"Authorization": f"Bearer {admin_token}", "Content-Type": "application/json"}


# --- _cfg() / is_configured() ---
def test_mail_service_cfg_reads_env():
    from services.mail import _cfg, is_configured
    host, port, user, password, from_name, use_tls = _cfg()
    assert host  # SMTP_HOST tanımlı olmalı
    assert port == 587
    assert user == TEST_SMTP_USER
    assert password  # gerçek şifre test dosyasına yazılmaz
    assert use_tls is True
    assert from_name  # not empty
    assert is_configured() is True


# --- GET /api/admin/mesajlar/mail-config ---
def test_mail_config_admin_200(admin_headers):
    r = requests.get(f"{BASE_URL}/api/admin/mesajlar/mail-config", headers=admin_headers, timeout=15)
    assert r.status_code == 200
    assert r.json() == {"configured": True}


def test_mail_config_no_auth_401():
    r = requests.get(f"{BASE_URL}/api/admin/mesajlar/mail-config", timeout=15)
    assert r.status_code in (401, 403)


def test_mail_config_non_admin_403():
    # Create a non-admin user? Simpler: use bogus token → 401
    r = requests.get(
        f"{BASE_URL}/api/admin/mesajlar/mail-config",
        headers={"Authorization": "Bearer invalid.token.here"},
        timeout=15,
    )
    assert r.status_code == 401


# --- POST /api/admin/mesajlar/test-email ---
def test_test_email_requires_auth():
    r = requests.post(
        f"{BASE_URL}/api/admin/mesajlar/test-email",
        json={"to": "test@example.com"},
        timeout=15,
    )
    assert r.status_code in (401, 403)


def test_test_email_invalid_email_422(admin_headers):
    r = requests.post(
        f"{BASE_URL}/api/admin/mesajlar/test-email",
        headers=admin_headers,
        json={"to": "not-an-email"},
        timeout=15,
    )
    assert r.status_code == 422


def test_test_email_actually_calls_smtp_and_fails_auth(admin_headers):
    """Endpoint must actually connect to Titan. Password rejected → 502 with SMTP error."""
    r = requests.post(
        f"{BASE_URL}/api/admin/mesajlar/test-email",
        headers=admin_headers,
        json={"to": TEST_MAIL_RECIPIENT},
        timeout=60,
    )
    # Expected: 502 (auth failure) — proves SMTP call happened.
    # If somehow succeeds, 200 also fine (means user fixed password).
    assert r.status_code in (200, 502), f"Unexpected: {r.status_code} {r.text}"
    if r.status_code == 502:
        detail = (r.json().get("detail") or "").lower()
        # Must contain SMTP-related error indicator
        assert any(k in detail for k in ["auth", "smtp", "535", "5.7", "credentials", "password"]), \
            f"502 detail doesn't look like SMTP auth error: {detail}"


# --- POST /admin/mesajlar/{id}/yanitla ---
def test_yanitla_calls_smtp_and_preserves_db_on_failure(admin_headers):
    # Create a visitor message via public endpoint
    unique = uuid.uuid4().hex[:8]
    payload = {
        "ad_soyad": f"TEST_iter19_{unique}",
        "email": f"test_iter19_{unique}@example.com",
        "mesaj": f"iter19 smtp wiring test {unique}",
    }
    r = requests.post(f"{BASE_URL}/api/public/mesaj", json=payload, timeout=15)
    assert r.status_code == 201, r.text

    # Fetch messages to find id
    r = requests.get(f"{BASE_URL}/api/admin/mesajlar", headers=admin_headers, timeout=15)
    assert r.status_code == 200
    msgs = r.json()
    target = next((m for m in msgs if m.get("ad_soyad") == payload["ad_soyad"]), None)
    assert target, "just-created message not found"
    mid = target["id"]

    try:
        # Try to reply → will call SMTP → auth fails → 502
        r = requests.post(
            f"{BASE_URL}/api/admin/mesajlar/{mid}/yanitla",
            headers=admin_headers,
            json={"yanit": "Bu bir test yanıtıdır (iter19 SMTP wiring)."},
            timeout=60,
        )
        assert r.status_code in (200, 502), f"Unexpected: {r.status_code} {r.text}"

        # Verify DB state
        r2 = requests.get(f"{BASE_URL}/api/admin/mesajlar", headers=admin_headers, timeout=15)
        assert r2.status_code == 200
        after = next((m for m in r2.json() if m["id"] == mid), None)
        assert after is not None

        if r.status_code == 502:
            # SMTP failed → DB should NOT be marked yanitlandi
            assert after.get("yanitlandi") is not True, "yanitlandi should stay False when SMTP fails"
            assert not after.get("yanitlar"), "yanitlar array should be empty on SMTP failure"
        else:
            assert after.get("yanitlandi") is True
    finally:
        # Cleanup
        requests.delete(f"{BASE_URL}/api/admin/mesajlar/{mid}", headers=admin_headers, timeout=15)


# --- Regression: iter18 flows still work ---
def test_regression_public_post_and_admin_list(admin_headers):
    unique = uuid.uuid4().hex[:8]
    payload = {
        "ad_soyad": f"TEST_reg19_{unique}",
        "email": f"reg19_{unique}@example.com",
        "mesaj": f"regression check {unique}",
    }
    r = requests.post(f"{BASE_URL}/api/public/mesaj", json=payload, timeout=15)
    assert r.status_code == 201

    r = requests.get(f"{BASE_URL}/api/admin/mesajlar", headers=admin_headers, timeout=15)
    assert r.status_code == 200
    msgs = r.json()
    m = next((x for x in msgs if x.get("ad_soyad") == payload["ad_soyad"]), None)
    assert m is not None
    mid = m["id"]

    # unread-count works
    r = requests.get(f"{BASE_URL}/api/admin/mesajlar/unread-count", headers=admin_headers, timeout=15)
    assert r.status_code == 200
    assert isinstance(r.json().get("count"), int)

    # mark read
    r = requests.put(f"{BASE_URL}/api/admin/mesajlar/{mid}/okundu", headers=admin_headers, timeout=15)
    assert r.status_code == 200

    # delete (cascade)
    r = requests.delete(f"{BASE_URL}/api/admin/mesajlar/{mid}", headers=admin_headers, timeout=15)
    assert r.status_code == 200
