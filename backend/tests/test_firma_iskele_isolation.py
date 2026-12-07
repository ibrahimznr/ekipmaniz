"""
İskele bileşenleri + dashboard firma izolasyonu regresyon testleri (deny-by-default).

Kapsam:
- Firmasız non-admin: dashboard / iskele istatistik / filtre seçenekleri / stok detayında hiçbir veri görmez,
  kayıt oluşturamaz (403).
- Firmalı inspector: ?firma= ile başka firmanın verisine erişemez, başka firmanın kaydını silemez,
  kendi kaydını başka firmaya taşıyamaz, oluşturduğu kayıt her zaman kendi firmasına yazılır.
"""
import os
import uuid
from datetime import datetime, timezone

import pytest
import requests
from pymongo import MongoClient

from _helpers import insert_legacy_nofirma_user
from _creds import TEST_ADMIN_EMAIL, TEST_ADMIN_PASSWORD, TEST_NEW_USER_PASSWORD

BASE_URL = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")
API = f"{BASE_URL}/api"
_DB = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]

RUN = uuid.uuid4().hex[:8]
FIRMA_A = f"TEST_FIRMA_A_{RUN}"
FIRMA_B = f"TEST_FIRMA_B_{RUN}"
PROJE_A = f"TEST_proje_a_{RUN}"
PROJE_B = f"TEST_proje_b_{RUN}"
PERMS = {"iskele_view": True, "iskele_create": True, "rapor_view": True}

S: dict = {}


def _now():
    return datetime.now(timezone.utc).isoformat()


def _login(email, password):
    s = requests.Session()
    r = s.post(f"{API}/auth/login", json={"email": email, "password": password}, timeout=30)
    assert r.status_code == 200, r.text
    s.headers.update({"Authorization": f"Bearer {r.json()['access_token']}"})
    return s


def _bilesen(firma, proje, ad):
    doc = {"id": f"TEST_isk_{uuid.uuid4().hex[:8]}", "proje_id": proje, "proje_adi": proje, "bileşen_adi": ad,
           "malzeme_kodu": f"MK-{RUN}", "bileşen_adedi": 5, "firma_adi": firma, "uygunluk": "Uygun",
           "is_deleted": False, "created_at": _now(), "updated_at": _now()}
    _DB.iskele_bilesenleri.insert_one(dict(doc))
    return doc["id"]


@pytest.fixture(scope="module", autouse=True)
def setup():
    admin = _login(TEST_ADMIN_EMAIL, TEST_ADMIN_PASSWORD)
    for pid, firma in ((PROJE_A, FIRMA_A), (PROJE_B, FIRMA_B)):
        _DB.projeler.insert_one({"id": pid, "proje_adi": pid, "firma_adi": firma, "proje_kodu": pid[-8:],
                                 "durum": "Aktif", "created_at": _now()})
    S["isk_a"] = _bilesen(FIRMA_A, PROJE_A, f"TEST_A_{RUN}")
    S["isk_b"] = _bilesen(FIRMA_B, PROJE_B, f"TEST_B_{RUN}")
    S["users"] = []
    for key, firma in (("insp_a", FIRMA_A), ("nofirma", "")):
        email = f"test_{key}_{RUN}@example.com"
        if firma:
            r = admin.post(f"{API}/users", json={"username": f"test_{key}_{RUN}", "email": email,
                                                 "password": TEST_NEW_USER_PASSWORD,
                                                 "password_confirm": TEST_NEW_USER_PASSWORD,
                                                 "role": "inspector", "firma_adi": firma})
            assert r.status_code == 200, r.text
            uid = r.json()["id"]
        else:  # legacy firmasız kullanıcı
            uid = insert_legacy_nofirma_user(_DB, email, TEST_NEW_USER_PASSWORD, f"test_{key}_{RUN}")
        S["users"].append(uid)
        pr = admin.put(f"{API}/auth/admin/users/{uid}/permissions", json={"permissions": PERMS})
        assert pr.status_code == 200, pr.text
        S[key] = _login(email, TEST_NEW_USER_PASSWORD)
    yield
    _DB.iskele_bilesenleri.delete_many({"$or": [{"proje_id": {"$in": [PROJE_A, PROJE_B]}},
                                                {"malzeme_kodu": f"MK-{RUN}"}]})
    _DB.projeler.delete_many({"id": {"$in": [PROJE_A, PROJE_B]}})
    for uid in S["users"]:
        admin.delete(f"{API}/users/{uid}")


# ---------- firmasız non-admin: hiçbir şey görmez ----------
def test_nofirma_dashboard_stats_zero():
    r = S["nofirma"].get(f"{API}/dashboard/stats")
    assert r.status_code == 200, r.text
    assert r.json().get("total_raporlar", 0) == 0


def test_nofirma_iskele_filtered_stats_zero():
    r = S["nofirma"].get(f"{API}/iskele-bilesenleri/stats/filtered", params={"firma": FIRMA_B})
    assert r.status_code == 200, r.text
    assert r.json()["total_records"] == 0


def test_nofirma_filter_options_empty():
    r = S["nofirma"].get(f"{API}/iskele-bilesenleri/filter-options")
    assert r.status_code == 200, r.text
    assert r.json() == {"firmalar": [], "projeler": []}


def test_nofirma_stok_detay_empty():
    r = S["nofirma"].get(f"{API}/iskele-bilesenleri/stats/stok-detay")
    assert r.status_code == 200, r.text
    assert r.json() == []


def test_nofirma_cannot_create():
    r = S["nofirma"].post(f"{API}/iskele-bilesenleri", json={
        "proje_id": PROJE_B, "bileşen_adi": f"TEST_X_{RUN}", "malzeme_kodu": f"MK-{RUN}",
        "bileşen_adedi": 1, "firma_adi": FIRMA_B})
    assert r.status_code == 403, r.text


# ---------- firmalı inspector: başka firmaya erişemez ----------
def test_insp_filtered_stats_ignores_other_firma_param():
    r = S["insp_a"].get(f"{API}/iskele-bilesenleri/stats/filtered", params={"firma": FIRMA_B})
    assert r.status_code == 200, r.text
    names = [d["bileşen_adi"] for d in r.json()["bilesen_dagilim"]]
    assert f"TEST_B_{RUN}" not in names


def test_insp_filter_options_only_own_firma():
    r = S["insp_a"].get(f"{API}/iskele-bilesenleri/filter-options")
    assert r.status_code == 200, r.text
    assert r.json()["firmalar"] == [FIRMA_A]


def test_insp_stok_detay_only_own_firma():
    r = S["insp_a"].get(f"{API}/iskele-bilesenleri/stats/stok-detay")
    assert r.status_code == 200, r.text
    assert {row["firma_adi"] for row in r.json()} <= {FIRMA_A}


def test_insp_cannot_delete_other_firma():
    r = S["insp_a"].delete(f"{API}/iskele-bilesenleri/{S['isk_b']}")
    assert r.status_code == 404, r.text
    assert not _DB.iskele_bilesenleri.find_one({"id": S["isk_b"]}).get("is_deleted")


def test_insp_bulk_delete_skips_other_firma():
    r = S["insp_a"].post(f"{API}/iskele-bilesenleri/bulk-delete", json=[S["isk_b"]])
    assert r.status_code == 200, r.text
    assert r.json()["deleted_count"] == 0
    assert not _DB.iskele_bilesenleri.find_one({"id": S["isk_b"]}).get("is_deleted")


def test_insp_create_forces_own_firma():
    r = S["insp_a"].post(f"{API}/iskele-bilesenleri", json={
        "proje_id": PROJE_A, "bileşen_adi": f"TEST_C_{RUN}", "malzeme_kodu": f"MK-{RUN}",
        "bileşen_adedi": 1, "firma_adi": FIRMA_B})
    assert r.status_code == 200, r.text
    assert r.json()["firma_adi"] == FIRMA_A


def test_insp_update_cannot_move_to_other_firma():
    r = S["insp_a"].put(f"{API}/iskele-bilesenleri/{S['isk_a']}", json={
        "proje_id": PROJE_A, "bileşen_adi": f"TEST_A_{RUN}", "malzeme_kodu": f"MK-{RUN}",
        "bileşen_adedi": 5, "firma_adi": FIRMA_B})
    assert r.status_code == 200, r.text
    assert _DB.iskele_bilesenleri.find_one({"id": S["isk_a"]})["firma_adi"] == FIRMA_A
