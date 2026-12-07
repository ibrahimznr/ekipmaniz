"""
Mekanik Tesisat router pytest regression tests.
Uses requests against live preview backend (same pattern as test_duyurular.py).
"""
from _creds import TEST_ADMIN_EMAIL, TEST_ADMIN_PASSWORD, TEST_INSPECTOR_EMAIL, TEST_INSPECTOR_PASSWORD
import os
import pytest
import requests
from dotenv import load_dotenv

load_dotenv("/app/backend/.env")

BASE_URL = os.environ.get(
    "REACT_APP_BACKEND_URL", "http://localhost:8001"
).rstrip("/")
API = f"{BASE_URL}/api"

ADMIN = {"email": TEST_ADMIN_EMAIL, "password": TEST_ADMIN_PASSWORD}
INSPECTOR = {"email": TEST_INSPECTOR_EMAIL, "password": TEST_INSPECTOR_PASSWORD}


@pytest.fixture(scope="module")
def admin_token():
    r = requests.post(f"{API}/auth/login", json=ADMIN, timeout=30)
    assert r.status_code == 200, r.text
    return r.json()["access_token"]


@pytest.fixture(scope="module")
def inspector_token():
    r = requests.post(f"{API}/auth/login", json=INSPECTOR, timeout=30)
    assert r.status_code == 200, r.text
    return r.json()["access_token"]


def _h(tok):
    return {"Authorization": f"Bearer {tok}"}


def test_default_checklist_requires_auth():
    r = requests.get(f"{API}/mekanik-tesisat/checklist/defaults", timeout=15)
    assert r.status_code in (401, 403)


def test_default_checklist_admin(admin_token):
    r = requests.get(
        f"{API}/mekanik-tesisat/checklist/defaults",
        headers=_h(admin_token),
        timeout=15,
    )
    assert r.status_code == 200, r.text
    data = r.json()
    assert {s["key"] for s in data["sections"]} == {
        "sihhi", "isitma", "havalandirma", "yangin",
    }
    # 4 sections × ≥6 items each = ≥24 items
    assert len(data["items"]) >= 24


def test_crud_cycle_admin(admin_token):
    h = _h(admin_token)
    # Create
    r = requests.post(
        f"{API}/mekanik-tesisat",
        json={
            "project_adi": "Pytest Çankaya",
            "blok_adi": "A1",
            "daire_no": "24",
            "inspector_adi": "İbrahim Öznur",
            "firma_adi": "PYTEST MEK",
            "inspection_date": "2026-02-20",
            "defects": [
                {"section": "yangin", "description": "Sprinkler tıkalı", "severity": "Yüksek"}
            ],
        },
        headers=h,
        timeout=15,
    )
    assert r.status_code == 201, r.text
    created = r.json()
    rid = created["id"]
    try:
        # Defaults auto-loaded, defect kept
        assert len(created["items"]) >= 24
        assert len(created["defects"]) == 1

        # Get
        r = requests.get(f"{API}/mekanik-tesisat/{rid}", headers=h, timeout=10)
        assert r.status_code == 200
        assert r.json()["blok_adi"] == "A1"

        # Update
        items = created["items"]
        items[0]["result"] = "UD"
        items[0]["aciklama"] = "Pis su hattında sızıntı"
        r = requests.put(
            f"{API}/mekanik-tesisat/{rid}",
            json={"status": "Tamamlandı", "items": items},
            headers=h,
            timeout=15,
        )
        assert r.status_code == 200, r.text
        assert r.json()["status"] == "Tamamlandı"
        assert r.json()["items"][0]["result"] == "UD"

        # List includes this record
        r = requests.get(f"{API}/mekanik-tesisat", headers=h, timeout=15)
        assert r.status_code == 200
        assert any(it["id"] == rid for it in r.json())

        # PDF: Türkçe render smoke
        r = requests.get(
            f"{API}/mekanik-tesisat/{rid}/pdf", headers=h, timeout=30
        )
        assert r.status_code == 200
        assert r.content.startswith(b"%PDF")
        assert len(r.content) > 5000
    finally:
        # Soft delete (idempotent)
        requests.delete(f"{API}/mekanik-tesisat/{rid}", headers=h, timeout=15)

    # Soft-deleted → 404 on GET
    r = requests.get(f"{API}/mekanik-tesisat/{rid}", headers=h, timeout=10)
    assert r.status_code == 404


def test_firma_scope_inspector(admin_token, inspector_token):
    """Inspector should see only own firma records."""
    ah, ih = _h(admin_token), _h(inspector_token)

    # Admin creates record for OTHER firma
    r = requests.post(
        f"{API}/mekanik-tesisat",
        json={
            "project_adi": "ADMIN ONLY SCOPE",
            "blok_adi": "X",
            "daire_no": "1",
            "firma_adi": "OTHER FIRMA XYZ",
        },
        headers=ah,
        timeout=15,
    )
    assert r.status_code == 201
    rid_other = r.json()["id"]

    try:
        # Inspector can't fetch it
        r = requests.get(f"{API}/mekanik-tesisat/{rid_other}", headers=ih, timeout=10)
        assert r.status_code == 404

        # Inspector list excludes it
        r = requests.get(f"{API}/mekanik-tesisat", headers=ih, timeout=15)
        assert r.status_code == 200
        for it in r.json():
            assert it.get("firma_adi") != "OTHER FIRMA XYZ"
    finally:
        requests.delete(f"{API}/mekanik-tesisat/{rid_other}", headers=ah, timeout=15)


def test_rbac_mekanik_view_blocks_access(admin_token):
    """Admin revokes mekanik_view on inspector → inspector gets 403."""
    ah = _h(admin_token)

    # Find inspector user id
    r = requests.get(f"{API}/auth/admin/users", headers=ah, timeout=15)
    assert r.status_code == 200
    payload = r.json()
    users = payload.get("users", payload) if isinstance(payload, dict) else payload
    inspector = next((u for u in users if u.get("email") == INSPECTOR["email"]), None)
    assert inspector, "inspector test user missing"
    uid = inspector.get("id") or inspector.get("_id")

    # Revoke mekanik_view
    r = requests.put(
        f"{API}/auth/admin/users/{uid}/permissions",
        json={"permissions": {"mekanik_view": False}},
        headers=ah,
        timeout=15,
    )
    assert r.status_code == 200, r.text

    try:
        # Inspector re-login + list should 403
        r = requests.post(f"{API}/auth/login", json=INSPECTOR, timeout=15)
        assert r.status_code == 200
        it_h = _h(r.json()["access_token"])
        r = requests.get(f"{API}/mekanik-tesisat", headers=it_h, timeout=10)
        assert r.status_code == 403
    finally:
        # Restore
        requests.put(
            f"{API}/auth/admin/users/{uid}/permissions",
            json={"permissions": {"mekanik_view": True}},
            headers=ah,
            timeout=15,
        )
