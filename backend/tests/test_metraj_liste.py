"""Metraj listeleri / kalemleri / düzeltme geçmişi (manuel metraj yeni modeli).

Kurulum: A ve B firması; A'da proje mühendisi (tüm izinler, "Metraj Düzeltme ve Onay" dahil), saha kullanıcısı
(metraj görüntüle + ekle), görüntüleyici; B kullanıcısı, firmasız kullanıcı, platform admin (TEST_ADMIN_*).
Şifreler çalışma anında üretilir.

Kabul ölçütleri:
  - Eski metraj kayıtları yeni yapıda görünür, miktarları değişmez; geçiş tekrar çalıştırılınca çoğalmaz.
  - Sebepsiz düzeltme kaydedilmez; geçmiş her değişikliği gösterir; geri alma çalışır ve geçmişe eklenir.
  - Onaylı listede düzeltme → kontrolde + revizyon +1.
  - Başka firmanın kullanıcısı liste/kalem id'si bilse de 403/404 alır.
  - Çevrimdışı kuyruk: kalem ekleme/düzeltme/geri alma senkronize olur; arada değişen kalem ezilmez (çakışma).
"""
from __future__ import annotations

import asyncio
import os
import secrets
import uuid
from datetime import datetime, timezone

import pytest
import requests
from pymongo import MongoClient

from _creds import TEST_ADMIN_EMAIL as ADMIN_EMAIL, TEST_ADMIN_PASSWORD as ADMIN_PASSWORD
from _helpers import _pwd

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "http://localhost:8001").rstrip("/")
API = f"{BASE_URL}/api"
M = f"{API}/metraj"
RUN = uuid.uuid4().hex[:8]
FIRMA_A = f"TEST_MTR_A_{RUN}"
FIRMA_B = f"TEST_MTR_B_{RUN}"
DENY = (403, 404)

_db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]


def _now():
    return datetime.now(timezone.utc).isoformat()


def _ok(r, what):
    assert r.status_code in (200, 201), f"{what}: {r.status_code} {r.text[:400]}"
    return r.json()


def _kullanici(anahtar, firma, izinler):
    email = f"test-mtr-{anahtar}-{RUN}@example.com"
    pw = secrets.token_urlsafe(18)
    uid = str(uuid.uuid4())
    _db.users.insert_one({
        "id": uid, "username": f"mtr-{anahtar}-{RUN}", "email": email, "password": _pwd.hash(pw),
        "role": "inspector", "firma_adi": firma, "email_verified": True, "is_approved": True,
        "permissions": izinler, "created_at": _now(),
    })
    r = requests.post(f"{API}/auth/login", json={"email": email, "password": pw}, timeout=30)
    assert r.status_code == 200, r.text[:200]
    s = requests.Session()
    s.headers["Authorization"] = f"Bearer {r.json()['access_token']}"
    return uid, s


def _batch(s, *ops):
    r = s.post(f"{API}/sync/batch", json={"operations": list(ops)}, timeout=30)
    assert r.status_code == 200, r.text
    return r.json()["results"]


def _op(entity, data, **kw):
    return {"op_id": str(uuid.uuid4()), "entity": entity, "action": "create", "data": data, **kw}


@pytest.fixture(scope="module")
def env():
    from services.permissions import PERMISSION_KEYS, default_permissions
    hepsi = {k: True for k in PERMISSION_KEYS}
    saha = {**default_permissions(), "metraj_view": True, "metraj_create": True}
    ctx = {"pA": str(uuid.uuid4()), "pB": str(uuid.uuid4())}
    _db.projeler.insert_many([
        {"id": ctx["pA"], "proje_adi": f"TEST_MTR_A_{RUN}", "firma_adi": FIRMA_A, "durum": "Aktif", "created_at": _now()},
        {"id": ctx["pB"], "proje_adi": f"TEST_MTR_B_{RUN}", "firma_adi": FIRMA_B, "durum": "Aktif", "created_at": _now()},
    ])
    uids, u = [], {}
    for anahtar, firma, izin in (("muh", FIRMA_A, hepsi), ("saha", FIRMA_A, saha),
                                 ("gor", FIRMA_A, default_permissions()), ("B", FIRMA_B, hepsi), ("N", None, hepsi)):
        uid, s = _kullanici(anahtar.lower(), firma, izin)
        uids.append(uid)
        u[anahtar] = s
    r = requests.post(f"{API}/auth/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD}, timeout=30)
    assert r.status_code == 200, r.text[:200]
    u["admin"] = requests.Session()
    u["admin"].headers["Authorization"] = f"Bearer {r.json()['access_token']}"
    u["anon"] = requests.Session()
    ctx["u"] = u
    yield ctx
    for coll in ("metraj_listeleri", "metraj_kalemleri", "metraj_duzeltmeleri", "metraj_cetvelleri"):
        _db[coll].delete_many({"firma_adi": {"$in": [FIRMA_A, FIRMA_B]}})
    _db.projeler.delete_many({"id": {"$in": [ctx["pA"], ctx["pB"]]}})
    _db.users.delete_many({"id": {"$in": uids}})
    _db.user_sessions.delete_many({"user_id": {"$in": uids}})


def _liste(s, proje_id, **kw):
    return _ok(s.post(f"{M}/listeler", json={"proje_id": proje_id, "sistem": "Isıtma", "blok_tipi": "A1", **kw}),
               "liste oluştur")


def _kalem(s, liste_id, **kw):
    govde = {"malzeme": "Siyah çelik boru", "cap": '1"', "birim": "m", "proje_miktari": 10, **kw}
    return _ok(s.post(f"{M}/listeler/{liste_id}/kalemler", json={"kalemler": [govde]}), "kalem ekle")["eklenen"][0]


# ------------------------------------------------------------------ çap

@pytest.mark.parametrize("girdi,beklenen", [
    ('1 1/4"', '1¼"'), ("1¼''", '1¼"'), ('1¼"', '1¼"'), ("1-1/4 inç", '1¼"'), ("1/2", '½"'), ("½''", '½"'),
    ("3/4", '¾"'), ('2 1/2"', '2½"'), ('2½"', '2½"'), ('2"', '2"'), ("dn 50", "DN50"), ("DN50", "DN50"),
    ("ø110", "Ø110"), ("Ø 110 mm", "Ø110"), ("", ""), ("PE-X 16x2", "PE-X 16x2"),
])
def test_cap_normalizasyonu(girdi, beklenen):
    from services.metraj_cap import normalize_cap
    assert normalize_cap(girdi) == beklenen


# ------------------------------------------------------------------ liste ve kalem

def test_liste_ve_hizli_giris(env):
    u = env["u"]
    liste = _liste(u["saha"], env["pA"], blok_adedi=3)
    assert liste["firma_adi"] == FIRMA_A and liste["durum"] == "taslak" and liste["revizyon"] == 0
    assert liste["varsayilan_fire_orani"] == 10
    # Aynı malzemeden birden çok çap tek seferde; farklı yazımlar aynı çap
    idler = [str(uuid.uuid4()) for _ in range(3)]
    govde = {"kalemler": [
        {"id": idler[0], "bolum": "Kolonlar", "malzeme": "PPRC boru", "cap": "1 1/4\"", "birim": "m", "proje_miktari": 12},
        {"id": idler[1], "bolum": "Kolonlar", "malzeme": "PPRC boru", "cap": "1¼''", "birim": "m", "proje_miktari": 8},
        {"id": idler[2], "bolum": "Kazan dairesi", "malzeme": "Kollektör", "birim": "adet", "proje_miktari": 1,
         "guven": "ölçülemez"},
    ]}
    r = _ok(u["saha"].post(f"{M}/listeler/{liste['id']}/kalemler", json=govde), "hızlı giriş")
    assert len(r["eklenen"]) == 3
    assert {k["cap"] for k in r["eklenen"][:2]} == {'1¼"'}
    k0 = r["eklenen"][0]
    assert k0["gecerli_miktar"] == 12 and k0["fire_orani"] == 10 and k0["fire_dahil"] == pytest.approx(13.2)
    assert k0["kaynak"] == "manuel" and k0["duzeltilmis_miktar"] is None
    # Tekrar gönderim (çevrimdışı yeniden deneme) çoğaltmaz
    r2 = _ok(u["saha"].post(f"{M}/listeler/{liste['id']}/kalemler", json=govde), "tekrar")
    assert r2["eklenen"] == [] and r2["mevcut"] == 3
    d = _ok(u["gor"].get(f"{M}/listeler/{liste['id']}"), "detay")
    assert d["liste"]["kalem_sayisi"] == 3 and d["liste"]["olculemez_sayisi"] == 1
    pprc = next(o for o in d["ozet"] if o["malzeme"] == "PPRC boru")
    assert pprc["gecerli"] == 20 and pprc["fire_dahil"] == pytest.approx(22) and pprc["toplam_blok"] == pytest.approx(66)
    kart = next(l for l in _ok(u["gor"].get(f"{M}/listeler", params={"proje_id": env["pA"], "sistem": "Isıtma"}), "liste")
                if l["id"] == liste["id"])
    assert (kart["kalem_sayisi"], kart["duzeltilmis_sayisi"], kart["olculemez_sayisi"]) == (3, 0, 1)
    # Görüntüleyici ekleyemez, geçersiz birim reddedilir
    assert u["gor"].post(f"{M}/listeler/{liste['id']}/kalemler", json=govde).status_code == 403
    assert u["saha"].post(f"{M}/listeler/{liste['id']}/kalemler",
                          json={"kalemler": [{"malzeme": "x", "birim": "m²"}]}).status_code == 422
    assert _ok(u["gor"].get(f"{M}/oneriler"), "öneriler")["duzeltme_yetkisi"] is False
    assert u["gor"].get(f"{M}/listeler/{liste['id']}/excel").status_code == 200


def test_duzeltme_sebep_gecmis_ve_geri_alma(env):
    u = env["u"]
    liste = _liste(u["muh"], env["pA"])
    k = _kalem(u["saha"], liste["id"])
    url = f"{M}/kalemler/{k['id']}"
    # Saha kullanıcısı düzeltemez; sebepsiz / kısa sebep kaydedilmez
    assert u["saha"].post(f"{url}/duzelt", json={"duzeltilmis_miktar": 5, "sebep": "yerinde ölçüldü"}).status_code == 403
    assert u["muh"].post(f"{url}/duzelt", json={"duzeltilmis_miktar": 5}).status_code == 422
    assert u["muh"].post(f"{url}/duzelt", json={"duzeltilmis_miktar": 5, "sebep": " abc "}).status_code == 422
    assert _db.metraj_duzeltmeleri.count_documents({"kalem_id": k["id"]}) == 0
    # proje_miktari düzeltme ucuyla değiştirilemez (alan yok sayılır → değişiklik yok)
    assert u["muh"].post(f"{url}/duzelt", json={"proje_miktari": 99, "sebep": "deneme sebebi"}).status_code == 422

    k1 = _ok(u["muh"].post(f"{url}/duzelt", json={"duzeltilmis_miktar": 5, "sebep": "Sahada 5 m ölçüldü"}), "d1")["kalem"]
    assert (k1["proje_miktari"], k1["duzeltilmis_miktar"], k1["gecerli_miktar"]) == (10, 5, 5)
    k2 = _ok(u["muh"].post(f"{url}/duzelt", json={"duzeltilmis_miktar": 7, "cap": "1 1/4", "sebep": "Kolon uzatıldı"}),
             "d2")["kalem"]
    assert k2["gecerli_miktar"] == 7 and k2["cap"] == '1¼"'
    g = _ok(u["gor"].get(f"{url}/gecmis"), "geçmiş")
    assert len(g["kayitlar"]) == 3  # d1 (miktar) + d2 (miktar, çap)
    son = next(x for x in g["kayitlar"] if x["alan"] == "duzeltilmis_miktar" and x["yeni_deger"] == 7)
    assert son["eski_deger"] == 5 and son["sebep"] == "Kolon uzatıldı" and son["kullanici_adi"]
    assert g["geri_alinabilir"] and g["geri_alinacak_deger"] == 5

    # Geri alma zinciri: 7 → 5 → null; kayıtlar silinmez, yenileri eklenir
    assert _ok(u["muh"].post(f"{url}/geri-al", json={}), "geri al 1")["kalem"]["duzeltilmis_miktar"] == 5
    kg = _ok(u["muh"].post(f"{url}/geri-al", json={"sebep": "Proje ölçüsü geçerli"}), "geri al 2")["kalem"]
    assert kg["duzeltilmis_miktar"] is None and kg["gecerli_miktar"] == 10
    assert u["muh"].post(f"{url}/geri-al", json={}).status_code == 422
    g2 = _ok(u["gor"].get(f"{url}/gecmis"), "geçmiş 2")
    assert len(g2["kayitlar"]) == 5
    assert sum(1 for x in g2["kayitlar"] if x.get("geri_alinan_id")) == 2
    assert g2["kayitlar"][0]["sebep"] == "Proje ölçüsü geçerli"
    # Geçmişi değiştiren/silen uç yok
    assert u["admin"].delete(f"{M}/duzeltmeler/{g2['kayitlar'][0]['id']}").status_code in (404, 405)
    # Düzeltme geçmişi olan kalem silinemez
    assert u["saha"].delete(url).status_code == 409


def test_onayli_listede_duzeltme_revizyon(env):
    u = env["u"]
    liste = _liste(u["saha"], env["pA"])
    k = _kalem(u["saha"], liste["id"])
    assert u["saha"].put(f"{M}/listeler/{liste['id']}/durum", json={"durum": "kontrolde"}).status_code == 200
    assert u["saha"].put(f"{M}/listeler/{liste['id']}/durum", json={"durum": "onaylı"}).status_code == 403
    l1 = _ok(u["muh"].put(f"{M}/listeler/{liste['id']}/durum", json={"durum": "onaylı"}), "onay")["liste"]
    assert l1["durum"] == "onaylı" and l1["onay_bilgisi"]["kullanici_adi"]
    # Onaylı listeye saha kullanıcısı kalem ekleyemez
    assert u["saha"].post(f"{M}/listeler/{liste['id']}/kalemler", json={"kalemler": [{"malzeme": "x"}]}).status_code == 403
    _ok(u["muh"].post(f"{M}/kalemler/{k['id']}/duzelt", json={"duzeltilmis_miktar": 2.4,
                                                              "sebep": "Kollektör sahada 2,40 m imal edildi"}), "düzelt")
    l2 = _ok(u["gor"].get(f"{M}/listeler/{liste['id']}"), "detay")["liste"]
    assert l2["durum"] == "kontrolde" and l2["revizyon"] == 1
    assert l2["revizyon_bilgisi"]["kullanici_adi"] and l2["revizyon_bilgisi"]["tarih"]
    # Kontroldeyken ikinci düzeltme revizyonu artırmaz
    _ok(u["muh"].post(f"{M}/kalemler/{k['id']}/duzelt", json={"fire_orani": 5, "sebep": "Fire firmaya göre"}), "d2")
    assert _ok(u["gor"].get(f"{M}/listeler/{liste['id']}"), "detay")["liste"]["revizyon"] == 1
    # Onaylı/kontrolde liste silinemez
    assert u["saha"].delete(f"{M}/listeler/{liste['id']}").status_code == 409


def test_cakisma_ve_cevrimdisi_kuyruk(env):
    u = env["u"]
    liste = _liste(u["muh"], env["pA"])
    # Uçak modunda eklenen kalemler (kuyruk işlemi) senkronizasyonda eklenir; tekrar gönderim çoğaltmaz
    kid = str(uuid.uuid4())
    ekle = _op("metraj_kalemler", {"id": str(uuid.uuid4()), "liste_id": liste["id"],
                                   "kalemler": [{"id": kid, "malzeme": "Galvaniz boru", "cap": "2½''", "proje_miktari": 4}]})
    assert _batch(u["muh"], ekle)[0]["status"] == "ok"
    assert _batch(u["muh"], {**ekle, "op_id": str(uuid.uuid4())})[0]["status"] == "ok"
    assert _db.metraj_kalemleri.count_documents({"liste_id": liste["id"]}) == 1
    kalem = _db.metraj_kalemleri.find_one({"id": kid}, {"_id": 0})
    assert kalem["cap"] == '2½"'
    base = kalem["guncelleme_tarihi"]

    # Cihaz 1 çevrimdışı düzeltme yaptı; o arada başkası (çevrimiçi) düzeltti
    _ok(u["muh"].post(f"{M}/kalemler/{kid}/duzelt", params={"base_updated_at": base},
                      json={"duzeltilmis_miktar": 6, "sebep": "Ofisten düzeltme"}), "çevrimiçi")
    did = str(uuid.uuid4())
    benim = _op("metraj_duzeltme", {"id": did, "kalem_id": kid, "duzeltilmis_miktar": 3, "sebep": "Uçak modunda ölçüldü"},
                base_updated_at=base)
    sonuc = _batch(u["muh"], benim)[0]
    assert sonuc["status"] == "conflict", sonuc
    assert sonuc["server_doc"]["duzeltilmis_miktar"] == 6  # üzerine yazılmadı, iki değer de kullanıcıda
    assert _db.metraj_kalemleri.find_one({"id": kid})["duzeltilmis_miktar"] == 6
    # Kullanıcı "Benimkini kullan" → force ile aynı işlem yeniden; tekrar gönderimde çift kayıt yok
    assert _batch(u["muh"], {**benim, "force": True})[0]["status"] == "ok"
    assert _batch(u["muh"], {**benim, "op_id": str(uuid.uuid4()), "force": True})[0]["status"] == "ok"
    assert _db.metraj_kalemleri.find_one({"id": kid})["duzeltilmis_miktar"] == 3
    assert _db.metraj_duzeltmeleri.count_documents({"kalem_id": kid, "islem_id": did}) == 1
    # Çevrimiçi uçta da eski okumayla 409 + sunucudaki kalem
    r = u["muh"].post(f"{M}/kalemler/{kid}/duzelt", params={"base_updated_at": base},
                      json={"duzeltilmis_miktar": 1, "sebep": "Eski ekrandan"})
    assert r.status_code == 409 and r.json()["detail"]["server_doc"]["duzeltilmis_miktar"] == 3
    # Geri alma da kuyruktan
    guncel = _db.metraj_kalemleri.find_one({"id": kid})["guncelleme_tarihi"]
    s2 = _batch(u["muh"], _op("metraj_geri_al", {"id": str(uuid.uuid4()), "kalem_id": kid, "sebep": "Yanlış ölçüm"},
                              base_updated_at=guncel))[0]
    assert s2["status"] == "ok" and s2["server_doc"]["duzeltilmis_miktar"] == 6
    # Sebepsiz kuyruk işlemi geçersiz
    s3 = _batch(u["muh"], _op("metraj_duzeltme", {"id": str(uuid.uuid4()), "kalem_id": kid, "duzeltilmis_miktar": 1}))[0]
    assert s3["status"] == "invalid"


def test_firma_izolasyonu(env):
    u = env["u"]
    liste = _liste(u["muh"], env["pA"])
    k = _kalem(u["muh"], liste["id"])
    _ok(u["muh"].post(f"{M}/kalemler/{k['id']}/duzelt", json={"duzeltilmis_miktar": 1, "sebep": "izolasyon testi"}), "d")
    for who in ("B", "N"):
        s = u[who]
        assert liste["id"] not in {l["id"] for l in _ok(s.get(f"{M}/listeler"), "liste")}
        assert s.get(f"{M}/listeler/{liste['id']}").status_code in DENY
        assert s.get(f"{M}/listeler/{liste['id']}/excel").status_code in DENY
        assert s.get(f"{M}/listeler/{liste['id']}/gecmis").status_code in DENY
        assert s.get(f"{M}/kalemler/{k['id']}/gecmis").status_code in DENY
        assert s.post(f"{M}/listeler/{liste['id']}/kalemler", json={"kalemler": [{"malzeme": "HACK"}]}).status_code in DENY
        assert s.post(f"{M}/kalemler/{k['id']}/duzelt", json={"duzeltilmis_miktar": 9, "sebep": "HACK sebebi"}).status_code in DENY
        assert s.post(f"{M}/kalemler/{k['id']}/geri-al", json={}).status_code in DENY
        assert s.put(f"{M}/listeler/{liste['id']}/durum", json={"durum": "onaylı"}).status_code in DENY
        assert s.put(f"{M}/listeler/{liste['id']}", json={"proje_id": env["pA"], "sistem": "Diğer", "baslik": "HACK"}).status_code in DENY
        assert s.delete(f"{M}/kalemler/{k['id']}").status_code in DENY
        assert s.delete(f"{M}/listeler/{liste['id']}").status_code in DENY
        # A'nın projesine liste açılamaz
        assert s.post(f"{M}/listeler", json={"proje_id": env["pA"], "sistem": "Yangın"}).status_code in DENY
    # Firmasız kullanıcı kendi adına da liste açamaz
    assert u["N"].post(f"{M}/listeler", json={"proje_id": env["pB"], "sistem": "Yangın"}).status_code in DENY
    assert _db.metraj_kalemleri.count_documents({"liste_id": liste["id"]}) == 1
    assert _db.metraj_kalemleri.find_one({"id": k["id"]})["duzeltilmis_miktar"] == 1
    assert _db.metraj_duzeltmeleri.count_documents({"kalem_id": k["id"]}) == 1
    assert _db.metraj_listeleri.find_one({"id": liste["id"]})["durum"] == "taslak"
    # Admin görür; anonim 401
    assert u["admin"].get(f"{M}/listeler/{liste['id']}").status_code == 200
    assert u["anon"].get(f"{M}/listeler").status_code == 401
    assert u["anon"].get(f"{M}/kalemler/{k['id']}/gecmis").status_code == 401


# ------------------------------------------------------------------ eski cetvellerden geçiş

def _gecis():
    from motor.motor_asyncio import AsyncIOMotorClient
    from services.metraj_liste import gecis_calistir

    async def calistir():
        istemci = AsyncIOMotorClient(os.environ["MONGO_URL"])
        try:
            return await gecis_calistir(istemci[os.environ["DB_NAME"]])
        finally:
            istemci.close()
    return asyncio.run(calistir())


def test_eski_cetvel_gecisi(env):
    u = env["u"]
    cid = str(uuid.uuid4())
    satirlar = [
        {"id": str(uuid.uuid4()), "poz_no": "15.140", "malzeme_adi": "Siyah boru 1\"", "birim": "m", "miktar": 120.5,
         "birim_fiyat": 85, "toplam": 10242.5, "sira_no": 1, "aciklama": ""},
        {"id": str(uuid.uuid4()), "poz_no": "", "malzeme_adi": "Yalıtım", "birim": "m²", "miktar": 33.25,
         "birim_fiyat": 0, "toplam": 0, "sira_no": 2, "aciklama": "bodrum"},
        {"id": str(uuid.uuid4()), "malzeme_adi": "Pis su Ø100", "birim": "m", "miktar": 24.0, "sira_no": 3,
         "aciklama": "DXF metraj: A Blok 3. Bodrum (otomatik)"},
        {"id": str(uuid.uuid4()), "malzeme_adi": "Vana", "birim": "Adet", "miktar": 4, "sira_no": 4},
    ]
    _db.metraj_cetvelleri.insert_one({"id": cid, "firma_adi": FIRMA_A, "proje_id": env["pA"], "baslik": "Eski cetvel",
                                      "aciklama": "taşınacak", "satirlar": satirlar, "created_at": _now(), "updated_at": _now()})
    _db.metraj_cetvelleri.insert_one({"id": str(uuid.uuid4()), "firma_adi": None, "proje_id": None,
                                      "baslik": f"firmasız {RUN}", "satirlar": [{"miktar": 1}], "created_at": _now()})
    try:
        rapor = _gecis()
        assert rapor["liste_eklenen"] >= 1 and rapor["kalem_eklenen"] >= 4
        liste = _db.metraj_listeleri.find_one({"eski_cetvel_id": cid}, {"_id": 0})
        assert liste["firma_adi"] == FIRMA_A and liste["proje_id"] == env["pA"] and liste["baslik"] == "Eski cetvel"
        # Yeni ekranda görünür, miktarlar aynı
        d = _ok(u["gor"].get(f"{M}/listeler/{liste['id']}"), "taşınan liste")
        miktar = {k["malzeme"]: (k["proje_miktari"], k["gecerli_miktar"], k["birim"]) for k in d["kalemler"]}
        assert miktar["Siyah boru 1\""] == (120.5, 120.5, "m")
        assert miktar["Yalıtım"] == (33.25, 33.25, "m²")  # karşılığı olmayan birim korunur
        assert miktar["Vana"] == (4, 4, "adet")
        siyah = next(k for k in d["kalemler"] if k["malzeme"] == "Siyah boru 1\"")
        assert siyah["eski"]["poz_no"] == "15.140" and siyah["eski"]["birim_fiyat"] == 85 and siyah["fire_orani"] == 0
        assert next(k for k in d["kalemler"] if k["malzeme"] == "Pis su Ø100")["kaynak"] == "otomatik"
        # Taşınan kalemde düzeltme, sonra geçiş tekrar: çoğalmaz, düzeltme ezilmez
        _ok(u["muh"].post(f"{M}/kalemler/{siyah['id']}/duzelt",
                          json={"duzeltilmis_miktar": 118, "sebep": "Sahada kısaltıldı"}), "düzelt")
        rapor2 = _gecis()
        assert rapor2["kalem_eklenen"] == 0 and rapor2["liste_eklenen"] == 0
        assert _db.metraj_listeleri.count_documents({"eski_cetvel_id": cid}) == 1
        assert _db.metraj_kalemleri.count_documents({"liste_id": liste["id"]}) == 4
        assert _db.metraj_kalemleri.find_one({"id": siyah["id"]})["duzeltilmis_miktar"] == 118
        # Eski belge silinmedi; firması bulunamayan cetvel taşınmadı ama raporda
        assert _db.metraj_cetvelleri.count_documents({"id": cid}) == 1
        assert rapor2["firmasiz_atlanan"]
        # B firması taşınan listeyi göremez
        assert u["B"].get(f"{M}/listeler/{liste['id']}").status_code in DENY
    finally:
        _db.metraj_cetvelleri.delete_many({"baslik": f"firmasız {RUN}"})
        _db.metraj_cetvelleri.delete_one({"id": cid})
