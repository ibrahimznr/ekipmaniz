"""
pytest ortak yapılandırması.

Test modülleri import edilmeden önce ortam değişkenlerini yükler:
  1) backend/.env       (MONGO_URL, DB_NAME, ...)
  2) backend/.env.test  (TEST_ADMIN_EMAIL, TEST_ADMIN_PASSWORD, ... — git'e girmez)
Mevcut ortam değişkenleri her zaman önceliklidir.
"""
import os
from pathlib import Path

import pytest
from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parent.parent

load_dotenv(BACKEND_DIR / ".env.test", override=False)
load_dotenv(BACKEND_DIR / ".env", override=False)

# Testler varsayılan olarak yerel backend'e gider (asla uzak bir ortama değil).
os.environ.setdefault("REACT_APP_BACKEND_URL", "http://localhost:8001")

REQUIRED = ["TEST_ADMIN_EMAIL", "TEST_ADMIN_PASSWORD", "MONGO_URL", "DB_NAME"]


def pytest_configure(config):
    missing = [k for k in REQUIRED if not os.environ.get(k)]
    if missing:
        pytest.exit(
            "Eksik test ortam değişkenleri: " + ", ".join(missing)
            + ". backend/.env.test dosyasını .env.example'daki TEST_* alanlarına göre doldurun.",
            returncode=4,
        )


# ───────────────────────── Ortak seed verisi ─────────────────────────
# Eski testler Emergent veritabanındaki sabit kayıtlara (ör. rapor 94a60e02-…) bağlıydı.
# Bunun yerine oturum başında yerel DB'ye bir proje + rapor + görsel medya (yerel uploads/ dosyası)
# eklenir, id'leri TEST_SEED_* ortam değişkenleriyle test modüllerine verilir ve oturum sonunda silinir.
# Rapor firması TEST_INSPECTOR_EMAIL kullanıcısının firmasıdır (yoksa "TEST Seed Firma"), böylece
# hem admin hem müfettiş testleri bu rapora erişebilir.

_SEED = {}


def _seed_png() -> bytes:
    """200x150 RGB PNG. (1x1 RGBA PNG rapor PDF üreticisini 500'e düşürüyor; gerçek fotoğrafa yakın tutuldu.)"""
    import io
    from PIL import Image
    buf = io.BytesIO()
    Image.new("RGB", (200, 150), (200, 30, 30)).save(buf, "PNG")
    return buf.getvalue()


def _create_seed():
    import uuid
    from datetime import datetime, timezone
    from pymongo import MongoClient

    db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
    run = uuid.uuid4().hex[:8]
    firma = "TEST Seed Firma"
    insp = os.environ.get("TEST_INSPECTOR_EMAIL")
    if insp:
        u = db.users.find_one({"email": insp}, {"_id": 0, "firma_adi": 1})
        if u and u.get("firma_adi"):
            firma = u["firma_adi"]
    now = datetime.now(timezone.utc).isoformat()
    proje_id, rapor_id, media_id = str(uuid.uuid4()), str(uuid.uuid4()), str(uuid.uuid4())
    filename = f"{media_id}.png"
    upload_dir = BACKEND_DIR.parent / "uploads"
    upload_dir.mkdir(exist_ok=True)
    png = _seed_png()
    (upload_dir / filename).write_bytes(png)

    db.projeler.insert_one({"id": proje_id, "proje_adi": f"TEST Seed Proje {run}", "firma_adi": firma,
                            "durum": "Aktif", "created_at": now})
    db.raporlar.insert_one({
        "id": rapor_id, "rapor_no": f"TEST-SEED-{run}", "proje_id": proje_id, "proje_adi": f"TEST Seed Proje {run}",
        "sehir": "Adana", "sehir_kodu": "ADA", "ekipman_adi": "TEST Seed Ekipman", "kategori": "Kaldırma",
        "alt_kategori": "Vinç", "firma": firma, "lokasyon": "Saha", "marka_model": "Seed", "seri_no": f"SEED-{run}",
        "periyot": "12 Ay", "gecerlilik_tarihi": "2030-01-01", "aciklama": "seed", "uygunluk": "Uygun",
        "durum": "Aktif", "created_by": "test-seed", "created_by_username": "seed", "is_deleted": False,
        "created_at": now, "updated_at": now,
    })
    db.medya_dosyalari.insert_one({
        "id": media_id, "rapor_id": rapor_id, "dosya_adi": "seed.png", "dosya_yolu": f"uploads/{filename}",
        "storage_path": None, "dosya_tipi": "image/png", "dosya_boyutu": len(png), "created_at": now,
    })
    _SEED.update(proje_id=proje_id, rapor_id=rapor_id, media_id=media_id, filename=filename,
                 path=upload_dir / filename, firma=firma)
    os.environ["TEST_SEED_PROJE_ID"] = proje_id
    os.environ["TEST_SEED_RAPOR_ID"] = rapor_id
    os.environ["TEST_SEED_MEDIA_ID"] = media_id
    os.environ["TEST_SEED_MEDIA_FILENAME"] = filename
    os.environ["TEST_SEED_MEDIA_PATH"] = f"uploads/{filename}"
    os.environ["TEST_SEED_FIRMA"] = firma


def _drop_seed():
    if not _SEED:
        return
    from pymongo import MongoClient
    db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
    db.medya_dosyalari.delete_many({"rapor_id": _SEED["rapor_id"]})
    db.raporlar.delete_many({"proje_id": _SEED["proje_id"]})
    db.projeler.delete_many({"id": _SEED["proje_id"]})
    try:
        _SEED["path"].unlink()
    except FileNotFoundError:
        pass


def pytest_sessionstart(session):
    if all(os.environ.get(k) for k in REQUIRED):
        _create_seed()


def pytest_sessionfinish(session, exitstatus):
    _drop_seed()
