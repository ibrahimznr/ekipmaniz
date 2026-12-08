"""Mekanik İmalat Faz 2 Router — /api/mek-imalat"""
import io
import uuid
from datetime import datetime, timezone, timedelta
from typing import Annotated, List, Optional
from services.cakisma import cakisma_kontrol

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import Response, StreamingResponse
from reportlab.lib import colors
from reportlab.lib.pagesizes import A3, A4, landscape
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Image as RLImage, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from database import db
from models.mek_imalat import (
    IMALAT_DURUMLARI,
    IMALAT_DURUM_LABELS,
    MekIsKalemiCreate,
    MekIsKalemiUpdate,
    MekImalatUpsert,
    VaziyetKonumUpdate,
)
from routers.auth import get_current_user
from services.object_storage import build_upload_path, get_object, put_object
from services.permissions import apply_firma_scope, require_permission, require_write_firma, scoped_proje
from services.file_access import assert_storage_access, register_upload, require_upload_firma
from services.rapor_pdf import _register_unicode_font

router = APIRouter(prefix="/api/mek-imalat", tags=["Mekanik İmalat (Faz 2)"])


# =====================================================
# Varsayılan İş Kalemi Şablonu
# =====================================================
DEFAULT_IS_KALEMLERI = [
    # (grup, ad, seviye, birim)
    ("Pis su", "Temel borulaması (döşeme altı)", "blok", "adet"),
    ("Pis su", "Bodrum tavan altı yatay hatlar", "kat", "m"),
    ("Pis su", "Pis su kolonları", "blok", "adet"),
    ("Pis su", "Daire içi pis su tesisatı", "daire", "daire"),
    ("Pis su", "Rögar bağlantıları", "blok", "adet"),
    ("Yağmur suyu", "Yağmur kolonları", "blok", "adet"),
    ("Yağmur suyu", "Çatı süzgeç bağlantıları", "blok", "adet"),
    ("Yağmur suyu", "Bodrum bağlantıları", "blok", "adet"),
    ("Temiz su", "Sayaç grubu ve dağıtım hatları", "blok", "adet"),
    ("Temiz su", "Temiz su kolonları", "blok", "adet"),
    ("Temiz su", "Daire içi temiz/sıcak su tesisatı", "daire", "daire"),
    ("Isıtma", "Isıtma kolonları", "blok", "adet"),
    ("Isıtma", "Kollektör dolabı", "daire", "daire"),
    ("Isıtma", "Döşeme içi ısıtma boruları", "daire", "daire"),
    ("Isıtma", "Radyatör ve havlupan montajı", "daire", "daire"),
    ("Kazan ve baca", "Kazan montajı", "daire", "daire"),
    ("Kazan ve baca", "Baca montajı", "blok", "adet"),
    ("Vitrifiye ve armatür", "Vitrifiye montajı", "daire", "daire"),
    ("Vitrifiye ve armatür", "Armatür montajı", "daire", "daire"),
    ("Vitrifiye ve armatür", "Duşakabin", "daire", "daire"),
    ("Yangın", "Yangın dolabı kolonları", "blok", "adet"),
    ("Yangın", "Yangın dolabı montajı", "kat", "adet"),
    ("Havalandırma", "Banyo/WC aspiratörleri", "daire", "daire"),
    ("Havalandırma", "Havalandırma kanalları", "kat", "m"),
    ("Merkezi sistemler", "Hidrofor dairesi", "blok", "adet"),
    ("Merkezi sistemler", "Kazan dairesi", "blok", "adet"),
    ("Merkezi sistemler", "Güneş enerjisi sistemi", "blok", "adet"),
    ("Test ve yalıtım", "Basınç testleri", "kat", "nokta"),
    ("Test ve yalıtım", "Yalıtım", "kat", "m"),
]


def _firma_scope(user: dict) -> Optional[str]:
    from services.permissions import firma_scope
    return firma_scope(user)


def _clean(d: dict) -> dict:
    d.pop("_id", None)
    # pydantic alias "not" ↔ not_alan — serialize with real key
    if "not_alan" in d:
        d["not"] = d.pop("not_alan")
    return d


def _mime_from_ext(ext: str) -> str:
    return {"jpg": "image/jpeg", "jpeg": "image/jpeg", "png": "image/png", "webp": "image/webp",
            "pdf": "application/pdf"}.get(ext.lower(), "application/octet-stream")


async def _seed_defaults(proje_id: str, firma_adi: Optional[str]):
    """Boş projeye varsayılan iş kalemlerini ekler."""
    now = datetime.now(timezone.utc).isoformat()
    docs = []
    for i, (grup, ad, sev, birim) in enumerate(DEFAULT_IS_KALEMLERI):
        docs.append({
            "id": str(uuid.uuid4()),
            "proje_id": proje_id,
            "firma_adi": firma_adi,
            "ad": ad,
            "grup": grup,
            "uygulama_seviyesi": sev,
            "birim": birim,
            "sira": i,
            "aktif": True,
            "is_deleted": False,
            "created_at": now,
            "updated_at": now,
        })
    if docs:
        await db.mek_is_kalemleri.insert_many(docs)


# =====================================================
# İŞ KALEMLERİ
# =====================================================
@router.get("/is-kalemleri")
async def list_is_kalemleri(
    proje_id: str,
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_imalat_view")
    scope = _firma_scope(user)
    flt: dict = {"proje_id": proje_id, "is_deleted": {"$ne": True}}
    if scope:
        flt["firma_adi"] = scope
    docs = await db.mek_is_kalemleri.find(flt).sort("sira", 1).to_list(500)
    # auto-seed: if proje_id's list is empty and user can create, seed
    if not docs and (user.get("role") == "admin" or user.get("permissions", {}).get("mek_imalat_create")):
        proje = await db.projeler.find_one(apply_firma_scope({"id": proje_id}, user), {"_id": 0, "firma_adi": 1})
        if proje:
            await _seed_defaults(proje_id, proje.get("firma_adi"))
        docs = await db.mek_is_kalemleri.find(flt).sort("sira", 1).to_list(500)
    return [_clean(d) for d in docs]


@router.post("/is-kalemleri", status_code=201)
async def create_is_kalemi(
    payload: MekIsKalemiCreate,
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_imalat_create")
    doc = payload.model_dump()
    doc["id"] = str(uuid.uuid4())
    proje = await scoped_proje(user, doc.get("proje_id"), {"_id": 0, "firma_adi": 1})
    doc["firma_adi"] = require_write_firma(user, proje.get("firma_adi"))
    doc["is_deleted"] = False
    now = datetime.now(timezone.utc).isoformat()
    doc["created_at"] = now
    doc["updated_at"] = now
    await db.mek_is_kalemleri.insert_one(doc.copy())
    return _clean(doc)


@router.put("/is-kalemleri/{kid}")
async def update_is_kalemi(
    kid: str,
    payload: MekIsKalemiUpdate,
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_imalat_create")
    scope = _firma_scope(user)
    flt = {"id": kid, "is_deleted": {"$ne": True}}
    if scope:
        flt["firma_adi"] = scope
    update = {k: v for k, v in payload.model_dump(exclude_unset=True).items() if v is not None}
    if not update:
        raise HTTPException(400, "Güncellenecek alan yok")
    update["updated_at"] = datetime.now(timezone.utc).isoformat()
    r = await db.mek_is_kalemleri.update_one(flt, {"$set": update})
    if r.matched_count == 0:
        raise HTTPException(404, "İş kalemi bulunamadı")
    doc = await db.mek_is_kalemleri.find_one(flt)
    return _clean(doc)


@router.delete("/is-kalemleri/{kid}")
async def delete_is_kalemi(
    kid: str,
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_imalat_create")
    scope = _firma_scope(user)
    flt = {"id": kid, "is_deleted": {"$ne": True}}
    if scope:
        flt["firma_adi"] = scope
    r = await db.mek_is_kalemleri.update_one(flt, {"$set": {"is_deleted": True, "updated_at": datetime.now(timezone.utc).isoformat()}})
    if r.matched_count == 0:
        raise HTTPException(404, "İş kalemi bulunamadı")
    return {"ok": True}


# =====================================================
# İMALAT KAYITLARI
# =====================================================
def _key_match(payload) -> dict:
    """Aynı konum+iş kalemi için tek güncel kayıt kuralı."""
    k = {
        "proje_id": payload.proje_id,
        "blok_id": payload.blok_id,
        "is_kalemi_id": payload.is_kalemi_id,
        "is_deleted": {"$ne": True},
    }
    k["kat_kod"] = payload.kat_kod
    k["daire_no"] = payload.daire_no
    return k


@router.post("/kayitlar")
async def upsert_kayit(
    payload: MekImalatUpsert,
    user: dict = Depends(get_current_user),
    base_updated_at: Annotated[Optional[str], Query(description="Hücrenin okunduğu andaki updated_at; boş dize = hücre boştu")] = None,
):
    require_permission(user, "mek_imalat_create")
    if payload.durum not in IMALAT_DURUMLARI:
        raise HTTPException(400, f"Geçersiz durum. Kabul: {IMALAT_DURUMLARI}")
    if payload.yuzde is not None and (payload.yuzde < 0 or payload.yuzde > 100):
        raise HTTPException(400, "yuzde 0..100 aralığında olmalı")

    now = datetime.now(timezone.utc).isoformat()
    key = _key_match(payload)
    # Firma izolasyonu: non-admin başka firmanın kaydını upsert ile ezemesin
    scope = _firma_scope(user)
    if scope:
        key["firma_adi"] = scope
    existing = await db.mek_imalat_kayitlari.find_one(key)
    cakisma_kontrol(existing, base_updated_at)
    actor = user.get("username") or user.get("email")

    gecmis_entry = {
        "tarih": now,
        "kullanici": actor,
        "eski_durum": existing["durum"] if existing else None,
        "yeni_durum": payload.durum,
        "yuzde": payload.yuzde,
        "not_": payload.not_,
    }

    body = payload.model_dump(by_alias=True, exclude_none=True)
    # alias "not" is top-level; migrate to not_alan for DB (keep both)
    if "not" in body:
        body["not_alan"] = body.pop("not")

    if existing:
        update = {**body, "updated_at": now}
        await db.mek_imalat_kayitlari.update_one(
            {"id": existing["id"]},
            {"$set": update, "$push": {"gecmis": gecmis_entry}},
        )
        doc = await db.mek_imalat_kayitlari.find_one({"id": existing["id"]})
    else:
        proje = await scoped_proje(user, payload.proje_id, {"_id": 0, "firma_adi": 1})
        doc = {
            **body,
            "id": str(uuid.uuid4()),
            "firma_adi": require_write_firma(user, proje.get("firma_adi")),
            "is_deleted": False,
            "created_at": now,
            "updated_at": now,
            "created_by": actor,
            "gecmis": [gecmis_entry],
            "fotograflar": body.get("fotograflar") or [],
        }
        await db.mek_imalat_kayitlari.insert_one(doc.copy())
    return _clean(doc)


@router.get("/kayitlar")
async def list_kayitlar(
    proje_id: str,
    blok_id: Optional[str] = None,
    kat_kod: Optional[str] = None,
    daire_no: Optional[str] = None,
    is_kalemi_id: Optional[str] = None,
    tarih_from: Optional[str] = None,
    tarih_to: Optional[str] = None,
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_imalat_view")
    scope = _firma_scope(user)
    flt: dict = {"proje_id": proje_id, "is_deleted": {"$ne": True}}
    if scope:
        flt["firma_adi"] = scope
    if blok_id:
        flt["blok_id"] = blok_id
    if kat_kod:
        flt["kat_kod"] = kat_kod
    if daire_no:
        flt["daire_no"] = daire_no
    if is_kalemi_id:
        flt["is_kalemi_id"] = is_kalemi_id
    if tarih_from or tarih_to:
        rng = {}
        if tarih_from:
            rng["$gte"] = tarih_from
        if tarih_to:
            rng["$lte"] = tarih_to
        flt["updated_at"] = rng
    docs = await db.mek_imalat_kayitlari.find(flt).sort("updated_at", -1).to_list(5000)
    return [_clean(d) for d in docs]


@router.delete("/kayitlar/{kid}")
async def delete_kayit(
    kid: str,
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_imalat_create")
    scope = _firma_scope(user)
    flt = {"id": kid, "is_deleted": {"$ne": True}}
    if scope:
        flt["firma_adi"] = scope
    r = await db.mek_imalat_kayitlari.update_one(flt, {"$set": {"is_deleted": True, "updated_at": datetime.now(timezone.utc).isoformat()}})
    if r.matched_count == 0:
        raise HTTPException(404, "Kayıt bulunamadı")
    return {"ok": True}


# Blok ilerleme özeti: her is_kalemi için ortalama yüzde
@router.get("/ilerleme")
async def blok_ilerleme(
    proje_id: str,
    is_kalemi_id: Optional[str] = None,
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_imalat_view")
    scope = _firma_scope(user)
    flt: dict = {"proje_id": proje_id, "is_deleted": {"$ne": True}}
    if scope:
        flt["firma_adi"] = scope
    if is_kalemi_id:
        flt["is_kalemi_id"] = is_kalemi_id

    # Group by blok_id → avg yuzde + state counts
    pipeline = [
        {"$match": flt},
        {"$group": {
            "_id": "$blok_id",
            "toplam_kayit": {"$sum": 1},
            "ort_yuzde": {"$avg": {"$ifNull": ["$yuzde", 0]}},
            "tamamlandi": {"$sum": {"$cond": [{"$eq": ["$durum", "Tamamlandi"]}, 1, 0]}},
            "kontrol": {"$sum": {"$cond": [{"$eq": ["$durum", "KontrolEdildi"]}, 1, 0]}},
            "devam": {"$sum": {"$cond": [{"$eq": ["$durum", "Devam"]}, 1, 0]}},
            "uygunsuz": {"$sum": {"$cond": [{"$eq": ["$durum", "Uygunsuz"]}, 1, 0]}},
        }},
    ]
    out = []
    async for g in db.mek_imalat_kayitlari.aggregate(pipeline):
        out.append({
            "blok_id": g["_id"],
            "toplam_kayit": g["toplam_kayit"],
            "ort_yuzde": round(g["ort_yuzde"] or 0, 1),
            "tamamlandi": g["tamamlandi"],
            "kontrol": g["kontrol"],
            "devam": g["devam"],
            "uygunsuz": g["uygunsuz"],
        })
    return out


# Fotoğraf yükleme
@router.post("/kayitlar/upload-foto")
async def upload_foto(
    file: UploadFile = File(...),
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_imalat_create")
    require_upload_firma(user)
    content = await file.read()
    if len(content) > 15 * 1024 * 1024:
        raise HTTPException(413, "Max 15 MB")
    ext = (file.filename or "foto.jpg").rsplit(".", 1)[-1].lower()
    if ext not in {"jpg", "jpeg", "png", "webp"}:
        raise HTTPException(400, "Sadece JPG/PNG/WEBP")
    file_id = str(uuid.uuid4())
    storage_filename = f"{file_id}.{ext}"
    storage_path = build_upload_path(storage_filename)
    put_result = put_object(storage_path, content, file.content_type or _mime_from_ext(ext))
    if not put_result:
        raise HTTPException(500, "Yüklenemedi")
    stored = put_result.get("path") or storage_path
    await register_upload(user, stored, "mek_imalat_foto")
    return {
        "dosya_id": file_id,
        "storage_path": stored,
        "url": f"/api/mek-imalat/foto?p={stored}",
    }


@router.get("/foto")
async def get_foto(
    p: str = Query(...),
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_imalat_view")
    await assert_storage_access(user, p, [("mek_imalat_kayitlari", ["fotograflar.storage_path"])])
    got = get_object(p)
    if not got:
        raise HTTPException(404, "Foto yok")
    data, ct = got
    return Response(content=data, media_type=ct or "image/jpeg", headers={"Cache-Control": "private, max-age=600"})


# =====================================================
# VAZİYET PLANI
# =====================================================
@router.get("/vaziyet")
async def get_vaziyet(
    proje_id: str,
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_imalat_view")
    scope = _firma_scope(user)
    flt = {"proje_id": proje_id}
    if scope:
        flt["firma_adi"] = scope
    doc = await db.mek_vaziyet_plan.find_one(flt)
    if not doc:
        return None
    return _clean(doc)


@router.post("/vaziyet/upload")
async def upload_vaziyet(
    proje_id: str = Form(...),
    file: UploadFile = File(...),
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_imalat_create")
    require_upload_firma(user)
    proje = await scoped_proje(user, proje_id, {"_id": 0, "firma_adi": 1})
    content = await file.read()
    if len(content) > 30 * 1024 * 1024:
        raise HTTPException(413, "Max 30 MB")
    ext = (file.filename or "plan.png").rsplit(".", 1)[-1].lower()
    if ext not in {"jpg", "jpeg", "png", "webp", "pdf"}:
        raise HTTPException(400, "JPG/PNG/PDF")
    file_id = str(uuid.uuid4())
    storage_filename = f"{file_id}.{ext}"
    storage_path = build_upload_path(storage_filename)
    r = put_object(storage_path, content, file.content_type or _mime_from_ext(ext))
    if not r:
        raise HTTPException(500, "Yüklenemedi")
    stored = r.get("path") or storage_path
    await register_upload(user, stored, "mek_vaziyet", proje.get("firma_adi"))
    now = datetime.now(timezone.utc).isoformat()
    scope = _firma_scope(user)
    flt = {"proje_id": proje_id}
    if scope:
        flt["firma_adi"] = scope
    existing = await db.mek_vaziyet_plan.find_one(flt)
    url = f"/api/mek-imalat/vaziyet/image?p={stored}"
    if existing:
        await db.mek_vaziyet_plan.update_one({"id": existing["id"]}, {
            "$set": {"dosya_id": file_id, "storage_path": stored, "url": url,
                     "dosya_adi": file.filename, "updated_at": now}
        })
        doc = await db.mek_vaziyet_plan.find_one({"id": existing["id"]})
    else:
        doc = {
            "id": str(uuid.uuid4()), "proje_id": proje_id,
            "firma_adi": require_write_firma(user, proje.get("firma_adi")),
            "dosya_id": file_id, "storage_path": stored, "url": url,
            "dosya_adi": file.filename, "blok_konumlari": [],
            "created_at": now, "updated_at": now,
        }
        await db.mek_vaziyet_plan.insert_one(doc.copy())
    return _clean(doc)


@router.get("/vaziyet/image")
async def get_vaziyet_image(
    p: str = Query(...),
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_imalat_view")
    await assert_storage_access(user, p, [("mek_vaziyet_plan", ["storage_path"])])
    got = get_object(p)
    if not got:
        raise HTTPException(404, "Görsel yok")
    data, ct = got
    return Response(content=data, media_type=ct or "image/png", headers={"Cache-Control": "private, max-age=600"})


@router.put("/vaziyet")
async def update_vaziyet_konumlari(
    proje_id: str,
    payload: VaziyetKonumUpdate,
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_imalat_create")
    scope = _firma_scope(user)
    flt = {"proje_id": proje_id}
    if scope:
        flt["firma_adi"] = scope
    konum = [k.model_dump() for k in payload.blok_konumlari]
    r = await db.mek_vaziyet_plan.update_one(flt, {
        "$set": {"blok_konumlari": konum, "updated_at": datetime.now(timezone.utc).isoformat()}
    })
    if r.matched_count == 0:
        raise HTTPException(404, "Önce vaziyet planı görseli yükleyin")
    doc = await db.mek_vaziyet_plan.find_one(flt)
    return _clean(doc)


# =====================================================
# RAPORLAR (günlük / haftalık)
# =====================================================
@router.get("/rapor/gunluk")
async def rapor_gunluk(
    proje_id: str,
    tarih: str = Query(..., description="YYYY-MM-DD"),
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_imalat_view")
    font_name, bold_font = _register_unicode_font()
    scope = _firma_scope(user)
    flt: dict = {
        "proje_id": proje_id, "is_deleted": {"$ne": True},
        "updated_at": {"$gte": f"{tarih}T00:00:00", "$lte": f"{tarih}T23:59:59.999999"},
    }
    if scope:
        flt["firma_adi"] = scope
    kayitlar = await db.mek_imalat_kayitlari.find(flt).sort("updated_at", 1).to_list(5000)
    # Ön yükleme: iş kalemleri ve bloklar
    kalem_ids = list({k["is_kalemi_id"] for k in kayitlar if k.get("is_kalemi_id")})
    kalemler = {k["id"]: k for k in await db.mek_is_kalemleri.find({"id": {"$in": kalem_ids}}).to_list(1000)}
    blok_ids = list({k["blok_id"] for k in kayitlar if k.get("blok_id")})
    bloklar = {b["id"]: b for b in await db.mek_bloklar.find({"id": {"$in": blok_ids}}).to_list(1000)}

    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=landscape(A4),
                            leftMargin=10 * mm, rightMargin=10 * mm,
                            topMargin=12 * mm, bottomMargin=12 * mm)
    base = getSampleStyleSheet()
    title = ParagraphStyle("T", parent=base["Title"], fontName=bold_font, fontSize=15)
    normal = ParagraphStyle("N", parent=base["Normal"], fontName=font_name, fontSize=9)
    story = [Paragraph(f"MEKANİK İMALAT — GÜNLÜK SAHA RAPORU ({tarih})", title), Spacer(1, 4 * mm)]
    story.append(Paragraph(f"Kayıt sayısı: <b>{len(kayitlar)}</b>", normal))
    story.append(Spacer(1, 2 * mm))

    if not kayitlar:
        story.append(Paragraph("Bu tarihte kayıt yok.", normal))
    else:
        data = [["Blok", "Kat", "Daire", "İş Kalemi", "Durum", "Yüzde", "Ekip", "Not"]]
        for k in kayitlar:
            data.append([
                (bloklar.get(k.get("blok_id"), {}).get("blok_adi") or "-"),
                k.get("kat_kod") or "-",
                k.get("daire_no") or "-",
                (kalemler.get(k.get("is_kalemi_id"), {}).get("ad") or "-"),
                IMALAT_DURUM_LABELS.get(k.get("durum", ""), k.get("durum", "-")),
                f"%{k.get('yuzde') or 0}",
                k.get("ekip_veya_taseron") or "-",
                k.get("not_alan") or k.get("not") or "-",
            ])
        tbl = Table(data, colWidths=[20 * mm, 15 * mm, 18 * mm, 60 * mm, 28 * mm, 15 * mm, 35 * mm, 80 * mm], repeatRows=1)
        tbl.setStyle(TableStyle([
            ("GRID", (0, 0), (-1, -1), 0.3, colors.grey),
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0369a1")),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("FONTNAME", (0, 0), (-1, -1), font_name),
            ("FONTNAME", (0, 0), (-1, 0), bold_font),
            ("FONTSIZE", (0, 0), (-1, -1), 8),
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ]))
        story.append(tbl)

    doc.build(story)
    return StreamingResponse(
        io.BytesIO(buf.getvalue()),
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="imalat_gunluk_{tarih}.pdf"'},
    )


@router.get("/rapor/haftalik")
async def rapor_haftalik(
    proje_id: str,
    bitis: str = Query(..., description="YYYY-MM-DD — haftanın son günü"),
    user: dict = Depends(get_current_user),
):
    """Blok × iş kalemi ortalama yüzde + bir önceki haftaya göre delta."""
    require_permission(user, "mek_imalat_view")
    font_name, bold_font = _register_unicode_font()
    scope = _firma_scope(user)

    bitis_dt = datetime.fromisoformat(bitis)
    bir_hafta_once = bitis_dt - timedelta(days=7)
    iki_hafta_once = bitis_dt - timedelta(days=14)
    cutoff_now = bitis_dt.isoformat() + "T23:59:59"
    cutoff_prev = bir_hafta_once.isoformat() + "T23:59:59"

    async def _avg_map(cutoff: str):
        flt = {"proje_id": proje_id, "is_deleted": {"$ne": True}, "updated_at": {"$lte": cutoff}}
        if scope:
            flt["firma_adi"] = scope
        pipeline = [
            {"$match": flt},
            {"$group": {"_id": {"blok": "$blok_id", "kalem": "$is_kalemi_id"},
                        "ort": {"$avg": {"$ifNull": ["$yuzde", 0]}}}},
        ]
        out = {}
        async for g in db.mek_imalat_kayitlari.aggregate(pipeline):
            out[(g["_id"]["blok"], g["_id"]["kalem"])] = g["ort"] or 0
        return out

    curr = await _avg_map(cutoff_now)
    prev = await _avg_map(cutoff_prev)

    # Project bloklar ve kalemler
    bflt = {"proje_id": proje_id, "is_deleted": {"$ne": True}}
    kflt = {"proje_id": proje_id, "is_deleted": {"$ne": True}, "aktif": True}
    if scope:
        bflt["firma_adi"] = scope
        kflt["firma_adi"] = scope
    bloklar = await db.mek_bloklar.find(bflt).sort("blok_adi", 1).to_list(200)
    kalemler = await db.mek_is_kalemleri.find(kflt).sort("sira", 1).to_list(500)

    # PDF
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=landscape(A3),
                            leftMargin=10 * mm, rightMargin=10 * mm,
                            topMargin=12 * mm, bottomMargin=12 * mm)
    base = getSampleStyleSheet()
    title = ParagraphStyle("T", parent=base["Title"], fontName=bold_font, fontSize=16)
    normal = ParagraphStyle("N", parent=base["Normal"], fontName=font_name, fontSize=8)
    story = [Paragraph(f"MEKANİK İMALAT — HAFTALIK ÖZET ({bir_hafta_once.date()} → {bitis_dt.date()})", title),
             Spacer(1, 4 * mm)]

    # Transpose: rows = kalem, cols = bloklar (+ delta)
    header = ["İş Kalemi"] + [b["blok_adi"] for b in bloklar]
    data = [header]
    for kal in kalemler:
        row = [kal["ad"]]
        for b in bloklar:
            c = curr.get((b["id"], kal["id"]), 0)
            p = prev.get((b["id"], kal["id"]), 0)
            delta = c - p
            arrow = " ▲" if delta > 0 else (" ▼" if delta < 0 else "")
            cell = f"%{round(c)}{arrow}" if c else "—"
            row.append(cell)
        data.append(row)

    col_widths = [70 * mm] + [26 * mm] * len(bloklar)
    tbl = Table(data, colWidths=col_widths, repeatRows=1)
    tbl.setStyle(TableStyle([
        ("GRID", (0, 0), (-1, -1), 0.3, colors.grey),
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0369a1")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("FONTNAME", (0, 0), (-1, -1), font_name),
        ("FONTNAME", (0, 0), (-1, 0), bold_font),
        ("FONTSIZE", (0, 0), (-1, -1), 8),
        ("ALIGN", (1, 1), (-1, -1), "CENTER"),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
    ]))
    story.append(tbl)
    doc.build(story)
    return StreamingResponse(
        io.BytesIO(buf.getvalue()),
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="imalat_haftalik_{bitis}.pdf"'},
    )


# =====================================================
# VAZİYET A3 PDF ÇIKTI
# =====================================================
@router.get("/rapor/vaziyet-a3")
async def rapor_vaziyet_a3(
    proje_id: str,
    is_kalemi_id: str,
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_imalat_view")
    font_name, bold_font = _register_unicode_font()
    scope = _firma_scope(user)
    flt = {"proje_id": proje_id}
    if scope:
        flt["firma_adi"] = scope
    plan = await db.mek_vaziyet_plan.find_one(flt)
    if not plan or not plan.get("storage_path"):
        raise HTTPException(404, "Önce vaziyet planı yükleyin")
    kal = await db.mek_is_kalemleri.find_one({"id": is_kalemi_id, "is_deleted": {"$ne": True}})
    if not kal:
        raise HTTPException(404, "İş kalemi yok")

    # Blok ilerlemesi
    pipeline = [
        {"$match": {"proje_id": proje_id, "is_kalemi_id": is_kalemi_id, "is_deleted": {"$ne": True},
                    **({"firma_adi": scope} if scope else {})}},
        {"$group": {"_id": "$blok_id", "ort": {"$avg": {"$ifNull": ["$yuzde", 0]}}}},
    ]
    ilerleme = {g["_id"]: g["ort"] or 0 async for g in db.mek_imalat_kayitlari.aggregate(pipeline)}
    bloklar = {b["id"]: b for b in await db.mek_bloklar.find(
        {"proje_id": proje_id, "is_deleted": {"$ne": True}}).to_list(200)}

    got = get_object(plan["storage_path"])
    if not got:
        raise HTTPException(404, "Plan görseli alınamadı")
    img_bytes, _ct = got

    # Draw the image + polygons overlay using reportlab canvas
    from reportlab.pdfgen import canvas as rl_canvas
    buf = io.BytesIO()
    page_w, page_h = landscape(A3)
    c = rl_canvas.Canvas(buf, pagesize=landscape(A3))
    c.setFont(bold_font, 16)
    c.drawString(15 * mm, page_h - 15 * mm, f"VAZİYET PLANI — {kal['ad']}")
    c.setFont(font_name, 9)
    c.drawString(15 * mm, page_h - 22 * mm, f"Proje: {proje_id} • Tarih: {datetime.now(timezone.utc).date().isoformat()}")

    # Ana görsel alanı (sol)
    img_area = {"x": 15 * mm, "y": 30 * mm, "w": page_w - 90 * mm, "h": page_h - 50 * mm}
    from reportlab.lib.utils import ImageReader
    img_reader = ImageReader(io.BytesIO(img_bytes))
    c.drawImage(img_reader, img_area["x"], img_area["y"], img_area["w"], img_area["h"], preserveAspectRatio=True, mask="auto")

    # Blok poligonları
    def _color(pct):
        if pct >= 100:
            return colors.HexColor("#15803d")
        if pct >= 75:
            return colors.HexColor("#16a34a")
        if pct >= 25:
            return colors.HexColor("#ca8a04")
        if pct > 0:
            return colors.HexColor("#ea580c")
        return colors.HexColor("#9ca3af")

    for bk in plan.get("blok_konumlari", []):
        poly = bk.get("polygon") or []
        if len(poly) < 3:
            continue
        pct = ilerleme.get(bk["blok_id"], 0)
        c.setFillColor(_color(pct))
        c.setFillAlpha(0.6)
        path = c.beginPath()
        start = poly[0]
        path.moveTo(img_area["x"] + start[0] * img_area["w"], img_area["y"] + (1 - start[1]) * img_area["h"])
        for (px, py) in poly[1:]:
            path.lineTo(img_area["x"] + px * img_area["w"], img_area["y"] + (1 - py) * img_area["h"])
        path.close()
        c.drawPath(path, fill=1, stroke=0)
        # Label at centroid
        cx = sum(p[0] for p in poly) / len(poly)
        cy = sum(p[1] for p in poly) / len(poly)
        c.setFillAlpha(1.0)
        c.setFillColor(colors.white)
        c.setStrokeColor(colors.black)
        c.setFont(bold_font, 11)
        label = f"{bloklar.get(bk['blok_id'], {}).get('blok_adi', '?')}  %{round(pct)}"
        c.drawString(img_area["x"] + cx * img_area["w"] - 15, img_area["y"] + (1 - cy) * img_area["h"], label)

    # Efsane (sağ)
    lx = page_w - 70 * mm
    ly = page_h - 50 * mm
    c.setFillColor(colors.black)
    c.setFont(bold_font, 11)
    c.drawString(lx, ly, "Efsane")
    legend = [("Başlanmadı", "#9ca3af"), ("0-25%", "#ea580c"), ("25-75%", "#ca8a04"),
              ("75-100%", "#16a34a"), ("Tamamlandı", "#15803d")]
    for i, (lbl, hx) in enumerate(legend):
        y = ly - 8 - i * 7 * mm
        c.setFillColor(colors.HexColor(hx)); c.rect(lx, y - 3, 10, 10, fill=1, stroke=0)
        c.setFillColor(colors.black); c.setFont(font_name, 9)
        c.drawString(lx + 14, y, lbl)

    c.showPage(); c.save()
    return StreamingResponse(
        io.BytesIO(buf.getvalue()),
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="vaziyet_{is_kalemi_id}.pdf"'},
    )


# =====================================================
# QR Konum etiketleri (toplu A4)
# =====================================================
@router.get("/qr-etiketleri")
async def qr_etiketleri_pdf(
    blok_id: str,
    user: dict = Depends(get_current_user),
):
    """Blok için kat başına QR etiketleri (A4 — 2x4 grid)."""
    require_permission(user, "mek_imalat_view")
    import qrcode
    scope = _firma_scope(user)
    flt = {"id": blok_id, "is_deleted": {"$ne": True}}
    if scope:
        flt["firma_adi"] = scope
    blok = await db.mek_bloklar.find_one(flt)
    if not blok:
        raise HTTPException(404, "Blok yok")

    font_name, bold_font = _register_unicode_font()
    buf = io.BytesIO()
    from reportlab.pdfgen import canvas as rl_canvas
    c = rl_canvas.Canvas(buf, pagesize=A4)
    page_w, page_h = A4
    cols, rows = 2, 4
    cell_w = (page_w - 30 * mm) / cols
    cell_h = (page_h - 30 * mm) / rows
    i = 0
    for kat in sorted(blok.get("katlar") or [], key=lambda k: k.get("sira", 0)):
        if i and i % (cols * rows) == 0:
            c.showPage()
        col = (i % (cols * rows)) % cols
        row_idx = (i % (cols * rows)) // cols
        x0 = 15 * mm + col * cell_w
        y0 = page_h - 15 * mm - (row_idx + 1) * cell_h

        # QR data: deep link
        payload = f"MEKKONUM::{blok['proje_id']}::{blok_id}::{kat['kod']}"
        img = qrcode.make(payload)
        img_buf = io.BytesIO()
        img.save(img_buf, format="PNG")
        img_buf.seek(0)
        from reportlab.lib.utils import ImageReader
        qr_size = 55 * mm
        c.drawImage(ImageReader(img_buf), x0 + (cell_w - qr_size) / 2, y0 + 20 * mm, qr_size, qr_size)
        c.setFont(bold_font, 14)
        c.drawCentredString(x0 + cell_w / 2, y0 + 12 * mm, f"{blok['blok_adi']}  —  {kat.get('ad') or kat['kod']}")
        c.setFont(font_name, 9)
        c.drawCentredString(x0 + cell_w / 2, y0 + 5 * mm, "Mekanik imalat kaydı için QR'ı okutun")
        # cell border
        c.setStrokeColor(colors.grey); c.rect(x0, y0, cell_w, cell_h, stroke=1, fill=0)
        i += 1

    if i == 0:
        c.setFont(bold_font, 14); c.drawCentredString(page_w / 2, page_h / 2, "Bu blokta kat yok")
    c.showPage(); c.save()
    return StreamingResponse(
        io.BytesIO(buf.getvalue()),
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="qr_{blok["blok_adi"]}.pdf"'},
    )
