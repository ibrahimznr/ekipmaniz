"""
Duyurular Router - Blogger tarzı duyuru akışı
- Tüm giriş yapmış kullanıcılar duyuruları görebilir
- Sadece admin ekleme / düzenleme / silme yapabilir
"""
from fastapi import APIRouter, HTTPException, Depends
from datetime import datetime, timezone

from models import Duyuru, DuyuruCreate, DuyuruUpdate
from routers.auth import get_current_user
from database import db

router = APIRouter(prefix="/duyurular", tags=["Duyurular"])


def _require_admin(current_user: dict):
    if current_user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Bu işlem için admin yetkisi gerekli")


@router.get("/latest")
async def get_latest_duyuru():
    """En güncel duyuruyu getir (public - login sayfası için)"""
    duyuru = await db.duyurular.find_one({}, {"_id": 0}, sort=[("created_at", -1)])
    return duyuru


@router.get("")
async def get_duyurular(current_user: dict = Depends(get_current_user)):
    """Tüm duyuruları getir (en yeni en üstte)"""
    from services.permissions import require_permission
    require_permission(current_user, "duyuru_view")
    duyurular = await db.duyurular.find({}, {"_id": 0}).sort("created_at", -1).to_list(200)
    return duyurular


@router.post("")
async def create_duyuru(data: DuyuruCreate, current_user: dict = Depends(get_current_user)):
    """Yeni duyuru ekle (admin veya duyuru_create yetkisi olanlar)"""
    from services.permissions import require_permission
    require_permission(current_user, "duyuru_create")

    if not data.baslik.strip():
        raise HTTPException(status_code=400, detail="Başlık boş olamaz")
    if not data.metin.strip():
        raise HTTPException(status_code=400, detail="Metin boş olamaz")

    duyuru = Duyuru(
        **data.model_dump(),
        created_by=current_user["id"],
        created_by_username=current_user.get("username") or current_user.get("email", "").split("@")[0],
    )
    doc = duyuru.model_dump()
    doc["created_at"] = doc["created_at"].isoformat()
    doc["updated_at"] = doc["updated_at"].isoformat()
    await db.duyurular.insert_one(doc)
    doc.pop("_id", None)
    return doc


@router.put("/{duyuru_id}")
async def update_duyuru(duyuru_id: str, data: DuyuruUpdate, current_user: dict = Depends(get_current_user)):
    """Duyuruyu güncelle (sadece admin)"""
    _require_admin(current_user)

    if not data.baslik.strip():
        raise HTTPException(status_code=400, detail="Başlık boş olamaz")
    if not data.metin.strip():
        raise HTTPException(status_code=400, detail="Metin boş olamaz")

    update_doc = data.model_dump()
    update_doc["updated_at"] = datetime.now(timezone.utc).isoformat()

    result = await db.duyurular.update_one({"id": duyuru_id}, {"$set": update_doc})
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Duyuru bulunamadı")

    updated = await db.duyurular.find_one({"id": duyuru_id}, {"_id": 0})
    return updated


@router.delete("/{duyuru_id}")
async def delete_duyuru(duyuru_id: str, current_user: dict = Depends(get_current_user)):
    """Duyuruyu sil (sadece admin)"""
    _require_admin(current_user)

    result = await db.duyurular.delete_one({"id": duyuru_id})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Duyuru bulunamadı")

    return {"message": "Duyuru silindi"}
