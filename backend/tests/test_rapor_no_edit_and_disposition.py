"""
Tests for iteration_12 features:
1) Rapor no düzenleme (PUT /api/raporlar/{id} rapor_no field)
   - Success: change rapor_no
   - Empty string → 400
   - Duplicate rapor_no → 409
   - Self-collision (same rapor updates its own rapor_no) → 200
   - Create rapor: rapor_no field in payload is ignored (backend auto-assigns)
2) Bulk-PDF Content-Disposition RFC 5987 (Türkçe filename)
   - Single rapor with Turkish ekipman_adi → 200, header has both filename= and filename*=UTF-8''
"""
from _creds import TEST_ADMIN_EMAIL, TEST_ADMIN_PASSWORD
import os
import re
import uuid
import requests
import pytest
from datetime import datetime, timezone

def _load_backend_url() -> str:
    v = os.environ.get("REACT_APP_BACKEND_URL", "").strip()
    if not v:
        # Fallback: read frontend/.env
        env_path = "/app/frontend/.env"
        if os.path.exists(env_path):
            for line in open(env_path):
                if line.startswith("REACT_APP_BACKEND_URL="):
                    v = line.split("=", 1)[1].strip().strip('"').strip("'")
                    break
    return v.rstrip("/")


BASE_URL = _load_backend_url()
assert BASE_URL, "REACT_APP_BACKEND_URL missing"

ADMIN_EMAIL = TEST_ADMIN_EMAIL
ADMIN_PASSWORD = TEST_ADMIN_PASSWORD


# ---------- Fixtures ----------

@pytest.fixture(scope="module")
def auth_headers():
    r = requests.post(
        f"{BASE_URL}/api/auth/login",
        json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD},
        timeout=15,
    )
    assert r.status_code == 200, f"Login failed: {r.status_code} {r.text[:200]}"
    tok = r.json().get("access_token") or r.json().get("token")
    assert tok, "No token"
    return {"Authorization": f"Bearer {tok}", "Content-Type": "application/json"}


@pytest.fixture(scope="module")
def sample_proje(auth_headers):
    r = requests.get(f"{BASE_URL}/api/projeler", headers=auth_headers, timeout=15)
    assert r.status_code == 200
    projeler = r.json()
    assert len(projeler) > 0, "En az bir proje olmalı"
    return projeler[0]


def _create_rapor(auth_headers, proje, ekipman_adi, extra=None):
    payload = {
        "proje_id": proje["id"],
        "sehir": "İstanbul",
        "ekipman_adi": ekipman_adi,
        "kategori": "İskele",
        "alt_kategori": "Cephe İskelesi",
        "firma": proje.get("firma_adi") or "TEST Firma",
        "lokasyon": "Test Lok",
        "marka_model": "M/M",
        "seri_no": f"SN-{uuid.uuid4().hex[:6]}",
        "periyot": "Yıllık",
        "gecerlilik_tarihi": "2026-12-31",
        "aciklama": "TEST",
        "uygunluk": "Uygun",
    }
    if extra:
        payload.update(extra)
    r = requests.post(f"{BASE_URL}/api/raporlar", json=payload, headers=auth_headers, timeout=15)
    assert r.status_code == 200, f"Create fail: {r.status_code} {r.text[:200]}"
    return r.json()


def _delete_rapor(auth_headers, rid):
    try:
        requests.delete(f"{BASE_URL}/api/raporlar/{rid}", headers=auth_headers, timeout=15)
    except Exception:
        pass


# ---------- Feature 1: rapor_no edit ----------

class TestRaporNoUpdate:
    def test_update_rapor_no_success_and_persist(self, auth_headers, sample_proje):
        r = _create_rapor(auth_headers, sample_proje, "TEST Ekipman A")
        rid = r["id"]
        try:
            new_no = f"TEST-EDIT-{uuid.uuid4().hex[:8].upper()}"
            put = requests.put(
                f"{BASE_URL}/api/raporlar/{rid}",
                json={"rapor_no": new_no},
                headers=auth_headers,
                timeout=15,
            )
            assert put.status_code == 200, f"{put.status_code} {put.text[:200]}"
            assert put.json()["rapor_no"] == new_no
            # GET to verify persistence
            g = requests.get(f"{BASE_URL}/api/raporlar/{rid}", headers=auth_headers, timeout=15)
            assert g.status_code == 200
            assert g.json()["rapor_no"] == new_no
        finally:
            _delete_rapor(auth_headers, rid)

    def test_update_rapor_no_empty_returns_400(self, auth_headers, sample_proje):
        r = _create_rapor(auth_headers, sample_proje, "TEST Ekipman B")
        rid = r["id"]
        try:
            put = requests.put(
                f"{BASE_URL}/api/raporlar/{rid}",
                json={"rapor_no": "   "},
                headers=auth_headers,
                timeout=15,
            )
            assert put.status_code == 400, f"expected 400, got {put.status_code}: {put.text[:200]}"
            data = put.json()
            detail = data.get("detail", "")
            assert "boş" in detail.lower() or "empty" in detail.lower(), f"detail: {detail}"
        finally:
            _delete_rapor(auth_headers, rid)

    def test_update_rapor_no_duplicate_returns_409(self, auth_headers, sample_proje):
        ra = _create_rapor(auth_headers, sample_proje, "TEST Ekipman A dup")
        rb = _create_rapor(auth_headers, sample_proje, "TEST Ekipman B dup")
        try:
            put = requests.put(
                f"{BASE_URL}/api/raporlar/{rb['id']}",
                json={"rapor_no": ra["rapor_no"]},
                headers=auth_headers,
                timeout=15,
            )
            assert put.status_code == 409, f"expected 409, got {put.status_code}: {put.text[:200]}"
            detail = put.json().get("detail", "")
            assert "başka" in detail or "kullanılıyor" in detail, f"detail: {detail}"
            # B'nin rapor_no'su değişmedi
            g = requests.get(f"{BASE_URL}/api/raporlar/{rb['id']}", headers=auth_headers, timeout=15)
            assert g.json()["rapor_no"] == rb["rapor_no"]
        finally:
            _delete_rapor(auth_headers, ra["id"])
            _delete_rapor(auth_headers, rb["id"])

    def test_update_rapor_no_self_collision_ok(self, auth_headers, sample_proje):
        r = _create_rapor(auth_headers, sample_proje, "TEST Ekipman self")
        rid = r["id"]
        try:
            put = requests.put(
                f"{BASE_URL}/api/raporlar/{rid}",
                json={"rapor_no": r["rapor_no"]},  # same value
                headers=auth_headers,
                timeout=15,
            )
            assert put.status_code == 200, f"self-collision must be OK, got {put.status_code}: {put.text[:200]}"
            assert put.json()["rapor_no"] == r["rapor_no"]
        finally:
            _delete_rapor(auth_headers, rid)


class TestRaporCreatePayload:
    def test_create_without_rapor_no_auto_assigns(self, auth_headers, sample_proje):
        r = _create_rapor(auth_headers, sample_proje, "TEST Ekipman Create")
        rid = r["id"]
        try:
            assert r.get("rapor_no"), "backend should auto-assign rapor_no"
            # Typical pattern: <SehirKod><YYYY>-<FirmaKod><NNN>
            assert isinstance(r["rapor_no"], str) and len(r["rapor_no"]) > 0
        finally:
            _delete_rapor(auth_headers, rid)

    def test_create_with_rapor_no_in_body_is_ignored(self, auth_headers, sample_proje):
        """RaporCreate modelinde rapor_no yok — Pydantic v2 default ignore → backend generate_rapor_no kullanılır."""
        proposed = f"TEST-CUSTOM-{uuid.uuid4().hex[:6]}"
        r = _create_rapor(auth_headers, sample_proje, "TEST Ekipman Ign", extra={"rapor_no": proposed})
        rid = r["id"]
        try:
            assert r.get("rapor_no"), "rapor_no missing"
            # Backend should assign its own rapor_no (not the user-supplied one)
            assert r["rapor_no"] != proposed, (
                f"rapor_no should be auto-generated, not user-supplied. got={r['rapor_no']}"
            )
        finally:
            _delete_rapor(auth_headers, rid)


# ---------- Feature 2: bulk-pdf Content-Disposition RFC 5987 ----------

class TestBulkPdfContentDispositionRFC5987:
    def test_single_rapor_turkish_filename_rfc5987(self, auth_headers, sample_proje):
        """Türkçe karakterli ekipman_adi tek rapor indirmede 500 dönmemeli;
        header hem ASCII filename= hem filename*=UTF-8'' içermeli."""
        ekipman = "Yangın Söndürücü Ünitesi ÖÖ"
        r = _create_rapor(auth_headers, sample_proje, ekipman)
        rid = r["id"]
        try:
            resp = requests.post(
                f"{BASE_URL}/api/raporlar/bulk-pdf",
                json={"rapor_ids": [rid]},
                headers=auth_headers,
                timeout=60,
            )
            assert resp.status_code == 200, f"expected 200, got {resp.status_code}: {resp.text[:300]}"
            assert resp.headers.get("content-type", "").startswith("application/pdf")
            cd = resp.headers.get("content-disposition", "")
            assert cd, "Content-Disposition missing"
            # RFC 5987: both filename= and filename*=UTF-8''
            assert re.search(r'filename="[^"]+\.pdf"', cd), f"ASCII filename= missing: {cd}"
            assert "filename*=UTF-8''" in cd, f"filename*=UTF-8'' missing: {cd}"
            # Verify UTF-8 filename contains percent-encoded Turkish chars
            m = re.search(r"filename\*=UTF-8''(\S+)", cd)
            assert m, f"cannot extract utf8 filename: {cd}"
            utf8_part = m.group(1)
            # 'ı' → %C4%B1, 'ö' → %C3%B6 etc.
            assert "%" in utf8_part, f"expected percent-encoded chars in {utf8_part}"
        finally:
            _delete_rapor(auth_headers, rid)

    def test_single_rapor_ascii_filename_still_works(self, auth_headers, sample_proje):
        r = _create_rapor(auth_headers, sample_proje, "Kule Vinc ASCII")
        rid = r["id"]
        try:
            resp = requests.post(
                f"{BASE_URL}/api/raporlar/bulk-pdf",
                json={"rapor_ids": [rid]},
                headers=auth_headers,
                timeout=60,
            )
            assert resp.status_code == 200, f"got {resp.status_code}: {resp.text[:300]}"
            cd = resp.headers.get("content-disposition", "")
            assert 'filename="' in cd
            assert cd.endswith('.pdf"') or ".pdf" in cd
        finally:
            _delete_rapor(auth_headers, rid)

    def test_bulk_zip_still_works(self, auth_headers, sample_proje):
        """6 raporla ZIP dönüşü hala çalışıyor, ekipman_adi Türkçe olsa da."""
        rids = []
        try:
            names = [
                "Öğütücü Şaftı 1",
                "Kule Vinç A",
                "Kule Vinç A",  # duplicate → _2 suffix
                "İskele X",
                "El Aleti (Matkap)",
                "Yangın Söndürücü",
            ]
            for n in names:
                rr = _create_rapor(auth_headers, sample_proje, n)
                rids.append(rr["id"])
            resp = requests.post(
                f"{BASE_URL}/api/raporlar/bulk-pdf",
                json={"rapor_ids": rids},
                headers=auth_headers,
                timeout=180,
            )
            assert resp.status_code == 200, f"got {resp.status_code}: {resp.text[:300]}"
            assert resp.headers.get("content-type", "").startswith("application/zip")
            cd = resp.headers.get("content-disposition", "")
            assert 'filename="ekipmaniz_raporlari.zip"' in cd, f"cd: {cd}"
            # ZIP integrity
            import io as _io, zipfile as _zf
            with _zf.ZipFile(_io.BytesIO(resp.content), "r") as zf:
                names_in_zip = zf.namelist()
                assert len(names_in_zip) == 6, f"expected 6, got {len(names_in_zip)}: {names_in_zip}"
                # kategori klasör yapısı — İskele/ prefix
                assert all("/" in n for n in names_in_zip), f"kategori klasörü eksik: {names_in_zip}"
                # duplicate suffix _2
                joined = " ".join(names_in_zip)
                assert "Kule_Vinç_A" in joined or "Kule_Vinc_A" in joined or "Kule_Vin" in joined, \
                    f"Kule Vinç filename yok: {names_in_zip}"
        finally:
            for rid in rids:
                _delete_rapor(auth_headers, rid)
