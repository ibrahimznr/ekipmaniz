"""
Backend tests for iteration_14: Dashboard project_id filter + new fields
(kategori_uygunluk_dagilim, alt_kategori_dagilim, project_id echo).
Endpoint: GET /api/dashboard/stats
"""
from _creds import TEST_ADMIN_EMAIL, TEST_ADMIN_PASSWORD
import os
import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "http://localhost:8001").rstrip("/")
ADMIN_EMAIL = TEST_ADMIN_EMAIL
ADMIN_PASS = TEST_ADMIN_PASSWORD


@pytest.fixture(scope="module")
def admin_token():
    r = requests.post(
        f"{BASE_URL}/api/auth/login",
        json={"email": ADMIN_EMAIL, "password": ADMIN_PASS},
        timeout=15,
    )
    assert r.status_code == 200, f"Admin login failed: {r.status_code} {r.text}"
    tok = r.json().get("access_token")
    assert tok
    return tok


@pytest.fixture(scope="module")
def auth_headers(admin_token):
    return {"Authorization": f"Bearer {admin_token}"}


@pytest.fixture(scope="module")
def projects(auth_headers):
    r = requests.get(f"{BASE_URL}/api/projeler", headers=auth_headers, timeout=15)
    assert r.status_code == 200
    data = r.json()
    assert isinstance(data, list)
    return data


@pytest.fixture(scope="module")
def raporlar(auth_headers):
    r = requests.get(f"{BASE_URL}/api/raporlar", headers=auth_headers, timeout=15)
    assert r.status_code == 200
    data = r.json()
    # /api/raporlar returns list or {items:...}; normalize
    if isinstance(data, dict):
        return data.get("items") or data.get("raporlar") or []
    return data


# ---------- Structure tests ----------

class TestDashboardStatsStructure:
    def test_stats_no_filter_returns_new_fields(self, auth_headers):
        r = requests.get(f"{BASE_URL}/api/dashboard/stats", headers=auth_headers, timeout=20)
        assert r.status_code == 200, r.text
        data = r.json()
        # Legacy fields preserved
        for f in [
            "total_raporlar", "monthly_raporlar", "uygun_count",
            "uygun_degil_count", "kategori_dagilim", "iskele_stats",
        ]:
            assert f in data, f"Missing legacy field: {f}"
        # New fields
        assert "kategori_uygunluk_dagilim" in data
        assert "alt_kategori_dagilim" in data
        assert "project_id" in data
        assert isinstance(data["kategori_uygunluk_dagilim"], list)
        assert isinstance(data["alt_kategori_dagilim"], list)
        # project_id echo (no filter → None)
        assert data["project_id"] is None

    def test_kategori_uygunluk_dagilim_shape(self, auth_headers):
        r = requests.get(f"{BASE_URL}/api/dashboard/stats", headers=auth_headers, timeout=20)
        assert r.status_code == 200
        data = r.json()
        for item in data["kategori_uygunluk_dagilim"]:
            for key in ["kategori", "uygun", "uygun_degil", "bakim", "total"]:
                assert key in item, f"kategori bucket missing {key}: {item}"
            assert item["uygun"] + item["uygun_degil"] + item["bakim"] == item["total"], (
                f"Bucket sum mismatch: {item}"
            )

    def test_alt_kategori_dagilim_shape(self, auth_headers):
        r = requests.get(f"{BASE_URL}/api/dashboard/stats", headers=auth_headers, timeout=20)
        assert r.status_code == 200
        data = r.json()
        for item in data["alt_kategori_dagilim"]:
            for key in ["kategori", "alt_kategori", "uygun", "uygun_degil", "bakim", "total"]:
                assert key in item, f"alt bucket missing {key}: {item}"
            assert item["uygun"] + item["uygun_degil"] + item["bakim"] == item["total"]


# ---------- project_id filter tests ----------

class TestProjectIdFilter:
    def test_project_id_all_same_as_no_filter(self, auth_headers):
        r1 = requests.get(f"{BASE_URL}/api/dashboard/stats", headers=auth_headers, timeout=20).json()
        r2 = requests.get(
            f"{BASE_URL}/api/dashboard/stats", headers=auth_headers, params={"project_id": "all"}, timeout=20
        ).json()
        assert r1["total_raporlar"] == r2["total_raporlar"]
        # project_id echo
        assert r2["project_id"] in (None, "all")  # spec: "all" sayılmaz → None
        # kategori dagilim same
        assert r1["kategori_dagilim"] == r2["kategori_dagilim"]

    def test_project_id_empty_same_as_no_filter(self, auth_headers):
        r1 = requests.get(f"{BASE_URL}/api/dashboard/stats", headers=auth_headers, timeout=20).json()
        r2 = requests.get(
            f"{BASE_URL}/api/dashboard/stats", headers=auth_headers, params={"project_id": ""}, timeout=20
        ).json()
        assert r1["total_raporlar"] == r2["total_raporlar"]

    def test_project_id_nonexistent_returns_zero(self, auth_headers):
        r = requests.get(
            f"{BASE_URL}/api/dashboard/stats",
            headers=auth_headers,
            params={"project_id": "NONEXISTENT_XYZ_123"},
            timeout=20,
        )
        assert r.status_code == 200
        data = r.json()
        assert data["total_raporlar"] == 0
        assert data["monthly_raporlar"] == 0
        assert data["uygun_count"] == 0
        assert data["uygun_degil_count"] == 0
        assert data["kategori_uygunluk_dagilim"] == []
        assert data["alt_kategori_dagilim"] == []
        assert data["project_id"] == "NONEXISTENT_XYZ_123"
        # iskele stats also filtered
        assert data["iskele_stats"]["total"] == 0

    def test_project_id_valid_filter_matches_manual_count(self, auth_headers, projects, raporlar):
        # For every project having reports, compare count
        # We use in-memory count of raporlar[].proje_id == project.id
        from collections import Counter
        c = Counter([r.get("proje_id") for r in raporlar if r.get("proje_id")])
        # Pick a project with reports if any
        for pid, expected_count in c.items():
            resp = requests.get(
                f"{BASE_URL}/api/dashboard/stats",
                headers=auth_headers,
                params={"project_id": pid},
                timeout=20,
            )
            assert resp.status_code == 200
            data = resp.json()
            assert data["project_id"] == pid
            assert data["total_raporlar"] == expected_count, (
                f"project {pid} expected {expected_count}, got {data['total_raporlar']}"
            )
            # sum of kategori_uygunluk_dagilim totals == total_raporlar
            s = sum(x["total"] for x in data["kategori_uygunluk_dagilim"])
            assert s == expected_count
            return  # verified one is enough
        pytest.skip("No projects with reports available to test filter")

    def test_sum_of_kategori_uygunluk_equals_total_no_filter(self, auth_headers):
        r = requests.get(f"{BASE_URL}/api/dashboard/stats", headers=auth_headers, timeout=20).json()
        s = sum(x["total"] for x in r["kategori_uygunluk_dagilim"])
        assert s == r["total_raporlar"]

    def test_uygun_plus_uygun_degil_plus_bakim_consistent(self, auth_headers):
        r = requests.get(f"{BASE_URL}/api/dashboard/stats", headers=auth_headers, timeout=20).json()
        total_uygun = sum(x["uygun"] for x in r["kategori_uygunluk_dagilim"])
        total_uygun_degil = sum(x["uygun_degil"] for x in r["kategori_uygunluk_dagilim"])
        total_bakim = sum(x["bakim"] for x in r["kategori_uygunluk_dagilim"])
        # uygun_count (uygunluk=='Uygun') = uygun + bakim  (bakim = uygun bucket ama süresi yaklaşan)
        # Bakım = "Uygun ama süresi yaklaşan" veya "diğer + süresi yaklaşan"
        # En temel bağıntı: total_uygun + total_uygun_degil + total_bakim == total_raporlar
        assert total_uygun + total_uygun_degil + total_bakim == r["total_raporlar"]


# ---------- Auth tests ----------

class TestDashboardAuth:
    def test_unauthenticated_returns_401_or_403(self):
        r = requests.get(f"{BASE_URL}/api/dashboard/stats", timeout=15)
        assert r.status_code in (401, 403)
