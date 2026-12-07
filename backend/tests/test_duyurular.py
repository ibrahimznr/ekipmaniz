"""
Duyurular CRUD tests
- Admin login: TEST_ADMIN_EMAIL / TEST_ADMIN_PASSWORD (.env.test)
- Non-admin: dynamically created 'inspector' role user via direct DB insert
"""
from _creds import TEST_ADMIN_EMAIL, TEST_ADMIN_PASSWORD, TEST_NEW_USER_PASSWORD
import os
import uuid
import asyncio
import pytest
import requests
from motor.motor_asyncio import AsyncIOMotorClient
from passlib.context import CryptContext
from dotenv import load_dotenv

load_dotenv("/app/backend/.env")

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "http://localhost:8001").rstrip("/")
API = f"{BASE_URL}/api"

ADMIN_EMAIL = TEST_ADMIN_EMAIL
ADMIN_PASSWORD = TEST_ADMIN_PASSWORD

NON_ADMIN_EMAIL = f"test_viewer_{uuid.uuid4().hex[:6]}@example.com"
NON_ADMIN_PASSWORD = TEST_NEW_USER_PASSWORD

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")


@pytest.fixture(scope="module")
def admin_token():
    r = requests.post(f"{API}/auth/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD}, timeout=30)
    assert r.status_code == 200, f"Admin login failed: {r.status_code} {r.text}"
    return r.json()["access_token"]


@pytest.fixture(scope="module")
def non_admin_token():
    """Create an inspector user directly in DB then login."""
    async def setup():
        client = AsyncIOMotorClient(os.environ.get("MONGO_URL"))
        db = client[os.environ.get("DB_NAME")]
        # Pick a real firma_adi
        firma = await db.projeler.find_one({"firma_adi": {"$ne": None}}, {"firma_adi": 1})
        firma_adi = firma["firma_adi"] if firma else "Test Firma"
        user_doc = {
            "id": str(uuid.uuid4()),
            "username": f"testviewer_{uuid.uuid4().hex[:6]}",
            "email": NON_ADMIN_EMAIL,
            "password": pwd_context.hash(NON_ADMIN_PASSWORD),
            "role": "inspector",
            "firma_adi": firma_adi,
            "is_active": True,
            "email_verified": True,
            "created_at": "2025-01-01T00:00:00+00:00",
        }
        await db.users.insert_one(user_doc)
        client.close()
        return user_doc["email"]

    asyncio.get_event_loop().run_until_complete(setup()) if False else asyncio.run(setup())
    r = requests.post(f"{API}/auth/login", json={"email": NON_ADMIN_EMAIL, "password": NON_ADMIN_PASSWORD}, timeout=30)
    assert r.status_code == 200, f"Non-admin login failed: {r.status_code} {r.text}"
    yield r.json()["access_token"]
    # teardown
    async def cleanup():
        client = AsyncIOMotorClient(os.environ.get("MONGO_URL"))
        db = client[os.environ.get("DB_NAME")]
        await db.users.delete_one({"email": NON_ADMIN_EMAIL})
        client.close()
    asyncio.run(cleanup())


@pytest.fixture
def admin_headers(admin_token):
    return {"Authorization": f"Bearer {admin_token}"}


@pytest.fixture
def non_admin_headers(non_admin_token):
    return {"Authorization": f"Bearer {non_admin_token}"}


# ---------- Auth / Access Control ----------

class TestDuyuruAuth:
    def test_unauthenticated_get_returns_401_or_403(self):
        r = requests.get(f"{API}/duyurular", timeout=20)
        assert r.status_code in (401, 403), f"Expected 401/403, got {r.status_code}"

    def test_non_admin_can_get(self, non_admin_headers):
        r = requests.get(f"{API}/duyurular", headers=non_admin_headers, timeout=20)
        assert r.status_code == 200
        assert isinstance(r.json(), list)

    def test_non_admin_cannot_create(self, non_admin_headers):
        r = requests.post(f"{API}/duyurular", headers=non_admin_headers,
                          json={"baslik": "X", "metin": "Y", "medya": []}, timeout=20)
        assert r.status_code == 403

    def test_non_admin_cannot_update(self, non_admin_headers):
        r = requests.put(f"{API}/duyurular/nonexistent", headers=non_admin_headers,
                         json={"baslik": "X", "metin": "Y", "medya": []}, timeout=20)
        assert r.status_code == 403

    def test_non_admin_cannot_delete(self, non_admin_headers):
        r = requests.delete(f"{API}/duyurular/nonexistent", headers=non_admin_headers, timeout=20)
        assert r.status_code == 403


# ---------- CRUD as Admin ----------

class TestDuyuruCRUD:
    created_id = None

    def test_create_validation_empty_baslik(self, admin_headers):
        r = requests.post(f"{API}/duyurular", headers=admin_headers,
                          json={"baslik": "   ", "metin": "valid", "medya": []}, timeout=20)
        assert r.status_code == 400

    def test_create_validation_empty_metin(self, admin_headers):
        r = requests.post(f"{API}/duyurular", headers=admin_headers,
                          json={"baslik": "valid", "metin": "  ", "medya": []}, timeout=20)
        assert r.status_code == 400

    def test_create_success(self, admin_headers):
        payload = {
            "baslik": "TEST_Duyuru Başlığı",
            "metin": "Bu bir test duyurusudur.",
            "medya": ["data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABAQMAAAAl21bKAAAAA1BMVEX/AP8AAAD/AP8AAAB/0Y2lAAAAAXRSTlMAQObYZgAAAApJREFUCNdj+A8AAQUBAScY42YAAAAASUVORK5CYII="]
        }
        r = requests.post(f"{API}/duyurular", headers=admin_headers, json=payload, timeout=30)
        assert r.status_code == 200, r.text
        data = r.json()
        assert data["baslik"] == payload["baslik"]
        assert data["metin"] == payload["metin"]
        assert len(data["medya"]) == 1
        assert "id" in data and isinstance(data["id"], str)
        assert "created_at" in data
        assert data.get("created_by_username")
        TestDuyuruCRUD.created_id = data["id"]

    def test_get_returns_created_duyuru_at_top(self, admin_headers):
        assert TestDuyuruCRUD.created_id, "Create must run first"
        r = requests.get(f"{API}/duyurular", headers=admin_headers, timeout=20)
        assert r.status_code == 200
        items = r.json()
        assert len(items) >= 1
        # newest first
        ids = [i["id"] for i in items]
        assert TestDuyuruCRUD.created_id in ids
        assert items[0]["id"] == TestDuyuruCRUD.created_id, "Newly created should be at top"

    def test_update_success(self, admin_headers):
        assert TestDuyuruCRUD.created_id
        payload = {"baslik": "TEST_Updated Başlık", "metin": "Güncellenmiş metin", "medya": []}
        r = requests.put(f"{API}/duyurular/{TestDuyuruCRUD.created_id}", headers=admin_headers, json=payload, timeout=20)
        assert r.status_code == 200, r.text
        # verify via GET
        g = requests.get(f"{API}/duyurular", headers=admin_headers, timeout=20).json()
        match = next((x for x in g if x["id"] == TestDuyuruCRUD.created_id), None)
        assert match is not None
        assert match["baslik"] == "TEST_Updated Başlık"
        assert match["metin"] == "Güncellenmiş metin"
        assert match["medya"] == []

    def test_update_validation_empty(self, admin_headers):
        r = requests.put(f"{API}/duyurular/{TestDuyuruCRUD.created_id}", headers=admin_headers,
                         json={"baslik": "", "metin": "x", "medya": []}, timeout=20)
        assert r.status_code == 400

    def test_update_nonexistent_returns_404(self, admin_headers):
        r = requests.put(f"{API}/duyurular/does-not-exist-id", headers=admin_headers,
                         json={"baslik": "a", "metin": "b", "medya": []}, timeout=20)
        assert r.status_code == 404

    def test_delete_success(self, admin_headers):
        assert TestDuyuruCRUD.created_id
        r = requests.delete(f"{API}/duyurular/{TestDuyuruCRUD.created_id}", headers=admin_headers, timeout=20)
        assert r.status_code == 200
        # verify gone
        g = requests.get(f"{API}/duyurular", headers=admin_headers, timeout=20).json()
        assert all(x["id"] != TestDuyuruCRUD.created_id for x in g)

    def test_delete_nonexistent_returns_404(self, admin_headers):
        r = requests.delete(f"{API}/duyurular/does-not-exist-id", headers=admin_headers, timeout=20)
        assert r.status_code == 404
