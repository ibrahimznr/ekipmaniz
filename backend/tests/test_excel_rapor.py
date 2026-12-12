"""
Ekipman (rapor) Excel: sütun kataloğu, içe aktarma şablonu (muayene formu alanları), başlığa göre içe
aktarma ve sütun seçerek dışa aktarma; firma izolasyonu.

Test verisi: yalnızca @example.com; şifreler çalışma anında üretilir; TEST_ADMIN_* kullanılmaz.
"""
from __future__ import annotations

import io
import os
import secrets
import sys
import uuid
from datetime import datetime, timezone

import pytest
import requests
from openpyxl import load_workbook
from pymongo import MongoClient

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _helpers import _pwd  # noqa: E402

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "http://localhost:8001").rstrip("/")
API = f"{BASE_URL}/api"
RUN = uuid.uuid4().hex[:8]
FA, FB = f"TEST_XL_A_{RUN}", f"TEST_XL_B_{RUN}"
_db = MongoClient(os.environ.get("MONGO_URL", "mongodb://localhost:27017"))[os.environ.get("DB_NAME", "test_database")]


def _now():
    return datetime.now(timezone.utc).isoformat()


def _ok(r, what):
    assert r.status_code in (200, 201), f"{what}: {r.status_code} {r.text[:300]}"
    return r


def _kullanici(anahtar, firma, ids, **ek):
    email = f"test-xl-{anahtar}-{RUN}@example.com"
    pw = secrets.token_urlsafe(18)
    uid = str(uuid.uuid4())
    _db.users.insert_one({"id": uid, "username": f"xl-{anahtar}-{RUN}", "ad": "Xl", "soyad": anahtar.title(),
                          "email": email, "password": _pwd.hash(pw), "role": "inspector", "firma_adi": firma,
                          "email_verified": True, "is_approved": True, "created_at": _now(),
                          "permissions": {"rapor_view": True, "rapor_create": True}, **ek})
    ids.append(uid)
    r = requests.post(f"{API}/auth/login", json={"email": email, "password": pw}, timeout=30)
    assert r.status_code == 200, r.text[:200]
    s = requests.Session()
    s.headers["Authorization"] = f"Bearer {r.json()['access_token']}"
    return s


@pytest.fixture(scope="module")
def env():
    ids, proje = [], str(uuid.uuid4())
    _db.projeler.insert_one({"id": proje, "proje_adi": f"XL Proje {RUN}", "firma_adi": FA, "created_at": _now()})
    a = _kullanici("a", FA, ids, yetkili_bilgileri={
        "oda_sicil_no": "S-9", "brans": "Makine Mühendisi", "diploma_tarihi": "2020-01-01",
        "diploma_no": "D-9", "bakanlik_kayit_no": "K-9"})
    b = _kullanici("b", FB, ids)
    yield {"a": a, "b": b, "proje": proje}
    _db.raporlar.delete_many({"proje_id": proje})
    _db.projeler.delete_one({"id": proje})
    _db.users.delete_many({"id": {"$in": ids}})
    _db.user_sessions.delete_many({"user_id": {"$in": ids}})


def _basliklar(icerik, sayfa=None):
    wb = load_workbook(io.BytesIO(icerik))
    ws = wb[sayfa] if sayfa else wb.active
    return wb, ws, [c.value for c in ws[1]]


def test_excel_rapor(env):
    a, b = env["a"], env["b"]
    assert requests.get(f"{API}/excel/sutunlar", timeout=30).status_code == 401
    kat = _ok(a.get(f"{API}/excel/sutunlar"), "sütunlar").json()
    anahtarlar = [s["anahtar"] for g in kat["gruplar"] for s in g["sutunlar"]]
    for k in ("muayene_tarihi", "kontrol_turu", "muayene_kriterleri", "kusurlar", "kanaat", "yetkili_diploma_no"):
        assert k in anahtarlar
    assert set(kat["varsayilan"]) <= set(anahtarlar)

    # Şablon: form alanları + açıklama sayfası
    wb, ws, bas = _basliklar(_ok(a.get(f"{API}/excel/template"), "şablon").content, "Rapor Şablonu")
    for b_ in ("Ekipman Adı", "Şehir", "Muayene Tarihi", "Kontrol Türü", "Muayene Kriterleri", "Kusurlar", "Kanaat"):
        assert b_ in bas, bas
    assert "Rapor No" not in bas and "Yetkili Adı Soyadı" not in bas
    assert "Sütun Açıklamaları" in wb.sheetnames

    # Şablonu doldurup içe aktar: örnek 2 satır + kusur nedeni eksik + geçersiz kontrol türü
    col = {v: i + 1 for i, v in enumerate(bas)}
    ws.cell(row=4, column=col["Şehir"], value="Adana")
    ws.cell(row=4, column=col["Ekipman Adı"], value="Hatalı kriter")
    ws.cell(row=4, column=col["Kategori"], value="Tezgâhlar")
    ws.cell(row=4, column=col["Muayene Kriterleri"], value="Koruyucu | Uygun Değil")
    ws.cell(row=5, column=col["Şehir"], value="Adana")
    ws.cell(row=5, column=col["Ekipman Adı"], value="Hatalı tür")
    ws.cell(row=5, column=col["Kategori"], value="Tezgâhlar")
    ws.cell(row=5, column=col["Kontrol Türü"], value="Haftalık")
    ws.cell(row=2, column=col["Firma"], value=FB)   # non-admin: yok sayılır, projenin firması yazılır
    buf = io.BytesIO()
    wb.save(buf)
    r = _ok(a.post(f"{API}/excel/import", data={"proje_id": env["proje"]},
                   files={"file": ("sablon.xlsx", buf.getvalue())}), "import").json()
    assert r["imported_count"] == 2, r
    assert any("Satır 4" in e and "kusur nedeni" in e for e in r["errors"]), r["errors"]
    assert any("Satır 5" in e and "Kontrol türü" in e for e in r["errors"]), r["errors"]

    vinc = _db.raporlar.find_one({"proje_id": env["proje"], "ekipman_adi": "Kule Vinç KV-1"}, {"_id": 0})
    assert vinc["firma"] == FA and vinc["kontrol_turu"] == "Periyodik kontrol" and vinc["muayene_tarihi"] == "2026-12-15"
    assert vinc["muayene_kriterleri"][1] == {"kriter": "Fren sistemi", "sonuc": "Uygun Değil",
                                             "kusur_nedeni": "Fren balatası aşınmış"}
    assert vinc["kusurlar"] == [{"kriter": "Fren sistemi", "aciklama": "Fren sistemi: Fren balatası aşınmış",
                                 "derece": "Ağır", "oneri": "Balata değiştirilmeli"}]
    assert vinc["test_degerleri"][0]["birim"] == "ton"
    assert vinc["olcum_aletleri"][0]["gecerlilik_tarihi"] == "2027-01-10"
    # 9. bölüm içe aktaranın yetkili bilgileri
    assert (vinc["yetkili_adi"], vinc["yetkili_diploma_no"]) == ("Xl A", "D-9")

    # Dışa aktarma: seçilen sütunlar, katalog sırasıyla
    ids = [x["id"] for x in _db.raporlar.find({"proje_id": env["proje"]}, {"id": 1})]
    sec = ["kusurlar", "ekipman_adi", "yetkili_diploma_no", "muayene_kriterleri"]
    _, ws2, bas2 = _basliklar(_ok(a.post(f"{API}/excel/export", json={"rapor_ids": ids, "sutunlar": sec}),
                                  "export").content)
    assert bas2 == ["Ekipman Adı", "Muayene Kriterleri", "Kusurlar", "Diploma No"], bas2
    satir = next(r_ for r_ in ws2.iter_rows(min_row=2, values_only=True) if r_[0] == "Kule Vinç KV-1")
    assert satir[1].splitlines()[1] == "Fren sistemi | Uygun Değil | Fren balatası aşınmış"
    assert satir[2] == "Fren sistemi: Fren balatası aşınmış | Ağır | Balata değiştirilmeli"
    assert a.post(f"{API}/excel/export", json={"rapor_ids": ids, "sutunlar": ["yok_boyle"]}).status_code == 422
    # Varsayılan sütunlar
    _, _, bas3 = _basliklar(_ok(a.post(f"{API}/excel/export", json={"rapor_ids": ids}), "export varsayılan").content)
    assert "Rapor No" in bas3 and "Muayene Tarihi" in bas3
    # Tümünü dışa aktarma da seçim alır
    _, _, bas4 = _basliklar(_ok(a.get(f"{API}/excel/export-all", params={"sutunlar": "seri_no,ekipman_adi"}),
                                "export-all").content)
    assert bas4 == ["Ekipman Adı", "Seri No"]

    # Dışa aktarılan dosya yeniden içe aktarılabilir (başlığa göre)
    tekrar = _ok(a.post(f"{API}/excel/export", json={"rapor_ids": ids, "sutunlar": [
        "sehir", "ekipman_adi", "kategori", "muayene_kriterleri", "kusurlar"]}), "export 2").content
    r2 = _ok(a.post(f"{API}/excel/import", data={"proje_id": env["proje"]},
                    files={"file": ("geri.xlsx", tekrar)}), "geri import").json()
    assert r2["imported_count"] == 2 and not r2["errors"], r2

    # Firma izolasyonu: B firması A'nın raporlarını dışa aktaramaz, A'nın projesine içe aktaramaz
    assert b.post(f"{API}/excel/export", json={"rapor_ids": ids}).status_code == 404
    assert b.post(f"{API}/excel/import", data={"proje_id": env["proje"]},
                  files={"file": ("x.xlsx", tekrar)}).status_code == 404
    _, wsb, _ = _basliklar(_ok(b.get(f"{API}/excel/export-all", params={"sutunlar": "ekipman_adi"}), "b all").content)
    assert wsb.max_row == 1
