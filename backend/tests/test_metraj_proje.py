"""Metraj listesi — "Projeden hesapla" okuma adımı (M3).

Kabul ölçütleri:
  - ezdxf ile üretilen küçük DXF (blok içinde döndürülmüş, ölçeklenmiş, aynalanmış ve iç içe borular dahil) doğru
    uzunlukta okunuyor (beklenenler elle hesaplandı).
  - Eksik çevrilmiş DWG (EOF yok / model alanında çizgi yok) hata veriyor; sessizce eksik sonuç üretilmiyor.
  - Büyük dosya arka planda (ayrı süreçte) işleniyor; bu sırada API yanıt vermeye devam ediyor
    (50 MB testi: METRAJ_BUYUK_TEST=1 ile çalışır, birkaç dakika sürer).
  - Firma izolasyonu: başka firmanın kullanıcısı okumayı/önizlemeyi göremez, listesine dosya yükleyemez.
"""
from __future__ import annotations

import gzip
import io
import json
import math
import os
import secrets
import sys
import time
import uuid
from datetime import datetime, timezone

import ezdxf
import pytest
import requests
from pymongo import MongoClient

from _helpers import _pwd

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from services import metraj_proje_okuyucu as okuyucu  # noqa: E402

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "http://localhost:8001").rstrip("/")
API = f"{BASE_URL}/api"
M = f"{API}/metraj"
RUN = uuid.uuid4().hex[:8]
FIRMA_A = f"TEST_MPR_A_{RUN}"
FIRMA_B = f"TEST_MPR_B_{RUN}"
DENY = (403, 404)

_db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]

# Blok BORU (baz noktası 10,10): 100 birim doğru + r=50 çeyrek yay + yarım daire bulge'lı polyline (kiriş 20) + 20 doğru
BORU_UZUNLUK = 100 + 50 * math.pi / 2 + 10 * math.pi + 20     # = 120 + 35π ≈ 229,956
# IC bloğu BORU'yu 2× ölçek, 45° döndürerek ekler; model alanında IC 1,5× ölçek → toplam ölçek 3
BEKLENEN_3X = 3 * BORU_UZUNLUK                                 # ≈ 689,867


def _dxf_bayt(doc) -> bytes:
    s = io.StringIO()
    doc.write(s)
    return s.getvalue().encode(doc.output_encoding if hasattr(doc, "output_encoding") else "utf-8",
                               errors="surrogateescape")


def ornek_dxf() -> bytes:
    d = ezdxf.new("R2018")
    d.header["$INSUNITS"] = 5
    m = d.modelspace()
    b = d.blocks.new("BORU", base_point=(10, 10))
    b.add_line((10, 10), (110, 10))
    b.add_arc((10, 10), 50, 0, 90)
    b.add_lwpolyline([(10, 10, 0), (30, 10, 1), (50, 10, 0)], format="xyb")
    b.add_line((10, 20), (30, 20), dxfattribs={"layer": "BLOK-OZEL"})   # kendi katmanında kalır
    ic = d.blocks.new("IC")
    ic.add_blockref("BORU", (0, 0), dxfattribs={"xscale": 2, "yscale": 2, "rotation": 45})
    m.add_blockref("IC", (500, 500), dxfattribs={"layer": "ISITMA GİDİŞ", "rotation": 30, "xscale": 1.5, "yscale": 1.5})
    m.add_blockref("IC", (900, 500), dxfattribs={"layer": "ISITMA DÖNÜŞ", "xscale": -1.5, "yscale": 1.5})
    # 6 seviye iç içe blok, en içte 40 birimlik çizgi
    onceki = None
    for i in range(6):
        blk = d.blocks.new(f"DERIN{i}")
        if onceki is None:
            blk.add_line((0, 0), (40, 0))
        else:
            blk.add_blockref(onceki, (1, 1))
        onceki = f"DERIN{i}"
    m.add_blockref(onceki, (2000, 0), dxfattribs={"layer": "DERIN HAT"})
    m.add_arc((0, 2000), 100, 0, 180, dxfattribs={"layer": "YAY"})                  # 100π
    m.add_line((0, 0), (600, 0), dxfattribs={"layer": "DUVAR"})
    for x in range(0, 600, 100):
        m.add_line((x, 100), (x + 450, 100), dxfattribs={"layer": "DUVAR"})
    m.add_text('Ø1¼"', dxfattribs={"layer": "ISITMA GİDİŞ", "height": 10}).set_placement((600, 600))
    m.add_text('1?"', dxfattribs={"layer": "ISITMA GİDİŞ", "height": 10}).set_placement((640, 600))
    d.layouts.get("Layout1").add_line((0, 0), (99999, 0), dxfattribs={"layer": "KAGIT"})   # okunmamalı
    return _dxf_bayt(d)


def _katmanlar(ozet):
    return {k["ad"]: k for k in ozet["katmanlar"]}


# ------------------------------------------------------------------ okuyucu (süreç içi)

def test_blok_icindeki_borular_dogru_uzunlukta():
    _geo, ozet = okuyucu.oku(ornek_dxf())
    k = _katmanlar(ozet)
    assert abs(k["ISITMA GİDİŞ"]["uzunluk"] - BEKLENEN_3X) < 1e-3          # döndürülmüş + ölçeklenmiş, iç içe
    assert abs(k["ISITMA DÖNÜŞ"]["uzunluk"] - BEKLENEN_3X) < 1e-3          # aynalanmış (x ölçek −1,5)
    assert abs(k["BLOK-OZEL"]["uzunluk"] - 2 * 20 * 3) < 1e-6              # "0" dışındaki katman devralınmaz
    assert abs(k["DERIN HAT"]["uzunluk"] - 40) < 1e-4                       # 6 seviye iç içe
    assert abs(k["YAY"]["uzunluk"] - 100 * math.pi) < 1e-4
    assert "KAGIT" not in k and "0" not in k                                # kağıt alanı okunmaz; "0" devredildi
    assert k["ISITMA GİDİŞ"]["boru_olabilir"] and k["ISITMA DÖNÜŞ"]["boru_olabilir"]
    assert k["DERIN HAT"]["boru_olabilir"] and not k["DUVAR"]["boru_olabilir"]
    assert ozet["birim_kodu"] == 5 and ozet["okunamayan"] == {}
    # bozuk kesir aynı katmandaki en yakın sağlam kesre göre düzeltilir ve belirsiz işaretlenir
    assert ozet["belirsiz_yazi"] == 1
    assert ozet["belirsiz_ornekler"][0]["metin"] == '1¼"' and ozet["belirsiz_ornekler"][0]["ham"] == '1?"'
    assert '1¼"' in k["ISITMA GİDİŞ"]["ornek_yazilar"]
    o = ozet["olcu_onerisi"]
    assert o and o["katman"] == "DUVAR" and o["uzunluk"] == 450


def test_bulge_ve_yay_tam_uzunluk():
    p = okuyucu._bulge_parcalari(0, 0, 10, 0, 1)                    # yarım daire, r=5
    assert abs(sum(q[4] for q in p) - 5 * math.pi) < 1e-12
    assert abs(p[-1][2] - 10) < 1e-9 and abs(p[-1][3]) < 1e-9
    p = okuyucu._bulge_parcalari(0, 0, 10, 0, -2.5)                 # yarım daireden büyük, saat yönü
    teta = 4 * math.atan(2.5)
    r = 10 / (2 * math.sin(teta / 2))
    assert abs(sum(q[4] for q in p) - r * teta) < 1e-9


def test_kodlama_onarimi():
    # cp1252 sanılan Türkçe ve UTF-8 baytları cp1254 sanılan metin
    assert okuyucu.metin_onar("GÝDÝÞ HATTI ýsýtma", "cp1252") == "GİDİŞ HATTI ısıtma"
    bozuk = "Gidiş ½".encode("utf-8").decode("cp1254")
    assert okuyucu.metin_onar(bozuk, "cp1254") == "Gidiş ½"
    # ezdxf'in çözemediği bayt (surrogateescape) cp1254 ile çözülür
    ham = "Dönüş".encode("cp1254").decode("utf-8", errors="surrogateescape")
    assert okuyucu.metin_onar(ham, "utf-8") == "Dönüş"
    assert okuyucu.metin_onar(r"1\U+00BD", "cp1252") == "1½"


def test_kodlama_dosyadan():
    d = ezdxf.new("R2000")
    d.header["$DWGCODEPAGE"] = "ANSI_1252"
    d.modelspace().add_line((0, 0), (10, 0), dxfattribs={"layer": "HAT"})
    d.modelspace().add_text("YAZI1", dxfattribs={"layer": "HAT"})
    d.modelspace().add_text("YAZI2", dxfattribs={"layer": "HAT"})
    veri = _dxf_bayt(d)
    veri = veri.replace(b"YAZI1", "Gidiş Ø1½''".encode("cp1254")).replace(b"YAZI2", "Dönüş".encode("utf-8"))
    _g, ozet = okuyucu.oku(veri)
    ornekler = set(_katmanlar(ozet)["HAT"]["ornek_yazilar"])
    assert {"Gidiş Ø1½''", "Dönüş"} <= ornekler, ornekler


SAHTE_CEVIRICI = r'''
import sys
args = sys.argv[1:]
cikis = args[args.index("-o") + 1]
icerik = open(sys.argv[0] + ".icerik", "rb").read()
open(cikis, "wb").write(icerik)
'''


def _sahte_cevirici(tmp_path, icerik: bytes) -> str:
    yol = tmp_path / "sahte_dwg2dxf.py"
    yol.write_text(SAHTE_CEVIRICI, encoding="utf-8")
    (tmp_path / "sahte_dwg2dxf.py.icerik").write_bytes(icerik)
    return str(yol)


def test_eksik_cevrilmis_dwg_hata_verir(tmp_path, monkeypatch):
    tam = ornek_dxf()
    # 1) ENTITIES yarım, EOF yok
    yarim = tam[: tam.index(b"ENTITIES") + 4000]
    assert not okuyucu.eof_ile_bitiyor(yarim)
    with pytest.raises(okuyucu.OkumaHatasi, match="tam çevrilemedi"):
        okuyucu.dwg_cevir(b"AC1032 sahte", arac=_sahte_cevirici(tmp_path, yarim))
    # 2) EOF var ama model alanında hiç çizgi yok
    d = ezdxf.new("R2018")
    d.modelspace().add_text("yalnız yazı")
    bos = _dxf_bayt(d)
    cikti = okuyucu.dwg_cevir(b"AC1032 sahte", arac=_sahte_cevirici(tmp_path, bos))
    with pytest.raises(okuyucu.OkumaHatasi, match="tam çevrilemedi.*hiç çizgi yok"):
        okuyucu.oku(cikti, dwg_kaynakli=True)
    # 3) Tam çeviri okunur
    geo, ozet = okuyucu.oku(okuyucu.dwg_cevir(b"AC1032 sahte", arac=_sahte_cevirici(tmp_path, tam)),
                            dwg_kaynakli=True)
    assert abs(_katmanlar(ozet)["ISITMA GİDİŞ"]["uzunluk"] - BEKLENEN_3X) < 1e-3
    # 4) Çevirici yoksa açık mesaj
    monkeypatch.setattr(okuyucu, "dwg2dxf_yolu", lambda: None)
    with pytest.raises(okuyucu.OkumaHatasi, match="Farklı kaydet > DXF"):
        okuyucu.dwg_cevir(b"AC1032")


def test_alan_ozeti_ve_paket():
    geo, ozet = okuyucu.oku(ornek_dxf())
    g2 = okuyucu.geometri_ac(okuyucu.geometri_paketle(geo))
    bb = ozet["bbox"]
    alanlar = [{"tur": "plan", "kutu": [bb[0] - 1, bb[1] - 1, bb[2] + 1, bb[3] + 1]},
               {"tur": "sema", "kutu": [-200, 1800, 200, 2200]}]                      # YAY şema alanında
    a = okuyucu.alan_ozeti(g2, alanlar)
    assert a["YAY"]["plan_uzunluk"] == 0 and abs(a["YAY"]["sema_uzunluk"] - 100 * math.pi) < 1e-3
    assert abs(a["ISITMA GİDİŞ"]["plan_uzunluk"] - BEKLENEN_3X) < 1e-3
    on = okuyucu.onizleme_olustur(geo)
    assert set(on) >= {"bbox", "q", "katmanlar", "seg", "txt"}


# ------------------------------------------------------------------ API

def _now():
    return datetime.now(timezone.utc).isoformat()


def _ok(r, what):
    assert r.status_code in (200, 201, 202), f"{what}: {r.status_code} {r.text[:400]}"
    return r.json()


def _kullanici(anahtar, firma, izinler):
    email = f"test-mpr-{anahtar}-{RUN}@example.com"
    pw = secrets.token_urlsafe(18)
    uid = str(uuid.uuid4())
    _db.users.insert_one({
        "id": uid, "username": f"mpr-{anahtar}-{RUN}", "email": email, "password": _pwd.hash(pw),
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
    ctx = {"pA": str(uuid.uuid4()), "pB": str(uuid.uuid4())}
    _db.projeler.insert_many([
        {"id": ctx["pA"], "proje_adi": f"TEST_MPR_A_{RUN}", "firma_adi": FIRMA_A, "durum": "Aktif", "created_at": _now()},
        {"id": ctx["pB"], "proje_adi": f"TEST_MPR_B_{RUN}", "firma_adi": FIRMA_B, "durum": "Aktif", "created_at": _now()},
    ])
    uids, u = [], {}
    for anahtar, firma, izin in (("muh", FIRMA_A, hepsi), ("izle", FIRMA_A, goruntule), ("B", FIRMA_B, hepsi),
                                 ("N", None, hepsi)):
        uid, s = _kullanici(anahtar.lower(), firma, izin)
        uids.append(uid)
        u[anahtar] = s
    u["anon"] = requests.Session()
    ctx["u"] = u
    ctx["liste"] = _ok(u["muh"].post(f"{M}/listeler", json={"proje_id": ctx["pA"], "sistem": "Isıtma",
                                                             "blok_tipi": "A"}), "liste")
    yield ctx
    from bson import ObjectId
    from gridfs import GridFSBucket
    kova = GridFSBucket(_db, bucket_name="metraj_proje")
    for d in _db.metraj_proje_okumalari.find({"firma_adi": {"$in": [FIRMA_A, FIRMA_B]}}):
        for alan in ("kaynak_dosya_id", "geometri_dosya_id", "onizleme_dosya_id"):
            if d.get(alan):
                try:
                    kova.delete(ObjectId(d[alan]))
                except Exception:
                    pass
    for coll in ("metraj_listeleri", "metraj_kalemleri", "metraj_duzeltmeleri", "metraj_proje_okumalari"):
        _db[coll].delete_many({"firma_adi": {"$in": [FIRMA_A, FIRMA_B]}})
    _db.projeler.delete_many({"id": {"$in": [ctx["pA"], ctx["pB"]]}})
    _db.users.delete_many({"id": {"$in": uids}})
    _db.user_sessions.delete_many({"user_id": {"$in": uids}})


def _yukle(s, liste_id, ad, veri):
    return s.post(f"{M}/listeler/{liste_id}/proje-dosyalari", files={"dosya": (ad, veri, "application/octet-stream")},
                  timeout=300)


def _bekle(s, okuma_id, sure=180):
    son = time.time() + sure
    while time.time() < son:
        d = _ok(s.get(f"{M}/proje-okumalari/{okuma_id}", timeout=30), "okuma")
        if d["durum"] in ("hazir", "hata"):
            return d
        time.sleep(0.5)
    raise AssertionError(f"okuma bitmedi: {d}")


def test_api_yukle_oku_birim_alan_revizyon(env):
    muh = env["u"]["muh"]
    liste_id = env["liste"]["id"]
    r = _yukle(muh, liste_id, "ISITMA-A.dxf", ornek_dxf())
    assert r.status_code == 202, r.text[:300]
    ilk = r.json()
    assert ilk["durum"] == "bekliyor" and ilk["revizyon_no"] == 1 and "ozet" not in ilk
    d = _bekle(muh, ilk["id"])
    assert d["durum"] == "hazir", d.get("hata")
    k = _katmanlar(d["ozet"])
    assert abs(k["ISITMA GİDİŞ"]["uzunluk"] - BEKLENEN_3X) < 1e-3
    assert d["tahmini_katsayi"] == 0.01 and d["birim_katsayisi"] is None
    # Mongo belgesinde geometri yok; yalnızca GridFS referansı
    ham = _db.metraj_proje_okumalari.find_one({"id": ilk["id"]})
    assert "seg" not in json.dumps(ham, default=str) and ham["geometri_dosya_id"]

    # önizleme gzip JSON
    r = muh.get(f"{M}/proje-okumalari/{ilk['id']}/onizleme", timeout=30)
    assert r.status_code == 200
    on = r.json()
    assert "ISITMA GİDİŞ" in on["katmanlar"] and on["seg"]

    # birim doğrulama: 450 birimlik duvar sahada 4,5 m → 0,01; listeye yazılır
    d = _ok(muh.put(f"{M}/proje-okumalari/{ilk['id']}/birim", json={"olcu_birim": 450, "saha_metre": 4.5}), "birim")
    assert abs(d["birim_katsayisi"] - 0.01) < 1e-12 and d["birim_dogrulama"]["kaynak"] == "kullanici"
    liste = _ok(muh.get(f"{M}/listeler/{liste_id}"), "liste")["liste"]
    assert liste["proje_okuma_id"] == ilk["id"] and abs(liste["birim_katsayisi"] - 0.01) < 1e-12
    assert muh.put(f"{M}/proje-okumalari/{ilk['id']}/birim", json={"olcu_birim": 1, "saha_metre": 0}).status_code == 422

    # alanlar: YAY şema alanında → plan uzunluğuna girmez
    bb = d["ozet"]["bbox"]
    alanlar = [{"tur": "plan", "kutu": [bb[0] - 1, bb[1] - 1, bb[2] + 1, bb[3] + 1], "ad": "Kat planı"},
               {"tur": "sema", "kutu": [-200, 1800, 200, 2200], "ad": "Kolon şeması"}]
    d = _ok(muh.put(f"{M}/proje-okumalari/{ilk['id']}/alanlar", json={"alanlar": alanlar}), "alanlar")
    assert d["alan_ozeti"]["YAY"]["plan_uzunluk"] == 0
    assert abs(d["alan_ozeti"]["ISITMA GİDİŞ"]["plan_uzunluk"] - BEKLENEN_3X) < 1e-3
    assert muh.put(f"{M}/proje-okumalari/{ilk['id']}/alanlar",
                   json={"alanlar": [{"tur": "kesit", "kutu": [0, 0, 1, 1]}]}).status_code == 422

    # revizyon 2: eski okuma silinmez, birim katsayısı devralınır, liste yeni revizyonu kullanır
    r = _yukle(muh, liste_id, "ISITMA-A-rev2.dxf", ornek_dxf())
    ikinci = r.json()
    assert r.status_code == 202 and ikinci["revizyon_no"] == 2
    assert ikinci["birim_katsayisi"] == 0.01 and ikinci["birim_dogrulama"]["kaynak"] == "onceki_revizyon"
    assert _bekle(muh, ikinci["id"])["durum"] == "hazir"
    rv = _ok(muh.get(f"{M}/listeler/{liste_id}/proje-dosyalari"), "revizyonlar")
    assert [x["revizyon_no"] for x in rv["revizyonlar"]] == [2, 1] and rv["aktif_id"] == ikinci["id"]
    assert _db.metraj_proje_okumalari.find_one({"id": ilk["id"]})["alanlar"]            # rev 1 duruyor
    _ok(muh.put(f"{M}/listeler/{liste_id}/proje-dosyalari/aktif", json={"okuma_id": ilk["id"]}), "aktif")
    assert _ok(muh.get(f"{M}/listeler/{liste_id}"), "liste")["liste"]["proje_okuma_id"] == ilk["id"]
    env["okuma_id"] = ilk["id"]


def test_api_eksik_dosya_ve_dwg(env):
    muh = env["u"]["muh"]
    liste_id = env["liste"]["id"]
    tam = ornek_dxf()
    r = _yukle(muh, liste_id, "yarim.dxf", tam[: len(tam) // 2])
    assert r.status_code == 202
    d = _bekle(muh, r.json()["id"])
    assert d["durum"] == "hata" and "EOF" in d["hata"] and not d.get("geometri_dosya_id") and not d.get("ozet")
    # aktif revizyon hatalı okumaya geçmez
    assert _ok(muh.get(f"{M}/listeler/{liste_id}"), "liste")["liste"]["proje_okuma_id"] == env["okuma_id"]
    if not okuyucu.dwg2dxf_yolu():
        r = _yukle(muh, liste_id, "plan.dwg", b"AC1032" + b"\0" * 100)
        assert r.status_code == 422 and "Farklı kaydet > DXF" in r.json()["detail"]
    r = _yukle(muh, liste_id, "resim.png", b"\x89PNG....")
    assert r.status_code == 422


def test_api_firma_izolasyonu(env):
    u = env["u"]
    liste_id = env["liste"]["id"]
    oid = env["okuma_id"]
    for kim in ("B", "N"):
        s = u[kim]
        assert s.get(f"{M}/proje-okumalari/{oid}").status_code in DENY
        assert s.get(f"{M}/proje-okumalari/{oid}/onizleme").status_code in DENY
        assert s.get(f"{M}/listeler/{liste_id}/proje-dosyalari").status_code in DENY
        assert _yukle(s, liste_id, "x.dxf", ornek_dxf()).status_code in DENY
        assert s.put(f"{M}/proje-okumalari/{oid}/birim", json={"olcu_birim": 1, "saha_metre": 1}).status_code in DENY
        assert s.put(f"{M}/proje-okumalari/{oid}/alanlar", json={"alanlar": []}).status_code in DENY
        assert s.put(f"{M}/listeler/{liste_id}/proje-dosyalari/aktif", json={"okuma_id": oid}).status_code in DENY
    # yalnızca görme izni: okur, yazamaz
    iz = u["izle"]
    assert iz.get(f"{M}/proje-okumalari/{oid}").status_code == 200
    assert _yukle(iz, liste_id, "x.dxf", ornek_dxf()).status_code == 403
    assert iz.put(f"{M}/proje-okumalari/{oid}/alanlar", json={"alanlar": []}).status_code == 403
    assert u["anon"].get(f"{M}/proje-okumalari/{oid}").status_code == 401


def test_liste_silinince_okumalar_ve_dosyalar_silinir(env):
    muh = env["u"]["muh"]
    liste = _ok(muh.post(f"{M}/listeler", json={"proje_id": env["pA"], "sistem": "Isıtma", "blok_tipi": "Z"}), "liste")
    oid = _yukle(muh, liste["id"], "z.dxf", ornek_dxf()).json()["id"]
    d = _bekle(muh, oid)
    _ok(muh.delete(f"{M}/listeler/{liste['id']}"), "sil")
    assert _db.metraj_proje_okumalari.count_documents({"id": oid}) == 0
    from bson import ObjectId
    assert _db["metraj_proje.files"].count_documents({"_id": ObjectId(d["geometri_dosya_id"])}) == 0


# ------------------------------------------------------------------ büyük dosya (≈50 MB)

def buyuk_dxf(cizgi=400_000) -> bytes:
    d = ezdxf.new("R2018")
    m = d.modelspace()
    for i in range(cizgi):
        x = (i % 2000) * 37.0
        y = (i // 2000) * 53.0
        m.add_line((x, y), (x + 31.5, y + (i % 7)), dxfattribs={"layer": f"KAT{i % 12:02d}-ISITMA GIDIS HATTI"})
        if i % 20 == 0:
            m.add_text(f'Ø{1 + i % 3}½"', dxfattribs={"layer": "CAP YAZILARI", "height": 8}).set_placement((x, y + 10))
    return _dxf_bayt(d)


@pytest.mark.skipif(os.environ.get("METRAJ_BUYUK_TEST") != "1", reason="METRAJ_BUYUK_TEST=1 ile çalışır (birkaç dk)")
def test_buyuk_dosya_arka_planda_islenir(env):
    muh = env["u"]["muh"]
    veri = buyuk_dxf()
    assert len(veri) > 45 * 1024 * 1024, len(veri)
    import threading
    yerel = BASE_URL.replace("://localhost", "://127.0.0.1")   # Windows'ta 'localhost' yeni bağlantıda ~2 sn IPv6 gecikmesi
    saglik = requests.Session()             # kalıcı bağlantı (Windows'ta her yeni 'localhost' bağlantısı ~2 sn IPv6 gecikmesi)
    saglik.get(f"{yerel}/health", timeout=10)
    muh.get(f"{M}/proje-okuma/destek", timeout=10)
    # Yükleme sürerken de API yanıt vermeli
    yukleme_gecikme, bitti = [], threading.Event()
    yoklayici = requests.Session()
    yoklayici.get(f"{yerel}/health", timeout=10)

    def yokla():
        while not bitti.is_set():
            a = time.time()
            yoklayici.get(f"{yerel}/health", timeout=30)
            yukleme_gecikme.append(time.time() - a)
            time.sleep(0.2)

    th = threading.Thread(target=yokla, daemon=True)
    th.start()
    t0 = time.time()
    r = _yukle(muh, env["liste"]["id"], "buyuk.dxf", veri)
    yukleme_suresi = time.time() - t0
    bitti.set()
    th.join(timeout=35)
    assert r.status_code == 202, r.text[:300]
    assert max(yukleme_gecikme) < 1.0, max(yukleme_gecikme)
    oid = r.json()["id"]
    ilerlemeler, gecikmeler = [], []
    while True:
        a = time.time()
        assert saglik.get(f"{yerel}/health", timeout=10).status_code == 200
        d = _ok(muh.get(f"{M}/proje-okumalari/{oid}", timeout=10), "okuma")
        gecikmeler.append(time.time() - a)
        ilerlemeler.append(d["ilerleme"])
        if d["durum"] in ("hazir", "hata"):
            break
        assert time.time() - t0 < 900
        time.sleep(1)
    assert d["durum"] == "hazir", d.get("hata")
    assert ilerlemeler == sorted(ilerlemeler) and len(set(ilerlemeler)) > 4, ilerlemeler
    assert max(gecikmeler) < 1.0, max(gecikmeler)                     # API işleme sırasında yanıt veriyor
    assert d["ozet"]["eleman"]["parca"] == 400_000
    toplam = sum(k["uzunluk"] for k in d["ozet"]["katmanlar"])
    beklenen = sum(math.hypot(31.5, i % 7) for i in range(400_000))
    assert abs(toplam - beklenen) < 1e-3 * beklenen / 1e3
    assert d["onizleme_boyut"] < 15 * 1024 * 1024
    on = muh.get(f"{M}/proje-okumalari/{oid}/onizleme", timeout=60).json()
    cizilen = sum(len(v) for v in on["seg"].values()) // 4
    assert cizilen == okuyucu.ONIZLEME_PARCA_SINIRI and on["atlanan_parca"] == 400_000 - cizilen
    print(f"\n50MB: {len(veri)/1048576:.1f} MB, süre {time.time()-t0:.0f} sn, en yavaş istek {max(gecikmeler):.2f} sn, "
          f"önizleme {d['onizleme_boyut']/1048576:.1f} MB, yükleme {yukleme_suresi:.1f} sn "
          f"(yükleme sırasında en yavaş istek {max(yukleme_gecikme):.2f} sn)")
