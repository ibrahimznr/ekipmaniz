# Iteration 25: firma scope consolidation (services.permissions.firma_scope / apply_firma_scope) — deny-by-default,
# cross-firm 404, admin sees all, legacy routers (raporlar/makineler/iskele/cephe) strict, iter23/24 regressions.
from _helpers import insert_legacy_nofirma_user
from _creds import TEST_ADMIN_EMAIL, TEST_ADMIN_PASSWORD, TEST_INSPECTOR_EMAIL, TEST_INSPECTOR_PASSWORD, TEST_NEW_USER_PASSWORD
import os
import uuid
from datetime import datetime, timezone

import pytest
import requests
from pymongo import MongoClient
from dotenv import load_dotenv

load_dotenv("/app/backend/.env")
BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
_DB = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]

RUN = uuid.uuid4().hex[:8]
ADMIN = {"email": TEST_ADMIN_EMAIL, "password": TEST_ADMIN_PASSWORD}
INSPECTOR = {"email": TEST_INSPECTOR_EMAIL, "password": TEST_INSPECTOR_PASSWORD}
NOFIRMA = {"email": f"test_nofirma25_{RUN}@example.com", "password": TEST_NEW_USER_PASSWORD}
DORA_T = {"email": f"test_dora25_{RUN}@example.com", "password": TEST_NEW_USER_PASSWORD}
OTHER_FIRMA = f"TEST_OTHER_{RUN}"
DORA = "DORA YAPI"
ALL_VIEW = {k: True for k in [
    "rapor_view", "iskele_view", "cephe_view", "mek_blok_view", "mek_pafta_view", "mek_imalat_view",
    "mek_ncr_view", "mek_ncr_create", "mek_test_view", "mek_test_create", "mek_onay_view", "mek_mahal_view",
    "mek_sevkiyat_view"]}

S: dict = {}
API_CLEAN = []   # (url) admin DELETE
DB_CLEAN = []    # (collection, id)
USERS = []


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


@pytest.fixture(scope="module", autouse=True)
def cleanup(admin):
    yield
    for url in reversed(API_CLEAN):
        admin.delete(url)
    for col, i in DB_CLEAN:
        _DB[col].delete_one({"id": i})
    for i in USERS:
        _DB.users.delete_one({"id": i})  # API silmesi artık anonimleştirir; test kullanıcısı doğrudan kaldırılır
    # hard-remove soft-deleted test docs created via API (by id only)
    for col, i in S.get("api_docs", []):
        _DB[col].delete_one({"id": i})


def _now():
    return datetime.now(timezone.utc).isoformat()


def _ins(col, doc):
    doc.setdefault("id", f"TEST_{col}_{uuid.uuid4().hex[:8]}")
    doc.setdefault("is_deleted", False)
    doc.setdefault("created_at", _now())
    doc.setdefault("updated_at", _now())
    _DB[col].insert_one(dict(doc))
    DB_CLEAN.append((col, doc["id"]))
    return doc["id"]


# ---------- seed ----------
def test_00_seed(admin):
    S["api_docs"] = []
    for key, firma in (("p_other", OTHER_FIRMA), ("p_dora", DORA)):
        r = admin.post(f"{BASE_URL}/api/projeler", json={"proje_adi": f"TEST_P_{key}_{RUN}", "firma_adi": firma,
                                                         "proje_kodu": f"TEST{key}{RUN}"})
        assert r.status_code == 200, r.text
        S[key] = r.json()["id"]
        DB_CLEAN.append(("projeler", S[key]))
    po, pd = S["p_other"], S["p_dora"]
    # makineler (legacy `firma` field)
    for key, pid, firma in (("m_other", po, OTHER_FIRMA), ("m_dora", pd, DORA)):
        r = admin.post(f"{BASE_URL}/api/makineler", json={"proje_id": pid, "proje_adi": "x", "makine_turu": "TEST",
                                                          "firma": firma, "plaka_seri_no": f"TEST_{key}_{RUN}"})
        assert r.status_code == 200, r.text
        S[key] = r.json()["id"]
        S["api_docs"].append(("makineler", S[key]))
    # iskele
    for key, pid, firma in (("i_other", po, OTHER_FIRMA), ("i_dora", pd, DORA)):
        r = admin.post(f"{BASE_URL}/api/iskele-bilesenleri", json={"proje_id": pid, "bileşen_adi": "TEST_b",
                                                                   "malzeme_kodu": f"TEST_{key}_{RUN}",
                                                                   "bileşen_adedi": 1, "firma_adi": firma})
        assert r.status_code == 200, r.text
        S[key] = r.json()["id"]
        S["api_docs"].append(("iskele_bilesenleri", S[key]))
    # cephe
    for key, pid in (("c_other", po), ("c_dora", pd)):
        r = admin.post(f"{BASE_URL}/api/cephe-iskeleleri", json={"proje_id": pid, "proje_adi": f"TEST_{RUN}"})
        assert r.status_code == 200, r.text
        S[key] = r.json()["id"]
        S["api_docs"].append(("cephe_iskeleleri", S[key]))
    # NCR via API (firma derived from project)
    r = admin.post(f"{BASE_URL}/api/mek-ncr", json={"proje_id": po, "baslik": f"TEST_NCR_{RUN}", "aciklama": "x",
                                                    "konum": {"blok_id": "x"}})
    assert r.status_code == 200, r.text
    assert r.json()["firma_adi"] == OTHER_FIRMA
    S["ncr_other"] = r.json()["id"]
    S["api_docs"].append(("mek_uygunsuzluklar", S["ncr_other"]))
    # raporlar + mek collections directly (other firm)
    S["r_other"] = _ins("raporlar", {"rapor_no": f"TEST_{RUN}", "proje_id": po, "proje_adi": "x", "sehir": "x",
                                     "sehir_kodu": "01", "ekipman_adi": "TEST", "kategori": "TEST", "firma": OTHER_FIRMA,
                                     "created_by": "x", "created_by_username": "x"})
    S["r_dora"] = _ins("raporlar", {"rapor_no": f"TEST_D_{RUN}", "proje_id": pd, "proje_adi": "x", "sehir": "x",
                                    "sehir_kodu": "01", "ekipman_adi": "TEST", "kategori": "TEST", "firma": DORA,
                                    "created_by": "x", "created_by_username": "x"})
    base = {"proje_id": po, "firma_adi": OTHER_FIRMA}
    S["blok_other"] = _ins("mek_bloklar", {**base, "blok_adi": f"TEST_B_{RUN}", "katlar": []})
    S["pafta_other"] = _ins("mek_paftalar", {**base, "pafta_no": f"TEST_{RUN}", "pafta_adi": "TEST", "revizyonlar": []})
    S["imalat_other"] = _ins("mek_imalat_kayitlari", {**base, "blok_id": S["blok_other"], "tarih": "2026-12-01"})
    S["test_other"] = _ins("mek_testler", {**base, "konum": {}})
    S["onay_other"] = _ins("mek_onay_dosyalari", {**base, "dosya_adi": f"TEST_{RUN}"})
    S["mahal_other"] = _ins("mek_mahal_maddeleri", {**base, "daire_tipi": "TEST"})
    S["sev_other"] = _ins("mek_sevkiyatlar", {**base, "tarih": "2026-12-01"})
    S["cihaz_other"] = _ins("mek_cihazlar", {**base, "cihaz_adi": f"TEST_{RUN}"})


def test_01_create_users(admin):
    for creds, firma, key in ((NOFIRMA, "", "nofirma_id"), (DORA_T, DORA, "dora_id")):
        if firma:
            r = admin.post(f"{BASE_URL}/api/users", json={"username": creds["email"].split("@")[0], "email": creds["email"],
                                                          "password": creds["password"], "password_confirm": creds["password"],
                                                          "role": "inspector", "firma_adi": firma})
            assert r.status_code == 200, r.text
            S[key] = r.json()["id"]
        else:  # firmasız kullanıcı artık API ile oluşturulamıyor → legacy veri olarak DB'ye
            S[key] = insert_legacy_nofirma_user(_DB, creds["email"], creds["password"])
        USERS.append(S[key])
        pr = admin.put(f"{BASE_URL}/api/auth/admin/users/{S[key]}/permissions", json={"permissions": ALL_VIEW})
        assert pr.status_code == 200, pr.text
    assert not _DB.users.find_one({"id": S["nofirma_id"]}).get("firma_adi")
    assert _DB.users.find_one({"id": S["dora_id"]})["firma_adi"] == DORA


def _eps():
    po = S["p_other"]
    return [
        ("/api/raporlar", {}),
        ("/api/makineler", {}),
        ("/api/iskele-bilesenleri", {}),
        ("/api/cephe-iskeleleri", {}),
        ("/api/mek/bloklar", {}),
        ("/api/mek/paftalar", {}),
        ("/api/mek-imalat/kayitlar", {"proje_id": po}),
        ("/api/mek-ncr", {}),
        ("/api/mek-test/kayitlar", {}),
        ("/api/mek/onay-dosyalari", {}),
        ("/api/mek/mahal-maddeleri", {"proje_id": po}),
        ("/api/mek/sevkiyatlar", {}),
        ("/api/mek/cihazlar", {}),
    ]


# ---------- Scenario 1+2: no-firma → []; admin → populated ----------
def test_02_nofirma_lists_empty_admin_full(admin):
    s, j = _login(NOFIRMA)
    assert s, j.text
    assert not j["user"].get("firma_adi")
    fails = []
    for ep, params in _eps():
        r = s.get(f"{BASE_URL}{ep}", params=params)
        ra = admin.get(f"{BASE_URL}{ep}", params=params)
        n = len(r.json()) if r.status_code == 200 and isinstance(r.json(), list) else r.status_code
        na = len(ra.json()) if ra.status_code == 200 and isinstance(ra.json(), list) else ra.status_code
        print(f"{ep:32s} nofirma={n} admin={na}")
        if r.status_code != 200 or r.json() != []:
            fails.append(f"nofirma {ep} -> {r.status_code} {n}")
        if ra.status_code != 200 or not isinstance(ra.json(), list) or len(ra.json()) == 0:
            fails.append(f"admin {ep} -> {ra.status_code} {na}")
    assert not fails, fails


def test_03_nofirma_raporlar_firma_param_bypass():
    s, _ = _login(NOFIRMA)
    r = s.get(f"{BASE_URL}/api/raporlar", params={"firma": OTHER_FIRMA})
    assert r.status_code == 200
    assert r.json() == [], f"?firma= bypass leaked {len(r.json())} raporlar"


def test_04_nofirma_raporlar_arama_bypass():
    s, _ = _login(NOFIRMA)
    r = s.get(f"{BASE_URL}/api/raporlar", params={"arama": f"TEST_{RUN}"})
    assert r.status_code == 200
    assert r.json() == [], f"arama leaked {len(r.json())}"


def test_05_dora_raporlar_firma_param_bypass():
    s, _ = _login(DORA_T)
    r = s.get(f"{BASE_URL}/api/raporlar", params={"firma": OTHER_FIRMA})
    assert r.status_code == 200
    assert all(x["firma"] == DORA for x in r.json())


def test_06_nofirma_detail_404(admin):
    s, _ = _login(NOFIRMA)
    for url in (f"/api/raporlar/{S['r_other']}", f"/api/makineler/{S['m_other']}",
                f"/api/iskele-bilesenleri/{S['i_other']}", f"/api/cephe-iskeleleri/{S['c_other']}",
                f"/api/mek/bloklar/{S['blok_other']}", f"/api/mek-ncr/{S['ncr_other']}"):
        r = s.get(f"{BASE_URL}{url}")
        assert r.status_code in (403, 404), f"{url} -> {r.status_code}"


# ---------- Scenario 3: DORA inspector → other-firm detail 404 ----------
@pytest.mark.parametrize("path,key", [("/api/mek/bloklar/", "blok_other"), ("/api/mek/paftalar/", "pafta_other"),
                                      ("/api/mek-ncr/", "ncr_other"), ("/api/mek/sevkiyatlar/", "sev_other"),
                                      ("/api/mek/cihazlar/", "cihaz_other"), ("/api/makineler/", "m_other"),
                                      ("/api/raporlar/", "r_other"), ("/api/iskele-bilesenleri/", "i_other"),
                                      ("/api/cephe-iskeleleri/", "c_other")])
def test_07_inspector_cross_firm_detail_404(admin, path, key):
    s, j = _login(INSPECTOR)
    if not s:  # real inspector creds invalid in this env -> equivalent TEST DORA YAPI inspector
        s, j = _login(DORA_T)
    assert s and j["user"]["firma_adi"] == DORA
    r = s.get(f"{BASE_URL}{path}{S[key]}")
    assert r.status_code == 404, f"{path} -> {r.status_code} {r.text[:120]}"
    ra = admin.get(f"{BASE_URL}{path}{S[key]}")
    assert ra.status_code == 200, f"admin {path} -> {ra.status_code}"


# ---------- Scenario 5: legacy `firma` field exact match ----------
def test_08_dora_sees_own_legacy_records():
    s, _ = _login(DORA_T)
    mk = s.get(f"{BASE_URL}/api/makineler").json()
    ids = [m["id"] for m in mk]
    assert S["m_dora"] in ids and S["m_other"] not in ids
    assert all(m["firma"] == DORA for m in mk)
    assert s.get(f"{BASE_URL}/api/makineler/{S['m_dora']}").status_code == 200
    rp = s.get(f"{BASE_URL}/api/raporlar").json()
    rids = [x["id"] for x in rp]
    assert S["r_dora"] in rids and S["r_other"] not in rids
    assert s.get(f"{BASE_URL}/api/raporlar/{S['r_dora']}").status_code == 200
    isk = [x["id"] for x in s.get(f"{BASE_URL}/api/iskele-bilesenleri").json()]
    assert S["i_dora"] in isk and S["i_other"] not in isk
    ce = [x["id"] for x in s.get(f"{BASE_URL}/api/cephe-iskeleleri").json()]
    assert S["c_dora"] in ce and S["c_other"] not in ce


def test_09_real_inspector_sees_own_makine():
    s, j = _login(INSPECTOR)
    if not s:
        pytest.skip(f"{TEST_INSPECTOR_EMAIL} login failed: {j.status_code} {j.text[:80]}")
    ids = [m["id"] for m in s.get(f"{BASE_URL}/api/makineler").json()]
    assert S["m_dora"] in ids and S["m_other"] not in ids


def test_10_legacy_case_mismatch_documented(admin):
    # TODO-scenario: 'dora yapi ' (case/trim mismatch) is NOT visible today — documents current strict behaviour
    r = admin.post(f"{BASE_URL}/api/makineler", json={"proje_id": S["p_dora"], "proje_adi": "x", "makine_turu": "TEST",
                                                      "firma": "dora yapi ", "plaka_seri_no": f"TEST_case_{RUN}"})
    assert r.status_code == 200
    mid = r.json()["id"]
    S["api_docs"].append(("makineler", mid))
    s, _ = _login(DORA_T)
    ids = [m["id"] for m in s.get(f"{BASE_URL}/api/makineler").json()]
    print("case-mismatch makine visible to DORA:", mid in ids)
    admin.delete(f"{BASE_URL}/api/makineler/{mid}")


# ---------- Scenario 4: iter23/24 regressions ----------
def test_11_admin_get_users_200(admin):
    r = admin.get(f"{BASE_URL}/api/users")
    assert r.status_code == 200
    assert isinstance(r.json(), list)


def test_12_admin_user_firma_persist(admin):
    email = f"test_f25_{RUN}@example.com"
    r = admin.post(f"{BASE_URL}/api/users", json={"username": f"test_f25_{RUN}", "email": email, "password": TEST_NEW_USER_PASSWORD,
                                                  "password_confirm": TEST_NEW_USER_PASSWORD, "role": "inspector",
                                                  "firma_adi": OTHER_FIRMA})
    assert r.status_code == 200, r.text
    uid = r.json()["id"]
    USERS.append(uid)
    assert _DB.users.find_one({"id": uid})["firma_adi"] == OTHER_FIRMA
    p = admin.put(f"{BASE_URL}/api/users/{uid}", json={"firma_adi": DORA})
    assert p.status_code == 200
    assert _DB.users.find_one({"id": uid})["firma_adi"] == DORA


def test_13_ncr_cross_firm_write_403():
    s, _ = _login(DORA_T)
    r = s.post(f"{BASE_URL}/api/mek-ncr", json={"proje_id": S["p_other"], "baslik": "TEST_attack", "aciklama": "x",
                                                "konum": {"blok_id": "x"}})
    assert r.status_code == 403, r.text
    n = _login(NOFIRMA)[0].post(f"{BASE_URL}/api/mek-ncr", json={"proje_id": S["p_other"], "baslik": "TEST_x",
                                                                 "aciklama": "x", "konum": {"blok_id": "x"}})
    assert n.status_code == 403
    u = s.put(f"{BASE_URL}/api/mek-ncr/{S['ncr_other']}", json={"durum": "Kapandi"})
    assert u.status_code in (403, 404)


def test_14_ncr_durum_validation_400():
    s, _ = _login(DORA_T)
    r = s.post(f"{BASE_URL}/api/mek-ncr", json={"proje_id": S["p_dora"], "baslik": f"TEST_own_{RUN}", "aciklama": "x",
                                                "konum": {"blok_id": "x"}})
    assert r.status_code == 200, r.text
    nid = r.json()["id"]
    S["api_docs"].append(("mek_uygunsuzluklar", nid))
    assert r.json()["firma_adi"] == DORA
    assert s.put(f"{BASE_URL}/api/mek-ncr/{nid}", json={"durum": "Keyfi"}).status_code == 400
    assert s.put(f"{BASE_URL}/api/mek-ncr/{nid}", json={"onem": "HiperKritik"}).status_code == 400
    assert s.put(f"{BASE_URL}/api/mek-ncr/{nid}", json={"durum": "Kapandi"}).status_code == 200
    lst = s.get(f"{BASE_URL}/api/mek-ncr").json()
    assert nid in [x["id"] for x in lst] and S["ncr_other"] not in [x["id"] for x in lst]


# ---------- Extra: remaining fail-open paths outside the consolidated helper ----------
def test_15_dora_cannot_update_other_firm_makine():
    s, _ = _login(DORA_T)
    r = s.put(f"{BASE_URL}/api/makineler/{S['m_other']}", json={"aciklama": "TEST_cross_write"})
    after = _DB.makineler.find_one({"id": S["m_other"]}, {"_id": 0, "aciklama": 1})
    assert r.status_code in (403, 404), f"cross-firm makine PUT -> {r.status_code}, aciklama={after}"


def test_16_nofirma_cannot_update_or_delete_rapor():
    s, _ = _login(NOFIRMA)
    r = s.put(f"{BASE_URL}/api/raporlar/{S['r_other']}", json={"aciklama": "TEST_cross_write"})
    assert r.status_code in (403, 404), f"nofirma rapor PUT -> {r.status_code}"


def test_17_nofirma_cannot_delete_rapor():
    s, _ = _login(NOFIRMA)
    r = s.delete(f"{BASE_URL}/api/raporlar/{S['r_other']}")
    deleted = _DB.raporlar.find_one({"id": S["r_other"]}).get("is_deleted")
    if r.status_code == 200:
        _DB.raporlar.update_one({"id": S["r_other"]}, {"$set": {"is_deleted": False}})
    assert r.status_code in (403, 404), f"nofirma rapor DELETE -> {r.status_code} is_deleted={deleted}"


def test_18_nofirma_dashboard_stats_zero():
    s, _ = _login(NOFIRMA)
    r = s.get(f"{BASE_URL}/api/dashboard/stats")
    assert r.status_code == 200, r.text[:200]
    j = r.json()
    print("dashboard stats nofirma:", {k: v for k, v in j.items() if not isinstance(v, (list, dict))})
    assert j.get("total_raporlar", 0) == 0, f"dashboard leaks total_raporlar={j.get('total_raporlar')}"


def test_19_nofirma_makineler_excel_export_empty():
    s, _ = _login(NOFIRMA)
    r = s.get(f"{BASE_URL}/api/makineler/excel/export")
    assert r.status_code == 200
    from openpyxl import load_workbook
    import io
    ws = load_workbook(io.BytesIO(r.content)).active
    vals = [str(c.value) for row in ws.iter_rows() for c in row if c.value]
    assert not any(f"TEST_m_other_{RUN}" in v for v in vals), "makineler excel export leaks other firm rows"
