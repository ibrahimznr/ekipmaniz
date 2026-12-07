"""
Raf Inspection Router — Endüstriyel Raf Sistemleri Periyodik Kontrol CRUD + PDF.
"""
import base64
import io
import logging
import uuid
from datetime import datetime, timezone
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import (
    Image as RLImage,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

from database import db
from services.permissions import require_write_firma
from models.raf_inspection import RafInspectionCreate, RafInspectionUpdate
from routers.auth import get_current_user
from services.rapor_pdf import _register_unicode_font

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/raf-inspections", tags=["Raf Inspection"])

COLLECTION = "raf_inspections"

RISK_LABELS = {0: "Yeşil", 1: "Turuncu", 2: "Kırmızı"}
RISK_COLORS = {0: colors.HexColor("#22c55e"), 1: colors.HexColor("#f97316"), 2: colors.HexColor("#ef4444")}


def _firma_scope(current_user: dict) -> Optional[str]:
    """Merkezi `services.permissions.firma_scope` için ince sarıcı."""
    from services.permissions import firma_scope
    return firma_scope(current_user)


@router.post("", status_code=201)
async def create_inspection(payload: RafInspectionCreate, current_user: dict = Depends(get_current_user)):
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
    q: Optional[str] = Query(None, description="rack_no / firma / proje arama"),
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
        import re
        rx = {"$regex": re.escape(q), "$options": "i"}
        query["$or"] = [
            {"firma_adi": rx},
            {"project_adi": rx},
            {"inspector_adi": rx},
            {"technical_specs.section": rx},
        ]
    cursor = db[COLLECTION].find(query, {"_id": 0}).sort("created_at", -1).limit(500)
    return await cursor.to_list(500)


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
async def update_inspection(
    inspection_id: str,
    payload: RafInspectionUpdate,
    current_user: dict = Depends(get_current_user),
):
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
    doc = await db[COLLECTION].find_one({"id": inspection_id}, {"_id": 0})
    return doc


@router.delete("/{inspection_id}")
async def soft_delete_inspection(inspection_id: str, current_user: dict = Depends(get_current_user)):
    query = {"id": inspection_id, "is_deleted": {"$ne": True}}
    firma = _firma_scope(current_user)
    if firma:
        query["firma_adi"] = firma
    res = await db[COLLECTION].update_one(
        query,
        {"$set": {
            "is_deleted": True,
            "deleted_at": datetime.now(timezone.utc).isoformat(),
            "deleted_by": current_user.get("username"),
        }},
    )
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Rapor bulunamadı")
    return {"ok": True}


# ─────────────────────── PDF Çıktı ───────────────────────

def _build_pdf(doc: dict) -> bytes:
    """Tek bir muayene raporu için A4 landscape PDF üretir."""
    font_name, bold_font = _register_unicode_font()
    buf = io.BytesIO()
    pdf = SimpleDocTemplate(buf, pagesize=landscape(A4),
                            leftMargin=10 * mm, rightMargin=10 * mm,
                            topMargin=12 * mm, bottomMargin=12 * mm)
    base = getSampleStyleSheet()
    title_style = ParagraphStyle("Ti", parent=base["Title"], fontName=bold_font, fontSize=15)
    h3_style = ParagraphStyle("H3", parent=base["Heading3"], fontName=bold_font, fontSize=11)
    story: List = []

    # Başlık
    story.append(Paragraph("16. ENDÜSTRİYEL RAF SİSTEMLERİ PERİYODİK KONTROL RAPORU EK-01", title_style))

    meta_rows = [
        ["Firma:", doc.get("firma_adi") or "-", "Proje:", doc.get("project_adi") or "-"],
        ["Tarih:", doc.get("inspection_date") or "-", "Kontrolü Yapan:", doc.get("inspector_adi") or "-"],
        ["Durum:", doc.get("status") or "-", "Rapor No:", doc.get("id", "")[:8]],
    ]
    meta_tbl = Table(meta_rows, colWidths=[25 * mm, 90 * mm, 30 * mm, 100 * mm])
    meta_tbl.setStyle(TableStyle([
        ("GRID", (0, 0), (-1, -1), 0.3, colors.grey),
        ("BACKGROUND", (0, 0), (0, -1), colors.HexColor("#e5e7eb")),
        ("BACKGROUND", (2, 0), (2, -1), colors.HexColor("#e5e7eb")),
        ("FONTSIZE", (0, 0), (-1, -1), 9),
        ("FONTNAME", (0, 0), (-1, -1), font_name),
    ]))
    story.append(Spacer(1, 4 * mm))
    story.append(meta_tbl)
    story.append(Spacer(1, 6 * mm))

    # Teknik Özellikler
    ts = doc.get("technical_specs") or {}
    tech_rows = [
        ["Bölüm", ts.get("section") or "-", "Koridor Genişliği", f"{ts.get('aisle_width', '-')} cm"],
        ["Raf Sınıfı", ts.get("rack_class") or "-", "Ana Kolon Koruma Yüks.", f"{ts.get('main_column_protection_height', '-')} cm"],
        ["Raf Kat Sayısı", f"{ts.get('num_levels', '-')} adet", "Travers Boyu", f"{ts.get('traverse_length', '-')} cm"],
        ["Kolon Yüksekliği", f"{ts.get('column_height', '-')} mt", "Travers Genişliği", f"{ts.get('traverse_width', '-')} cm"],
        ["Travers Kapasitesi", f"{ts.get('traverse_capacity', '-')} kg", "Travers Derinliği", f"{ts.get('traverse_depth', '-')} cm"],
        ["Raf Palet Derinliği", f"{ts.get('pallet_depth', '-')} cm", "", ""],
    ]
    tech_tbl = Table(tech_rows, colWidths=[45 * mm, 70 * mm, 55 * mm, 75 * mm])
    tech_tbl.setStyle(TableStyle([
        ("GRID", (0, 0), (-1, -1), 0.3, colors.grey),
        ("BACKGROUND", (0, 0), (0, -1), colors.HexColor("#f3f4f6")),
        ("BACKGROUND", (2, 0), (2, -1), colors.HexColor("#f3f4f6")),
        ("FONTSIZE", (0, 0), (-1, -1), 9),
        ("FONTNAME", (0, 0), (-1, -1), font_name),
    ]))
    story.append(Paragraph("<b>Teknik Özellikler</b>", h3_style))
    story.append(tech_tbl)
    story.append(Spacer(1, 4 * mm))

    # Yerleşim Şeması (varsa base64 görsel)
    sketch = ts.get("layout_sketch_data") or ""
    if sketch.startswith("data:image/"):
        try:
            b64 = sketch.split(",", 1)[1]
            img_bytes = base64.b64decode(b64)
            img_buf = io.BytesIO(img_bytes)
            story.append(Paragraph("<b>Yerleşim Şeması</b>", h3_style))
            story.append(RLImage(img_buf, width=250 * mm, height=90 * mm))
            story.append(Spacer(1, 4 * mm))
        except Exception as e:
            logger.warning(f"Sketch decode failed: {e}")

    # Kontrol Listesi
    story.append(Paragraph("<b>Periyodik Kontrol Listesi</b>", h3_style))
    headers = ["Bölüm", "Raf No", "Kolon Def.", "Travers Sehim", "Travers Def.", "Yatay Kuşak", "Çapraz Kuşak", "Güv. Pimi", "Risk", "Açıklama"]
    data = [headers]
    ts_section = (doc.get("technical_specs") or {}).get("section") or ""
    for e in doc.get("entries", []):
        def mark(flag: bool) -> str:
            return "✗" if flag else "✓"
        risk_lv = e.get("risk_level", 0)
        data.append([
            ts_section,
            e.get("rack_no") or "",
            mark(e.get("has_column_deformation")),
            mark(e.get("has_traverse_deflection")),
            mark(e.get("has_traverse_deformation")),
            mark(e.get("has_horizontal_bracing_issue")),
            mark(e.get("has_diagonal_bracing_issue")),
            mark(e.get("has_safety_pin_issue")),
            RISK_LABELS.get(risk_lv, "?"),
            e.get("description") or "",
        ])

    col_widths = [22 * mm, 18 * mm, 20 * mm, 22 * mm, 22 * mm, 20 * mm, 20 * mm, 20 * mm, 20 * mm, 60 * mm]
    cl_tbl = Table(data, colWidths=col_widths, repeatRows=1)
    style_cmds = [
        ("GRID", (0, 0), (-1, -1), 0.3, colors.grey),
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1e40af")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("ALIGN", (0, 0), (-1, -1), "CENTER"),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("FONTSIZE", (0, 0), (-1, -1), 8),
        ("FONTNAME", (0, 0), (-1, -1), font_name),
        ("FONTNAME", (0, 0), (-1, 0), bold_font),
    ]
    # Risk sütununu renklendir
    for row_idx, e in enumerate(doc.get("entries", []), start=1):
        risk_lv = e.get("risk_level", 0)
        style_cmds.append(("BACKGROUND", (8, row_idx), (8, row_idx), RISK_COLORS.get(risk_lv, colors.white)))
        style_cmds.append(("TEXTCOLOR", (8, row_idx), (8, row_idx), colors.white))
    cl_tbl.setStyle(TableStyle(style_cmds))
    story.append(cl_tbl)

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

    filename = f"raf-kontrol-{doc.get('id', 'rapor')[:8]}.pdf"
    return StreamingResponse(
        io.BytesIO(pdf_bytes),
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
