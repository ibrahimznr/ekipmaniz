"""
G-Draft Router - Doğalgaz Röleve ve Çizim Modülü
- CRUD endpoints
- PDF üretimi (reportlab)
- Rapora otomatik ekleme
"""
from fastapi import APIRouter, HTTPException, Depends, Query
from fastapi.responses import FileResponse
from typing import List, Optional
from datetime import datetime, timezone
from pathlib import Path
import os
import base64
import logging
import io

from models.gdraft import GDraft, GDraftCreate, GDraftUpdate
from database import db
from routers.auth import get_current_user, get_optional_user
from services.permissions import apply_firma_scope, require_write_firma
from services.file_access import signed_path, verify_resource


def _with_signed_pdf(doc: dict) -> dict:
    """pdf_url'i süreli imzalı hale getirir (yeni sekmede Authorization başlığı gönderilemez)."""
    if doc and doc.get("id"):
        doc["pdf_url"] = signed_path(f"/api/gdraft/{doc['id']}/pdf")
    return doc


async def _gdraft_firma(user: dict, rapor_id: Optional[str]) -> Optional[str]:
    """G-Draft'ın firması: bağlı rapor kullanıcının firmasına ait olmalı (aksi 404)."""
    hedef = None
    if rapor_id:
        rapor = await db.raporlar.find_one(apply_firma_scope({"id": rapor_id}, user, "firma"), {"_id": 0, "firma": 1})
        if not rapor:
            raise HTTPException(status_code=404, detail="Rapor bulunamadı")
        hedef = rapor.get("firma")
    return require_write_firma(user, hedef)

router = APIRouter(prefix="/gdraft", tags=["G-Draft"])
logger = logging.getLogger(__name__)

# Upload directory for PDFs
UPLOAD_DIR = Path(__file__).parent.parent.parent / "uploads" / "gdraft"
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)


def _doc_to_obj(doc):
    if not doc:
        return None
    doc.pop("_id", None)
    return doc


@router.get("", response_model=List[dict])
async def list_gdrafts(rapor_id: Optional[str] = None, current_user: dict = Depends(get_current_user)):
    from services.permissions import require_permission
    require_permission(current_user, "gdraft_view")
    query = {}
    if rapor_id:
        query["rapor_id"] = rapor_id
    # Firma scope; firma_adi alanı olmayan eski kayıtlar yalnızca admin'e görünür (scripts/backfill_firma.py)
    apply_firma_scope(query, current_user)
    items = await db.gdrafts.find(query, {"_id": 0}).sort("created_at", -1).to_list(1000)
    # Strip large drawing data from list view to keep payload small
    for it in items:
        it.pop("drawing_data_url", None)
        _with_signed_pdf(it)
    return items


@router.get("/{gdraft_id}")
async def get_gdraft(gdraft_id: str, current_user: dict = Depends(get_current_user)):
    doc = await db.gdrafts.find_one(apply_firma_scope({"id": gdraft_id}, current_user), {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="G-Draft bulunamadı")
    return _with_signed_pdf(doc)


@router.post("")
async def create_gdraft(payload: GDraftCreate, current_user: dict = Depends(get_current_user)):
    from services.permissions import require_permission
    require_permission(current_user, "gdraft_create")
    firma_adi = await _gdraft_firma(current_user, payload.rapor_id)
    obj = GDraft(
        **payload.model_dump(),
        created_by=current_user.get("id"),
        created_by_username=current_user.get("username"),
    )
    doc = obj.model_dump()
    doc["firma_adi"] = firma_adi
    doc["created_at"] = doc["created_at"].isoformat()
    doc["updated_at"] = doc["updated_at"].isoformat()

    # Generate PDF
    try:
        pdf_path = await _generate_pdf(doc)
        doc["pdf_path"] = str(pdf_path)
        doc["pdf_url"] = f"/api/gdraft/{obj.id}/pdf"
    except Exception as e:
        logger.error(f"PDF generation failed: {e}")
        doc["pdf_path"] = None
        doc["pdf_url"] = None

    await db.gdrafts.insert_one(doc)

    # Attach to rapor if rapor_id provided
    if doc.get("rapor_id"):
        await db.raporlar.update_one(
            {"id": doc["rapor_id"]},
            {"$addToSet": {"gdraft_ids": obj.id}}
        )

    doc.pop("_id", None)
    return _with_signed_pdf(doc)


@router.put("/{gdraft_id}")
async def update_gdraft(gdraft_id: str, payload: GDraftUpdate, current_user: dict = Depends(get_current_user)):
    existing = await db.gdrafts.find_one(apply_firma_scope({"id": gdraft_id}, current_user), {"_id": 0})
    if not existing:
        raise HTTPException(status_code=404, detail="G-Draft bulunamadı")

    update_data = {k: v for k, v in payload.model_dump().items() if v is not None or k in ("symbols", "strokes")}
    update_data.pop("firma_adi", None)
    if "rapor_id" in update_data and update_data["rapor_id"] != existing.get("rapor_id"):
        # Başka firmanın raporuna bağlanamaz
        await _gdraft_firma(current_user, update_data["rapor_id"])
    update_data["updated_at"] = datetime.now(timezone.utc).isoformat()

    merged = {**existing, **update_data}

    # Re-generate PDF
    try:
        pdf_path = await _generate_pdf(merged)
        update_data["pdf_path"] = str(pdf_path)
        update_data["pdf_url"] = f"/api/gdraft/{gdraft_id}/pdf"
    except Exception as e:
        logger.error(f"PDF regeneration failed: {e}")

    await db.gdrafts.update_one({"id": gdraft_id}, {"$set": update_data})
    doc = await db.gdrafts.find_one({"id": gdraft_id}, {"_id": 0})
    return _with_signed_pdf(doc)


@router.delete("/{gdraft_id}")
async def delete_gdraft(gdraft_id: str, current_user: dict = Depends(get_current_user)):
    existing = await db.gdrafts.find_one(apply_firma_scope({"id": gdraft_id}, current_user), {"_id": 0})
    if not existing:
        raise HTTPException(status_code=404, detail="G-Draft bulunamadı")

    # Remove pdf file
    pdf_path = existing.get("pdf_path")
    if pdf_path and os.path.exists(pdf_path):
        try:
            os.remove(pdf_path)
        except Exception:
            pass

    # Detach from rapor
    if existing.get("rapor_id"):
        await db.raporlar.update_one(
            {"id": existing["rapor_id"]},
            {"$pull": {"gdraft_ids": gdraft_id}}
        )

    await db.gdrafts.delete_one({"id": gdraft_id})
    return {"message": "G-Draft silindi"}


@router.get("/{gdraft_id}/pdf")
async def get_gdraft_pdf(
    gdraft_id: str,
    exp: Optional[str] = Query(None),
    sig: Optional[str] = Query(None),
    current_user: Optional[dict] = Depends(get_optional_user),
):
    """PDF indirme. Süreli imzalı bağlantı (liste/detay yanıtındaki pdf_url) ya da Bearer token +
    firma kontrolü gerekir; ikisi de yoksa 401."""
    if verify_resource(f"/api/gdraft/{gdraft_id}/pdf", exp, sig):
        flt = {"id": gdraft_id}
    elif current_user is not None:
        flt = apply_firma_scope({"id": gdraft_id}, current_user)
    else:
        raise HTTPException(status_code=401, detail="Kimlik doğrulaması gerekli",
                            headers={"WWW-Authenticate": "Bearer"})
    doc = await db.gdrafts.find_one(flt, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="G-Draft bulunamadı")

    pdf_path = doc.get("pdf_path")
    if not pdf_path or not os.path.exists(pdf_path):
        # Generate on-demand
        try:
            pdf_path = await _generate_pdf(doc)
            await db.gdrafts.update_one(
                {"id": gdraft_id},
                {"$set": {"pdf_path": str(pdf_path)}}
            )
        except Exception as e:
            raise HTTPException(status_code=500, detail=f"PDF üretilemedi: {e}")

    filename = f"GDraft_{doc.get('rapor_no') or gdraft_id[:8]}.pdf"
    return FileResponse(pdf_path, media_type="application/pdf", filename=filename)


async def _generate_pdf(doc: dict) -> Path:
    """Generate PDF for G-Draft using reportlab"""
    from reportlab.lib.pagesizes import A4
    from reportlab.lib import colors
    from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
    from reportlab.lib.units import cm, mm
    from reportlab.platypus import (
        SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, Image as RLImage, PageBreak
    )
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont

    pdf_id = doc["id"]
    pdf_path = UPLOAD_DIR / f"{pdf_id}.pdf"

    # Try to register a Unicode-friendly font (Turkish characters)
    font_name = "Helvetica"
    bold_font = "Helvetica-Bold"
    font_candidates = [
        ("DejaVu", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
                   "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"),
        ("DejaVu", "/usr/share/fonts/dejavu/DejaVuSans.ttf",
                   "/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf"),
        ("Liberation", "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
                       "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf"),
        ("FreeSans", "/usr/share/fonts/truetype/freefont/FreeSans.ttf",
                     "/usr/share/fonts/truetype/freefont/FreeSansBold.ttf"),
    ]
    for fam, regular_path, bold_path in font_candidates:
        try:
            if os.path.exists(regular_path):
                pdfmetrics.registerFont(TTFont(fam, regular_path))
                font_name = fam
                if os.path.exists(bold_path):
                    bold_name = f"{fam}-Bold"
                    pdfmetrics.registerFont(TTFont(bold_name, bold_path))
                    bold_font = bold_name
                else:
                    bold_font = fam
                # Register bold mapping so <b> tags inside Paragraphs work
                try:
                    from reportlab.pdfbase.pdfmetrics import registerFontFamily
                    registerFontFamily(fam, normal=fam, bold=bold_font, italic=fam, boldItalic=bold_font)
                except Exception:
                    pass
                break
        except Exception:
            continue

    styles = getSampleStyleSheet()
    title_style = ParagraphStyle(
        "Title", parent=styles["Title"], fontName=font_name, fontSize=18, textColor=colors.HexColor("#1e40af")
    )
    h_style = ParagraphStyle(
        "H", parent=styles["Heading2"], fontName=font_name, fontSize=12, textColor=colors.HexColor("#1f2937")
    )
    n_style = ParagraphStyle("N", parent=styles["Normal"], fontName=font_name, fontSize=9)

    docpdf = SimpleDocTemplate(
        str(pdf_path), pagesize=A4,
        leftMargin=1.5 * cm, rightMargin=1.5 * cm, topMargin=1.2 * cm, bottomMargin=1.2 * cm,
    )

    story = []
    story.append(Paragraph("Ekipmanİz - G-Draft Doğalgaz Röleve Formu", title_style))
    if doc.get("rapor_no"):
        story.append(Paragraph(f"Bağlı Rapor: <b>{doc.get('rapor_no')}</b>", n_style))
    story.append(Spacer(1, 0.3 * cm))

    def yn(val):
        if val is True:
            return "Evet"
        if val is False:
            return "Hayır"
        return "-"

    def safe(v):
        return "-" if v is None or v == "" else str(v)

    # Section 1: Genel + Abone
    story.append(Paragraph("1. Abone ve Başvuru Bilgileri", h_style))
    data1 = [
        ["Tarih", safe(doc.get("tarih")), "Ölçüyü Alan", safe(doc.get("olcuyu_alan"))],
        ["Tesisat / Sayaç No", safe(doc.get("tesisat_sayac_no")), "Ad-Soyad", safe(doc.get("ad_soyad"))],
        ["Mahalle", safe(doc.get("mahalle")), "Cadde", safe(doc.get("cadde"))],
        ["Sokak", safe(doc.get("sokak")), "No", safe(doc.get("no"))],
        ["Kat Sayısı", safe(doc.get("kat_sayisi")), "Toplam Daire", safe(doc.get("toplam_daire_sayisi"))],
        ["Proje Tipi", safe(doc.get("proje_tipi")), "Abonelik Durumu", safe(doc.get("abonelik_durumu"))],
        ["Gaz Kesim Tarihi", safe(doc.get("gaz_kesim_tarihi")), "Gaz Açım Tarihi", safe(doc.get("gaz_acim_tarihi"))],
    ]
    t1 = Table(data1, colWidths=[3.5 * cm, 5.5 * cm, 3.5 * cm, 5 * cm])
    t1.setStyle(TableStyle([
        ("FONT", (0, 0), (-1, -1), font_name, 9),
        ("BACKGROUND", (0, 0), (0, -1), colors.HexColor("#eff6ff")),
        ("BACKGROUND", (2, 0), (2, -1), colors.HexColor("#eff6ff")),
        ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#cbd5e1")),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("LEFTPADDING", (0, 0), (-1, -1), 5),
        ("RIGHTPADDING", (0, 0), (-1, -1), 5),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
    ]))
    story.append(t1)
    story.append(Spacer(1, 0.4 * cm))

    # Section 2: Teknik Kontrol Listesi
    story.append(Paragraph("2. Teknik Kontrol Listesi", h_style))
    data2 = [
        ["Mahaller belirtildi mi?", yn(doc.get("mahaller_belirtildi"))],
        ["Pencereler ve menfezler gösterildi mi?", yn(doc.get("pencereler_menfezler_gosterildi"))],
        ["Mevcut hat tipi", safe(doc.get("mevcut_hat_tipi"))],
        ["Hat değişecek mi?", yn(doc.get("hat_degisecek_mi"))],
        ["Mutfak balkonu durumu", safe(doc.get("mutfak_balkonu"))],
        ["Cihaz tipi", safe(doc.get("cihaz_tipi"))],
        ["Baca çıkış yeri", safe(doc.get("baca_cikis_yeri"))],
        ["Baca tipi", safe(doc.get("baca_tipi"))],
    ]
    t2 = Table(data2, colWidths=[10 * cm, 7.5 * cm])
    t2.setStyle(TableStyle([
        ("FONT", (0, 0), (-1, -1), font_name, 9),
        ("BACKGROUND", (0, 0), (0, -1), colors.HexColor("#fef3c7")),
        ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#cbd5e1")),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("LEFTPADDING", (0, 0), (-1, -1), 6),
        ("RIGHTPADDING", (0, 0), (-1, -1), 6),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
    ]))
    story.append(t2)
    story.append(Spacer(1, 0.4 * cm))

    # Notlar
    if doc.get("ek_notlar"):
        story.append(Paragraph("Ek Notlar", h_style))
        story.append(Paragraph(safe(doc.get("ek_notlar")).replace("\n", "<br/>"), n_style))
        story.append(Spacer(1, 0.4 * cm))

    # Section 3: Çizim
    story.append(Paragraph("3. Dijital Çizim (G-Draft)", h_style))
    drawing_url = doc.get("drawing_data_url")
    img_added = False
    if drawing_url and drawing_url.startswith("data:image"):
        try:
            header, b64data = drawing_url.split(",", 1)
            img_bytes = base64.b64decode(b64data)
            img_io = io.BytesIO(img_bytes)
            rl_img = RLImage(img_io, width=17 * cm, height=11 * cm)
            story.append(rl_img)
            img_added = True
        except Exception as e:
            logger.warning(f"Could not embed drawing image: {e}")
    if not img_added:
        story.append(Paragraph("(Çizim verisi yok)", n_style))

    story.append(Spacer(1, 0.4 * cm))

    # Footer
    now = datetime.now(timezone.utc).strftime("%d-%m-%Y %H:%M")
    story.append(Paragraph(
        f"Oluşturan: {safe(doc.get('created_by_username'))} • Üretim: {now} UTC", n_style
    ))

    docpdf.build(story)
    return pdf_path
