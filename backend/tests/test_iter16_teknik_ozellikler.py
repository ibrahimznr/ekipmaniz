"""
Iteration 16 tests: Rapor teknik özellikleri (6 yeni alan), seri_no filtresi,
Excel template & import 18 sütun.
"""
from _creds import TEST_ADMIN_EMAIL, TEST_ADMIN_PASSWORD
import os
import io
import uuid
import pytest
import requests
from openpyxl import Workbook, load_workbook

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "").rstrip("/")
if not BASE_URL:
    # fallback to frontend/.env
    with open("/app/frontend/.env") as f:
        for line in f:
            if line.startswith("REACT_APP_BACKEND_URL="):
                BASE_URL = line.split("=", 1)[1].strip().strip('"').rstrip("/")
                break

ADMIN_EMAIL = TEST_ADMIN_EMAIL
ADMIN_PASSWORD = TEST_ADMIN_PASSWORD

TECHNICAL_FIELDS = {
    "uretim_yili": "2022",
    "kapasite": "1500 kg",
    "kaldirma_yuksekligi": "12 m",
    "en_mm": "1300",
    "boy_mm": "2100",
    "yukseklik_mm": "2400",
}


@pytest.fixture(scope="module")
def token():
    r = requests.post(f"{BASE_URL}/api/auth/login",
                      json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD}, timeout=30)
    assert r.status_code == 200, f"Login failed: {r.status_code} {r.text}"
    tok = r.json().get("access_token") or r.json().get("token")
    assert tok
    return tok


@pytest.fixture(scope="module")
def headers(token):
    return {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}


@pytest.fixture(scope="module")
def proje(headers):
    r = requests.get(f"{BASE_URL}/api/projeler", headers=headers, timeout=30)
    assert r.status_code == 200, r.text
    projeler = r.json()
    assert projeler, "No proje available"
    return projeler[0]


@pytest.fixture(scope="module")
def created_ids():
    ids = []
    yield ids
    # cleanup
    tok_resp = requests.post(f"{BASE_URL}/api/auth/login",
                             json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD})
    tok = tok_resp.json().get("access_token") or tok_resp.json().get("token")
    h = {"Authorization": f"Bearer {tok}"}
    for rid in ids:
        requests.delete(f"{BASE_URL}/api/raporlar/{rid}", headers=h)


def _create_rapor(headers, proje, seri_no, extra=None):
    payload = {
        "proje_id": proje["id"],
        "sehir": proje.get("sehir") or "İstanbul",
        "ekipman_adi": f"TEST_Ekipman_{uuid.uuid4().hex[:6]}",
        "kategori": "Asansör",
        "firma": proje.get("firma_adi") or "TEST_Firma",
        "seri_no": seri_no,
    }
    if extra:
        payload.update(extra)
    r = requests.post(f"{BASE_URL}/api/raporlar", headers=headers, json=payload, timeout=30)
    assert r.status_code == 200, f"Create failed: {r.status_code} {r.text}"
    return r.json()


# --- Teknik özellik alanları: create + get ---
class TestTechnicalFieldsCRUD:
    def test_create_with_technical_fields(self, headers, proje, created_ids):
        rapor = _create_rapor(headers, proje,
                              f"TESTSN_{uuid.uuid4().hex[:8]}",
                              extra=TECHNICAL_FIELDS.copy())
        created_ids.append(rapor["id"])
        for k, v in TECHNICAL_FIELDS.items():
            assert rapor.get(k) == v, f"{k}: expected {v} got {rapor.get(k)}"

        # GET verify persistence
        r = requests.get(f"{BASE_URL}/api/raporlar/{rapor['id']}", headers=headers)
        assert r.status_code == 200
        got = r.json()
        for k, v in TECHNICAL_FIELDS.items():
            assert got.get(k) == v

    def test_update_technical_fields(self, headers, proje, created_ids):
        rapor = _create_rapor(headers, proje, f"TESTSN_{uuid.uuid4().hex[:8]}")
        created_ids.append(rapor["id"])

        updates = {"uretim_yili": "2019", "kapasite": "2500 kg",
                   "kaldirma_yuksekligi": "8 m", "en_mm": "999",
                   "boy_mm": "1888", "yukseklik_mm": "2500"}
        r = requests.put(f"{BASE_URL}/api/raporlar/{rapor['id']}", headers=headers, json=updates)
        assert r.status_code == 200, r.text

        r = requests.get(f"{BASE_URL}/api/raporlar/{rapor['id']}", headers=headers)
        got = r.json()
        for k, v in updates.items():
            assert got.get(k) == v, f"{k}: expected {v} got {got.get(k)}"

    def test_duplicate_copies_technical_fields(self, headers, proje, created_ids):
        rapor = _create_rapor(headers, proje,
                              f"TESTSN_{uuid.uuid4().hex[:8]}",
                              extra=TECHNICAL_FIELDS.copy())
        created_ids.append(rapor["id"])

        r = requests.post(f"{BASE_URL}/api/raporlar/{rapor['id']}/duplicate", headers=headers)
        assert r.status_code == 200, r.text
        dup = r.json()
        created_ids.append(dup["id"])
        assert dup["id"] != rapor["id"]
        for k, v in TECHNICAL_FIELDS.items():
            assert dup.get(k) == v, f"duplicate {k}: expected {v} got {dup.get(k)}"


# --- seri_no filter ---
class TestSeriNoFilter:
    def test_seri_no_filter_exact_and_substring(self, headers, proje, created_ids):
        unique = f"UNIQUESN{uuid.uuid4().hex[:8].upper()}"
        rapor = _create_rapor(headers, proje, unique)
        created_ids.append(rapor["id"])

        # Exact substring
        r = requests.get(f"{BASE_URL}/api/raporlar", headers=headers,
                         params={"seri_no": unique})
        assert r.status_code == 200
        results = r.json()
        assert len(results) >= 1
        assert all(unique.lower() in (x.get("seri_no") or "").lower() for x in results)

        # Case-insensitive substring
        r = requests.get(f"{BASE_URL}/api/raporlar", headers=headers,
                         params={"seri_no": unique[:10].lower()})
        assert r.status_code == 200
        assert any(x["id"] == rapor["id"] for x in r.json())

    def test_seri_no_filter_no_match_returns_empty(self, headers):
        r = requests.get(f"{BASE_URL}/api/raporlar", headers=headers,
                         params={"seri_no": f"NOMATCH_{uuid.uuid4().hex}"})
        assert r.status_code == 200
        assert r.json() == []

    def test_arama_includes_seri_no(self, headers, proje, created_ids):
        unique = f"ARAMASN{uuid.uuid4().hex[:8].upper()}"
        rapor = _create_rapor(headers, proje, unique)
        created_ids.append(rapor["id"])

        r = requests.get(f"{BASE_URL}/api/raporlar", headers=headers,
                         params={"arama": unique})
        assert r.status_code == 200
        assert any(x["id"] == rapor["id"] for x in r.json()), \
            "arama query should find rapor by seri_no"


# --- Excel template ---
class TestExcelTemplate:
    def test_template_has_18_columns_with_technical_headers(self):
        r = requests.get(f"{BASE_URL}/api/excel/template", timeout=30)
        assert r.status_code == 200
        wb = load_workbook(io.BytesIO(r.content))
        ws = wb["Rapor Şablonu"] if "Rapor Şablonu" in wb.sheetnames else wb.active
        headers_row = [ws.cell(row=1, column=c).value for c in range(1, 19)]
        expected_last6 = ["Üretim Yılı", "Kapasite", "Kaldırma Yüksekliği",
                          "En (mm)", "Boy (mm)", "Yükseklik (mm)"]
        assert headers_row[12:18] == expected_last6, f"Got: {headers_row}"
        # Example row 2 has 18 cols with data
        example = [ws.cell(row=2, column=c).value for c in range(1, 19)]
        assert example[12] == "2020"
        assert example[13] == "1000 kg"


# --- Excel import with 6 new columns ---
class TestExcelImport:
    def test_import_with_technical_fields(self, headers, token, proje, created_ids):
        wb = Workbook()
        ws = wb.active
        ws.append([
            "Şehir", "Ekipman Adı", "Kategori", "Firma", "Lokasyon", "Marka/Model",
            "Seri No", "Alt Kategori", "Periyot", "Geçerlilik Tarihi",
            "Uygunluk", "Açıklama",
            "Üretim Yılı", "Kapasite", "Kaldırma Yüksekliği",
            "En (mm)", "Boy (mm)", "Yükseklik (mm)"
        ])
        sn_full = f"TESTIMPSN{uuid.uuid4().hex[:8].upper()}"
        sn_empty = f"TESTIMPSN{uuid.uuid4().hex[:8].upper()}"
        ws.append([
            proje.get("sehir") or "İstanbul", "TEST_ImportEkipman1", "Asansör",
            proje.get("firma_adi") or "TEST_Firma", "TestLok", "TestMarka",
            sn_full, "AltKat", "6 Aylık", "2026-01-01", "Uygun", "acc",
            "2021", "800 kg", "6 m", "1100", "1900", "2100"
        ])
        ws.append([
            proje.get("sehir") or "İstanbul", "TEST_ImportEkipman2", "Asansör",
            proje.get("firma_adi") or "TEST_Firma", "", "",
            sn_empty, "", "", "", "", "",
            None, None, None, None, None, None
        ])
        buf = io.BytesIO()
        wb.save(buf)
        buf.seek(0)

        files = {"file": ("template.xlsx", buf.getvalue(),
                          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")}
        data = {"proje_id": proje["id"]}
        h = {"Authorization": f"Bearer {token}"}
        r = requests.post(f"{BASE_URL}/api/excel/import", headers=h,
                          files=files, data=data, timeout=60)
        assert r.status_code == 200, r.text
        res = r.json()
        assert res.get("imported_count") == 2, res

        # Verify full row
        r = requests.get(f"{BASE_URL}/api/raporlar",
                         headers={"Authorization": f"Bearer {token}"},
                         params={"seri_no": sn_full})
        results = r.json()
        assert len(results) == 1
        full = results[0]
        created_ids.append(full["id"])
        assert full["uretim_yili"] == "2021"
        assert full["kapasite"] == "800 kg"
        assert full["kaldirma_yuksekligi"] == "6 m"
        assert full["en_mm"] == "1100"
        assert full["boy_mm"] == "1900"
        assert full["yukseklik_mm"] == "2100"

        # Verify empty row -> None
        r = requests.get(f"{BASE_URL}/api/raporlar",
                         headers={"Authorization": f"Bearer {token}"},
                         params={"seri_no": sn_empty})
        results = r.json()
        assert len(results) == 1
        empty = results[0]
        created_ids.append(empty["id"])
        for k in TECHNICAL_FIELDS:
            assert empty.get(k) in (None, ""), f"{k} should be None, got {empty.get(k)}"
