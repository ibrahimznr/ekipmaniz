"""
Mekanik Tesisat Router — CRUD + default checklist + PDF (Türkçe font).

Firma izolasyonu: admin dışı kullanıcılar sadece kendi firmalarını görür.
Soft-delete: is_deleted=True ile silinir; trash router'ına (opsiyonel) sonra bağlanabilir.
RBAC: mekanik_view (listeleme/detay), mekanik_create (oluşturma/düzenleme/silme).
"""
import io
import logging
import re
import uuid
from datetime import datetime, timezone
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from database import db
from services.permissions import require_write_firma
from models.mekanik_tesisat import (
    MekanikTesisatCreate,
    MekanikTesisatUpdate,
    SECTION_KEYS,
    SECTION_LABELS,
)
from routers.auth import get_current_user
from services.permissions import require_permission
from services.rapor_pdf import _register_unicode_font

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/mekanik-tesisat", tags=["Mekanik Tesisat"])
COLLECTION = "mekanik_tesisat_inspections"


# ────────────────────── Varsayılan Checklist ──────────────────────

DEFAULT_CHECKLIST = {
    "sihhi": [
        ("SH-01", "Pis su ve atık su boru bağlantıları sızıntısız"),
        ("SH-02", "Temiz su tesisatı test basıncı sağlandı (10 bar / 30 dk)"),
        ("SH-03", "Vana, musluk ve batarya çalışması uygun"),
        ("SH-04", "Lavabo, klozet ve eviye montajı / sabitlemesi tamam"),
        ("SH-05", "Su sayacı ve dağıtım kolektörü etiketli"),
        ("SH-06", "Sıhhi tesisat giderleri ve sifonlar tıkanmaya karşı kontrol edildi"),
        ("SH-07", "Rezervuar ve klozet taharet musluğu çalışıyor"),
        ("SH-08", "Donma riskine karşı izolasyon yapılmış"),
    ],
    "isitma": [
        ("IS-01", "Kazan hidrostatik basınç testi tamam"),
        ("IS-02", "Baca bağlantısı ve sızdırmazlığı uygun"),
        ("IS-03", "Yakıt (gaz/sıvı) hattı vanaları ve emniyet ventili çalışıyor"),
        ("IS-04", "Sirkülasyon pompası, genleşme tankı ve otomatik hava alıcı aktif"),
        ("IS-05", "Kazan dairesi havalandırma menfezleri uygun"),
        ("IS-06", "Yakıt tankı etiketlemesi, taşma ve bariyer önlemi mevcut"),
        ("IS-07", "Sıcaklık ve basınç göstergeleri çalışır durumda"),
        ("IS-08", "Daire içi radyatör vanaları, hava purjörleri ve termostat çalışıyor"),
        ("IS-09", "Isı yalıtımı (boru, kazan, vana) uygun şekilde yapılmış"),
    ],
    "havalandirma": [
        ("HV-01", "Hava kanalları temiz ve sızdırmazlık uygun"),
        ("HV-02", "Fan devreye alma testi yapıldı (aspiratör / vantilatör)"),
        ("HV-03", "Filtre kirliliği kontrol edildi ve gerekliyse değiştirildi"),
        ("HV-04", "Klima iç ve dış ünite montajı titreşim kauçukları ile uygun"),
        ("HV-05", "Drenaj hattı ve kondens tahliyesi çalışıyor"),
        ("HV-06", "Damper ve menfez konumları doğru, hava dengesi sağlandı"),
        ("HV-07", "Islak hacim egzoz fanları çalışıyor"),
        ("HV-08", "Otopark CO sensörü / egzoz fanı entegrasyonu uygun (varsa)"),
    ],
    "yangin": [
        ("YT-01", "Yangın pompası ve jokey pompa periyodik testi yapıldı"),
        ("YT-02", "Sprinkler başlıkları temiz ve engelsiz (min. 45 cm)"),
        ("YT-03", "Yangın dolapları, hortum ve lans bağlantıları uygun"),
        ("YT-04", "Yangın hidrantı test basıncı sağlandı"),
        ("YT-05", "Yangın alarm, duman ve ısı detektörü testi tamam"),
        ("YT-06", "Yangın pompası dizel yakıtı yeterli (varsa)"),
        ("YT-07", "FM200 / CO2 söndürme sistemi (varsa) basınç kontrolü"),
        ("YT-08", "Yangın tesisatı elektrik panosu ve UPS beslemesi uygun"),
        ("YT-09", "Yangın suyu deposu seviyesi yeterli ve otomatik dolum çalışıyor"),
    ],
}


def _default_items() -> List[dict]:
    items: List[dict] = []
    for sec in SECTION_KEYS:
        for code, label in DEFAULT_CHECKLIST.get(sec, []):
            items.append({
                "section": sec,
                "code": code,
                "label": label,
                "result": "U",
                "aciklama": None,
            })
    return items


@router.get("/checklist/defaults")
async def get_default_checklist(current_user: dict = Depends(get_current_user)):
    """Frontend form varsayılan checklist'i isterken çağırır."""
    return {
        "sections": [{"key": k, "label": SECTION_LABELS[k]} for k in SECTION_KEYS],
        "items": _default_items(),
    }


# ────────────────────── Firma İzolasyonu ──────────────────────

def _firma_scope(current_user: dict) -> Optional[str]:
    from services.permissions import firma_scope
    return firma_scope(current_user)


# ────────────────────── CRUD ──────────────────────

@router.post("", status_code=201)
async def create_inspection(payload: MekanikTesisatCreate, current_user: dict = Depends(get_current_user)):
    require_permission(current_user, "mekanik_create")
    doc = payload.model_dump()
    # Varsayılan items boş geldiyse hazır listeyi yükle
    if not doc.get("items"):
        doc["items"] = _default_items()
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
    q: Optional[str] = Query(None, description="proje / blok / daire / kontrolör arama"),
    status: Optional[str] = None,
    current_user: dict = Depends(get_current_user),
):
    require_permission(current_user, "mekanik_view")
    query: dict = {"is_deleted": {"$ne": True}}
    firma = _firma_scope(current_user)
    if firma:
        query["firma_adi"] = firma
    if status:
        query["status"] = status
    if q:
        rx = {"$regex": re.escape(q), "$options": "i"}
        query["$or"] = [
            {"firma_adi": rx},
            {"project_adi": rx},
            {"blok_adi": rx},
            {"daire_no": rx},
            {"inspector_adi": rx},
        ]
    cursor = db[COLLECTION].find(query, {"_id": 0}).sort("created_at", -1).limit(500)
    return await cursor.to_list(500)


@router.get("/{inspection_id}")
async def get_inspection(inspection_id: str, current_user: dict = Depends(get_current_user)):
    require_permission(current_user, "mekanik_view")
    query = {"id": inspection_id, "is_deleted": {"$ne": True}}
    firma = _firma_scope(current_user)
    if firma:
        query["firma_adi"] = firma
    doc = await db[COLLECTION].find_one(query, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Kontrol kaydı bulunamadı")
    return doc


@router.put("/{inspection_id}")
async def update_inspection(
    inspection_id: str,
    payload: MekanikTesisatUpdate,
    current_user: dict = Depends(get_current_user),
):
    require_permission(current_user, "mekanik_create")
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
        raise HTTPException(status_code=404, detail="Kontrol kaydı bulunamadı")
    return await db[COLLECTION].find_one({"id": inspection_id}, {"_id": 0})


@router.delete("/{inspection_id}")
async def soft_delete_inspection(inspection_id: str, current_user: dict = Depends(get_current_user)):
    require_permission(current_user, "mekanik_create")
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
        raise HTTPException(status_code=404, detail="Kontrol kaydı bulunamadı")
    return {"ok": True}


# ────────────────────── PDF ──────────────────────

def _build_pdf(doc: dict) -> bytes:
    font_name, bold_font = _register_unicode_font()
    buf = io.BytesIO()
    pdf = SimpleDocTemplate(buf, pagesize=A4,
                            leftMargin=15 * mm, rightMargin=15 * mm,
                            topMargin=14 * mm, bottomMargin=14 * mm)
    base = getSampleStyleSheet()
    title_style = ParagraphStyle("Ti", parent=base["Title"], fontName=bold_font, fontSize=15,
                                 textColor=colors.HexColor("#0e7490"))
    h3_style = ParagraphStyle("H3", parent=base["Heading3"], fontName=bold_font, fontSize=11,
                              textColor=colors.HexColor("#1f2937"), spaceBefore=6, spaceAfter=3)
    normal_style = ParagraphStyle("No", parent=base["Normal"], fontName=font_name, fontSize=9, leading=12)
    story = []

    story.append(Paragraph("MEKANİK TESİSAT PERİYODİK KONTROL RAPORU", title_style))
    story.append(Spacer(1, 4 * mm))

    # Üst bilgi tablosu
    meta_rows = [
        ["Firma:", doc.get("firma_adi") or "-", "Proje:", doc.get("project_adi") or "-"],
        ["Blok:", doc.get("blok_adi") or "-", "Daire:", doc.get("daire_no") or "-"],
        ["Tarih:", doc.get("inspection_date") or "-", "Kontrolör:", doc.get("inspector_adi") or "-"],
        ["Durum:", doc.get("status") or "-", "Rapor No:", doc.get("id", "")[:8]],
    ]
    meta = Table(meta_rows, colWidths=[22 * mm, 60 * mm, 25 * mm, 73 * mm])
    meta.setStyle(TableStyle([
        ("GRID", (0, 0), (-1, -1), 0.3, colors.grey),
        ("BACKGROUND", (0, 0), (0, -1), colors.HexColor("#e5e7eb")),
        ("BACKGROUND", (2, 0), (2, -1), colors.HexColor("#e5e7eb")),
        ("FONTSIZE", (0, 0), (-1, -1), 9),
        ("FONTNAME", (0, 0), (-1, -1), font_name),
    ]))
    story.append(meta)
    story.append(Spacer(1, 6 * mm))

    # Bölüm bazlı checklist tabloları
    items = doc.get("items") or []
    for sec_key in SECTION_KEYS:
        sec_items = [it for it in items if it.get("section") == sec_key]
        if not sec_items:
            continue
        story.append(Paragraph(SECTION_LABELS[sec_key], h3_style))
        tbl_data = [["Kod", "Kontrol Maddesi", "Sonuç", "Açıklama"]]
        for it in sec_items:
            tbl_data.append([
                it.get("code") or "",
                it.get("label") or "",
                it.get("result") or "U",
                it.get("aciklama") or "",
            ])
        sec_tbl = Table(tbl_data, colWidths=[18 * mm, 95 * mm, 15 * mm, 52 * mm], repeatRows=1)
        cmds = [
            ("GRID", (0, 0), (-1, -1), 0.3, colors.grey),
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0e7490")),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("FONTSIZE", (0, 0), (-1, -1), 8),
            ("FONTNAME", (0, 0), (-1, -1), font_name),
            ("FONTNAME", (0, 0), (-1, 0), bold_font),
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("ALIGN", (2, 0), (2, -1), "CENTER"),
        ]
        for r_idx, it in enumerate(sec_items, 1):
            res = (it.get("result") or "U").upper()
            if res == "UD":
                cmds.append(("BACKGROUND", (2, r_idx), (2, r_idx), colors.HexColor("#ef4444")))
                cmds.append(("TEXTCOLOR", (2, r_idx), (2, r_idx), colors.white))
            elif res == "NA":
                cmds.append(("BACKGROUND", (2, r_idx), (2, r_idx), colors.HexColor("#9ca3af")))
                cmds.append(("TEXTCOLOR", (2, r_idx), (2, r_idx), colors.white))
            else:
                cmds.append(("BACKGROUND", (2, r_idx), (2, r_idx), colors.HexColor("#22c55e")))
                cmds.append(("TEXTCOLOR", (2, r_idx), (2, r_idx), colors.white))
        sec_tbl.setStyle(TableStyle(cmds))
        story.append(sec_tbl)
        story.append(Spacer(1, 4 * mm))

    # Serbest eksik/kusur listesi
    defects = doc.get("defects") or []
    if defects:
        story.append(Paragraph("Tespit Edilen Eksik / Kusurlar", h3_style))
        dd = [["#", "Bölüm", "Önem", "Açıklama"]]
        for i, d in enumerate(defects, 1):
            sec_lbl = SECTION_LABELS.get(d.get("section") or "", "-")
            dd.append([str(i), sec_lbl, d.get("severity") or "Orta", d.get("description") or ""])
        dtbl = Table(dd, colWidths=[10 * mm, 42 * mm, 20 * mm, 108 * mm], repeatRows=1)
        dtbl.setStyle(TableStyle([
            ("GRID", (0, 0), (-1, -1), 0.3, colors.grey),
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#b91c1c")),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("FONTSIZE", (0, 0), (-1, -1), 8),
            ("FONTNAME", (0, 0), (-1, -1), font_name),
            ("FONTNAME", (0, 0), (-1, 0), bold_font),
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ]))
        story.append(dtbl)
        story.append(Spacer(1, 4 * mm))

    # Genel notlar
    if doc.get("notes"):
        story.append(Paragraph("Genel Notlar", h3_style))
        story.append(Paragraph(doc["notes"], normal_style))
        story.append(Spacer(1, 4 * mm))

    story.append(Spacer(1, 8 * mm))
    story.append(Paragraph("Kontrolör İmzası: ______________________", normal_style))

    pdf.build(story)
    buf.seek(0)
    return buf.read()


@router.get("/{inspection_id}/pdf")
async def pdf_inspection(inspection_id: str, current_user: dict = Depends(get_current_user)):
    require_permission(current_user, "mekanik_view")
    query = {"id": inspection_id, "is_deleted": {"$ne": True}}
    firma = _firma_scope(current_user)
    if firma:
        query["firma_adi"] = firma
    doc = await db[COLLECTION].find_one(query, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Kontrol kaydı bulunamadı")
    try:
        pdf_bytes = _build_pdf(doc)
    except Exception as e:
        logger.exception("Mekanik Tesisat PDF build failed")
        raise HTTPException(status_code=500, detail=f"PDF üretilemedi: {e}")
    filename = f"mekanik-tesisat-{doc.get('id', 'rapor')[:8]}.pdf"
    return StreamingResponse(
        io.BytesIO(pdf_bytes),
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
