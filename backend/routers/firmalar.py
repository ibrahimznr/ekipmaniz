"""Yönetim: firma listesi (tek kaynak) ve denetim kayıtları — yalnız admin."""
from fastapi import APIRouter, Depends, HTTPException, Query

from database import db
from routers.auth import get_current_user
from services.firma_names import collect_firmalar

router = APIRouter(prefix="/admin", tags=["Admin"])


def _require_admin(user: dict):
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Bu işlem için yetkiniz yok")


@router.get("/firmalar")
async def list_firmalar(current_user: dict = Depends(get_current_user)):
    """Kullanıcı ve projelerdeki firma adlarından benzersiz liste.
    Eşleştirme büyük/küçük harf ve Türkçe karakter duyarsızdır; aynı firmanın farklı
    yazımları `farkli_yazimlar` altında raporlanır."""
    _require_admin(current_user)
    return await collect_firmalar(db)


@router.get("/denetim-kayitlari")
async def list_denetim_kayitlari(
    tip: str = Query(None),
    hedef_id: str = Query(None),
    limit: int = Query(100, ge=1, le=1000),
    current_user: dict = Depends(get_current_user),
):
    """Denetim kayıtları (en yeni önce)."""
    _require_admin(current_user)
    flt = {}
    if tip:
        flt["tip"] = tip
    if hedef_id:
        flt["hedef_id"] = hedef_id
    return await db.denetim_kayitlari.find(flt, {"_id": 0}).sort("tarih", -1).to_list(limit)
