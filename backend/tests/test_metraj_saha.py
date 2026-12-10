"""
Metraj saha takibi — gelen malzeme (mevcut sevkiyat kaydı), karşılaştırma, uyarılar, düzeltme, blok tipine uygulama.

Kabul: 4" kollektör metrajı 0,9 m, gelen 18 m iken kırmızı uyarı; düzeltmeden sonra uyarı kalkar ve geçmişte görünür.
Test verisi: yalnızca @example.com; şifreler çalışma anında üretilir.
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

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _helpers import _pwd  # noqa: E402
from services.metraj_saha import KIRMIZI_METIN, imalat_ilerlemesi, karsilastir  # noqa: E402

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "http://localhost:8001").rstrip("/")
API = f"{BASE_URL}/api"
M = f"{API}/metraj"
RUN = uuid.uuid4().hex[:8]
FIRMA_A = f"TEST_MS_A_{RUN}"
FIRMA_B = f"TEST_MS_B_{RUN}"
DENY = (403, 404)
_db = MongoClient(os.environ.get("MONGO_URL", "mongodb://localhost:27017"))[os.environ.get("DB_NAME", "test_database")]
PNG = bytes.fromhex("89504e470d0a1a0a0000000d4948445200000001000000010806000000"
                    "1f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082")


# ------------------------------------------------------------------ birim testleri

def _liste(i, blok="A", adet=1, sistem="Isıtma"):
    return {"id": f"l{i}", "baslik": f"L{i}", "blok_tipi": blok, "blok_adedi": adet, "sistem": sistem}


def _kalem(i, liste, malzeme, cap, miktar, fire=0, duz=None, guven="yüksek", birim="m"):
    g = duz if duz is not None else miktar
    return {"id": f"k{i}", "liste_id": liste, "malzeme": malzeme, "cap": cap, "birim": birim, "proje_miktari": miktar,
            "duzeltilmis_miktar": duz, "gecerli_miktar": g, "fire_orani": fire, "guven": guven}


def _gelen(malzeme, cap, miktar, birim="m", blok="A"):
    return {"miktar": miktar, "birim": birim, "metraj": {"malzeme": malzeme, "cap": cap, "blok_tipi": blok}}


def test_karsilastirma_ve_uyarilar():
    listeler = [_liste(1, adet=2), _liste(2, blok="B")]
    kalemler = [_kalem(1, "l1", "Kollektör", '4"', 0.45, guven="ölçülemez"),
                _kalem(2, "l1", "Siyah çelik boru", "DN50", 100, fire=10),
                _kalem(3, "l2", "siyah  çelik boru", "dn 50", 50, fire=0)]
    gelen = [_gelen("Kollektör", '4"', 18), _gelen("Siyah çelik boru", "DN50", 60), _gelen("Vana", '1"', 4, "adet")]
    r = {(s["malzeme"].casefold(), s["cap"]): s for s in karsilastir(listeler, kalemler, gelen)}
    kol = r[("kollektör", '4"')]
    assert kol["metraj"] == 0.9 and kol["gelen"] == 18 and kol["fark"] == 17.1 and kol["yuzde"] == 2000.0
    assert kol["uyari"] == {"seviye": "kirmizi", "metin": KIRMIZI_METIN} and kol["olculemez"] == 1
    boru = r[("siyah çelik boru", "DN50")]
    assert boru["metraj"] == 100 * 1.1 * 2 + 50 and boru["uyari"] is None      # ilerleme bilinmiyor → sarı yok
    assert r[("vana", '1"')]["uyari"]["seviye"] == "kirmizi"                   # metrajda yok, gelmiş
    # iş ilerlemesi yüksekken metrajın yarısından az gelen → sarı
    r2 = {s["cap"]: s for s in karsilastir(listeler, kalemler, gelen, {"Isıtma": 80.0})}
    assert r2["DN50"]["uyari"]["seviye"] == "sari" and "%80" in r2["DN50"]["uyari"]["metin"]
    # 1,15 eşiği: tam sınırda uyarı yok
    r3 = karsilastir([_liste(1)], [_kalem(1, "l1", "X", "", 100)], [_gelen("X", "", 115)])
    assert r3[0]["uyari"] is None
    # düzeltme sonrası (gecerli = 18) uyarı kalkar
    r4 = karsilastir([_liste(1)], [_kalem(1, "l1", "Kollektör", '4"', 0.9, duz=18, guven="ölçülemez")],
                     [_gelen("Kollektör", '4"', 18)])
    assert r4[0]["metraj"] == 18 and r4[0]["uyari"] is None


def test_imalat_ilerlemesi():
    isk = [{"id": "a", "grup": "Isıtma"}, {"id": "b", "grup": "Temiz su"}, {"id": "c", "grup": "Kazan ve baca"}]
    kay = [{"is_kalemi_id": "a", "durum": "Tamamlandi"}, {"is_kalemi_id": "a", "durum": "Devam", "yuzde": 40},
           {"is_kalemi_id": "b", "durum": "Baslanmadi"}, {"is_kalemi_id": "c", "durum": "Tamamlandi"}]
    assert imalat_ilerlemesi(isk, kay) == {"Isıtma": 70.0, "Temiz Su": 0.0}


# ------------------------------------------------------------------ API

def _now():
    return datetime.now(timezone.utc).isoformat()


def _ok(r, what):
    assert r.status_code in (200, 201), f"{what}: {r.status_code} {r.text[:400]}"
    return r.json()


def _kullanici(anahtar, firma, izinler):
    email = f"test-ms-{anahtar}-{RUN}@example.com"
    pw = secrets.token_urlsafe(18)
    uid = str(uuid.uuid4())
    _db.users.insert_one({
        "id": uid, "username": f"ms-{anahtar}-{RUN}", "email": email, "password": _pwd.hash(pw),
        "role": "inspector", "firma_adi": firma, "email_verified": True, "is_approved": True,
        "permissions": izinler, "created_at": _now(),
    })
    r = requests.post(f"{API}/auth/login", json={"email": email, "password": pw}, timeout=30)
    assert r.status_code == 200, r.text[:200]
    s = requests.Session()
    s.headers["Authorization"] = f"Bearer {r.json()['access_token']}"
    return uid, s


@pytest.fixture(scope="module")
def env():
    from services.permissions import PERMISSION_KEYS, default_permissions
    hepsi = {k: True for k in PERMISSION_KEYS}
    goruntule = {**default_permissions(), "metraj_view": True, "metraj_create": False}
    ctx = {"pA": str(uuid.uuid4()), "pA2": str(uuid.uuid4()), "pB": str(uuid.uuid4())}
    _db.projeler.insert_many([
        {"id": ctx["pA"], "proje_adi": f"TEST_MS_A_{RUN}", "firma_adi": FIRMA_A, "durum": "Aktif", "created_at": _now()},
        {"id": ctx["pA2"], "proje_adi": f"TEST_MS_A2_{RUN}", "firma_adi": FIRMA_A, "durum": "Aktif", "created_at": _now()},
        {"id": ctx["pB"], "proje_adi": f"TEST_MS_B_{RUN}", "firma_adi": FIRMA_B, "durum": "Aktif", "created_at": _now()},
    ])
    uids, u = [], {}
    for anahtar, firma, izin in (("muh", FIRMA_A, hepsi), ("izle", FIRMA_A, goruntule), ("B", FIRMA_B, hepsi),
                                 ("N", None, hepsi)):
        uid, s = _kullanici(anahtar.lower(), firma, izin)
        uids.append(uid)
        u[anahtar] = s
    u["anon"] = requests.Session()
    ctx["u"] = u
    yield ctx
    from bson import ObjectId
    from gridfs import GridFSBucket
    kova = GridFSBucket(_db, bucket_name="metraj_saha")
    for d in _db.mek_sevkiyatlar.find({"firma_adi": {"$in": [FIRMA_A, FIRMA_B]}}):
        for f in d.get("fotolar") or []:
            if str(f.get("storage_path", "")).startswith("gridfs:"):
                try:
                    kova.delete(ObjectId(f["storage_path"].split(":")[2]))
                except Exception:
                    pass
    for coll in ("metraj_listeleri", "metraj_kalemleri", "metraj_duzeltmeleri", "mek_sevkiyatlar",
                 "mek_is_kalemleri", "mek_imalat_kayitlari"):
        _db[coll].delete_many({"firma_adi": {"$in": [FIRMA_A, FIRMA_B]}})
    _db.projeler.delete_many({"id": {"$in": [ctx["pA"], ctx["pA2"], ctx["pB"]]}})
    _db.users.delete_many({"id": {"$in": uids}})
    _db.user_sessions.delete_many({"user_id": {"$in": uids}})


def _liste_olustur(s, proje_id, blok="A"):
    return _ok(s.post(f"{M}/listeler", json={"proje_id": proje_id, "sistem": "Isıtma", "blok_tipi": blok,
                                             "varsayilan_fire_orani": 0}), "liste")


def _kalem_ekle(s, liste_id, **k):
    r = _ok(s.post(f"{M}/listeler/{liste_id}/kalemler", json={"kalemler": [{"fire_orani": 0, **k}]}), "kalem")
    return r["eklenen"][0]


def test_kabul_kollektor_uyari_duzeltme_ve_blok_tipi(env):
    muh = env["u"]["muh"]
    l1 = _liste_olustur(muh, env["pA"])
    l2 = _liste_olustur(muh, env["pA2"])          # aynı blok tipi (A), başka proje
    k1 = _kalem_ekle(muh, l1["id"], malzeme="Kollektör", cap='4"', birim="m", proje_miktari=0.9, guven="ölçülemez")
    k2 = _kalem_ekle(muh, l2["id"], malzeme="Kollektör", cap='4"', birim="m", proje_miktari=0.9, guven="ölçülemez")
    _kalem_ekle(muh, l1["id"], malzeme="Siyah çelik boru", cap="DN50", birim="m", proje_miktari=100)

    sec = _ok(muh.get(f"{M}/saha/secenekler", params={"proje_id": env["pA"]}), "seçenekler")
    assert sec["blok_tipleri"] == ["A"] and sec["sebep_onerisi"] == "Saha tüketimine göre"

    # gelen malzeme: mevcut sevkiyat kaydına yazılır
    g = _ok(muh.post(f"{M}/gelen-malzeme", json={"proje_id": env["pA"], "blok_tipi": "A", "malzeme": "Kollektör",
                                                 "cap": "4''", "miktar": 18, "birim": "m", "irsaliye_no": "IRS-1",
                                                 "tarih": "2026-12-01"}), "gelen")
    assert g["metraj"]["cap"] == '4"' and g["belge_kontrolu"] == "OnayKalemiYok" and g["firma_adi"] == FIRMA_A
    ham = _db.mek_sevkiyatlar.find_one({"id": g["id"]})
    assert ham and ham["irsaliye_no"] == "IRS-1" and ham["onay_kalemi_id"] is None
    _ok(muh.post(f"{M}/gelen-malzeme", json={"proje_id": env["pA"], "blok_tipi": "", "malzeme": "Siyah çelik boru",
                                             "cap": "DN50", "miktar": 30, "birim": "m", "irsaliye_no": "IRS-2"}),
        "ortak depo")
    # irsaliye fotoğrafı: GridFS, sevkiyat ekranının foto ucundan da okunur
    f = _ok(muh.post(f"{M}/gelen-malzeme/{g['id']}/foto", files={"dosya": ("irsaliye.png", PNG, "image/png")}), "foto")
    r = muh.get(f"{M}/gelen-malzeme/{g['id']}/foto/{f['file_id']}")
    assert r.status_code == 200 and r.content == PNG
    r = muh.get(f"{API}/mek/sevkiyatlar/{g['id']}/foto/{f['file_id']}")
    assert r.status_code == 200 and r.content == PNG
    # mevcut sevkiyat listesinde görünür
    assert any(x["id"] == g["id"] for x in _ok(muh.get(f"{API}/mek/sevkiyatlar", params={"proje_id": env["pA"]}), "sev"))

    # Kabul: 0,9 m metraj, 18 m gelen → kırmızı
    k = _ok(muh.get(f"{M}/saha-karsilastirma", params={"proje_id": env["pA"]}), "karşılaştırma")
    kol = next(s for s in k["satirlar"] if s["malzeme"] == "Kollektör")
    assert kol["metraj"] == 0.9 and kol["gelen"] == 18 and kol["uyari"]["seviye"] == "kirmizi"
    assert kol["uyari"]["metin"] == KIRMIZI_METIN and kol["kalemler"][0]["id"] == k1["id"]
    assert k["ozet"]["kirmizi"] == 1
    boru = next(s for s in k["satirlar"] if s["cap"] == "DN50")
    assert boru["gelen"] == 30 and boru["uyari"] is None
    # blok filtresi: ortak depo girişi A bloğuna sayılmaz
    kA = _ok(muh.get(f"{M}/saha-karsilastirma", params={"proje_id": env["pA"], "blok_tipi": "A"}), "A")
    assert next(s for s in kA["satirlar"] if s["cap"] == "DN50")["gelen"] == 0

    # iş ilerlemesi yüksek → sarı
    isk = str(uuid.uuid4())
    _db.mek_is_kalemleri.insert_one({"id": isk, "proje_id": env["pA"], "firma_adi": FIRMA_A, "ad": "Isıtma kolonları",
                                     "grup": "Isıtma", "is_deleted": False})
    _db.mek_imalat_kayitlari.insert_one({"id": str(uuid.uuid4()), "proje_id": env["pA"], "firma_adi": FIRMA_A,
                                         "is_kalemi_id": isk, "blok_id": "x", "durum": "Tamamlandi", "is_deleted": False})
    k = _ok(muh.get(f"{M}/saha-karsilastirma", params={"proje_id": env["pA"]}), "karşılaştırma2")
    assert k["ilerleme"] == {"Isıtma": 100.0}
    assert next(s for s in k["satirlar"] if s["cap"] == "DN50")["uyari"]["seviye"] == "sari"

    # M1 düzeltme akışı (sebep zorunlu); uyarı kalkar ve geçmişte görünür
    r = muh.post(f"{M}/kalemler/{k1['id']}/duzelt", json={"duzeltilmis_miktar": 18, "sebep": "x"})
    assert r.status_code == 422
    _ok(muh.post(f"{M}/kalemler/{k1['id']}/duzelt",
                 json={"duzeltilmis_miktar": 18, "sebep": "Saha tüketimine göre: 18 m geldi, kollektör imalatı"}), "düzelt")
    k = _ok(muh.get(f"{M}/saha-karsilastirma", params={"proje_id": env["pA"]}), "karşılaştırma3")
    kol = next(s for s in k["satirlar"] if s["malzeme"] == "Kollektör")
    assert kol["metraj"] == 18 and kol["uyari"] is None
    gec = _ok(muh.get(f"{M}/kalemler/{k1['id']}/gecmis"), "geçmiş")
    kayitlar = gec if isinstance(gec, list) else gec.get("gecmis") or gec.get("kayitlar")
    assert any(x["alan"] == "duzeltilmis_miktar" and x["yeni_deger"] == 18 and x["sebep"].startswith("Saha tüketimine")
               for x in kayitlar)

    # aynı blok tipindeki diğer listelere uygula: her liste için ayrı düzeltme kaydı
    b = _ok(muh.get(f"{M}/kalemler/{k1['id']}/benzerler"), "benzerler")
    assert [x["kalem_id"] for x in b["benzerler"]] == [k2["id"]]
    r = muh.post(f"{M}/kalemler/{k1['id']}/benzerlere-uygula",
                 json={"kalem_idler": [k2["id"]], "duzeltilmis_miktar": 18, "sebep": "x"})
    assert r.status_code == 422
    u = _ok(muh.post(f"{M}/kalemler/{k1['id']}/benzerlere-uygula",
                     json={"kalem_idler": [k2["id"], k1["id"]], "duzeltilmis_miktar": 18,
                           "sebep": "Kollektör sahada 18 m imal edildi"}), "uygula")
    assert u["uygulanan"] == 1 and [s["ok"] for s in u["sonuc"]] == [True, False]
    d2 = list(_db.metraj_duzeltmeleri.find({"kalem_id": k2["id"], "alan": "duzeltilmis_miktar"}))
    assert len(d2) == 1 and d2[0]["liste_id"] == l2["id"] and "ölçüsünden uygulandı" in d2[0]["sebep"]
    assert _db.metraj_kalemleri.find_one({"id": k2["id"]})["duzeltilmis_miktar"] == 18
    env["gelen"] = g["id"]
    env["foto"] = f["file_id"]
    env["k1"] = k1["id"]


def test_firma_izolasyonu(env):
    if "gelen" not in env:
        pytest.skip("önceki test çalışmadı")
    u = env["u"]
    for kim in ("B", "N", "anon"):
        s = u[kim]
        assert s.get(f"{M}/saha-karsilastirma", params={"proje_id": env["pA"]}).status_code in DENY + (401,)
        assert s.get(f"{M}/gelen-malzeme", params={"proje_id": env["pA"]}).status_code in DENY + (401,)
        assert s.get(f"{M}/saha/secenekler", params={"proje_id": env["pA"]}).status_code in DENY + (401,)
        assert s.get(f"{M}/gelen-malzeme/{env['gelen']}/foto/{env['foto']}").status_code in DENY + (401,)
        assert s.delete(f"{M}/gelen-malzeme/{env['gelen']}").status_code in DENY + (401,)
        assert s.post(f"{M}/gelen-malzeme", json={"proje_id": env["pA"], "malzeme": "X", "miktar": 1,
                                                  "irsaliye_no": "Z"}).status_code in DENY + (401,)
        assert s.get(f"{M}/kalemler/{env['k1']}/benzerler").status_code in DENY + (401,)
        assert s.post(f"{M}/kalemler/{env['k1']}/benzerlere-uygula",
                      json={"kalem_idler": ["x"], "duzeltilmis_miktar": 1, "sebep": "deneme sebep"}).status_code \
            in DENY + (401,)
    # B firması kendi projesinde A'nın girişini görmez
    assert _ok(u["B"].get(f"{M}/saha-karsilastirma", params={"proje_id": env["pB"]}), "B")["satirlar"] == []
    # görüntüleme yetkili kullanıcı karşılaştırmayı görür, giriş yapamaz
    assert u["izle"].get(f"{M}/saha-karsilastirma", params={"proje_id": env["pA"]}).status_code == 200
    assert u["izle"].post(f"{M}/gelen-malzeme", json={"proje_id": env["pA"], "malzeme": "X", "miktar": 1,
                                                      "irsaliye_no": "Z"}).status_code == 403
    assert u["izle"].delete(f"{M}/gelen-malzeme/{env['gelen']}").status_code == 403
    _ok(u["muh"].delete(f"{M}/gelen-malzeme/{env['gelen']}"), "sil")
    assert _db.mek_sevkiyatlar.find_one({"id": env["gelen"]})["is_deleted"] is True
