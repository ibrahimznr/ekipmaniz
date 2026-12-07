"""
Mekanik Tesisat Faz 1 Router — Blok/Kat/Daire, Paftalar (revizyonlu), Pafta Notları (pin).

Endpoint prefix: /api/mek
  - /bloklar                            CRUD + duplicate-from-reference
  - /bloklar/generate-floors            (yardımcı: 3B+Z+3K+kat_yuksekligi'dan kat listesi üret)
  - /paftalar                           CRUD + revizyon ekle + dosya indir
  - /paftalar/{id}/rev                  POST yeni revizyon dosyası
  - /paftalar/{id}/rev/{rev_no}/dosya   GET dosya indir/görüntüle
  - /pafta-notlari                      CRUD (pin yönetimi)
  - /pafta-notlari/upload-foto          POST → storage_path döner (nota eklenir)
"""
import io
import os
import uuid
from datetime import datetime, timezone
from typing import List, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import Response

from database import db
from models.mek_pafta import (
    DISIPLIN_KEYS,
    MekBlokCreate,
    MekBlokUpdate,
    MekPaftaCreate,
    MekPaftaNotCreate,
    MekPaftaNotUpdate,
    MekPaftaUpdate,
    Revizyon,
)
from routers.auth import get_current_user
from services.object_storage import build_upload_path, get_object, put_object
from services.permissions import apply_firma_scope, require_permission, require_write_firma, scoped_proje
from services.file_access import assert_storage_access, register_upload, require_upload_firma

router = APIRouter(prefix="/api/mek", tags=["Mekanik Tesisat — Faz 1"])


MAX_UPLOAD_SIZE = 200 * 1024 * 1024  # 200 MB (rapor paftaları için ferah)


def _mime_from_ext(ext: str) -> str:
    return {
        "pdf": "application/pdf",
        "dwg": "application/acad",
        "dxf": "image/vnd.dxf",
        "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "jpg": "image/jpeg",
        "jpeg": "image/jpeg",
        "png": "image/png",
        "webp": "image/webp",
    }.get(ext.lower(), "application/octet-stream")


def _firma_scope(user: dict) -> Optional[str]:
    """Merkezi `services.permissions.firma_scope` için ince sarıcı (geriye dönük import adı)."""
    from services.permissions import firma_scope
    return firma_scope(user)


def _clean(doc: dict) -> dict:
    doc.pop("_id", None)
    return doc


# =====================================================
# BLOK / KAT / DAİRE
# =====================================================
def _default_floors(bodrum: int, zemin: bool, normal: int, kat_yuksekligi: float) -> List[dict]:
    """3B+Z+3K gibi kombinasyonlar için kat listesi üretir. Z = 0 kotu."""
    katlar: List[dict] = []
    sira = 0
    # Bodrumlar: 3B, 2B, 1B (üstten alta: en alt bodrum negatif en büyük kot)
    for i in range(bodrum, 0, -1):
        kot = -kat_yuksekligi * i
        katlar.append({"kod": f"{i}B", "ad": f"{i}. Bodrum Kat", "kot": round(kot, 2), "sira": sira})
        sira += 1
    if zemin:
        katlar.append({"kod": "Z", "ad": "Zemin Kat", "kot": 0.0, "sira": sira})
        sira += 1
    for i in range(1, normal + 1):
        kot = kat_yuksekligi * i
        katlar.append({"kod": f"{i}K", "ad": f"{i}. Kat", "kot": round(kot, 2), "sira": sira})
        sira += 1
    return katlar


@router.post("/bloklar/generate-floors")
async def generate_floors(
    bodrum: int = 0,
    zemin: bool = True,
    normal: int = 3,
    kat_yuksekligi: float = 2.91,
    user: dict = Depends(get_current_user),
):
    """Yardımcı: kat şablonundan katlar listesini önizle (DB'ye yazmaz)."""
    return {"katlar": _default_floors(bodrum, zemin, normal, kat_yuksekligi)}


@router.post("/bloklar", status_code=201)
async def create_blok(
    payload: MekBlokCreate,
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_blok_create")
    doc = payload.model_dump()
    doc["id"] = str(uuid.uuid4())
    proje = await scoped_proje(user, doc.get("proje_id"), {"_id": 0, "firma_adi": 1})
    doc["firma_adi"] = require_write_firma(user, proje.get("firma_adi"))
    doc["is_deleted"] = False
    doc["created_at"] = datetime.now(timezone.utc).isoformat()
    doc["updated_at"] = doc["created_at"]
    doc["created_by"] = user.get("username") or user.get("email")

    # Referans blok varsa katları/daireleri/aksları kopyala
    if doc.get("referans_blok_id"):
        ref = await db.mek_bloklar.find_one(
            apply_firma_scope({"id": doc["referans_blok_id"], "is_deleted": {"$ne": True}}, user)
        )
        if ref:
            if not doc.get("katlar"):
                doc["katlar"] = ref.get("katlar") or []
            if not doc.get("daireler"):
                doc["daireler"] = ref.get("daireler") or []
            if not doc.get("akslar") or (not doc["akslar"].get("dikey") and not doc["akslar"].get("yatay")):
                doc["akslar"] = ref.get("akslar") or {"dikey": [], "yatay": []}

    await db.mek_bloklar.insert_one(doc.copy())
    return _clean(doc)


@router.get("/bloklar")
async def list_bloklar(
    proje_id: Optional[str] = None,
    q: Optional[str] = None,
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_blok_view")
    scope = _firma_scope(user)
    flt: dict = {"is_deleted": {"$ne": True}}
    if proje_id:
        flt["proje_id"] = proje_id
    if scope:
        flt["firma_adi"] = scope
    if q:
        flt["$or"] = [
            {"blok_adi": {"$regex": q, "$options": "i"}},
            {"blok_tipi": {"$regex": q, "$options": "i"}},
        ]
    docs = await db.mek_bloklar.find(flt).sort("blok_adi", 1).to_list(500)
    return [_clean(d) for d in docs]


@router.get("/bloklar/{blok_id}")
async def get_blok(
    blok_id: str,
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_blok_view")
    flt = {"id": blok_id, "is_deleted": {"$ne": True}}
    scope = _firma_scope(user)
    if scope:
        flt["firma_adi"] = scope
    doc = await db.mek_bloklar.find_one(flt)
    if not doc:
        raise HTTPException(404, "Blok bulunamadı")
    return _clean(doc)


@router.put("/bloklar/{blok_id}")
async def update_blok(
    blok_id: str,
    payload: MekBlokUpdate,
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_blok_create")
    flt = {"id": blok_id, "is_deleted": {"$ne": True}}
    scope = _firma_scope(user)
    if scope:
        flt["firma_adi"] = scope
    update = {k: v for k, v in payload.model_dump(exclude_unset=True).items() if v is not None}
    if not update:
        raise HTTPException(400, "Güncellenecek alan yok")
    update["updated_at"] = datetime.now(timezone.utc).isoformat()
    r = await db.mek_bloklar.update_one(flt, {"$set": update})
    if r.matched_count == 0:
        raise HTTPException(404, "Blok bulunamadı")
    doc = await db.mek_bloklar.find_one(flt)
    return _clean(doc)


@router.delete("/bloklar/{blok_id}")
async def delete_blok(
    blok_id: str,
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_blok_create")
    flt = {"id": blok_id, "is_deleted": {"$ne": True}}
    scope = _firma_scope(user)
    if scope:
        flt["firma_adi"] = scope
    r = await db.mek_bloklar.update_one(flt, {"$set": {"is_deleted": True, "updated_at": datetime.now(timezone.utc).isoformat()}})
    if r.matched_count == 0:
        raise HTTPException(404, "Blok bulunamadı")
    return {"ok": True}


# =====================================================
# PAFTALAR
# =====================================================
@router.post("/paftalar", status_code=201)
async def create_pafta(
    payload: MekPaftaCreate,
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_pafta_create")
    if payload.disiplin not in DISIPLIN_KEYS:
        raise HTTPException(400, f"Geçersiz disiplin. Kabul edilen: {DISIPLIN_KEYS}")
    doc = payload.model_dump()
    doc["id"] = str(uuid.uuid4())
    proje = await scoped_proje(user, doc.get("proje_id"), {"_id": 0, "firma_adi": 1})
    doc["firma_adi"] = require_write_firma(user, proje.get("firma_adi"))
    doc["revizyonlar"] = []
    doc["gecerli_rev_no"] = None
    doc["is_deleted"] = False
    now = datetime.now(timezone.utc).isoformat()
    doc["created_at"] = now
    doc["updated_at"] = now
    doc["created_by"] = user.get("username") or user.get("email")
    await db.mek_paftalar.insert_one(doc.copy())
    return _clean(doc)


@router.get("/paftalar")
async def list_paftalar(
    proje_id: Optional[str] = None,
    blok_id: Optional[str] = None,
    disiplin: Optional[str] = None,
    q: Optional[str] = None,
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_pafta_view")
    scope = _firma_scope(user)
    flt: dict = {"is_deleted": {"$ne": True}}
    if proje_id:
        flt["proje_id"] = proje_id
    if disiplin:
        flt["disiplin"] = disiplin
    if blok_id:
        flt["blok_idleri"] = blok_id
    if scope:
        flt["firma_adi"] = scope
    if q:
        flt["$or"] = [
            {"pafta_adi": {"$regex": q, "$options": "i"}},
            {"pafta_no": {"$regex": q, "$options": "i"}},
        ]
    docs = await db.mek_paftalar.find(flt).sort("created_at", -1).to_list(1000)
    return [_clean(d) for d in docs]


@router.get("/paftalar/{pafta_id}")
async def get_pafta(
    pafta_id: str,
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_pafta_view")
    flt = {"id": pafta_id, "is_deleted": {"$ne": True}}
    scope = _firma_scope(user)
    if scope:
        flt["firma_adi"] = scope
    doc = await db.mek_paftalar.find_one(flt)
    if not doc:
        raise HTTPException(404, "Pafta bulunamadı")
    return _clean(doc)


@router.put("/paftalar/{pafta_id}")
async def update_pafta(
    pafta_id: str,
    payload: MekPaftaUpdate,
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_pafta_create")
    flt = {"id": pafta_id, "is_deleted": {"$ne": True}}
    scope = _firma_scope(user)
    if scope:
        flt["firma_adi"] = scope
    update = {k: v for k, v in payload.model_dump(exclude_unset=True).items() if v is not None}
    if not update:
        raise HTTPException(400, "Güncellenecek alan yok")
    update["updated_at"] = datetime.now(timezone.utc).isoformat()
    r = await db.mek_paftalar.update_one(flt, {"$set": update})
    if r.matched_count == 0:
        raise HTTPException(404, "Pafta bulunamadı")
    doc = await db.mek_paftalar.find_one(flt)
    return _clean(doc)


@router.delete("/paftalar/{pafta_id}")
async def delete_pafta(
    pafta_id: str,
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_pafta_create")
    flt = {"id": pafta_id, "is_deleted": {"$ne": True}}
    scope = _firma_scope(user)
    if scope:
        flt["firma_adi"] = scope
    r = await db.mek_paftalar.update_one(flt, {"$set": {"is_deleted": True, "updated_at": datetime.now(timezone.utc).isoformat()}})
    if r.matched_count == 0:
        raise HTTPException(404, "Pafta bulunamadı")
    return {"ok": True}


@router.post("/paftalar/{pafta_id}/rev")
async def add_revizyon(
    pafta_id: str,
    file: UploadFile = File(...),
    rev_no: Optional[str] = Form(None),
    rev_tarihi: Optional[str] = Form(None),
    aciklama: Optional[str] = Form(None),
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_pafta_create")
    flt = {"id": pafta_id, "is_deleted": {"$ne": True}}
    scope = _firma_scope(user)
    if scope:
        flt["firma_adi"] = scope
    pafta = await db.mek_paftalar.find_one(flt)
    if not pafta:
        raise HTTPException(404, "Pafta bulunamadı")

    content = await file.read()
    if len(content) > MAX_UPLOAD_SIZE:
        raise HTTPException(413, f"Dosya boyutu {MAX_UPLOAD_SIZE // (1024 * 1024)} MB'dan büyük olamaz")

    ext = (file.filename or "dosya").rsplit(".", 1)[-1].lower()
    allowed = {"pdf", "dwg", "dxf", "docx", "xlsx", "jpg", "jpeg", "png", "webp"}
    if ext not in allowed:
        raise HTTPException(400, f"Dosya türü desteklenmiyor. Kabul: {sorted(allowed)}")

    file_id = str(uuid.uuid4())
    storage_filename = f"{file_id}.{ext}"
    storage_path = build_upload_path(storage_filename)
    put_result = put_object(storage_path, content, file.content_type or _mime_from_ext(ext))
    if not put_result:
        raise HTTPException(500, "Dosya storage'a yüklenemedi")

    stored = put_result.get("path") or storage_path
    # Rev no auto
    revler = pafta.get("revizyonlar") or []
    next_rev = rev_no or f"Rev-{len(revler)}"

    rev = Revizyon(
        rev_no=next_rev,
        rev_tarihi=rev_tarihi,
        aciklama=aciklama,
        dosya_id=file_id,
        dosya_adi=file.filename or storage_filename,
        dosya_turu=ext,
        boyut=len(content),
        storage_path=stored,
        yukleyen=user.get("username") or user.get("email"),
    ).model_dump()

    await db.mek_paftalar.update_one(
        {"id": pafta_id},
        {
            "$push": {"revizyonlar": rev},
            "$set": {"gecerli_rev_no": next_rev, "updated_at": datetime.now(timezone.utc).isoformat()},
        },
    )
    return {"ok": True, "rev": rev}


@router.get("/paftalar/{pafta_id}/rev/{rev_no}/dosya")
async def download_rev(
    pafta_id: str,
    rev_no: str,
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_pafta_view")
    flt = {"id": pafta_id, "is_deleted": {"$ne": True}}
    scope = _firma_scope(user)
    if scope:
        flt["firma_adi"] = scope
    pafta = await db.mek_paftalar.find_one(flt)
    if not pafta:
        raise HTTPException(404, "Pafta bulunamadı")
    rev = next((r for r in (pafta.get("revizyonlar") or []) if r.get("rev_no") == rev_no), None)
    if not rev:
        raise HTTPException(404, "Revizyon bulunamadı")
    sp = rev.get("storage_path")
    if not sp:
        raise HTTPException(404, "Dosya storage yolu yok")
    got = get_object(sp)
    if not got:
        raise HTTPException(404, "Dosya storage'da bulunamadı")
    data, ct = got
    disp = f'inline; filename="{rev.get("dosya_adi") or "pafta"}"'
    return Response(
        content=data,
        media_type=rev.get("dosya_turu") and _mime_from_ext(rev["dosya_turu"]) or ct,
        headers={"Content-Disposition": disp, "Cache-Control": "private, max-age=600"},
    )


# =====================================================
# PAFTA NOTLARI (Pin)
# =====================================================
@router.post("/pafta-notlari", status_code=201)
async def create_not(
    payload: MekPaftaNotCreate,
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_pafta_create")
    # Pafta firma sahipliğini doğrula
    scope = _firma_scope(user)
    pflt = {"id": payload.pafta_id, "is_deleted": {"$ne": True}}
    if scope:
        pflt["firma_adi"] = scope
    pafta = await db.mek_paftalar.find_one(pflt)
    if not pafta:
        raise HTTPException(404, "Pafta bulunamadı")

    doc = payload.model_dump()
    doc["id"] = str(uuid.uuid4())
    doc["firma_adi"] = pafta.get("firma_adi")
    doc["is_deleted"] = False
    doc["created_at"] = datetime.now(timezone.utc).isoformat()
    doc["updated_at"] = doc["created_at"]
    doc["created_by"] = user.get("username") or user.get("email")
    await db.mek_pafta_notlari.insert_one(doc.copy())
    return _clean(doc)


@router.get("/pafta-notlari")
async def list_notlar(
    pafta_id: str,
    rev_no: Optional[str] = None,
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_pafta_view")
    scope = _firma_scope(user)
    pflt = {"id": pafta_id, "is_deleted": {"$ne": True}}
    if scope:
        pflt["firma_adi"] = scope
    pafta = await db.mek_paftalar.find_one(pflt)
    if not pafta:
        raise HTTPException(404, "Pafta bulunamadı")

    flt: dict = {"pafta_id": pafta_id, "is_deleted": {"$ne": True}}
    if rev_no:
        flt["rev_no"] = rev_no
    docs = await db.mek_pafta_notlari.find(flt).sort("created_at", -1).to_list(500)
    return [_clean(d) for d in docs]


@router.put("/pafta-notlari/{not_id}")
async def update_not(
    not_id: str,
    payload: MekPaftaNotUpdate,
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_pafta_create")
    scope = _firma_scope(user)
    flt = {"id": not_id, "is_deleted": {"$ne": True}}
    if scope:
        flt["firma_adi"] = scope
    update = {k: v for k, v in payload.model_dump(exclude_unset=True).items() if v is not None}
    if not update:
        raise HTTPException(400, "Güncellenecek alan yok")
    update["updated_at"] = datetime.now(timezone.utc).isoformat()
    r = await db.mek_pafta_notlari.update_one(flt, {"$set": update})
    if r.matched_count == 0:
        raise HTTPException(404, "Not bulunamadı")
    doc = await db.mek_pafta_notlari.find_one(flt)
    return _clean(doc)


@router.delete("/pafta-notlari/{not_id}")
async def delete_not(
    not_id: str,
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_pafta_create")
    scope = _firma_scope(user)
    flt = {"id": not_id, "is_deleted": {"$ne": True}}
    if scope:
        flt["firma_adi"] = scope
    r = await db.mek_pafta_notlari.update_one(flt, {"$set": {"is_deleted": True, "updated_at": datetime.now(timezone.utc).isoformat()}})
    if r.matched_count == 0:
        raise HTTPException(404, "Not bulunamadı")
    return {"ok": True}


@router.post("/pafta-notlari/upload-foto")
async def upload_foto(
    file: UploadFile = File(...),
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_pafta_create")
    """Nota eklenecek fotoğrafı storage'a yükler ve referansını döner."""
    require_upload_firma(user)
    content = await file.read()
    if len(content) > 30 * 1024 * 1024:  # 30 MB
        raise HTTPException(413, "Fotoğraf boyutu 30 MB'dan büyük olamaz")
    ext = (file.filename or "foto.jpg").rsplit(".", 1)[-1].lower()
    if ext not in {"jpg", "jpeg", "png", "webp"}:
        raise HTTPException(400, "Sadece JPG/PNG/WEBP")
    file_id = str(uuid.uuid4())
    storage_filename = f"{file_id}.{ext}"
    storage_path = build_upload_path(storage_filename)
    put_result = put_object(storage_path, content, file.content_type or _mime_from_ext(ext))
    if not put_result:
        raise HTTPException(500, "Fotoğraf yüklenemedi")
    stored = put_result.get("path") or storage_path
    await register_upload(user, stored, "mek_pafta_notu_foto")
    return {
        "dosya_id": file_id,
        "storage_path": stored,
        "url": f"/api/mek/pafta-notlari/foto?p={stored}",
    }


@router.get("/pafta-notlari/foto")
async def get_foto(
    p: str = Query(..., description="storage_path"),
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_pafta_view")
    await assert_storage_access(user, p, [("mek_pafta_notlari", ["fotograflar.storage_path"])])
    got = get_object(p)
    if not got:
        raise HTTPException(404, "Fotoğraf bulunamadı")
    data, ct = got
    return Response(content=data, media_type=ct or "image/jpeg", headers={"Cache-Control": "private, max-age=600"})
