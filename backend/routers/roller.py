"""
Rol yönetimi (yalnızca platform admin). Kurallar: services/roller.py
Roller globaldir (firma verisi değil); firma izolasyonu kullanıcı belgesindeki firma_adi ile sürer.
"""
import re
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from database import db
from routers.auth import get_current_user
from services import yetkili as yt
from services import roller as rs
from services.permissions import PERMISSION_GROUPS
from routers.users import _audit

router = APIRouter(prefix="/roller", tags=["Roller"])


def _admin(user: dict):
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Bu işlem için yetkiniz yok")


class RolGirdi(BaseModel):
    ad: str = Field(min_length=2, max_length=80)
    aciklama: Optional[str] = Field(default=None, max_length=300)
    permissions: dict = Field(default_factory=dict)
    varsayilan: bool = False
    # Periyodik kontrol yetkilisi: kullanıcıdan Oda sicil/branş/diploma/Bakanlık kayıt no zorunlu
    yetkili_bilgisi_zorunlu: bool = False


async def _ad_kontrol(ad: str, haric_id: Optional[str] = None):
    ad = ad.strip()
    if len(ad) < 2:
        raise HTTPException(status_code=400, detail="Rol adı en az 2 karakter olmalı")
    if ad.casefold() == rs.ADMIN_ROL_ADI.casefold():
        raise HTTPException(status_code=400, detail="Bu ad sistem tarafından kullanılıyor")
    flt = {"ad": {"$regex": f"^{re.escape(ad)}$", "$options": "i"}}
    if haric_id:
        flt["id"] = {"$ne": haric_id}
    if await db.roller.find_one(flt, {"_id": 1}):
        raise HTTPException(status_code=400, detail="Bu adda bir rol zaten var")
    return ad


async def _varsayilani_ayarla(rol_id: str):
    await db.roller.update_many({"id": {"$ne": rol_id}}, {"$set": {"varsayilan": False}})


async def _kullanicilara_uygula(rol: dict) -> int:
    """Roldeki (admin olmayan) kullanıcıların iç kodunu ve izinlerini rolden yeniler."""
    alanlar = rs.kullanici_rol_alanlari(rol)
    sonuc = await db.users.update_many(
        {"rol_id": rol["id"], "role": {"$ne": "admin"}},
        {"$set": {"role": alanlar["role"], "permissions": alanlar["permissions"]}},
    )
    return sonuc.modified_count


@router.get("")
async def rolleri_listele(current_user: dict = Depends(get_current_user)):
    _admin(current_user)
    roller = await db.roller.find({}, {"_id": 0}).sort("ad", 1).to_list(500)
    sayilar = {d["_id"]: d["n"] async for d in db.users.aggregate([
        {"$match": {"role": {"$ne": "admin"}, "rol_id": {"$ne": None}}},
        {"$group": {"_id": "$rol_id", "n": {"$sum": 1}}},
    ])}
    for r in roller:
        r["permissions"] = rs.temiz_izinler(r.get("permissions"))
        r["yazabilir"] = rs.ic_kod(r["permissions"]) == "inspector"
        r["kullanici_sayisi"] = sayilar.get(r["id"], 0)
    return {"roller": roller, "izin_gruplari": PERMISSION_GROUPS, "admin_rol_adi": rs.ADMIN_ROL_ADI}


@router.post("")
async def rol_olustur(girdi: RolGirdi, current_user: dict = Depends(get_current_user)):
    _admin(current_user)
    ad = await _ad_kontrol(girdi.ad)
    rol = {
        "id": rs.yeni_rol_id(),
        "ad": ad,
        "aciklama": (girdi.aciklama or "").strip() or None,
        "permissions": rs.temiz_izinler(girdi.permissions),
        "varsayilan": bool(girdi.varsayilan),
        "yetkili_bilgisi_zorunlu": bool(girdi.yetkili_bilgisi_zorunlu),
        "created_at": rs._simdi(),
        "updated_at": rs._simdi(),
        "created_by": current_user.get("id"),
    }
    await db.roller.insert_one(dict(rol))
    if rol["varsayilan"]:
        await _varsayilani_ayarla(rol["id"])
    await _audit("rol_olusturuldu", current_user, {"id": rol["id"]}, rol_adi=ad)
    return rol


@router.put("/{rol_id}")
async def rol_guncelle(rol_id: str, girdi: RolGirdi, current_user: dict = Depends(get_current_user)):
    _admin(current_user)
    mevcut = await db.roller.find_one({"id": rol_id}, {"_id": 0})
    if not mevcut:
        raise HTTPException(status_code=404, detail="Rol bulunamadı")
    if mevcut.get("varsayilan") and not girdi.varsayilan:
        raise HTTPException(status_code=400, detail="Varsayılan rol kaldırılamaz; önce başka bir rolü varsayılan yapın")
    ad = await _ad_kontrol(girdi.ad, haric_id=rol_id)
    guncel = {
        "ad": ad,
        "aciklama": (girdi.aciklama or "").strip() or None,
        "permissions": rs.temiz_izinler(girdi.permissions),
        "varsayilan": bool(girdi.varsayilan),
        "yetkili_bilgisi_zorunlu": bool(girdi.yetkili_bilgisi_zorunlu),
        "updated_at": rs._simdi(),
    }
    await db.roller.update_one({"id": rol_id}, {"$set": guncel})
    if guncel["varsayilan"]:
        await _varsayilani_ayarla(rol_id)
    rol = {**mevcut, **guncel}
    etkilenen = await _kullanicilara_uygula(rol)
    if bool(mevcut.get("yetkili_bilgisi_zorunlu")) != guncel["yetkili_bilgisi_zorunlu"]:
        await yt.rol_kullanicilarini_guncelle(db, rol_id)
    await _audit("rol_guncellendi", current_user, {"id": rol_id}, rol_adi=ad, etkilenen_kullanici=etkilenen)
    return {**rol, "etkilenen_kullanici": etkilenen}


@router.delete("/{rol_id}")
async def rol_sil(
    rol_id: str,
    hedef_rol_id: Optional[str] = Query(None, description="Roldeki kullanıcıların taşınacağı rol"),
    current_user: dict = Depends(get_current_user),
):
    _admin(current_user)
    mevcut = await db.roller.find_one({"id": rol_id}, {"_id": 0})
    if not mevcut:
        raise HTTPException(status_code=404, detail="Rol bulunamadı")
    if mevcut.get("varsayilan"):
        raise HTTPException(status_code=400, detail="Varsayılan rol silinemez; önce başka bir rolü varsayılan yapın")
    kullanici_sayisi = await db.users.count_documents({"rol_id": rol_id, "role": {"$ne": "admin"}})
    tasinan = 0
    if kullanici_sayisi:
        if not hedef_rol_id or hedef_rol_id == rol_id:
            raise HTTPException(status_code=409, detail={
                "code": "ROL_KULLANIMDA",
                "message": f"Bu rolde {kullanici_sayisi} kullanıcı var; taşınacak rolü seçin",
                "kullanici_sayisi": kullanici_sayisi,
            })
        hedef = await db.roller.find_one({"id": hedef_rol_id}, {"_id": 0})
        if not hedef:
            raise HTTPException(status_code=400, detail="Hedef rol bulunamadı")
        alanlar = rs.kullanici_rol_alanlari(hedef)
        sonuc = await db.users.update_many({"rol_id": rol_id, "role": {"$ne": "admin"}}, {"$set": alanlar})
        tasinan = sonuc.modified_count
    await db.roller.delete_one({"id": rol_id})
    await _audit("rol_silindi", current_user, {"id": rol_id}, rol_adi=mevcut.get("ad"),
                 hedef_rol_id=hedef_rol_id if kullanici_sayisi else None, tasinan_kullanici=tasinan)
    return {"ok": True, "tasinan_kullanici": tasinan}
