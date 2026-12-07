"""Mek İmalat Faz 2 regression tests."""
from _creds import TEST_ADMIN_EMAIL, TEST_ADMIN_PASSWORD
import io
import os
import pytest
import requests

BACKEND = os.environ.get("REACT_APP_BACKEND_URL") or "http://localhost:8001"
API = f"{BACKEND}/api"
ADMIN = {"email": TEST_ADMIN_EMAIL, "password": TEST_ADMIN_PASSWORD}


def _login(c):
    r = requests.post(f"{API}/auth/login", json=c, timeout=15)
    r.raise_for_status()
    return r.json()["access_token"]


def _auth(t):
    return {"Authorization": f"Bearer {t}"}


@pytest.fixture(scope="module")
def tok():
    return _login(ADMIN)


@pytest.fixture(scope="module")
def pid(tok):
    r = requests.get(f"{API}/projeler", headers=_auth(tok), timeout=10)
    data = r.json()
    if not data:
        pytest.skip("No projects")
    return data[0]["id"]


@pytest.fixture(scope="module")
def blok_id(tok, pid):
    r = requests.get(f"{API}/mek/bloklar", params={"proje_id": pid}, headers=_auth(tok), timeout=10)
    data = r.json()
    if not data:
        pytest.skip("No blok — run mek_pafta tests first")
    return data[0]["id"]


def test_is_kalemleri_auto_seed(tok, pid):
    r = requests.get(f"{API}/mek-imalat/is-kalemleri", params={"proje_id": pid}, headers=_auth(tok), timeout=10)
    assert r.status_code == 200
    kalemler = r.json()
    assert len(kalemler) >= 29
    groups = {k["grup"] for k in kalemler}
    expected_groups = {"Pis su", "Yağmur suyu", "Temiz su", "Isıtma", "Kazan ve baca",
                       "Vitrifiye ve armatür", "Yangın", "Havalandırma", "Merkezi sistemler",
                       "Test ve yalıtım"}
    assert expected_groups.issubset(groups)


def test_imalat_kayit_upsert_and_history(tok, pid, blok_id):
    r_k = requests.get(f"{API}/mek-imalat/is-kalemleri", params={"proje_id": pid}, headers=_auth(tok), timeout=10)
    kid = r_k.json()[-1]["id"]  # use last kalem to avoid collisions

    # First save → Tamamlandi
    r1 = requests.post(f"{API}/mek-imalat/kayitlar", json={
        "proje_id": pid, "blok_id": blok_id, "kat_kod": "1K",
        "is_kalemi_id": kid, "durum": "Tamamlandi", "yuzde": 100, "not": "İlk"
    }, headers=_auth(tok), timeout=10)
    assert r1.status_code == 200, r1.text
    doc1 = r1.json()
    assert doc1["durum"] == "Tamamlandi"
    assert len(doc1["gecmis"]) == 1

    # Second save → Uygunsuz (same key → update + gecmis push)
    r2 = requests.post(f"{API}/mek-imalat/kayitlar", json={
        "proje_id": pid, "blok_id": blok_id, "kat_kod": "1K",
        "is_kalemi_id": kid, "durum": "Uygunsuz", "yuzde": 80, "not": "Hata"
    }, headers=_auth(tok), timeout=10)
    assert r2.status_code == 200
    doc2 = r2.json()
    assert doc2["durum"] == "Uygunsuz"
    assert doc2["id"] == doc1["id"], "aynı konum+iş kalemi tek güncel kayıt olmalı"
    assert len(doc2["gecmis"]) == 2
    assert doc2["gecmis"][-1]["eski_durum"] == "Tamamlandi"
    assert doc2["gecmis"][-1]["yeni_durum"] == "Uygunsuz"

    # Invalid durum
    r_bad = requests.post(f"{API}/mek-imalat/kayitlar", json={
        "proje_id": pid, "blok_id": blok_id, "kat_kod": "1K",
        "is_kalemi_id": kid, "durum": "NOPE"
    }, headers=_auth(tok), timeout=10)
    assert r_bad.status_code == 400

    # Cleanup
    requests.delete(f"{API}/mek-imalat/kayitlar/{doc1['id']}", headers=_auth(tok), timeout=10)


def test_ilerleme_aggregate(tok, pid):
    r = requests.get(f"{API}/mek-imalat/ilerleme", params={"proje_id": pid}, headers=_auth(tok), timeout=10)
    assert r.status_code == 200
    data = r.json()
    # Shape check: list of {blok_id, ort_yuzde, tamamlandi…}
    for row in data:
        assert "blok_id" in row and "ort_yuzde" in row and "tamamlandi" in row


def test_vaziyet_full_flow(tok, pid):
    # Create tiny PNG
    from PIL import Image
    buf = io.BytesIO()
    Image.new("RGB", (400, 300), (240, 248, 255)).save(buf, format="PNG")

    r = requests.post(f"{API}/mek-imalat/vaziyet/upload",
                      files={"file": ("plan.png", buf.getvalue(), "image/png")},
                      data={"proje_id": pid},
                      headers=_auth(tok), timeout=30)
    assert r.status_code == 200
    plan = r.json()
    assert plan["storage_path"]

    # Save konumlar
    rb = requests.get(f"{API}/mek/bloklar", params={"proje_id": pid}, headers=_auth(tok), timeout=10)
    bloklar = rb.json()
    if len(bloklar) < 1:
        pytest.skip("need at least 1 blok")
    payload = {"blok_konumlari": [
        {"blok_id": bloklar[0]["id"], "polygon": [[0.1, 0.1], [0.3, 0.1], [0.3, 0.3], [0.1, 0.3]]}
    ]}
    r2 = requests.put(f"{API}/mek-imalat/vaziyet", params={"proje_id": pid},
                      json=payload, headers=_auth(tok), timeout=10)
    assert r2.status_code == 200
    assert len(r2.json()["blok_konumlari"]) == 1

    # A3 PDF
    kid = requests.get(f"{API}/mek-imalat/is-kalemleri", params={"proje_id": pid},
                       headers=_auth(tok)).json()[0]["id"]
    r3 = requests.get(f"{API}/mek-imalat/rapor/vaziyet-a3",
                      params={"proje_id": pid, "is_kalemi_id": kid},
                      headers=_auth(tok), timeout=30)
    assert r3.status_code == 200
    assert r3.content.startswith(b"%PDF")


def test_reports_and_qr(tok, pid, blok_id):
    import datetime as dt
    today = dt.date.today().isoformat()
    r1 = requests.get(f"{API}/mek-imalat/rapor/gunluk",
                      params={"proje_id": pid, "tarih": today},
                      headers=_auth(tok), timeout=15)
    assert r1.status_code == 200
    assert r1.content.startswith(b"%PDF")

    r2 = requests.get(f"{API}/mek-imalat/rapor/haftalik",
                      params={"proje_id": pid, "bitis": today},
                      headers=_auth(tok), timeout=15)
    assert r2.status_code == 200
    assert r2.content.startswith(b"%PDF")

    r3 = requests.get(f"{API}/mek-imalat/qr-etiketleri",
                      params={"blok_id": blok_id},
                      headers=_auth(tok), timeout=15)
    assert r3.status_code == 200
    assert r3.content.startswith(b"%PDF")


def test_qr_hedef_tipi_mek_konum(tok, blok_id):
    r = requests.post(f"{API}/qr", json={"hedef_tipi": "mek_konum", "hedef_id": f"{blok_id}::Z"},
                      headers=_auth(tok), timeout=10)
    assert r.status_code in (200, 201)
    assert r.json()["hedef_tipi"] == "mek_konum"


def test_unauth():
    r = requests.get(f"{API}/mek-imalat/is-kalemleri?proje_id=x", timeout=10)
    assert r.status_code in (401, 403)
