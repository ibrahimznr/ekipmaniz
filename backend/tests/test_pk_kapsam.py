"""
Periyodik kontrol (PK) firması kapsamı — services/permissions.py (firma_kapsami_hesapla / firma_scope)

Kullanıcının firması bir PK firmasıysa, Müşteri Portalı'nda o PK firmasına atanmış müşteri firmalarının
projelerini ve raporlarını görür; bu projelere yazdığı rapor müşterinin firmasıyla kaydedilir.
Atanmamış müşteri, başka PK firmasının kullanıcısı ve PK olmayan firma kullanıcısı görmez.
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
RUN = uuid.uuid4().hex[:8]
_db = MongoClient(os.environ.get("MONGO_URL", "mongodb://localhost:27017"))[os.environ.get("DB_NAME", "test_database")]

PK, PK2 = f"TEST_PKK_{RUN}", f"TEST_PKK2_{RUN}"          # PK firmalarının kısa adları (kullanıcı firması)
M_ATANAN, M_DIGER = f"TEST_MUS_A_{RUN}", f"TEST_MUS_B_{RUN}"


def _now():
    return datetime.now(timezone.utc).isoformat()


def _kullanici(anahtar, role, firma, ids):
    pw = secrets.token_urlsafe(18)
    uid = str(uuid.uuid4())
    email = f"test-pkk-{anahtar}-{RUN}@example.com"
    _db.users.insert_one({"id": uid, "username": f"pkk-{anahtar}-{RUN}", "email": email, "password": _pwd.hash(pw),
                          "role": role, "firma_adi": firma, "email_verified": True, "is_approved": True,
                          "permissions": {"rapor_view": True, "rapor_create": True, "periyodik_view": True,
                                          "periyodik_create": True}, "created_at": _now(),
                          # periyodik kontrol yetkilisi (iş emri personeli olabilmesi için)
                          "yetkili_bilgileri": {"oda_sicil_no": "1", "brans": "Makine Mühendisi"}})
    ids.append(uid)
    r = requests.post(f"{API}/auth/login", json={"email": email, "password": pw}, timeout=30)
    assert r.status_code == 200, r.text[:200]
    s = requests.Session()
    s.headers["Authorization"] = f"Bearer {r.json()['access_token']}"
    return s


@pytest.fixture(scope="module")
def env():
    ids = []
    _db.pk_firmalari.insert_many([
        {"id": f"pkk-{RUN}", "unvan": f"PK Test Muayene A.Ş. {RUN}", "kisa_ad": PK, "aktif": True},
        {"id": f"pkk2-{RUN}", "unvan": f"PK2 Test Muayene A.Ş. {RUN}", "kisa_ad": PK2, "aktif": True}])
    _db.portal_firmalari.insert_many([
        {"id": f"kart-a-{RUN}", "firma_adi": M_ATANAN, "pk_firma_id": f"pkk-{RUN}"},
        {"id": f"kart-b-{RUN}", "firma_adi": M_DIGER, "pk_firma_id": f"pkk2-{RUN}"}])
    pa, pb, pk = f"pkk-pa-{RUN}", f"pkk-pb-{RUN}", f"pkk-pk-{RUN}"
    _db.projeler.insert_many([
        {"id": pa, "proje_adi": f"Atanan {RUN}", "firma_adi": M_ATANAN, "durum": "Aktif", "created_at": _now()},
        {"id": pb, "proje_adi": f"Diger {RUN}", "firma_adi": M_DIGER, "durum": "Aktif", "created_at": _now()},
        {"id": pk, "proje_adi": f"Kendi {RUN}", "firma_adi": PK, "durum": "Aktif", "created_at": _now()}])
    _db.raporlar.insert_many([
        {"id": f"pkk-ra-{RUN}", "rapor_no": f"PKK-A-{RUN}", "proje_id": pa, "firma": M_ATANAN, "ekipman_adi": "x",
         "proje_adi": "x", "sehir": "Adana", "sehir_kodu": "01", "kategori": "Test", "created_at": _now(), "updated_at": _now(), "created_by": "test", "created_by_username": "test"},
        {"id": f"pkk-rb-{RUN}", "rapor_no": f"PKK-B-{RUN}", "proje_id": pb, "firma": M_DIGER, "ekipman_adi": "x",
         "proje_adi": "x", "sehir": "Adana", "sehir_kodu": "01", "kategori": "Test", "created_at": _now(), "updated_at": _now(), "created_by": "test", "created_by_username": "test"}])
    yield {
        "pk": _kullanici("pk", "inspector", PK, ids),
        "pk2": _kullanici("pk2", "inspector", PK2, ids),
        "mus": _kullanici("mus", "inspector", M_ATANAN, ids),
        "pa": pa, "pb": pb, "pkp": pk,
    }
    _db.raporlar.delete_many({"$or": [{"id": {"$regex": f"^pkk-.*{RUN}$"}}, {"proje_id": {"$in": [pa, pb, pk]}}]})
    _db.projeler.delete_many({"id": {"$in": [pa, pb, pk]}})
    _db.portal_firmalari.delete_many({"id": {"$in": [f"kart-a-{RUN}", f"kart-b-{RUN}"]}})
    _db.pk_firmalari.delete_many({"id": {"$in": [f"pkk-{RUN}", f"pkk2-{RUN}"]}})
    _db.users.delete_many({"id": {"$in": ids}})
    _db.user_sessions.delete_many({"user_id": {"$in": ids}})


def _ok(r, what):
    assert r.status_code == 200, f"{what}: {r.status_code} {r.text[:300]}"
    return r.json()


def _proje_idleri(s):
    return {p["id"] for p in _ok(s.get(f"{API}/projeler"), "projeler")}


def _rapor_nolari(s):
    d = _ok(s.get(f"{API}/raporlar", params={"arama": f"PKK-", "limit": 100}), "raporlar")
    rows = d.get("raporlar", d) if isinstance(d, dict) else d
    return {r["rapor_no"] for r in rows if RUN in (r.get("rapor_no") or "")}


def test_pk_kapsam(env):
    pk, pk2, mus = env["pk"], env["pk2"], env["mus"]
    pa, pb, pkp = env["pa"], env["pb"], env["pkp"]

    # Projeler: PK kullanıcısı kendi + atanmış müşteri; diğer müşteri görünmez
    ids = _proje_idleri(pk)
    assert {pa, pkp} <= ids and pb not in ids
    assert pb in _proje_idleri(pk2) and pa not in _proje_idleri(pk2)
    # Müşteri firmasının kendi kullanıcısı PK firmasının projesini görmez (kapsam tek yönlü)
    ids_m = _proje_idleri(mus)
    assert pa in ids_m and pkp not in ids_m and pb not in ids_m
    assert pk.get(f"{API}/projeler/{pb}").status_code == 404
    assert _ok(pk.get(f"{API}/projeler/{pa}"), "atanan proje")["id"] == pa

    # Raporlar
    assert _rapor_nolari(pk) == {f"PKK-A-{RUN}"}
    assert _rapor_nolari(pk2) == {f"PKK-B-{RUN}"}
    assert pk.get(f"{API}/raporlar/pkk-rb-{RUN}").status_code == 404

    # Atanmış müşterinin projesine rapor → müşterinin firmasıyla yazılır; başka firma istenirse yok sayılır
    r = _ok(pk.post(f"{API}/raporlar", json={"proje_id": pa, "sehir": "Adana", "ekipman_adi": f"pkk-{RUN}",
                                               "kategori": "Test", "firma": M_ATANAN}), "rapor")
    assert _db.raporlar.find_one({"id": r["id"]})["firma"] == M_ATANAN
    r2 = _ok(pk.post(f"{API}/raporlar", json={"proje_id": pkp, "sehir": "Adana", "ekipman_adi": f"pkk-{RUN}",
                                                "kategori": "Test", "firma": M_DIGER}), "rapor2")
    assert _db.raporlar.find_one({"id": r2["id"]})["firma"] == PK
    # Atanmamış müşterinin projesine rapor yazılamaz
    assert pk.post(f"{API}/raporlar", json={"proje_id": pb, "sehir": "Adana", "ekipman_adi": "x",
                                            "kategori": "Test", "firma": M_DIGER}).status_code == 404

    # İş emri personeli: atanmış müşterinin projesinde PK firmasının yetkilisi listelenir
    pers = _ok(pk.get(f"{API}/periyodik/personel", params={"proje_id": pa}), "personel")
    assert any(p["ad"] == f"pkk-pk-{RUN}" for p in pers), pers
