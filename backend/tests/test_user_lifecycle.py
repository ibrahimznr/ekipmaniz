"""Kullanıcı yaşam döngüsü: pasifleştir / aktifleştir / sil (anonimleştir) / 30 gün planlı silme /
silme talebi / bekleyen başvuruyu reddet. Kurallar: services/user_lifecycle.py.

Test kullanıcıları @example.com; şifreler çalışma anında rastgele üretilir. Kayıtlar doğrudan veritabanına
eklenir ve test sonunda silinir.
"""
from __future__ import annotations

import asyncio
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
FIRMA_A = f"TEST_LC_A_{RUN}"
FIRMA_B = f"TEST_LC_B_{RUN}"
DB = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
CREATED = {"users": [], "raporlar": [], "mek_uygunsuzluklar": [], "notifications": []}


def _mk_user(tag: str, firma: str, telefon: str | None = None, role: str = "inspector") -> dict:
    uid = str(uuid.uuid4())
    pw = "T-" + secrets.token_urlsafe(16)
    email = f"lc_{tag}_{RUN}@example.com"
    DB.users.insert_one({
        "id": uid, "username": f"lc_{tag}_{RUN}", "email": email, "password": _pwd.hash(pw), "role": role,
        "firma_adi": firma, "email_verified": True, "ad": "Deneme", "soyad": f"Kişi{tag}", "telefon": telefon,
        "sehir": "Adana", "profil_resmi": "data:image/png;base64,AAAA", "created_at": datetime.now(timezone.utc).isoformat(),
        "permissions": {"rapor_view": True},
    })
    CREATED["users"].append(uid)
    return {"id": uid, "email": email, "password": pw, "username": f"lc_{tag}_{RUN}", "telefon": telefon}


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
def cleanup():
    # Kayıt yalnız periyodik kontrol firmalarını kabul eder (routers/pk_firmalari.kayit_firmasi_bul)
    DB.pk_firmalari.insert_one({"id": f"lc-{RUN}", "unvan": f"{FIRMA_A} Ltd.", "kisa_ad": FIRMA_A, "aktif": True,
                                "akreditasyonlar": [], "olcu_aletleri": [], "muayene_belgeleri": [], "dosyalar": []})
    yield
    DB.pk_firmalari.delete_one({"id": f"lc-{RUN}"})
    for coll, ids in CREATED.items():
        if ids:
            DB[coll].delete_many({"id": {"$in": ids}})
    DB.denetim_kayitlari.delete_many({"hedef_id": {"$in": CREATED["users"]}})


def _seed_records(u: dict) -> dict:
    """Kullanıcının yazdığı iş kayıtları + bildirim (kimlik kopyalarıyla)."""
    rid, nid, bid = str(uuid.uuid4()), str(uuid.uuid4()), str(uuid.uuid4())
    now = datetime.now(timezone.utc).isoformat()
    DB.raporlar.insert_one({
        "id": rid, "rapor_no": f"TEST-LC-{RUN}-{rid[:6]}", "proje_id": "x", "proje_adi": "x", "sehir": "Adana", "sehir_kodu": "ADA",
        "ekipman_adi": "TEST LC", "kategori": "TEST", "firma": FIRMA_A, "durum": "Aktif", "is_deleted": False,
        "created_by": u["id"], "created_by_username": u["username"],
        "aciklama": f"İletişim: {u['email']} / {u['telefon']}", "created_at": now, "updated_at": now,
    })
    DB.mek_uygunsuzluklar.insert_one({
        "id": nid, "proje_id": "x", "firma_adi": FIRMA_A, "baslik": "TEST LC NCR", "created_by": u["email"],
        "durum_gecmisi": [{"durum": "Acik", "kullanici": u["email"], "tarih": now}], "is_deleted": False,
    })
    DB.notifications.insert_one({"id": bid, "recipient_id": u["id"], "title": "x", "message": "kişisel", "type": "system"})
    CREATED["raporlar"].append(rid)
    CREATED["mek_uygunsuzluklar"].append(nid)
    CREATED["notifications"].append(bid)
    return {"rapor": rid, "ncr": nid, "bildirim": bid}


def _her_yerde_ara(deger: str) -> list:
    """Tüm koleksiyonlarda değeri (alt dize) içeren belgeleri bul."""
    import re
    bulunan = []
    pat = re.compile(re.escape(deger), re.IGNORECASE)
    for c in DB.list_collection_names():
        if c.startswith("system."):
            continue
        for d in DB[c].find({}):
            if pat.search(str(d)):
                bulunan.append((c, d.get("id")))
    return bulunan


# ---------------------------------------------------------------- 1) pasifleştir / aktifleştir

def test_pasiflestir_giris_engellenir_aktiflestir_veriler_yerinde(admin):
    u = _mk_user("pasif", FIRMA_A, "0555 111 22 33")
    rec = _seed_records(u)
    tok = _login(u["email"], u["password"]).json()["access_token"]
    assert requests.get(f"{API}/auth/me", headers=_h(tok)).status_code == 200

    r = requests.post(f"{API}/users/{u['id']}/pasiflestir", json={"gerekce": "işten ayrıldı"}, headers=admin)
    assert r.status_code == 200, r.text
    # açık oturum/token geçersiz, yeni giriş yapılamaz
    me = requests.get(f"{API}/auth/me", headers=_h(tok))
    assert me.status_code == 401 and me.json()["detail"] == "HESAP_PASIF"
    assert _login(u["email"], u["password"]).status_code == 403
    # listede Pasif filtresiyle görünür
    pasifler = requests.get(f"{API}/users", params={"durum": "pasif"}, headers=admin).json()
    assert any(x["id"] == u["id"] and x["hesap_durumu"] == "pasif" for x in pasifler)
    aktifler = requests.get(f"{API}/users", params={"durum": "aktif"}, headers=admin).json()
    assert all(x["id"] != u["id"] for x in aktifler)

    r = requests.post(f"{API}/users/{u['id']}/aktiflestir", json={}, headers=admin)
    assert r.status_code == 200, r.text
    assert _login(u["email"], u["password"]).status_code == 200
    doc = DB.users.find_one({"id": u["id"]})
    assert doc["email"] == u["email"] and doc["telefon"] == u["telefon"]
    assert DB.raporlar.find_one({"id": rec["rapor"]})["created_by_username"] == u["username"]
    # denetim kaydı: hedef e-postası yok, anonim id var, gerekçe var
    k = DB.denetim_kayitlari.find_one({"hedef_id": u["id"], "tip": "kullanici_pasiflestirildi"})
    assert k and k["gerekce"] == "işten ayrıldı" and k["hedef_anon_id"].startswith("#") and "hedef_email" not in k


def test_kendini_pasiflestiremez_ve_yetkisiz_kullanici_yapamaz(admin):
    me = requests.get(f"{API}/auth/me", headers=admin).json()
    assert requests.post(f"{API}/users/{me['id']}/pasiflestir", json={}, headers=admin).status_code == 400
    assert requests.post(f"{API}/users/{me['id']}/sil", json={"email_teyit": me["email"]}, headers=admin).status_code == 400
    a = _mk_user("yetkia", FIRMA_A)
    b = _mk_user("yetkib", FIRMA_B)
    tok = _login(a["email"], a["password"]).json()["access_token"]
    # admin olmayan (başka firma kullanıcısı) pasifleştiremez / silemez
    assert requests.post(f"{API}/users/{b['id']}/pasiflestir", json={}, headers=_h(tok)).status_code == 403
    assert requests.post(f"{API}/users/{b['id']}/sil", json={"email_teyit": b["email"]}, headers=_h(tok)).status_code == 403
    assert DB.users.find_one({"id": b["id"]}).get("hesap_durumu") in (None, "aktif")


def test_anonim_istemci_401():
    assert requests.post(f"{API}/users/x/pasiflestir", json={}).status_code == 401


# ---------------------------------------------------------------- 2) sil (anonimleştir)

def test_sil_eposta_teyidi_zorunlu(admin):
    u = _mk_user("teyit", FIRMA_A)
    r = requests.post(f"{API}/users/{u['id']}/sil", json={"email_teyit": "yanlis@example.com"}, headers=admin)
    assert r.status_code == 400
    assert DB.users.find_one({"id": u["id"]})["email"] == u["email"]


def test_sil_kisisel_veri_kalmaz_is_kayitlari_durur(admin):
    u = _mk_user("sil", FIRMA_A, "0555 999 88 77")
    rec = _seed_records(u)
    r = requests.post(f"{API}/users/{u['id']}/sil", json={"email_teyit": u["email"].upper(), "gerekce": "talep"},
                      headers=admin)
    assert r.status_code == 200, r.text
    etiket = f"Silinmiş kullanıcı #{u['id'].replace('-', '')[:8]}"

    doc = DB.users.find_one({"id": u["id"]})
    assert doc["hesap_durumu"] == "silindi"
    assert doc["username"] == etiket and doc["ad"] == etiket
    for alan in ("soyad", "telefon", "sehir", "profil_resmi", "dogum_tarihi"):
        assert not doc.get(alan), alan
    assert doc["email"] != u["email"]
    assert _login(u["email"], u["password"]).status_code == 401

    # e-posta ve telefon hiçbir koleksiyonda kalmaz
    assert _her_yerde_ara(u["email"]) == []
    assert _her_yerde_ara("0555 999 88 77") == []
    assert _her_yerde_ara(u["username"]) == []

    # iş kayıtları durur, yazar anonim
    rapor = DB.raporlar.find_one({"id": rec["rapor"]})
    assert rapor and rapor["created_by"] == u["id"] and rapor["created_by_username"] == etiket
    ncr = DB.mek_uygunsuzluklar.find_one({"id": rec["ncr"]})
    assert ncr and ncr["created_by"] == etiket and ncr["durum_gecmisi"][0]["kullanici"] == etiket
    # kişisel bildirim silinir
    assert DB.notifications.find_one({"id": rec["bildirim"]}) is None
    # listede "Silinmiş" filtresi
    silinmis = requests.get(f"{API}/users", params={"durum": "silindi"}, headers=admin).json()
    assert any(x["id"] == u["id"] for x in silinmis)
    # geri alınamaz
    assert requests.post(f"{API}/users/{u['id']}/aktiflestir", json={}, headers=admin).status_code == 400
    k = DB.denetim_kayitlari.find_one({"hedef_id": u["id"], "tip": "kullanici_silindi_anonimlestirildi"})
    assert k and k["gerekce"] == "talep"


def test_eski_toplu_ham_silme_kalkti(admin):
    u = _mk_user("toplu", FIRMA_A)
    assert requests.post(f"{API}/users/bulk-delete", json=[u["id"]], headers=admin).status_code in (404, 405, 422)
    r = requests.post(f"{API}/users/bulk-pasiflestir", json={"user_ids": [u["id"]]}, headers=admin)
    assert r.status_code == 200 and r.json()["pasiflestirilen"] == 1
    assert DB.users.find_one({"id": u["id"]})["hesap_durumu"] == "pasif"


# ---------------------------------------------------------------- 3) 30 gün planlı silme

def test_30_gun_planli_silme_iptal_ve_otomatik(admin):
    u = _mk_user("plan", FIRMA_A, "0555 444 33 22")
    r = requests.post(f"{API}/users/{u['id']}/sil", json={"email_teyit": u["email"], "bekleme_gun": 30}, headers=admin)
    assert r.status_code == 200, r.text
    doc = DB.users.find_one({"id": u["id"]})
    assert doc["hesap_durumu"] == "silinmek_uzere"
    kalan = datetime.fromisoformat(doc["silme_tarihi"]) - datetime.now(timezone.utc)
    assert timedelta(days=29) < kalan <= timedelta(days=30)
    assert _login(u["email"], u["password"]).status_code == 403
    uzere = requests.get(f"{API}/users", params={"durum": "silinmek_uzere"}, headers=admin).json()
    assert any(x["id"] == u["id"] for x in uzere)

    # iptal → pasif kalır, kişisel veri durur
    assert requests.post(f"{API}/users/{u['id']}/silme-iptal", json={}, headers=admin).status_code == 200
    doc = DB.users.find_one({"id": u["id"]})
    assert doc["hesap_durumu"] == "pasif" and doc["email"] == u["email"] and not doc.get("silme_tarihi")

    # yeniden planla, süreyi geçmişe çek, zamanlayıcı işini çalıştır
    requests.post(f"{API}/users/{u['id']}/sil", json={"email_teyit": u["email"], "bekleme_gun": 30}, headers=admin)
    DB.users.update_one({"id": u["id"]}, {"$set": {"silme_tarihi": (datetime.now(timezone.utc) - timedelta(minutes=1)).isoformat()}})

    import sys
    sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
    from motor.motor_asyncio import AsyncIOMotorClient
    from services.user_lifecycle import zamani_gelenleri_sil

    async def _calistir():
        client = AsyncIOMotorClient(os.environ["MONGO_URL"])
        try:
            return await zamani_gelenleri_sil(client[os.environ["DB_NAME"]])
        finally:
            client.close()

    assert asyncio.run(_calistir()) >= 1
    doc = DB.users.find_one({"id": u["id"]})
    assert doc["hesap_durumu"] == "silindi" and doc["email"] != u["email"] and not doc.get("telefon")
    k = DB.denetim_kayitlari.find_one({"hedef_id": u["id"], "tip": "kullanici_silindi_anonimlestirildi"})
    assert k and k["yapan_id"] == "sistem"


# ---------------------------------------------------------------- 4) kullanıcının silme talebi

def test_silme_talebi_yoneticiye_duser(admin):
    u = _mk_user("talep", FIRMA_A)
    tok = _login(u["email"], u["password"]).json()["access_token"]
    r = requests.post(f"{API}/users/me/silme-talebi", json={"gerekce": "ayrılıyorum"}, headers=_h(tok))
    assert r.status_code == 200 and r.json()["talep"]["durum"] == "bekliyor"
    assert requests.get(f"{API}/users/me/silme-talebi", headers=_h(tok)).json()["talep"]["durum"] == "bekliyor"
    talepler = requests.get(f"{API}/users/silme-talepleri", headers=admin).json()["talepler"]
    assert any(t["id"] == u["id"] for t in talepler)
    # yalnız admin listeler
    assert requests.get(f"{API}/users/silme-talepleri", headers=_h(tok)).status_code == 403
    # admin talebi kapatır; kullanıcı silinmez
    assert requests.post(f"{API}/users/{u['id']}/silme-talebi-reddet", json={}, headers=admin).status_code == 200
    assert DB.users.find_one({"id": u["id"]})["silme_talebi"]["durum"] == "reddedildi"
    talepler = requests.get(f"{API}/users/silme-talepleri", headers=admin).json()["talepler"]
    assert all(t["id"] != u["id"] for t in talepler)
    DB.notifications.delete_many({"sender_id": u["id"]})


# ---------------------------------------------------------------- 5) bekleyen başvuruyu reddet

def test_reddedilen_basvurunun_kisisel_verisi_hemen_silinir(admin):
    email = f"lc_basvuru_{RUN}@example.com"
    pw = "T-" + secrets.token_urlsafe(16)
    r = requests.post(f"{API}/auth/register", json={"username": f"lc_basvuru_{RUN}", "email": email, "password": pw,
                                                     "password_confirm": pw, "firma_adi": FIRMA_A, "telefon": "0555 777 66 55"})
    assert r.status_code == 200, r.text
    uid = DB.users.find_one({"email": email})["id"]
    CREATED["users"].append(uid)
    r = requests.delete(f"{API}/auth/admin/pending-users/{uid}/reject", headers=admin)
    assert r.status_code == 200, r.text
    assert DB.users.find_one({"id": uid}) is None
    assert _her_yerde_ara(email) == []          # bildirimler + ret listesi dahil
    assert _her_yerde_ara("0555 777 66 55") == []
    import sys
    sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
    from services.user_lifecycle import email_hash
    kayit = DB.rejected_registrations.find_one({"email_hash": email_hash(email)})
    assert kayit and kayit["count"] == 1
    DB.rejected_registrations.delete_one({"email_hash": email_hash(email)})
