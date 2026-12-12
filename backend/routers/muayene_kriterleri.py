"""
Muayene kriteri şablonları — kategori ve ekipman türü (alt kategori) başına hazır kriter listesi.

Yönetim yalnız platform admin. Ekipman formu (`/bul`) giriş yapmış her kullanıcıya açık: şablon
firma verisi değil, global içeriktir (kategoriler gibi). Eşleşme: önce kategori + ekipman türü,
yoksa kategorinin genel şablonu (alt_kategori boş).
"""
from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from database import db
from routers.auth import get_current_user

router = APIRouter(prefix="/muayene-kriter-sablonlari", tags=["Muayene Kriter Şablonları"])


def _admin(user: dict):
    if user.get("role") != "admin":
        raise HTTPException(403, "Bu işlem için yetkiniz yok")


class SablonGirdi(BaseModel):
    kategori: str = Field(..., min_length=1, max_length=200)
    alt_kategori: Optional[str] = Field(None, max_length=200)   # boş → kategorinin genel şablonu
    kriterler: List[str] = Field(..., max_length=200)


def _temizle(g: SablonGirdi) -> dict:
    kategori = g.kategori.strip()
    alt = (g.alt_kategori or "").strip() or None
    kriterler, gorulen = [], set()
    for k in g.kriterler:
        k = " ".join((k or "").split())
        if not k:
            continue
        if len(k) > 500:
            raise HTTPException(422, "Bir kriter en fazla 500 karakter olabilir")
        if k.lower() not in gorulen:
            gorulen.add(k.lower())
            kriterler.append(k)
    if not kategori:
        raise HTTPException(422, "Kategori zorunlu")
    if not kriterler:
        raise HTTPException(422, "En az bir kriter girin")
    return {"kategori": kategori, "alt_kategori": alt, "kriterler": kriterler}


@router.get("")
async def listele(current_user: dict = Depends(get_current_user)):
    _admin(current_user)
    rows = await db.muayene_kriter_sablonlari.find({}, {"_id": 0}).to_list(2000)
    return sorted(rows, key=lambda r: (r["kategori"].lower(), (r.get("alt_kategori") or "").lower()))


@router.get("/bul")
async def bul(kategori: str, alt_kategori: Optional[str] = None, current_user: dict = Depends(get_current_user)):
    """Ekipman formu için: kategori + ekipman türü şablonu, yoksa kategorinin genel şablonu, yoksa null."""
    alt = (alt_kategori or "").strip() or None
    s = None
    if alt:
        s = await db.muayene_kriter_sablonlari.find_one({"kategori": kategori, "alt_kategori": alt}, {"_id": 0})
    if not s:
        s = await db.muayene_kriter_sablonlari.find_one({"kategori": kategori, "alt_kategori": None}, {"_id": 0})
    return {"sablon": s}


@router.put("")
async def kaydet(g: SablonGirdi, current_user: dict = Depends(get_current_user)):
    """Kategori + ekipman türü için şablonu oluşturur ya da değiştirir (ikili benzersiz)."""
    _admin(current_user)
    d = _temizle(g)
    simdi = datetime.now(timezone.utc).isoformat()
    mevcut = await db.muayene_kriter_sablonlari.find_one(
        {"kategori": d["kategori"], "alt_kategori": d["alt_kategori"]}, {"_id": 0, "id": 1})
    if mevcut:
        await db.muayene_kriter_sablonlari.update_one(
            {"id": mevcut["id"]}, {"$set": {"kriterler": d["kriterler"], "updated_at": simdi,
                                            "updated_by": current_user.get("id")}})
        sid = mevcut["id"]
    else:
        sid = str(uuid.uuid4())
        await db.muayene_kriter_sablonlari.insert_one({
            "id": sid, **d, "created_at": simdi, "created_by": current_user.get("id"), "updated_at": simdi})
    return await db.muayene_kriter_sablonlari.find_one({"id": sid}, {"_id": 0})


@router.delete("/{sablon_id}")
async def sil(sablon_id: str, current_user: dict = Depends(get_current_user)):
    _admin(current_user)
    r = await db.muayene_kriter_sablonlari.delete_one({"id": sablon_id})
    if not r.deleted_count:
        raise HTTPException(404, "Şablon bulunamadı")
    return {"silindi": True}
