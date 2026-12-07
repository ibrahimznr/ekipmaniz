"""Fire Extinguisher Router — CRUD + PDF."""
import io
import logging
import re
import uuid
from datetime import datetime, timezone
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from database import db
from services.permissions import require_write_firma
from models.fire_extinguisher import FireExtInspectionCreate, FireExtInspectionUpdate
from routers.auth import get_current_user
from services.rapor_pdf import _register_unicode_font

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/fire-extinguishers", tags=["Fire Extinguisher"])
COLLECTION = "fire_ext_inspections"


def _firma_scope(current_user: dict) -> Optional[str]:
    from services.permissions import firma_scope
    return firma_scope(current_user)


@router.post("", status_code=201)
async def create_inspection(payload: FireExtInspectionCreate, current_user: dict = Depends(get_current_user)):
    doc = payload.model_dump()
    doc["id"] = str(uuid.uuid4())
    now = datetime.now(timezone.utc).isoformat()
    doc["created_at"] = now
    doc["updated_at"] = now
    doc["created_by"] = current_user.get("username") or current_user.get("email")
    doc["is_deleted"] = False
    # Firma izolasyonu (deny-by-default): non-admin daima kendi firmasına yazar; firmasızsa 403
    doc["firma_adi"] = require_write_firma(current_user, doc.get("firma_adi"))
    await db[COLLECTION].insert_one(doc)
    doc.pop("_id", None)
    return doc


@router.get("")
async def list_inspections(
    q: Optional[str] = Query(None),
    status: Optional[str] = None,
    current_user: dict = Depends(get_current_user),
):
    query: dict = {"is_deleted": {"$ne": True}}
    firma = _firma_scope(current_user)
    if firma:
        query["firma_adi"] = firma
    if status:
        query["status"] = status
    if q:
        rx = {"$regex": re.escape(q), "$options": "i"}
        query["$or"] = [{"firma_adi": rx}, {"project_adi": rx}, {"inspector_adi": rx}]
    return await db[COLLECTION].find(query, {"_id": 0}).sort("created_at", -1).limit(500).to_list(500)


@router.get("/{inspection_id}")
async def get_inspection(inspection_id: str, current_user: dict = Depends(get_current_user)):
    query = {"id": inspection_id, "is_deleted": {"$ne": True}}
    firma = _firma_scope(current_user)
    if firma:
        query["firma_adi"] = firma
    doc = await db[COLLECTION].find_one(query, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Rapor bulunamadı")
    return doc


@router.put("/{inspection_id}")
async def update_inspection(inspection_id: str, payload: FireExtInspectionUpdate, current_user: dict = Depends(get_current_user)):
    query = {"id": inspection_id, "is_deleted": {"$ne": True}}
    firma = _firma_scope(current_user)
    if firma:
        query["firma_adi"] = firma
    update = {k: v for k, v in payload.model_dump(exclude_none=True).items()}
    if "firma_adi" in update:  # kayıt başka firmaya taşınamaz
        update["firma_adi"] = require_write_firma(current_user, update["firma_adi"])
    update["updated_at"] = datetime.now(timezone.utc).isoformat()
    res = await db[COLLECTION].update_one(query, {"$set": update})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Rapor bulunamadı")
    return await db[COLLECTION].find_one({"id": inspection_id}, {"_id": 0})


@router.delete("/{inspection_id}")
async def soft_delete_inspection(inspection_id: str, current_user: dict = Depends(get_current_user)):
    query = {"id": inspection_id, "is_deleted": {"$ne": True}}
    firma = _firma_scope(current_user)
    if firma:
        query["firma_adi"] = firma
    res = await db[COLLECTION].update_one(
        query,
        {"$set": {"is_deleted": True, "deleted_at": datetime.now(timezone.utc).isoformat(), "deleted_by": current_user.get("username")}},
    )
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Rapor bulunamadı")
    return {"ok": True}


# ─────────────────────── PDF ───────────────────────

CHECK_COLS = [
    ("Mühür/Basınç", "muhur_basinc_durumu"),
    ("Hortum/Lans", "hortum_lans"),
    ("Hasar/Korozyon", "hasar_korozayon_sizdirmazlik"),
    ("Uygun Tip", "tipine_uygun_bulundurulma"),
    ("Bulunduğu Yer", "bulundugu_yer"),
    ("Mesafe ≤25m", "tupe_ulasma_mesafesi"),
    ("Duvar Montajı", "duvara_baglanti_montaj"),
    ("Kalite Belg.", "kalite_belgesi"),
]


def _build_pdf(doc: dict) -> bytes:
    font_name, bold_font = _register_unicode_font()
    buf = io.BytesIO()
    pdf = SimpleDocTemplate(buf, pagesize=landscape(A4),
                            leftMargin=10 * mm, rightMargin=10 * mm,
                            topMargin=12 * mm, bottomMargin=12 * mm)
    base = getSampleStyleSheet()
    title_style = ParagraphStyle("Ti", parent=base["Title"], fontName=bold_font, fontSize=15)
    normal_style = ParagraphStyle("No", parent=base["Normal"], fontName=font_name, fontSize=9)
    story = []
    story.append(Paragraph("YANGIN SÖNDÜRME CİHAZLARI PERİYODİK KONTROL RAPORU", title_style))

    meta = Table([
        ["Firma:", doc.get("firma_adi") or "-", "Proje:", doc.get("project_adi") or "-"],
        ["Tarih:", doc.get("inspection_date") or "-", "Kontrolör:", doc.get("inspector_adi") or "-"],
        ["Durum:", doc.get("status") or "-", "Rapor No:", doc.get("id", "")[:8]],
    ], colWidths=[25 * mm, 90 * mm, 30 * mm, 100 * mm])
    meta.setStyle(TableStyle([
        ("GRID", (0, 0), (-1, -1), 0.3, colors.grey),
        ("BACKGROUND", (0, 0), (0, -1), colors.HexColor("#e5e7eb")),
        ("BACKGROUND", (2, 0), (2, -1), colors.HexColor("#e5e7eb")),
        ("FONTSIZE", (0, 0), (-1, -1), 9),
        ("FONTNAME", (0, 0), (-1, -1), font_name),
    ]))
    story.append(Spacer(1, 4 * mm))
    story.append(meta)
    story.append(Spacer(1, 6 * mm))

    # Yangın tüpü tablosu
    headers = ["Sıra", "Seri No", "Bölüm", "YSC Tipi", "İmalatçı", "Kg"] + [c[0] for c in CHECK_COLS] + ["Sonuç", "Açıklama"]
    data = [headers]
    for idx, it in enumerate(doc.get("items", []), 1):
        row = [
            str(it.get("sira_no") or idx),
            it.get("seri_no") or "",
            it.get("ilgili_bolum") or "",
            it.get("ysc_tipi") or "",
            it.get("imalatci") or "",
            str(it.get("agirlik_kg") or ""),
        ]
        for _, key in CHECK_COLS:
            row.append("✓" if it.get(key) else "✗")
        row.append(it.get("genel_sonuc") or "U")
        row.append(it.get("aciklama") or "")
        data.append(row)

    widths = [10, 22, 28, 18, 22, 10] + [16] * len(CHECK_COLS) + [14, 50]
    col_widths = [w * mm for w in widths]
    tbl = Table(data, colWidths=col_widths, repeatRows=1)
    cmds = [
        ("GRID", (0, 0), (-1, -1), 0.3, colors.grey),
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#b91c1c")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("ALIGN", (0, 0), (-1, -1), "CENTER"),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("FONTSIZE", (0, 0), (-1, -1), 7),
        ("FONTNAME", (0, 0), (-1, -1), font_name),
        ("FONTNAME", (0, 0), (-1, 0), bold_font),
    ]
    for r_idx, it in enumerate(doc.get("items", []), 1):
        if (it.get("genel_sonuc") or "U") == "UD":
            cmds.append(("BACKGROUND", (-2, r_idx), (-2, r_idx), colors.HexColor("#ef4444")))
            cmds.append(("TEXTCOLOR", (-2, r_idx), (-2, r_idx), colors.white))
        else:
            cmds.append(("BACKGROUND", (-2, r_idx), (-2, r_idx), colors.HexColor("#22c55e")))
            cmds.append(("TEXTCOLOR", (-2, r_idx), (-2, r_idx), colors.white))
    tbl.setStyle(TableStyle(cmds))
    story.append(tbl)
    story.append(Spacer(1, 10 * mm))
    story.append(Paragraph("Kontrolör İmzası: ______________________", normal_style))

    pdf.build(story)
    buf.seek(0)
    return buf.read()


@router.get("/{inspection_id}/pdf")
async def pdf_inspection(inspection_id: str, current_user: dict = Depends(get_current_user)):
    query = {"id": inspection_id, "is_deleted": {"$ne": True}}
    firma = _firma_scope(current_user)
    if firma:
        query["firma_adi"] = firma
    doc = await db[COLLECTION].find_one(query, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Rapor bulunamadı")
    try:
        pdf_bytes = _build_pdf(doc)
    except Exception as e:
        logger.exception("PDF build failed")
        raise HTTPException(status_code=500, detail=f"PDF üretilemedi: {e}")
    filename = f"yangin-tupu-{doc.get('id', 'rapor')[:8]}.pdf"
    return StreamingResponse(
        io.BytesIO(pdf_bytes),
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
