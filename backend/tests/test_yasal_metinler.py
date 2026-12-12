"""KVKK ve yasal metinler — KABUL:
  * v1 ile kayıt olan kullanıcı, v2 yayınlanınca yeni metni onaylamadan devam edemez.
  * Yönetici her iki onayı tarih, sürüm ve IP ile görür ve PDF olarak indirebilir.
  * Public sayfa son güncelleme tarihini döner.

Varsayılan metinlere (Aydınlatma, Kullanım Koşulları…) dokunulmaz: test kendi geçici "zorunlu onay" metin türünü
oluşturur, yayınlar ve sonunda kaldırır (kaldırma tüm kullanıcıların onay bayrağını yeniden hesaplar).
Test kullanıcıları @example.com; şifre çalışma anında üretilir.
"""
from __future__ import annotations

import os
import secrets
import uuid

import pytest
import requests
from pymongo import MongoClient

from _creds import TEST_ADMIN_EMAIL, TEST_ADMIN_PASSWORD

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "http://localhost:8001").rstrip("/")
API = f"{BASE_URL}/api"
RUN = uuid.uuid4().hex[:8]
DB = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
DURUM: dict = {}


def _login(email, password):
    return requests.post(f"{API}/auth/login", json={"email": email, "password": password}, timeout=20)


def _h(token):
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture(scope="module")
def admin():
    r = _login(TEST_ADMIN_EMAIL, TEST_ADMIN_PASSWORD)
    assert r.status_code == 200, r.text
    return _h(r.json()["access_token"])


@pytest.fixture(scope="module", autouse=True)
def temizlik():
    # Kayıt yalnız periyodik kontrol firmalarını kabul eder (routers/pk_firmalari.kayit_firmasi_bul)
    DB.pk_firmalari.insert_one({"id": f"yasal-{RUN}", "unvan": f"TEST_YASAL_{RUN} Ltd.", "kisa_ad": f"TEST_YASAL_{RUN}",
                                "aktif": True, "akreditasyonlar": [], "olcu_aletleri": [], "muayene_belgeleri": [], "dosyalar": []})
    yield
    DB.pk_firmalari.delete_one({"id": f"yasal-{RUN}"})
    mid = DURUM.get("metin_id")
    if mid:
        # Test sırasında admin oturumu başka bir girişle düşmüş olabilir → taze giriş
        r = _login(TEST_ADMIN_EMAIL, TEST_ADMIN_PASSWORD)
        if r.status_code == 200:
            r = requests.delete(f"{API}/yasal/admin/metinler/{mid}", headers=_h(r.json()["access_token"]), timeout=120)
        if r.status_code != 200:
            # Güvenlik ağı: türü pasifleştir ve onay bayraklarını servis mantığıyla yeniden hesapla
            DB.yasal_metinler.update_one({"id": mid}, {"$set": {"aktif": False}})
            _bayraklari_yeniden_hesapla()
        DB.yasal_metinler.delete_one({"id": mid})
        DB.yasal_metin_surumleri.delete_many({"metin_id": mid})
        DB.user_consents.delete_many({"metin_id": mid})
        DB.denetim_kayitlari.delete_many({"metin_id": mid})
    for uid in DURUM.get("users", []):
        DB.users.delete_one({"id": uid})
        DB.user_consents.delete_many({"user_id": uid})
    DB.notifications.delete_many({"$or": [{"message": {"$regex": RUN}}, {"title": {"$regex": RUN}}]})


def _bayraklari_yeniden_hesapla():
    import asyncio
    import sys
    from pathlib import Path
    from motor.motor_asyncio import AsyncIOMotorClient
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
    from services import yasal as ys

    async def calistir():
        d = AsyncIOMotorClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
        async for u in d.users.find({}, {"id": 1}):
            await ys.bayrak_guncelle(d, u["id"])

    asyncio.run(calistir())


def _yayindaki_onaylar() -> list:
    """Kayıt formunun göndereceği onaylar: yayındaki tüm onay/okundu metinleri."""
    r = requests.get(f"{API}/yasal/public/metinler", timeout=20)
    assert r.status_code == 200, r.text
    return [{"surum_id": m["id"], "islem": "okundu" if m["onay_tipi"] == "okundu" else "onay"}
            for m in r.json() if m["onay_tipi"] != "yok"]


def _yayinla(admin, surum_id, ozet):
    r = requests.put(f"{API}/yasal/admin/surumler/{surum_id}", headers=admin, timeout=20,
                     json={"icerik_html": f"<p>[Avukat tarafından hazırlanacak metin] {ozet}</p><script>alert(1)</script>",
                           "degisiklik_ozeti": ozet})
    assert r.status_code == 200, r.text
    assert "<script" not in r.json()["icerik_html"]
    r = requests.post(f"{API}/yasal/admin/surumler/{surum_id}/yayinla", headers=admin, timeout=120)
    assert r.status_code == 200, r.text
    assert r.json()["durum"] == "yayinda"


def test_01_metin_olustur_ve_v1_yayinla(admin):
    r = requests.post(f"{API}/yasal/admin/metinler", headers=admin, timeout=20,
                      json={"ad": f"Test Koşulları {RUN}", "onay_tipi": "onay", "zorunlu": True})
    assert r.status_code == 200, r.text
    m = r.json()
    DURUM["metin_id"], DURUM["yol"] = m["id"], m["public_yol"]
    metin = next(x for x in requests.get(f"{API}/yasal/admin/metinler", headers=admin, timeout=20).json() if x["id"] == m["id"])
    taslak = metin["surumler"][0]
    assert taslak["surum_no"] == 1 and taslak["durum"] == "taslak"
    # Yayımlanmamış taslak public değil
    assert requests.get(f"{API}/yasal/public/{m['public_yol']}", timeout=20).status_code == 404
    _yayinla(admin, taslak["id"], "İlk sürüm")
    DURUM["v1"] = taslak["id"]

    p = requests.get(f"{API}/yasal/public/{m['public_yol']}", timeout=20).json()
    assert p["surum_no"] == 1 and p["son_guncelleme"], p
    assert "<script" not in p["icerik_html"]


def test_02_yayindaki_surum_degistirilemez(admin):
    r = requests.put(f"{API}/yasal/admin/surumler/{DURUM['v1']}", headers=admin, json={"icerik_html": "<p>x</p>"}, timeout=20)
    assert r.status_code == 409
    assert requests.delete(f"{API}/yasal/admin/surumler/{DURUM['v1']}", headers=admin, timeout=20).status_code == 409


def test_03_kayit_zorunlu_onaysiz_reddedilir_onayli_kabul(admin):
    pw = "T-" + secrets.token_urlsafe(16)
    govde = {"username": f"yasal_{RUN}", "email": f"yasal_{RUN}@example.com", "password": pw, "password_confirm": pw,
             "firma_adi": f"TEST_YASAL_{RUN}"}
    r = requests.post(f"{API}/auth/register", json=govde, timeout=20)
    assert r.status_code == 400, r.text

    r = requests.post(f"{API}/auth/register", json=govde | {"onaylar": _yayindaki_onaylar()}, timeout=20,
                      headers={"User-Agent": "pytest-yasal"})
    assert r.status_code == 200, r.text
    u = DB.users.find_one({"email": govde["email"]})
    DURUM.setdefault("users", []).append(u["id"])
    DB.users.update_one({"id": u["id"]}, {"$set": {"approval_status": "approved"}})
    DURUM["user"] = {"id": u["id"], "email": govde["email"], "password": pw}

    c = DB.user_consents.find_one({"user_id": u["id"], "metin_id": DURUM["metin_id"]})
    assert c["islem"] == "onay" and c["surum_no"] == 1 and c["kanal"] == "kayit"
    assert c["ip"] and c["user_agent"] == "pytest-yasal" and c["firma_adi"] == govde["firma_adi"]

    r = _login(govde["email"], pw)
    assert r.status_code == 200 and r.json()["user"]["yasal_bekleyen"] is False
    DURUM["token"] = r.json()["access_token"]
    assert requests.get(f"{API}/projeler", headers=_h(DURUM["token"]), timeout=20).status_code == 200


def test_04_v2_yayinlaninca_onaysiz_devam_edilemez(admin):
    r = requests.post(f"{API}/yasal/admin/metinler/{DURUM['metin_id']}/surumler", headers=admin, timeout=20)
    assert r.status_code == 200, r.text
    v2 = r.json()
    assert v2["surum_no"] == 2
    # v2'de değişiklik özeti zorunlu
    r = requests.post(f"{API}/yasal/admin/surumler/{v2['id']}/yayinla", headers=admin, timeout=20)
    assert r.status_code == 400
    _yayinla(admin, v2["id"], "Saklama süresi bölümü eklendi")
    DURUM["v2"] = v2["id"]
    assert DB.yasal_metin_surumleri.find_one({"id": DURUM["v1"]})["durum"] == "arsiv"

    u = DURUM["user"]
    # Mevcut oturum da kapıya takılır
    r = requests.get(f"{API}/projeler", headers=_h(DURUM["token"]), timeout=20)
    assert r.status_code == 403 and r.json()["detail"] == "YASAL_ONAY_GEREKLI"

    r = _login(u["email"], u["password"])
    assert r.status_code == 200 and r.json()["user"]["yasal_bekleyen"] is True
    h = _h(r.json()["access_token"])
    assert requests.get(f"{API}/projeler", headers=h, timeout=20).status_code == 403
    assert requests.get(f"{API}/auth/me", headers=h, timeout=20).status_code == 200

    kalemler = requests.get(f"{API}/yasal/bekleyen", headers=h, timeout=20).json()["kalemler"]
    k = next(x for x in kalemler if x["metin_id"] == DURUM["metin_id"])
    assert k["surum_no"] == 2 and k["neden"] == "yeni" and k["degisiklik_ozeti"] == "Saklama süresi bölümü eklendi"

    # Arşivdeki sürüm onaylanamaz
    r = requests.post(f"{API}/yasal/onay", headers=h, timeout=20, json={"kalemler": [{"surum_id": DURUM["v1"], "islem": "onay"}]})
    assert r.status_code == 400

    r = requests.post(f"{API}/yasal/onay", headers=h, timeout=20, json={
        "kalemler": [{"surum_id": x["surum_id"], "islem": "okundu" if x["onay_tipi"] == "okundu" else "onay"} for x in kalemler]})
    assert r.status_code == 200 and r.json()["kalemler"] == [], r.text
    assert requests.get(f"{API}/projeler", headers=h, timeout=20).status_code == 200
    DURUM["token"] = r.request.headers["Authorization"].split()[1]


def test_05_yonetici_iki_onayi_gorur_ve_pdf_indirir(admin):
    uid = DURUM["user"]["id"]
    kayitlar = requests.get(f"{API}/yasal/admin/kullanici/{uid}", headers=admin, timeout=20).json()
    bu = [c for c in kayitlar if c["metin_id"] == DURUM["metin_id"] and c["islem"] == "onay"]
    assert sorted(c["surum_no"] for c in bu) == [1, 2]
    for c in bu:
        assert c["tarih"] and c["tarih_tr"].endswith("(TSİ)") and c["ip"]
    assert {c["kanal"] for c in bu} == {"kayit", "yeniden_onay"}

    r = requests.get(f"{API}/yasal/admin/disari-aktar", params={"bicim": "pdf", "user_id": uid}, headers=admin, timeout=60)
    assert r.status_code == 200 and r.headers["content-type"] == "application/pdf" and r.content.startswith(b"%PDF")
    r = requests.get(f"{API}/yasal/admin/disari-aktar", params={"bicim": "xlsx", "firma": f"TEST_YASAL_{RUN}"},
                     headers=admin, timeout=60)
    assert r.status_code == 200 and r.content.startswith(b"PK")

    rapor = requests.get(f"{API}/yasal/admin/rapor", params={"metin_id": DURUM["metin_id"], "firma": f"TEST_YASAL_{RUN}"},
                         headers=admin, timeout=20).json()
    assert [x["id"] for x in rapor["onaylayan"]] == [uid] and rapor["onaylamayan"] == []
    v1_rapor = requests.get(f"{API}/yasal/admin/rapor", params={"metin_id": DURUM["metin_id"], "surum_id": DURUM["v1"],
                                                               "firma": f"TEST_YASAL_{RUN}"}, headers=admin, timeout=20).json()
    assert v1_rapor["onaylayan"] == [] and v1_rapor["onaylamayan"][0]["son_surum_no"] == 2


def test_06_admin_uclari_kullaniciya_kapali():
    h = _h(DURUM["token"])
    assert requests.get(f"{API}/yasal/admin/metinler", headers=h, timeout=20).status_code == 403
    assert requests.get(f"{API}/yasal/admin/kullanici/{DURUM['user']['id']}", headers=h, timeout=20).status_code == 403
    assert requests.get(f"{API}/yasal/admin/disari-aktar", params={"user_id": DURUM["user"]["id"]}, headers=h,
                        timeout=20).status_code == 403
    assert requests.get(f"{API}/yasal/bekleyen", timeout=20).status_code == 401


def test_07_zorunlu_rizayi_geri_cekmek_hesabi_kilitler_kayitlar_eklenir():
    h = _h(DURUM["token"])
    once = DB.user_consents.count_documents({"user_id": DURUM["user"]["id"]})
    r = requests.post(f"{API}/yasal/geri-cek", headers=h, json={"metin_id": DURUM["metin_id"]}, timeout=20)
    assert r.status_code == 200 and r.json()["zorunlu"] is True and r.json()["hesap_kilitli"] is True
    assert requests.get(f"{API}/projeler", headers=h, timeout=20).status_code == 403
    # Kayıtlar değiştirilmez, yalnızca eklenir
    assert DB.user_consents.count_documents({"user_id": DURUM["user"]["id"]}) == once + 1
    benim = requests.get(f"{API}/yasal/benim", headers=h, timeout=20).json()
    m = next(x for x in benim["metinler"] if x["metin_id"] == DURUM["metin_id"])
    assert m["durum"] == "geri_cekildi"
    kalem = next(x for x in requests.get(f"{API}/yasal/bekleyen", headers=h, timeout=20).json()["kalemler"]
                 if x["metin_id"] == DURUM["metin_id"])
    assert kalem["neden"] == "geri_cekildi"
