# Mekanik Tesisat FAZ 1-4 backend regression + firma isolation + RBAC + smoke tests
from _helpers import insert_legacy_nofirma_user
from _creds import TEST_ADMIN_EMAIL, TEST_ADMIN_PASSWORD, TEST_INSPECTOR_EMAIL, TEST_INSPECTOR_PASSWORD, TEST_NEW_USER_PASSWORD
import io
import os
import uuid
from datetime import date, timedelta

import openpyxl
import pytest
import requests
from pymongo import MongoClient

_DB = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
ADMIN = {"email": TEST_ADMIN_EMAIL, "password": TEST_ADMIN_PASSWORD}
INSPECTOR = {"email": TEST_INSPECTOR_EMAIL, "password": TEST_INSPECTOR_PASSWORD}
RUN = uuid.uuid4().hex[:8]
PROJE = f"TEST_PROJE_{RUN}"  # geçici proje; mek oluşturma uçları projenin var olmasını şart koşuyor
PROJE_FIRMA = f"TEST PhaseReg Firma {RUN}"
TEST_PROJE_REAL = os.environ["TEST_SEED_PROJE_ID"]  # conftest seed

MINI_PDF = (b"%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n"
            b"3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 100 100]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n")
PNG_1PX = bytes.fromhex("89504e470d0a1a0a0000000d4948445200000001000000010806000000"
                        "1f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082")

STATE: dict = {}
CLEAN: dict = {"bloklar": [], "paftalar": [], "imalat": [], "ncr": [], "test": [], "onay": [], "is_kalemi": [], "users": []}


def _login(creds):
    s = requests.Session()
    r = s.post(f"{BASE_URL}/api/auth/login", json=creds)
    if r.status_code != 200:
        return None, None
    j = r.json()
    s.headers.update({"Authorization": f"Bearer {j['access_token']}"})
    return s, j["user"]


@pytest.fixture(scope="module")
def admin():
    s, _ = _login(ADMIN)
    if not s:
        pytest.skip("admin login failed")
    return s


@pytest.fixture(scope="module")
def insp():
    s, u = _login(INSPECTOR)
    if not s:
        pytest.skip("inspector login failed")
    assert u["firma_adi"] == "DORA YAPI"
    return s


@pytest.fixture(scope="module", autouse=True)
def cleanup(admin):
    _DB.projeler.insert_one({"id": PROJE, "proje_adi": f"TEST PhaseReg {RUN}", "firma_adi": PROJE_FIRMA,
                             "durum": "Aktif", "created_at": date.today().isoformat()})
    yield
    a = admin
    for i in CLEAN["bloklar"]:
        a.delete(f"{BASE_URL}/api/mek/bloklar/{i}")
    for i in CLEAN["paftalar"]:
        a.delete(f"{BASE_URL}/api/mek/paftalar/{i}")
    for x in a.get(f"{BASE_URL}/api/mek-imalat/kayitlar", params={"proje_id": PROJE}).json():
        CLEAN["imalat"].append(x["id"])  # includes 'test-auto' rows created by _after_test_save
    for i in CLEAN["imalat"]:
        a.delete(f"{BASE_URL}/api/mek-imalat/kayitlar/{i}")
    for i in CLEAN["is_kalemi"]:
        a.delete(f"{BASE_URL}/api/mek-imalat/is-kalemleri/{i}")
    for i in CLEAN["ncr"]:
        a.delete(f"{BASE_URL}/api/mek-ncr/{i}")
    for i in CLEAN["test"]:
        a.delete(f"{BASE_URL}/api/mek-test/kayitlar/{i}")
    for i in CLEAN["onay"]:
        a.delete(f"{BASE_URL}/api/mek/onay-dosyalari/{i}")
    tmap = {"raporlar": "rapor", "makineler": "makine", "iskele-bilesenleri": "iskele"}
    for t, i in CLEAN.get("smoke", []):
        a.delete(f"{BASE_URL}/api/{t}/{i}")
        a.delete(f"{BASE_URL}/api/admin/trash/permanent/{tmap[t]}/{i}")
    for i in CLEAN["users"]:
        _DB.users.delete_one({"id": i})  # API silmesi artık anonimleştirir; test kullanıcısı doğrudan kaldırılır
    _DB.projeler.delete_one({"id": PROJE})


# ---------------- Auth / 401 ----------------
class TestAuth:
    def test_no_token_401(self):
        for p in ["/api/mek/bloklar", "/api/mek/paftalar", "/api/mek/onay-dosyalari",
                  f"/api/mek-imalat/kayitlar?proje_id={PROJE}", "/api/mek-ncr", "/api/mek-test/kayitlar"]:
            r = requests.get(f"{BASE_URL}{p}")
            assert r.status_code in (401, 403), f"{p} -> {r.status_code}"


# ---------------- FAZ 1 Bloklar + Paftalar ----------------
class TestFaz1:
    def test_generate_floors(self, admin):
        r = admin.post(f"{BASE_URL}/api/mek/bloklar/generate-floors", params={"bodrum": 2, "zemin": True, "normal": 3, "kat_yuksekligi": 3})
        assert r.status_code == 200
        kodlar = [k["kod"] for k in r.json()["katlar"]]
        assert kodlar == ["2B", "1B", "Z", "1K", "2K", "3K"]
        assert r.json()["katlar"][0]["kot"] == -6.0
        STATE["katlar"] = r.json()["katlar"]

    def test_create_list_get_blok(self, admin):
        r = admin.post(f"{BASE_URL}/api/mek/bloklar", json={"proje_id": PROJE, "blok_adi": "TEST_A1", "blok_tipi": "A",
                                                             "katlar": STATE.get("katlar", [])})
        assert r.status_code == 201, r.text
        b = r.json()
        assert "_id" not in b and b["blok_adi"] == "TEST_A1" and len(b["katlar"]) == 6
        STATE["blok_id"] = b["id"]
        CLEAN["bloklar"].append(b["id"])
        lst = admin.get(f"{BASE_URL}/api/mek/bloklar", params={"proje_id": PROJE}).json()
        assert any(x["id"] == b["id"] for x in lst)
        g = admin.get(f"{BASE_URL}/api/mek/bloklar/{b['id']}")
        assert g.status_code == 200 and g.json()["blok_tipi"] == "A"

    def test_pafta_create_rev_download(self, admin):
        r = admin.post(f"{BASE_URL}/api/mek/paftalar", json={"proje_id": PROJE, "blok_idleri": [STATE["blok_id"]],
                                                              "disiplin": "sihhi", "pafta_adi": "TEST_Pafta", "pafta_no": "S-01"})
        assert r.status_code == 201, r.text
        pid = r.json()["id"]
        STATE["pafta_id"] = pid
        CLEAN["paftalar"].append(pid)
        bad = admin.post(f"{BASE_URL}/api/mek/paftalar", json={"proje_id": PROJE, "disiplin": "xx", "pafta_adi": "TEST_bad"})
        assert bad.status_code == 400
        r0 = admin.post(f"{BASE_URL}/api/mek/paftalar/{pid}/rev", files={"file": ("p0.pdf", MINI_PDF, "application/pdf")})
        assert r0.status_code == 200, r0.text
        assert r0.json()["rev"]["rev_no"] == "Rev-0"
        r1 = admin.post(f"{BASE_URL}/api/mek/paftalar/{pid}/rev", files={"file": ("p1.pdf", MINI_PDF, "application/pdf")})
        assert r1.status_code == 200 and r1.json()["rev"]["rev_no"] == "Rev-1"
        g = admin.get(f"{BASE_URL}/api/mek/paftalar/{pid}").json()
        assert g["gecerli_rev_no"] == "Rev-1" and len(g["revizyonlar"]) == 2
        lst = admin.get(f"{BASE_URL}/api/mek/paftalar", params={"blok_id": STATE["blok_id"]}).json()
        assert any(x["id"] == pid for x in lst)
        d = admin.get(f"{BASE_URL}/api/mek/paftalar/{pid}/rev/Rev-1/dosya")
        assert d.status_code == 200, d.text
        assert d.headers["content-type"].startswith("application/pdf") and d.content[:4] == b"%PDF"

    def test_pafta_rev_bad_ext(self, admin):
        r = admin.post(f"{BASE_URL}/api/mek/paftalar/{STATE['pafta_id']}/rev", files={"file": ("x.exe", b"MZ", "application/octet-stream")})
        assert r.status_code == 400


# ---------------- FAZ 2 İmalat ----------------
class TestFaz2:
    def test_is_kalemi_and_imalat_flow(self, admin):
        r = admin.post(f"{BASE_URL}/api/mek-imalat/is-kalemleri", json={"proje_id": PROJE, "ad": "TEST_Kolon", "grup": "Pis su"})
        assert r.status_code == 201, r.text
        kid = r.json()["id"]
        STATE["is_kalemi_id"] = kid
        CLEAN["is_kalemi"].append(kid)
        base = {"proje_id": PROJE, "blok_id": STATE["blok_id"], "kat_kod": "1K", "is_kalemi_id": kid}
        c = admin.post(f"{BASE_URL}/api/mek-imalat/kayitlar", json={**base, "durum": "Baslanmadi", "yuzde": 0})
        assert c.status_code == 200, c.text
        rid = c.json()["id"]
        STATE["imalat_id"] = rid
        CLEAN["imalat"].append(rid)
        u1 = admin.post(f"{BASE_URL}/api/mek-imalat/kayitlar", json={**base, "durum": "Devam", "yuzde": 50})
        assert u1.status_code == 200 and u1.json()["id"] == rid and u1.json()["durum"] == "Devam"
        u2 = admin.post(f"{BASE_URL}/api/mek-imalat/kayitlar", json={**base, "durum": "Tamamlandi", "yuzde": 100})
        assert u2.json()["durum"] == "Tamamlandi" and len(u2.json()["gecmis"]) == 3
        bad = admin.post(f"{BASE_URL}/api/mek-imalat/kayitlar", json={**base, "durum": "XX"})
        assert bad.status_code == 400
        bady = admin.post(f"{BASE_URL}/api/mek-imalat/kayitlar", json={**base, "durum": "Devam", "yuzde": 150})
        assert bady.status_code == 400
        # second kat at 50 -> avg 75
        c2 = admin.post(f"{BASE_URL}/api/mek-imalat/kayitlar", json={**base, "kat_kod": "2K", "durum": "Devam", "yuzde": 50})
        CLEAN["imalat"].append(c2.json()["id"])
        il = admin.get(f"{BASE_URL}/api/mek-imalat/ilerleme", params={"proje_id": PROJE})
        assert il.status_code == 200
        row = next(x for x in il.json() if x["blok_id"] == STATE["blok_id"])
        assert row["toplam_kayit"] == 2 and row["ort_yuzde"] == 75.0 and row["tamamlandi"] == 1 and row["devam"] == 1


# ---------------- FAZ 3 NCR + Test ----------------
class TestFaz3:
    def test_ncr_open_close(self, admin):
        r = admin.post(f"{BASE_URL}/api/mek-ncr", json={"proje_id": PROJE, "baslik": "TEST_NCR", "aciklama": "test",
                                                        "konum": {"blok_id": STATE["blok_id"], "kat_kod": "1K"}, "onem": "Yuksek"})
        assert r.status_code == 200, r.text
        n = r.json()
        assert n["durum"] == "Acik" and n["uygunsuzluk_no"].startswith("MEK-NCR-")
        STATE["ncr_id"] = n["id"]
        CLEAN["ncr"].append(n["id"])
        acik = admin.get(f"{BASE_URL}/api/mek-ncr", params={"proje_id": PROJE, "durum": "Acik"}).json()
        assert any(x["id"] == n["id"] for x in acik)
        u = admin.put(f"{BASE_URL}/api/mek-ncr/{n['id']}", json={"durum": "Kapandi", "kapanis_aciklamasi": "ok"})
        assert u.status_code == 200 and u.json()["durum"] == "Kapandi" and u.json()["kapanis_tarihi"]
        acik2 = admin.get(f"{BASE_URL}/api/mek-ncr", params={"proje_id": PROJE, "durum": "Acik"}).json()
        assert not any(x["id"] == n["id"] for x in acik2)
        pdf = admin.get(f"{BASE_URL}/api/mek-ncr/{n['id']}/pdf")
        assert pdf.status_code == 200 and pdf.content[:4] == b"%PDF"

    def test_ncr_invalid_durum_rejected(self, admin):
        u = admin.put(f"{BASE_URL}/api/mek-ncr/{STATE['ncr_id']}", json={"durum": "GARBAGE"})
        assert u.status_code in (400, 422), f"NCR accepts arbitrary durum: {u.status_code} {u.json().get('durum')}"

    def test_ncr_foto_upload(self, admin):
        r = admin.post(f"{BASE_URL}/api/mek-ncr/upload-foto", files={"file": ("f.png", PNG_1PX, "image/png")})
        assert r.status_code == 200, f"upload-foto {r.status_code}: {r.text[:200]}"
        g = admin.get(f"{BASE_URL}/api/mek-ncr/foto", params={"p": r.json()["storage_path"]})
        assert g.status_code == 200, f"uploaded NCR photo not retrievable: {g.status_code}"

    def test_test_sonuc_syncs_imalat_durum(self, admin):
        k = admin.post(f"{BASE_URL}/api/mek-imalat/is-kalemleri", json={"proje_id": PROJE, "ad": "Basınç testleri", "grup": "Test ve yalıtım"})
        assert k.status_code == 201
        CLEAN["is_kalemi"].append(k.json()["id"])
        sid = admin.get(f"{BASE_URL}/api/mek-test/sablonlar").json()[0]["id"]
        r = admin.post(f"{BASE_URL}/api/mek-test/kayitlar", json={"proje_id": PROJE, "sablon_id": sid,
                       "konum": {"blok_id": STATE["blok_id"], "kat_kod": "3K"}, "sonuc": "Uygun"})
        CLEAN["test"].append(r.json()["id"])
        rows = admin.get(f"{BASE_URL}/api/mek-imalat/kayitlar", params={"proje_id": PROJE, "kat_kod": "3K", "is_kalemi_id": k.json()["id"]}).json()
        assert len(rows) == 1
        CLEAN["imalat"].append(rows[0]["id"])
        assert rows[0]["durum"] == "KontrolEdildi", rows[0]["durum"]

    def test_test_kayit_pdf(self, admin):
        sab = admin.get(f"{BASE_URL}/api/mek-test/sablonlar")
        assert sab.status_code == 200 and len(sab.json()) > 0
        sid = sab.json()[0]["id"]
        r = admin.post(f"{BASE_URL}/api/mek-test/kayitlar", json={"proje_id": PROJE, "sablon_id": sid,
                       "konum": {"blok_id": STATE["blok_id"], "kat_kod": "1K", "daire_no": "1"},
                       "test_basinci": 10, "bekleme_sure_dk": 60, "sonuc": "Uygun", "aciklama": "TEST_tutanak"})
        assert r.status_code == 200, r.text
        tid = r.json()["id"]
        STATE["test_id"] = tid
        CLEAN["test"].append(tid)
        p = admin.get(f"{BASE_URL}/api/mek-test/kayitlar/{tid}/pdf")
        assert p.status_code == 200 and p.headers["content-type"].startswith("application/pdf") and p.content[:4] == b"%PDF"


# ---------------- FAZ 4 Malzeme Onayı + Belge ----------------
def _xlsx(rows):
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.append(["Sıra No", "Malzeme", "Firma", "Standart", "Belge No", "Geçerlilik", "Durum"])
    for r in rows:
        ws.append(r)
    b = io.BytesIO()
    wb.save(b)
    return b.getvalue()


XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


class TestFaz4:
    def test_onay_dosya_template_import(self, admin):
        r = admin.post(f"{BASE_URL}/api/mek/onay-dosyalari", json={"proje_id": PROJE, "dosya_adi": "TEST_Onay"})
        assert r.status_code == 201, r.text
        did = r.json()["id"]
        STATE["dosya_id"] = did
        CLEAN["onay"].append(did)
        t = admin.get(f"{BASE_URL}/api/mek/onay/excel/template")
        assert t.status_code == 200 and t.headers["content-type"].startswith(XLSX) and t.content[:2] == b"PK"
        pv = admin.post(f"{BASE_URL}/api/mek/onay-dosyalari/{did}/excel/preview", files={"file": ("t.xlsx", t.content, XLSX)})
        assert pv.status_code == 200 and len(pv.json()["items"]) == 2
        assert len(pv.json()["items"][0]["markalar"]) == 2
        im = admin.post(f"{BASE_URL}/api/mek/onay-dosyalari/{did}/excel/import", files={"file": ("t.xlsx", t.content, XLSX)})
        assert im.status_code == 200, im.text
        assert im.json()["eklenen"] >= 2 and isinstance(im.json()["uyarilar"], list)
        ex = admin.get(f"{BASE_URL}/api/mek/onay-dosyalari/{did}/excel/export")
        assert ex.status_code == 200 and ex.content[:2] == b"PK"
        wb = openpyxl.load_workbook(io.BytesIO(ex.content))
        assert wb.active.max_row >= 4

    def test_belge_statusu_and_kullanilacak(self, admin):
        did = STATE["dosya_id"]
        d25 = (date.today() + timedelta(days=25)).isoformat()
        data = _xlsx([[1, "TEST_Expired", "F1 — M1", "TS", "B1", "2025-12-05", "Onaylandı"],
                      [2, "TEST_Soon", "F2 — M2", "TS", "B2", d25, "Onaylandı"],
                      [3, "TEST_None", "F3 — M3", "TS", "B3", "2030-01-01", "Önerildi"]])
        im = admin.post(f"{BASE_URL}/api/mek/onay-dosyalari/{did}/excel/import", params={"replace": "true"},
                        files={"file": ("b.xlsx", data, XLSX)})
        assert im.status_code == 200 and im.json()["eklenen"] == 3
        rows = admin.get(f"{BASE_URL}/api/mek/onay/kullanilacak-markalar", params={"proje_id": PROJE}).json()
        assert len(rows) == 3
        by = {r["malzeme_cinsi"]: r for r in rows}
        exp = by["TEST_Expired"]["kullanilacak_marka"]
        assert exp["belge_statusu"] == "Süresi dolmuş" and exp["kalan_gun"] < 0
        soon = by["TEST_Soon"]["kullanilacak_marka"]
        assert soon["belge_statusu"] == "30 gün içinde"
        assert by["TEST_None"]["kullanilacak_marka"] is None and by["TEST_None"]["onayli_var_mi"] is False
        assert all(isinstance(r["yedekler"], list) for r in rows)
        oz = admin.get(f"{BASE_URL}/api/mek/onay/belge-ozet", params={"proje_id": PROJE}).json()
        assert oz == {"toplam_kalem": 3, "onayli_yok": 1, "belge_dolmus": 1, "belge_30_gun": 1, "belge_60_gun": 0, "belge_gecerli": 0}
        STATE["kalem_none"] = by["TEST_None"]["kalem_id"]

    def test_marka_durum_change(self, admin):
        kid = STATE["kalem_none"]
        r = admin.put(f"{BASE_URL}/api/mek/onay-kalemleri/{kid}/markalar/1/durum", params={"durum": "Onaylandı"})
        assert r.status_code == 200, r.text
        rows = admin.get(f"{BASE_URL}/api/mek/onay/kullanilacak-markalar", params={"dosya_id": STATE["dosya_id"]}).json()
        row = next(x for x in rows if x["kalem_id"] == kid)
        assert row["onayli_var_mi"] and row["kullanilacak_marka"]["belge_statusu"] == "Geçerli"
        bad = admin.put(f"{BASE_URL}/api/mek/onay-kalemleri/{kid}/markalar/1/durum", params={"durum": "xx"})
        assert bad.status_code == 400
        nf = admin.put(f"{BASE_URL}/api/mek/onay-kalemleri/{kid}/markalar/9/durum", params={"durum": "Onaylandı"})
        assert nf.status_code == 404

    def test_mahal_listesi_na(self, admin):
        pytest.skip("N/A: Mahal Listesi backend henüz uygulanmadı")


# ---------------- Firma izolasyonu (inspector DORA YAPI) ----------------
class TestIsolation:
    def test_inspector_cannot_see_admin_records(self, insp):
        checks = [
            (f"/api/mek/bloklar/{STATE['blok_id']}", "/api/mek/bloklar", None),
            (f"/api/mek/paftalar/{STATE['pafta_id']}", "/api/mek/paftalar", None),
            (f"/api/mek-ncr/{STATE['ncr_id']}", "/api/mek-ncr", None),
            (f"/api/mek-test/kayitlar/{STATE['test_id']}", "/api/mek-test/kayitlar", None),
            (f"/api/mek/onay-dosyalari/{STATE['dosya_id']}", "/api/mek/onay-dosyalari", None),
        ]
        for detail, lst, _ in checks:
            assert insp.get(f"{BASE_URL}{detail}").status_code == 404, detail
            ids = [x["id"] for x in insp.get(f"{BASE_URL}{lst}").json()]
            assert detail.rsplit("/", 1)[-1] not in ids, lst
        im = insp.get(f"{BASE_URL}/api/mek-imalat/kayitlar", params={"proje_id": PROJE}).json()
        assert im == []
        assert insp.get(f"{BASE_URL}/api/mek-imalat/ilerleme", params={"proje_id": PROJE}).json() == []
        assert insp.get(f"{BASE_URL}/api/mek/onay/kullanilacak-markalar", params={"proje_id": PROJE}).json() == []
        assert insp.get(f"{BASE_URL}/api/mek/onay/belge-ozet", params={"proje_id": PROJE}).json()["toplam_kalem"] == 0
        assert insp.get(f"{BASE_URL}/api/mek/paftalar/{STATE['pafta_id']}/rev/Rev-0/dosya").status_code == 404
        assert insp.get(f"{BASE_URL}/api/mek-test/kayitlar/{STATE['test_id']}/pdf").status_code == 404
        assert insp.get(f"{BASE_URL}/api/mek/onay-dosyalari/{STATE['dosya_id']}/excel/export").status_code == 404

    def test_inspector_cannot_write(self, insp):
        # yetki yok (403) ya da kayıt başka firmanın olduğu için görünmüyor (404); ikisinde de yazma olmaz
        assert insp.delete(f"{BASE_URL}/api/mek/bloklar/{STATE['blok_id']}").status_code in (403, 404)
        assert insp.put(f"{BASE_URL}/api/mek-ncr/{STATE['ncr_id']}", json={"durum": "Acik"}).status_code in (403, 404)
        # başka firmanın projesi: proje görünmediği için 404 (yetki kontrolünden önce) ya da 403
        assert insp.post(f"{BASE_URL}/api/mek/onay-dosyalari", json={"proje_id": PROJE, "dosya_adi": "TEST_x"}).status_code in (403, 404)

    def test_admin_sees_all(self, admin):
        ids = [x["id"] for x in admin.get(f"{BASE_URL}/api/mek/bloklar").json()]
        assert STATE["blok_id"] in ids


# ---------------- RBAC + firma-less user / firma-scoped writer ----------------
class TestRBAC:
    def test_user_without_firma_leak_and_onay_view_false(self, admin):
        email = f"test_nofirma_{RUN}@example.com"
        r = admin.post(f"{BASE_URL}/api/users", json={"username": f"TEST_nofirma_{RUN}", "email": email,
                                                       "password": TEST_NEW_USER_PASSWORD, "password_confirm": TEST_NEW_USER_PASSWORD, "role": "inspector"})
        assert r.status_code == 400, r.text  # firmasız non-admin API ile oluşturulamaz
        uid = insert_legacy_nofirma_user(_DB, email, TEST_NEW_USER_PASSWORD, f"TEST_nofirma_{RUN}")
        CLEAN["users"].append(uid)
        p = admin.put(f"{BASE_URL}/api/auth/admin/users/{uid}/permissions", json={"permissions": {"mek_onay_view": False}})
        assert p.status_code == 200
        s, u = _login({"email": email, "password": TEST_NEW_USER_PASSWORD})
        assert s
        assert s.get(f"{BASE_URL}/api/mek/onay-dosyalari").status_code == 403
        assert s.get(f"{BASE_URL}/api/mek/onay/belge-ozet").status_code == 403
        STATE["nofirma_blok_status"] = s.get(f"{BASE_URL}/api/mek/bloklar/{STATE['blok_id']}").status_code
        # Isolation: a non-admin user with no firma_adi should NOT see admin's records
        assert STATE["nofirma_blok_status"] == 404, "non-admin user with firma_adi=None sees ALL firms' data (scope=None)"

    def test_firma_scoped_writer_cross_tenant(self, admin):
        email = f"test_firma_{RUN}@example.com"
        firma = f"TEST_FIRMA_{RUN}"
        r = requests.post(f"{BASE_URL}/api/auth/register", json={"username": f"TEST_firma_{RUN}", "email": email,
                          "password": TEST_NEW_USER_PASSWORD, "password_confirm": TEST_NEW_USER_PASSWORD, "firma_adi": firma})
        assert r.status_code == 200, r.text
        pend = admin.get(f"{BASE_URL}/api/auth/admin/pending-users").json()
        pend = pend if isinstance(pend, list) else pend.get("users", [])
        uid = next(x["id"] for x in pend if x["email"] == email)
        CLEAN["users"].append(uid)
        assert admin.post(f"{BASE_URL}/api/auth/admin/pending-users/{uid}/approve").status_code == 200
        admin.put(f"{BASE_URL}/api/auth/admin/users/{uid}/permissions", json={"permissions": {
            "mek_imalat_create": True, "mek_test_create": True, "mek_ncr_create": True}})
        s, u = _login({"email": email, "password": TEST_NEW_USER_PASSWORD})
        assert s and u["firma_adi"] == firma
        errors = []
        # 1) imalat upsert with same key as admin's record must NOT modify admin's record
        before = admin.get(f"{BASE_URL}/api/mek-imalat/kayitlar", params={"proje_id": PROJE, "kat_kod": "1K"}).json()[0]
        w = s.post(f"{BASE_URL}/api/mek-imalat/kayitlar", json={"proje_id": PROJE, "blok_id": STATE["blok_id"], "kat_kod": "1K",
                   "is_kalemi_id": STATE["is_kalemi_id"], "durum": "Uygunsuz", "yuzde": 1})
        if w.status_code == 200 and w.json().get("id") not in (before["id"],):
            CLEAN["imalat"].append(w.json()["id"])
        after = admin.get(f"{BASE_URL}/api/mek-imalat/kayitlar", params={"proje_id": PROJE, "kat_kod": "1K"}).json()
        orig = next((x for x in after if x["id"] == before["id"]), None)
        if orig is None or orig["durum"] != before["durum"]:
            errors.append(f"imalat upsert cross-tenant overwrite: admin record durum {before['durum']} -> {orig and orig['durum']}")
        # 2) delete other firm's test kayit must be 404
        d = s.delete(f"{BASE_URL}/api/mek-test/kayitlar/{STATE['test_id']}")
        if d.status_code != 404:
            errors.append(f"DELETE other firm's mek-test kayit returned {d.status_code} (IDOR)")
            admin_view = admin.get(f"{BASE_URL}/api/mek-test/kayitlar/{STATE['test_id']}").status_code
            errors.append(f"admin GET after foreign delete: {admin_view}")
        # 3) creating NCR on another firm's project assigns it to that firm
        n = s.post(f"{BASE_URL}/api/mek-ncr", json={"proje_id": TEST_PROJE_REAL, "baslik": "TEST_xfirma", "aciklama": "x",
                   "konum": {"blok_id": STATE["blok_id"]}})
        if n.status_code == 200:
            CLEAN["ncr"].append(n.json()["id"])
            if n.json().get("firma_adi") != firma:
                errors.append(f"NCR created by {firma} user on foreign project stored with firma_adi={n.json().get('firma_adi')} (cross-tenant write, creator can't see it)")
        assert not errors, "; ".join(errors)


# ---------------- Soft delete / trash ----------------
class TestSoftDelete:
    def test_soft_delete_all(self, admin):
        a = admin
        b = a.post(f"{BASE_URL}/api/mek/bloklar", json={"proje_id": PROJE, "blok_adi": "TEST_DEL"}).json()["id"]
        assert a.delete(f"{BASE_URL}/api/mek/bloklar/{b}").status_code == 200
        assert a.get(f"{BASE_URL}/api/mek/bloklar/{b}").status_code == 404
        assert b not in [x["id"] for x in a.get(f"{BASE_URL}/api/mek/bloklar").json()]
        p = a.post(f"{BASE_URL}/api/mek/paftalar", json={"proje_id": PROJE, "disiplin": "diger", "pafta_adi": "TEST_DEL"}).json()["id"]
        assert a.delete(f"{BASE_URL}/api/mek/paftalar/{p}").status_code == 200
        assert a.get(f"{BASE_URL}/api/mek/paftalar/{p}").status_code == 404
        o = a.post(f"{BASE_URL}/api/mek/onay-dosyalari", json={"proje_id": PROJE, "dosya_adi": "TEST_DEL"}).json()["id"]
        assert a.delete(f"{BASE_URL}/api/mek/onay-dosyalari/{o}").status_code == 200
        assert a.get(f"{BASE_URL}/api/mek/onay-dosyalari/{o}").status_code == 404
        n = a.post(f"{BASE_URL}/api/mek-ncr", json={"proje_id": PROJE, "baslik": "TEST_DEL", "aciklama": "x", "konum": {"blok_id": "x"}}).json()["id"]
        assert a.delete(f"{BASE_URL}/api/mek-ncr/{n}").status_code == 200
        assert a.get(f"{BASE_URL}/api/mek-ncr/{n}").status_code == 404
        assert a.delete(f"{BASE_URL}/api/mek-ncr/{n}").status_code == 404
        tr = a.get(f"{BASE_URL}/api/admin/trash")
        assert tr.status_code == 200
        STATE["trash_has_mek"] = any("mek" in str(x.get("item_type", x.get("type", ""))) for x in (tr.json() if isinstance(tr.json(), list) else tr.json().get("items", [])))


# ---------------- Legacy smoke ----------------
class TestSmoke:
    def test_raporlar(self, admin):
        assert admin.get(f"{BASE_URL}/api/raporlar").status_code == 200
        r = admin.post(f"{BASE_URL}/api/raporlar", json={"proje_id": TEST_PROJE_REAL, "sehir": "İzmir", "ekipman_adi": "TEST_Ekipman",
                                                          "kategori": "Kaldırma", "firma": "Test Firma"})
        assert r.status_code == 200, r.text
        CLEAN.setdefault("smoke", []).append(("raporlar", r.json()["id"]))

    def test_makineler(self, admin):
        assert admin.get(f"{BASE_URL}/api/makineler").status_code == 200
        r = admin.post(f"{BASE_URL}/api/makineler", json={"proje_id": TEST_PROJE_REAL, "proje_adi": "Test Proje", "makine_turu": "TEST_Vinc",
                                                           "firma": "Test Firma", "plaka_seri_no": f"TEST-{RUN}"})
        assert r.status_code == 200, r.text
        CLEAN.setdefault("smoke", []).append(("makineler", r.json()["id"]))

    def test_iskele(self, admin):
        assert admin.get(f"{BASE_URL}/api/iskele-bilesenleri").status_code == 200
        r = admin.post(f"{BASE_URL}/api/iskele-bilesenleri", json={"proje_id": TEST_PROJE_REAL, "bileşen_adi": "TEST_Dikme",
                                                                    "malzeme_kodu": f"TEST-{RUN}", "bileşen_adedi": 2, "firma_adi": "Test Firma"})
        assert r.status_code in (200, 201), r.text
        CLEAN.setdefault("smoke", []).append(("iskele-bilesenleri", r.json()["id"]))
