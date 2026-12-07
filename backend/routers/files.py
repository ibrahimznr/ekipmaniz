from fastapi import APIRouter, HTTPException, Depends, UploadFile, File, Query
from fastapi.responses import FileResponse, Response
from typing import List, Optional
from pathlib import Path
from datetime import datetime, timezone
import os
import re
import uuid

from routers.auth import get_current_user, get_optional_user
from database import db
from services.object_storage import put_object, get_object, build_upload_path
from services.permissions import apply_firma_scope, require_write_firma
from services.file_access import signed_upload_url, verify_resource

router = APIRouter(tags=["Files"])

ROOT_DIR = Path(__file__).parent.parent
UPLOAD_DIR = ROOT_DIR.parent / "uploads"
UPLOAD_DIR.mkdir(exist_ok=True)


def _mime_from_ext(ext: str) -> str:
    return {
        'pdf': 'application/pdf',
        'jpg': 'image/jpeg',
        'jpeg': 'image/jpeg',
        'png': 'image/png',
        'gif': 'image/gif',
        'webp': 'image/webp',
        'bmp': 'image/bmp',
        'svg': 'image/svg+xml',
    }.get(ext.lower(), 'application/octet-stream')


async def _scoped_rapor(rapor_id: str, user: dict, projection: Optional[dict] = None) -> dict:
    """Raporu firma scope'u ile getirir; başka firmaya aitse veya yoksa 404."""
    flt = apply_firma_scope({"id": rapor_id}, user, "firma")
    rapor = await db.raporlar.find_one(flt, projection or {"_id": 0, "id": 1, "firma": 1})
    if not rapor:
        raise HTTPException(status_code=404, detail="Rapor bulunamadı")
    return rapor


async def _scoped_medya(dosya_id: str, user: dict) -> dict:
    """Medya kaydını, bağlı olduğu raporun firması üzerinden scope'lar; erişim yoksa 404."""
    dosya = await db.medya_dosyalari.find_one({"id": dosya_id}, {"_id": 0})
    if not dosya:
        raise HTTPException(status_code=404, detail="Dosya bulunamadı")
    await _scoped_rapor(dosya.get("rapor_id") or "", user)
    return dosya


def _basename(dosya: dict) -> str:
    return os.path.basename((dosya.get("dosya_yolu") or "").replace("\\", "/"))


def _local_path(dosya: dict) -> Path:
    """dosya_yolu göreli ("uploads/x.png") ya da eski mutlak yol olabilir; önce olduğu gibi,
    sonra UPLOAD_DIR altında dosya adıyla aranır (çalışma dizininden bağımsız)."""
    raw = Path(dosya.get("dosya_yolu") or "")
    if raw.is_absolute() and raw.exists():
        return raw
    return UPLOAD_DIR / _basename(dosya)


@router.post("/upload/{rapor_id}")
async def upload_file(
    rapor_id: str,
    file: UploadFile = File(...),
    current_user: dict = Depends(get_current_user)
):
    if current_user["role"] not in ["admin", "inspector"]:
        raise HTTPException(status_code=403, detail="Dosya yükleme yetkiniz yok")
    require_write_firma(current_user)
    await _scoped_rapor(rapor_id, current_user)

    content = await file.read()
    if len(content) > 4 * 1024 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Dosya boyutu 4GB'dan büyük olamaz")

    allowed_types = ["image/jpeg", "image/jpg", "image/png", "application/pdf"]
    if file.content_type not in allowed_types:
        raise HTTPException(status_code=400, detail="Sadece JPG, PNG ve PDF formatları desteklenir")

    file_ext = file.filename.split(".")[-1]
    file_id = str(uuid.uuid4())
    filename = f"{file_id}.{file_ext}"

    # Persistent object storage'a yükle (production redeploy'lardan sonra bile erişilebilir)
    storage_path = build_upload_path(filename)
    storage_result = put_object(storage_path, content, file.content_type or _mime_from_ext(file_ext))
    stored_path = storage_result.get("path") if storage_result else None

    medya = {
        "id": file_id,
        "rapor_id": rapor_id,
        "dosya_adi": file.filename,
        "dosya_yolu": f"uploads/{filename}",   # backward-compat: URL basename
        "storage_path": stored_path,           # persistent storage referansı
        "dosya_tipi": file.content_type,
        "dosya_boyutu": len(content),
        "created_at": datetime.now(timezone.utc).isoformat()
    }

    await db.medya_dosyalari.insert_one(medya)

    return {"message": "Dosya yüklendi", "file_id": file_id, "persisted": bool(stored_path)}


@router.get("/uploads/{filename}")
async def serve_upload(
    filename: str,
    exp: Optional[str] = Query(None),
    sig: Optional[str] = Query(None),
    current_user: Optional[dict] = Depends(get_optional_user),
):
    """
    Rapor medyası — /api/uploads/{filename}.
    Erişim iki yoldan biriyle verilir:
      a) Süreli imzalı bağlantı (?exp=&sig=): `/api/dosyalar/{rapor_id}` veya public rapor yanıtı,
         raporun firmasını kontrol ettikten sonra üretir (<img src> başlık gönderemediği için).
      b) Authorization: Bearer — dosyanın bağlı olduğu raporun firması kontrol edilir.
    İkisi de yoksa 401; başka firmanın dosyasıysa 404.
    Sırayla dener: 1) yerel disk (uploads/), 2) object storage.
    """
    # Path traversal koruması
    if "/" in filename or "\\" in filename or ".." in filename:
        raise HTTPException(status_code=400, detail="Geçersiz dosya adı")

    if not verify_resource(f"uploads/{filename}", exp, sig):
        if current_user is None:
            raise HTTPException(status_code=401, detail="Kimlik doğrulaması gerekli",
                                headers={"WWW-Authenticate": "Bearer"})
        owner = await db.medya_dosyalari.find_one(
            {"$or": [{"dosya_yolu": f"uploads/{filename}"},
                     {"dosya_yolu": {"$regex": f"[/\\\\]{re.escape(filename)}$"}},
                     {"storage_path": {"$regex": f"/{re.escape(filename)}$"}}]},
            {"_id": 0, "rapor_id": 1},
        )
        if not owner:
            raise HTTPException(status_code=404, detail="Dosya bulunamadı")
        await _scoped_rapor(owner.get("rapor_id") or "", current_user)

    ext = filename.rsplit(".", 1)[-1] if "." in filename else "bin"
    mime = _mime_from_ext(ext)

    # 1) Disk
    disk_path = UPLOAD_DIR / filename
    if disk_path.exists() and disk_path.is_file():
        return FileResponse(
            path=str(disk_path),
            media_type=mime,
            headers={"Cache-Control": "private, max-age=600"},
        )

    # 2) Object storage — filename → storage_path (bulmak için basename match)
    # DB'de storage_path'i bu dosya adına sahip olan kaydı ara
    medya = await db.medya_dosyalari.find_one(
        {"$or": [
            {"storage_path": {"$regex": f"/{re.escape(filename)}$"}},
            {"dosya_yolu": {"$regex": f"/{re.escape(filename)}$"}},
        ]},
        {"_id": 0, "storage_path": 1, "dosya_tipi": 1},
    )
    if medya and medya.get("storage_path"):
        result = get_object(medya["storage_path"])
        if result:
            data, ct = result
            return Response(
                content=data,
                media_type=medya.get("dosya_tipi") or ct or mime,
                headers={"Cache-Control": "private, max-age=600"},
            )

    raise HTTPException(status_code=404, detail="Dosya bulunamadı")


@router.get("/dosyalar/{rapor_id}")
async def get_dosyalar(rapor_id: str, current_user: dict = Depends(get_current_user)):
    await _scoped_rapor(rapor_id, current_user)
    dosyalar = await db.medya_dosyalari.find({"rapor_id": rapor_id}, {"_id": 0}).to_list(100)
    for dosya in dosyalar:
        if isinstance(dosya['created_at'], str):
            dosya['created_at'] = datetime.fromisoformat(dosya['created_at'])
        name = _basename(dosya)
        if name:
            # Süreli imzalı bağlantı: <img src> ile kullanılabilir, firma kontrolü burada yapıldı.
            dosya["url"] = signed_upload_url(name)
    return dosyalar


@router.get("/dosyalar/{dosya_id}/indir")
async def download_dosya(dosya_id: str, current_user: dict = Depends(get_current_user)):
    dosya = await _scoped_medya(dosya_id, current_user)

    file_ext = dosya["dosya_adi"].lower().split('.')[-1]
    media_type = _mime_from_ext(file_ext)
    if media_type == 'application/octet-stream':
        media_type = dosya.get("dosya_tipi", "application/octet-stream")

    # 1) Disk
    dosya_path = _local_path(dosya)
    if _basename(dosya) and dosya_path.is_file():
        return FileResponse(
            path=str(dosya_path),
            filename=dosya["dosya_adi"],
            media_type=media_type,
            headers={
                "Content-Disposition": f'inline; filename="{dosya["dosya_adi"]}"',
                "Cache-Control": "private, max-age=600"
            }
        )

    # 2) Object storage
    storage_path = dosya.get("storage_path")
    if storage_path:
        result = get_object(storage_path)
        if result:
            data, _ct = result
            return Response(
                content=data,
                media_type=media_type,
                headers={
                    "Content-Disposition": f'inline; filename="{dosya["dosya_adi"]}"',
                    "Cache-Control": "private, max-age=600",
                },
            )

    raise HTTPException(status_code=404, detail="Dosya sistemde bulunamadı")


@router.delete("/dosyalar/{dosya_id}")
async def delete_dosya(dosya_id: str, current_user: dict = Depends(get_current_user)):
    if current_user["role"] not in ["admin", "inspector"]:
        raise HTTPException(status_code=403, detail="Dosya silme yetkiniz yok")
    require_write_firma(current_user)

    dosya = await _scoped_medya(dosya_id, current_user)

    # Diskten sil (varsa)
    try:
        p = _local_path(dosya)
        if _basename(dosya) and p.is_file():
            p.unlink()
    except Exception:
        pass

    # Object storage'ın delete API'si yok — soft-delete: MongoDB'den kaldır
    await db.medya_dosyalari.delete_one({"id": dosya_id})
    return {"message": "Dosya silindi"}
