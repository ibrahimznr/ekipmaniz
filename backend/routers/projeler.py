from fastapi import APIRouter, HTTPException, Depends
from typing import List, Optional
from datetime import datetime
from pydantic import BaseModel

from models import Proje, ProjeCreate
from routers.auth import get_current_user
from database import db
from services.permissions import apply_firma_scope

router = APIRouter(prefix="/projeler", tags=["Projeler"])

# Migration için özel model (tüm alanlar opsiyonel)
class ProjeMigration(BaseModel):
    id: str
    proje_adi: str
    firma_adi: Optional[str] = ""
    proje_kodu: Optional[str] = ""
    lokasyon: Optional[str] = ""
    baslangic_tarihi: Optional[str] = None
    bitis_tarihi: Optional[str] = None
    durum: Optional[str] = "Aktif"
    aciklama: Optional[str] = ""
    created_at: Optional[str] = None

@router.get("", response_model=List[Proje])
async def get_projeler(current_user: dict = Depends(get_current_user)):
    # Admin dışı yalnızca kendi firmasının projeleri (firmasız kullanıcı → boş liste)
    projeler = await db.projeler.find(apply_firma_scope({}, current_user), {"_id": 0}).to_list(1000)
    for proje in projeler:
        if isinstance(proje['created_at'], str):
            proje['created_at'] = datetime.fromisoformat(proje['created_at'])
    return projeler

@router.get("/{proje_id}", response_model=Proje)
async def get_proje(proje_id: str, current_user: dict = Depends(get_current_user)):
    """Tek bir projeyi ID ile getir"""
    proje = await db.projeler.find_one(apply_firma_scope({"id": proje_id}, current_user), {"_id": 0})
    if not proje:
        raise HTTPException(status_code=404, detail="Proje bulunamadı")
    if isinstance(proje['created_at'], str):
        proje['created_at'] = datetime.fromisoformat(proje['created_at'])
    return proje

@router.post("", response_model=Proje)
async def create_proje(proje_create: ProjeCreate, current_user: dict = Depends(get_current_user)):
    if current_user["role"] != "admin":
        raise HTTPException(status_code=403, detail="Bu işlem için yetkiniz yok")
    
    proje = Proje(**proje_create.model_dump())
    doc = proje.model_dump()
    doc['created_at'] = doc['created_at'].isoformat()
    await db.projeler.insert_one(doc)
    return proje

@router.put("/{proje_id}")
async def update_proje(proje_id: str, proje_update: ProjeCreate, current_user: dict = Depends(get_current_user)):
    if current_user["role"] != "admin":
        raise HTTPException(status_code=403, detail="Bu işlem için yetkiniz yok")
    
    existing = await db.projeler.find_one({"id": proje_id}, {"_id": 0})
    if not existing:
        raise HTTPException(status_code=404, detail="Proje bulunamadı")
    
    update_data = proje_update.model_dump()
    await db.projeler.update_one({"id": proje_id}, {"$set": update_data})
    
    updated_proje = await db.projeler.find_one({"id": proje_id}, {"_id": 0})
    return updated_proje

@router.delete("/{proje_id}")
async def delete_proje(proje_id: str, current_user: dict = Depends(get_current_user)):
    if current_user["role"] != "admin":
        raise HTTPException(status_code=403, detail="Bu işlem için yetkiniz yok")
    
    result = await db.projeler.delete_one({"id": proje_id})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Proje bulunamadı")
    return {"message": "Proje silindi"}

# Migration endpoint - projeyi ID ile birlikte oluştur
@router.post("/migrate")
async def migrate_proje(proje_data: ProjeMigration, current_user: dict = Depends(get_current_user)):
    """Migration için proje oluştur - ID dahil tüm verilerle"""
    if current_user["role"] != "admin":
        raise HTTPException(status_code=403, detail="Bu işlem için yetkiniz yok")
    
    doc = proje_data.model_dump()
    if doc.get('created_at') is None:
        doc['created_at'] = datetime.now().isoformat()
    
    # Eğer aynı ID'li proje varsa sil
    await db.projeler.delete_one({"id": doc['id']})
    
    await db.projeler.insert_one(doc)
    return {"message": "Proje aktarıldı", "id": doc['id']}

@router.post("/bulk-delete")
async def bulk_delete_projeler(proje_ids: List[str], current_user: dict = Depends(get_current_user)):
    if current_user["role"] != "admin":
        raise HTTPException(status_code=403, detail="Bu işlem için yetkiniz yok")
    
    result = await db.projeler.delete_many({"id": {"$in": proje_ids}})
    return {"message": f"{result.deleted_count} proje silindi", "deleted_count": result.deleted_count}
