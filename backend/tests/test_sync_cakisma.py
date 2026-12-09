"""O4 — çevrimdışı düzenlemelerde çakışma kontrolü.

İstemci kaydın okunduğu andaki updated_at'i `base_updated_at` olarak gönderir. Sunucudaki kayıt bundan
sonra değiştiyse REST PUT 409 + {code: CONFLICT, server_doc} döner; /api/sync/batch ise `conflict` ve
güncel kaydı döner. `force` (kullanıcı "Benimkini kullan" dedi) kontrolü atlar. Oluşturma çakışmaz.
"""
from _creds import TEST_ADMIN_EMAIL, TEST_ADMIN_PASSWORD
import os
import uuid

import pytest
import requests

BACKEND = os.environ.get("REACT_APP_BACKEND_URL") or "http://localhost:8001"
API = f"{BACKEND}/api"
ADMIN = {"email": TEST_ADMIN_EMAIL, "password": TEST_ADMIN_PASSWORD}


def _auth(t):
    return {"Authorization": f"Bearer {t}"}


@pytest.fixture(scope="module")
def tok():
    r = requests.post(f"{API}/auth/login", json=ADMIN, timeout=15)
    r.raise_for_status()
    return r.json()["access_token"]


@pytest.fixture(scope="module")
def pid(tok):
    projeler = requests.get(f"{API}/projeler", headers=_auth(tok), timeout=10).json()
    if not projeler:
        pytest.skip("Proje yok")
    return projeler[0]["id"]


def _batch(tok, *ops):
    r = requests.post(f"{API}/sync/batch", headers=_auth(tok), json={"operations": list(ops)}, timeout=30)
    assert r.status_code == 200, r.text
    return r.json()["results"]


def _op(entity, action, data, **kw):
    return {"op_id": str(uuid.uuid4()), "entity": entity, "action": action, "data": data, **kw}


@pytest.fixture
def ncr(tok, pid):
    nid = str(uuid.uuid4())
    res = _batch(tok, _op("mek_ncr", "create", {"id": nid, "proje_id": pid, "baslik": "Çakışma test NCR",
                                                  "aciklama": "ilk", "onem": "Orta",
                                                  "konum": {"blok_id": "cakisma-test"}}))[0]
    assert res["status"] == "ok", res
    yield res["server_doc"]
    requests.delete(f"{API}/mek-ncr/{nid}", headers=_auth(tok), timeout=10)


def test_ncr_rest_guncel_base_gecer_eski_base_409(tok, ncr):
    base = ncr["updated_at"]
    # "Bilgisayar": güncel kayıtla düzenler → geçer
    r = requests.put(f"{API}/mek-ncr/{ncr['id']}", params={"base_updated_at": base},
                     json={"aciklama": "bilgisayardan"}, headers=_auth(tok), timeout=10)
    assert r.status_code == 200, r.text
    # "Telefon": eski okumayla düzenler → 409 + sunucudaki kayıt
    r2 = requests.put(f"{API}/mek-ncr/{ncr['id']}", params={"base_updated_at": base},
                      json={"aciklama": "telefondan"}, headers=_auth(tok), timeout=10)
    assert r2.status_code == 409, r2.text
    detail = r2.json()["detail"]
    assert detail["code"] == "CONFLICT"
    assert detail["server_doc"]["aciklama"] == "bilgisayardan"
    # Telefonun değişikliği sessizce yazılmadı
    g = requests.get(f"{API}/mek-ncr/{ncr['id']}", headers=_auth(tok), timeout=10).json()
    assert g["aciklama"] == "bilgisayardan"


def test_ncr_base_yoksa_kontrol_yok(tok, ncr):
    r = requests.put(f"{API}/mek-ncr/{ncr['id']}", json={"aciklama": "kontrolsüz"}, headers=_auth(tok), timeout=10)
    assert r.status_code == 200, r.text


def test_ncr_sync_cakisma_ve_force(tok, ncr):
    base = ncr["updated_at"]
    assert _batch(tok, _op("mek_ncr", "update", {"id": ncr["id"], "aciklama": "pc"}, base_updated_at=base))[0]["status"] == "ok"
    res = _batch(tok, _op("mek_ncr", "update", {"id": ncr["id"], "aciklama": "telefon"}, base_updated_at=base))[0]
    assert res["status"] == "conflict", res
    assert res["server_doc"]["aciklama"] == "pc"
    # Kullanıcı "Benimkini kullan" dedi → force ile yazılır
    res2 = _batch(tok, _op("mek_ncr", "update", {"id": ncr["id"], "aciklama": "telefon"},
                           base_updated_at=base, force=True))[0]
    assert res2["status"] == "ok", res2
    assert res2["server_doc"]["aciklama"] == "telefon"


def test_zaman_bicimi_farki_cakisma_sayilmaz(tok, ncr):
    # "+00:00" ile "Z" aynı an: çakışma değil
    base = ncr["updated_at"]
    if base.endswith("+00:00"):
        base = base[:-6] + "Z"
    r = requests.put(f"{API}/mek-ncr/{ncr['id']}", params={"base_updated_at": base},
                     json={"aciklama": "z biçimi"}, headers=_auth(tok), timeout=10)
    assert r.status_code == 200, r.text


@pytest.fixture
def cetvel(tok, pid):
    r = requests.post(f"{API}/metraj/", json={"proje_id": pid, "baslik": "Çakışma test cetveli"},
                      headers=_auth(tok), timeout=10)
    assert r.status_code == 200, r.text
    cid = r.json()["id"]
    doc = requests.get(f"{API}/metraj/{cid}", headers=_auth(tok), timeout=10).json()
    yield doc
    requests.delete(f"{API}/metraj/{cid}", headers=_auth(tok), timeout=10)


def test_metraj_bulk_update_liste_ve_nesne_govdesi(tok, cetvel):
    satir = {"aciklama": "Boru", "birim": "m", "adet": 2, "uzunluk": 3}
    r = requests.put(f"{API}/metraj/{cetvel['id']}/bulk-update", params={"base_updated_at": cetvel["updated_at"]},
                     json=[satir], headers=_auth(tok), timeout=10)
    assert r.status_code == 200, r.text
    yeni = r.json()["updated_at"]
    # Çevrimdışı kuyruk biçimi {id, satirlar}
    r2 = requests.put(f"{API}/metraj/{cetvel['id']}/bulk-update", params={"base_updated_at": yeni},
                      json={"id": cetvel["id"], "satirlar": [satir, satir]}, headers=_auth(tok), timeout=10)
    assert r2.status_code == 200, r2.text
    # Eski okumayla → 409
    r3 = requests.put(f"{API}/metraj/{cetvel['id']}/bulk-update", params={"base_updated_at": cetvel["updated_at"]},
                      json=[satir], headers=_auth(tok), timeout=10)
    assert r3.status_code == 409, r3.text
    assert len(r3.json()["detail"]["server_doc"]["satirlar"]) == 2


def test_metraj_sync_cakisma(tok, cetvel):
    base = cetvel["updated_at"]
    ok = _batch(tok, _op("metraj_satirlar", "update", {"id": cetvel["id"], "satirlar": [{"aciklama": "A"}]},
                         base_updated_at=base))[0]
    assert ok["status"] == "ok", ok
    res = _batch(tok, _op("metraj_satirlar", "update", {"id": cetvel["id"], "satirlar": [{"aciklama": "B"}]},
                          base_updated_at=base))[0]
    assert res["status"] == "conflict", res
    assert res["server_doc"]["satirlar"][0]["aciklama"] == "A"


def test_imalat_bos_hucre_okundu_ama_arada_dolduruldu(tok, pid):
    r = requests.post(f"{API}/mek/bloklar", headers=_auth(tok), timeout=10, json={
        "proje_id": pid, "blok_adi": f"CAKISMA-{uuid.uuid4().hex[:6]}",
        "katlar": [{"kod": "Z", "ad": "Zemin", "sira": 0}],
    })
    assert r.status_code in (200, 201), r.text
    blok_id = r.json()["id"]
    try:
        kalemler = requests.get(f"{API}/mek-imalat/is-kalemleri", params={"proje_id": pid},
                                headers=_auth(tok), timeout=10).json()
        assert kalemler
        data = {"proje_id": pid, "blok_id": blok_id, "kat_kod": "Z", "is_kalemi_id": kalemler[0]["id"],
                "durum": "Devam", "yuzde": 30}
        # Hücre boşken okundu (base ""), ilk giriş geçer
        res = _batch(tok, _op("mek_imalat_kayit", "upsert", data, base_updated_at=""))[0]
        assert res["status"] == "ok", res
        # Başka cihaz da boş okumuştu → çakışma
        res2 = _batch(tok, _op("mek_imalat_kayit", "upsert", {**data, "yuzde": 80}, base_updated_at=""))[0]
        assert res2["status"] == "conflict", res2
        assert res2["server_doc"]["yuzde"] == 30
        requests.delete(f"{API}/mek-imalat/kayitlar/{res['server_doc']['id']}", headers=_auth(tok), timeout=10)
    finally:
        requests.delete(f"{API}/mek/bloklar/{blok_id}", headers=_auth(tok), timeout=10)


def test_yeni_kayit_olusturma_cakismaz(tok, pid):
    nid = str(uuid.uuid4())
    res = _batch(tok, _op("mek_ncr", "create", {"id": nid, "proje_id": pid, "baslik": "yeni", "onem": "Orta",
                                                 "aciklama": "x", "konum": {"blok_id": "cakisma-test"}},
                          base_updated_at="2000-01-01T00:00:00+00:00"))[0]
    assert res["status"] == "ok", res
    requests.delete(f"{API}/mek-ncr/{nid}", headers=_auth(tok), timeout=10)


def test_ayni_op_force_ile_tekrar_gelince_uygulanir(tok, ncr):
    """Çakışan op aynı op_id ile force=true gönderilince saklı 'conflict' sonucu tekrar oynatılmamalı."""
    base = ncr["updated_at"]
    assert _batch(tok, _op("mek_ncr", "update", {"id": ncr["id"], "aciklama": "pc"}, base_updated_at=base))[0]["status"] == "ok"
    op = _op("mek_ncr", "update", {"id": ncr["id"], "aciklama": "telefon"}, base_updated_at=base)
    assert _batch(tok, op)[0]["status"] == "conflict"
    res = _batch(tok, {**op, "force": True})[0]
    assert res["status"] == "ok", res
    assert res["server_doc"]["aciklama"] == "telefon"
    # Başarılı sonuç artık idempotent: tekrar gönderim yeniden yazmaz
    again = _batch(tok, {**op, "force": True})[0]
    assert again.get("replayed") is True


# ---- O5 düzeltmeleri ----

def test_ncr_is_guvenligi_onemi_guncellenebilir(tok, ncr):
    """Arayüzün kullandığı 'IsGuvenligi' önemi güncellemede reddedilmemeli (önceden 400)."""
    r = requests.put(f"{API}/mek-ncr/{ncr['id']}", json={"onem": "IsGuvenligi"}, headers=_auth(tok), timeout=10)
    assert r.status_code == 200, r.text
    r2 = requests.put(f"{API}/mek-ncr/{ncr['id']}", json={"onem": "IsGuvenligi", "aciklama": "tekrar"},
                      headers=_auth(tok), timeout=10)
    assert r2.status_code == 200, r2.text
    r3 = requests.put(f"{API}/mek-ncr/{ncr['id']}", json={"onem": "Uydurma"}, headers=_auth(tok), timeout=10)
    assert r3.status_code == 400


def test_olmayan_projeye_ncr_acilamaz(tok):
    r = requests.post(f"{API}/mek-ncr", headers=_auth(tok), timeout=10, json={
        "proje_id": f"yok-{uuid.uuid4()}", "baslik": "x", "aciklama": "x", "konum": {"blok_id": "cakisma-test"}})
    assert r.status_code == 404, r.text


def test_kodsuz_409_cakisma_degil_gecersiz(tok, ncr, pid):
    """İstemci kimliği başka projedeki kayıtla çakışırsa 'conflict' değil 'invalid' (force da çözemez)."""
    projeler = requests.get(f"{API}/projeler", headers=_auth(tok), timeout=10).json()
    diger = next((p["id"] for p in projeler if p["id"] != pid), None)
    if not diger:
        pytest.skip("İkinci proje yok")
    res = _batch(tok, _op("mek_ncr", "create", {"id": ncr["id"], "proje_id": diger, "baslik": "x", "aciklama": "x",
                                                 "onem": "Orta", "konum": {"blok_id": "cakisma-test"}}))[0]
    assert res["status"] == "invalid", res


def test_test_kaydi_guncelleme_cakismasi(tok, pid):
    sablonlar = requests.get(f"{API}/mek-test/sablonlar", headers=_auth(tok), timeout=10).json()
    assert sablonlar
    tid = str(uuid.uuid4())
    res = _batch(tok, _op("mek_test_kayit", "create", {"id": tid, "proje_id": pid, "sablon_id": sablonlar[0]["id"],
                                                      "konum": {"blok_id": "cakisma-test"}}))[0]
    assert res["status"] == "ok", res
    try:
        base = res["server_doc"]["updated_at"]
        assert _batch(tok, _op("mek_test_kayit", "update", {"id": tid, "aciklama": "pc"}, base_updated_at=base))[0]["status"] == "ok"
        r = _batch(tok, _op("mek_test_kayit", "update", {"id": tid, "aciklama": "telefon"}, base_updated_at=base))[0]
        assert r["status"] == "conflict", r
        rest = requests.put(f"{API}/mek-test/kayitlar/{tid}", params={"base_updated_at": base},
                            json={"aciklama": "rest"}, headers=_auth(tok), timeout=10)
        assert rest.status_code == 409, rest.text
        assert rest.json()["detail"]["code"] == "CONFLICT"
    finally:
        requests.delete(f"{API}/mek-test/kayitlar/{tid}", headers=_auth(tok), timeout=10)
