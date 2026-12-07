"""
Backend tests for /api/uploads static mount and related URL fields.

Covers:
- GET /api/uploads/{filename} (no auth) returns 200 with correct content-type
- GET /api/raporlar/public/{rapor_id} (no auth) returns medya_dosyalari[].url in `/api/uploads/<basename>` format
- GET /api/dosyalar/{rapor_id} (auth) returns files with same url field
- Regression: POST /api/upload/{rapor_id} still works
- Regression: GET /api/dosyalar/{dosya_id}/indir still returns 200 (backwards compat)
"""

from _creds import TEST_ADMIN_EMAIL, TEST_ADMIN_PASSWORD
import io
import os
import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "").rstrip("/") or "http://localhost:8001"

# Known seed data (per review request)
RAPOR_ID = os.environ["TEST_SEED_RAPOR_ID"]  # conftest seed
DOSYA_ID = os.environ["TEST_SEED_MEDIA_ID"]  # conftest seed
DOSYA_FILENAME = os.environ["TEST_SEED_MEDIA_FILENAME"]  # conftest seed

ADMIN_EMAIL = TEST_ADMIN_EMAIL
ADMIN_PASSWORD = TEST_ADMIN_PASSWORD


# ============================ Fixtures ============================


@pytest.fixture(scope="module")
def api_client():
    s = requests.Session()
    s.headers.update({"Accept": "application/json"})
    return s


@pytest.fixture(scope="module")
def admin_token(api_client):
    """Login as admin and return access token."""
    # Try common auth endpoints; project uses /api/auth/login with email/password
    resp = api_client.post(
        f"{BASE_URL}/api/auth/login",
        json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD},
        timeout=20,
    )
    if resp.status_code != 200:
        # Try username-based login as fallback
        resp = api_client.post(
            f"{BASE_URL}/api/auth/login",
            json={"username": "admin", "password": ADMIN_PASSWORD},
            timeout=20,
        )
    assert resp.status_code == 200, f"Login failed: {resp.status_code} {resp.text[:400]}"
    data = resp.json()
    token = data.get("access_token") or data.get("token")
    assert token, f"No access_token in login response: {data}"
    return token


@pytest.fixture(scope="module")
def auth_headers(admin_token):
    return {"Authorization": f"Bearer {admin_token}"}


# ============================ Static uploads mount ============================


class TestStaticUploads:
    """/api/uploads/{dosya}: 2026-12-07 itibarıyla kimlik doğrulamasız erişim YOK.
    Erişim: süreli imzalı bağlantı (?exp=&sig=) ya da Bearer token + rapor firma kontrolü."""

    def test_get_upload_file_no_auth_returns_401(self, api_client):
        url = f"{BASE_URL}/api/uploads/{DOSYA_FILENAME}"
        resp = api_client.get(url, timeout=30)
        assert resp.status_code == 401, f"Expected 401, got {resp.status_code} for {url}"

    def test_get_upload_file_with_bearer_returns_png(self, api_client, auth_headers):
        url = f"{BASE_URL}/api/uploads/{DOSYA_FILENAME}"
        resp = api_client.get(url, headers=auth_headers, timeout=30)
        assert resp.status_code == 200, f"Expected 200, got {resp.status_code} for {url}"
        ct = resp.headers.get("content-type", "")
        assert "image/png" in ct.lower(), f"Expected image/png, got {ct}"
        assert resp.content[:8] == b"\x89PNG\r\n\x1a\n", "Response body is not a valid PNG"

    def test_get_upload_file_nonexistent_returns_404(self, api_client, auth_headers):
        url = f"{BASE_URL}/api/uploads/this-file-does-not-exist-xyz.png"
        resp = api_client.get(url, headers=auth_headers, timeout=20)
        assert resp.status_code == 404, f"Expected 404 for missing file, got {resp.status_code}"


# ============================ Public rapor endpoint ============================


class TestPublicRaporMediaUrl:
    """/api/raporlar/public/{rapor_id} exposes media urls under /api/uploads/."""

    def test_public_rapor_no_auth_returns_url_field(self, api_client):
        url = f"{BASE_URL}/api/raporlar/public/{RAPOR_ID}"
        resp = api_client.get(url, timeout=20)
        assert resp.status_code == 200, f"Expected 200, got {resp.status_code}: {resp.text[:400]}"
        data = resp.json()

        assert "rapor" in data
        assert "medya_dosyalari" in data
        assert data["rapor"]["id"] == RAPOR_ID

        medya = data["medya_dosyalari"]
        assert isinstance(medya, list)
        assert len(medya) >= 1, "Expected at least one medya file for known rapor"

        for f in medya:
            assert "url" in f, f"Missing url field in medya file: {f.keys()}"
            u = f["url"]
            assert u.startswith("/api/uploads/"), f"URL does not use /api/uploads/: {u}"
            # Ensure no double /api or old /api/files/ pattern
            assert "/api/files/" not in u
            assert not u.startswith("/api/api/")
            basename = u.rsplit("/", 1)[-1]
            # Basename must be a filename with extension
            assert "." in basename, f"URL basename lacks extension: {basename}"

    def test_public_rapor_url_is_fetchable(self, api_client):
        resp = api_client.get(f"{BASE_URL}/api/raporlar/public/{RAPOR_ID}", timeout=20)
        assert resp.status_code == 200
        medya = resp.json()["medya_dosyalari"]
        assert medya, "No media files to test fetching"
        target = medya[0]
        file_url = f"{BASE_URL}{target['url']}"
        r2 = api_client.get(file_url, timeout=30)
        assert r2.status_code == 200, f"Public media URL not fetchable: {file_url} -> {r2.status_code}"
        ct = r2.headers.get("content-type", "").lower()
        # Should be an image or pdf
        assert any(t in ct for t in ("image/", "application/pdf")), f"Unexpected content-type: {ct}"

    def test_public_rapor_not_found_returns_404(self, api_client):
        resp = api_client.get(f"{BASE_URL}/api/raporlar/public/does-not-exist-xyz", timeout=15)
        assert resp.status_code == 404


# ============================ Auth dosyalar endpoint ============================


class TestDosyalarAuth:
    """/api/dosyalar/{rapor_id} (auth) returns url field with /api/uploads/ prefix."""

    def test_get_dosyalar_requires_auth(self, api_client):
        resp = api_client.get(f"{BASE_URL}/api/dosyalar/{RAPOR_ID}", timeout=15)
        # Without auth we expect 401 or 403
        assert resp.status_code in (401, 403), f"Expected 401/403 without auth, got {resp.status_code}"

    def test_get_dosyalar_returns_url_field(self, api_client, auth_headers):
        resp = api_client.get(
            f"{BASE_URL}/api/dosyalar/{RAPOR_ID}", headers=auth_headers, timeout=20
        )
        assert resp.status_code == 200, f"Expected 200, got {resp.status_code}: {resp.text[:400]}"
        dosyalar = resp.json()
        assert isinstance(dosyalar, list)
        assert len(dosyalar) >= 1

        for d in dosyalar:
            assert "url" in d, f"Missing url in dosya: {d.keys()}"
            assert d["url"].startswith("/api/uploads/"), f"Bad URL: {d['url']}"
            assert "/api/files/" not in d["url"]
            assert not d["url"].startswith("/api/api/")
            # No mongo _id leaking
            assert "_id" not in d

    def test_get_dosyalar_url_is_fetchable(self, api_client, auth_headers):
        resp = api_client.get(
            f"{BASE_URL}/api/dosyalar/{RAPOR_ID}", headers=auth_headers, timeout=20
        )
        assert resp.status_code == 200
        dosyalar = resp.json()
        assert dosyalar
        file_url = f"{BASE_URL}{dosyalar[0]['url']}"
        # Static mount does not require auth
        r2 = requests.get(file_url, timeout=30)
        assert r2.status_code == 200, f"URL not accessible: {file_url}"


# ============================ Regression: upload + indir ============================


class TestUploadRegression:
    """Ensure POST /api/upload/{rapor_id} still works and returned file is served via /api/uploads."""

    def test_upload_and_serve(self, api_client, auth_headers):
        # Minimal 1x1 PNG
        png_bytes = (
            b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
            b"\x08\x02\x00\x00\x00\x90wS\xde\x00\x00\x00\x0cIDATx\x9cc\xf8\xcf\xc0"
            b"\x00\x00\x00\x03\x00\x01\x5c\xcd\xff\x69\x00\x00\x00\x00IEND\xaeB`\x82"
        )
        files = {"file": ("TEST_upload_static.png", io.BytesIO(png_bytes), "image/png")}
        resp = requests.post(
            f"{BASE_URL}/api/upload/{RAPOR_ID}",
            headers=auth_headers,
            files=files,
            timeout=30,
        )
        assert resp.status_code == 200, f"Upload failed: {resp.status_code} {resp.text[:400]}"
        data = resp.json()
        assert "file_id" in data
        new_file_id = data["file_id"]

        # Now GET /api/dosyalar/{rapor_id} and ensure new file is present with url
        list_resp = api_client.get(
            f"{BASE_URL}/api/dosyalar/{RAPOR_ID}", headers=auth_headers, timeout=20
        )
        assert list_resp.status_code == 200
        matches = [d for d in list_resp.json() if d.get("id") == new_file_id]
        assert matches, f"Uploaded file {new_file_id} not present in dosyalar list"
        url = matches[0]["url"]
        assert url.startswith("/api/uploads/")

        # Fetch via static mount (no auth)
        r2 = requests.get(f"{BASE_URL}{url}", timeout=20)
        assert r2.status_code == 200
        assert r2.content[:8] == b"\x89PNG\r\n\x1a\n"

        # Cleanup: DELETE /api/dosyalar/{dosya_id}
        del_resp = requests.delete(
            f"{BASE_URL}/api/dosyalar/{new_file_id}", headers=auth_headers, timeout=20
        )
        assert del_resp.status_code in (200, 204), f"Cleanup delete failed: {del_resp.status_code}"

    def test_indir_backwards_compat(self, api_client, auth_headers):
        """Legacy /api/dosyalar/{dosya_id}/indir must still return 200."""
        resp = requests.get(
            f"{BASE_URL}/api/dosyalar/{DOSYA_ID}/indir",
            headers=auth_headers,
            timeout=30,
        )
        assert resp.status_code == 200, f"indir failed: {resp.status_code} {resp.text[:200]}"
        ct = resp.headers.get("content-type", "").lower()
        assert "image/png" in ct, f"Unexpected content-type: {ct}"
        assert resp.content[:8] == b"\x89PNG\r\n\x1a\n"
