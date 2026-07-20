from fastapi import APIRouter, HTTPException, Depends, UploadFile, File
from fastapi.responses import FileResponse, Response
from typing import List
from pathlib import Path
from datetime import datetime, timezone
import os
import uuid

from routers.auth import get_current_user
from database import db
from services.object_storage import put_object, get_object, build_upload_path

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


@router.post("/upload/{rapor_id}")
async def upload_file(
    rapor_id: str,
    file: UploadFile = File(...),
    current_user: dict = Depends(get_current_user)
):
    if current_user["role"] not in ["admin", "inspector"]:
        raise HTTPException(status_code=403, detail="Dosya yükleme yetkiniz yok")

    content = await file.read()
    if len(content) > 4 * 1024 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Dosya boyutu 4GB'dan büyük olamaz")

    allowed_types = ["image/jpeg", "image/jpg", "image/png", "application/pdf"]
    if file.content_type not in allowed_types:
        raise HTTPException(status_code=400, detail="Sadece JPG, PNG ve PDF formatları desteklenir")

    rapor = await db.raporlar.find_one({"id": rapor_id})
    if not rapor:
        raise HTTPException(status_code=404, detail="Rapor bulunamadı")

    file_ext = file.filename.split(".")[-1]
    file_id = str(uuid.uuid4())
    filename = f"{file_id}.{file_ext}"
    file_path = UPLOAD_DIR / filename

    # 1) Diske yaz (yerel önizleme + kısa vadeli erişim)
    try:
        with open(file_path, "wb") as f:
            f.write(content)
    except Exception:
        # Disk yazma başarısızsa yalnızca storage'a düşer
        pass

    # 2) Persistent object storage'a yükle (production redeploy'lardan sonra bile erişilebilir)
    storage_path = build_upload_path(filename)
    storage_result = put_object(storage_path, content, file.content_type or _mime_from_ext(file_ext))
    stored_path = storage_result.get("path") if storage_result else None

    medya = {
        "id": file_id,
        "rapor_id": rapor_id,
        "dosya_adi": file.filename,
        "dosya_yolu": str(file_path),          # backward-compat: yerel disk
        "storage_path": stored_path,           # persistent storage referansı (yoksa None)
        "dosya_tipi": file.content_type,
        "dosya_boyutu": len(content),
        "created_at": datetime.now(timezone.utc).isoformat()
    }

    await db.medya_dosyalari.insert_one(medya)

    return {"message": "Dosya yüklendi", "file_id": file_id, "persisted": bool(stored_path)}


@router.get("/uploads/{filename}")
async def serve_upload(filename: str):
    """
    Public medya sunucu — /api/uploads/{filename} yolunu karşılar.
    Sırayla dener:
      1) Yerel disk (/app/uploads/<filename>)
      2) Object storage (DB'de storage_path olan kayıt)
    Kubernetes ingress /api/* backend'e yönlendiriyor.
    """
    # Path traversal koruması
    if "/" in filename or "\\" in filename or ".." in filename:
        raise HTTPException(status_code=400, detail="Geçersiz dosya adı")

    ext = filename.rsplit(".", 1)[-1] if "." in filename else "bin"
    mime = _mime_from_ext(ext)

    # 1) Disk
    disk_path = UPLOAD_DIR / filename
    if disk_path.exists() and disk_path.is_file():
        return FileResponse(
            path=str(disk_path),
            media_type=mime,
            headers={"Cache-Control": "public, max-age=3600"},
        )

    # 2) Object storage — filename → storage_path (bulmak için basename match)
    # DB'de storage_path'i bu dosya adına sahip olan kaydı ara
    medya = await db.medya_dosyalari.find_one(
        {"$or": [
            {"storage_path": {"$regex": f"/{filename}$"}},
            {"dosya_yolu": {"$regex": f"/{filename}$"}},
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
                headers={"Cache-Control": "public, max-age=3600"},
            )

    raise HTTPException(status_code=404, detail="Dosya bulunamadı")


@router.get("/dosyalar/{rapor_id}")
async def get_dosyalar(rapor_id: str, current_user: dict = Depends(get_current_user)):
    dosyalar = await db.medya_dosyalari.find({"rapor_id": rapor_id}, {"_id": 0}).to_list(100)
    for dosya in dosyalar:
        if isinstance(dosya['created_at'], str):
            dosya['created_at'] = datetime.fromisoformat(dosya['created_at'])
        dosya_yolu = dosya.get("dosya_yolu", "")
        if dosya_yolu:
            normalized = dosya_yolu.replace("\\", "/")
            dosya["url"] = f"/api/uploads/{os.path.basename(normalized)}"
    return dosyalar


@router.get("/dosyalar/{dosya_id}/indir")
async def download_dosya(dosya_id: str, current_user: dict = Depends(get_current_user)):
    dosya = await db.medya_dosyalari.find_one({"id": dosya_id}, {"_id": 0})
    if not dosya:
        raise HTTPException(status_code=404, detail="Dosya bulunamadı")

    file_ext = dosya["dosya_adi"].lower().split('.')[-1]
    media_type = _mime_from_ext(file_ext)
    if media_type == 'application/octet-stream':
        media_type = dosya.get("dosya_tipi", "application/octet-stream")

    # 1) Disk
    dosya_path = Path(dosya.get("dosya_yolu") or "")
    if dosya_path.exists():
        return FileResponse(
            path=str(dosya_path),
            filename=dosya["dosya_adi"],
            media_type=media_type,
            headers={
                "Content-Disposition": f'inline; filename="{dosya["dosya_adi"]}"',
                "Cache-Control": "public, max-age=3600"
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
                    "Cache-Control": "public, max-age=3600",
                },
            )

    raise HTTPException(status_code=404, detail="Dosya sistemde bulunamadı")


@router.delete("/dosyalar/{dosya_id}")
async def delete_dosya(dosya_id: str, current_user: dict = Depends(get_current_user)):
    if current_user["role"] not in ["admin", "inspector"]:
        raise HTTPException(status_code=403, detail="Dosya silme yetkiniz yok")

    dosya = await db.medya_dosyalari.find_one({"id": dosya_id}, {"_id": 0})
    if not dosya:
        raise HTTPException(status_code=404, detail="Dosya bulunamadı")

    # Diskten sil (varsa)
    try:
        p = Path(dosya.get("dosya_yolu") or "")
        if p.exists():
            p.unlink()
    except Exception:
        pass

    # Object storage'ın delete API'si yok — soft-delete: MongoDB'den kaldır
    await db.medya_dosyalari.delete_one({"id": dosya_id})
    return {"message": "Dosya silindi"}
