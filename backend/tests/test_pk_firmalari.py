"""
Periyodik kontrol firmaları — routers/pk_firmalari.py

Yalnız platform admin okur/yazar (anonim 401, firma kullanıcısı 403). Tarih ve alan doğrulaması,
logo/belge yükleme ve indirme, kayda bağlanmayan dosyanın kayıtta silinmesi, firma silinince dosyaların silinmesi.
Test verisi: yalnızca @example.com; şifreler çalışma anında üretilir; geçici admin kullanılır.
"""
from __future__ import annotations

import os
import secrets
import sys
import uuid
from datetime import datetime, timezone

import gridfs
import pytest
import requests
from bson import ObjectId
from pymongo import MongoClient

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _helpers import _pwd  # noqa: E402

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "http://localhost:8001").rstrip("/")
API = f"{BASE_URL}/api"
P = f"{API}/pk-firmalari"
RUN = uuid.uuid4().hex[:8]
_db = MongoClient(os.environ.get("MONGO_URL", "mongodb://localhost:27017"))[os.environ.get("DB_NAME", "test_database")]
PNG = bytes.fromhex("89504e470d0a1a0a0000000d4948445200000001000000010806000000"
                    "1f15c4890000000d4944415478da63f8cfc0f01f0005000201a2e3a2a40000000049454e44ae426082")
PDF = b"%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n"


def _now():
    return datetime.now(timezone.utc).isoformat()


def _kullanici(anahtar, role, firma):
    pw = secrets.token_urlsafe(18)
    uid = str(uuid.uuid4())
    email = f"test-pkf-{anahtar}-{RUN}@example.com"
    _db.users.insert_one({"id": uid, "username": f"pkf-{anahtar}-{RUN}", "email": email, "password": _pwd.hash(pw),
                          "role": role, "firma_adi": firma, "email_verified": True, "is_approved": True,
                          "permissions": {"periyodik_view": True, "periyodik_create": True}, "created_at": _now()})
    r = requests.post(f"{API}/auth/login", json={"email": email, "password": pw}, timeout=30)
    assert r.status_code == 200, r.text[:200]
    s = requests.Session()
    s.headers["Authorization"] = f"Bearer {r.json()['access_token']}"
    return uid, s


@pytest.fixture(scope="module")
def env():
    admin_id, admin = _kullanici("admin", "admin", None)
    uye_id, uye = _kullanici("uye", "inspector", f"TEST_PKF_{RUN}")
    yield {"admin": admin, "uye": uye}
    for d in _db.pk_firmalari.find({"unvan": {"$regex": f"{RUN}$"}}):
        fs = gridfs.GridFS(_db, collection="pk_firma")
        for f in d.get("dosyalar") or []:
            try:
                fs.delete(ObjectId(f["oid"]))
            except Exception:
                pass
    _db.pk_firmalari.delete_many({"unvan": {"$regex": f"{RUN}$"}})
    _db.users.delete_many({"id": {"$in": [admin_id, uye_id]}})
    _db.user_sessions.delete_many({"user_id": {"$in": [admin_id, uye_id]}})


def _ok(r, what):
    assert r.status_code == 200, f"{what}: {r.status_code} {r.text[:300]}"
    return r.json()


def _gridfs_var(oid):
    return _db["pk_firma.files"].find_one({"_id": ObjectId(oid)}) is not None


def test_pk_firmalari(env):
    admin, uye, anon = env["admin"], env["uye"], requests.Session()
    govde = {"unvan": f"Örnek Muayene Ltd. {RUN}", "eposta": "Bilgi@Example.com", "telefon": "0212 000 00 00",
             "vergi_no": "1234567890", "akreditasyonlar": [], "olcu_aletleri": [], "muayene_belgeleri": []}

    # Yetki: yalnız platform admin
    assert anon.get(P).status_code == 401
    assert uye.get(P).status_code == 403
    assert uye.post(P, json=govde).status_code == 403

    # Doğrulama
    assert admin.post(P, json={**govde, "eposta": "x"}).status_code == 422
    assert admin.post(P, json={**govde, "vergi_no": "12"}).status_code == 422
    assert admin.post(P, json={**govde, "mersis_no": "123"}).status_code == 422
    assert admin.post(P, json={**govde, "olcu_aletleri": [{"alet_adi": "Multimetre", "kalibrasyon_tarihi": "x"}]}).status_code == 422
    assert admin.post(P, json={**govde, "muayene_belgeleri": [{"ekipman_grubu": "Kaldırma", "baslangic_tarihi": "2026-05-01",
                                                               "gecerlilik_tarihi": "2026-01-01"}]}).status_code == 422

    f = _ok(admin.post(P, json=govde), "oluştur")
    fid = f["id"]
    assert f["eposta"] == "bilgi@example.com" and f["dosyalar"] == []
    assert uye.get(f"{P}/{fid}").status_code == 403

    # Dosyalar
    assert admin.post(f"{P}/{fid}/dosyalar", files={"dosya": ("a.pdf", PDF, "application/pdf")}, data={"tur": "logo"}).status_code == 400
    assert admin.post(f"{P}/{fid}/dosyalar", files={"dosya": ("a.exe", b"MZ", "application/octet-stream")}).status_code == 400
    assert uye.post(f"{P}/{fid}/dosyalar", files={"dosya": ("l.png", PNG, "image/png")}, data={"tur": "logo"}).status_code == 403
    logo = _ok(admin.post(f"{P}/{fid}/dosyalar", files={"dosya": ("logo.png", PNG, "image/png")}, data={"tur": "logo"}), "logo")
    belge = _ok(admin.post(f"{P}/{fid}/dosyalar", files={"dosya": ("türkak.pdf", PDF, "application/pdf")}), "belge")
    bos = _ok(admin.post(f"{P}/{fid}/dosyalar", files={"dosya": ("fazla.pdf", PDF, "application/pdf")}), "kullanılmayan")
    oidler = {x["id"]: x["oid"] for x in _db.pk_firmalari.find_one({"id": fid})["dosyalar"]}

    r = admin.get(f"{P}/{fid}/dosyalar/{logo['id']}")
    assert r.status_code == 200 and r.headers["content-type"] == "image/png" and r.content == PNG
    assert uye.get(f"{P}/{fid}/dosyalar/{logo['id']}").status_code == 403
    assert anon.get(f"{P}/{fid}/dosyalar/{logo['id']}").status_code == 401

    # Başka firmanın dosyasına bağlanamaz
    assert admin.put(f"{P}/{fid}", json={**govde, "logo_dosya_id": "yok"}).status_code == 422

    tam = {**govde, "logo_dosya_id": logo["id"],
           "akreditasyonlar": [{"akreditasyon_no": "AB-0000-M", "tip": "A", "kapsam": "Kaldırma ekipmanları",
                                "baslangic_tarihi": "2025-01-01", "gecerlilik_tarihi": "2029-01-01", "dosya_id": belge["id"]}],
           "olcu_aletleri": [{"alet_adi": "Topraklama ölçer", "seri_no": "SN1", "kalibrasyon_tarihi": "2026-03-01",
                              "gecerlilik_tarihi": "2027-03-01"}],
           "muayene_belgeleri": [{"ekipman_grubu": "Kaldırma ve İletme Ekipmanları", "belge_no": "EM-1",
                                  "gecerlilik_tarihi": "2027-06-30"}]}
    g = _ok(admin.put(f"{P}/{fid}", json=tam), "güncelle")
    assert g["akreditasyonlar"][0]["standart"] == "TS EN ISO/IEC 17020" and g["akreditasyonlar"][0]["id"]
    assert g["olcu_aletleri"][0]["id"] and g["muayene_belgeleri"][0]["id"]
    assert {x["id"] for x in g["dosyalar"]} == {logo["id"], belge["id"]}       # bağlanmayan dosya silindi
    assert not _gridfs_var(oidler[bos["id"]]) and _gridfs_var(oidler[logo["id"]])
    assert "oid" not in g["dosyalar"][0]
    assert any(x["id"] == fid for x in _ok(admin.get(P), "liste"))

    # Mükerrer: aynı unvan / kısa ad (büyük-küçük harf, Türkçe karakter duyarsız) → 409
    _ok(admin.put(f"{P}/{fid}", json={**tam, "kisa_ad": f"Kısa{RUN}"}), "kısa ad")
    assert admin.post(P, json={**govde, "unvan": govde["unvan"].upper()}).status_code == 409
    r = admin.post(P, json={**govde, "unvan": f"Başka Ltd. {RUN}", "kisa_ad": f"KISA{RUN}"})
    assert r.status_code == 409 and "kayıtlı" in r.json()["detail"]
    assert admin.post(P, json={**govde, "unvan": f"kisa{RUN}"}).status_code == 409     # yeni unvan = eski kısa ad
    iki = _ok(admin.post(P, json={**govde, "unvan": f"İkinci Firma {RUN}"}), "ikinci")
    assert admin.put(f"{P}/{iki['id']}", json={**govde, "unvan": f"İkinci Firma {RUN}", "kisa_ad": f"kısa{RUN}"}).status_code == 409
    _ok(admin.put(f"{P}/{fid}", json={**tam, "kisa_ad": f"Kısa{RUN}"}), "kendisiyle çakışmaz")
    _ok(admin.delete(f"{P}/{iki['id']}"), "ikinciyi sil")

    # Silme: firma ve dosyaları gider
    assert uye.delete(f"{P}/{fid}").status_code == 403
    _ok(admin.delete(f"{P}/{fid}"), "sil")
    assert admin.get(f"{P}/{fid}").status_code == 404
    assert not _gridfs_var(oidler[logo["id"]]) and not _gridfs_var(oidler[belge["id"]])


def _kayit(firma, ek=""):
    r = requests.get(f"{API}/yasal/public/metinler", timeout=20)
    onaylar = [{"surum_id": m["id"], "islem": "okundu" if m["onay_tipi"] == "okundu" else "onay"}
               for m in r.json() if m["onay_tipi"] != "yok"]
    pw = "T-" + secrets.token_urlsafe(16)
    ad = f"pkfkayit{ek}{RUN}"
    return requests.post(f"{API}/auth/register", timeout=30, json={
        "username": ad, "email": f"{ad}@example.com", "password": pw, "password_confirm": pw,
        "firma_adi": firma, "onaylar": onaylar})


def test_kayit_yalniz_pk_firmasi(env):
    """Kayıtta firma adı aktif bir periyodik kontrol firmasıyla eşleşmeli; kısa ad ya da unvanın başı yeterli."""
    kisa = f"Kayitfirma{RUN}"
    _db.pk_firmalari.insert_many([
        {"id": f"k1-{RUN}", "unvan": f"{kisa} Mühendislik Ltd. Şti. {RUN}", "kisa_ad": kisa, "aktif": True},
        {"id": f"k2-{RUN}", "unvan": f"Ünvanlı{RUN} Muayene A.Ş. {RUN}", "kisa_ad": None, "aktif": True},
        {"id": f"k3-{RUN}", "unvan": f"Pasif{RUN} Ltd. {RUN}", "kisa_ad": f"Pasif{RUN}", "aktif": False},
    ])
    try:
        assert _kayit(f"Olmayan Firma {RUN}").status_code == 400
        assert _kayit(f"Pasif{RUN}", "p").status_code == 400
        assert _kayit("k", "t").status_code == 400

        # Kısa ad, büyük/küçük harf duyarsız → kullanıcıya kısa ad yazılır
        assert _kayit(kisa.upper(), "a").status_code == 200, "kısa ad"
        assert _db.users.find_one({"username": f"pkfkayita{RUN}"})["firma_adi"] == kisa
        # Unvanın baştaki kelimesi yeterli (kısa adı olmayan firma) → unvan yazılır
        assert _kayit(f"ünvanlı{RUN}", "b").status_code == 200, "unvan başı"
        assert _db.users.find_one({"username": f"pkfkayitb{RUN}"})["firma_adi"] == f"Ünvanlı{RUN} Muayene A.Ş. {RUN}"
    finally:
        _db.pk_firmalari.delete_many({"id": {"$in": [f"k1-{RUN}", f"k2-{RUN}", f"k3-{RUN}"]}})
        for u in _db.users.find({"username": {"$regex": f"^pkfkayit.*{RUN}$"}}, {"id": 1}):
            _db.user_consents.delete_many({"user_id": u["id"]})
            _db.users.delete_one({"id": u["id"]})
        _db.notifications.delete_many({"message": {"$regex": f"pkfkayit.*{RUN}"}})


def test_projenin_olcu_aletleri(env):
    """Ekipman formu: projenin firmasıyla eşleşen PK firmasının ölçü aletleri; başka firmanın projesi 404."""
    admin, uye, anon = env["admin"], env["uye"], requests.Session()
    firma = f"TEST_PKF_{RUN}"
    _db.pk_firmalari.insert_one({"id": f"oa-{RUN}", "unvan": f"Ölçü Firması Ltd. {RUN}", "kisa_ad": firma.lower(), "aktif": True,
                                 "olcu_aletleri": [
                                     {"id": "a1", "alet_adi": "Yük hücresi", "marka_model": "X", "seri_no": "S1",
                                      "kalibrasyon_tarihi": "2026-01-01", "gecerlilik_tarihi": "2099-01-01"},
                                     {"id": "a2", "alet_adi": "Eski metre", "kalibrasyon_tarihi": "2020-01-01",
                                      "gecerlilik_tarihi": "2021-01-01"}]})
    p1, p2 = f"oa-p1-{RUN}", f"oa-p2-{RUN}"
    _db.projeler.insert_many([{"id": p1, "proje_adi": f"OA1 {RUN}", "firma_adi": firma, "created_at": _now()},
                              {"id": p2, "proje_adi": f"OA2 {RUN}", "firma_adi": f"BASKA_{RUN}", "created_at": _now()}])
    try:
        U = f"{P}/olcu-aletleri"
        assert anon.get(U, params={"proje_id": p1}).status_code == 401
        d = _ok(uye.get(U, params={"proje_id": p1}), "üye kendi projesi")
        assert d["firma"] == f"Ölçü Firması Ltd. {RUN}" and len(d["aletler"]) == 2
        a1, a2 = d["aletler"]
        assert a1 == {"alet": "Yük hücresi", "marka_seri": "X / S1", "kalibrasyon_tarihi": "2026-01-01",
                      "gecerlilik_tarihi": "2099-01-01", "suresi_dolmus": False}
        assert a2["suresi_dolmus"] is True and a2["marka_seri"] is None
        assert uye.get(U, params={"proje_id": p2}).status_code == 404          # başka firmanın projesi
        assert _ok(admin.get(U, params={"proje_id": p1}), "admin")["aletler"]
        assert d["kaynak"] == "yetkili"          # üyenin firması bu PK firması → muayeneyi yapan firma
        assert _ok(admin.get(U, params={"proje_id": p2}), "eşleşmeyen")["aletler"] == []
        # Müşteri Portalı'nda p2'nin firmasına PK firması atanınca o firmanın aletleri gelir
        kart = _ok(admin.post(f"{API}/portal/admin/firmalar",
                              json={"firma_adi": f"BASKA_{RUN}", "isyeri_unvani": "Başka A.Ş.", "adres": "Test adresi 1",
                                     "yetkili_ad": "Test Yetkili", "yetkili_email": "yetkili@example.com",
                                     "yetkili_telefon": "05001112233", "pk_firma_id": f"oa-{RUN}"}), "kart")
        d2 = _ok(admin.get(U, params={"proje_id": p2}), "atama")
        assert d2["kaynak"] == "atama" and d2["firma"] == f"Ölçü Firması Ltd. {RUN}" and len(d2["aletler"]) == 2
        liste = _ok(admin.get(f"{API}/portal/admin/firmalar"), "liste")
        assert next(x for x in liste if x["ad"] == f"BASKA_{RUN}")["kart"]["pk_firma_adi"] == firma.lower()
        assert admin.put(f"{API}/portal/admin/firmalar/{kart['id']}",
                         json={**{k: kart[k] for k in ("isyeri_unvani", "adres", "yetkili_ad", "yetkili_email", "yetkili_telefon")},
                               "pk_firma_id": "yok"}).status_code == 422
        # Platform admin'e PK firması ataması (yalnız admin'de tutulur; olmayan firma 422)
        a2 = str(uuid.uuid4())
        _db.users.insert_one({"id": a2, "username": f"pkf-a2-{RUN}", "email": f"test-pkf-a2-{RUN}@example.com",
                              "password": "x", "role": "admin", "firma_adi": None, "email_verified": True,
                              "created_at": _now()})
        assert admin.put(f"{API}/users/{a2}", json={"pk_firma_id": "yok"}).status_code == 422
        assert _ok(admin.put(f"{API}/users/{a2}", json={"pk_firma_id": f"oa-{RUN}"}), "admin pk")["pk_firma_id"] == f"oa-{RUN}"
        _db.users.update_one({"id": a2}, {"$set": {"yetkili_bilgileri": {"oda_sicil_no": "1", "brans": "Mak"}}})
        _db.users.update_one({"username": f"pkf-uye-{RUN}"}, {"$set": {"yetkili_bilgileri": {"oda_sicil_no": "2", "brans": "Elk"}}})
        f = next(x for x in _ok(admin.get(P), "liste") if x["id"] == f"oa-{RUN}")
        assert {y["id"] for y in f["yetkililer"]} >= {a2} and any(not y["admin"] for y in f["yetkililer"])
        assert _ok(admin.put(f"{API}/users/{a2}", json={"pk_firma_id": ""}), "kaldır")["pk_firma_id"] is None
        _db.users.delete_one({"id": a2})
    finally:
        _db.portal_firmalari.delete_many({"firma_adi": f"BASKA_{RUN}"})
        _db.pk_firmalari.delete_one({"id": f"oa-{RUN}"})
        _db.projeler.delete_many({"id": {"$in": [p1, p2]}})
