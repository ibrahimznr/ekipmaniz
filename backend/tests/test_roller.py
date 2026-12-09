"""
Admin tarafından yönetilen kullanıcı rolleri (routers/roller.py, services/roller.py):
- yalnız platform admin; ad tekilliği; izin temizliği (yazabilir → görüntüleyebilir)
- iç kod türetme (yazma izni varsa inspector, yoksa viewer)
- rol atanınca izinlerin kullanıcıya kopyalanması, rol düzenlenince yayılması
- kullanıcısı olan rolün başka role taşınarak silinmesi; varsayılan rol korunması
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
FIRMA = f"TEST Rol Firma {RUN}"
USERS: list = []
ROLLER: list = []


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
    _DB.users.delete_many({"id": {"$in": USERS}})
    _DB.roller.delete_many({"id": {"$in": ROLLER}})
    _DB.denetim_kayitlari.delete_many({"hedef_id": {"$in": USERS + ROLLER}})
    # Testler varsayılanı değiştirdiyse sistem rolüne geri al
    if not _DB.roller.find_one({"varsayilan": True}):
        _DB.roller.update_one({"id": "viewer"}, {"$set": {"varsayilan": True}})


def _rol(admin, ad, izinler, **extra):
    r = admin.post(f"{API}/roller", json={"ad": f"{ad} {RUN}", "permissions": izinler, **extra})
    if r.status_code == 200:
        ROLLER.append(r.json()["id"])
    return r


def _kullanici(admin, key, **body):
    r = admin.post(f"{API}/users", json={
        "username": f"test_rol_{key}_{RUN}", "email": f"test_rol_{key}_{RUN}@example.com",
        "password": TEST_NEW_USER_PASSWORD, "password_confirm": TEST_NEW_USER_PASSWORD,
        "firma_adi": FIRMA, **body})
    if r.status_code == 200:
        USERS.append(r.json()["id"])
    return r


def test_liste_sistem_rolleri_ve_gruplar(admin):
    r = admin.get(f"{API}/roller")
    assert r.status_code == 200, r.text
    d = r.json()
    ids = {x["id"] for x in d["roller"]}
    assert {"inspector", "viewer"} <= ids
    assert any(g["view"] == "rapor_view" and g["create"] == "rapor_create" for g in d["izin_gruplari"])
    assert sum(1 for x in d["roller"] if x.get("varsayilan")) == 1


def test_anonim_401_ve_admin_disi_403(admin):
    assert requests.get(f"{API}/roller", timeout=30).status_code in (401, 403)
    r = _kullanici(admin, "goruntu", rol_id="viewer")
    assert r.status_code == 200, r.text
    s = _login(f"test_rol_goruntu_{RUN}@example.com", TEST_NEW_USER_PASSWORD)
    assert s.get(f"{API}/roller").status_code == 403
    assert s.post(f"{API}/roller", json={"ad": "x" + RUN, "permissions": {}}).status_code == 403


def test_olustur_izin_temizligi_ve_ad_tekilligi(admin):
    r = _rol(admin, "Makine Mühendisi", {"rapor_create": True, "bilinmeyen": True})
    assert r.status_code == 200, r.text
    p = r.json()["permissions"]
    assert p["rapor_create"] is True and p["rapor_view"] is True  # yazabilir → görüntüleyebilir
    assert "bilinmeyen" not in p
    assert p["metraj_view"] is False
    # Aynı ad (büyük/küçük harf farkı) reddedilir
    r2 = admin.post(f"{API}/roller", json={"ad": f"makine mühendisi {RUN}".upper(), "permissions": {}})
    assert r2.status_code == 400
    # Platform Yöneticisi adı ayrılmış
    assert admin.post(f"{API}/roller", json={"ad": "Platform Yöneticisi", "permissions": {}}).status_code == 400


def test_atama_ic_kod_ve_izin_kopyalama(admin):
    yaz = _rol(admin, "Mekanik Saha Mühendisi", {"mek_ncr_create": True}).json()
    oku = _rol(admin, "Periyodik Kontrol Elektronik Yetkilisi", {"rapor_view": True}).json()
    u1 = _kullanici(admin, "yaz", rol_id=yaz["id"]).json()
    u2 = _kullanici(admin, "oku", rol_id=oku["id"]).json()
    assert u1["role"] == "inspector" and u1["rol_id"] == yaz["id"] and u1["rol_adi"] == yaz["ad"]
    assert u2["role"] == "viewer" and u2["rol_adi"] == oku["ad"]
    db_u1 = _DB.users.find_one({"id": u1["id"]})
    assert db_u1["permissions"]["mek_ncr_create"] is True and db_u1["permissions"]["rapor_create"] is False
    # Liste ve giriş yanıtı rol adını taşır
    lst = {u["id"]: u for u in admin.get(f"{API}/users").json()}
    assert lst[u1["id"]]["rol_adi"] == yaz["ad"]
    r = requests.post(f"{API}/auth/login", json={"email": f"test_rol_oku_{RUN}@example.com",
                                                 "password": TEST_NEW_USER_PASSWORD}, timeout=30)
    assert r.json()["user"]["rol_adi"] == oku["ad"]


def test_gecersiz_rol_400(admin):
    assert _kullanici(admin, "yok", rol_id="olmayan-rol").status_code == 400


def test_duzenleme_kullanicilara_yayilir(admin):
    rol = _rol(admin, "Yayılım", {"rapor_view": True}).json()
    u = _kullanici(admin, "yayilim", rol_id=rol["id"]).json()
    assert u["role"] == "viewer"
    r = admin.put(f"{API}/roller/{rol['id']}", json={"ad": rol["ad"], "permissions": {"metraj_create": True}})
    assert r.status_code == 200, r.text
    assert r.json()["etkilenen_kullanici"] == 1
    db_u = _DB.users.find_one({"id": u["id"]})
    assert db_u["role"] == "inspector"
    assert db_u["permissions"]["metraj_create"] is True and db_u["permissions"]["rapor_view"] is False


def test_ayni_rol_tekrar_secilince_ozel_izin_korunur(admin):
    rol = _rol(admin, "Özel İzin", {"rapor_view": True}).json()
    u = _kullanici(admin, "ozel", rol_id=rol["id"]).json()
    admin.put(f"{API}/auth/admin/users/{u['id']}/permissions", json={"permissions": {"gdraft_view": True}})
    r = admin.put(f"{API}/users/{u['id']}", json={"rol_id": rol["id"], "firma_adi": FIRMA})
    assert r.status_code == 200, r.text
    assert _DB.users.find_one({"id": u["id"]})["permissions"]["gdraft_view"] is True


def test_kullanicinin_rolu_degisir_ve_admin_yapilir(admin):
    a = _rol(admin, "Rol A", {"rapor_view": True}).json()
    b = _rol(admin, "Rol B", {"iskele_create": True}).json()
    u = _kullanici(admin, "degis", rol_id=a["id"]).json()
    r = admin.put(f"{API}/users/{u['id']}", json={"rol_id": b["id"]})
    assert r.status_code == 200, r.text
    assert r.json()["role"] == "inspector" and r.json()["rol_id"] == b["id"]
    r = admin.put(f"{API}/users/{u['id']}", json={"role": "admin"})
    assert r.status_code == 200, r.text
    assert r.json()["role"] == "admin" and r.json()["rol_adi"] == "Platform Yöneticisi"
    assert _DB.users.find_one({"id": u["id"]}).get("rol_id") is None


def test_silme_tasima_gerektirir(admin):
    eski = _rol(admin, "Silinecek", {"rapor_view": True}).json()
    hedef = _rol(admin, "Hedef", {"cephe_create": True}).json()
    u = _kullanici(admin, "tasima", rol_id=eski["id"]).json()
    r = admin.delete(f"{API}/roller/{eski['id']}")
    assert r.status_code == 409
    assert r.json()["detail"]["code"] == "ROL_KULLANIMDA" and r.json()["detail"]["kullanici_sayisi"] == 1
    r = admin.delete(f"{API}/roller/{eski['id']}", params={"hedef_rol_id": hedef["id"]})
    assert r.status_code == 200, r.text
    assert r.json()["tasinan_kullanici"] == 1
    db_u = _DB.users.find_one({"id": u["id"]})
    assert db_u["rol_id"] == hedef["id"] and db_u["role"] == "inspector"
    assert db_u["permissions"]["cephe_create"] is True
    assert not _DB.roller.find_one({"id": eski["id"]})


def test_kullanicisiz_rol_dogrudan_silinir(admin):
    rol = _rol(admin, "Boş", {}).json()
    assert admin.delete(f"{API}/roller/{rol['id']}").status_code == 200
    assert admin.delete(f"{API}/roller/{rol['id']}").status_code == 404


def test_varsayilan_rol_korunur_ve_devredilir(admin):
    r = _rol(admin, "Yeni Varsayılan", {"rapor_view": True}, varsayilan=True)
    assert r.status_code == 200, r.text
    yeni = r.json()
    roller = admin.get(f"{API}/roller").json()["roller"]
    assert [x["id"] for x in roller if x.get("varsayilan")] == [yeni["id"]]
    # Varsayılan rol silinemez, varsayılanlığı doğrudan kaldırılamaz
    assert admin.delete(f"{API}/roller/{yeni['id']}").status_code == 400
    assert admin.put(f"{API}/roller/{yeni['id']}", json={"ad": yeni["ad"], "permissions": {}, "varsayilan": False}).status_code == 400
    # Başka bir role devret (sistem rolünü API ile düzenlemek gerçek kullanıcıların izinlerini yenilerdi)
    ikinci = _rol(admin, "İkinci Varsayılan", {"rapor_view": True}).json()
    r = admin.put(f"{API}/roller/{ikinci['id']}", json={"ad": ikinci["ad"], "permissions": {}, "varsayilan": True})
    assert r.status_code == 200, r.text
    assert admin.delete(f"{API}/roller/{yeni['id']}").status_code == 200
    # Sistem varsayılanını doğrudan geri yükle
    _DB.roller.update_many({}, {"$set": {"varsayilan": False}})
    _DB.roller.update_one({"id": "viewer"}, {"$set": {"varsayilan": True}})
