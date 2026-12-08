"""Ã‡evrimdÄ±ÅŸÄ± kuyruk â†’ /api/sync/batch: Mekanik Tesisat iÅŸlemleri (O3).

Ä°malat ilerlemesi (upsert), fotoÄŸraflÄ± NCR aÃ§ma + kapatma ve test kaydÄ±, REST uÃ§larÄ±nÄ±n kendi
fonksiyonlarÄ±yla uygulanÄ±r. Ä°stemci kimliÄŸi sayesinde aynÄ± kayÄ±t iki kez gÃ¶nderilse de tek kayÄ±t oluÅŸur.
"""
from _creds import TEST_ADMIN_EMAIL, TEST_ADMIN_PASSWORD
import io
import os
import uuid

import pytest
import requests

BACKEND = os.environ.get("REACT_APP_BACKEND_URL") or "http://localhost:8001"
API = f"{BACKEND}/api"
ADMIN = {"email": TEST_ADMIN_EMAIL, "password": TEST_ADMIN_PASSWORD}

# 1x1 piksel PNG
PNG = bytes.fromhex(
    "89504e470d0a1a0a0000000d4948445200000001000000010806000000"
    "1f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082"
)


def _auth(t):
    return {"Authorization": f"Bearer {t}"}


@pytest.fixture(scope="module")
def tok():
    r = requests.post(f"{API}/auth/login", json=ADMIN, timeout=15)
    r.raise_for_status()
    return r.json()["access_token"]


@pytest.fixture(scope="module")
def ortam(tok):
    """Proje + geÃ§ici blok + iÅŸ kalemi; iÅŸ bitince blok silinir."""
    projeler = requests.get(f"{API}/projeler", headers=_auth(tok), timeout=10).json()
    if not projeler:
        pytest.skip("Proje yok")
    pid = projeler[0]["id"]
    r = requests.post(f"{API}/mek/bloklar", headers=_auth(tok), timeout=10, json={
        "proje_id": pid, "blok_adi": f"SYNC-TEST-{uuid.uuid4().hex[:6]}",
        "katlar": [{"kod": "Z", "ad": "Zemin", "sira": 0}],
    })
    assert r.status_code in (200, 201), r.text
    blok = r.json()
    kalemler = requests.get(f"{API}/mek-imalat/is-kalemleri", params={"proje_id": pid},
                            headers=_auth(tok), timeout=10).json()
    assert kalemler, "iÅŸ kalemi yok"
    yield {"pid": pid, "blok_id": blok["id"], "kalem_id": kalemler[0]["id"]}
    requests.delete(f"{API}/mek/bloklar/{blok['id']}", headers=_auth(tok), timeout=10)


def _batch(tok, *ops):
    r = requests.post(f"{API}/sync/batch", headers=_auth(tok), json={"operations": list(ops)}, timeout=30)
    assert r.status_code == 200, r.text
    return r.json()["results"]


def _op(entity, action, data, **kw):
    return {"op_id": str(uuid.uuid4()), "entity": entity, "action": action, "data": data, **kw}


def test_imalat_upsert_kuyruktan(tok, ortam):
    data = {"id": f"imalat:{ortam['blok_id']}|Z||{ortam['kalem_id']}", "proje_id": ortam["pid"],
            "blok_id": ortam["blok_id"], "kat_kod": "Z", "is_kalemi_id": ortam["kalem_id"],
            "durum": "Devam", "yuzde": 50, "not": "Ã§evrimdÄ±ÅŸÄ± giriÅŸ"}
    res = _batch(tok, _op("mek_imalat_kayit", "upsert", data))[0]
    assert res["status"] == "ok", res
    assert res["server_doc"]["yuzde"] == 50
    # AynÄ± hÃ¼creye ikinci giriÅŸ: yeni kayÄ±t deÄŸil gÃ¼ncelleme
    res2 = _batch(tok, _op("mek_imalat_kayit", "upsert", {**data, "durum": "Tamamlandi", "yuzde": 100}))[0]
    assert res2["status"] == "ok", res2
    assert res2["server_doc"]["id"] == res["server_doc"]["id"]
    assert res2["server_doc"]["yuzde"] == 100
    requests.delete(f"{API}/mek-imalat/kayitlar/{res['server_doc']['id']}", headers=_auth(tok), timeout=10)


def test_fotografli_ncr_ac_tekrar_gonder_kapat(tok, ortam):
    # Bekleyen fotoÄŸraf: senkronizasyonda Ã¶nce yÃ¼klenir (yerelde nesne deposu yoksa uploads/objstore)
    up = requests.post(f"{API}/mek-ncr/upload-foto", headers=_auth(tok), timeout=15,
                       files={"file": ("tespit.png", io.BytesIO(PNG), "image/png")})
    assert up.status_code == 200, up.text
    foto = up.json()

    nid = str(uuid.uuid4())
    data = {"id": nid, "proje_id": ortam["pid"], "baslik": "Sync test NCR", "aciklama": "Ã§evrimdÄ±ÅŸÄ± aÃ§Ä±ldÄ±",
            "konum": {"blok_id": ortam["blok_id"], "kat_kod": "Z"}, "onem": "Orta",
            "tespit_fotograflari": [foto]}
    op = _op("mek_ncr", "create", data)
    res = _batch(tok, op)[0]
    assert res["status"] == "ok", res
    doc = res["server_doc"]
    assert doc["id"] == nid and doc["uygunsuzluk_no"]
    assert doc["tespit_fotograflari"][0]["storage_path"] == foto["storage_path"]

    # AynÄ± op tekrar â†’ saklÄ± sonuÃ§; yeni op_id ile aynÄ± kimlik â†’ mevcut kayÄ±t (Ã§ift kayÄ±t yok)
    assert _batch(tok, op)[0].get("replayed") is True
    res3 = _batch(tok, _op("mek_ncr", "create", data))[0]
    assert res3["status"] == "ok" and res3["server_doc"]["uygunsuzluk_no"] == doc["uygunsuzluk_no"]
    liste = requests.get(f"{API}/mek-ncr", params={"proje_id": ortam["pid"]}, headers=_auth(tok), timeout=10).json()
    assert sum(1 for x in liste if x["id"] == nid) == 1

    # FotoÄŸraf okunabiliyor
    g = requests.get(f"{API}/mek-ncr/foto", params={"p": foto["storage_path"]}, headers=_auth(tok), timeout=10)
    assert g.status_code == 200 and g.content == PNG

    # Kapatma (Ã§evrimdÄ±ÅŸÄ± gÃ¼ncelleme), eski updated_at ile Ã§akÄ±ÅŸma
    kapat = _op("mek_ncr", "update", {"id": nid, "durum": "Kapandi", "kapanis_aciklamasi": "giderildi"},
                base_updated_at=doc["updated_at"])
    res4 = _batch(tok, kapat)[0]
    assert res4["status"] == "ok", res4
    assert res4["server_doc"]["durum"] == "Kapandi"
    eski = _op("mek_ncr", "update", {"id": nid, "baslik": "eski veri"}, base_updated_at=doc["updated_at"])
    assert _batch(tok, eski)[0]["status"] == "conflict"

    requests.delete(f"{API}/mek-ncr/{nid}", headers=_auth(tok), timeout=10)


def test_test_kaydi_kuyruktan(tok, ortam):
    sablonlar = requests.get(f"{API}/mek-test/sablonlar", headers=_auth(tok), timeout=10).json()
    assert sablonlar
    tid = str(uuid.uuid4())
    data = {"id": tid, "proje_id": ortam["pid"], "sablon_id": sablonlar[0]["id"],
            "konum": {"blok_id": ortam["blok_id"], "kat_kod": "Z"}, "sonuc": "Uygun"}
    res = _batch(tok, _op("mek_test_kayit", "create", data))[0]
    assert res["status"] == "ok", res
    assert res["server_doc"]["id"] == tid
    assert _batch(tok, _op("mek_test_kayit", "create", data))[0]["server_doc"]["id"] == tid
    requests.delete(f"{API}/mek-test/kayitlar/{tid}", headers=_auth(tok), timeout=10)


def test_gecersiz_mek_islemi(tok, ortam):
    res = _batch(tok, _op("mek_ncr", "create", {"proje_id": ortam["pid"]}))[0]
    assert res["status"] == "invalid"
    res = _batch(tok, _op("mek_bilinmeyen", "create", {"id": str(uuid.uuid4())}))[0]
    assert res["status"] == "invalid"
