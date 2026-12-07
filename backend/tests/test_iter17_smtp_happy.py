"""Iteration 17 — SMTP configured happy-path (aiosmtpd fake on 127.0.0.1:2525)."""
from _creds import TEST_ADMIN_EMAIL, TEST_ADMIN_PASSWORD, TEST_SMTP_USER
import os
import time
import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "").rstrip("/")
assert BASE_URL

ADMIN_EMAIL = TEST_ADMIN_EMAIL
ADMIN_PASSWORD = TEST_ADMIN_PASSWORD
SMTP_LOG = "/tmp/smtp_received.log"


@pytest.fixture(scope="module")
def admin_headers():
    r = requests.post(f"{BASE_URL}/api/auth/login",
                      json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD}, timeout=15)
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}", "Content-Type": "application/json"}


def test_mail_config_now_configured(admin_headers):
    r = requests.get(f"{BASE_URL}/api/admin/mesajlar/mail-config", headers=admin_headers, timeout=10)
    assert r.status_code == 200
    assert r.json()["configured"] is True, "SMTP env değişkenleri configured=true dönmeliydi"


def test_reply_happy_path(admin_headers):
    # 1) Ziyaretçi mesajı üret (public endpoint rate limitli — retry ile)
    payload = {
        "ad_soyad": "TEST HappyPath",
        "email": "happypath@example.com",
        "mesaj": "TEST happy path reply flow",
    }
    for _ in range(3):
        cr = requests.post(f"{BASE_URL}/api/public/mesaj", json=payload, timeout=15)
        if cr.status_code == 201:
            break
        time.sleep(1)
    else:
        pytest.skip(f"public/mesaj başarısız: {cr.status_code} {cr.text}")

    # 2) Mesajı listeden bul
    lst = requests.get(f"{BASE_URL}/api/admin/mesajlar", headers=admin_headers, timeout=15).json()
    mid = next((m["id"] for m in lst if m.get("email") == payload["email"] and m.get("mesaj") == payload["mesaj"]), None)
    assert mid

    # Log'u temizle (öncekileri saymayalım)
    if os.path.exists(SMTP_LOG):
        os.remove(SMTP_LOG)

    try:
        # 3) Yanıtla
        rr = requests.post(
            f"{BASE_URL}/api/admin/mesajlar/{mid}/yanitla",
            json={"yanit": "Merhaba, mesajınız için teşekkürler. Bu bir TEST yanıtıdır."},
            headers=admin_headers, timeout=20,
        )
        assert rr.status_code == 200, f"Expected 200, got {rr.status_code}: {rr.text}"
        body = rr.json()
        assert body.get("ok") is True
        assert "sent_at" in body

        # 4) DB doğrulaması
        lst2 = requests.get(f"{BASE_URL}/api/admin/mesajlar", headers=admin_headers, timeout=15).json()
        m2 = next((x for x in lst2 if x["id"] == mid), None)
        assert m2 is not None
        assert m2.get("yanitlandi") is True
        assert m2.get("okundu") is True
        yanitlar = m2.get("yanitlar") or []
        assert len(yanitlar) == 1
        entry = yanitlar[0]
        assert entry.get("yanit_metni", "").startswith("Merhaba")
        assert entry.get("gonderen_username")
        assert entry.get("sent_at")

        # 5) SMTP log doğrulaması — mail alındı mı?
        time.sleep(0.5)
        assert os.path.exists(SMTP_LOG), "Fake SMTP mail almadı"
        with open(SMTP_LOG, "r", encoding="utf-8") as f:
            content = f.read()
        assert "happypath@example.com" in content, f"To: happypath@example.com yok\n{content[:500]}"
        assert TEST_SMTP_USER in content or f"From: {TEST_SMTP_USER}" in content
    finally:
        # cleanup
        requests.delete(f"{BASE_URL}/api/admin/mesajlar/{mid}", headers=admin_headers, timeout=15)
