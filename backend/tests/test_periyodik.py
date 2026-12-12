"""
Periyodik Kontrol Raporu Oluştur — iş emri → kabul → muayene → onaya gönderme → onay/iade → paylaşım.

Test verisi: yalnızca @example.com; şifreler çalışma anında üretilir. Geçici kullanıcılar oluşturulur
(gerçek admin oturumunu düşürmemek için TEST_ADMIN_* kullanılmaz). Çapraz-firma ve firmasız kullanıcı da sınanır.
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

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _helpers import _pwd  # noqa: E402

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "http://localhost:8001").rstrip("/")
API = f"{BASE_URL}/api"
P = f"{API}/periyodik"
RUN = uuid.uuid4().hex[:8]
FA, FB = f"TEST_PK_A_{RUN}", f"TEST_PK_B_{RUN}"
_db = MongoClient(os.environ.get("MONGO_URL", "mongodb://localhost:27017"))[os.environ.get("DB_NAME", "test_database")]


def _now():
    return datetime.now(timezone.utc).isoformat()


def _ok(r, what):
    assert r.status_code in (200, 201), f"{what}: {r.status_code} {r.text[:300]}"
    return r.json()


def _kullanici(anahtar, firma, izinler):
    email = f"test-pk-{anahtar}-{RUN}@example.com"
    pw = secrets.token_urlsafe(18)
    uid = str(uuid.uuid4())
    _db.users.insert_one({"id": uid, "username": f"pk-{anahtar}-{RUN}", "ad": anahtar.title(), "soyad": "Test",
                          "email": email, "password": _pwd.hash(pw), "role": "inspector", "firma_adi": firma,
                          "email_verified": True, "is_approved": True, "permissions": izinler, "created_at": _now()})
    r = requests.post(f"{API}/auth/login", json={"email": email, "password": pw}, timeout=30)
    assert r.status_code == 200, r.text[:200]
    s = requests.Session()
    s.headers["Authorization"] = f"Bearer {r.json()['access_token']}"
    s.headers["Origin"] = "http://localhost:3000"
    return uid, s


FORM = {
    "muayene_tarihi": "2026-12-15", "kontrol_turu": "Periyodik", "kontrol_standardi": "TS EN 12999",
    "kontrol_metodu": "Gözle muayene & yük testi <x>", "uretici": "Üretici A.Ş.",
    "test_degerleri": [{"ad": "Statik yük testi", "deger": "1,25", "birim": "× SWL", "sonuc": "Uygun"}],
    "olcum_aletleri": [{"alet": "Dinamometre", "marka_seri": "DN-1", "kalibrasyon_tarihi": "2026-01-10",
                        "gecerlilik_tarihi": "2027-01-10"}],
    "muayene_kriterleri": [{"kriter": "Fren sistemi", "sonuc": "Uygun", "kusur_nedeni": None},
                           {"kriter": "Halat", "sonuc": "Uygun Değil", "kusur_nedeni": "Tel kopukluğu"}],
    "kusurlar": [{"kriter": "Halat", "aciklama": "Halat: Tel kopukluğu", "derece": "Ağır", "oneri": "Halatı değiştirin"}],
    "kanaat": "Kusur giderildikten sonra kullanılabilir.", "sonraki_kontrol_tarihi": "2027-12-15",
    # 9. bölüm: sunucu raporu oluşturan yetkilinin hesabından yazar (per kullanıcısının yetkili_bilgileri)
    "yetkili_adi": "Per Test", "yetkili_unvan": "Makine Mühendisi", "yetkili_belge_no": "MMO-0000",
    "yetkili_diploma_no": "D-0000", "yetkili_bakanlik_kayit_no": "K0000000",
}


def _rapor(s, proje_id, ad):
    return _ok(s.post(f"{API}/raporlar", json={
        "proje_id": proje_id, "sehir": "Adana", "ekipman_adi": ad, "kategori": "Kaldırma ve İletme Ekipmanları",
        "alt_kategori": "Krenler / Kule Vinç", "firma": FA, "uygunluk": "Uygun", **FORM}), "rapor")


@pytest.fixture(scope="module")
def env():
    proje_a, proje_b = str(uuid.uuid4()), str(uuid.uuid4())
    sayac_id = f"is_emri_{datetime.now(timezone.utc).year}"
    eski_sayac = _db.periyodik_sayac.find_one({"id": sayac_id})
    _db.projeler.insert_many([
        {"id": proje_a, "proje_adi": f"PK Proje A {RUN}", "firma_adi": FA, "created_at": _now()},
        {"id": proje_b, "proje_adi": f"PK Proje B {RUN}", "firma_adi": FB, "created_at": _now()},
    ])
    # FA bir periyodik kontrol firması; muayene personeli yalnız onun yetkilileri olabilir
    pk_id = f"pk-{RUN}"
    _db.pk_firmalari.insert_one({"id": pk_id, "unvan": FA, "kisa_ad": FA, "aktif": True, "akreditasyonlar": [],
                                 "olcu_aletleri": [], "muayene_belgeleri": [], "dosyalar": [], "created_at": _now()})
    yon_id, yon = _kullanici("yon", FA, {"periyodik_create": True})
    per_id, per = _kullanici("per", FA, {"rapor_create": True})
    _db.users.update_one({"id": per_id}, {"$set": {"yetkili_bilgileri": {
        "oda_sicil_no": "MMO-0000", "brans": "Makine Mühendisi", "diploma_tarihi": "2020-01-01",
        "diploma_no": "D-0000", "bakanlik_kayit_no": "K0000000"}}})
    ins_id, ins = _kullanici("ins", FA, {"rapor_create": True})   # yetkili değil → personel olamaz
    ony_id, ony = _kullanici("ony", FA, {"periyodik_onay_create": True})
    b_id, b = _kullanici("b", FB, {"periyodik_create": True, "periyodik_onay_create": True, "rapor_create": True})
    z_id, z = _kullanici("z", "", {"periyodik_create": True, "periyodik_onay_create": True})
    ids = [yon_id, per_id, ony_id, b_id, z_id, ins_id]
    yield {"pa": proje_a, "pb": proje_b, "yon": yon, "per": per, "per_id": per_id, "ins_id": ins_id, "ins": ins,
           "ony": ony, "b": b, "z": z,
           "anon": requests.Session()}
    ies = [i["id"] for i in _db.periyodik_is_emirleri.find({"proje_id": {"$in": [proje_a, proje_b]}})]
    _db.periyodik_muayeneler.delete_many({"is_emri_id": {"$in": ies}})
    _db.periyodik_is_emirleri.delete_many({"id": {"$in": ies}})
    _db.raporlar.delete_many({"proje_id": {"$in": [proje_a, proje_b]}})
    _db.projeler.delete_many({"id": {"$in": [proje_a, proje_b]}})
    _db.pk_firmalari.delete_one({"id": pk_id})
    _db.users.delete_many({"id": {"$in": ids}})
    _db.user_sessions.delete_many({"user_id": {"$in": ids}})
    # İş emri numaraları test yüzünden atlamasın
    if eski_sayac:
        _db.periyodik_sayac.replace_one({"id": sayac_id}, eski_sayac)
    else:
        _db.periyodik_sayac.delete_one({"id": sayac_id})


def _is_emri(env):
    return _ok(env["yon"].post(f"{P}/is-emirleri", json={
        "proje_id": env["pa"], "tarih": "2026-12-15", "personel_id": env["per_id"],
        "musteri_adi": "Müşteri A", "musteri_eposta": "musteri@example.com",
        "isyeri_unvani": "Örnek İnşaat A.Ş.", "isyeri_adresi": "Örnek Mah. 1. Sok. No:1 Adana",
        "sgk_sicil_no": "1234567890123456789012345", "isg_katip_sozlesme_id": "KTP-0001",
        "kontrol_standardi": "TS EN 13000", "kontrol_metodu": "Gözle muayene ve yük testi",
        "hizmetler": [{"kategori": "Kaldırma ve İletme Ekipmanları", "alt_kategori": "Krenler / Kule Vinç", "adet": 2}],
    }), "iş emri")


def test_yetki_ve_firma_izolasyonu(env):
    assert env["anon"].get(f"{P}/ozet").status_code == 401
    # personel listesi: yalnız projenin PK firmasının ekipman ekleme yetkili yetkilileri
    liste = _ok(env["yon"].get(f"{P}/personel", params={"proje_id": env["pa"]}), "personel")
    assert [p["id"] for p in liste] == [env["per_id"]]
    r = env["yon"].post(f"{P}/is-emirleri", json={"proje_id": env["pa"], "tarih": "2026-12-15",
                                                  "personel_id": env["ins_id"], "hizmetler": [{"kategori": "Tezgâhlar"}]})
    assert r.status_code == 422 and "yetkilisi değil" in r.text
    assert env["b"].get(f"{P}/personel", params={"proje_id": env["pa"]}).status_code == 404
    # iş emri oluşturma yetkisi / başka firmanın projesi / başka firmanın personeli
    assert env["per"].post(f"{P}/is-emirleri", json={}).status_code in (403, 422)
    govde = {"proje_id": env["pa"], "tarih": "2026-12-15", "personel_id": env["per_id"],
             "hizmetler": [{"kategori": "Tezgâhlar"}]}
    assert env["b"].post(f"{P}/is-emirleri", json=govde).status_code == 404
    assert env["z"].post(f"{P}/is-emirleri", json=govde).status_code in (403, 404)
    ie = _is_emri(env)
    assert ie["firma_adi"] == FA and ie["durum"] == "Atandi" and ie["is_emri_no"].startswith("IE-")
    d = _ok(env["yon"].get(f"{P}/is-emirleri/{ie['id']}"), "detay")
    assert (d["isyeri_unvani"], d["sgk_sicil_no"], d["isg_katip_sozlesme_id"]) == (
        "Örnek İnşaat A.Ş.", "1234567890123456789012345", "KTP-0001")
    assert env["yon"].post(f"{P}/is-emirleri", json={**govde, "sgk_sicil_no": "12AB"}).status_code == 422
    # diğer firma / firmasız göremez
    assert env["b"].get(f"{P}/is-emirleri/{ie['id']}").status_code == 404
    assert env["z"].get(f"{P}/is-emirleri/{ie['id']}").status_code == 404
    assert ie["id"] not in [i["id"] for i in _ok(env["b"].get(f"{P}/is-emirleri"), "b liste")]
    assert _ok(env["z"].get(f"{P}/is-emirleri"), "z liste") == []
    # personel kendi listesinde görür
    assert ie["id"] in [i["id"] for i in _ok(env["per"].get(f"{P}/is-emirleri", params={"kapsam": "benim"}), "benim")]


def test_tam_akis(env):
    ie = _is_emri(env)
    u = f"{P}/is-emirleri/{ie['id']}"
    assert _ok(env["per"].get(f"{P}/ozet"), "özet")["gorev_kabulu_bekleyen"] >= 1
    # kabul: yalnız atanmış personel; kabulden önce muayene bağlanamaz
    r1 = _rapor(env["per"], env["pa"], "Kule vinç 1")
    # muayene formu 9 başlık alanları saklanır ve güncellenir
    g = _ok(env["per"].get(f"{API}/raporlar/{r1['id']}"), "rapor oku")
    assert all(g[k] == v for k, v in FORM.items()), {k: g.get(k) for k in FORM}
    yeni = [{"kriter": "Fren sistemi", "sonuc": "Uygun", "kusur_nedeni": None}]
    _ok(env["per"].put(f"{API}/raporlar/{r1['id']}", json={"muayene_kriterleri": yeni, "kusurlar": []}), "form güncelle")
    g = _ok(env["per"].get(f"{API}/raporlar/{r1['id']}"), "rapor oku 2")
    assert g["muayene_kriterleri"] == yeni and g["kusurlar"] == [] and g["test_degerleri"] == FORM["test_degerleri"]
    assert env["per"].put(f"{API}/raporlar/{r1['id']}", json={"kusurlar": [{"derece": "x" * 400}]}).status_code == 422
    # "Uygun Değil" kriterinde kusur nedeni zorunlu
    r422 = env["per"].put(f"{API}/raporlar/{r1['id']}", json={"muayene_kriterleri": [{"kriter": "Halat", "sonuc": "Uygun Değil"}]})
    assert r422.status_code == 422 and "kusur nedeni" in r422.text
    # 9. bölüm yetkili bilgileri sonradan değiştirilemez; yetkili bilgisi olmayan kullanıcının gönderdiği yazılmaz
    _ok(env["per"].put(f"{API}/raporlar/{r1['id']}", json={"yetkili_adi": "Başkası", "yetkili_diploma_no": "X"}), "yetkili put")
    g = _ok(env["per"].get(f"{API}/raporlar/{r1['id']}"), "yetkili oku")
    assert g["yetkili_adi"] == "Per Test" and g["yetkili_diploma_no"] == "D-0000"
    ri = _rapor(env["ins"], env["pa"], "Yetkili olmayan")
    gi = _ok(env["ins"].get(f"{API}/raporlar/{ri['id']}"), "ins oku")
    assert all(gi.get(k) is None for k in ("yetkili_adi", "yetkili_belge_no", "yetkili_diploma_no")), gi
    # Kontrol başlangıç/bitiş: bitiş başlangıçtan önce olamaz; rapor_tarihi istemciden yazılamaz
    _ok(env["per"].put(f"{API}/raporlar/{r1['id']}", json={
        "kontrol_baslangic": "2026-12-11T09:00", "kontrol_bitis": "2026-12-11T10:30", "rapor_tarihi": "2000-01-01"}), "kontrol süresi")
    d1 = _db.raporlar.find_one({"id": r1["id"]})
    assert (d1["kontrol_baslangic"], d1["kontrol_bitis"]) == ("2026-12-11T09:00", "2026-12-11T10:30") and not d1.get("rapor_tarihi")
    assert env["per"].put(f"{API}/raporlar/{r1['id']}", json={"kontrol_bitis": "2026-12-11T08:00"}).status_code == 422
    assert env["per"].post(f"{u}/muayeneler", json={"rapor_id": r1["id"]}).status_code == 409
    assert env["yon"].post(f"{u}/kabul").status_code == 403
    _ok(env["per"].post(f"{u}/kabul"), "kabul")
    m1 = _ok(env["per"].post(f"{u}/muayeneler", json={"rapor_id": r1["id"]}), "bağla")
    assert env["per"].post(f"{u}/muayeneler", json={"rapor_id": r1["id"]}).status_code == 409
    r2 = _rapor(env["per"], env["pa"], "Kule vinç 2")
    # İş emrindeki kontrol metodu boş ekipmana yazılır, dolu olana dokunulmaz
    _db.raporlar.update_one({"id": r2["id"]}, {"$unset": {"kontrol_standardi": 1, "kontrol_metodu": 1}})
    m2 = _ok(env["per"].post(f"{u}/muayeneler", json={"rapor_id": r2["id"]}), "bağla 2")
    d2, d1 = (_db.raporlar.find_one({"id": x["id"]}) for x in (r2, r1))
    assert (d2["kontrol_standardi"], d2["kontrol_metodu"]) == ("TS EN 13000", "Gözle muayene ve yük testi")
    assert d1["kontrol_standardi"] == FORM["kontrol_standardi"]
    assert _ok(env["per"].get(f"{P}/ozet"), "özet")["onaya_gonderilmeyi_bekleyen"] == 2
    # onaya gönder → rapor kilitlenir
    assert _ok(env["per"].post(f"{P}/muayeneler/onaya-gonder", json={"muayene_ids": [m1["id"], m2["id"]]}),
               "gönder")["gonderilen"] == 2
    assert env["per"].put(f"{API}/raporlar/{r1['id']}", json={"aciklama": "x"}).status_code == 409
    assert env["per"].delete(f"{API}/raporlar/{r1['id']}").status_code == 409
    assert env["per"].delete(f"{u}/muayeneler/{m1['id']}").status_code == 409
    # onay: yetkisiz / başka firma / kendi muayenesi
    assert env["per"].post(f"{P}/muayeneler/{m1['id']}/onayla").status_code == 403
    assert env["b"].post(f"{P}/muayeneler/{m1['id']}/onayla").status_code == 404
    assert m1["id"] not in [m["id"] for m in _ok(env["b"].get(f"{P}/onay-bekleyenler"), "b onay")]
    _db.users.update_one({"username": f"pk-per-{RUN}"}, {"$set": {"permissions.periyodik_onay_create": True}})
    assert env["per"].post(f"{P}/muayeneler/{m1['id']}/onayla").status_code == 403
    bekleyen = _ok(env["ony"].get(f"{P}/onay-bekleyenler"), "onay bekleyenler")
    assert {m1["id"], m2["id"]} <= {m["id"] for m in bekleyen}
    # iade (gerekçe zorunlu) → personel düzeltip yeniden gönderir
    assert env["ony"].post(f"{P}/muayeneler/{m2['id']}/iade", json={"sebep": "kı"}).status_code == 422
    _ok(env["ony"].post(f"{P}/muayeneler/{m2['id']}/iade", json={"sebep": "Seri no eksik"}), "iade")
    _ok(env["per"].put(f"{API}/raporlar/{r2['id']}", json={"seri_no": "SN-1"}), "düzelt")
    _ok(env["ony"].post(f"{P}/muayeneler/{m1['id']}/onayla"), "onay")
    assert env["ony"].post(f"{P}/muayeneler/{m1['id']}/onayla").status_code == 409
    d = _ok(env["yon"].get(u), "detay")
    assert d["ozet"]["Onaylandi"] == 1 and d["ozet"]["Iade"] == 1
    assert [m for m in d["muayeneler"] if m["id"] == m2["id"]][0]["iade_sebebi"] == "Seri no eksik"

    # gönderim: link yalnız onaylı raporları verir; iptal edilince kapanır
    assert env["per"].post(f"{u}/paylasim").status_code == 403
    tok = _ok(env["yon"].post(f"{u}/paylasim"), "link")["token"]
    pub = _ok(env["anon"].get(f"{P}/public/{tok}"), "public")
    assert [r["id"] for r in pub["raporlar"]] == [r1["id"]]
    pdf = env["anon"].get(f"{P}/public/{tok}/pdf/{r1['id']}")
    assert pdf.status_code == 200 and pdf.content[:4] == b"%PDF"
    assert _db.raporlar.find_one({"id": r1["id"]})["periyodik_onay"]["onaylayan_adi"]
    assert len(_db.raporlar.find_one({"id": r1["id"]})["rapor_tarihi"]) == 10   # imza (onay) tarihi
    assert env["anon"].get(f"{P}/public/{tok}/pdf/{r2['id']}").status_code == 404
    assert env["anon"].get(f"{P}/public/yanlis-token").status_code == 404
    e = env["yon"].post(f"{u}/eposta", json={})
    assert e.status_code in (200, 503, 502), e.text[:200]
    _ok(env["yon"].delete(f"{u}/paylasim"), "iptal")
    assert env["anon"].get(f"{P}/public/{tok}").status_code == 404
    # muayenesi olan iş emri silinemez; boş olan silinir
    assert env["yon"].delete(u).status_code == 409
    bos = _is_emri(env)
    _ok(env["yon"].delete(f"{P}/is-emirleri/{bos['id']}"), "sil")
