"""
Müşteri (firma) portalı — routers/portal.py

Firmaya özel süresiz link, admin'in açtığı portal hesabı, yalnız kendi firmasının onaylı raporları.
Çapraz-firma, pasif hesap, iptal edilen link ve token karışması (portal ↔ ana uygulama) sınanır.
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
P = f"{API}/portal"
RUN = uuid.uuid4().hex[:8]
FA, FB = f"TEST_PORTAL_A_{RUN}", f"TEST_PORTAL_B_{RUN}"
_db = MongoClient(os.environ.get("MONGO_URL", "mongodb://localhost:27017"))[os.environ.get("DB_NAME", "test_database")]


def _now():
    return datetime.now(timezone.utc).isoformat()


def _ok(r, what):
    assert r.status_code in (200, 201), f"{what}: {r.status_code} {r.text[:300]}"
    return r.json()


def _kullanici(anahtar, role, firma):
    pw = secrets.token_urlsafe(18)
    uid = str(uuid.uuid4())
    email = f"test-portal-{anahtar}-{RUN}@example.com"
    _db.users.insert_one({"id": uid, "username": f"portal-{anahtar}-{RUN}", "email": email, "password": _pwd.hash(pw),
                          "role": role, "firma_adi": firma, "email_verified": True, "is_approved": True,
                          "permissions": {"rapor_view": True}, "created_at": _now()})
    r = requests.post(f"{API}/auth/login", json={"email": email, "password": pw}, timeout=30)
    assert r.status_code == 200, r.text[:200]
    s = requests.Session()
    s.headers["Authorization"] = f"Bearer {r.json()['access_token']}"
    return uid, s


def _rapor(firma, durum, no):
    rid = str(uuid.uuid4())
    _db.raporlar.insert_one({"id": rid, "rapor_no": f"PT-{RUN}-{no}", "firma": firma, "ekipman_adi": f"Vinç {no}",
                             "kategori": "Kaldırma ve İletme Ekipmanları", "periyodik_durum": durum,
                             "uygunluk": "Uygun", "created_at": _now()})
    return rid


@pytest.fixture(scope="module")
def env():
    projeler = [str(uuid.uuid4()), str(uuid.uuid4())]
    _db.projeler.insert_many([{"id": projeler[0], "proje_adi": f"PT A {RUN}", "firma_adi": FA, "created_at": _now()},
                              {"id": projeler[1], "proje_adi": f"PT B {RUN}", "firma_adi": FB, "created_at": _now()}])
    admin_id, admin = _kullanici("admin", "admin", None)
    uye_id, uye = _kullanici("uye", "inspector", FA)
    r = {"a_onayli": _rapor(FA, "Onaylandi", 1), "a_taslak": _rapor(FA, "Taslak", 2), "a_bekleyen": _rapor(FA, "OnayBekliyor", 3),
         "b_onayli": _rapor(FB, "Onaylandi", 4)}
    yield {"admin": admin, "uye": uye, "r": r}
    _db.raporlar.delete_many({"id": {"$in": list(r.values())}})
    _db.portal_hesaplari.delete_many({"firma_adi": {"$in": [FA, FB]}})
    _db.portal_linkleri.delete_many({"firma_adi": {"$in": [FA, FB]}})
    _db.portal_firmalari.delete_many({"firma_adi": {"$regex": f"^TEST_PORTAL_.*{RUN}$"}})
    _db.projeler.delete_many({"id": {"$in": projeler}})
    _db.users.delete_many({"id": {"$in": [admin_id, uye_id]}})
    _db.user_sessions.delete_many({"user_id": {"$in": [admin_id, uye_id]}})


def _giris(token, email, pw):
    return requests.post(f"{P}/giris/{token}", json={"email": email, "password": pw}, timeout=30)


def test_portal_akis_ve_izolasyon(env):
    admin, uye, r = env["admin"], env["uye"], env["r"]
    anon = requests.Session()
    # Yönetim yalnız platform admin
    for s, beklenen in ((anon, 401), (uye, 403)):
        assert s.get(f"{P}/admin/linkler").status_code == beklenen
        assert s.post(f"{P}/admin/linkler", json={"firma_adi": FA}).status_code == beklenen
        assert s.get(f"{P}/admin/hesaplar").status_code == beklenen
    assert admin.post(f"{P}/admin/linkler", json={"firma_adi": f"YOK_{RUN}"}).status_code == 400

    la = _ok(admin.post(f"{P}/admin/linkler", json={"firma_adi": FA}), "link A")
    assert _ok(admin.post(f"{P}/admin/linkler", json={"firma_adi": FA}), "link A tekrar")["token"] == la["token"]
    lb = _ok(admin.post(f"{P}/admin/linkler", json={"firma_adi": FB}), "link B")
    bilgi = _ok(anon.get(f"{P}/giris/{la['token']}"), "link bilgisi")
    assert bilgi == {"gecerli": True}   # girişten önce firma adı yok
    assert anon.get(f"{P}/giris/yok-{RUN}").status_code == 404

    pw = secrets.token_urlsafe(14)
    email = f"test-portal-musteri-{RUN}@example.com"
    assert admin.post(f"{P}/admin/hesaplar", json={"firma_adi": FA, "ad": "Müşteri A", "email": email, "password": "kisa"}).status_code == 422
    h = _ok(admin.post(f"{P}/admin/hesaplar", json={"firma_adi": FA, "ad": "Müşteri A", "email": email, "password": pw}), "hesap")
    assert "password" not in h
    assert admin.post(f"{P}/admin/hesaplar", json={"firma_adi": FB, "ad": "Başka", "email": email.upper(), "password": pw}).status_code == 400

    # Giriş: başka firmanın linki / yanlış şifre → 401
    assert _giris(lb["token"], email, pw).status_code == 401
    assert _giris(la["token"], email, pw + "x").status_code == 401
    tok = _ok(_giris(la["token"], email.upper(), pw), "giriş")["access_token"]
    portal = requests.Session()
    portal.headers["Authorization"] = f"Bearer {tok}"

    # Yalnız kendi firmasının onaylı raporları
    liste = _ok(portal.get(f"{P}/raporlar"), "raporlar")
    ids = {x["id"] for x in liste["raporlar"]}
    assert ids == {r["a_onayli"]} and liste["firma_adi"] == FA
    assert portal.get(f"{P}/raporlar/{r['a_onayli']}/pdf").headers["content-type"] == "application/pdf"
    for rid in (r["a_taslak"], r["a_bekleyen"], r["b_onayli"]):
        assert portal.get(f"{P}/raporlar/{rid}/pdf").status_code == 404

    # Token karışmaz: portal token'ı ana uygulamada, ana token portalda geçersiz
    assert portal.get(f"{API}/auth/me").status_code == 401
    assert portal.get(f"{API}/raporlar").status_code == 401
    assert uye.get(f"{P}/raporlar").status_code == 401

    # Pasif hesap ve iptal edilen link portalı kapatır
    _ok(admin.put(f"{P}/admin/hesaplar/{h['id']}", json={"aktif": False}), "pasif")
    assert portal.get(f"{P}/raporlar").status_code == 401
    assert _giris(la["token"], email, pw).status_code == 401
    _ok(admin.put(f"{P}/admin/hesaplar/{h['id']}", json={"aktif": True}), "aktif")
    tok2 = _ok(_giris(la["token"], email, pw), "yeniden giriş")["access_token"]
    portal.headers["Authorization"] = f"Bearer {tok2}"
    assert portal.get(f"{P}/raporlar").status_code == 200
    _ok(admin.delete(f"{P}/admin/linkler/{la['id']}"), "link iptal")
    assert portal.get(f"{P}/raporlar").status_code == 401
    assert _giris(la["token"], email, pw).status_code == 404
    _ok(admin.delete(f"{P}/admin/hesaplar/{h['id']}"), "hesap sil")


def test_portal_firma_karti(env):
    admin, uye, anon = env["admin"], env["uye"], requests.Session()
    kart = {"isyeri_unvani": "Örnek İnşaat San. ve Tic. A.Ş.", "sube": "Merkez", "adres": "Örnek Mah. 1. Cad. No:1 Ankara",
            "yetkili_ad": "Ayşe Örnek", "yetkili_email": "Yetkili-Portal@Example.com", "yetkili_telefon": "0555 000 00 00"}
    assert anon.get(f"{P}/admin/firmalar").status_code == 401
    assert uye.get(f"{P}/admin/firmalar").status_code == 403
    assert uye.post(f"{P}/admin/firmalar", json={**kart, "firma_adi": f"TEST_PORTAL_C_{RUN}"}).status_code == 403
    assert admin.post(f"{P}/admin/firmalar", json={**kart, "firma_adi": f"TEST_PORTAL_C_{RUN}", "yetkili_email": "x"}).status_code == 422
    assert admin.post(f"{P}/admin/firmalar", json={**kart, "firma_adi": f"TEST_PORTAL_C_{RUN}", "yetkili_telefon": "12"}).status_code == 422
    assert admin.post(f"{P}/admin/firmalar", json={**kart, "firma_adi": f"TEST_PORTAL_C_{RUN}", "vergi_no": "12ab"}).status_code == 422

    # Yeni firma: kart açılınca link/hesap verilebilir
    yeni = _ok(admin.post(f"{P}/admin/firmalar", json={**kart, "firma_adi": f"  TEST_PORTAL_C_{RUN} "}), "yeni firma")
    assert yeni["firma_adi"] == f"TEST_PORTAL_C_{RUN}" and yeni["yetkili_email"] == "yetkili-portal@example.com"
    assert admin.post(f"{P}/admin/firmalar", json={**kart, "firma_adi": f"test_portal_c_{RUN}"}).status_code == 400
    liste = _ok(admin.get(f"{P}/admin/firmalar"), "firma listesi")
    adlar = {f["ad"]: f for f in liste}
    assert adlar[f"TEST_PORTAL_C_{RUN}"]["kart"]["id"] == yeni["id"] and adlar[FA]["kart"] is None
    lc = _ok(admin.post(f"{P}/admin/linkler", json={"firma_adi": f"TEST_PORTAL_C_{RUN}"}), "yeni firma linki")

    # Mevcut firmaya farklı yazımla kart → kanonik ad
    fa = _ok(admin.post(f"{P}/admin/firmalar", json={**kart, "firma_adi": FA.lower()}), "mevcut firma kartı")
    assert fa["firma_adi"] == FA

    g = _ok(admin.put(f"{P}/admin/firmalar/{yeni['id']}", json={**kart, "sube": "Şube 2", "firma_adi": "BAŞKA"}), "güncelle")
    assert g["sube"] == "Şube 2" and g["firma_adi"] == f"TEST_PORTAL_C_{RUN}"
    assert uye.put(f"{P}/admin/firmalar/{yeni['id']}", json=kart).status_code == 403
    assert admin.put(f"{P}/admin/firmalar/yok", json=kart).status_code == 404

    assert admin.delete(f"{P}/admin/firmalar/{yeni['id']}").status_code == 400   # aktif linki var
    _ok(admin.delete(f"{P}/admin/linkler/{lc['id']}"), "link iptal")
    assert uye.delete(f"{P}/admin/firmalar/{yeni['id']}").status_code == 403
    _ok(admin.delete(f"{P}/admin/firmalar/{yeni['id']}"), "kart sil")
    _ok(admin.delete(f"{P}/admin/firmalar/{fa['id']}"), "kart sil A")
    _db.portal_linkleri.delete_many({"firma_adi": f"TEST_PORTAL_C_{RUN}"})
