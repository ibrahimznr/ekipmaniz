# Iteration 24: verify iteration_23 open findings — firma isolation sentinel, cross-firm write 403, NCR durum/onem validation, admin user firma_adi
from _helpers import insert_legacy_nofirma_user
from _creds import TEST_ADMIN_EMAIL, TEST_ADMIN_PASSWORD, TEST_INSPECTOR_EMAIL, TEST_INSPECTOR_PASSWORD, TEST_NEW_USER_PASSWORD
import os
import uuid

import pytest
import requests
from pymongo import MongoClient

RUN = uuid.uuid4().hex[:8]
_DB = MongoClient(os.environ.get("MONGO_URL", "mongodb://localhost:27017"))[os.environ.get("DB_NAME", "test_database")]
PERMS = {k: True for k in ["mek_blok_view", "mek_pafta_view", "mek_imalat_view", "mek_ncr_view", "mek_ncr_create",
                           "mek_test_view", "mek_test_create", "mek_onay_view"]}
DORA_T = {"email": f"test_dora_{RUN}@example.com", "password": TEST_NEW_USER_PASSWORD}

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
ADMIN = {"email": TEST_ADMIN_EMAIL, "password": TEST_ADMIN_PASSWORD}
INSPECTOR = {"email": TEST_INSPECTOR_EMAIL, "password": TEST_INSPECTOR_PASSWORD}
# Test projeleri modül başında DB'ye eklenir, sonunda silinir (ortamdan bağımsız)
OTHER_PROJE = f"TEST_proje_other_{RUN}"  # firma: Test Firma
DORA_PROJE = f"TEST_proje_dora_{RUN}"  # firma: DORA YAPI
NOFIRMA = {"email": f"test_nofirma_{RUN}@example.com", "password": TEST_NEW_USER_PASSWORD}

STATE: dict = {}
CLEAN = {"users": [], "ncr": [], "test": [], "bloklar": []}


def _login(creds):
    s = requests.Session()
    r = s.post(f"{BASE_URL}/api/auth/login", json=creds)
    if r.status_code != 200:
        return None, r
    j = r.json()
    s.headers.update({"Authorization": f"Bearer {j['access_token']}"})
    return s, j


@pytest.fixture(scope="module")
def admin():
    s, _ = _login(ADMIN)
    if not s:
        pytest.skip("admin login failed")
    return s


@pytest.fixture(scope="module")
def insp():
    s, j = _login(INSPECTOR)
    if not s:
        pytest.skip("inspector login failed")
    assert j["user"]["firma_adi"] == "DORA YAPI"
    return s


@pytest.fixture(scope="module")
def dora():
    s, j = _login(DORA_T)
    if not s:
        pytest.skip(f"TEST dora login failed {j.status_code}")
    assert j["user"]["firma_adi"] == "DORA YAPI"
    return s


@pytest.fixture(scope="module", autouse=True)
def cleanup(admin):
    from datetime import datetime, timezone
    now = datetime.now(timezone.utc).isoformat()
    for pid, firma in ((OTHER_PROJE, "Test Firma"), (DORA_PROJE, "DORA YAPI")):
        _DB.projeler.insert_one({"id": pid, "proje_adi": f"{pid}", "firma_adi": firma, "proje_kodu": pid[-8:],
                                 "durum": "Aktif", "created_at": now})
    yield
    _DB.projeler.delete_many({"id": {"$in": [OTHER_PROJE, DORA_PROJE]}})
    for i in CLEAN["ncr"]:
        admin.delete(f"{BASE_URL}/api/mek-ncr/{i}")
    for i in CLEAN["test"]:
        admin.delete(f"{BASE_URL}/api/mek-test/kayitlar/{i}")
    for i in CLEAN["bloklar"]:
        admin.delete(f"{BASE_URL}/api/mek/bloklar/{i}")
    for i in CLEAN["users"]:
        _DB.users.delete_one({"id": i})  # API silmesi artık anonimleştirir; test kullanıcısı doğrudan kaldırılır


def _sablon(s):
    r = s.get(f"{BASE_URL}/api/mek-test/sablonlar")
    assert r.status_code == 200, r.text
    return r.json()[0]["id"]


# ---------- seed admin data in another firm's project ----------
def test_00_admin_seed_other_firm(admin):
    b = admin.post(f"{BASE_URL}/api/mek/bloklar", json={"proje_id": OTHER_PROJE, "blok_adi": f"TEST_B_{RUN}", "kat_sayisi": 2})
    assert b.status_code in (200, 201), b.text
    STATE["blok_id"] = b.json()["id"]
    CLEAN["bloklar"].append(STATE["blok_id"])
    r = admin.post(f"{BASE_URL}/api/mek-ncr", json={"proje_id": OTHER_PROJE, "baslik": f"TEST_NCR_{RUN}", "aciklama": "x",
                                                    "konum": {"blok_id": STATE["blok_id"]}})
    assert r.status_code == 200, r.text
    STATE["admin_ncr"] = r.json()["id"]
    CLEAN["ncr"].append(STATE["admin_ncr"])
    assert r.json()["firma_adi"] == "Test Firma"


# ---------- FIX-4: admin user create/update firma_adi ----------
def test_01_admin_create_user_no_firma(admin):
    # Admin API artık firmasız non-admin kullanıcı oluşturmuyor
    r = admin.post(f"{BASE_URL}/api/users", json={"username": f"test_nofirma_{RUN}", "email": NOFIRMA["email"],
                                                  "password": NOFIRMA["password"], "password_confirm": NOFIRMA["password"],
                                                  "role": "inspector", "firma_adi": ""})
    assert r.status_code == 400, r.text
    # Eski (legacy) firmasız kullanıcıyı doğrudan DB'ye ekle
    STATE["nofirma_id"] = insert_legacy_nofirma_user(_DB, NOFIRMA["email"], NOFIRMA["password"], f"test_nofirma_{RUN}")
    CLEAN["users"].append(STATE["nofirma_id"])
    u = _DB.users.find_one({"id": STATE["nofirma_id"]})
    assert not u.get("firma_adi")
    assert u["role"] == "inspector"
    pr = admin.put(f"{BASE_URL}/api/auth/admin/users/{STATE['nofirma_id']}/permissions", json={"permissions": PERMS})
    assert pr.status_code == 200, pr.text
    # dedicated DORA YAPI test user with create perms (real inspector account lacks mek_ncr_create)
    r = admin.post(f"{BASE_URL}/api/users", json={"username": f"test_dora_{RUN}", "email": DORA_T["email"],
                                                  "password": TEST_NEW_USER_PASSWORD, "password_confirm": TEST_NEW_USER_PASSWORD,
                                                  "role": "inspector", "firma_adi": "DORA YAPI"})
    assert r.status_code == 200, r.text
    CLEAN["users"].append(r.json()["id"])
    pr = admin.put(f"{BASE_URL}/api/auth/admin/users/{r.json()['id']}/permissions", json={"permissions": PERMS})
    assert pr.status_code == 200


def test_01b_admin_list_users_200(admin):
    r = admin.get(f"{BASE_URL}/api/users")
    assert r.status_code == 200, f"GET /api/users -> {r.status_code}: {r.text[:200]}"


def test_02_admin_create_and_update_user_with_firma(admin):
    email = f"test_firma_{RUN}@example.com"
    r = admin.post(f"{BASE_URL}/api/users", json={"username": f"test_firma_{RUN}", "email": email, "password": TEST_NEW_USER_PASSWORD,
                                                  "password_confirm": TEST_NEW_USER_PASSWORD, "role": "inspector", "firma_adi": "Test Firma"})
    assert r.status_code == 200, r.text
    uid = r.json()["id"]
    CLEAN["users"].append(uid)
    STATE["create_resp_firma"] = r.json().get("firma_adi")
    assert _DB.users.find_one({"id": uid})["firma_adi"] == "Test Firma"
    p = admin.put(f"{BASE_URL}/api/users/{uid}", json={"firma_adi": "DORA YAPI"})
    assert p.status_code == 200, p.text
    STATE["update_resp_firma"] = p.json().get("firma_adi")
    assert _DB.users.find_one({"id": uid})["firma_adi"] == "DORA YAPI"
    p = admin.put(f"{BASE_URL}/api/users/{uid}", json={"firma_adi": ""})
    assert p.status_code == 400, p.text  # inspector'ın firması boşaltılamaz
    assert _DB.users.find_one({"id": uid}).get("firma_adi") == "DORA YAPI"  # değişmedi
    print(f"create resp firma_adi={STATE['create_resp_firma']!r}, update resp firma_adi={STATE['update_resp_firma']!r}")


# ---------- FIX-1: no-firma non-admin sees nothing ----------
LIST_EPS = [
    ("/api/mek/bloklar", {}),
    ("/api/mek/paftalar", {}),
    ("/api/mek-imalat/kayitlar", {"proje_id": OTHER_PROJE}),
    ("/api/mek-ncr", {}),
    ("/api/mek-test/kayitlar", {}),
    ("/api/mek/onay-dosyalari", {}),
]


@pytest.mark.parametrize("ep,params", LIST_EPS)
def test_03_nofirma_user_lists_empty(admin, ep, params):
    s, j = _login(NOFIRMA)
    assert s, f"no-firma login failed: {j.status_code} {j.text}"
    assert not j["user"].get("firma_adi")
    r = s.get(f"{BASE_URL}{ep}", params=params)
    assert r.status_code in (200, 403), r.text
    if r.status_code == 200:
        assert r.json() == [], f"{ep} leaked {len(r.json())} rows"
    # admin sees data (where it exists)
    ra = admin.get(f"{BASE_URL}{ep}", params=params)
    assert ra.status_code == 200
    print(f"{ep}: nofirma={r.status_code}/{len(r.json()) if r.status_code==200 else '-'} admin={len(ra.json())}")


def test_04_nofirma_user_cannot_get_admin_ncr_or_write(admin):
    s, _ = _login(NOFIRMA)
    r = s.get(f"{BASE_URL}/api/mek-ncr/{STATE['admin_ncr']}")
    assert r.status_code in (403, 404)
    r = s.get(f"{BASE_URL}/api/mek/bloklar/{STATE['blok_id']}")
    assert r.status_code in (403, 404)
    w = s.post(f"{BASE_URL}/api/mek-ncr", json={"proje_id": OTHER_PROJE, "baslik": "TEST_x", "aciklama": "x",
                                                "konum": {"blok_id": "x"}})
    assert w.status_code == 403
    st = s.get(f"{BASE_URL}/api/mek-ncr/stats/summary")
    print("nofirma stats:", st.status_code, st.text[:200])


# ---------- FIX-2: cross-firm writes 403, own firm 200 ----------
def test_05_insp_cross_firm_ncr_403(dora):
    r = dora.post(f"{BASE_URL}/api/mek-ncr", json={"proje_id": OTHER_PROJE, "baslik": "TEST_attack", "aciklama": "x",
                                                   "konum": {"blok_id": STATE["blok_id"]}})
    assert r.status_code == 403, r.text


def test_06_insp_cross_firm_test_kayit_403(dora):
    sid = _sablon(dora)
    r = dora.post(f"{BASE_URL}/api/mek-test/kayitlar", json={"proje_id": OTHER_PROJE, "sablon_id": sid,
                                                             "konum": {"blok_id": STATE["blok_id"], "kat_kod": "1K"}})
    assert r.status_code == 403, r.text
    r = dora.post(f"{BASE_URL}/api/mek-test/kayitlar/bulk-floor", json={"proje_id": OTHER_PROJE, "sablon_id": sid,
                                                                        "blok_id": STATE["blok_id"], "kat_kod": "1K",
                                                                        "daire_nolari": ["1", "2"]})
    assert r.status_code == 403, r.text


def test_07_insp_nonexistent_project_403(dora):
    r = dora.post(f"{BASE_URL}/api/mek-ncr", json={"proje_id": f"TEST_FAKE_{RUN}", "baslik": "TEST_x", "aciklama": "x",
                                                   "konum": {"blok_id": "x"}})
    assert r.status_code == 403


def test_08_insp_own_firm_writes_200(dora):
    r = dora.post(f"{BASE_URL}/api/mek-ncr", json={"proje_id": DORA_PROJE, "baslik": f"TEST_own_{RUN}", "aciklama": "x",
                                                   "konum": {"blok_id": f"TEST_blk_{RUN}"}})
    assert r.status_code == 200, r.text
    STATE["own_ncr"] = r.json()["id"]
    CLEAN["ncr"].append(STATE["own_ncr"])
    assert r.json()["firma_adi"] == "DORA YAPI"
    sid = _sablon(dora)
    r = dora.post(f"{BASE_URL}/api/mek-test/kayitlar", json={"proje_id": DORA_PROJE, "sablon_id": sid,
                                                             "konum": {"blok_id": f"TEST_blk_{RUN}", "kat_kod": "1K"}})
    assert r.status_code == 200, r.text
    CLEAN["test"].append(r.json()["id"])
    r = dora.post(f"{BASE_URL}/api/mek-test/kayitlar/bulk-floor", json={"proje_id": DORA_PROJE, "sablon_id": sid,
                                                                        "blok_id": f"TEST_blk_{RUN}", "kat_kod": "1K",
                                                                        "daire_nolari": ["1", "2"]})
    assert r.status_code == 200, r.text
    assert r.json()["count"] == 2
    CLEAN["test"].extend(r.json()["ids"])
    lst = dora.get(f"{BASE_URL}/api/mek-ncr").json()
    assert all(x.get("firma_adi") == "DORA YAPI" for x in lst)
    assert STATE["admin_ncr"] not in [x["id"] for x in lst]


# ---------- FIX-3: NCR durum/onem validation ----------
def test_09_ncr_invalid_durum_onem_400(dora):
    nid = STATE["own_ncr"]
    r = dora.put(f"{BASE_URL}/api/mek-ncr/{nid}", json={"durum": "Keyfi"})
    assert r.status_code == 400, r.text
    assert "Geçersiz durum" in r.json()["detail"]
    r = dora.put(f"{BASE_URL}/api/mek-ncr/{nid}", json={"onem": "HiperKritik"})
    assert r.status_code == 400, r.text
    assert "Geçersiz" in r.json()["detail"]


def test_10_ncr_valid_durum_onem_200(dora):
    nid = STATE["own_ncr"]
    for o in ["Dusuk", "Orta", "Yuksek", "Kritik"]:
        r = dora.put(f"{BASE_URL}/api/mek-ncr/{nid}", json={"onem": o})
        assert r.status_code == 200, (o, r.text)
    for d in ["Duzeltiliyor", "KontrolBekliyor", "Kapandi", "Acik"]:
        r = dora.put(f"{BASE_URL}/api/mek-ncr/{nid}", json={"durum": d})
        assert r.status_code == 200, (d, r.text)
    g = dora.get(f"{BASE_URL}/api/mek-ncr/{nid}").json()
    assert g["durum"] == "Acik" and g["onem"] == "Kritik"


def test_11_insp_cannot_update_admin_ncr(dora):
    r = dora.put(f"{BASE_URL}/api/mek-ncr/{STATE['admin_ncr']}", json={"durum": "Kapandi"})
    assert r.status_code in (403, 404)


def test_12_real_inspector_cross_firm_blocked(insp):
    r = insp.post(f"{BASE_URL}/api/mek-ncr", json={"proje_id": OTHER_PROJE, "baslik": "TEST_attack", "aciklama": "x",
                                                   "konum": {"blok_id": "x"}})
    assert r.status_code == 403
    lst = insp.get(f"{BASE_URL}/api/mek-ncr")
    print("inspector list ncr:", lst.status_code, r.json().get("detail"))
