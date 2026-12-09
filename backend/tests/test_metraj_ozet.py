"""Metraj proje özeti, blok çarpanı, Excel/PDF çıktısı ve Excel'den geri yükleme.

Kabul ölçütleri:
  - 5 blok tipi (adetleri 5, 5, 12, 7, 3) ile özet doğru topluyor (beklenen değerler elle hesaplandı, aşağıda).
  - Excel hücreleri formül: Geçerli / Fire dahil / Toplam ve Özet'teki SUMIF bağlantıları.
    (Excel'de hücre değiştirince yeniden hesaplanması ayrıca Excel'in kendisiyle doğrulandı.)
  - Excel'den geri yüklemede sebep girilmeden kayıt yapılamıyor; proje miktarı değişikliği yok sayılıp uyarılıyor.
  - Blok adedi değişikliği sebep ister ve geçmişe yazılır.
  - Başka firmanın kullanıcısı özete/çıktıya erişemez; başka firmanın kalemlerini Excel'den yükleyemez.
"""
from __future__ import annotations

import io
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
FIRMA_A = f"TEST_MOZ_A_{RUN}"
FIRMA_B = f"TEST_MOZ_B_{RUN}"
DENY = (403, 404)

_db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]

# Blok tipleri, adetleri ve 2" siyah çelik boru proje miktarları (fire %10), ½" vana adetleri (fire 0)
BLOKLAR = [("A", 5, 12, 2), ("B", 5, 8, 2), ("C", 12, 20, 4), ("D", 7, 15, 3), ("E", 3, 6, 1)]
# Elle hesap — boru 2": 12×1,1×5=66 · 8×1,1×5=44 · 20×1,1×12=264 · 15×1,1×7=115,5 · 6×1,1×3=19,8 → 509,3
#             vana ½":  2×5=10 · 2×5=10 · 4×12=48 · 3×7=21 · 1×3=3 → 92
BORU_TOPLAMLARI = {"A": 66.0, "B": 44.0, "C": 264.0, "D": 115.5, "E": 19.8}
BORU_GENEL = 509.3
VANA_GENEL = 92.0
# C bloğunda boru 22 m'ye düzeltilince: 22×1,1×12 = 290,4 → genel 509,3 − 264 + 290,4 = 535,7
BORU_GENEL_DUZELTME_SONRASI = 535.7


def _now():
    return datetime.now(timezone.utc).isoformat()


def _ok(r, what):
    assert r.status_code in (200, 201), f"{what}: {r.status_code} {r.text[:400]}"
    return r.json()


def _kullanici(anahtar, firma, izinler):
    email = f"test-moz-{anahtar}-{RUN}@example.com"
    pw = secrets.token_urlsafe(18)
    uid = str(uuid.uuid4())
    _db.users.insert_one({
        "id": uid, "username": f"moz-{anahtar}-{RUN}", "email": email, "password": _pwd.hash(pw),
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
    saha = {**default_permissions(), "metraj_view": True, "metraj_create": True}
    ctx = {"pA": str(uuid.uuid4()), "pB": str(uuid.uuid4())}
    _db.projeler.insert_many([
        {"id": ctx["pA"], "proje_adi": f"TEST_MOZ_A_{RUN}", "firma_adi": FIRMA_A, "durum": "Aktif", "created_at": _now()},
        {"id": ctx["pB"], "proje_adi": f"TEST_MOZ_B_{RUN}", "firma_adi": FIRMA_B, "durum": "Aktif", "created_at": _now()},
    ])
    uids, u = [], {}
    for anahtar, firma, izin in (("muh", FIRMA_A, hepsi), ("saha", FIRMA_A, saha), ("B", FIRMA_B, hepsi),
                                 ("N", None, hepsi)):
        uid, s = _kullanici(anahtar.lower(), firma, izin)
        uids.append(uid)
        u[anahtar] = s
    u["anon"] = requests.Session()
    ctx["u"] = u

    # 5 blok tipi
    muh = u["muh"]
    ctx["listeler"], ctx["boru"] = {}, {}
    for blok, adet, boru, vana in BLOKLAR:
        liste = _ok(muh.post(f"{M}/listeler", json={"proje_id": ctx["pA"], "sistem": "Isıtma", "blok_tipi": blok,
                                                    "blok_adedi": adet}), "liste")
        kalemler = [
            {"bolum": "Kolonlar", "malzeme": "Siyah çelik boru", "cap": '2"', "birim": "m", "proje_miktari": boru,
             "fire_orani": 10},
            {"bolum": "Daire içi", "malzeme": "Vana", "cap": "1/2", "birim": "adet", "proje_miktari": vana,
             "fire_orani": 0},
        ]
        if blok == "A":
            kalemler += [
                {"malzeme": "Siyah çelik boru", "cap": "1 1/4", "birim": "m", "proje_miktari": 1, "fire_orani": 0},
                {"malzeme": "Siyah çelik boru", "cap": "3\"", "birim": "m", "proje_miktari": 1, "fire_orani": 0},
                {"malzeme": "Siyah çelik boru", "cap": "DN65", "birim": "m", "proje_miktari": 1, "fire_orani": 0},
            ]
        if blok == "D":
            kalemler.append({"bolum": "Kazan dairesi", "malzeme": "Kollektör", "birim": "adet", "guven": "ölçülemez"})
        eklenen = _ok(muh.post(f"{M}/listeler/{liste['id']}/kalemler", json={"kalemler": kalemler}), "kalem")["eklenen"]
        ctx["listeler"][blok] = liste
        ctx["boru"][blok] = eklenen[0]
    yield ctx
    for coll in ("metraj_listeleri", "metraj_kalemleri", "metraj_duzeltmeleri"):
        _db[coll].delete_many({"firma_adi": {"$in": [FIRMA_A, FIRMA_B]}})
    _db.projeler.delete_many({"id": {"$in": [ctx["pA"], ctx["pB"]]}})
    _db.users.delete_many({"id": {"$in": uids}})
    _db.user_sessions.delete_many({"user_id": {"$in": uids}})


def _ozet(s, proje_id, sistem="Isıtma"):
    return s.get(f"{M}/ozet", params={"proje_id": proje_id, "sistem": sistem})


def _satir(ozet, malzeme, cap, birim):
    return next(s for s in ozet["satirlar"] if (s["malzeme"], s["cap"], s["birim"]) == (malzeme, cap, birim))


# ------------------------------------------------------------------ çap → inç

@pytest.mark.parametrize("cap,inc", [
    ('6"', 6), ('5"', 5), ('4"', 4), ('3"', 3), ('2½"', 2.5), ('2"', 2), ('1½"', 1.5), ('1¼"', 1.25), ('1"', 1),
    ('¾"', 0.75), ('½"', 0.5), ("1 1/4", 1.25), ("DN25", 1), ("DN32", 1.25), ("DN40", 1.5), ("DN50", 2),
    ("DN65", 2.5), ("DN80", 3), ("DN100", 4), ("DN125", 5), ("DN150", 6), ("", None), ("PE-X 16x2", None),
])
def test_cap_inc(cap, inc):
    from services.metraj_cap import cap_inc
    assert cap_inc(cap) == inc


def test_cap_siralama_buyukten_kucuge():
    from services.metraj_cap import cap_sira_anahtari
    karisik = ['½"', '2"', '6"', '1¼"', "", '¾"', '3"', '2½"', '1"', '5"', '1½"', '4"']
    assert sorted(karisik, key=cap_sira_anahtari) == ['6"', '5"', '4"', '3"', '2½"', '2"', '1½"', '1¼"', '1"', '¾"', '½"', ""]
    # DN değeri inç karşılığının yanına düşer
    assert sorted(['1"', "DN80", '4"', "DN40"], key=cap_sira_anahtari) == ['4"', "DN80", "DN40", '1"']


# ------------------------------------------------------------------ özet

def test_bes_blok_tipi_ozeti_elle_hesapla_ayni(env):
    oz = _ok(_ozet(env["u"]["muh"], env["pA"]), "özet")
    assert [b["etiket"] for b in oz["bloklar"]] == ["A", "B", "C", "D", "E"]
    assert [b["blok_adedi"] for b in oz["bloklar"]] == [5, 5, 12, 7, 3]
    ids = {b["etiket"]: b["liste_id"] for b in oz["bloklar"]}
    boru = _satir(oz, "Siyah çelik boru", '2"', "m")
    for blok, beklenen in BORU_TOPLAMLARI.items():
        b = boru["bloklar"][ids[blok]]
        assert b["toplam"] == pytest.approx(beklenen), blok
        assert b["blok_basi"] * b["blok_adedi"] == pytest.approx(beklenen)
    assert boru["genel_toplam"] == pytest.approx(BORU_GENEL)
    assert _satir(oz, "Vana", '½"', "adet")["genel_toplam"] == pytest.approx(VANA_GENEL)
    # Çaplar büyükten küçüğe (DN65 = 2½")
    caplar = [s["cap"] for s in oz["satirlar"] if s["malzeme"] == "Siyah çelik boru"]
    assert caplar == ['3"', "DN65", '2"', '1¼"']
    # Ölçülemez satır işaretli; miktarı toplamı değiştirmez
    kol = _satir(oz, "Kollektör", "", "adet")
    assert kol["olculemez_sayisi"] == 1 and kol["genel_toplam"] == 0


def test_duzeltme_ozete_yansir(env):
    muh = env["u"]["muh"]
    kalem = env["boru"]["C"]
    _ok(muh.post(f"{M}/kalemler/{kalem['id']}/duzelt", json={"duzeltilmis_miktar": 22, "sebep": "Sahada ölçüldü"}),
        "düzelt")
    oz = _ok(_ozet(muh, env["pA"]), "özet")
    assert _satir(oz, "Siyah çelik boru", '2"', "m")["genel_toplam"] == pytest.approx(BORU_GENEL_DUZELTME_SONRASI)


def test_blok_adedi_degisikligi_sebep_ister_ve_gecmise_yazilir(env):
    muh = env["u"]["muh"]
    liste = env["listeler"]["E"]
    govde = {k: liste[k] for k in ("proje_id", "blok_tipi", "sistem", "baslik", "aciklama", "varsayilan_fire_orani")}
    r = muh.put(f"{M}/listeler/{liste['id']}", json={**govde, "blok_adedi": 4})
    assert r.status_code == 422 and "sebep" in r.text.lower()
    assert _db.metraj_listeleri.find_one({"id": liste["id"]})["blok_adedi"] == 3
    # Blok adedi aynı kalınca sebep istenmez
    _ok(muh.put(f"{M}/listeler/{liste['id']}", json={**govde, "blok_adedi": 3, "aciklama": "not"}), "aynı adet")
    _ok(muh.put(f"{M}/listeler/{liste['id']}", json={**govde, "blok_adedi": 4, "sebep": "E bloğu 4 adet yapılacak"}),
        "adet değiştir")
    gecmis = _ok(muh.get(f"{M}/listeler/{liste['id']}/gecmis"), "geçmiş")
    kayit = next(g for g in gecmis if g["alan"] == "blok_adedi")
    assert (kayit["eski_deger"], kayit["yeni_deger"], kayit["kalem_id"]) == (3, 4, None)
    assert kayit["sebep"] == "E bloğu 4 adet yapılacak"
    oz = _ok(_ozet(muh, env["pA"]), "özet")
    eid = next(b["liste_id"] for b in oz["bloklar"] if b["etiket"] == "E")
    assert _satir(oz, "Siyah çelik boru", '2"', "m")["bloklar"][eid]["toplam"] == pytest.approx(6 * 1.1 * 4)
    # Geri al (testin geri kalanı 3 adetle hesaplıyor)
    _ok(muh.put(f"{M}/listeler/{liste['id']}", json={**govde, "blok_adedi": 3, "sebep": "Test eski haline"}), "geri")


# ------------------------------------------------------------------ Excel / PDF

def _excel_indir(s, proje_id):
    r = s.get(f"{M}/ozet/excel", params={"proje_id": proje_id, "sistem": "Isıtma"})
    assert r.status_code == 200, r.text[:300]
    assert r.headers["content-type"].startswith("application/vnd.openxmlformats")
    return r.content


def test_excel_formullu(env):
    from openpyxl import load_workbook
    wb = load_workbook(io.BytesIO(_excel_indir(env["u"]["muh"], env["pA"])))
    assert wb.sheetnames == ["Özet", "Blok A", "Blok B", "Blok C", "Blok D", "Blok E"]
    c = wb["Blok C"]
    assert "Rev." in c["A2"].value and "Isıtma" in c["A2"].value and "Hazırlayan" in c["A2"].value
    assert c["B3"].value == 12
    # ilk veri satırı: 2" boru (C bloğunda düzeltilmiş: 22)
    assert c["E7"].value == 20 and c["F7"].value == 22
    assert c["G7"].value.startswith("=IF(F7") and c["I7"].value == '=IF(G7="","",G7*(1+H7))'
    assert c["J7"].value == '=IF(I7="","",I7*$B$3)' and c["H7"].value == pytest.approx(0.1)
    assert c["F7"].fill.fgColor.rgb.endswith("FEF08A")
    not_ = c["F7"].comment.text
    assert "Proje: 20" in not_ and "Düzeltilmiş: 22" in not_ and "Sebep: Sahada ölçüldü" in not_
    d = wb["Blok D"]
    kol = next(r for r in range(7, d.max_row + 1) if d.cell(row=r, column=2).value == "Kollektör")
    assert d.cell(row=kol, column=2).fill.fgColor.rgb.endswith("FED7AA")
    assert "imalat ölçüsü esas" in d.cell(row=kol, column=2).comment.text
    oz = wb["Özet"]
    formuller = [h.value for satir in oz.iter_rows() for h in satir if isinstance(h.value, str) and h.value.startswith("=")]
    assert any(f.startswith("=SUMIF('Blok A'!$M:$M") for f in formuller)
    assert any(f == "='Blok C'!$B$3" for f in formuller)
    assert any(f.startswith("=SUM(") for f in formuller)


def test_pdf(env):
    r = env["u"]["muh"].get(f"{M}/ozet/pdf", params={"proje_id": env["pA"], "sistem": "Isıtma"})
    assert r.status_code == 200 and r.headers["content-type"] == "application/pdf"
    assert r.content[:4] == b"%PDF" and len(r.content) > 2000
    tek = env["u"]["muh"].get(f"{M}/listeler/{env['listeler']['A']['id']}/pdf")
    assert tek.status_code == 200 and tek.content[:4] == b"%PDF"


# ------------------------------------------------------------------ Excel'den geri yükleme

def _degistir(icerik, degisiklikler):
    """degisiklikler: [(sayfa, malzeme, cap, sutun, deger)]"""
    from openpyxl import load_workbook
    wb = load_workbook(io.BytesIO(icerik))
    for sayfa, malzeme, cap, sutun, deger in degisiklikler:
        ws = wb[sayfa]
        r = next(r for r in range(7, ws.max_row + 1)
                 if ws.cell(row=r, column=2).value == malzeme and ws.cell(row=r, column=3).value == cap)
        ws[f"{sutun}{r}"] = deger
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def _yukle(s, icerik):
    return s.post(f"{M}/excel-ice-aktar/onizle",
                  files={"dosya": ("metraj.xlsx", icerik, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")})


def test_excel_ice_aktar_onizleme_sebep_zorunlu(env):
    muh = env["u"]["muh"]
    icerik = _degistir(_excel_indir(muh, env["pA"]), [
        ("Blok A", "Siyah çelik boru", '2"', "F", "13,5"),   # düzeltme (virgüllü yazım)
        ("Blok B", "Siyah çelik boru", '2"', "E", 99),       # proje miktarı → yok sayılır, uyarı
        ("Blok C", "Siyah çelik boru", '2"', "F", None),     # düzeltmeyi kaldır (22 → boş)
    ])
    on = _ok(_yukle(muh, icerik), "önizle")
    assert on["hatalar"] == []
    assert any("Proje miktarı değiştirilmiş" in u for u in on["uyarilar"])
    deg = {d["blok"]: d for d in on["degisiklikler"]}
    assert set(deg) == {"A", "C"}
    assert (deg["A"]["eski"], deg["A"]["yeni"]) == (None, 13.5)
    assert (deg["C"]["eski"], deg["C"]["yeni"]) == (22, None)
    # Önizleme hiçbir şey kaydetmez
    assert _db.metraj_kalemleri.find_one({"id": env["boru"]["A"]["id"]})["duzeltilmis_miktar"] is None

    satirlar = [{"kalem_id": d["kalem_id"], "yeni": d["yeni"], "guncelleme_tarihi": d["guncelleme_tarihi"]}
                for d in on["degisiklikler"]]
    # Sebepsiz → 422, hiçbiri kaydedilmez
    r = muh.post(f"{M}/excel-ice-aktar/uygula", json={"satirlar": satirlar})
    assert r.status_code == 422
    r = muh.post(f"{M}/excel-ice-aktar/uygula", json={"satirlar": [{**satirlar[0], "sebep": "Sahada ölçüldü"},
                                                                   {**satirlar[1], "sebep": "kısa"}]})
    assert r.status_code == 422
    assert _db.metraj_kalemleri.find_one({"id": env["boru"]["A"]["id"]})["duzeltilmis_miktar"] is None
    assert _db.metraj_kalemleri.find_one({"id": env["boru"]["C"]["id"]})["duzeltilmis_miktar"] == 22
    # Satır sebebi + toplu sebep (satır sebebi önceliklidir)
    satirlar = [{**s, "sebep": "A bloğu satır sebebi"} if s["kalem_id"] == env["boru"]["A"]["id"] else s for s in satirlar]
    sonuc = _ok(muh.post(f"{M}/excel-ice-aktar/uygula", json={"satirlar": satirlar, "toplu_sebep": "Excel kontrolü"}),
                "uygula")
    assert sonuc["uygulanan"] == 2 and sonuc["cakisma"] == []
    a = _db.metraj_kalemleri.find_one({"id": env["boru"]["A"]["id"]})
    assert a["duzeltilmis_miktar"] == 13.5 and a["proje_miktari"] == 12
    assert _db.metraj_kalemleri.find_one({"id": env["boru"]["B"]["id"]})["proje_miktari"] == 8
    assert _db.metraj_kalemleri.find_one({"id": env["boru"]["C"]["id"]})["duzeltilmis_miktar"] is None
    kayit = _db.metraj_duzeltmeleri.find_one({"kalem_id": env["boru"]["A"]["id"], "alan": "duzeltilmis_miktar"})
    assert kayit["sebep"] == "A bloğu satır sebebi" and kayit["yeni_deger"] == 13.5
    kayit_c = _db.metraj_duzeltmeleri.find_one({"kalem_id": env["boru"]["C"]["id"], "yeni_deger": None})
    assert kayit_c["sebep"] == "Excel kontrolü"
    # Aynı önizlemeyi tekrar uygulamak: kalem değişti → çakışma, üzerine yazılmaz
    eski_a = next(s for s in satirlar if s["kalem_id"] == env["boru"]["A"]["id"])
    tekrar = _ok(muh.post(f"{M}/excel-ice-aktar/uygula",
                          json={"satirlar": [{**eski_a, "yeni": 50}], "toplu_sebep": "Eski önizleme"}), "tekrar")
    assert tekrar["uygulanan"] == 0 and len(tekrar["cakisma"]) == 1
    assert _db.metraj_kalemleri.find_one({"id": env["boru"]["A"]["id"]})["duzeltilmis_miktar"] == 13.5


def test_excel_ice_aktar_hatali_deger_ve_dosya(env):
    muh = env["u"]["muh"]
    icerik = _degistir(_excel_indir(muh, env["pA"]), [("Blok D", "Siyah çelik boru", '2"', "F", "on beş")])
    on = _ok(_yukle(muh, icerik), "önizle")
    assert on["degisiklikler"] == [] and any("Sayı değil" in h for h in on["hatalar"])
    assert _yukle(muh, b"bu bir excel degil").status_code == 422


# ------------------------------------------------------------------ yetki ve firma izolasyonu

def test_yetki_ve_firma_izolasyonu(env):
    u = env["u"]
    pA = env["pA"]
    assert _ozet(u["anon"], pA).status_code == 401
    for k in ("B", "N"):
        assert _ozet(u[k], pA).status_code in DENY, k
        for uc in ("ozet/excel", "ozet/pdf"):
            assert u[k].get(f"{M}/{uc}", params={"proje_id": pA, "sistem": "Isıtma"}).status_code in DENY, (k, uc)
        assert u[k].get(f"{M}/listeler/{env['listeler']['A']['id']}/pdf").status_code in DENY
    # B firması kendi projesinde boş özet görür
    assert _ok(_ozet(u["B"], env["pB"]), "B özet")["satirlar"] == []
    # B, A firmasının dosyasını yüklerse kalemler bulunamaz; hiçbir şey değişmez
    icerik = _degistir(_excel_indir(u["muh"], pA), [("Blok E", "Siyah çelik boru", '2"', "F", 1)])
    on = _ok(_yukle(u["B"], icerik), "B önizle")
    assert on["degisiklikler"] == [] and any("bulunamadı" in x for x in on["uyarilar"])
    kid = env["boru"]["E"]["id"]
    r = u["B"].post(f"{M}/excel-ice-aktar/uygula", json={"satirlar": [{"kalem_id": kid, "yeni": 1}],
                                                         "toplu_sebep": "Başka firma"})
    assert r.status_code == 200 and r.json()["uygulanan"] == 0
    assert _db.metraj_kalemleri.find_one({"id": kid})["duzeltilmis_miktar"] is None
    # Düzeltme ve Onay yetkisi olmayan saha kullanıcısı Excel'den yükleyemez; özeti görebilir
    assert _yukle(u["saha"], icerik).status_code == 403
    assert _ozet(u["saha"], pA).status_code == 200
    # Sistem doğrulaması
    assert _ozet(u["muh"], pA, sistem="Yok").status_code == 422
