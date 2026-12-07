"""Mek Pafta/Blok/Not router regression tests (Faz 1)."""
from _creds import TEST_ADMIN_EMAIL, TEST_ADMIN_PASSWORD
import io
import os
import pytest
import requests


BACKEND = os.environ.get("REACT_APP_BACKEND_URL") or "http://localhost:8001"
API = f"{BACKEND}/api"

ADMIN = {"email": TEST_ADMIN_EMAIL, "password": TEST_ADMIN_PASSWORD}


def _login(creds):
    r = requests.post(f"{API}/auth/login", json=creds, timeout=15)
    r.raise_for_status()
    return r.json()["access_token"]


def _auth(tok):
    return {"Authorization": f"Bearer {tok}"}


@pytest.fixture(scope="module")
def admin_tok():
    return _login(ADMIN)


@pytest.fixture(scope="module")
def project_id(admin_tok):
    r = requests.get(f"{API}/projeler", headers=_auth(admin_tok), timeout=15)
    r.raise_for_status()
    data = r.json()
    if not data:
        pytest.skip("No projects available")
    return data[0]["id"]


def test_generate_floors_defaults(admin_tok):
    r = requests.post(
        f"{API}/mek/bloklar/generate-floors",
        params={"bodrum": 2, "zemin": True, "normal": 3, "kat_yuksekligi": 2.91},
        headers=_auth(admin_tok),
        timeout=10,
    )
    assert r.status_code == 200
    katlar = r.json()["katlar"]
    assert len(katlar) == 6  # 2B + Z + 3K = 6
    kodlar = [k["kod"] for k in katlar]
    assert kodlar == ["2B", "1B", "Z", "1K", "2K", "3K"]
    # Zemin kotu == 0
    z = next(k for k in katlar if k["kod"] == "Z")
    assert z["kot"] == 0.0


def test_blok_crud_and_reference_copy(admin_tok, project_id):
    H = _auth(admin_tok)

    # Create B blok with katlar
    katlar = [
        {"kod": "1B", "ad": "1. Bodrum", "kot": -2.91, "sira": 0},
        {"kod": "Z", "ad": "Zemin", "kot": 0.0, "sira": 1},
        {"kod": "1K", "ad": "1. Kat", "kot": 2.91, "sira": 2},
    ]
    daireler = [{"kat_kod": "Z", "daire_no": "1", "daire_tipi": "3+1"}]
    akslar = {"dikey": [{"ad": "1"}, {"ad": "2"}], "yatay": [{"ad": "A"}, {"ad": "B"}]}
    r = requests.post(
        f"{API}/mek/bloklar",
        json={"proje_id": project_id, "blok_adi": f"TB-{os.getpid()}", "blok_tipi": "Test",
              "katlar": katlar, "daireler": daireler, "akslar": akslar},
        headers=H, timeout=15,
    )
    assert r.status_code == 201, r.text
    b = r.json()
    bid = b["id"]

    # Reference blok: no katlar passed → should copy
    r2 = requests.post(
        f"{API}/mek/bloklar",
        json={"proje_id": project_id, "blok_adi": f"TB-{os.getpid()}-1", "referans_blok_id": bid},
        headers=H, timeout=15,
    )
    assert r2.status_code == 201, r2.text
    b1 = r2.json()
    assert len(b1["katlar"]) == 3
    assert [k["kod"] for k in b1["katlar"]] == ["1B", "Z", "1K"]
    assert len(b1["daireler"]) == 1
    assert b1["akslar"]["dikey"][0]["ad"] == "1"

    # List
    r3 = requests.get(f"{API}/mek/bloklar", params={"proje_id": project_id}, headers=H, timeout=10)
    assert r3.status_code == 200
    ids = [x["id"] for x in r3.json()]
    assert bid in ids and b1["id"] in ids

    # Update
    r4 = requests.put(f"{API}/mek/bloklar/{bid}", json={"aciklama": "updated"}, headers=H, timeout=10)
    assert r4.status_code == 200
    assert r4.json()["aciklama"] == "updated"

    # Delete both
    for xid in (bid, b1["id"]):
        rd = requests.delete(f"{API}/mek/bloklar/{xid}", headers=H, timeout=10)
        assert rd.status_code == 200


def test_pafta_rev_upload_and_download(admin_tok, project_id):
    H = _auth(admin_tok)
    # Create pafta
    r = requests.post(
        f"{API}/mek/paftalar",
        json={"proje_id": project_id, "blok_idleri": [],
              "disiplin": "sihhi", "pafta_adi": "Pytest Pafta", "pafta_no": "T-01"},
        headers=H, timeout=15,
    )
    assert r.status_code == 201, r.text
    pid = r.json()["id"]

    # Build small PDF bytes
    from reportlab.pdfgen import canvas
    from reportlab.lib.pagesizes import A4
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=A4)
    c.drawString(100, 750, "Pytest pafta")
    c.showPage(); c.save()
    pdf_bytes = buf.getvalue()

    # Upload rev
    r2 = requests.post(
        f"{API}/mek/paftalar/{pid}/rev",
        files={"file": ("rev0.pdf", pdf_bytes, "application/pdf")},
        data={"aciklama": "Pytest rev"},
        headers=H, timeout=30,
    )
    assert r2.status_code == 200, r2.text
    assert r2.json()["rev"]["rev_no"] == "Rev-0"

    # Upload rev2 → auto Rev-1
    r3 = requests.post(
        f"{API}/mek/paftalar/{pid}/rev",
        files={"file": ("rev1.pdf", pdf_bytes, "application/pdf")},
        headers=H, timeout=30,
    )
    assert r3.status_code == 200
    assert r3.json()["rev"]["rev_no"] == "Rev-1"

    # Fetch pafta — gecerli_rev_no must be Rev-1
    r4 = requests.get(f"{API}/mek/paftalar/{pid}", headers=H, timeout=10)
    assert r4.status_code == 200
    assert r4.json()["gecerli_rev_no"] == "Rev-1"
    assert len(r4.json()["revizyonlar"]) == 2

    # Download rev
    r5 = requests.get(f"{API}/mek/paftalar/{pid}/rev/Rev-0/dosya", headers=H, timeout=15)
    assert r5.status_code == 200
    assert r5.content.startswith(b"%PDF")

    # Add a not
    r6 = requests.post(
        f"{API}/mek/pafta-notlari",
        json={"pafta_id": pid, "rev_no": "Rev-1", "sayfa": 1, "x": 0.25, "y": 0.5,
              "baslik": "Test", "aciklama": "Pytest note", "durum": "Acik"},
        headers=H, timeout=10,
    )
    assert r6.status_code == 201, r6.text
    nid = r6.json()["id"]

    # List notlar
    r7 = requests.get(f"{API}/mek/pafta-notlari", params={"pafta_id": pid}, headers=H, timeout=10)
    assert r7.status_code == 200
    assert any(n["id"] == nid for n in r7.json())

    # Update not → Cozuldu
    r8 = requests.put(f"{API}/mek/pafta-notlari/{nid}", json={"durum": "Cozuldu"}, headers=H, timeout=10)
    assert r8.status_code == 200
    assert r8.json()["durum"] == "Cozuldu"

    # Cleanup
    requests.delete(f"{API}/mek/pafta-notlari/{nid}", headers=H, timeout=10)
    requests.delete(f"{API}/mek/paftalar/{pid}", headers=H, timeout=10)


def test_unauth_blocked():
    r = requests.get(f"{API}/mek/bloklar", timeout=10)
    assert r.status_code in (401, 403)
    r = requests.post(f"{API}/mek/bloklar", json={"proje_id": "x", "blok_adi": "X"}, timeout=10)
    assert r.status_code in (401, 403)


def test_disiplin_validation(admin_tok, project_id):
    r = requests.post(
        f"{API}/mek/paftalar",
        json={"proje_id": project_id, "disiplin": "invalid_key", "pafta_adi": "X"},
        headers=_auth(admin_tok), timeout=10,
    )
    assert r.status_code == 400
