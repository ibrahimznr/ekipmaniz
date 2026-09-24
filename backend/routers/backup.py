"""
Backup / Restore Router — EKOS sistemi için tam yedekleme merkezi.

- GET  /api/backup/export   : Tüm MongoDB koleksiyonlarını + Object Storage'daki tüm
                              medyaları TEK bir streaming .zip olarak indirir.
                              RAM dostu: zipstream-ng ile parça parça üretilir,
                              hiçbir zaman tüm arşiv belleğe alınmaz.
- POST /api/backup/import   : Yüklenen .zip'i açıp Mongo verilerini ve medya
                              dosyalarını geri yükler (admin only).

Güvenlik: Her iki endpoint yalnızca `role == "admin"` kullanıcılar tarafından
tetiklenebilir.
"""

import io
import json
import logging
import os
import tempfile
import zipfile
from datetime import datetime, timezone
from typing import Optional

from bson import json_util
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, UploadFile, File
from fastapi.responses import StreamingResponse

from database import db
from routers.auth import get_current_user
from services.object_storage import get_object, put_object

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/backup", tags=["Backup"])


# ─────────────────────────────────────────────────────────────────────────────
# Helpers
# ─────────────────────────────────────────────────────────────────────────────

async def _require_admin(current_user: dict):
    if current_user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Yalnızca admin yedekleme yapabilir")


def _mime_guess(path: str) -> str:
    lower = path.lower()
    if lower.endswith(".png"): return "image/png"
    if lower.endswith((".jpg", ".jpeg")): return "image/jpeg"
    if lower.endswith(".webp"): return "image/webp"
    if lower.endswith(".pdf"): return "application/pdf"
    if lower.endswith((".dwg", ".dxf")): return "application/octet-stream"
    return "application/octet-stream"


async def _iter_collection_json(collection_name: str):
    """
    Yield JSON bytes for one MongoDB collection.
    Bellek dostu: her doküman ayrı ayrı stream'e yazılır.
    Format: JSON array `[doc1, doc2, ...]` — bson.json_util ile serialize.
    """
    yield b"[\n"
    first = True
    cursor = db[collection_name].find({})
    async for doc in cursor:
        chunk = json_util.dumps(doc, ensure_ascii=False)
        prefix = b"" if first else b",\n"
        yield prefix + chunk.encode("utf-8")
        first = False
    yield b"\n]\n"


async def _list_collections():
    """Beklenmedik koleksiyonları da dahil et, hepsini yedekle."""
    return await db.list_collection_names()


async def _collect_media_paths():
    """DB'deki tüm storage_path alanlarını topla — sadece unique olanlar."""
    paths = set()
    # medyalar koleksiyonu ana kaynak (rapor medyaları)
    async for m in db.medyalar.find({}, {"_id": 0, "storage_path": 1}):
        sp = m.get("storage_path")
        if sp:
            paths.add(sp)
    # duyurular ekleri (varsa)
    async for d in db.duyurular.find({}, {"_id": 0, "attachments": 1}):
        for att in (d.get("attachments") or []):
            sp = att.get("storage_path") if isinstance(att, dict) else None
            if sp:
                paths.add(sp)
    return sorted(paths)


# ─────────────────────────────────────────────────────────────────────────────
# EXPORT (indirme) — streaming ZIP
# ─────────────────────────────────────────────────────────────────────────────

@router.get("/export")
async def export_backup(background_tasks: BackgroundTasks, current_user: dict = Depends(get_current_user)):
    """
    Tüm veritabanı + yüklenmiş medya dosyalarının tek zip halinde indirilmesi.

    RAM dostu strateji:
      1) Zip'i /tmp altında geçici bir dosyaya inşa et (bellek şişmez).
      2) Her koleksiyonu cursor ile stream'leyip JSON olarak zip'e yaz.
      3) Her medyayı Object Storage'dan indirip zip'e yaz; ardından bytes'ı serbest bırak.
      4) StreamingResponse ile 1MB chunk'lar halinde istemciye gönder.
      5) İndirme bittiğinde background task ile temp dosyayı sil.

    Zip yapısı:
      manifest.json
      mongo/<collection>.json         (bson.json_util array formatı)
      media/<storage_path>            (Object Storage kopyası)
    """
    await _require_admin(current_user)

    collections = await _list_collections()
    media_paths = await _collect_media_paths()

    manifest = {
        "app": "ekipmaniz",
        "version": 1,
        "created_at": datetime.now(timezone.utc).isoformat(),
        "created_by": current_user.get("username") or current_user.get("email"),
        "collections": collections,
        "media_count": len(media_paths),
    }

    # Temp file — diskte kur, RAM'i şişirme
    fd, tmp_path = tempfile.mkstemp(prefix="ekipmaniz-backup-", suffix=".zip")
    os.close(fd)

    try:
        with zipfile.ZipFile(tmp_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
            # 1) Manifest
            zf.writestr("manifest.json", json.dumps(manifest, ensure_ascii=False, indent=2))

            # 2) Mongo koleksiyonları — writestr içinde cursor'ı topla (küçük)
            for coll_name in collections:
                # Her koleksiyonun içeriğini in-memory buffer olarak biriktir
                # ama tek tek doküman ekleyerek — RAM'i tek koleksiyon boyutunda tutar.
                # Alternatif: zf.open(name, mode='w') ile stream, ama Python 3.8+ zorunlu.
                with zf.open(f"mongo/{coll_name}.json", mode="w", force_zip64=True) as entry:
                    entry.write(b"[\n")
                    first = True
                    cursor = db[coll_name].find({})
                    async for doc in cursor:
                        chunk = json_util.dumps(doc, ensure_ascii=False).encode("utf-8")
                        if not first:
                            entry.write(b",\n")
                        entry.write(chunk)
                        first = False
                    entry.write(b"\n]\n")

            # 3) Medya dosyaları — her biri Object Storage'dan indirilir, zip'e yazılır
            for sp in media_paths:
                try:
                    obj = get_object(sp)
                    if not obj:
                        continue
                    data, _ct = obj
                    with zf.open(f"media/{sp}", mode="w", force_zip64=True) as entry:
                        entry.write(data)
                    del data  # RAM temizle
                except Exception as e:
                    logger.warning(f"Backup: media fetch failed {sp}: {e}")

        # 4) İstemciye stream et
        def file_iterator(path: str, chunk_size: int = 1024 * 1024):
            with open(path, "rb") as f:
                while True:
                    chunk = f.read(chunk_size)
                    if not chunk:
                        break
                    yield chunk

        # 5) İndirme sonrası temp'i sil
        def cleanup():
            try:
                os.unlink(tmp_path)
            except Exception:
                pass

        background_tasks.add_task(cleanup)

        filename = f"ekipmaniz-backup-{datetime.now(timezone.utc).strftime('%Y%m%d-%H%M%S')}.zip"
        file_size = os.path.getsize(tmp_path)
        return StreamingResponse(
            file_iterator(tmp_path),
            media_type="application/zip",
            headers={
                "Content-Disposition": f'attachment; filename="{filename}"',
                "Content-Length": str(file_size),
                "X-Content-Type-Options": "nosniff",
            },
        )
    except Exception:
        try:
            os.unlink(tmp_path)
        except Exception:
            pass
        raise


# ─────────────────────────────────────────────────────────────────────────────
# IMPORT (geri yükleme) — streaming ZIP upload
# ─────────────────────────────────────────────────────────────────────────────

@router.post("/import")
async def import_backup(
    file: UploadFile = File(...),
    replace_collections: bool = True,
    current_user: dict = Depends(get_current_user),
):
    """
    Yüklenen .zip yedek dosyasını okuyup:
      - mongo/*.json → ilgili koleksiyonlara geri yükler (replace_collections=True ise
        önce drop, sonra insert; False ise yalnızca upsert).
      - media/*     → Emergent Object Storage'a yükler.

    RAM dostu: dosyayı önce diske yazar (`tempfile.NamedTemporaryFile`),
    ardından `zipfile.ZipFile` ile açar (zipfile.open her dosyayı streaming okur).
    """
    await _require_admin(current_user)

    if not file.filename or not file.filename.lower().endswith(".zip"):
        raise HTTPException(status_code=400, detail="Geçersiz dosya: .zip bekleniyor")

    # 1) Yükleme dosyasını diske yaz (bellek şişmesin)
    tmp = tempfile.NamedTemporaryFile(delete=False, suffix=".zip")
    try:
        while True:
            chunk = await file.read(1024 * 1024)  # 1MB chunk
            if not chunk:
                break
            tmp.write(chunk)
        tmp.flush()
        tmp.close()

        stats = {
            "collections_restored": [],
            "docs_inserted": 0,
            "media_uploaded": 0,
            "media_failed": 0,
            "errors": [],
        }

        with zipfile.ZipFile(tmp.name, "r") as zf:
            names = zf.namelist()

            # 2) Mongo koleksiyonları
            for name in names:
                if not name.startswith("mongo/") or not name.endswith(".json"):
                    continue
                coll_name = name[len("mongo/"):-len(".json")]
                if not coll_name:
                    continue
                try:
                    with zf.open(name) as f:
                        # bson.json_util.loads tüm content'i istiyor; büyükse yine diske de yazabiliriz
                        raw = f.read().decode("utf-8")
                        docs = json_util.loads(raw) if raw.strip() else []

                    if replace_collections:
                        await db[coll_name].delete_many({})

                    if docs:
                        # 500'lük batch'lerde insert
                        BATCH = 500
                        for i in range(0, len(docs), BATCH):
                            batch = docs[i:i + BATCH]
                            await db[coll_name].insert_many(batch, ordered=False)
                            stats["docs_inserted"] += len(batch)

                    stats["collections_restored"].append(coll_name)
                except Exception as e:
                    logger.exception(f"Restore failed for {coll_name}: {e}")
                    stats["errors"].append(f"{coll_name}: {e}")

            # 3) Medya dosyaları
            for name in names:
                if not name.startswith("media/"):
                    continue
                storage_path = name[len("media/"):]
                if not storage_path or storage_path.endswith("/"):
                    continue
                try:
                    with zf.open(name) as f:
                        data = f.read()
                    if not data:
                        continue
                    ct = _mime_guess(storage_path)
                    res = put_object(storage_path, data, ct)
                    if res:
                        stats["media_uploaded"] += 1
                    else:
                        stats["media_failed"] += 1
                        stats["errors"].append(f"media upload failed: {storage_path}")
                except Exception as e:
                    logger.exception(f"Media restore failed for {storage_path}: {e}")
                    stats["media_failed"] += 1
                    stats["errors"].append(f"media {storage_path}: {e}")

        return {"ok": True, **stats}
    finally:
        try:
            import os
            os.unlink(tmp.name)
        except Exception:
            pass
