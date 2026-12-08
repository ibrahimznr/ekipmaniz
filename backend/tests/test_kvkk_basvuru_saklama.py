"""KVKK md. 11 başvuruları ve saklama süreleri — KABUL:
  * Başvuru 23. günde "7 gün kaldı" uyarısı veriyor.
  * Veri dökümü kişinin verilerini eksiksiz içeriyor (ve başkasının verisini içermiyor).
  * Saklama süresi dolan reddedilmiş başvuru otomatik siliniyor ve imha kaydı oluşuyor.

Saklama testi gerçek veriye dokunmamak için 36500 günlük (100 yıl) süre ve 101 yıl önceki sahte kayıt kullanır;
politikanın önceki süresi test sonunda geri yüklenir. Test kullanıcıları @example.com, şifreler çalışma anında üretilir.
"""
from __future__ import annotations

import hashlib
import os
import secrets
import uuid
from datetime import datetime, timedelta, timezone

import pytest
import requests
from pymongo import MongoClient

from _creds import TEST_ADMIN_EMAIL, TEST_ADMIN_PASSWORD
from _helpers import _pwd

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "http://localhost:8001").rstrip("/")
API = f"{BASE_URL}/api"
RUN = uuid.uuid4().hex[:8]
BASLANGIC = datetime.now(timezone.utc).isoformat()
DB = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
OLUSAN = {"users": [], "raporlar": [], "notifications": [], "user_consents": [], "draws": [], "imha_kayitlari": [],
          "rejected_registrations": []}


def _now():
    return datetime.now(timezone.utc)


def _login(email, password):
    return requests.post(f"{API}/auth/login", json={"email": email, "password": password}, timeout=20)


def _h(token):
    return {"Authorization": f"Bearer {token}"}


def _kullanici(tag: str) -> dict:
    uid, pw = str(uuid.uuid4()), "T-" + secrets.token_urlsafe(16)
    email = f"kb_{tag}_{RUN}@example.com"
    DB.users.insert_one({
        "id": uid, "username": f"kb_{tag}_{RUN}", "email": email, "password": _pwd.hash(pw), "role": "inspector",
        "firma_adi": f"TEST_KB_{RUN}", "email_verified": True, "ad": "Deneme", "soyad": f"Kişi{tag}",
        "telefon": f"0555{int(RUN, 16) % 1000:03d}{ord(tag) % 10000:04d}", "sehir": "Mersin",
        "created_at": _now().isoformat(), "permissions": {"rapor_view": True},
    })
    OLUSAN["users"].append(uid)
    r = _login(email, pw)
    assert r.status_code == 200, r.text
    return {"id": uid, "email": email, "password": pw, "username": f"kb_{tag}_{RUN}", "h": _h(r.json()["access_token"])}


@pytest.fixture(scope="module")
def admin():
    r = _login(TEST_ADMIN_EMAIL, TEST_ADMIN_PASSWORD)
    assert r.status_code == 200, r.text
    return _h(r.json()["access_token"])


@pytest.fixture(scope="module", autouse=True)
def temizlik():
    yield
    for coll, ids in OLUSAN.items():
        if ids:
            DB[coll].delete_many({"id": {"$in": ids}})
    DB.kvkk_basvurulari.delete_many({"$or": [{"user_id": {"$in": OLUSAN["users"]}},
                                             {"iletisim.email": {"$regex": RUN}}, {"aciklama": {"$regex": RUN}}]})
    DB.rejected_registrations.delete_many({"email_hash": {"$regex": RUN}})
    DB.denetim_kayitlari.delete_many({"hedef_id": {"$in": OLUSAN["users"]}})
    DB.notifications.delete_many({"message": {"$regex": RUN}})
    DB.notifications.delete_many({"link": "/admin/kvkk-basvurulari", "created_at": {"$gte": BASLANGIC}})


# ─────────────────────────────────────────────── başvurular

def test_01_profil_basvurusu_23_gunde_7_gun_uyarisi(admin):
    u = _kullanici("a")
    r = requests.post(f"{API}/kvkk-basvuru", headers=u["h"], timeout=20,
                      json={"tur": "ogrenme", "aciklama": f"Verilerimi görmek istiyorum {RUN}"})
    assert r.status_code == 201, r.text
    b = r.json()
    assert b["durum"] == "yeni" and b["basvuru_no"].startswith("KVKK-") and b["kalan_gun"] == 30 and b["uyari"] is False

    def admin_satir():
        liste = requests.get(f"{API}/kvkk-basvuru/admin", headers=admin, timeout=20).json()["basvurular"]
        return next(x for x in liste if x["id"] == b["id"])

    DB.kvkk_basvurulari.update_one({"id": b["id"]}, {"$set": {"basvuru_tarihi": (_now() - timedelta(days=22)).isoformat()}})
    s = admin_satir()
    assert s["kalan_gun"] == 8 and s["uyari"] is False

    DB.kvkk_basvurulari.update_one({"id": b["id"]}, {"$set": {"basvuru_tarihi": (_now() - timedelta(days=23)).isoformat()}})
    s = admin_satir()
    assert s["kalan_gun"] == 7 and s["uyari"] is True and s["gecikti"] is False
    assert requests.get(f"{API}/kvkk-basvuru/admin/ozet", headers=admin, timeout=20).json()["uyari"] >= 1

    DB.kvkk_basvurulari.update_one({"id": b["id"]}, {"$set": {"basvuru_tarihi": (_now() - timedelta(days=31)).isoformat()}})
    assert admin_satir()["gecikti"] is True

    # Kullanıcı kendi başvurusunu görür; IP/geçmiş kullanıcıya dönmez
    benim = requests.get(f"{API}/kvkk-basvuru/benim", headers=u["h"], timeout=20).json()
    assert [x["id"] for x in benim] == [b["id"]] and "ip" not in benim[0]

    # Sonuçlandırma cevapsız olmaz; cevapla olur ve sonrasında değiştirilemez
    url = f"{API}/kvkk-basvuru/admin/{b['id']}/durum"
    assert requests.post(url, headers=admin, json={"durum": "sonuclandi"}, timeout=20).status_code == 400
    r = requests.post(url, headers=admin, json={"durum": "sonuclandi", "cevap": "Dökümünüz ektedir.", "eposta_gonder": False},
                      timeout=20)
    assert r.status_code == 200 and r.json()["durum"] == "sonuclandi" and r.json()["kalan_gun"] is None
    assert requests.post(url, headers=admin, json={"durum": "islemde"}, timeout=20).status_code == 409


def test_02_veri_dokumu_eksiksiz(admin):
    u = _kullanici("b")
    diger = _kullanici("c")
    simdi = _now().isoformat()
    rid, rid_diger, nid, cid, did = (str(uuid.uuid4()) for _ in range(5))
    DB.raporlar.insert_one({"id": rid, "rapor_no": f"TEST-KB-{RUN}-1", "created_by": u["id"], "created_by_username": u["username"],
                            "aciklama": f"İletişim {u['email']}", "firma": f"TEST_KB_{RUN}", "is_deleted": False, "created_at": simdi})
    DB.raporlar.insert_one({"id": rid_diger, "rapor_no": f"TEST-KB-{RUN}-2", "created_by": diger["id"],
                            "created_by_username": diger["username"], "firma": f"TEST_KB_{RUN}", "is_deleted": False,
                            "created_at": simdi})
    DB.notifications.insert_one({"id": nid, "recipient_id": u["id"], "title": "x", "message": f"kişisel {RUN}"})
    DB.user_consents.insert_one({"id": cid, "user_id": u["id"], "metin_id": "x", "tur": "test", "surum_no": 1,
                                 "islem": "onay", "tarih": simdi, "ip": "127.0.0.1"})
    DB.draws.insert_one({"id": did, "user_id": u["username"], "baslik": "çekiliş"})
    OLUSAN["raporlar"] += [rid, rid_diger]
    OLUSAN["notifications"].append(nid)
    OLUSAN["user_consents"].append(cid)
    OLUSAN["draws"].append(did)

    b = requests.post(f"{API}/kvkk-basvuru", headers=u["h"], timeout=20,
                      json={"tur": "ogrenme", "aciklama": f"Döküm {RUN}"}).json()
    r = requests.get(f"{API}/kvkk-basvuru/admin/{b['id']}/dokum", params={"bicim": "json"}, headers=admin, timeout=120)
    assert r.status_code == 200, r.text
    d = r.json()
    k = d["kullanici"]
    assert k["email"] == u["email"] and k["telefon"] and k["ad"] == "Deneme" and k["sehir"] == "Mersin"
    assert "password" not in k and "active_session_token" not in k
    ids = {ad: {x.get("id") for x in v} for ad, v in d["kayitlar"].items()}
    assert rid in ids.get("raporlar", set()) and rid_diger not in ids.get("raporlar", set())
    assert nid in ids["notifications"] and cid in ids["user_consents"] and did in ids["draws"]
    assert b["id"] in ids["kvkk_basvurulari"]
    assert diger["id"] not in str(d)

    r = requests.get(f"{API}/kvkk-basvuru/admin/{b['id']}/dokum", params={"bicim": "pdf"}, headers=admin, timeout=120)
    assert r.status_code == 200 and r.content.startswith(b"%PDF")


def test_03_silme_onayi_anonimlestirir(admin):
    u = _kullanici("d")
    b = requests.post(f"{API}/kvkk-basvuru", headers=u["h"], timeout=20,
                      json={"tur": "silme", "aciklama": f"Hesabımı silin {RUN}"}).json()
    r = requests.post(f"{API}/kvkk-basvuru/admin/{b['id']}/silme-onayla", headers=admin, json={}, timeout=120)
    assert r.status_code == 200, r.text
    doc = DB.users.find_one({"id": u["id"]})
    assert doc["hesap_durumu"] == "silindi" and doc["email"] != u["email"]
    bas = DB.kvkk_basvurulari.find_one({"id": b["id"]})
    assert bas["durum"] == "sonuclandi" and u["email"] not in str(bas)
    assert _login(u["email"], u["password"]).status_code in (401, 403)


def test_04_public_basvuru_eposta_dogrulamasi(admin):
    u = _kullanici("e")
    # SMTP yoksa form açıkça 503 döner (kayıt oluşmaz)
    r = requests.post(f"{API}/kvkk-basvuru/public", timeout=20, json={
        "tur": "diger", "aciklama": f"Public {RUN}", "ad_soyad": "Deneme Kişi", "email": u["email"]})
    assert r.status_code in (201, 503), r.text
    DB.kvkk_basvurulari.delete_many({"aciklama": f"Public {RUN}"})

    # Doğrulama akışı: e-postadaki bağlantının token'ı (yalnızca özeti saklanır)
    token = secrets.token_urlsafe(32)
    bid = str(uuid.uuid4())
    DB.kvkk_basvurulari.insert_one({
        "id": bid, "basvuru_no": None, "tur": "duzeltme", "aciklama": f"Public doğrulama {RUN}",
        "iletisim": {"ad_soyad": "Deneme", "email": u["email"]}, "kanal": "public", "user_id": None, "durum": "dogrulama_bekliyor",
        "created_at": _now().isoformat(), "basvuru_tarihi": None, "gecmis": [],
        "dogrulama": {"token_hash": hashlib.sha256(token.encode()).hexdigest(), "son": (_now() + timedelta(hours=1)).isoformat()}})
    # Doğrulanmamış başvuru yönetim listesinde görünmez
    assert bid not in str(requests.get(f"{API}/kvkk-basvuru/admin", headers=admin, timeout=20).json())
    r = requests.post(f"{API}/kvkk-basvuru/public/dogrula", json={"token": token}, timeout=20)
    assert r.status_code == 200 and r.json()["basvuru_no"].startswith("KVKK-"), r.text
    doc = DB.kvkk_basvurulari.find_one({"id": bid})
    assert doc["durum"] == "yeni" and doc["user_id"] == u["id"] and doc["basvuru_tarihi"] and "dogrulama" not in doc
    assert requests.post(f"{API}/kvkk-basvuru/public/dogrula", json={"token": token}, timeout=20).status_code == 404

    eski = secrets.token_urlsafe(32)
    DB.kvkk_basvurulari.insert_one({
        "id": str(uuid.uuid4()), "tur": "diger", "aciklama": f"Süresi dolmuş {RUN}", "iletisim": {"email": u["email"]},
        "durum": "dogrulama_bekliyor", "created_at": _now().isoformat(), "gecmis": [],
        "dogrulama": {"token_hash": hashlib.sha256(eski.encode()).hexdigest(), "son": (_now() - timedelta(hours=1)).isoformat()}})
    assert requests.post(f"{API}/kvkk-basvuru/public/dogrula", json={"token": eski}, timeout=20).status_code == 410


def test_05_yonetim_uclari_kullaniciya_kapali():
    u = _kullanici("f")
    for yol in ("/kvkk-basvuru/admin", "/kvkk-basvuru/admin/ozet", "/saklama/politikalar", "/saklama/imha-kayitlari"):
        assert requests.get(f"{API}{yol}", headers=u["h"], timeout=20).status_code == 403, yol
    assert requests.post(f"{API}/saklama/calistir", headers=u["h"], timeout=20).status_code == 403
    assert requests.put(f"{API}/saklama/politikalar/reddedilen_basvuru", headers=u["h"], json={"sure_gun": 1},
                        timeout=20).status_code == 403
    assert requests.get(f"{API}/kvkk-basvuru/admin", timeout=20).status_code == 401


# ─────────────────────────────────────────────── saklama

def test_06_suresi_dolan_reddedilen_basvuru_silinir_imha_kaydi(admin):
    pol = requests.get(f"{API}/saklama/politikalar", headers=admin, timeout=20).json()
    onceki = next(p for p in pol["politikalar"] if p["tur"] == "reddedilen_basvuru")["sure_gun"]
    eski_tarih = (_now() - timedelta(days=365 * 101)).isoformat()
    yeni_tarih = (_now() - timedelta(days=10)).isoformat()
    DB.rejected_registrations.insert_many([
        {"email_hash": f"test-eski-{RUN}", "count": 1, "first_rejected_at": eski_tarih, "last_rejected_at": eski_tarih},
        {"email_hash": f"test-yeni-{RUN}", "count": 1, "first_rejected_at": yeni_tarih, "last_rejected_at": yeni_tarih},
    ])
    try:
        r = requests.put(f"{API}/saklama/politikalar/reddedilen_basvuru", headers=admin, json={"sure_gun": 36500}, timeout=20)
        assert r.status_code == 200 and r.json()["sure_gun"] == 36500
        r = requests.post(f"{API}/saklama/calistir", headers=admin, timeout=300)
        assert r.status_code == 200, r.text
        kayit = r.json()
        OLUSAN["imha_kayitlari"].append(kayit["id"])
        kalem = next(k for k in kayit["kalemler"] if k["tur"] == "reddedilen_basvuru")
        assert kalem["adet"] >= 1 and kalem["sure_gun"] == 36500 and kayit["tetikleyen"] == "yonetici"
        assert DB.rejected_registrations.find_one({"email_hash": f"test-eski-{RUN}"}) is None
        assert DB.rejected_registrations.find_one({"email_hash": f"test-yeni-{RUN}"}) is not None
        # Süresi belirlenmemiş türler atlanır ama imha kaydında görünür
        assert all("atlandi" in k or k["sure_gun"] for k in kayit["kalemler"])
        liste = requests.get(f"{API}/saklama/imha-kayitlari", headers=admin, timeout=20).json()
        assert kayit["id"] in [x["id"] for x in liste]
        assert "test-eski" not in str(kayit)  # imha kaydında kişisel veri/özet yok, yalnızca adet
    finally:
        requests.put(f"{API}/saklama/politikalar/reddedilen_basvuru", headers=admin, json={"sure_gun": onceki}, timeout=20)
    assert requests.put(f"{API}/saklama/politikalar/reddedilen_basvuru", headers=admin, json={"sure_gun": 0},
                        timeout=20).status_code == 422
