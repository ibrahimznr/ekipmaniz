"""
Muayene kriteri şablonları — routers/muayene_kriterleri.py

Yönetim yalnız platform admin (anonim 401, firma kullanıcısı 403); `/bul` giriş yapmış herkese açık;
ekipman türü şablonu yoksa kategorinin genel şablonu döner; kayıt kategori+tür başına tektir.
Test verisi: yalnızca @example.com; şifreler çalışma anında üretilir; geçici kullanıcılar.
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
P = f"{API}/muayene-kriter-sablonlari"
RUN = uuid.uuid4().hex[:8]
KAT = f"TEST_KAT_{RUN}"
_db = MongoClient(os.environ.get("MONGO_URL", "mongodb://localhost:27017"))[os.environ.get("DB_NAME", "test_database")]


def _kullanici(anahtar, role, firma, ids):
    pw = secrets.token_urlsafe(18)
    uid = str(uuid.uuid4())
    email = f"test-mks-{anahtar}-{RUN}@example.com"
    _db.users.insert_one({"id": uid, "username": f"mks-{anahtar}-{RUN}", "email": email, "password": _pwd.hash(pw),
                          "role": role, "firma_adi": firma, "email_verified": True, "is_approved": True,
                          "permissions": {"rapor_view": True, "rapor_create": True},
                          "created_at": datetime.now(timezone.utc).isoformat()})
    ids.append(uid)
    r = requests.post(f"{API}/auth/login", json={"email": email, "password": pw}, timeout=30)
    assert r.status_code == 200, r.text[:200]
    s = requests.Session()
    s.headers["Authorization"] = f"Bearer {r.json()['access_token']}"
    return s


@pytest.fixture(scope="module")
def env():
    ids = []
    yield {"admin": _kullanici("admin", "admin", None, ids), "uye": _kullanici("uye", "inspector", f"TEST_MKS_{RUN}", ids)}
    _db.muayene_kriter_sablonlari.delete_many({"kategori": KAT})
    _db.users.delete_many({"id": {"$in": ids}})
    _db.user_sessions.delete_many({"user_id": {"$in": ids}})


def _ok(r, what):
    assert r.status_code == 200, f"{what}: {r.status_code} {r.text[:300]}"
    return r.json()


def test_muayene_kriter_sablonlari(env):
    admin, uye, anon = env["admin"], env["uye"], requests.Session()
    govde = {"kategori": KAT, "alt_kategori": "Yük asansörleri", "kriterler": [" Halat  kontrolü ", "Fren", "fren", ""]}

    assert anon.put(P, json=govde).status_code == 401
    assert uye.put(P, json=govde).status_code == 403
    assert uye.get(P).status_code == 403
    assert admin.put(P, json={**govde, "kriterler": [" "]}).status_code == 422

    s = _ok(admin.put(P, json=govde), "oluştur")
    assert s["kriterler"] == ["Halat kontrolü", "Fren"]                 # boşluk/mükerrer temizlenir
    genel = _ok(admin.put(P, json={"kategori": KAT, "alt_kategori": "", "kriterler": ["Genel kriter"]}), "genel")
    assert genel["alt_kategori"] is None
    s2 = _ok(admin.put(P, json={**govde, "kriterler": ["Yeni kriter"]}), "güncelle")
    assert s2["id"] == s["id"] and s2["kriterler"] == ["Yeni kriter"]    # aynı kategori+tür tek kayıt
    assert len([x for x in _ok(admin.get(P), "liste") if x["kategori"] == KAT]) == 2

    # Ekipman formu: tür şablonu → yoksa kategori geneli → yoksa null
    assert _ok(uye.get(f"{P}/bul", params={"kategori": KAT, "alt_kategori": "Yük asansörleri"}), "bul")["sablon"]["id"] == s["id"]
    assert _ok(uye.get(f"{P}/bul", params={"kategori": KAT, "alt_kategori": "Başka tür"}), "bul2")["sablon"]["id"] == genel["id"]
    assert _ok(uye.get(f"{P}/bul", params={"kategori": KAT}), "bul3")["sablon"]["id"] == genel["id"]
    assert _ok(uye.get(f"{P}/bul", params={"kategori": f"YOK_{RUN}"}), "bul4")["sablon"] is None
    assert anon.get(f"{P}/bul", params={"kategori": KAT}).status_code == 401

    assert uye.delete(f"{P}/{s['id']}").status_code == 403
    assert _ok(admin.delete(f"{P}/{s['id']}"), "sil")["silindi"] is True
    assert admin.delete(f"{P}/{s['id']}").status_code == 404
