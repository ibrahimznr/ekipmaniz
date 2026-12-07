"""
Admin kullanıcı formu: firma zorunluluğu, firma listesi (tek kaynak), denetim kaydı, şifre koruma.
"""
import os
import uuid

import pytest
import requests
from pymongo import MongoClient

from _creds import TEST_ADMIN_EMAIL, TEST_ADMIN_PASSWORD, TEST_NEW_USER_PASSWORD

API = os.environ["REACT_APP_BACKEND_URL"].rstrip("/") + "/api"
_DB = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
RUN = uuid.uuid4().hex[:8]
FIRMA = f"TEST Firma {RUN}"
FIRMA_2 = f"TEST Diğer {RUN}"
USERS: list = []
PROJE_IDS: list = []


def _login(email, password):
    s = requests.Session()
    r = s.post(f"{API}/auth/login", json={"email": email, "password": password}, timeout=30)
    assert r.status_code == 200, r.text
    s.headers.update({"Authorization": f"Bearer {r.json()['access_token']}"})
    return s


@pytest.fixture(scope="module")
def admin():
    s = _login(TEST_ADMIN_EMAIL, TEST_ADMIN_PASSWORD)
    yield s
    for uid in USERS:
        s.delete(f"{API}/users/{uid}")
    _DB.projeler.delete_many({"id": {"$in": PROJE_IDS}})
    _DB.denetim_kayitlari.delete_many({"hedef_id": {"$in": USERS}})


def _create(admin, key, role="inspector", firma=None, **extra):
    body = {"username": f"test_{key}_{RUN}", "email": f"test_{key}_{RUN}@example.com",
            "password": TEST_NEW_USER_PASSWORD, "password_confirm": TEST_NEW_USER_PASSWORD, "role": role, **extra}
    if firma is not None:
        body["firma_adi"] = firma
    r = admin.post(f"{API}/users", json=body)
    if r.status_code == 200:
        USERS.append(r.json()["id"])
    return r


# ---------- oluşturma ----------
@pytest.mark.parametrize("firma", [None, "", "   "])
def test_create_non_admin_without_firma_400(admin, firma):
    r = _create(admin, f"nofirma{len(str(firma))}", firma=firma)
    assert r.status_code == 400, r.text
    assert "Firma" in r.json()["detail"]


def test_create_platform_admin_without_firma_ok(admin):
    r = _create(admin, "padmin", role="admin", firma="")
    assert r.status_code == 200, r.text
    assert r.json()["firma_adi"] is None
    assert _DB.users.find_one({"id": r.json()["id"]}).get("firma_adi") is None


def test_create_trims_firma(admin):
    r = _create(admin, "trim", firma=f"   TEST   Firma   {RUN}  ")
    assert r.status_code == 200, r.text
    assert r.json()["firma_adi"] == FIRMA


def test_create_snaps_to_existing_spelling(admin):
    # Aynı firma farklı yazımla (küçük harf + Türkçe karakter farkı) girilirse mevcut yazım kullanılır
    r = _create(admin, "snap", firma=f"tEST fırma {RUN}")
    assert r.status_code == 200, r.text
    assert r.json()["firma_adi"] == FIRMA


def test_create_invalid_role_400(admin):
    r = _create(admin, "badrole", role="superuser", firma=FIRMA)
    assert r.status_code == 400, r.text


# ---------- güncelleme ----------
def test_update_firma_change_writes_audit(admin):
    r = _create(admin, "audit", firma=FIRMA)
    uid = r.json()["id"]
    p = admin.put(f"{API}/users/{uid}", json={"firma_adi": FIRMA_2})
    assert p.status_code == 200, p.text
    assert p.json()["firma_adi"] == FIRMA_2
    kayit = _DB.denetim_kayitlari.find_one({"tip": "kullanici_firma_degisti", "hedef_id": uid})
    assert kayit, "firma değişikliği denetim kaydına yazılmadı"
    assert kayit["eski_firma"] == FIRMA and kayit["yeni_firma"] == FIRMA_2
    assert kayit["yapan_email"] == TEST_ADMIN_EMAIL
    # API'den de okunabilir
    lst = admin.get(f"{API}/admin/denetim-kayitlari", params={"hedef_id": uid}).json()
    assert any(k["tip"] == "kullanici_firma_degisti" for k in lst)


def test_update_without_firma_change_no_audit(admin):
    r = _create(admin, "noaudit", firma=FIRMA)
    uid = r.json()["id"]
    p = admin.put(f"{API}/users/{uid}", json={"username": f"test_noaudit2_{RUN}", "firma_adi": FIRMA})
    assert p.status_code == 200, p.text
    assert not _DB.denetim_kayitlari.find_one({"tip": "kullanici_firma_degisti", "hedef_id": uid})


def test_update_cannot_clear_firma_of_non_admin(admin):
    r = _create(admin, "clear", firma=FIRMA)
    uid = r.json()["id"]
    p = admin.put(f"{API}/users/{uid}", json={"firma_adi": "  "})
    assert p.status_code == 400, p.text
    assert _DB.users.find_one({"id": uid})["firma_adi"] == FIRMA


def test_update_admin_to_inspector_requires_firma(admin):
    r = _create(admin, "demote", role="admin", firma="")
    uid = r.json()["id"]
    p = admin.put(f"{API}/users/{uid}", json={"role": "inspector"})
    assert p.status_code == 400, p.text
    assert _DB.users.find_one({"id": uid})["role"] == "admin"


def test_update_empty_password_keeps_password(admin):
    r = _create(admin, "pwd", firma=FIRMA)
    uid = r.json()["id"]
    before = _DB.users.find_one({"id": uid})["password"]
    p = admin.put(f"{API}/users/{uid}", json={"username": f"test_pwd2_{RUN}", "password": "", "password_confirm": "",
                                              "firma_adi": FIRMA})
    assert p.status_code == 200, p.text
    assert _DB.users.find_one({"id": uid})["password"] == before
    _login(f"test_pwd_{RUN}@example.com", TEST_NEW_USER_PASSWORD)  # eski şifreyle giriş hâlâ çalışır


# ---------- firma listesi ----------
def test_firmalar_lists_unique_and_reports_variants(admin):
    variants = [f"Varyant Yapı {RUN}", f"VARYANT YAPI {RUN}", f"varyant yapi {RUN}"]
    for i, ad in enumerate(variants):
        pid = f"TEST_pv_{i}_{RUN}"
        PROJE_IDS.append(pid)
        _DB.projeler.insert_one({"id": pid, "proje_adi": pid, "firma_adi": ad, "proje_kodu": pid[-8:], "durum": "Aktif"})
    r = admin.get(f"{API}/admin/firmalar")
    assert r.status_code == 200, r.text
    j = r.json()
    names = [f["ad"] for f in j["firmalar"]]
    assert sum(1 for n in names if RUN in n and "aryant" in n.lower()) == 1, names
    grp = next(g for g in j["farkli_yazimlar"] if RUN in g["anahtar"] and "varyant" in g["anahtar"])
    assert {y["ad"] for y in grp["yazimlar"]} == set(variants)


def test_firmalar_forbidden_for_non_admin(admin):
    _create(admin, "nonadm", firma=FIRMA)
    s = _login(f"test_nonadm_{RUN}@example.com", TEST_NEW_USER_PASSWORD)
    assert s.get(f"{API}/admin/firmalar").status_code == 403
    assert s.get(f"{API}/admin/denetim-kayitlari").status_code == 403
