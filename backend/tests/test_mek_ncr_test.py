"""Mek NCR + Test regression tests."""
from _creds import TEST_ADMIN_EMAIL, TEST_ADMIN_PASSWORD
import os
import requests


BACKEND = os.environ.get("REACT_APP_BACKEND_URL") or "http://localhost:8001"
API = f"{BACKEND}/api"


def _login(email, password):
    r = requests.post(f"{API}/auth/login", json={"email": email, "password": password}, timeout=15)
    r.raise_for_status()
    return r.json()["access_token"]


def _auth(tok):
    return {"Authorization": f"Bearer {tok}"}


def _first_project(tok):
    r = requests.get(f"{API}/projeler", headers=_auth(tok), timeout=15)
    r.raise_for_status()
    return r.json()[0]["id"]


def _first_block(tok, pid):
    r = requests.get(f"{API}/mek/bloklar", params={"proje_id": pid}, headers=_auth(tok), timeout=15)
    r.raise_for_status()
    return r.json()[0]["id"]


def test_ncr_crud_pdf_closure():
    tok = _login(TEST_ADMIN_EMAIL, TEST_ADMIN_PASSWORD)
    pid = _first_project(tok)
    bid = _first_block(tok, pid)

    payload = {
        "proje_id": pid,
        "baslik": "Pytest NCR başlık",
        "aciklama": "Deneme açıklaması — Ş ı ğ ö.",
        "konum": {"blok_id": bid, "kat_kod": "Z"},
        "dayanak": {"tip": "mahal_listesi", "madde_no": "16/22", "alinti": "Mahal listesi gerekli."},
        "onem": "Yuksek",
        "termin_tarihi": "2026-12-31",
    }
    r = requests.post(f"{API}/mek-ncr", json=payload, headers=_auth(tok), timeout=20)
    assert r.status_code == 200, r.text
    ncr = r.json()
    assert ncr["uygunsuzluk_no"].startswith("MEK-NCR-")
    nid = ncr["id"]

    # PDF
    r = requests.get(f"{API}/mek-ncr/{nid}/pdf", headers=_auth(tok), timeout=20)
    assert r.status_code == 200
    assert r.content[:5] == b"%PDF-"

    # Close
    r = requests.put(f"{API}/mek-ncr/{nid}",
                     json={"durum": "Kapandi", "kapanis_aciklamasi": "Düzeltildi"},
                     headers=_auth(tok), timeout=20)
    assert r.status_code == 200
    d = r.json()
    assert d["durum"] == "Kapandi"
    assert d["kapatan"] == TEST_ADMIN_EMAIL
    assert len(d["gecmis"]) >= 2

    # Closure PDF
    r = requests.get(f"{API}/mek-ncr/{nid}/pdf?closure=true", headers=_auth(tok), timeout=20)
    assert r.status_code == 200
    assert r.content[:5] == b"%PDF-"

    # Stats
    r = requests.get(f"{API}/mek-ncr/stats/summary", params={"proje_id": pid}, headers=_auth(tok), timeout=15)
    assert r.status_code == 200
    assert "total" in r.json() and "acik" in r.json() and "termin_gecen" in r.json()
    # Ana Sayfa "Bugün" kartı: kontrol bekleyenler açıkların alt kümesidir
    assert "kontrol_bekliyor" in r.json()
    assert 0 <= r.json()["kontrol_bekliyor"] <= r.json()["acik"]

    # Cleanup
    requests.delete(f"{API}/mek-ncr/{nid}", headers=_auth(tok), timeout=15)


def test_test_sablonlar_seed_bulk_and_to_ncr():
    tok = _login(TEST_ADMIN_EMAIL, TEST_ADMIN_PASSWORD)
    pid = _first_project(tok)
    bid = _first_block(tok, pid)

    # Sablon listesi (auto-seed, en az 5)
    r = requests.get(f"{API}/mek-test/sablonlar", headers=_auth(tok), timeout=15)
    assert r.status_code == 200
    sabs = r.json()
    assert len(sabs) >= 5
    temiz = next(s for s in sabs if "Temiz su" in s["ad"])
    sid = temiz["id"]
    assert len(temiz["kontrol_maddeleri"]) >= 3

    # Toplu floor test — 3 daire
    r = requests.post(f"{API}/mek-test/kayitlar/bulk-floor",
                      json={"proje_id": pid, "sablon_id": sid, "blok_id": bid, "kat_kod": "2K",
                            "daire_nolari": ["1", "2", "3"], "test_basinci": 10, "bekleme_sure_dk": 60, "akiskan": "su"},
                      headers=_auth(tok), timeout=20)
    assert r.status_code == 200
    assert r.json()["count"] == 3
    created_ids = r.json()["ids"]

    # İlk daireyi UygunDegil yap
    tid = created_ids[0]
    r = requests.put(f"{API}/mek-test/kayitlar/{tid}",
                     json={"baslangic_basinci": 10, "bitis_basinci": 8.5, "sonuc": "UygunDegil",
                           "aciklama": "Basınç düştü"},
                     headers=_auth(tok), timeout=20)
    assert r.status_code == 200
    assert r.json()["sonuc"] == "UygunDegil"

    # Test PDF
    r = requests.get(f"{API}/mek-test/kayitlar/{tid}/pdf", headers=_auth(tok), timeout=20)
    assert r.status_code == 200
    assert r.content[:5] == b"%PDF-"

    # Test → NCR
    r = requests.post(f"{API}/mek-test/kayitlar/{tid}/to-ncr",
                      json={"onem": "Yuksek", "termin_tarihi": "2026-12-01"},
                      headers=_auth(tok), timeout=20)
    assert r.status_code == 200
    ncr = r.json()
    assert ncr["ref_test_id"] == tid
    assert ncr["uygunsuzluk_no"].startswith("MEK-NCR-")

    # Faz 2 matrix auto-update: basınç testleri kalemi var mı?
    r = requests.get(f"{API}/mek-imalat/kayitlar", params={"proje_id": pid, "blok_id": bid, "kat_kod": "2K"}, headers=_auth(tok), timeout=15)
    assert r.status_code == 200
    rows = r.json()
    matches = [x for x in rows if x.get("daire_no") == "1"]
    assert len(matches) >= 1, "Matrix otomatik güncellenmeli"
    assert matches[0]["durum"] == "Uygunsuz"

    # Blok PDF
    r = requests.get(f"{API}/mek-test/blok-pdf", params={"blok_id": bid}, headers=_auth(tok), timeout=30)
    assert r.status_code == 200
    assert r.content[:5] == b"%PDF-"

    # Cleanup
    for cid in created_ids:
        requests.delete(f"{API}/mek-test/kayitlar/{cid}", headers=_auth(tok), timeout=15)
    requests.delete(f"{API}/mek-ncr/{ncr['id']}", headers=_auth(tok), timeout=15)


def test_bulk_pdf_excel_and_firma_scope():
    tok = _login(TEST_ADMIN_EMAIL, TEST_ADMIN_PASSWORD)
    pid = _first_project(tok)
    bid = _first_block(tok, pid)

    r = requests.post(f"{API}/mek-ncr", json={
        "proje_id": pid, "baslik": "Pytest bulk 1", "aciklama": "x",
        "konum": {"blok_id": bid}, "onem": "Orta",
    }, headers=_auth(tok), timeout=15)
    nid = r.json()["id"]

    # Toplu PDF
    r = requests.post(f"{API}/mek-ncr/bulk-pdf", json=[nid], headers=_auth(tok), timeout=30)
    assert r.status_code == 200
    assert r.content[:5] == b"%PDF-"

    # Toplu Excel
    r = requests.post(f"{API}/mek-ncr/bulk-excel", json=[nid], headers=_auth(tok), timeout=15)
    assert r.status_code == 200
    assert r.content[:2] == b"PK"  # XLSX = zip

    requests.delete(f"{API}/mek-ncr/{nid}", headers=_auth(tok), timeout=15)


def test_unauth():
    r = requests.get(f"{API}/mek-ncr", timeout=10)
    assert r.status_code in (401, 403)
    r = requests.get(f"{API}/mek-test/sablonlar", timeout=10)
    assert r.status_code in (401, 403)
