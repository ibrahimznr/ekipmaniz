"""Firma izolasyonu — ortak matris testi.

Kurulum (modül fixture'ı, tamamı bu test tarafından oluşturulur ve sonda silinir):
  - İki firma: A ve B; her birine bir proje (projeler.firma_adi).
  - Kullanıcılar: A müfettişi, B müfettişi, firması boş müfettiş (legacy), platform admin (TEST_ADMIN_*).
    Test kullanıcılarının şifreleri çalışma anında rastgele üretilir, hiçbir yere yazılmaz.
  - A firmasına ait kayıtlar: A kullanıcısı ile API üzerinden oluşturulur (rapor, makine, iskele, cephe,
    operatör, metraj, G-Draft, mek blok/pafta/iş kalemi/imalat/onay/NCR/test/şablon/mahal/cihaz,
    yangın tüpü, raf, mekanik tesisat, QR, duyuru). API ile kolay oluşturulamayan sevkiyat/numune,
    rapor medyası (yerel uploads/ dosyası) ve mek foto kaydı doğrudan veritabanına eklenir.

Her firma verili uç nokta için:
  - B kullanıcısı A'nın kaydını listeleyemez, okuyamaz, güncelleyemez, silemez, dosyasını indiremez.
  - Firması boş kullanıcı boş liste / 403 / 404 alır.
  - Platform admin A'nın kaydını görür.
  - Giriş yapmamış istemci 401 alır (public QR/rapor doğrulama uçları hariç).
Yazma/silme denemelerinden sonra A kayıtlarının veritabanında değişmediği ayrıca doğrulanır.
"""
from __future__ import annotations

import json
import os
import secrets
import uuid
from datetime import datetime, timezone
from pathlib import Path

import pytest
import requests
from pymongo import MongoClient

from _creds import TEST_ADMIN_EMAIL as ADMIN_EMAIL, TEST_ADMIN_PASSWORD as ADMIN_PASSWORD
from _helpers import _pwd

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "http://localhost:8001").rstrip("/")
API = f"{BASE_URL}/api"
RUN = uuid.uuid4().hex[:8]
FIRMA_A = f"TEST_IZO_A_{RUN}"
FIRMA_B = f"TEST_IZO_B_{RUN}"
UPLOAD_DIR = Path(__file__).resolve().parents[2] / "uploads"
DENY = (403, 404)
# 1x1 PNG
PNG = bytes.fromhex(
    "89504e470d0a1a0a0000000d4948445200000001000000010806000000"
    "1f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082"
)

_db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]


def _now():
    return datetime.now(timezone.utc).isoformat()


def _all_permissions():
    from services.permissions import PERMISSION_KEYS
    return {k: True for k in PERMISSION_KEYS}


def _insert_user(email, firma):
    pw = secrets.token_urlsafe(18)
    uid = str(uuid.uuid4())
    _db.users.insert_one({
        "id": uid, "username": email.split("@")[0], "email": email, "password": _pwd.hash(pw),
        "role": "inspector", "firma_adi": firma, "email_verified": True, "is_approved": True,
        "permissions": _all_permissions(), "created_at": _now(),
    })
    return uid, pw


def _login(email, pw):
    r = requests.post(f"{API}/auth/login", json={"email": email, "password": pw}, timeout=30)
    assert r.status_code == 200, f"login {email}: {r.status_code} {r.text[:200]}"
    s = requests.Session()
    s.headers["Authorization"] = f"Bearer {r.json()['access_token']}"
    return s


def _ok(r, what):
    assert r.status_code in (200, 201), f"{what}: {r.status_code} {r.text[:300]}"
    return r.json()


def _collect_ids(obj, out=None):
    out = set() if out is None else out
    if isinstance(obj, dict):
        for k, v in obj.items():
            if k in ("id", "qr_id") and isinstance(v, str):
                out.add(v)
            _collect_ids(v, out)
    elif isinstance(obj, list):
        for v in obj:
            _collect_ids(v, out)
    return out


# ───────────────────────────── Kurulum ─────────────────────────────

@pytest.fixture(scope="module")
def env():
    created_users, created_projects, files = [], [], []
    ctx = {}

    for firma, key in ((FIRMA_A, "A"), (FIRMA_B, "B")):
        pid = str(uuid.uuid4())
        _db.projeler.insert_one({"id": pid, "proje_adi": f"TEST_IZO_proje_{key}_{RUN}", "firma_adi": firma,
                                 "durum": "Aktif", "created_at": _now()})
        created_projects.append(pid)
        ctx[f"proje{key}"] = pid

    users = {}
    for key, firma in (("A", FIRMA_A), ("B", FIRMA_B), ("N", None)):
        email = f"test-izo-{key.lower()}-{RUN}@example.com"
        uid, pw = _insert_user(email, firma)
        created_users.append(uid)
        users[key] = _login(email, pw)
    users["admin"] = _login(ADMIN_EMAIL, ADMIN_PASSWORD)
    users["anon"] = requests.Session()
    a = users["A"]
    pA = ctx["projeA"]

    # ---- A firmasının kayıtları (A kullanıcısı ile API) ----
    ctx["rapor"] = _ok(a.post(f"{API}/raporlar", json={
        "proje_id": pA, "sehir": "Adana", "ekipman_adi": f"izo-ekipman-{RUN}", "kategori": "Test",
        "firma": "BASKA FIRMA (yok sayılmalı)"}), "rapor")["id"]
    ctx["makine"] = _ok(a.post(f"{API}/makineler", json={
        "proje_id": pA, "proje_adi": "x", "makine_turu": "Vinç", "firma": "BASKA", "plaka_seri_no": f"IZO-{RUN}"}),
        "makine")["id"]
    ctx["iskele"] = _ok(a.post(f"{API}/iskele-bilesenleri", json={
        "proje_id": pA, "bileşen_adi": "Dikme", "malzeme_kodu": f"IZO-{RUN}", "bileşen_adedi": 1,
        "firma_adi": "BASKA"}), "iskele")["id"]
    ctx["cephe"] = _ok(a.post(f"{API}/cephe-iskeleleri", json={"proje_id": pA, "proje_adi": "x"}), "cephe")["id"]
    ctx["operator"] = _ok(a.post(f"{API}/operatorler", json={
        "proje_id": pA, "proje_adi": "x", "ad_soyad": "İzo Operatör", "telefon": "0", "belge_no": f"IZO-{RUN}",
        "son_gecerlilik": "2030-01-01"}), "operator")["id"]
    ctx["metraj"] = _ok(a.post(f"{API}/metraj/listeler", json={"proje_id": pA, "baslik": "izo", "sistem": "Isıtma"}),
                        "metraj")["id"]
    ctx["metraj_kalem"] = _ok(a.post(f"{API}/metraj/listeler/{ctx['metraj']}/kalemler", json={
        "kalemler": [{"malzeme": "izo boru", "cap": "1 1/4\"", "proje_miktari": 3}]}), "metraj kalem")["eklenen"][0]["id"]
    ctx["gdraft"] = _ok(a.post(f"{API}/gdraft", json={"rapor_id": ctx["rapor"], "proje_adi": "izo"}), "gdraft")["id"]
    ctx["blok"] = _ok(a.post(f"{API}/mek/bloklar", json={"proje_id": pA, "blok_adi": "A Blok"}), "blok")["id"]
    ctx["pafta"] = _ok(a.post(f"{API}/mek/paftalar", json={
        "proje_id": pA, "disiplin": "sihhi", "pafta_adi": "izo"}), "pafta")["id"]
    ctx["is_kalemi"] = _ok(a.post(f"{API}/mek-imalat/is-kalemleri", json={
        "proje_id": pA, "ad": "izo kalem", "grup": "izo"}), "is_kalemi")["id"]
    ctx["imalat"] = _ok(a.post(f"{API}/mek-imalat/kayitlar", json={
        "proje_id": pA, "blok_id": ctx["blok"], "is_kalemi_id": ctx["is_kalemi"], "durum": "Devam"}), "imalat")["id"]
    ctx["onay"] = _ok(a.post(f"{API}/mek/onay-dosyalari", json={"proje_id": pA, "dosya_adi": "izo"}), "onay")["id"]
    ctx["onay_kalem"] = _ok(a.post(f"{API}/mek/onay-kalemleri", json={
        "dosya_id": ctx["onay"], "sira_no": 1, "malzeme_cinsi": "Boru"}), "onay_kalem")["id"]
    ctx["ncr"] = _ok(a.post(f"{API}/mek-ncr", json={
        "proje_id": pA, "baslik": "izo", "aciklama": "izo", "konum": {"blok_id": ctx["blok"]}}), "ncr")["id"]
    ctx["sablon"] = _ok(a.post(f"{API}/mek-test/sablonlar", json={"ad": f"izo-{RUN}"}), "sablon")["id"]
    ctx["test"] = _ok(a.post(f"{API}/mek-test/kayitlar", json={
        "proje_id": pA, "sablon_id": ctx["sablon"], "konum": {"blok_id": ctx["blok"]}}), "test")["id"]
    ctx["mahal"] = _ok(a.post(f"{API}/mek/mahal-maddeleri", json={"proje_id": pA, "mahal_adi": "izo"}), "mahal")["id"]
    ctx["cihaz"] = _ok(a.post(f"{API}/mek/cihazlar", json={"proje_id": pA, "cihaz_adi": "izo"}), "cihaz")["id"]
    ctx["fire"] = _ok(a.post(f"{API}/fire-extinguishers", json={"project_id": pA}), "fire")["id"]
    ctx["raf"] = _ok(a.post(f"{API}/raf-inspections", json={"project_id": pA}), "raf")["id"]
    ctx["mt"] = _ok(a.post(f"{API}/mekanik-tesisat", json={"project_id": pA}), "mekanik")["id"]
    ctx["qr"] = _ok(a.post(f"{API}/qr", json={"hedef_tipi": "rapor", "hedef_id": ctx["rapor"]}), "qr")["qr_id"]
    ctx["duyuru"] = _ok(a.post(f"{API}/duyurular", json={"baslik": f"izo-{RUN}", "metin": "A firması"}), "duyuru")["id"]

    # ---- Doğrudan DB: sevkiyat, numune, rapor medyası, mek foto kaydı ----
    ctx["sevkiyat"] = str(uuid.uuid4())
    _db.mek_sevkiyatlar.insert_one({"id": ctx["sevkiyat"], "proje_id": pA, "firma_adi": FIRMA_A, "tarih": "2026-01-01",
                                    "irsaliye_no": f"IZO-{RUN}", "fotolar": [], "is_deleted": False,
                                    "created_at": _now(), "updated_at": _now()})
    ctx["numune"] = str(uuid.uuid4())
    _db.mek_numuneler.insert_one({"id": ctx["numune"], "proje_id": pA, "firma_adi": FIRMA_A,
                                  "sevkiyat_id": ctx["sevkiyat"], "numune_tarihi": "2026-01-01", "is_deleted": False,
                                  "created_at": _now(), "updated_at": _now()})
    ctx["medya"] = str(uuid.uuid4())
    ctx["filename"] = f"{ctx['medya']}.png"
    UPLOAD_DIR.mkdir(exist_ok=True)
    (UPLOAD_DIR / ctx["filename"]).write_bytes(PNG)
    files.append(UPLOAD_DIR / ctx["filename"])
    _db.medya_dosyalari.insert_one({"id": ctx["medya"], "rapor_id": ctx["rapor"], "dosya_adi": "izo.png",
                                    "dosya_yolu": f"uploads/{ctx['filename']}", "dosya_tipi": "image/png",
                                    "dosya_boyutu": len(PNG), "created_at": _now()})
    ctx["foto_path"] = f"ekipmaniz/uploads/izo-{RUN}.jpg"
    _db.dosya_kayitlari.insert_one({"storage_path": ctx["foto_path"], "firma_adi": FIRMA_A, "kaynak": "test",
                                    "created_at": _now()})

    yield users, ctx

    # ---- Temizlik ----
    ids = [v for k, v in ctx.items() if k not in ("filename", "foto_path") and isinstance(v, str)]
    for coll in _db.list_collection_names():
        _db[coll].delete_many({"id": {"$in": ids}})
    _db.qr_yonlendirmeleri.delete_many({"qr_id": ctx.get("qr")})
    _db.dosya_kayitlari.delete_many({"storage_path": ctx["foto_path"]})
    for coll in _db.list_collection_names():
        _db[coll].delete_many({"$or": [{"firma_adi": {"$in": [FIRMA_A, FIRMA_B]}},
                                       {"firma": {"$in": [FIRMA_A, FIRMA_B]}},
                                       {"proje_id": {"$in": created_projects}}]})
    _db.projeler.delete_many({"id": {"$in": created_projects}})
    _db.users.delete_many({"id": {"$in": created_users}})
    for f in files:
        try:
            f.unlink()
        except FileNotFoundError:
            pass


# ───────────────────────────── Matris ─────────────────────────────

# (ad, yol) — B/firmasız kullanıcı A kaydını görmemeli; admin görmeli
LISTS = [
    ("raporlar", "/raporlar", "rapor"),
    ("makineler", "/makineler", "makine"),
    ("iskele", "/iskele-bilesenleri", "iskele"),
    ("cephe", "/cephe-iskeleleri", "cephe"),
    ("operatorler", "/operatorler", "operator"),
    ("projeler", "/projeler", "projeA"),
    ("metraj", "/metraj/listeler", "metraj"),
    ("gdraft", "/gdraft", "gdraft"),
    ("duyurular", "/duyurular", "duyuru"),
    ("mek_bloklar", "/mek/bloklar?proje_id={projeA}", "blok"),
    ("mek_paftalar", "/mek/paftalar?proje_id={projeA}", "pafta"),
    ("mek_is_kalemleri", "/mek-imalat/is-kalemleri?proje_id={projeA}", "is_kalemi"),
    ("mek_imalat", "/mek-imalat/kayitlar?proje_id={projeA}", "imalat"),
    ("mek_onay", "/mek/onay-dosyalari?proje_id={projeA}", "onay"),
    ("mek_ncr", "/mek-ncr?proje_id={projeA}", "ncr"),
    ("mek_test", "/mek-test/kayitlar?proje_id={projeA}", "test"),
    ("mek_sablon", "/mek-test/sablonlar", "sablon"),
    ("mek_mahal", "/mek/mahal-maddeleri?proje_id={projeA}", "mahal"),
    ("mek_sevkiyat", "/mek/sevkiyatlar?proje_id={projeA}", "sevkiyat"),
    ("mek_numune", "/mek/numuneler?proje_id={projeA}", "numune"),
    ("mek_cihaz", "/mek/cihazlar?proje_id={projeA}", "cihaz"),
    ("fire", "/fire-extinguishers", "fire"),
    ("raf", "/raf-inspections", "raf"),
    ("mekanik", "/mekanik-tesisat", "mt"),
    ("dosyalar", "/dosyalar/{rapor}", "medya"),
]

# Tekil okuma / indirme — B ve firmasız: 403/404; admin: 200; anonim: 401
READS = [
    ("rapor", "/raporlar/{rapor}"),
    ("makine", "/makineler/{makine}"),
    ("iskele", "/iskele-bilesenleri/{iskele}"),
    ("cephe", "/cephe-iskeleleri/{cephe}"),
    ("operator", "/operatorler/{operator}"),
    ("proje", "/projeler/{projeA}"),
    ("metraj", "/metraj/listeler/{metraj}"),
    ("metraj_excel", "/metraj/listeler/{metraj}/excel"),
    ("metraj_liste_gecmis", "/metraj/listeler/{metraj}/gecmis"),
    ("metraj_kalem_gecmis", "/metraj/kalemler/{metraj_kalem}/gecmis"),
    ("gdraft", "/gdraft/{gdraft}"),
    ("gdraft_pdf", "/gdraft/{gdraft}/pdf"),
    ("blok", "/mek/bloklar/{blok}"),
    ("pafta", "/mek/paftalar/{pafta}"),
    ("onay", "/mek/onay-dosyalari/{onay}"),
    ("ncr", "/mek-ncr/{ncr}"),
    ("test", "/mek-test/kayitlar/{test}"),
    ("sevkiyat", "/mek/sevkiyatlar/{sevkiyat}"),
    ("numune", "/mek/numuneler/{numune}"),
    ("cihaz", "/mek/cihazlar/{cihaz}"),
    ("fire", "/fire-extinguishers/{fire}"),
    ("raf", "/raf-inspections/{raf}"),
    ("mekanik", "/mekanik-tesisat/{mt}"),
    ("qr_info", "/qr/{qr}/info"),
    ("dosya_indir", "/dosyalar/{medya}/indir"),
    ("upload_static", "/uploads/{filename}"),
    ("proje_zip", "/raporlar/proje-zip-export/{projeA}"),
]

# Yazma / silme — B ve firmasız: 2xx dönse bile A kaydı değişmemeli; çoğunlukla 403/404
WRITES = [
    ("PUT", "/raporlar/{rapor}", {"ekipman_adi": "HACK"}),
    ("PATCH", "/raporlar/{rapor}/durum", None),
    ("POST", "/raporlar/{rapor}/duplicate", None),
    ("POST", "/raporlar/bulk-delete", ["{rapor}"]),
    ("DELETE", "/raporlar/{rapor}", None),
    ("POST", "/raporlar", {"proje_id": "{projeA}", "sehir": "Adana", "ekipman_adi": "HACK", "kategori": "x", "firma": "x"}),
    ("PUT", "/makineler/{makine}", {"makine_turu": "HACK"}),
    ("PUT", "/iskele-bilesenleri/{iskele}", {"proje_id": "{projeA}", "bileşen_adi": "HACK", "malzeme_kodu": "HACK",
                                             "bileşen_adedi": 1, "firma_adi": "HACK"}),
    ("DELETE", "/iskele-bilesenleri/{iskele}", None),
    ("PUT", "/cephe-iskeleleri/{cephe}", {"proje_muhendisi": "HACK"}),
    ("PUT", "/operatorler/{operator}", {"ad_soyad": "HACK"}),
    ("PUT", "/metraj/listeler/{metraj}", {"baslik": "HACK", "proje_id": "{projeA}", "sistem": "Diğer"}),
    ("PUT", "/metraj/listeler/{metraj}/durum", {"durum": "onaylı"}),
    ("POST", "/metraj/listeler/{metraj}/kalemler", {"kalemler": [{"malzeme": "HACK"}]}),
    ("POST", "/metraj/kalemler/{metraj_kalem}/duzelt", {"duzeltilmis_miktar": 99, "not": "HACK", "sebep": "HACK sebebi"}),
    ("POST", "/metraj/kalemler/{metraj_kalem}/geri-al", {"sebep": "HACK sebebi"}),
    ("DELETE", "/metraj/kalemler/{metraj_kalem}", None),
    ("DELETE", "/metraj/listeler/{metraj}", None),
    ("PUT", "/gdraft/{gdraft}", {"proje_adi": "HACK"}),
    ("DELETE", "/gdraft/{gdraft}", None),
    ("PUT", "/mek/bloklar/{blok}", {"blok_adi": "HACK"}),
    ("DELETE", "/mek/bloklar/{blok}", None),
    ("POST", "/mek/bloklar", {"proje_id": "{projeA}", "blok_adi": "HACK"}),
    ("PUT", "/mek/paftalar/{pafta}", {"pafta_adi": "HACK"}),
    ("DELETE", "/mek/paftalar/{pafta}", None),
    ("PUT", "/mek/onay-dosyalari/{onay}", {"dosya_adi": "HACK"}),
    ("DELETE", "/mek/onay-dosyalari/{onay}", None),
    ("PUT", "/mek-ncr/{ncr}", {"baslik": "HACK"}),
    ("DELETE", "/mek-ncr/{ncr}", None),
    ("PUT", "/mek-test/kayitlar/{test}", {"aciklama": "HACK"}),
    ("DELETE", "/mek-test/kayitlar/{test}", None),
    ("PUT", "/mek-test/sablonlar/{sablon}", {"ad": "HACK"}),
    ("DELETE", "/mek-test/sablonlar/{sablon}", None),
    ("PUT", "/mek/mahal-maddeleri/{mahal}", {"mahal_adi": "HACK"}),
    ("DELETE", "/mek/mahal-maddeleri/{mahal}", None),
    ("PUT", "/mek/sevkiyatlar/{sevkiyat}", {"irsaliye_no": "HACK"}),
    ("DELETE", "/mek/sevkiyatlar/{sevkiyat}", None),
    ("PUT", "/mek/numuneler/{numune}", {"numune_tarihi": "HACK"}),
    ("DELETE", "/mek/numuneler/{numune}", None),
    ("PUT", "/mek/cihazlar/{cihaz}", {"cihaz_adi": "HACK"}),
    ("DELETE", "/mek/cihazlar/{cihaz}", None),
    ("PUT", "/fire-extinguishers/{fire}", {"inspector_adi": "HACK"}),
    ("DELETE", "/fire-extinguishers/{fire}", None),
    ("PUT", "/raf-inspections/{raf}", {"inspector_adi": "HACK"}),
    ("DELETE", "/raf-inspections/{raf}", None),
    ("PUT", "/mekanik-tesisat/{mt}", {"inspector_adi": "HACK"}),
    ("DELETE", "/mekanik-tesisat/{mt}", None),
    ("PUT", "/qr/rebind", {"qr_id": "{qr}", "hedef_tipi": "rapor", "hedef_id": "{rapor}"}),
    ("DELETE", "/dosyalar/{medya}", None),
]

# A kayıtlarının veritabanı anlık görüntüsü için (anahtar → koleksiyon, id alanı)
SNAPSHOT = {
    "rapor": "raporlar", "makine": "makineler", "iskele": "iskele_bilesenleri", "cephe": "cephe_iskeleleri",
    "operator": "operatorler", "metraj": "metraj_listeleri", "metraj_kalem": "metraj_kalemleri", "gdraft": "gdrafts", "blok": "mek_bloklar",
    "pafta": "mek_paftalar", "onay": "mek_onay_dosyalari", "ncr": "mek_uygunsuzluklar", "test": "mek_testler",
    "sablon": "mek_test_sablonlari", "mahal": "mek_mahal_maddeleri", "sevkiyat": "mek_sevkiyatlar",
    "numune": "mek_numuneler", "cihaz": "mek_cihazlar", "medya": "medya_dosyalari",
}


def _fmt(s, ctx):
    return s.format(**ctx) if isinstance(s, str) else s


def _fmt_body(body, ctx):
    if isinstance(body, str):
        return body.format(**ctx) if "{" in body else body
    if isinstance(body, list):
        return [_fmt_body(x, ctx) for x in body]
    if isinstance(body, dict):
        return {k: _fmt_body(v, ctx) for k, v in body.items()}
    return body


def _snapshot(ctx):
    snap = {}
    for key, coll in SNAPSHOT.items():
        snap[key] = _db[coll].find_one({"id": ctx[key]}, {"_id": 0})
    snap["qr"] = _db.qr_yonlendirmeleri.find_one({"qr_id": ctx["qr"]}, {"_id": 0})
    return snap


@pytest.mark.parametrize("name,path,key", LISTS, ids=[x[0] for x in LISTS])
@pytest.mark.parametrize("who", ["B", "N"])
def test_list_hides_other_firma(env, who, name, path, key):
    users, ctx = env
    r = users[who].get(API + _fmt(path, ctx), timeout=60)
    assert r.status_code in (200, 403, 404), f"{who} {name}: {r.status_code} {r.text[:200]}"
    if r.status_code == 200:
        assert ctx[key] not in _collect_ids(r.json()), f"{who} kullanıcısı A kaydını listeledi: {name}"


@pytest.mark.parametrize("name,path,key", LISTS, ids=[x[0] for x in LISTS])
def test_list_admin_sees_all(env, name, path, key):
    users, ctx = env
    r = users["admin"].get(API + _fmt(path, ctx), timeout=60)
    assert r.status_code == 200, f"admin {name}: {r.status_code} {r.text[:200]}"
    assert ctx[key] in _collect_ids(r.json()), f"admin A kaydını göremedi: {name}"


@pytest.mark.parametrize("name,path,key", LISTS, ids=[x[0] for x in LISTS])
def test_list_owner_sees_own(env, name, path, key):
    users, ctx = env
    r = users["A"].get(API + _fmt(path, ctx), timeout=60)
    assert r.status_code == 200, f"A {name}: {r.status_code} {r.text[:200]}"
    assert ctx[key] in _collect_ids(r.json()), f"A kendi kaydını göremedi: {name}"


@pytest.mark.parametrize("name,path", READS, ids=[x[0] for x in READS])
@pytest.mark.parametrize("who", ["B", "N"])
def test_read_denied_other_firma(env, who, name, path):
    users, ctx = env
    r = users[who].get(API + _fmt(path, ctx), timeout=60)
    assert r.status_code in DENY, f"{who} A kaydını okuyabildi: {name} → {r.status_code}"


@pytest.mark.parametrize("name,path", READS, ids=[x[0] for x in READS])
def test_read_admin_allowed(env, name, path):
    users, ctx = env
    r = users["admin"].get(API + _fmt(path, ctx), timeout=120)
    assert r.status_code == 200, f"admin {name}: {r.status_code} {r.text[:200]}"


@pytest.mark.parametrize("name,path", READS + [(n, p) for n, p, _ in LISTS], ids=[x[0] for x in READS] + [f"list_{x[0]}" for x in LISTS])
def test_anonymous_gets_401(env, name, path):
    _, ctx = env
    r = requests.get(API + _fmt(path, ctx), timeout=30)
    assert r.status_code == 401, f"anonim {name}: {r.status_code}"


@pytest.mark.parametrize("method,path,body", WRITES, ids=[f"{m} {p}" for m, p, _ in WRITES])
@pytest.mark.parametrize("who", ["B", "N"])
def test_write_does_not_touch_other_firma(env, who, method, path, body):
    users, ctx = env
    before = _snapshot(ctx)
    r = users[who].request(method, API + _fmt(path, ctx), json=_fmt_body(body, ctx), timeout=60)
    after = _snapshot(ctx)
    assert before == after, f"{who} {method} {path} A kaydını değiştirdi (HTTP {r.status_code})"
    if path == "/raporlar/bulk-delete":
        assert r.status_code in DENY or r.json().get("deleted_count") == 0
    elif method == "POST" and path in ("/raporlar", "/mek/bloklar"):
        # A'nın projesine kayıt açılamaz
        assert r.status_code in DENY, f"{who} A projesine kayıt açtı: {path} → {r.status_code}"
    else:
        assert r.status_code in DENY, f"{who} {method} {path}: {r.status_code} {r.text[:200]}"


@pytest.mark.parametrize("who", ["B", "N"])
def test_upload_to_other_firma_rapor_denied(env, who):
    users, ctx = env
    r = users[who].post(f"{API}/upload/{ctx['rapor']}", files={"file": ("x.png", PNG, "image/png")}, timeout=60)
    assert r.status_code in DENY
    assert _db.medya_dosyalari.count_documents({"rapor_id": ctx["rapor"]}) == 1


@pytest.mark.parametrize("who", ["B", "N"])
def test_mek_foto_path_denied(env, who):
    users, ctx = env
    for path in ("/mek-imalat/foto", "/mek/pafta-notlari/foto", "/mek-ncr/foto", "/mek-imalat/vaziyet/image"):
        r = users[who].get(API + path, params={"p": ctx["foto_path"]}, timeout=30)
        assert r.status_code == 404 and "Dosya bulunamadı" in r.text, f"{who} {path}: {r.status_code} {r.text[:120]}"


def test_mek_foto_path_owner_passes_access_check(env):
    users, ctx = env
    # Yerelde object storage yok: erişim kontrolü geçer, dosya depoda olmadığı için farklı bir 404 döner
    r = users["A"].get(f"{API}/mek-imalat/foto", params={"p": ctx["foto_path"]}, timeout=30)
    assert r.status_code == 404 and "Dosya bulunamadı" not in r.text


def test_sync_cannot_touch_other_firma(env):
    users, ctx = env
    before = _snapshot(ctx)
    ops = [
        {"op_id": "1", "entity": "makineler", "action": "update", "data": {"id": ctx["makine"], "makine_turu": "HACK"}, "force": True},
        {"op_id": "2", "entity": "makineler", "action": "delete", "data": {"id": ctx["makine"]}},
        {"op_id": "3", "entity": "raporlar", "action": "update", "data": {"id": ctx["rapor"], "ekipman_adi": "HACK"}, "force": True},
        {"op_id": "4", "entity": "raporlar", "action": "delete", "data": {"id": ctx["rapor"]}},
        {"op_id": "5", "entity": "makineler", "action": "create", "data": {"id": ctx["makine"]}},
        {"op_id": "6", "entity": "metraj_duzeltme", "action": "create", "force": True,
         "data": {"id": str(uuid.uuid4()), "kalem_id": ctx["metraj_kalem"], "duzeltilmis_miktar": 99, "sebep": "HACK sebebi"}},
        {"op_id": "7", "entity": "metraj_geri_al", "action": "create", "force": True,
         "data": {"id": str(uuid.uuid4()), "kalem_id": ctx["metraj_kalem"], "sebep": "HACK sebebi"}},
        {"op_id": "8", "entity": "metraj_kalemler", "action": "create",
         "data": {"id": str(uuid.uuid4()), "liste_id": ctx["metraj"], "kalemler": [{"malzeme": "HACK"}]}},
    ]
    for who in ("B", "N"):
        r = users[who].post(f"{BASE_URL}/api/sync/batch", json={"operations": ops}, timeout=60)
        assert r.status_code == 200, r.text[:200]
        body = r.json()
        results = body.get("results") or body
        for res in results:
            assert res.get("status") != "ok", f"{who} sync {res}"
            assert not res.get("server_doc"), f"{who} sync başka firmanın kaydını döndürdü: {res}"
    assert _snapshot(ctx) == before


def test_public_rapor_only_verification_fields(env):
    _, ctx = env
    r = requests.get(f"{API}/raporlar/public/{ctx['rapor']}", timeout=30)
    assert r.status_code == 200
    rapor = r.json()["rapor"]
    assert set(rapor) <= {"id", "rapor_no", "ekipman_adi", "kategori", "alt_kategori", "seri_no",
                          "gecerlilik_tarihi", "uygunluk", "firma", "kontrol_tarihi"}
    assert rapor["firma"] == FIRMA_A  # gövdedeki farklı firma yok sayıldı
    # görsel imzalı bağlantıyla, oturumsuz açılabilir
    medya = r.json()["medya_dosyalari"]
    assert len(medya) == 1 and "sig=" in medya[0]["url"]
    assert requests.get(BASE_URL + medya[0]["url"], timeout=30).status_code == 200


def test_signed_url_is_bound_to_file(env):
    users, ctx = env
    url = users["A"].get(f"{API}/dosyalar/{ctx['rapor']}", timeout=30).json()[0]["url"]
    assert requests.get(BASE_URL + url, timeout=30).status_code == 200
    # aynı imza başka dosya adıyla geçersiz
    other = url.replace(ctx["filename"], f"{uuid.uuid4()}.png")
    assert requests.get(BASE_URL + other, timeout=30).status_code == 401


def test_created_records_carry_owner_firma(env):
    """A kullanıcısının gövdede gönderdiği başka firma adı yok sayıldı."""
    _, ctx = env
    assert _db.raporlar.find_one({"id": ctx["rapor"]})["firma"] == FIRMA_A
    assert _db.makineler.find_one({"id": ctx["makine"]})["firma"] == FIRMA_A
    assert _db.iskele_bilesenleri.find_one({"id": ctx["iskele"]})["firma_adi"] == FIRMA_A
    for key in ("metraj", "metraj_kalem", "gdraft", "blok", "pafta", "onay", "ncr", "test", "sablon", "mahal", "cihaz"):
        doc = _db[SNAPSHOT[key]].find_one({"id": ctx[key]})
        assert doc.get("firma_adi") == FIRMA_A, f"{key}: {doc.get('firma_adi')}"


def test_duyuru_of_firma_not_public(env):
    _, ctx = env
    latest = requests.get(f"{API}/duyurular/latest", timeout=30).json() or {}
    assert latest.get("id") != ctx["duyuru"]


def test_no_hack_written_anywhere(env):
    """Tüm yazma denemelerinden sonra A kayıtlarında 'HACK' değeri olmamalı."""
    _, ctx = env
    for key, coll in SNAPSHOT.items():
        doc = _db[coll].find_one({"id": ctx[key]}, {"_id": 0}) or {}
        assert "HACK" not in json.dumps(doc, ensure_ascii=False, default=str), f"{key} değişmiş"
        assert not doc.get("is_deleted"), f"{key} silinmiş"
    assert _db.metraj_kalemleri.count_documents({"liste_id": ctx["metraj"]}) == 1, "A listesine kalem eklendi"
    assert _db.metraj_duzeltmeleri.count_documents({"liste_id": ctx["metraj"]}) == 0, "A kalemine düzeltme yazıldı"
    assert _db.raporlar.count_documents({"proje_id": ctx["projeA"], "ekipman_adi": "HACK"}) == 0
    assert _db.mek_bloklar.count_documents({"proje_id": ctx["projeA"], "blok_adi": "HACK"}) == 0
