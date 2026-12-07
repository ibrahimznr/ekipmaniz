"""
Backend tests for Iteration 9: Emergent Object Storage integration for /api/uploads.

Covers (from review_request):
- POST /api/upload/{rapor_id} response body 'persisted:true' + DB storage_path='ekipmaniz/uploads/<uuid>.<ext>'
- GET /api/uploads/{filename} public: 200 for existing disk file (backward compat)
- GET /api/uploads/{filename} storage fallback when disk file deleted (PNG magic bytes)
- GET /api/uploads/{filename} 404 for nonexistent
- GET /api/uploads/{filename} 400 for path traversal (..,/,\)
- GET /api/dosyalar/{dosya_id}/indir with storage fallback after disk delete
- POST /api/raporlar/bulk-pdf: images embedded from storage after disk delete (Image XObject count)
- DELETE /api/dosyalar/{dosya_id}: cleans DB + disk; storage is soft-deleted (unreachable via DB)
- Regression: /api/upload/{rapor_id} 403 (role), 400 (content_type), 404 (unknown rapor_id)
- Regression: /api/raporlar/public/{id} still returns /api/uploads/<basename> URLs
- Regression: backward compat file 47c50440-cb15-... still returns 200
"""

from _creds import TEST_ADMIN_EMAIL, TEST_ADMIN_PASSWORD
import io
import os
import re
import time
import pytest
import requests
from pymongo import MongoClient

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "").rstrip("/") or \
    "http://localhost:8001"

RAPOR_ID = os.environ["TEST_SEED_RAPOR_ID"]  # conftest seed
DOSYA_ID_LEGACY = os.environ["TEST_SEED_MEDIA_ID"]  # conftest seed
LEGACY_FILENAME = os.environ["TEST_SEED_MEDIA_FILENAME"]  # conftest seed
UPLOAD_DIR = "/app/uploads"

ADMIN_EMAIL = TEST_ADMIN_EMAIL
ADMIN_PASSWORD = TEST_ADMIN_PASSWORD

# Valid 100x100 red PNG (Pillow-generated for reportlab compat)
def _make_valid_png() -> bytes:
    from PIL import Image
    img = Image.new("RGB", (100, 100), color=(220, 30, 30))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


PNG_BYTES = _make_valid_png()


# ============================ Fixtures ============================

@pytest.fixture(scope="module")
def api_client():
    s = requests.Session()
    s.headers.update({"Accept": "application/json"})
    return s


@pytest.fixture(scope="module")
def admin_token(api_client):
    resp = api_client.post(
        f"{BASE_URL}/api/auth/login",
        json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD},
        timeout=30,
    )
    assert resp.status_code == 200, f"Login failed: {resp.status_code} {resp.text[:400]}"
    tok = resp.json().get("access_token") or resp.json().get("token")
    assert tok, f"No token in login: {resp.json()}"
    return tok


@pytest.fixture(scope="module")
def auth_headers(admin_token):
    return {"Authorization": f"Bearer {admin_token}"}


@pytest.fixture(scope="module")
def mongo_db():
    client = MongoClient(os.environ.get("MONGO_URL", "mongodb://localhost:27017"))
    db_name = os.environ.get("DB_NAME", "test_database")
    yield client[db_name]
    client.close()


def _upload_test_png(auth_headers, filename="TEST_iter9.png"):
    files = {"file": (filename, io.BytesIO(PNG_BYTES), "image/png")}
    resp = requests.post(
        f"{BASE_URL}/api/upload/{RAPOR_ID}",
        headers=auth_headers,
        files=files,
        timeout=60,
    )
    return resp


def _cleanup_file(file_id, auth_headers):
    try:
        requests.delete(
            f"{BASE_URL}/api/dosyalar/{file_id}", headers=auth_headers, timeout=20
        )
    except Exception:
        pass


# ============================ Startup / Health ============================

class TestStartup:
    def test_backend_healthy(self, api_client):
        # No dedicated /api/health; use public rapor as smoke
        r = api_client.get(f"{BASE_URL}/api/raporlar/public/{RAPOR_ID}", timeout=15)
        assert r.status_code in (200, 404, 401)


# ============================ Upload persisted + storage_path ============================

class TestUploadPersistence:
    def test_upload_returns_persisted_true_and_storage_path(self, auth_headers, mongo_db):
        resp = _upload_test_png(auth_headers, filename="TEST_persist.png")
        assert resp.status_code == 200, f"Upload failed: {resp.status_code} {resp.text[:400]}"
        body = resp.json()
        assert "file_id" in body
        file_id = body["file_id"]
        try:
            # 'persisted' should be True when EMERGENT_LLM_KEY set and storage init OK
            assert body.get("persisted") is True, f"persisted flag not True: {body}"

            # DB record must have storage_path='ekipmaniz/uploads/<uuid>.<ext>'
            doc = mongo_db.medya_dosyalari.find_one({"id": file_id})
            assert doc is not None, "Uploaded medya not found in DB"
            sp = doc.get("storage_path")
            assert sp is not None, f"storage_path missing: {doc}"
            pattern = r"^ekipmaniz/uploads/[0-9a-f\-]+\.[A-Za-z0-9]+$"
            assert re.match(pattern, sp), f"storage_path bad format: {sp}"
        finally:
            _cleanup_file(file_id, auth_headers)


# ============================ Serve upload endpoint ============================

class TestServeUpload:
    def test_disk_backward_compat_200(self, api_client, auth_headers):
        # /api/uploads artık imza ya da Bearer + rapor firması ister
        assert api_client.get(f"{BASE_URL}/api/uploads/{LEGACY_FILENAME}", timeout=30).status_code == 401
        r = api_client.get(f"{BASE_URL}/api/uploads/{LEGACY_FILENAME}", headers=auth_headers, timeout=30)
        assert r.status_code == 200
        assert r.content[:8] == b"\x89PNG\r\n\x1a\n"
        assert "image/png" in r.headers.get("content-type", "").lower()

    def test_nonexistent_returns_404(self, api_client, auth_headers):
        r = api_client.get(f"{BASE_URL}/api/uploads/definitely-not-exists-abc123.png", headers=auth_headers, timeout=15)
        assert r.status_code == 404

    def test_path_traversal_returns_400(self, api_client):
        # ".." must be rejected
        r = api_client.get(f"{BASE_URL}/api/uploads/..%2Fetc%2Fpasswd", timeout=15)
        # Some servers may decode differently; both dots-in-name variations
        assert r.status_code in (400, 404), f"Expected 400/404, got {r.status_code}"
        r2 = api_client.get(f"{BASE_URL}/api/uploads/..hidden", timeout=15)
        # ".." substring in the filename triggers 400
        assert r2.status_code == 400, f"Expected 400, got {r2.status_code}"

    def test_storage_fallback_after_disk_delete(self, auth_headers, api_client, mongo_db):
        """Yeni yüklenen dosya diskten silindikten sonra storage'dan servis edilir."""
        resp = _upload_test_png(auth_headers, filename="TEST_fallback.png")
        assert resp.status_code == 200
        body = resp.json()
        file_id = body["file_id"]
        assert body.get("persisted") is True
        try:
            doc = mongo_db.medya_dosyalari.find_one({"id": file_id})
            disk_path = doc.get("dosya_yolu")
            storage_path = doc.get("storage_path")
            assert storage_path, f"Missing storage_path on {doc}"
            basename = os.path.basename(disk_path)

            # First: with disk present, GET works
            r1 = api_client.get(f"{BASE_URL}/api/uploads/{basename}", headers=auth_headers, timeout=30)
            assert r1.status_code == 200
            assert r1.content[:8] == b"\x89PNG\r\n\x1a\n"

            # Delete disk file only (keep DB entry)
            if os.path.exists(disk_path):
                os.remove(disk_path)
            assert not os.path.exists(disk_path)

            # Second: storage fallback must serve it
            r2 = api_client.get(f"{BASE_URL}/api/uploads/{basename}", headers=auth_headers, timeout=60)
            assert r2.status_code == 200, f"Storage fallback failed: {r2.status_code} {r2.text[:200]}"
            assert r2.content[:8] == b"\x89PNG\r\n\x1a\n", "Not a valid PNG from storage"
            assert "image/png" in r2.headers.get("content-type", "").lower()
        finally:
            _cleanup_file(file_id, auth_headers)


# ============================ Auth download indir + fallback ============================

class TestIndirFallback:
    def test_indir_disk_200(self, auth_headers):
        r = requests.get(
            f"{BASE_URL}/api/dosyalar/{DOSYA_ID_LEGACY}/indir",
            headers=auth_headers,
            timeout=30,
        )
        assert r.status_code == 200
        assert r.content[:8] == b"\x89PNG\r\n\x1a\n"

    def test_indir_storage_fallback(self, auth_headers, mongo_db):
        resp = _upload_test_png(auth_headers, filename="TEST_indir_fb.png")
        assert resp.status_code == 200
        file_id = resp.json()["file_id"]
        try:
            doc = mongo_db.medya_dosyalari.find_one({"id": file_id})
            disk_path = doc.get("dosya_yolu")
            if os.path.exists(disk_path):
                os.remove(disk_path)
            assert not os.path.exists(disk_path)

            r = requests.get(
                f"{BASE_URL}/api/dosyalar/{file_id}/indir",
                headers=auth_headers,
                timeout=60,
            )
            assert r.status_code == 200, f"indir storage fallback failed: {r.status_code}"
            assert r.content[:8] == b"\x89PNG\r\n\x1a\n"
        finally:
            _cleanup_file(file_id, auth_headers)


# ============================ Delete cleans DB + disk ============================

class TestDeleteBehavior:
    def test_delete_removes_db_and_disk(self, auth_headers, mongo_db):
        resp = _upload_test_png(auth_headers, filename="TEST_delete.png")
        assert resp.status_code == 200
        file_id = resp.json()["file_id"]
        doc = mongo_db.medya_dosyalari.find_one({"id": file_id})
        disk_path = doc["dosya_yolu"]
        basename = os.path.basename(disk_path)
        assert os.path.exists(disk_path)

        r = requests.delete(
            f"{BASE_URL}/api/dosyalar/{file_id}", headers=auth_headers, timeout=20
        )
        assert r.status_code in (200, 204)

        # DB cleared
        assert mongo_db.medya_dosyalari.find_one({"id": file_id}) is None
        # Disk cleared
        assert not os.path.exists(disk_path)
        # GET /api/uploads/{filename} — should now 404 (DB kayıt yok → storage lookup fails)
        r2 = requests.get(f"{BASE_URL}/api/uploads/{basename}", timeout=20)
        assert r2.status_code == 404, f"After delete expected 404, got {r2.status_code}"


# ============================ Bulk PDF with storage fallback ============================

class TestBulkPdfStorageFallback:
    def test_bulk_pdf_embeds_image_from_storage(self, auth_headers, mongo_db):
        """Diskten silinmiş bir görsel bulk-pdf üretiminde storage'dan gömülür."""
        # Upload fresh image
        resp = _upload_test_png(auth_headers, filename="TEST_bulkpdf_fb.png")
        assert resp.status_code == 200
        file_id = resp.json()["file_id"]
        try:
            doc = mongo_db.medya_dosyalari.find_one({"id": file_id})
            disk_path = doc.get("dosya_yolu")
            if os.path.exists(disk_path):
                os.remove(disk_path)
            assert not os.path.exists(disk_path)

            # Trigger bulk-pdf for this rapor
            r = requests.post(
                f"{BASE_URL}/api/raporlar/bulk-pdf",
                headers={**auth_headers, "Content-Type": "application/json"},
                json={"rapor_ids": [RAPOR_ID]},
                timeout=120,
            )
            assert r.status_code == 200, f"bulk-pdf failed: {r.status_code} {r.text[:300]}"
            body = r.content
            assert body[:4] == b"%PDF", "Response not a PDF"

            # Count Image XObjects — should be >= 1 (at least our uploaded image)
            xobj_count = body.count(b"/Subtype /Image") + body.count(b"/Subtype/Image")
            assert xobj_count >= 1, f"No Image XObject embedded in PDF (found {xobj_count})"
        finally:
            _cleanup_file(file_id, auth_headers)


# ============================ Public rapor URL format regression ============================

class TestPublicRaporUrlRegression:
    def test_public_rapor_url_format(self, api_client):
        r = api_client.get(f"{BASE_URL}/api/raporlar/public/{RAPOR_ID}", timeout=20)
        assert r.status_code == 200
        medya = r.json().get("medya_dosyalari", [])
        assert len(medya) >= 1
        for f in medya:
            u = f.get("url", "")
            assert u.startswith("/api/uploads/"), f"Bad url format: {u}"
            assert "/api/api/" not in u
            assert "/api/files/" not in u

    def test_public_rapor_url_fetchable(self, api_client):
        r = api_client.get(f"{BASE_URL}/api/raporlar/public/{RAPOR_ID}", timeout=20)
        medya = r.json()["medya_dosyalari"]
        # Try legacy known file first
        for f in medya:
            if LEGACY_FILENAME in f["url"]:
                r2 = api_client.get(f"{BASE_URL}{f['url']}", timeout=30)
                assert r2.status_code == 200
                return
        # Otherwise just try the first
        r2 = api_client.get(f"{BASE_URL}{medya[0]['url']}", timeout=30)
        assert r2.status_code == 200


# ============================ Upload regressions ============================

class TestUploadRegression:
    def test_upload_forbidden_for_non_admin_inspector(self, api_client):
        # Anonymous request → 401/403
        files = {"file": ("x.png", io.BytesIO(PNG_BYTES), "image/png")}
        r = requests.post(f"{BASE_URL}/api/upload/{RAPOR_ID}", files=files, timeout=20)
        assert r.status_code in (401, 403)

    def test_upload_invalid_content_type_400(self, auth_headers):
        files = {"file": ("x.txt", io.BytesIO(b"hello"), "text/plain")}
        r = requests.post(
            f"{BASE_URL}/api/upload/{RAPOR_ID}",
            headers=auth_headers,
            files=files,
            timeout=30,
        )
        assert r.status_code == 400

    def test_upload_unknown_rapor_404(self, auth_headers):
        files = {"file": ("x.png", io.BytesIO(PNG_BYTES), "image/png")}
        r = requests.post(
            f"{BASE_URL}/api/upload/nonexistent-rapor-id-xxx",
            headers=auth_headers,
            files=files,
            timeout=30,
        )
        assert r.status_code == 404
