"""
Metraj "Projeden hesapla" M4 — katman eşleme, zincirler, çap atama, sembol, kolon, onay ve yeniden hesaplama.

Kabul kriterleri:
  - Örnek DXF (iki çaplı bir hat, bir T bağlantı, yanlış katmandaki boru, sembol kollektör) elle hesapla birebir;
    kollektör "ölçülemez" kalemi olarak gelir.
  - Çap belirsiz grup doluyken onay (aktar) reddedilir.
  - Yeni revizyon yüklenip yeniden hesaplanınca daha önce düzeltilmiş kalemlerin düzeltmeleri durur.

Test verisi: yalnızca @example.com; şifreler çalışma anında üretilir.
"""
from __future__ import annotations

import io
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

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _helpers import _pwd  # noqa: E402
from services import metraj_proje_okuyucu as okuyucu  # noqa: E402
from services.metraj_hesap import etiket_cozumle, hesapla, kolon_kalemleri  # noqa: E402

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "http://localhost:8001").rstrip("/")
API = f"{BASE_URL}/api"
M = f"{API}/metraj"
RUN = uuid.uuid4().hex[:8]
FIRMA_A = f"TEST_MH_A_{RUN}"
FIRMA_B = f"TEST_MH_B_{RUN}"
DENY = (403, 404)

_db = MongoClient(os.environ.get("MONGO_URL", "mongodb://localhost:27017"))[os.environ.get("DB_NAME", "test_database")]

BORU = {"tur": "boru", "malzeme": "Siyah çelik boru", "sistem": "Isıtma"}


# ------------------------------------------------------------------ örnek çizim (1 birim = 1 cm)

def ornek_dxf(rev: int = 1, belirsiz_hat: bool = True) -> bytes:
    """
    ISITMA GIDIS:  A (0,0)→(500,0) iki parça, 240–242 arası 2 cm çapraz geçiş boşluğu, etiket 2''
                   B (500,0)→(1000,0)→(1000,500) tek polyline; 1 1/2'' ve 1¼'' etiketleri → iki çaplı hat
                   C (500,0)→(500,300) T bağlantısı, etiket "80547 Watt-1''"
                   (belirsiz_hat) (0,800)→(300,800) etiketsiz ayrı hat → ÇAP BELİRSİZ
    AKÜMÜLASYON TANKI PLAN: yanlış katmandaki boru (2000,0)→(2400,0) DN50 + tank dikdörtgeni
    KOLLEKTÖR: kapalı dikdörtgen 116×40 (planda 1,16 m görünen sembol)
    DUVAR: mimari çizgi
    rev 2: A hattı (-100,0)'dan başlar (6 m), yanlış katmandaki boru yok.
    Elle hesap (rev 1): 2" 5 m · 1½" 5 m · 1¼" 5 m · 1" 3 m · DN50 4 m.
    """
    doc = ezdxf.new("R2010")
    doc.header["$INSUNITS"] = 5
    msp = doc.modelspace()
    for ad in ("ISITMA GIDIS", "AKÜMÜLASYON TANKI PLAN", "KOLLEKTÖR", "DUVAR"):
        doc.layers.add(ad)
    g = {"layer": "ISITMA GIDIS"}
    bas = 0 if rev == 1 else -100
    msp.add_line((bas, 0), (240, 0), dxfattribs=g)
    msp.add_line((242, 0), (500, 0), dxfattribs=g)
    msp.add_lwpolyline([(500, 0), (1000, 0), (1000, 500)], dxfattribs=g)
    msp.add_line((500, 0), (500, 300), dxfattribs=g)
    msp.add_text("2''", height=10, dxfattribs={**g, "insert": (250, 12)})
    msp.add_text("1 1/2''", height=10, dxfattribs={**g, "insert": (750, 12)})
    msp.add_text("1¼''", height=10, dxfattribs={**g, "insert": (1012, 300), "rotation": 90})
    msp.add_text("80547 Watt-1''", height=10, dxfattribs={**g, "insert": (512, 100), "rotation": 90})
    if belirsiz_hat:
        msp.add_line((0, 800), (300, 800), dxfattribs=g)
    a = {"layer": "AKÜMÜLASYON TANKI PLAN"}
    if rev == 1:
        msp.add_line((2000, 0), (2400, 0), dxfattribs=a)
        msp.add_text("DN50", height=10, dxfattribs={**a, "insert": (2200, 12)})
    msp.add_lwpolyline([(2500, -50), (2700, -50), (2700, 50), (2500, 50)], close=True, dxfattribs=a)
    msp.add_lwpolyline([(1100, -20), (1216, -20), (1216, 20), (1100, 20)], close=True,
                       dxfattribs={"layer": "KOLLEKTÖR"})
    msp.add_line((-100, -200), (3000, -200), dxfattribs={"layer": "DUVAR"})
    buf = io.StringIO()
    doc.write(buf)
    return buf.getvalue().encode("utf-8")


def _geo(veri: bytes) -> dict:
    geo, _ozet = okuyucu.oku(veri, None, False)
    return okuyucu.geometri_ac(okuyucu.geometri_paketle(geo))


ESLEME = {"ISITMA GIDIS": BORU, "AKÜMÜLASYON TANKI PLAN": {"tur": "mimari"}, "KOLLEKTÖR": {"tur": "sembol"},
          "DUVAR": {"tur": "mimari"}}
ALAN_ESLEME = [{"katman": "AKÜMÜLASYON TANKI PLAN", "kutu": [1900, -20, 2450, 20], **BORU}]
BEKLENEN = {'2"': 5.0, '1½"': 5.0, '1¼"': 5.0, '1"': 3.0, "DN50": 4.0}


# ------------------------------------------------------------------ birim testleri

def test_etiket_bicimleri():
    beklenen = {'1"': '1"', '1¼"': '1¼"', "1¼''": '1¼"', '1 1/4"': '1¼"', "2 1/2": '2½"', "2½''": '2½"',
                "DN50": "DN50", "Ø26": "Ø26", "Ø110": "Ø110", "%%c32": "Ø32"}
    for metin, cap in beklenen.items():
        assert etiket_cozumle(metin) == (cap, None), metin
    assert etiket_cozumle("80547 Watt-2''") == ('2"', 80547.0)
    assert etiket_cozumle("12,5 kW 1''") == ('1"', 12500.0)
    assert etiket_cozumle("MAHAL 12") == (None, None)


def test_ornek_dxf_elle_hesapla_birebir():
    geo = _geo(ornek_dxf(belirsiz_hat=False))
    r = hesapla(geo, {"esleme": ESLEME, "alan_esleme": ALAN_ESLEME}, 0.01)
    assert {k["cap"]: k["proje_miktari"] for k in r["kalemler"]} == BEKLENEN
    assert all(k["guven"] == "yüksek" for k in r["kalemler"])
    assert r["belirsiz"] == [] and r["onay_hazir"]
    assert r["istatistik"]["bosluk_kapatilan"] == 1 and r["istatistik"]["t_noktasi"] == 1
    # yük etiketi ayrıca saklanır
    assert any(z["yuk"] == 80547.0 and z["cap"] == '1"' for z in r["zincirler"])
    # tank dikdörtgeni (kapalı) ve kollektör boru sayılmaz; kollektör sembol adayı
    kol = [s for s in r["sembol_adaylari"] if s["katman"] == "KOLLEKTÖR"]
    assert len(kol) == 1 and kol[0]["en_m"] == 1.16 and kol[0]["tur_onerisi"] == "kollektor"
    # fittings: T (2"), 1½"→1¼" köşede dirsek, 2"→1½" redüksiyon
    fit = {(f["tur"], f["cap"]): f["adet"] for f in r["fittings"]}
    assert fit == {("Te", '2"'): 1, ("Dirsek", '1½"'): 1, ("Redüksiyon", '2" × 1½"'): 1}
    # kollektör işaretlenince miktarsız, ölçülemez
    s = hesapla(geo, {"esleme": ESLEME, "alan_esleme": ALAN_ESLEME,
                      "semboller": [{"id": "k1", "aday_id": kol[0]["id"], "tur": "kollektor"}]}, 0.01)
    assert s["sembol_kalemleri"][0]["malzeme"] == "Kollektör"
    assert s["sembol_kalemleri"][0]["proje_miktari"] is None and s["sembol_kalemleri"][0]["guven"] == "ölçülemez"


def test_devralma_bolum_cift_ve_belirsiz():
    doc = ezdxf.new("R2010")
    msp = doc.modelspace()
    g = {"layer": "ISITMA"}
    msp.add_line((0, 0), (400, 0), dxfattribs=g)          # etiketli
    msp.add_line((400, 0), (400, 100), dxfattribs=g)      # T'den çıkan dal (etiketsiz, dik → devralamaz)
    msp.add_line((400, 0), (700, 0), dxfattribs=g)        # aynı doğrultu → devralır
    msp.add_text("DN40", height=10, dxfattribs={**g, "insert": (150, 10)})
    geo = _geo(_dxf_bayt(doc))
    esleme = {"ISITMA": {**BORU, "cift": True}}
    bolumler = [{"id": "b1", "ad": "Kazan dairesi", "kutu": [-10, -10, 450, 150]},
                {"id": "b2", "ad": "Bodrum dağıtım", "kutu": [450, -10, 800, 150]}]
    r = hesapla(geo, {"esleme": esleme, "bolumler": bolumler}, 0.01)
    z = {round(x["ham_metre"], 2): x for x in r["zincirler"]}
    assert z[3.0]["cap"] == "DN40" and z[3.0]["guven"] == "orta" and z[3.0]["kaynak"]["tur"] == "devralma"
    assert z[1.0]["cap"] is None and r["belirsiz"] == [z[1.0]["id"]] and not r["onay_hazir"]
    assert z[4.0]["metre"] == 8.0                       # ×2 (gidiş+dönüş)
    k = {(x["bolum"], x["cap"]): x for x in r["kalemler"]}
    assert k[("Kazan dairesi", "DN40")]["proje_miktari"] == 8.0
    assert k[("Bodrum dağıtım", "DN40")]["proje_miktari"] == 6.0
    assert k[("Bodrum dağıtım", "DN40")]["guven"] == "orta"
    # elle çap → düşük; metrajdan çıkar
    r2 = hesapla(geo, {"esleme": esleme, "zincir_duzeltme": {z[1.0]["id"]: {"cap": "1''"}}}, 0.01)
    assert r2["onay_hazir"] and [x for x in r2["kalemler"] if x["cap"] == '1"'][0]["guven"] == "düşük"
    r3 = hesapla(geo, {"esleme": esleme, "zincir_duzeltme": {z[1.0]["id"]: {"haric": True}}}, 0.01)
    assert r3["onay_hazir"] and not any(x["cap"] == '1"' for x in r3["kalemler"])


def _dxf_bayt(doc) -> bytes:
    buf = io.StringIO()
    doc.write(buf)
    return buf.getvalue().encode("utf-8")


def test_kilavuz_engel_ve_yuk_kontrolu():
    doc = ezdxf.new("R2010")
    msp = doc.modelspace()
    g = {"layer": "ISITMA"}
    msp.add_line((0, 0), (1000, 0), dxfattribs=g)          # ana hat
    msp.add_line((500, 0), (500, 400), dxfattribs=g)       # dal 1
    msp.add_line((0, 30), (1000, 30), dxfattribs={"layer": "ISITMA2"})  # paralel başka hat (engel)
    # ana hattın etiketi diğer hattın üstünde: arada başka zincir var → atlanır; kılavuzla dala bağlanan etiket
    msp.add_text("10000 W-2''", height=8, dxfattribs={**g, "insert": (200, 40)})
    msp.add_text("1''", height=8, dxfattribs={**g, "insert": (300, 15)})
    msp.add_text("6000 W-1''", height=8, dxfattribs={**g, "insert": (700, 200)})
    msp.add_leader([(500, 200), (690, 204)], dxfattribs=g)
    msp.add_text("3000 W-1''", height=8, dxfattribs={**g, "insert": (800, 10)})
    geo = _geo(_dxf_bayt(doc))
    r = hesapla(geo, {"esleme": {"ISITMA": BORU, "ISITMA2": {**BORU, "malzeme": "Galvaniz boru"}}}, 0.01)
    dal = [z for z in r["zincirler"] if z["ham_metre"] == 4.0][0]
    assert dal["cap"] == '1"' and dal["kaynak"]["yontem"] == "kilavuz" and dal["yuk"] == 6000.0
    sol = [z for z in r["zincirler"] if z["ham_metre"] == 5.0 and z["grup"].startswith("Siyah")]
    # 2'' etiketi engelin ardında → sol hat 1'' alır (en yakın bakan etiket)
    assert all(z["cap"] == '1"' for z in sol)
    # T noktası: sol hattın yükü yok → kontrol yapılmaz; yükler eklenince 6000+3000 ≠ 10000 uyarısı
    doc2 = ezdxf.new("R2010")
    m2 = doc2.modelspace()
    m2.add_line((0, 0), (500, 0), dxfattribs=g)
    m2.add_line((500, 0), (1000, 0), dxfattribs=g)
    m2.add_line((500, 0), (500, 400), dxfattribs=g)
    m2.add_text("10000 W-2''", height=8, dxfattribs={**g, "insert": (200, 10)})
    m2.add_text("6000 W-1''", height=8, dxfattribs={**g, "insert": (510, 200), "rotation": 90})
    m2.add_text("3000 W-1''", height=8, dxfattribs={**g, "insert": (800, 10)})
    r = hesapla(_geo(_dxf_bayt(doc2)), {"esleme": {"ISITMA": BORU}}, 0.01)
    assert len(r["yuk_uyarilari"]) == 1
    u = r["yuk_uyarilari"][0]
    assert u["giren_w"] == 10000.0 and u["cikan_w"] == 9000.0 and u["fark_w"] == 1000.0


def test_kolon_formu():
    k = kolon_kalemleri([{"no": "K1", "baslangic_kat": 0, "bitis_kat": 4, "caplar": ['1¼"', '1¼"', '1"', '3/4"'],
                          "cift": True, "malzeme": "Siyah çelik boru"},
                         {"no": "K2", "baslangic_kat": -1, "bitis_kat": 1, "kat_yuksekligi": 3.0, "caplar": ['1"']}],
                        2.91)
    d = {x["cap"]: x["proje_miktari"] for x in k}
    assert d == {'1¼"': round(2 * 2.91 * 2, 3), '1"': round(2.91 * 2 + 2 * 3.0, 3), '¾"': round(2.91 * 2, 3)}


# ------------------------------------------------------------------ API

def _now():
    return datetime.now(timezone.utc).isoformat()


def _ok(r, what):
    assert r.status_code in (200, 201, 202), f"{what}: {r.status_code} {r.text[:400]}"
    return r.json()


def _kullanici(anahtar, firma, izinler):
    email = f"test-mh-{anahtar}-{RUN}@example.com"
    pw = secrets.token_urlsafe(18)
    uid = str(uuid.uuid4())
    _db.users.insert_one({
        "id": uid, "username": f"mh-{anahtar}-{RUN}", "email": email, "password": _pwd.hash(pw),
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
        {"id": ctx["pA"], "proje_adi": f"TEST_MH_A_{RUN}", "firma_adi": FIRMA_A, "durum": "Aktif", "created_at": _now()},
        {"id": ctx["pB"], "proje_adi": f"TEST_MH_B_{RUN}", "firma_adi": FIRMA_B, "durum": "Aktif", "created_at": _now()},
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
    kova = GridFSBucket(_db, bucket_name="metraj_proje")
    for coll, alanlar in (("metraj_proje_okumalari", ("kaynak_dosya_id", "geometri_dosya_id", "onizleme_dosya_id")),
                          ("metraj_proje_hesaplari", ("zincir_dosya_id",))):
        for d in _db[coll].find({"firma_adi": {"$in": [FIRMA_A, FIRMA_B]}}):
            for alan in alanlar:
                if d.get(alan):
                    try:
                        kova.delete(ObjectId(d[alan]))
                    except Exception:
                        pass
    for coll in ("metraj_listeleri", "metraj_kalemleri", "metraj_duzeltmeleri", "metraj_proje_okumalari",
                 "metraj_proje_hesaplari", "metraj_esleme_sablonlari"):
        _db[coll].delete_many({"firma_adi": {"$in": [FIRMA_A, FIRMA_B]}})
    _db.projeler.delete_many({"id": {"$in": [ctx["pA"], ctx["pB"]]}})
    _db.users.delete_many({"id": {"$in": uids}})
    _db.user_sessions.delete_many({"user_id": {"$in": uids}})


def _liste(s, proje_id, blok):
    return _ok(s.post(f"{M}/listeler", json={"proje_id": proje_id, "sistem": "Isıtma", "blok_tipi": blok}), "liste")


def _oku(s, liste_id, veri, ad="ISITMA.dxf"):
    r = s.post(f"{M}/listeler/{liste_id}/proje-dosyalari", files={"dosya": (ad, veri, "application/octet-stream")},
               timeout=120)
    assert r.status_code == 202, r.text[:300]
    oid = r.json()["id"]
    son = time.time() + 120
    while time.time() < son:
        d = _ok(s.get(f"{M}/proje-okumalari/{oid}", timeout=30), "okuma")
        if d["durum"] in ("hazir", "hata"):
            assert d["durum"] == "hazir", d.get("hata")
            _ok(s.put(f"{M}/proje-okumalari/{oid}/birim", json={"olcu_birim": 100, "saha_metre": 1}), "birim")
            return oid
        time.sleep(0.5)
    raise AssertionError("okuma bitmedi")


def _kalemler(s, liste_id):
    return _ok(s.get(f"{M}/listeler/{liste_id}", timeout=30), "liste")["kalemler"]


def test_api_esleme_onay_aktar_ve_revizyon(env):
    muh = env["u"]["muh"]
    liste = _liste(muh, env["pA"], "A")
    oid = _oku(muh, liste["id"], ornek_dxf())

    h = _ok(muh.get(f"{M}/proje-hesaplari/{oid}"), "hesap")
    e = {x["katman"]: x for x in h["esleme"]}
    assert not h["hesaplandi"] and h["birim_dogrulandi"]
    assert e["ISITMA GIDIS"]["tur"] == "boru" and e["ISITMA GIDIS"]["kaynak"] == "oneri"
    assert e["DUVAR"]["tur"] == "mimari" and e["KOLLEKTÖR"]["tur"] == "sembol"
    # henüz hesaplanmadı → aktarılamaz
    assert muh.post(f"{M}/proje-hesaplari/{oid}/aktar", json={}).status_code == 409

    h = _ok(muh.put(f"{M}/proje-hesaplari/{oid}", json={
        "esleme": [{"katman": k, **v} for k, v in ESLEME.items()], "alan_esleme": ALAN_ESLEME}), "eşle")
    assert h["hesaplandi"] and not h["eskimis"]
    assert {k["cap"]: k["proje_miktari"] for k in h["kalemler"]} == BEKLENEN
    assert len(h["belirsiz"]) == 1 and not h["onay_hazir"]
    # Kabul: çap belirsiz grup doluyken onay pasif
    r = muh.post(f"{M}/proje-hesaplari/{oid}/aktar", json={})
    assert r.status_code == 409 and "belirsiz" in r.text
    assert _kalemler(muh, liste["id"]) == []

    # zincir çizgileri gzip JSON
    r = muh.get(f"{M}/proje-hesaplari/{oid}/zincirler")
    assert r.headers.get("content-encoding") == "gzip"
    zin = r.json()   # requests gzip'i açar
    assert len(zin) == h["istatistik"]["zincir"] and all(len(z["cizgi"]) % 4 == 0 for z in zin)

    # dokunulan çizgi: belirsiz hat → metraja girmez; kollektör sembolü işaretle
    sec = _ok(muh.post(f"{M}/proje-hesaplari/{oid}/cizgi-sec", json={"x": 150, "y": 801, "r": 5}), "seç")
    assert sec["katman"] == "ISITMA GIDIS" and sec["uzunluk_m"] == 3.0
    kol = [s for s in h["sembol_adaylari"] if s["katman"] == "KOLLEKTÖR"][0]
    h = _ok(muh.put(f"{M}/proje-hesaplari/{oid}", json={
        "zincir_duzeltme": [{"zincir": h["belirsiz"][0], "haric": True}],
        "semboller": [{"aday_id": kol["id"], "tur": "kollektor"}]}), "düzelt")
    assert h["onay_hazir"] and h["sembol_kalemleri"][0]["guven"] == "ölçülemez"

    r = _ok(muh.post(f"{M}/proje-hesaplari/{oid}/aktar", json={}), "aktar")
    assert r["eklenen"] == 6 and r["guncellenen"] == 0
    kal = {k["cap"] or k["malzeme"]: k for k in _kalemler(muh, liste["id"])}
    for cap, m in BEKLENEN.items():
        assert kal[cap]["proje_miktari"] == m and kal[cap]["kaynak"] == "otomatik"
        assert kal[cap]["guven"] == "yüksek" and kal[cap]["kaynak_referansi"]["okuma_id"] == oid
    assert kal["Kollektör"]["proje_miktari"] is None and kal["Kollektör"]["guven"] == "ölçülemez"
    assert "imalat ölçüsü" in kal["Kollektör"]["not"]

    # fittings ayrı düğme
    f = _ok(muh.post(f"{M}/proje-hesaplari/{oid}/aktar", json={"fittings": True}), "fittings")
    assert f["eklenen"] == 3
    fk = [k for k in _kalemler(muh, liste["id"]) if k["kaynak"] == "otomatik-tahmin"]
    assert len(fk) == 3 and all(k["birim"] == "adet" and k["guven"] == "orta" for k in fk)

    # kullanıcı 2" kalemini düzeltir
    k2 = kal['2"']
    _ok(muh.post(f"{M}/kalemler/{k2['id']}/duzelt", json={"duzeltilmis_miktar": 5.4, "sebep": "Sahada ölçüldü"}),
        "düzelt")

    # yeni revizyon: 2" hattı 6 m, yanlış katmandaki DN50 yok
    oid2 = _oku(muh, liste["id"], ornek_dxf(rev=2), "ISITMA-rev2.dxf")
    h2 = _ok(muh.get(f"{M}/proje-hesaplari/{oid2}"), "hesap2")
    assert h2["alan_esleme"] and h2["semboller"] and h2["onceki_hesap_okuma_id"] == oid
    assert all(x["kaynak"] == "sablon" for x in h2["esleme"])
    h2 = _ok(muh.put(f"{M}/proje-hesaplari/{oid2}", json={}), "hesapla2")
    h2 = _ok(muh.put(f"{M}/proje-hesaplari/{oid2}", json={
        "zincir_duzeltme": [{"zincir": z, "haric": True} for z in h2["belirsiz"]]}), "hariç2")
    r = _ok(muh.post(f"{M}/proje-hesaplari/{oid2}/aktar", json={}), "aktar2")
    assert r["eklenen"] == 0 and r["projede_bulunamadi"] == 1 and r["uyari"] == 1
    kal2 = {k["cap"] or k["malzeme"]: k for k in _kalemler(muh, liste["id"]) if k["kaynak"] != "otomatik-tahmin"}
    # Kabul: düzeltme korunur, yalnız proje miktarı güncellenir ve uyarı çıkar
    assert kal2['2"']["proje_miktari"] == 6.0 and kal2['2"']["duzeltilmis_miktar"] == 5.4
    assert kal2['2"']["kaynak"] == "otomatik+düzeltilmiş"
    assert kal2['2"']["proje_uyarisi"]["metin"] == "Proje değişti: eski 5, yeni 6, düzeltmeniz 5.4, kontrol edin"
    assert kal2["DN50"]["projede_bulunamadi"] and kal2["DN50"]["proje_miktari"] == 4.0
    assert kal2['1"']["proje_uyarisi"] is None and not kal2['1"']["projede_bulunamadi"]
    assert len(kal2) == 6
    g = _db.metraj_duzeltmeleri.find_one({"kalem_id": k2["id"], "alan": "proje_miktari"})
    assert g and g["eski_deger"] == 5.0 and g["yeni_deger"] == 6.0

    # aynı projenin başka blok dosyası: şablondan eşleme
    liste_b = _liste(muh, env["pA"], "B")
    oid3 = _oku(muh, liste_b["id"], ornek_dxf(), "ISITMA-B.dxf")
    h3 = _ok(muh.get(f"{M}/proje-hesaplari/{oid3}"), "hesap3")
    e3 = {x["katman"]: x for x in h3["esleme"]}
    assert e3["AKÜMÜLASYON TANKI PLAN"]["tur"] == "mimari" and e3["AKÜMÜLASYON TANKI PLAN"]["kaynak"] == "sablon"
    env["oid"] = oid


def test_api_firma_izolasyonu(env):
    oid = env.get("oid")
    if not oid:
        pytest.skip("önceki test çalışmadı")
    u = env["u"]
    for kim in ("B", "N", "anon"):
        assert u[kim].get(f"{M}/proje-hesaplari/{oid}").status_code in DENY + (401,)
        assert u[kim].get(f"{M}/proje-hesaplari/{oid}/zincirler").status_code in DENY + (401,)
        assert u[kim].put(f"{M}/proje-hesaplari/{oid}", json={}).status_code in DENY + (401,)
        assert u[kim].post(f"{M}/proje-hesaplari/{oid}/aktar", json={}).status_code in DENY + (401,)
        assert u[kim].post(f"{M}/proje-hesaplari/{oid}/cizgi-sec", json={"x": 0, "y": 0, "r": 1}).status_code \
            in DENY + (401,)
    # görüntüleme yetkili kullanıcı okur ama değiştiremez
    assert u["izle"].get(f"{M}/proje-hesaplari/{oid}").status_code == 200
    assert u["izle"].put(f"{M}/proje-hesaplari/{oid}", json={}).status_code == 403
    assert u["izle"].post(f"{M}/proje-hesaplari/{oid}/aktar", json={}).status_code == 403
    # B firmasının şablonu A'nınkini görmez
    assert _db.metraj_esleme_sablonlari.count_documents({"firma_adi": FIRMA_B}) == 0
