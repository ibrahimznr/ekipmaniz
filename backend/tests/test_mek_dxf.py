"""Faz 5 — DXF'ten otomatik metraj ve aks ölçülü konum paftası (uçtan uca).

Kurulum: iki firma (A, B), A'ya bir proje ve iki blok, A/B/firmasız/yetkisiz kullanıcılar (şifreler çalışma
anında üretilir), platform admin (TEST_ADMIN_*). Örnek DXF `dxf_ornek.py` ile üretilir; içine çalıştırmaya
özgü bir DXF yorumu (999) eklenir ki önbellek bu çalıştırmada gerçekten doldurulsun.

Kabul ölçütleri:
  - DWG yüklemesi anlaşılır mesajla 400 döner.
  - Katman eşlemesi kaydedildikten sonra 3. bodrum için pis su metrajı çap × sınıf olarak, süzgeç ve
    kolonlar aks konumlarıyla listelenir; A3 PDF, Excel ve DXF üretilir.
  - Aynı projenin ikinci bloğu için yüklenen dosyada eşleme yeniden sorulmaz (esleme_tam).
  - Aynı dosya ikinci kez okunmaz (önbellek).
  - B firması ve firmasız kullanıcı A'nın işini/sonucunu göremez; anonim 401.
"""
from __future__ import annotations

import os
import secrets
import sys
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path

import pytest
import requests
from pymongo import MongoClient

from _creds import TEST_ADMIN_EMAIL as ADMIN_EMAIL, TEST_ADMIN_PASSWORD as ADMIN_PASSWORD
from _helpers import _pwd

sys.path.insert(0, str(Path(__file__).resolve().parent))
from dxf_ornek import ornek_dxf_olustur  # noqa: E402

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "http://localhost:8001").rstrip("/")
API = f"{BASE_URL}/api"
DXF_API = f"{API}/mek/dxf"
RUN = uuid.uuid4().hex[:8]
FIRMA_A = f"TEST_DXF_A_{RUN}"
FIRMA_B = f"TEST_DXF_B_{RUN}"

_db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]


def _now():
    return datetime.now(timezone.utc).isoformat()


def _insert_user(email, firma, izinler):
    pw = secrets.token_urlsafe(18)
    uid = str(uuid.uuid4())
    _db.users.insert_one({
        "id": uid, "username": email.split("@")[0], "email": email, "password": _pwd.hash(pw),
        "role": "inspector", "firma_adi": firma, "email_verified": True, "is_approved": True,
        "permissions": izinler, "created_at": _now(),
    })
    return uid, pw


def _login(email, pw):
    r = requests.post(f"{API}/auth/login", json={"email": email, "password": pw}, timeout=30)
    assert r.status_code == 200, f"login {email}: {r.status_code} {r.text[:200]}"
    s = requests.Session()
    s.headers["Authorization"] = f"Bearer {r.json()['access_token']}"
    return s


def _ok(r, what):
    assert r.status_code in (200, 201), f"{what}: {r.status_code} {r.text[:400]}"
    return r.json()


def _bekle(s, is_id, sure=90):
    son = time.time() + sure
    while time.time() < son:
        d = _ok(s.get(f"{DXF_API}/isler/{is_id}"), "iş durumu")
        if d["durum"] in ("hazir", "hata"):
            return d
        time.sleep(0.5)
    raise AssertionError("DXF işi zamanında bitmedi")


@pytest.fixture(scope="module")
def env(tmp_path_factory):
    from services.permissions import PERMISSION_KEYS, default_permissions
    users_ids = []
    ctx = {}
    pA = str(uuid.uuid4())
    _db.projeler.insert_one({"id": pA, "proje_adi": f"TEST_DXF_proje_{RUN}", "firma_adi": FIRMA_A,
                             "durum": "Aktif", "created_at": _now()})
    ctx["proje"] = pA
    hepsi = {k: True for k in PERMISSION_KEYS}
    oturum = {}
    for key, firma, izin in (("A", FIRMA_A, hepsi), ("B", FIRMA_B, hepsi), ("N", None, hepsi),
                             ("V", FIRMA_A, default_permissions())):
        email = f"test-dxf-{key.lower()}-{RUN}@example.com"
        uid, pw = _insert_user(email, firma, izin)
        users_ids.append(uid)
        oturum[key] = _login(email, pw)
    oturum["admin"] = _login(ADMIN_EMAIL, ADMIN_PASSWORD)
    oturum["anon"] = requests.Session()
    a = oturum["A"]
    ctx["blok1"] = _ok(a.post(f"{API}/mek/bloklar", json={
        "proje_id": pA, "blok_adi": "A Blok",
        "katlar": [{"kod": "3B", "ad": "3. Bodrum Kat", "kot": -8.73, "sira": 0},
                   {"kod": "Z", "ad": "Zemin Kat", "kot": 0.0, "sira": 3}]}), "blok1")["id"]
    ctx["blok2"] = _ok(a.post(f"{API}/mek/bloklar", json={
        "proje_id": pA, "blok_adi": "B Blok", "katlar": [{"kod": "3B", "ad": "3. Bodrum Kat", "sira": 0}]}),
        "blok2")["id"]

    yol = tmp_path_factory.mktemp("dxf") / "ornek.dxf"
    ornek_dxf_olustur(str(yol))
    ctx["dxf"] = f"999\nTEST_DXF_{RUN}\n".encode() + yol.read_bytes()
    ctx["liste"] = _ok(a.post(f"{API}/metraj/listeler", json={"proje_id": pA, "baslik": f"dxf-{RUN}",
                                                               "sistem": "Pis Su", "blok_tipi": "A"}), "liste")["id"]
    ctx["u"] = oturum
    yield ctx

    isler = [d["id"] for d in _db.mek_dxf_isler.find({"proje_id": pA}, {"id": 1})]
    shalar = {d["sha256"] for d in _db.mek_dxf_isler.find({"proje_id": pA}, {"sha256": 1})}
    # Yerel object storage yedeğine yazılan dosyalar (kaynak DXF, önbellek, sonuçlar)
    from services.object_storage import _yerel_yol
    yollar = [d["storage_path"] for d in _db.mek_dxf_isler.find({"proje_id": pA}, {"storage_path": 1})]
    yollar += [d["storage_path"] for d in _db.mek_dxf_sonuclar.find({"proje_id": pA}, {"storage_path": 1})]
    yollar += [f"mek_dxf/onbellek/{s}.json.gz" for s in shalar]
    for y in yollar:
        p = _yerel_yol(y)
        if p is not None and p.exists():
            p.unlink()
    _db.mek_dxf_sonuclar.delete_many({"proje_id": pA})
    _db.mek_dxf_isler.delete_many({"id": {"$in": isler}})
    _db.mek_dxf_esleme.delete_many({"proje_id": pA})
    _db.mek_dxf_onbellek.delete_many({"sha256": {"$in": list(shalar)}})
    _db.metraj_kalemleri.delete_many({"liste_id": ctx["liste"]})
    _db.metraj_listeleri.delete_many({"id": ctx["liste"]})
    _db.mek_bloklar.delete_many({"proje_id": pA})
    _db.projeler.delete_one({"id": pA})
    _db.users.delete_many({"id": {"$in": users_ids}})
    _db.user_sessions.delete_many({"user_id": {"$in": users_ids}})


def _yukle(s, ctx, dosya_adi="plan.dxf", veri=None, birim="cm"):
    return s.post(f"{DXF_API}/isler", data={"proje_id": ctx["proje"], "birim": birim},
                  files={"file": (dosya_adi, veri if veri is not None else ctx["dxf"], "application/octet-stream")},
                  timeout=60)


def test_dwg_reddedilir(env):
    a = env["u"]["A"]
    r = _yukle(a, env, "plan.dwg", b"AC1027" + b"\0" * 64)
    assert r.status_code == 400
    assert "DXF" in r.json()["detail"] and "Farklı Kaydet" in r.json()["detail"]
    # Uzantısı .dxf ama içeriği DWG
    r = _yukle(a, env, "plan.dxf", b"AC1032" + b"\0" * 64)
    assert r.status_code == 400 and "DWG" in r.json()["detail"]


def test_yetkisiz_kullanici_yukleyemez(env):
    r = _yukle(env["u"]["V"], env)
    assert r.status_code == 403


def test_uctan_uca(env):
    a = env["u"]["A"]
    is_ = _ok(_yukle(a, env), "yükleme")
    d = _bekle(a, is_["id"])
    assert d["durum"] == "hazir", d.get("hata")
    assert d["birim"] == "cm"
    adlar = {k["ad"] for k in d["ozet"]["katmanlar"]}
    assert "RAST-PIS-BORU" in adlar
    assert d["esleme_tam"] is False
    assert d["esleme"]["RAST-PIS-BORU"] == {"rol": "pis_su_boru", "kaynak": "oneri"}
    assert d["esleme"]["AKS-PRHN"]["rol"] == "aks_cizgisi"
    env["is1"] = d["id"]

    # Eşlemeyi kaydet (öneriler; önerisiz katmanlar yok sayılır)
    esleme = {k: (v["rol"] or "yok_say") for k, v in d["esleme"].items()}
    _ok(a.put(f"{DXF_API}/esleme", json={"proje_id": env["proje"], "esleme": esleme}), "eşleme")
    d = _ok(a.get(f"{DXF_API}/isler/{env['is1']}"), "iş")
    assert d["esleme_tam"] is True
    assert all(v["kaynak"] == "kayitli" for v in d["esleme"].values())

    # Geçersiz rol reddedilir
    r = a.put(f"{DXF_API}/esleme", json={"proje_id": env["proje"], "esleme": {"X": "uydurma"}})
    assert r.status_code == 400

    # Genel önizleme + otomatik bölgeler
    g = _ok(a.get(f"{DXF_API}/isler/{env['is1']}/genel"), "genel")
    assert g["aks"] and g["tesisat"] and len(g["basliklar"]) == 2
    b = _ok(a.post(f"{DXF_API}/isler/{env['is1']}/bolgeler/oto"), "bölgeler")["bolgeler"]
    adlar = [x["ad"] for x in b]
    assert adlar[0].startswith("3. BODRUM") and "ZEM" in adlar[1]
    assert b[0]["kat_kodu_tahmini"] == "3B" and b[1]["kat_kodu_tahmini"] == "Z"

    # Bölgeyi blok + kata bağla; başka bloğun katı reddedilir
    b[0]["blok_id"], b[0]["kat_kod"] = env["blok1"], "3B"
    r = a.put(f"{DXF_API}/isler/{env['is1']}/bolgeler",
              json={"bolgeler": [{**b[0], "kat_kod": "9K"}, b[1]]})
    assert r.status_code == 400
    b = _ok(a.put(f"{DXF_API}/isler/{env['is1']}/bolgeler", json={"bolgeler": b}), "bölge kaydet")["bolgeler"]

    # Hesap: 3. bodrum pis su
    s = _ok(a.post(f"{DXF_API}/isler/{env['is1']}/hesapla", json={
        "bolge_id": b[0]["id"], "tesisat": "pis_su_boru", "kat_sayisi": 3, "kat_yuksekligi_m": 2.91}), "hesap")
    assert "otomatik" in s["not"]
    sonuc = s["sonuc"]
    env["sonuc"] = sonuc["id"]
    metraj = {(m["sinif"], m["cap"], m["tur"]): m["uzunluk_m"] for m in sonuc["metraj"]}
    assert metraj[("doseme_alti", 100, "yatay")] == pytest.approx(24.0, abs=0.05)
    assert metraj[("doseme_alti", 50, "yatay")] == pytest.approx(5.58, abs=0.05)
    assert metraj[("tavan_alti", 70, "yatay")] == pytest.approx(6.05, abs=0.05)
    assert metraj[("bina_disi", 100, "yatay")] == pytest.approx(3.70, abs=0.05)
    assert any(k[2] == "dusey" for k in metraj)
    noktalar = {p["ad"]: p for p in sonuc["noktalar"]}
    suzgecler = [p for p in sonuc["noktalar"] if p["tip"] == "suzgec"]
    assert len(suzgecler) == 3 and all(p["olcu"] == "15×15" for p in suzgecler)
    assert "PS-03" in noktalar and noktalar["PS-03"]["tip"] == "kolon"
    assert any(p["aks"]["metin"] == "5 aksının 42 cm solu, B aksının 172 cm yukarısı" for p in suzgecler)
    assert sonuc["bilgi"]["blok"] == "A Blok" and sonuc["bilgi"]["kot"] == "-8.73 m"
    assert s["onizleme"]["boru"] and s["onizleme"]["akslar"]["dikey"]

    # Çıktılar
    r = a.get(f"{DXF_API}/sonuclar/{env['sonuc']}/pdf", params={"yazi_boyu": 14})
    assert r.status_code == 200 and r.content[:4] == b"%PDF" and len(r.content) > 5000
    assert a.get(f"{DXF_API}/sonuclar/{env['sonuc']}/pdf", params={"yazi_boyu": 8}).status_code == 422
    r = a.get(f"{DXF_API}/sonuclar/{env['sonuc']}/excel")
    assert r.status_code == 200 and r.content[:2] == b"PK"
    r = a.get(f"{DXF_API}/sonuclar/{env['sonuc']}/dxf")
    assert r.status_code == 200 and b"EKZ-AKS" in r.content and b"EKZ-NOKTA" in r.content
    d = _ok(a.get(f"{DXF_API}/sonuclar/{env['sonuc']}"), "sonuç detay")
    assert d["onizleme"] and len(d["sonuc"]["noktalar"]) == len(sonuc["noktalar"])


def test_ikinci_blok_eslemeyi_ve_onbellegi_kullanir(env):
    a = env["u"]["A"]
    assert env.get("is1"), "uçtan uca test önce çalışmalı"
    t = time.time()
    is_ = _ok(_yukle(a, env, "b-blok.dxf"), "ikinci yükleme")
    d = _bekle(a, is_["id"], 30)
    assert d["durum"] == "hazir"
    assert time.time() - t < 15
    assert d["esleme_tam"] is True
    assert _db.mek_dxf_onbellek.count_documents({"sha256": d["sha256"]}) == 1


def test_metraj_listesine_aktar(env):
    """Sonuç, metraj listesine 'otomatik' kaynaklı kalemler olarak eklenir; tekrar aktarım çoğaltmaz."""
    a = env["u"]["A"]
    sonuc = _ok(a.get(f"{DXF_API}/sonuclar/{env['sonuc']}"), "sonuç")["sonuc"]
    satirlar = [{"anahtar": f"{m['sinif']}|{m['cap'] if m['cap'] is not None else ''}",
                 "dahil": m["tur"] == "yatay"}
                for m in sonuc["metraj"]]
    yatay = [m for m in sonuc["metraj"] if m["tur"] == "yatay"]
    govde = {"liste_id": env["liste"], "satirlar": satirlar}
    r = _ok(a.post(f"{DXF_API}/sonuclar/{env['sonuc']}/metraj-aktar", json=govde), "aktar")
    assert r["eklenen"] == len(yatay)
    kalemler = list(_db.metraj_kalemleri.find({"liste_id": env["liste"]}, {"_id": 0}))
    assert len(kalemler) == len(yatay)
    assert all(k["birim"] == "m" and k["kaynak"] == "otomatik" and k["duzeltilmis_miktar"] is None for k in kalemler)
    assert sum(k["proje_miktari"] for k in kalemler) == pytest.approx(sum(m["uzunluk_m"] for m in yatay), abs=0.01)
    ref = kalemler[0]["kaynak_referansi"]
    assert ref["sonuc_id"] == env["sonuc"] and ref["katmanlar"] and ref["dosya_adi"]
    assert ref["olculen_parca_sayisi"] >= 1
    assert any(k["cap"] == "Ø100" for k in kalemler)
    r2 = _ok(a.post(f"{DXF_API}/sonuclar/{env['sonuc']}/metraj-aktar", json=govde), "aktar 2")
    assert r2["eklenen"] == 0 and r2["mevcut"] == len(yatay)
    assert _db.metraj_kalemleri.count_documents({"liste_id": env["liste"]}) == len(yatay)


def test_firma_izolasyonu(env):
    u = env["u"]
    for key in ("B", "N"):
        s = u[key]
        assert s.get(f"{DXF_API}/isler/{env['is1']}").status_code == 404
        assert s.get(f"{DXF_API}/sonuclar/{env['sonuc']}").status_code == 404
        assert s.get(f"{DXF_API}/sonuclar/{env['sonuc']}/pdf").status_code == 404
        assert s.get(f"{DXF_API}/sonuclar/{env['sonuc']}/excel").status_code == 404
        assert s.get(f"{DXF_API}/isler", params={"proje_id": env["proje"]}).json() == []
        assert s.get(f"{DXF_API}/sonuclar", params={"proje_id": env["proje"]}).json() == []
        assert s.get(f"{DXF_API}/esleme", params={"proje_id": env["proje"]}).status_code == 404
        assert s.put(f"{DXF_API}/esleme", json={"proje_id": env["proje"],
                                                 "esleme": {"RAST-PIS-BORU": "yok_say"}}).status_code in (403, 404)
        assert _yukle(s, env).status_code in (403, 404)
        assert s.post(f"{DXF_API}/isler/{env['is1']}/hesapla",
                      json={"bolge_id": "b1", "tesisat": "pis_su_boru"}).status_code == 404
        assert s.post(f"{DXF_API}/sonuclar/{env['sonuc']}/metraj-aktar",
                      json={"liste_id": env["liste"], "satirlar": []}).status_code == 404
        assert s.delete(f"{DXF_API}/isler/{env['is1']}").status_code == 404
    es = _db.mek_dxf_esleme.find_one({"proje_id": env["proje"]})
    assert es["esleme"]["RAST-PIS-BORU"] == "pis_su_boru"
    assert _db.mek_dxf_isler.count_documents({"id": env["is1"]}) == 1
    # Admin görür; anonim 401
    assert u["admin"].get(f"{DXF_API}/sonuclar/{env['sonuc']}").status_code == 200
    assert u["anon"].get(f"{DXF_API}/isler").status_code == 401
    assert u["anon"].get(f"{DXF_API}/sonuclar/{env['sonuc']}/pdf").status_code == 401
