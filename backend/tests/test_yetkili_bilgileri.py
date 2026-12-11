"""
Periyodik kontrol yetkilisi bilgileri (services/yetkili.py).

Rolde `yetkili_bilgisi_zorunlu` → admin kullanıcıya rolü verirken bilgileri girebilir; girmezse kullanıcı
bilgileri girene kadar yalnızca kapıda açık uçları kullanabilir (403 YETKILI_BILGI_GEREKLI).
Test verisi: yalnızca @example.com; şifreler çalışma anında üretilir; geçici admin kullanılır.
"""
from __future__ import annotations

import os
import secrets
import sys
import uuid
from datetime import datetime, timezone

import pytest
import requests
from pymongo import MongoClient

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _helpers import _pwd  # noqa: E402

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "http://localhost:8001").rstrip("/")
API = f"{BASE_URL}/api"
RUN = uuid.uuid4().hex[:8]
FA = f"TEST_YB_{RUN}"
_db = MongoClient(os.environ.get("MONGO_URL", "mongodb://localhost:27017"))[os.environ.get("DB_NAME", "test_database")]
BILGI = {"oda_sicil_no": "12345", "brans": "Makine Mühendisi", "diploma_tarihi": "2010-06-30",
         "diploma_no": "D-998", "bakanlik_kayit_no": "K-1234"}


def _ok(r, what):
    assert r.status_code in (200, 201), f"{what}: {r.status_code} {r.text[:300]}"
    return r.json()


def _giris(email, pw):
    r = requests.post(f"{API}/auth/login", json={"email": email, "password": pw}, timeout=30)
    assert r.status_code == 200, r.text[:200]
    s = requests.Session()
    s.headers["Authorization"] = f"Bearer {r.json()['access_token']}"
    return s, r.json()["user"]


@pytest.fixture(scope="module")
def env():
    pw = secrets.token_urlsafe(18)
    admin_id = str(uuid.uuid4())
    _db.users.insert_one({"id": admin_id, "username": f"yb-admin-{RUN}", "email": f"test-yb-admin-{RUN}@example.com",
                          "password": _pwd.hash(pw), "role": "admin", "email_verified": True, "is_approved": True,
                          "permissions": {}, "created_at": datetime.now(timezone.utc).isoformat()})
    admin, _ = _giris(f"test-yb-admin-{RUN}@example.com", pw)
    rol = _ok(admin.post(f"{API}/roller", json={"ad": f"Periyodik Test Yetkilisi {RUN}", "yetkili_bilgisi_zorunlu": True,
                                                  "permissions": {"periyodik_view": True}}), "rol")
    yield {"admin": admin, "rol": rol}
    ids = [u["id"] for u in _db.users.find({"email": {"$regex": f"^test-yb-.*-{RUN}@example.com$"}}, {"id": 1})]
    _db.notifications.delete_many({"recipient_id": {"$in": ids}})
    _db.user_sessions.delete_many({"user_id": {"$in": ids}})
    _db.users.delete_many({"id": {"$in": ids}})
    _db.roller.delete_one({"id": rol["id"]})
    _db.audit_logs.delete_many({"user_id": admin_id}) if "audit_logs" in _db.list_collection_names() else None


def _kullanici_olustur(env, anahtar, **ek):
    pw = secrets.token_urlsafe(18)
    email = f"test-yb-{anahtar}-{RUN}@example.com"
    u = _ok(env["admin"].post(f"{API}/users", json={
        "username": f"yb-{anahtar}-{RUN}", "email": email, "password": pw, "password_confirm": pw,
        "rol_id": env["rol"]["id"], "firma_adi": FA, **ek}), f"kullanıcı {anahtar}")
    return u, email, pw


def test_bilgiler_girilmeden_kapi_kapali(env):
    u, email, pw = _kullanici_olustur(env, "bos")
    assert _db.notifications.find_one({"recipient_id": u["id"], "type": "yetkili_bilgi"})
    s, user = _giris(email, pw)
    assert user["yetkili_bekleyen"] is True
    r = s.get(f"{API}/periyodik/ozet")
    assert r.status_code == 403 and r.json()["detail"] == "YETKILI_BILGI_GEREKLI"
    assert _ok(s.get(f"{API}/auth/me"), "me")["yetkili_bekleyen"] is True
    # Doğrulama: K ile başlamayan Bakanlık kayıt no, eksik alan, gelecekteki diploma tarihi
    assert s.put(f"{API}/auth/me/yetkili-bilgileri", json={**BILGI, "bakanlik_kayit_no": "12345"}).status_code == 422
    assert s.put(f"{API}/auth/me/yetkili-bilgileri", json={**BILGI, "brans": ""}).status_code == 422
    assert s.put(f"{API}/auth/me/yetkili-bilgileri", json={**BILGI, "diploma_tarihi": "2999-01-01"}).status_code == 422
    sonuc = _ok(s.put(f"{API}/auth/me/yetkili-bilgileri", json={**BILGI, "bakanlik_kayit_no": " k 1234 "}), "kaydet")
    assert sonuc["yetkili_bekleyen"] is False and sonuc["yetkili_bilgileri"]["bakanlik_kayit_no"] == "K1234"
    assert s.get(f"{API}/periyodik/ozet").status_code == 200
    assert not _db.notifications.find_one({"recipient_id": u["id"], "type": "yetkili_bilgi", "is_read": False})


def test_admin_bilgileri_girer(env):
    # Kısmi bilgi kabul edilmez
    pw = secrets.token_urlsafe(18)
    r = env["admin"].post(f"{API}/users", json={
        "username": f"yb-kismi-{RUN}", "email": f"test-yb-kismi-{RUN}@example.com", "password": pw, "password_confirm": pw,
        "rol_id": env["rol"]["id"], "firma_adi": FA, "yetkili_bilgileri": {"oda_sicil_no": "1"}})
    assert r.status_code == 422
    u, email, pw = _kullanici_olustur(env, "tam", yetkili_bilgileri=BILGI)
    assert u["yetkili_bekleyen"] is False and u["yetkili_bilgileri"]["oda_sicil_no"] == "12345"
    s, user = _giris(email, pw)
    assert user["yetkili_bekleyen"] is False and s.get(f"{API}/periyodik/ozet").status_code == 200
    # Rolün işareti kaldırılıp yeniden konunca bilgisi eksik kullanıcılar etkilenir, tam olanlar etkilenmez
    eksik, e_email, e_pw = _kullanici_olustur(env, "sonra")
    rol = env["rol"]
    govde = {"ad": rol["ad"], "permissions": rol["permissions"]}
    _ok(env["admin"].put(f"{API}/roller/{rol['id']}", json={**govde, "yetkili_bilgisi_zorunlu": False}), "işaret kaldır")
    assert _db.users.find_one({"id": eksik["id"]})["yetkili_bekleyen"] is False
    _ok(env["admin"].put(f"{API}/roller/{rol['id']}", json={**govde, "yetkili_bilgisi_zorunlu": True}), "işaret koy")
    assert _db.users.find_one({"id": eksik["id"]})["yetkili_bekleyen"] is True
    assert _db.users.find_one({"id": u["id"]})["yetkili_bekleyen"] is False
    # Admin sonradan bilgileri girince kapı açılır
    _ok(env["admin"].put(f"{API}/users/{eksik['id']}", json={"yetkili_bilgileri": BILGI}), "admin günceller")
    assert _db.users.find_one({"id": eksik["id"]})["yetkili_bekleyen"] is False
