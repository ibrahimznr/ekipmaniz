"""Kişisel veri saklama süreleri ve imha kayıtları — /api/saklama (yalnızca platform admin)."""
from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from database import db
from routers.auth import get_current_user
from services import saklama as sk

router = APIRouter(prefix="/saklama", tags=["Saklama Süreleri"])


def _admin(user: dict):
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Bu işlem yalnızca yönetici içindir")


class SureGuncelle(BaseModel):
    sure_gun: Optional[int] = Field(default=None, ge=1, le=36500)  # None = belirlenmedi (hiçbir şey silinmez)


@router.get("/politikalar")
async def politikalar(current_user: dict = Depends(get_current_user)):
    _admin(current_user)
    out = [p async for p in db.saklama_politikalari.find({}, {"_id": 0}).sort("tur", 1)]
    son = await db.imha_kayitlari.find_one({}, {"_id": 0}, sort=[("tarih", -1)])
    return {"politikalar": out, "yer_tutucu": sk.SURE_YER_TUTUCU, "son_calisma": son}


@router.put("/politikalar/{tur}")
async def politika_guncelle(tur: str, body: SureGuncelle, current_user: dict = Depends(get_current_user)):
    _admin(current_user)
    p = await db.saklama_politikalari.find_one({"tur": tur}, {"_id": 0})
    if not p:
        raise HTTPException(status_code=404, detail="Veri türü bulunamadı")
    from datetime import datetime, timezone
    await db.saklama_politikalari.update_one({"tur": tur}, {"$set": {
        "sure_gun": body.sure_gun, "updated_at": datetime.now(timezone.utc).isoformat(),
        "updated_by": current_user.get("username")}})
    await db.denetim_kayitlari.insert_one({
        "id": __import__("uuid").uuid4().hex, "tip": "saklama_suresi_degisti", "tarih": datetime.now(timezone.utc).isoformat(),
        "actor_id": current_user["id"], "actor_username": current_user.get("username"), "veri_turu": tur,
        "onceki": p.get("sure_gun"), "yeni": body.sure_gun})
    return await db.saklama_politikalari.find_one({"tur": tur}, {"_id": 0})


@router.post("/calistir")
async def simdi_calistir(current_user: dict = Depends(get_current_user)):
    _admin(current_user)
    return await sk.calistir(db, "yonetici", current_user)


@router.get("/imha-kayitlari")
async def imha_kayitlari(limit: int = 50, current_user: dict = Depends(get_current_user)):
    _admin(current_user)
    return [k async for k in db.imha_kayitlari.find({}, {"_id": 0}).sort("tarih", -1).limit(min(max(limit, 1), 500))]
