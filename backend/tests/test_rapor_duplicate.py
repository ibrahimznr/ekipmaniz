"""Tests for POST /api/raporlar/{rapor_id}/duplicate endpoint."""
from _creds import TEST_ADMIN_EMAIL, TEST_ADMIN_PASSWORD, TEST_NEW_USER_PASSWORD
import os
import io
import time
import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "").rstrip("/")
if not BASE_URL:
    # Fallback: read frontend .env
    with open("/app/frontend/.env") as f:
        for line in f:
            if line.startswith("REACT_APP_BACKEND_URL="):
                BASE_URL = line.split("=", 1)[1].strip().rstrip("/")

API = f"{BASE_URL}/api"

ADMIN_EMAIL = TEST_ADMIN_EMAIL
ADMIN_PASSWORD = TEST_ADMIN_PASSWORD


# --- Helpers / fixtures ---
def _login(email, password):
    r = requests.post(f"{API}/auth/login", json={"email": email, "password": password}, timeout=30)
    assert r.status_code == 200, f"Login failed: {r.status_code} {r.text}"
    return r.json()["access_token"]


@pytest.fixture(scope="module")
def admin_token():
    return _login(ADMIN_EMAIL, ADMIN_PASSWORD)


@pytest.fixture(scope="module")
def admin_headers(admin_token):
    return {"Authorization": f"Bearer {admin_token}"}


# --- Cleanup list -----------------------------------------------------------
CREATED_RAPOR_IDS = set()


@pytest.fixture(scope="module", autouse=True)
def _cleanup(admin_headers):
    yield
    for rid in list(CREATED_RAPOR_IDS):
        try:
            requests.delete(f"{API}/raporlar/{rid}", headers=admin_headers, timeout=15)
        except Exception:
            pass


def _get_or_create_source_rapor(admin_headers):
    """Return an existing rapor (with medya) or create a fresh one to duplicate."""
    r = requests.get(f"{API}/raporlar?limit=50", headers=admin_headers, timeout=30)
    assert r.status_code == 200
    raporlar = r.json()
    # Prefer a rapor that has media
    for rapor in raporlar:
        rid = rapor["id"]
        # check media
        m = requests.get(f"{API}/dosyalar/{rid}", headers=admin_headers, timeout=15)
        if m.status_code == 200 and len(m.json()) > 0:
            return rapor, m.json()
    # None have media — create one and upload a file
    # Need a project id
    pr = requests.get(f"{API}/projeler", headers=admin_headers, timeout=15)
    assert pr.status_code == 200
    projeler = pr.json()
    assert projeler, "No projects present"
    proje = projeler[0]
    payload = {
        "proje_id": proje["id"],
        "sehir": proje.get("sehir") or "İstanbul",
        "ekipman_adi": "TEST_DUP Ekipman",
        "kategori": "Forklift",
        "alt_kategori": "Elektrikli Forklift",
        "firma": proje.get("firma_adi") or "TEST",
        "lokasyon": "TEST Loc",
        "marka_model": "TEST MM",
        "seri_no": "TESTSN123",
        "periyot": "Yıllık",
        "gecerlilik_tarihi": "2030-01-01",
        "aciklama": "TEST duplicate source",
        "uygunluk": "Uygun",
    }
    cr = requests.post(f"{API}/raporlar", json=payload, headers=admin_headers, timeout=30)
    assert cr.status_code == 200, f"Create rapor failed: {cr.status_code} {cr.text}"
    rapor = cr.json()
    CREATED_RAPOR_IDS.add(rapor["id"])
    # Upload a small PNG
    png = (
        b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
        b"\x08\x02\x00\x00\x00\x90wS\xde\x00\x00\x00\x0cIDATx\x9cc\xf8\xcf\xc0\x00\x00\x00\x03\x00\x01"
        b"[\x8b\x9dJ\x00\x00\x00\x00IEND\xaeB`\x82"
    )
    files = {"file": ("test.png", io.BytesIO(png), "image/png")}
    up = requests.post(f"{API}/upload/{rapor['id']}", files=files, headers=admin_headers, timeout=30)
    assert up.status_code in (200, 201), f"Upload failed: {up.status_code} {up.text}"
    m = requests.get(f"{API}/dosyalar/{rapor['id']}", headers=admin_headers, timeout=15)
    assert m.status_code == 200 and len(m.json()) > 0
    return rapor, m.json()


# ---------- Tests -----------------------------------------------------------

class TestDuplicateRaporCore:
    def test_duplicate_admin_success(self, admin_headers):
        source, source_medya = _get_or_create_source_rapor(admin_headers)
        r = requests.post(f"{API}/raporlar/{source['id']}/duplicate", headers=admin_headers, timeout=60)
        assert r.status_code == 200, f"{r.status_code} {r.text}"
        new_rapor = r.json()
        CREATED_RAPOR_IDS.add(new_rapor["id"])

        # different id and rapor_no
        assert new_rapor["id"] != source["id"]
        assert new_rapor["rapor_no"] != source["rapor_no"]

        # fields aynen kopyalanmış
        for k in [
            "proje_id", "sehir", "ekipman_adi", "kategori", "alt_kategori",
            "firma", "lokasyon", "marka_model", "seri_no", "periyot",
            "gecerlilik_tarihi", "aciklama", "uygunluk",
        ]:
            assert new_rapor.get(k) == source.get(k), f"mismatch on {k}"

        # durum aktif + created_by aktif kullanıcı
        assert new_rapor.get("durum") == "Aktif"

        # rapor_no şehir prefixi ile başlıyor (sehir_kodu)
        sehir_kodu = source.get("sehir_kodu")
        if sehir_kodu:
            assert sehir_kodu in new_rapor["rapor_no"]

        # GET ile persist kontrol
        g = requests.get(f"{API}/raporlar/{new_rapor['id']}", headers=admin_headers, timeout=15)
        assert g.status_code == 200
        assert g.json()["rapor_no"] == new_rapor["rapor_no"]

    def test_duplicate_media_physically_copied(self, admin_headers):
        source, source_medya = _get_or_create_source_rapor(admin_headers)
        r = requests.post(f"{API}/raporlar/{source['id']}/duplicate", headers=admin_headers, timeout=60)
        assert r.status_code == 200
        new_rapor = r.json()
        CREATED_RAPOR_IDS.add(new_rapor["id"])

        # Medyaları getir
        nm = requests.get(f"{API}/dosyalar/{new_rapor['id']}", headers=admin_headers, timeout=15)
        assert nm.status_code == 200
        new_medya = nm.json()
        assert len(new_medya) == len(source_medya), (
            f"medya sayısı eşleşmiyor: source={len(source_medya)}, new={len(new_medya)}"
        )

        # id ve dosya_yolu farklı olmalı
        source_ids = {m["id"] for m in source_medya}
        source_paths = {m.get("dosya_yolu") for m in source_medya}
        for nm_item in new_medya:
            assert nm_item["id"] not in source_ids, "medya id aynı olamaz"
            assert nm_item.get("dosya_yolu") not in source_paths, "fiziksel yol aynı olamaz"
            assert nm_item.get("rapor_id") == new_rapor["id"]

    def test_original_delete_does_not_break_copy_media(self, admin_headers):
        """Orijinal raporu silelim, kopya medyaları hala erişilebilir olmalı."""
        # Fresh source
        source, source_medya = _get_or_create_source_rapor(admin_headers)
        # Duplicate first
        r = requests.post(f"{API}/raporlar/{source['id']}/duplicate", headers=admin_headers, timeout=60)
        assert r.status_code == 200
        new_rapor = r.json()
        new_id = new_rapor["id"]
        CREATED_RAPOR_IDS.add(new_id)

        # Kopya medya listesi
        nm = requests.get(f"{API}/dosyalar/{new_id}", headers=admin_headers, timeout=15)
        assert nm.status_code == 200
        new_medya = nm.json()
        assert len(new_medya) > 0

        # Sadece source medyalardan biri source_paths içinde olmalı
        # Şimdi orijinali sil
        del_r = requests.delete(f"{API}/raporlar/{source['id']}", headers=admin_headers, timeout=30)
        assert del_r.status_code == 200
        CREATED_RAPOR_IDS.discard(source["id"])

        # Kopya raporu ve medyaları hala var
        g = requests.get(f"{API}/raporlar/{new_id}", headers=admin_headers, timeout=15)
        assert g.status_code == 200
        nm2 = requests.get(f"{API}/dosyalar/{new_id}", headers=admin_headers, timeout=15)
        assert nm2.status_code == 200
        assert len(nm2.json()) == len(new_medya)

        # Fiziksel erişim: uploads static URL
        # dosya_yolu son parça filename
        for m in nm2.json():
            path = m.get("dosya_yolu") or ""
            fname = os.path.basename(path.replace("\\", "/"))
            if fname:
                url = f"{API}/uploads/{fname}"
                resp = requests.get(url, timeout=15)
                # 200 veya 302 kabul; ancak kesinlikle 404 olmamalı
                assert resp.status_code != 404, f"kopya medya dosyası bulunamadı: {url}"

    def test_duplicate_rapor_without_media(self, admin_headers):
        # Boş medyalı bir rapor oluştur ve duplicate et
        pr = requests.get(f"{API}/projeler", headers=admin_headers, timeout=15)
        proje = pr.json()[0]
        payload = {
            "proje_id": proje["id"],
            "sehir": proje.get("sehir") or "İstanbul",
            "ekipman_adi": "TEST_DUP nomedya",
            "kategori": "Forklift",
            "alt_kategori": "Elektrikli Forklift",
            "firma": proje.get("firma_adi") or "TEST",
            "lokasyon": "L",
            "marka_model": "M",
            "seri_no": "S",
            "periyot": "Yıllık",
            "gecerlilik_tarihi": "2030-01-01",
            "aciklama": "no media source",
            "uygunluk": "Uygun",
        }
        cr = requests.post(f"{API}/raporlar", json=payload, headers=admin_headers, timeout=30)
        assert cr.status_code == 200
        source = cr.json()
        CREATED_RAPOR_IDS.add(source["id"])

        r = requests.post(f"{API}/raporlar/{source['id']}/duplicate", headers=admin_headers, timeout=30)
        assert r.status_code == 200
        new_rapor = r.json()
        CREATED_RAPOR_IDS.add(new_rapor["id"])
        assert new_rapor["id"] != source["id"]

        nm = requests.get(f"{API}/dosyalar/{new_rapor['id']}", headers=admin_headers, timeout=15)
        assert nm.status_code == 200
        assert nm.json() == []

    def test_duplicate_nonexistent_returns_404(self, admin_headers):
        r = requests.post(f"{API}/raporlar/nonexistent-id-xyz/duplicate", headers=admin_headers, timeout=15)
        assert r.status_code == 404


class TestDuplicateRaporAuth:
    def test_unauthenticated_401(self):
        r = requests.post(f"{API}/raporlar/any-id/duplicate", timeout=15)
        assert r.status_code in (401, 403)

    def test_viewer_gets_403(self, admin_headers):
        """Create a viewer user directly in DB, then try to duplicate."""
        import asyncio
        import uuid
        import sys
        sys.path.insert(0, "/app/backend")
        from database import db
        from routers.auth import get_password_hash  # noqa

        uname = f"TEST_viewer_{uuid.uuid4().hex[:6]}"
        email = f"{uname}@example.com"
        pwd = TEST_NEW_USER_PASSWORD

        async def _seed():
            doc = {
                "id": str(uuid.uuid4()),
                "username": uname,
                "email": email,
                "password": get_password_hash(pwd),
                "role": "viewer",
                "firma_adi": None,
                "email_verified": True,
                "created_at": "2026-01-01T00:00:00+00:00",
            }
            await db.users.insert_one(doc)
            return doc["id"]

        try:
            uid = asyncio.get_event_loop().run_until_complete(_seed())
        except RuntimeError:
            uid = asyncio.new_event_loop().run_until_complete(_seed())

        try:
            tok_r = requests.post(f"{API}/auth/login", json={"email": email, "password": pwd}, timeout=15)
            if tok_r.status_code != 200:
                pytest.skip(f"viewer login başarısız: {tok_r.status_code} {tok_r.text}")
            vh = {"Authorization": f"Bearer {tok_r.json()['access_token']}"}

            rr = requests.get(f"{API}/raporlar?limit=1", headers=admin_headers, timeout=15)
            raporlar = rr.json()
            if not raporlar:
                pytest.skip("No raporlar exist to test viewer 403")
            rid = raporlar[0]["id"]
            d = requests.post(f"{API}/raporlar/{rid}/duplicate", headers=vh, timeout=15)
            assert d.status_code == 403
        finally:
            async def _rm():
                await db.users.delete_one({"id": uid})
            try:
                asyncio.new_event_loop().run_until_complete(_rm())
            except Exception:
                pass
