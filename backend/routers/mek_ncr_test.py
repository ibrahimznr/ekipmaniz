"""Mekanik NCR + Test Faz 3 Router — /api/mek-ncr, /api/mek-test"""
import io
import uuid
from datetime import datetime, timezone, timedelta
from typing import Annotated, List, Optional
from services.cakisma import cakisma_kontrol

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Response, UploadFile
from fastapi.responses import StreamingResponse
from openpyxl import Workbook
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.lib.utils import ImageReader
from reportlab.platypus import (
    Image as RLImage,
    PageBreak,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

from database import db
from models.mek_ncr_test import (
    BatchTestCreate,
    NcrCreate,
    NcrUpdate,
    TestKayitCreate,
    TestKayitUpdate,
    TestSablonCreate,
)
from routers.auth import get_current_user
from services.object_storage import get_object, put_object
from services.permissions import apply_firma_scope, assert_same_firma, require_permission, require_write_firma
from services.file_access import assert_storage_access, register_upload, require_upload_firma
from services.rapor_pdf import _register_unicode_font


router = APIRouter(prefix="/api", tags=["mekanik-ncr-test"])


# ========== Firma scope helper ==========

def _firma_scope(user: dict) -> Optional[str]:
    from services.permissions import firma_scope
    return firma_scope(user)


async def _project_firma(proje_id: str) -> Optional[str]:
    doc = await db.projeler.find_one({"id": proje_id}, {"firma_adi": 1})
    return (doc or {}).get("firma_adi")


# ========== Default test şablonları (ilk çağrıda seed) ==========

DEFAULT_TEST_SABLONLARI = [
    {
        "ad": "Temiz su tesisatı basınç testi",
        "alanlar": {"basinc_bar": True, "sure_dk": True, "baslangic_bitis": True, "manometre": True, "akiskan": "su"},
        "kontrol_maddeleri": [
            {"kod": "T1", "metin": "Tüm bağlantılar kontrol edildi, görsel sızıntı yok"},
            {"kod": "T2", "metin": "Test basıncı en az 10 bar'a yükseltildi"},
            {"kod": "T3", "metin": "En az 60 dk beklendi"},
            {"kod": "T4", "metin": "Basınç kaybı %5'ten azdır"},
        ],
    },
    {
        "ad": "Isıtma tesisatı basınç testi",
        "alanlar": {"basinc_bar": True, "sure_dk": True, "baslangic_bitis": True, "manometre": True, "akiskan": "su"},
        "kontrol_maddeleri": [
            {"kod": "I1", "metin": "Kazan izolasyonlu, test hattı açık"},
            {"kod": "I2", "metin": "Radyatör vanaları açık"},
            {"kod": "I3", "metin": "Bir atış hattı tahliyesi hazır"},
        ],
    },
    {
        "ad": "Pis su sızdırmazlık / akış testi",
        "alanlar": {"sure_dk": True, "akiskan": "su"},
        "kontrol_maddeleri": [
            {"kod": "P1", "metin": "Tapa ile kolonlar kapatıldı"},
            {"kod": "P2", "metin": "Üst noktadan su dolduruldu"},
            {"kod": "P3", "metin": "30 dk içinde sızıntı gözlenmedi"},
        ],
    },
    {
        "ad": "Baca sızdırmazlık testi",
        "alanlar": {"basinc_bar": True, "sure_dk": True, "manometre": True, "akiskan": "hava"},
        "kontrol_maddeleri": [
            {"kod": "B1", "metin": "Baca tüm bağlantı noktaları erişilebilir"},
            {"kod": "B2", "metin": "Baca üst/alt tapa yerinde"},
            {"kod": "B3", "metin": "Basınç düşüşü standart içinde"},
        ],
    },
    {
        "ad": "Yangın hattı basınç testi",
        "alanlar": {"basinc_bar": True, "sure_dk": True, "baslangic_bitis": True, "manometre": True, "akiskan": "su"},
        "kontrol_maddeleri": [
            {"kod": "Y1", "metin": "Test basıncı en az 16 bar"},
            {"kod": "Y2", "metin": "Hidrantlar sızdırmıyor"},
            {"kod": "Y3", "metin": "Hortum dolap bağlantıları sağlam"},
        ],
    },
]


async def _ensure_default_sablonlar(firma_adi: Optional[str]):
    count = await db.mek_test_sablonlari.count_documents(
        {"is_deleted": {"$ne": True}, "firma_adi": firma_adi} if firma_adi else {"is_deleted": {"$ne": True}}
    )
    if count:
        return
    now = datetime.now(timezone.utc).isoformat()
    for s in DEFAULT_TEST_SABLONLARI:
        await db.mek_test_sablonlari.insert_one({
            "id": str(uuid.uuid4()), "firma_adi": firma_adi,
            "aktif": True, "created_at": now, "updated_at": now,
            **s,
        })


# ==================== NCR Numarası ====================

async def _next_ncr_no(proje_id: str) -> str:
    year = datetime.now(timezone.utc).year
    prefix = f"MEK-NCR-{year}-"
    # son numarayı bul
    last = await db.mek_uygunsuzluklar.find_one(
        {"proje_id": proje_id, "uygunsuzluk_no": {"$regex": f"^{prefix}"}},
        sort=[("uygunsuzluk_no", -1)],
    )
    next_seq = 1
    if last:
        try:
            next_seq = int(last["uygunsuzluk_no"].split("-")[-1]) + 1
        except Exception:
            next_seq = 1
    return f"{prefix}{next_seq:03d}"


# ==================== NCR CRUD ====================

@router.post("/mek-ncr")
async def create_ncr(payload: NcrCreate, user: dict = Depends(get_current_user)):
    require_permission(user, "mek_ncr_create")
    if not await db.projeler.find_one({"id": payload.proje_id}, {"_id": 1}):
        raise HTTPException(404, "Proje bulunamadı")
    firma = await _project_firma(payload.proje_id)
    assert_same_firma(user, firma)
    yeni_id = str(uuid.uuid4())
    if payload.id:
        # İstemci kimliği: idempotent oluşturma (çevrimdışı kuyruk tekrar denemesi)
        try:
            yeni_id = str(uuid.UUID(payload.id))
        except ValueError:
            raise HTTPException(400, "Geçersiz id")
        mevcut = await db.mek_uygunsuzluklar.find_one({"id": yeni_id})
        if mevcut:
            if mevcut.get("firma_adi") != firma or mevcut.get("proje_id") != payload.proje_id:
                raise HTTPException(409, "id başka bir kayıtta kullanılıyor")
            mevcut.pop("_id", None)
            return mevcut
    now = datetime.now(timezone.utc).isoformat()
    ncr_no = await _next_ncr_no(payload.proje_id)
    doc = {
        "id": yeni_id,
        "uygunsuzluk_no": ncr_no,
        "proje_id": payload.proje_id,
        "firma_adi": firma,
        "baslik": payload.baslik,
        "aciklama": payload.aciklama,
        "konum": payload.konum.model_dump(),
        "dayanak": payload.dayanak.model_dump() if payload.dayanak else None,
        "onem": payload.onem,
        "sorumlu_firma": payload.sorumlu_firma,
        "sorumlu_kisi": payload.sorumlu_kisi,
        "termin_tarihi": payload.termin_tarihi,
        "durum": "Acik",
        "tespit_fotograflari": [p.model_dump() for p in (payload.tespit_fotograflari or [])],
        "kapanis_fotograflari": [],
        "kapanis_aciklamasi": None,
        "kapanis_tarihi": None,
        "kapatan": None,
        "gecmis": [{
            "tarih": now, "kullanici": user.get("email"),
            "eski_durum": None, "yeni_durum": "Acik", "not": "Oluşturuldu",
        }],
        "created_at": now, "updated_at": now, "created_by": user.get("email"),
        "is_deleted": False,
    }
    await db.mek_uygunsuzluklar.insert_one(doc)
    doc.pop("_id", None)
    return doc


@router.get("/mek-ncr")
async def list_ncr(
    proje_id: Optional[str] = Query(None),
    blok_id: Optional[str] = Query(None),
    durum: Optional[str] = Query(None),
    onem: Optional[str] = Query(None),
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_ncr_view")
    flt = {"is_deleted": {"$ne": True}}
    scope = _firma_scope(user)
    if scope:
        flt["firma_adi"] = scope
    if proje_id:
        flt["proje_id"] = proje_id
    if blok_id:
        flt["konum.blok_id"] = blok_id
    if durum:
        flt["durum"] = durum
    if onem:
        flt["onem"] = onem
    rows = await db.mek_uygunsuzluklar.find(flt).sort("created_at", -1).to_list(length=2000)
    for r in rows:
        r.pop("_id", None)
    return rows


@router.get("/mek-ncr/stats/summary")
async def ncr_stats(proje_id: Optional[str] = Query(None), user: dict = Depends(get_current_user)):
    require_permission(user, "mek_ncr_view")
    flt = {"is_deleted": {"$ne": True}}
    scope = _firma_scope(user)
    if scope:
        flt["firma_adi"] = scope
    if proje_id:
        flt["proje_id"] = proje_id
    bugun = datetime.now(timezone.utc).date().isoformat()
    total = await db.mek_uygunsuzluklar.count_documents(flt)
    acik = await db.mek_uygunsuzluklar.count_documents({**flt, "durum": {"$in": ["Acik", "Duzeltiliyor", "KontrolBekliyor"]}})
    kontrol_bekliyor = await db.mek_uygunsuzluklar.count_documents({**flt, "durum": "KontrolBekliyor"})
    overdue = await db.mek_uygunsuzluklar.count_documents({
        **flt, "durum": {"$ne": "Kapandi"}, "termin_tarihi": {"$lt": bugun, "$ne": None},
    })
    return {"total": total, "acik": acik, "kontrol_bekliyor": kontrol_bekliyor, "termin_gecen": overdue}


@router.put("/mek-ncr/{ncr_id}")
async def update_ncr(
    ncr_id: str, payload: NcrUpdate, user: dict = Depends(get_current_user),
    base_updated_at: Annotated[Optional[str], Query(description="Kaydın okunduğu andaki updated_at (çakışma kontrolü)")] = None,
):
    require_permission(user, "mek_ncr_create")
    # Alan bazlı doğrulama
    allowed_durum = {"Acik", "Duzeltiliyor", "KontrolBekliyor", "Kapandi"}
    # Arayüzün kullandığı "IsGuvenligi"; "Kritik" eski kayıtlar için kabul edilmeye devam eder
    allowed_onem = {"Dusuk", "Orta", "Yuksek", "IsGuvenligi", "Kritik"}
    if payload.durum is not None and payload.durum not in allowed_durum:
        raise HTTPException(400, f"Geçersiz durum. Kabul edilenler: {sorted(allowed_durum)}")
    if payload.onem is not None and payload.onem not in allowed_onem:
        raise HTTPException(400, f"Geçersiz önem. Kabul edilenler: {sorted(allowed_onem)}")
    flt = {"id": ncr_id, "is_deleted": {"$ne": True}}
    scope = _firma_scope(user)
    if scope:
        flt["firma_adi"] = scope
    existing = await db.mek_uygunsuzluklar.find_one(flt)
    if not existing:
        raise HTTPException(404, "Uygunsuzluk bulunamadı")
    cakisma_kontrol(existing, base_updated_at)
    now = datetime.now(timezone.utc).isoformat()
    upd = {k: v for k, v in payload.model_dump(exclude_unset=True).items() if v is not None}
    for arr_k in ("tespit_fotograflari", "kapanis_fotograflari"):
        if arr_k in upd:
            # pydantic'ten gelen liste zaten dict; dokümanla uyumlu
            pass
    # Konum / dayanak nested
    if "konum" in upd and hasattr(upd["konum"], "model_dump"):
        upd["konum"] = upd["konum"].model_dump()
    if "dayanak" in upd and hasattr(upd["dayanak"], "model_dump"):
        upd["dayanak"] = upd["dayanak"].model_dump()
    upd["updated_at"] = now
    # Durum geçişi geçmişine yaz
    push = None
    new_durum = upd.get("durum")
    if new_durum and new_durum != existing.get("durum"):
        hist = {
            "tarih": now, "kullanici": user.get("email"),
            "eski_durum": existing.get("durum"), "yeni_durum": new_durum,
            "not": "Durum güncellendi",
        }
        push = {"gecmis": hist}
        if new_durum == "Kapandi":
            upd["kapanis_tarihi"] = now
            upd["kapatan"] = user.get("email")
    update_ops = {"$set": upd}
    if push:
        update_ops["$push"] = push
    await db.mek_uygunsuzluklar.update_one(flt, update_ops)
    doc = await db.mek_uygunsuzluklar.find_one({"id": ncr_id})
    doc.pop("_id", None)
    return doc


@router.delete("/mek-ncr/{ncr_id}")
async def delete_ncr(ncr_id: str, user: dict = Depends(get_current_user)):
    require_permission(user, "mek_ncr_create")
    flt = {"id": ncr_id, "is_deleted": {"$ne": True}}
    scope = _firma_scope(user)
    if scope:
        flt["firma_adi"] = scope
    r = await db.mek_uygunsuzluklar.update_one(flt, {"$set": {"is_deleted": True, "updated_at": datetime.now(timezone.utc).isoformat()}})
    if r.matched_count == 0:
        raise HTTPException(404, "Uygunsuzluk bulunamadı")
    return {"ok": True}


# ==================== NCR Foto Upload ====================

@router.post("/mek-ncr/upload-foto")
async def upload_ncr_foto(file: UploadFile = File(...), user: dict = Depends(get_current_user)):
    require_permission(user, "mek_ncr_create")
    require_upload_firma(user)
    data = await file.read()
    if len(data) > 15 * 1024 * 1024:
        raise HTTPException(413, "Dosya 15MB'ı aşıyor")
    ext = (file.filename or "").split(".")[-1].lower() if "." in (file.filename or "") else "jpg"
    if ext not in ("jpg", "jpeg", "png", "webp"):
        raise HTTPException(400, "Sadece jpg/png/webp desteklenir")
    storage_path = f"mek_ncr/foto/{uuid.uuid4().hex}.{ext}"
    put_result = put_object(storage_path, data, file.content_type or "image/jpeg")
    if not put_result:
        raise HTTPException(500, "Fotoğraf yüklenemedi")
    storage_path = put_result.get("path") or storage_path
    await register_upload(user, storage_path, "mek_ncr_foto")
    return {"storage_path": storage_path, "url": f"/api/mek-ncr/foto?p={storage_path}"}


@router.get("/mek-ncr/foto")
async def get_ncr_foto(p: str = Query(...), user: dict = Depends(get_current_user)):
    require_permission(user, "mek_ncr_view")
    await assert_storage_access(user, p, [
        ("mek_uygunsuzluklar", ["tespit_fotograflari.storage_path", "kapanis_fotograflari.storage_path"]),
        ("mek_testler", ["fotograflar.storage_path"]),
    ])
    got = get_object(p)
    if not got:
        raise HTTPException(404, "Foto bulunamadı")
    data, ct = got
    return Response(content=data, media_type=ct or "image/jpeg", headers={"Cache-Control": "private, max-age=600"})


@router.get("/mek-ncr/{ncr_id}")
async def get_ncr(ncr_id: str, user: dict = Depends(get_current_user)):
    require_permission(user, "mek_ncr_view")
    flt = {"id": ncr_id, "is_deleted": {"$ne": True}}
    scope = _firma_scope(user)
    if scope:
        flt["firma_adi"] = scope
    doc = await db.mek_uygunsuzluklar.find_one(flt)
    if not doc:
        raise HTTPException(404, "Uygunsuzluk bulunamadı")
    doc.pop("_id", None)
    return doc


# ==================== NCR PDF (tutanak) ====================

async def _blok_info(blok_id: Optional[str]) -> str:
    if not blok_id:
        return "-"
    b = await db.mek_bloklar.find_one({"id": blok_id}, {"blok_adi": 1})
    return (b or {}).get("blok_adi") or "-"


def _ncr_pdf_bytes(doc: dict, font_name: str, bold_font: str, blok_adi: str, is_closure: bool = False) -> bytes:
    """Tek bir NCR için A4 portrait tutanak PDF."""
    buf = io.BytesIO()
    pdf = SimpleDocTemplate(buf, pagesize=A4, leftMargin=14 * mm, rightMargin=14 * mm, topMargin=14 * mm, bottomMargin=14 * mm)
    base = getSampleStyleSheet()
    title = ParagraphStyle("TT", parent=base["Title"], fontName=bold_font, fontSize=14)
    h3 = ParagraphStyle("H3", parent=base["Heading3"], fontName=bold_font, fontSize=11)
    p = ParagraphStyle("P", parent=base["Normal"], fontName=font_name, fontSize=10, leading=13)
    small = ParagraphStyle("S", parent=base["Normal"], fontName=font_name, fontSize=8)
    story = []

    story.append(Paragraph(("UYGUNSUZLUK KAPANIŞ TUTANAĞI" if is_closure else "UYGUNSUZLUK TUTANAĞI"), title))
    story.append(Spacer(1, 3 * mm))

    kn = doc.get("konum") or {}
    dn = doc.get("dayanak") or {}
    head = [
        ["Uygunsuzluk No", doc.get("uygunsuzluk_no") or "-", "Tarih", (doc.get("created_at") or "")[:10]],
        ["Önem", doc.get("onem") or "-", "Durum", doc.get("durum") or "-"],
        ["Blok", blok_adi, "Kat / Daire", f"{kn.get('kat_kod') or '-'} / {kn.get('daire_no') or '-'}"],
        ["Sorumlu Firma", doc.get("sorumlu_firma") or "-", "Termin", doc.get("termin_tarihi") or "-"],
    ]
    t = Table(head, colWidths=[30 * mm, 60 * mm, 30 * mm, 60 * mm])
    t.setStyle(TableStyle([
        ("GRID", (0, 0), (-1, -1), 0.3, colors.grey),
        ("BACKGROUND", (0, 0), (0, -1), colors.HexColor("#e5e7eb")),
        ("BACKGROUND", (2, 0), (2, -1), colors.HexColor("#e5e7eb")),
        ("FONTNAME", (0, 0), (-1, -1), font_name),
        ("FONTSIZE", (0, 0), (-1, -1), 9),
    ]))
    story.append(t)
    story.append(Spacer(1, 4 * mm))

    story.append(Paragraph("<b>Başlık</b>", h3))
    story.append(Paragraph(doc.get("baslik") or "-", p))
    story.append(Spacer(1, 2 * mm))
    story.append(Paragraph("<b>Açıklama</b>", h3))
    story.append(Paragraph((doc.get("aciklama") or "-").replace("\n", "<br/>"), p))
    story.append(Spacer(1, 2 * mm))

    story.append(Paragraph("<b>Dayanak</b>", h3))
    dayanak_txt = f"{dn.get('tip') or '-'} — Madde {dn.get('madde_no') or '-'}<br/>{(dn.get('alinti') or '').replace(chr(10), '<br/>')}"
    story.append(Paragraph(dayanak_txt, p))
    story.append(Spacer(1, 3 * mm))

    # Foto grid
    foto_list = doc.get("tespit_fotograflari") or []
    if is_closure:
        story.append(Paragraph("<b>Tespit Fotoğrafları (önce) vs Kapanış Fotoğrafları (sonra)</b>", h3))
        kapanis = doc.get("kapanis_fotograflari") or []
        pairs = max(len(foto_list), len(kapanis))
        rows = []
        for i in range(min(pairs, 3)):
            pair_row = []
            for arr in (foto_list, kapanis):
                if i < len(arr):
                    pair_row.append(_photo_rl(arr[i].get("storage_path"), 80 * mm, 55 * mm))
                else:
                    pair_row.append("")
            rows.append(pair_row)
        if rows:
            ptab = Table(rows, colWidths=[85 * mm, 85 * mm])
            ptab.setStyle(TableStyle([("GRID", (0, 0), (-1, -1), 0.3, colors.lightgrey)]))
            story.append(ptab)
    else:
        if foto_list:
            story.append(Paragraph("<b>Tespit Fotoğrafları</b>", h3))
            rows = []
            cur = []
            for f in foto_list[:6]:
                cur.append(_photo_rl(f.get("storage_path"), 55 * mm, 40 * mm))
                if len(cur) == 3:
                    rows.append(cur); cur = []
            if cur:
                while len(cur) < 3:
                    cur.append("")
                rows.append(cur)
            if rows:
                ptab = Table(rows, colWidths=[60 * mm, 60 * mm, 60 * mm])
                ptab.setStyle(TableStyle([("GRID", (0, 0), (-1, -1), 0.3, colors.lightgrey)]))
                story.append(ptab)
    story.append(Spacer(1, 3 * mm))

    if is_closure and doc.get("kapanis_aciklamasi"):
        story.append(Paragraph("<b>Kapanış Açıklaması</b>", h3))
        story.append(Paragraph(doc.get("kapanis_aciklamasi", "").replace("\n", "<br/>"), p))
        story.append(Spacer(1, 3 * mm))

    # İmza alanları
    story.append(Spacer(1, 6 * mm))
    signatures = [
        ["Yüklenici / Yetkili", "Kontrol Mühendisi", "Yapı Denetim"],
        ["", "", ""],
        ["Ad Soyad: ______________", "Ad Soyad: ______________", "Ad Soyad: ______________"],
        ["İmza: __________________", "İmza: __________________", "İmza: __________________"],
    ]
    st = Table(signatures, colWidths=[60 * mm, 60 * mm, 60 * mm], rowHeights=[6 * mm, 20 * mm, 6 * mm, 6 * mm])
    st.setStyle(TableStyle([
        ("FONTNAME", (0, 0), (-1, -1), font_name),
        ("FONTSIZE", (0, 0), (-1, -1), 9),
        ("ALIGN", (0, 0), (-1, -1), "CENTER"),
        ("LINEBELOW", (0, 1), (-1, 1), 0.5, colors.black),
    ]))
    story.append(st)

    pdf.build(story)
    return buf.getvalue()


def _photo_rl(storage_path: Optional[str], w: float, h: float):
    if not storage_path:
        return ""
    try:
        got = get_object(storage_path)
        if not got:
            return ""
        data, _ct = got
        return RLImage(io.BytesIO(data), width=w, height=h)
    except Exception:
        return ""


@router.get("/mek-ncr/{ncr_id}/pdf")
async def ncr_pdf(ncr_id: str, closure: bool = Query(False), user: dict = Depends(get_current_user)):
    require_permission(user, "mek_ncr_view")
    flt = {"id": ncr_id, "is_deleted": {"$ne": True}}
    scope = _firma_scope(user)
    if scope:
        flt["firma_adi"] = scope
    doc = await db.mek_uygunsuzluklar.find_one(flt)
    if not doc:
        raise HTTPException(404, "Uygunsuzluk bulunamadı")
    font_name, bold_font = _register_unicode_font()
    blok_adi = await _blok_info((doc.get("konum") or {}).get("blok_id"))
    pdf_bytes = _ncr_pdf_bytes(doc, font_name, bold_font, blok_adi, is_closure=bool(closure))
    fname = f"{doc.get('uygunsuzluk_no')}{'-kapanis' if closure else ''}.pdf"
    return StreamingResponse(io.BytesIO(pdf_bytes), media_type="application/pdf",
                             headers={"Content-Disposition": f'attachment; filename="{fname}"'})


@router.post("/mek-ncr/bulk-pdf")
async def ncr_bulk_pdf(ncr_ids: List[str], user: dict = Depends(get_current_user)):
    require_permission(user, "mek_ncr_view")
    font_name, bold_font = _register_unicode_font()
    # Her NCR'yi tek PDF'de birleştir (pypdf merge)
    from pypdf import PdfWriter, PdfReader
    writer = PdfWriter()
    for nid in ncr_ids:
        flt = {"id": nid, "is_deleted": {"$ne": True}}
        scope = _firma_scope(user)
        if scope:
            flt["firma_adi"] = scope
        doc = await db.mek_uygunsuzluklar.find_one(flt)
        if not doc:
            continue
        blok_adi = await _blok_info((doc.get("konum") or {}).get("blok_id"))
        b = _ncr_pdf_bytes(doc, font_name, bold_font, blok_adi)
        for p in PdfReader(io.BytesIO(b)).pages:
            writer.add_page(p)
    out = io.BytesIO()
    writer.write(out)
    out.seek(0)
    return StreamingResponse(out, media_type="application/pdf",
                             headers={"Content-Disposition": 'attachment; filename="uygunsuzluklar.pdf"'})


@router.post("/mek-ncr/bulk-excel")
async def ncr_bulk_excel(ncr_ids: List[str], user: dict = Depends(get_current_user)):
    require_permission(user, "mek_ncr_view")
    wb = Workbook()
    ws = wb.active
    ws.title = "Uygunsuzluklar"
    ws.append(["NCR No", "Başlık", "Önem", "Durum", "Blok", "Kat", "Daire", "Sorumlu Firma", "Termin", "Oluşturma"])
    for nid in ncr_ids:
        flt = {"id": nid, "is_deleted": {"$ne": True}}
        scope = _firma_scope(user)
        if scope:
            flt["firma_adi"] = scope
        d = await db.mek_uygunsuzluklar.find_one(flt)
        if not d:
            continue
        kn = d.get("konum") or {}
        blok_adi = await _blok_info(kn.get("blok_id"))
        ws.append([
            d.get("uygunsuzluk_no") or "", d.get("baslik") or "", d.get("onem") or "",
            d.get("durum") or "", blok_adi, kn.get("kat_kod") or "", kn.get("daire_no") or "",
            d.get("sorumlu_firma") or "", d.get("termin_tarihi") or "", (d.get("created_at") or "")[:10],
        ])
    out = io.BytesIO()
    wb.save(out)
    out.seek(0)
    return StreamingResponse(
        out,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="uygunsuzluklar.xlsx"'},
    )


# ==================== Test Şablon CRUD ====================

@router.get("/mek-test/sablonlar")
async def list_sablonlar(user: dict = Depends(get_current_user)):
    require_permission(user, "mek_test_view")
    scope = _firma_scope(user)
    if user.get("role") != "admin" and not user.get("firma_adi"):
        return []  # deny-by-default: firmasız kullanıcıya şablon da gösterilmez (sentinel için seed yapılmaz)
    # seed ayrı firma başına
    await _ensure_default_sablonlar(user.get("firma_adi") if scope is not None else None)
    flt = {"is_deleted": {"$ne": True}}
    if scope:
        flt["$or"] = [{"firma_adi": scope}, {"firma_adi": None}]
    rows = await db.mek_test_sablonlari.find(flt).sort("ad", 1).to_list(length=200)
    for r in rows:
        r.pop("_id", None)
    return rows


@router.post("/mek-test/sablonlar")
async def create_sablon(payload: TestSablonCreate, user: dict = Depends(get_current_user)):
    require_permission(user, "mek_test_create")
    now = datetime.now(timezone.utc).isoformat()
    doc = {
        "id": str(uuid.uuid4()),
        # admin → firmasız (tüm firmalara açık) şablon; diğerleri → kendi firması (firmasız → 403)
        "firma_adi": require_write_firma(user),
        "ad": payload.ad,
        "aktif": payload.aktif,
        "alanlar": payload.alanlar or {},
        "kontrol_maddeleri": [m.model_dump() for m in (payload.kontrol_maddeleri or [])],
        "created_at": now, "updated_at": now, "is_deleted": False,
    }
    await db.mek_test_sablonlari.insert_one(doc)
    doc.pop("_id", None)
    return doc


@router.put("/mek-test/sablonlar/{sid}")
async def update_sablon(sid: str, payload: TestSablonCreate, user: dict = Depends(get_current_user)):
    require_permission(user, "mek_test_create")
    upd = {k: v for k, v in payload.model_dump(exclude_unset=True).items() if v is not None}
    upd["updated_at"] = datetime.now(timezone.utc).isoformat()
    if "kontrol_maddeleri" in upd:
        upd["kontrol_maddeleri"] = [m if isinstance(m, dict) else m.model_dump() for m in upd["kontrol_maddeleri"]]
    # Firma scope: non-admin yalnızca kendi firmasının şablonunu değiştirebilir (ortak şablonlar yalnızca admin)
    flt = apply_firma_scope({"id": sid, "is_deleted": {"$ne": True}}, user)
    r = await db.mek_test_sablonlari.update_one(flt, {"$set": upd})
    if r.matched_count == 0:
        raise HTTPException(404, "Şablon bulunamadı")
    doc = await db.mek_test_sablonlari.find_one({"id": sid})
    doc.pop("_id", None)
    return doc


@router.delete("/mek-test/sablonlar/{sid}")
async def delete_sablon(sid: str, user: dict = Depends(get_current_user)):
    require_permission(user, "mek_test_create")
    r = await db.mek_test_sablonlari.update_one(
        apply_firma_scope({"id": sid, "is_deleted": {"$ne": True}}, user),
        {"$set": {"is_deleted": True, "updated_at": datetime.now(timezone.utc).isoformat()}},
    )
    if r.matched_count == 0:
        raise HTTPException(404, "Şablon bulunamadı")
    return {"ok": True}


# ==================== Test Kayıt CRUD ====================

async def _after_test_save(doc: dict):
    """Test sonucu değiştikten sonra: Faz 2 matrisinde 'Basınç testleri' kalemini güncelle."""
    kn = doc.get("konum") or {}
    if not kn.get("blok_id") or not kn.get("kat_kod"):
        return
    # 'Basınç testleri' kalemi (test/yalitim grubu)
    is_kalem = await db.mek_is_kalemleri.find_one({
        "proje_id": doc.get("proje_id"),
        "is_deleted": {"$ne": True},
        "ad": {"$regex": "^Basınç testleri", "$options": "i"},
    })
    if not is_kalem:
        return
    sonuc = doc.get("sonuc")
    durum = "KontrolEdildi" if sonuc == "Uygun" else ("Uygunsuz" if sonuc == "UygunDegil" else "Devam")
    yuzde = 100 if sonuc == "Uygun" else (0 if sonuc == "UygunDegil" else 50)
    now = datetime.now(timezone.utc).isoformat()
    key = {
        "proje_id": doc["proje_id"], "blok_id": kn["blok_id"],
        "kat_kod": kn["kat_kod"], "daire_no": kn.get("daire_no"),
        "is_kalemi_id": is_kalem["id"], "is_deleted": {"$ne": True},
    }
    existing = await db.mek_imalat_kayitlari.find_one(key)
    hist = {"tarih": now, "kullanici": "test-auto", "eski_durum": existing.get("durum") if existing else None,
            "yeni_durum": durum, "not": f"Test sonucu: {sonuc or 'belirsiz'}"}
    if existing:
        await db.mek_imalat_kayitlari.update_one(
            {"id": existing["id"]},
            {"$set": {"durum": durum, "yuzde": yuzde, "updated_at": now}, "$push": {"gecmis": hist}},
        )
    else:
        await db.mek_imalat_kayitlari.insert_one({
            "id": str(uuid.uuid4()),
            "proje_id": doc["proje_id"], "blok_id": kn["blok_id"],
            "kat_kod": kn["kat_kod"], "daire_no": kn.get("daire_no"),
            "is_kalemi_id": is_kalem["id"], "durum": durum, "yuzde": yuzde,
            "tarih": doc.get("tarih") or now[:10], "firma_adi": doc.get("firma_adi"),
            "ekip_veya_taseron": None, "not": None, "fotograflar": [], "pafta_pini": None,
            "gecmis": [hist], "created_at": now, "updated_at": now,
            "created_by": "test-auto", "is_deleted": False,
        })


@router.post("/mek-test/kayitlar")
async def create_test_kayit(payload: TestKayitCreate, user: dict = Depends(get_current_user)):
    require_permission(user, "mek_test_create")
    firma = await _project_firma(payload.proje_id)
    assert_same_firma(user, firma)
    yeni_id = str(uuid.uuid4())
    if payload.id:
        # İstemci kimliği: idempotent oluşturma (çevrimdışı kuyruk tekrar denemesi)
        try:
            yeni_id = str(uuid.UUID(payload.id))
        except ValueError:
            raise HTTPException(400, "Geçersiz id")
        mevcut = await db.mek_testler.find_one({"id": yeni_id})
        if mevcut:
            if mevcut.get("firma_adi") != firma or mevcut.get("proje_id") != payload.proje_id:
                raise HTTPException(409, "id başka bir kayıtta kullanılıyor")
            mevcut.pop("_id", None)
            return mevcut
    now = datetime.now(timezone.utc).isoformat()
    doc = {
        "id": yeni_id,
        "proje_id": payload.proje_id,
        "sablon_id": payload.sablon_id,
        "konum": payload.konum.model_dump(),
        "firma_adi": firma,
        "tarih": payload.tarih or now[:10],
        "test_basinci": payload.test_basinci,
        "bekleme_sure_dk": payload.bekleme_sure_dk,
        "baslangic_basinci": payload.baslangic_basinci,
        "bitis_basinci": payload.bitis_basinci,
        "manometre_ekipman_id": payload.manometre_ekipman_id,
        "manometre_seri_no": payload.manometre_seri_no,
        "kalibrasyon_tarihi": payload.kalibrasyon_tarihi,
        "akiskan": payload.akiskan,
        "cevaplar": [c.model_dump() for c in (payload.cevaplar or [])],
        "sonuc": payload.sonuc,
        "aciklama": payload.aciklama,
        "fotograflar": [f.model_dump() for f in (payload.fotograflar or [])],
        "created_at": now, "updated_at": now, "created_by": user.get("email"), "is_deleted": False,
    }
    await db.mek_testler.insert_one(doc)
    await _after_test_save(doc)
    doc.pop("_id", None)
    return doc


@router.get("/mek-test/kayitlar")
async def list_test_kayitlar(
    proje_id: Optional[str] = Query(None),
    blok_id: Optional[str] = Query(None),
    sablon_id: Optional[str] = Query(None),
    sonuc: Optional[str] = Query(None),
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_test_view")
    flt = {"is_deleted": {"$ne": True}}
    scope = _firma_scope(user)
    if scope:
        flt["firma_adi"] = scope
    if proje_id:
        flt["proje_id"] = proje_id
    if blok_id:
        flt["konum.blok_id"] = blok_id
    if sablon_id:
        flt["sablon_id"] = sablon_id
    if sonuc:
        flt["sonuc"] = sonuc
    rows = await db.mek_testler.find(flt).sort("created_at", -1).to_list(length=1000)
    for r in rows:
        r.pop("_id", None)
    return rows


@router.get("/mek-test/kayitlar/{tid}")
async def get_test_kayit(tid: str, user: dict = Depends(get_current_user)):
    require_permission(user, "mek_test_view")
    flt = {"id": tid, "is_deleted": {"$ne": True}}
    scope = _firma_scope(user)
    if scope:
        flt["firma_adi"] = scope
    doc = await db.mek_testler.find_one(flt)
    if not doc:
        raise HTTPException(404, "Test bulunamadı")
    doc.pop("_id", None)
    return doc


@router.put("/mek-test/kayitlar/{tid}")
async def update_test_kayit(
    tid: str, payload: TestKayitUpdate, user: dict = Depends(get_current_user),
    base_updated_at: Annotated[Optional[str], Query(description="Kaydın okunduğu andaki updated_at (çakışma kontrolü)")] = None,
):
    require_permission(user, "mek_test_create")
    flt = {"id": tid, "is_deleted": {"$ne": True}}
    scope = _firma_scope(user)
    if scope:
        flt["firma_adi"] = scope
    existing = await db.mek_testler.find_one(flt)
    if not existing:
        raise HTTPException(404, "Test bulunamadı")
    cakisma_kontrol(existing, base_updated_at)
    upd = {k: v for k, v in payload.model_dump(exclude_unset=True).items() if v is not None}
    if "cevaplar" in upd:
        upd["cevaplar"] = [c if isinstance(c, dict) else c.model_dump() for c in upd["cevaplar"]]
    if "fotograflar" in upd:
        upd["fotograflar"] = [f if isinstance(f, dict) else f.model_dump() for f in upd["fotograflar"]]
    upd["updated_at"] = datetime.now(timezone.utc).isoformat()
    await db.mek_testler.update_one({"id": tid}, {"$set": upd})
    doc = await db.mek_testler.find_one({"id": tid})
    doc.pop("_id", None)
    await _after_test_save(doc)
    return doc


@router.delete("/mek-test/kayitlar/{tid}")
async def delete_test_kayit(tid: str, user: dict = Depends(get_current_user)):
    require_permission(user, "mek_test_create")
    flt = {"id": tid, "is_deleted": {"$ne": True}}
    scope = _firma_scope(user)
    if scope:
        flt["firma_adi"] = scope
    r = await db.mek_testler.update_one(
        flt,
        {"$set": {"is_deleted": True, "updated_at": datetime.now(timezone.utc).isoformat()}},
    )
    if r.matched_count == 0:
        raise HTTPException(404, "Test bulunamadı")
    return {"ok": True}


# ==================== Toplu test (bir kattaki tüm daireler) ====================

@router.post("/mek-test/kayitlar/bulk-floor")
async def bulk_floor(payload: BatchTestCreate, user: dict = Depends(get_current_user)):
    require_permission(user, "mek_test_create")
    firma = await _project_firma(payload.proje_id)
    assert_same_firma(user, firma)
    now = datetime.now(timezone.utc).isoformat()
    created_ids = []
    for dno in payload.daire_nolari:
        doc = {
            "id": str(uuid.uuid4()),
            "proje_id": payload.proje_id,
            "sablon_id": payload.sablon_id,
            "konum": {"blok_id": payload.blok_id, "kat_kod": payload.kat_kod, "daire_no": dno},
            "firma_adi": firma,
            "tarih": payload.tarih or now[:10],
            "test_basinci": payload.test_basinci,
            "bekleme_sure_dk": payload.bekleme_sure_dk,
            "baslangic_basinci": None, "bitis_basinci": None,
            "manometre_ekipman_id": payload.manometre_ekipman_id,
            "manometre_seri_no": None, "kalibrasyon_tarihi": None,
            "akiskan": payload.akiskan,
            "cevaplar": [], "sonuc": None, "aciklama": None, "fotograflar": [],
            "created_at": now, "updated_at": now, "created_by": user.get("email"), "is_deleted": False,
        }
        await db.mek_testler.insert_one(doc)
        created_ids.append(doc["id"])
    return {"count": len(created_ids), "ids": created_ids}


# ==================== Test → NCR ====================

@router.post("/mek-test/kayitlar/{tid}/to-ncr")
async def test_to_ncr(tid: str, body: dict, user: dict = Depends(get_current_user)):
    """Test kaydını uygunsuzluğa dönüştür. body: {baslik?, aciklama?, onem?, termin?, dayanak?}"""
    require_permission(user, "mek_ncr_create")
    flt = {"id": tid, "is_deleted": {"$ne": True}}
    scope = _firma_scope(user)
    if scope:
        flt["firma_adi"] = scope
    t = await db.mek_testler.find_one(flt)
    if not t:
        raise HTTPException(404, "Test bulunamadı")
    kn = t.get("konum") or {}
    now = datetime.now(timezone.utc).isoformat()
    ncr_no = await _next_ncr_no(t["proje_id"])
    sablon = await db.mek_test_sablonlari.find_one({"id": t.get("sablon_id")}, {"ad": 1})
    sablon_ad = (sablon or {}).get("ad") or "Test"
    aciklama_default = (body or {}).get("aciklama") or f"{sablon_ad} uygun değil. Test basıncı: {t.get('test_basinci')} bar, Başlangıç: {t.get('baslangic_basinci')}, Bitiş: {t.get('bitis_basinci')}. {t.get('aciklama') or ''}"
    ncr = {
        "id": str(uuid.uuid4()),
        "uygunsuzluk_no": ncr_no,
        "proje_id": t["proje_id"],
        "firma_adi": t.get("firma_adi"),
        "baslik": (body or {}).get("baslik") or f"{sablon_ad} başarısız",
        "aciklama": aciklama_default,
        "konum": kn,
        "dayanak": (body or {}).get("dayanak"),
        "onem": (body or {}).get("onem") or "Yuksek",
        "sorumlu_firma": None, "sorumlu_kisi": None,
        "termin_tarihi": (body or {}).get("termin_tarihi"),
        "durum": "Acik",
        "tespit_fotograflari": t.get("fotograflar") or [],
        "kapanis_fotograflari": [], "kapanis_aciklamasi": None,
        "kapanis_tarihi": None, "kapatan": None,
        "ref_test_id": tid,
        "gecmis": [{
            "tarih": now, "kullanici": user.get("email"),
            "eski_durum": None, "yeni_durum": "Acik", "not": f"Test kaydından ({tid[:8]}) oluşturuldu",
        }],
        "created_at": now, "updated_at": now, "created_by": user.get("email"), "is_deleted": False,
    }
    await db.mek_uygunsuzluklar.insert_one(ncr)
    ncr.pop("_id", None)
    return ncr


# ==================== Test PDF ====================

def _test_pdf_bytes(t: dict, sablon: dict, font_name: str, bold_font: str, blok_adi: str) -> bytes:
    buf = io.BytesIO()
    pdf = SimpleDocTemplate(buf, pagesize=A4, leftMargin=14 * mm, rightMargin=14 * mm, topMargin=14 * mm, bottomMargin=14 * mm)
    base = getSampleStyleSheet()
    title = ParagraphStyle("TT", parent=base["Title"], fontName=bold_font, fontSize=14)
    h3 = ParagraphStyle("H3", parent=base["Heading3"], fontName=bold_font, fontSize=11)
    p = ParagraphStyle("P", parent=base["Normal"], fontName=font_name, fontSize=10, leading=13)
    story = []

    sablon_ad = (sablon or {}).get("ad") or "Test"
    story.append(Paragraph(f"TEST TUTANAĞI — {sablon_ad.upper()}", title))
    story.append(Spacer(1, 3 * mm))

    kn = t.get("konum") or {}
    meta = [
        ["Tarih", t.get("tarih") or "-", "Sonuç", t.get("sonuc") or "-"],
        ["Blok", blok_adi, "Kat / Daire / Kolon", f"{kn.get('kat_kod') or '-'} / {kn.get('daire_no') or '-'} / {kn.get('kolon_adi') or '-'}"],
        ["Test Basıncı", f"{t.get('test_basinci') or '-'} bar", "Bekleme Süresi", f"{t.get('bekleme_sure_dk') or '-'} dk"],
        ["Başlangıç Basıncı", f"{t.get('baslangic_basinci') or '-'} bar", "Bitiş Basıncı", f"{t.get('bitis_basinci') or '-'} bar"],
        ["Manometre Seri No", t.get("manometre_seri_no") or "-", "Kalibrasyon", t.get("kalibrasyon_tarihi") or "-"],
        ["Akışkan", t.get("akiskan") or "-", "Açıklama", (t.get("aciklama") or "-")[:60]],
    ]
    tt = Table(meta, colWidths=[34 * mm, 54 * mm, 34 * mm, 54 * mm])
    tt.setStyle(TableStyle([
        ("GRID", (0, 0), (-1, -1), 0.3, colors.grey),
        ("BACKGROUND", (0, 0), (0, -1), colors.HexColor("#e5e7eb")),
        ("BACKGROUND", (2, 0), (2, -1), colors.HexColor("#e5e7eb")),
        ("FONTNAME", (0, 0), (-1, -1), font_name),
        ("FONTSIZE", (0, 0), (-1, -1), 9),
    ]))
    story.append(tt)
    story.append(Spacer(1, 4 * mm))

    # Kontrol maddeleri
    sm = (sablon or {}).get("kontrol_maddeleri") or []
    cevaplar = {c.get("kod"): c for c in (t.get("cevaplar") or [])}
    if sm:
        story.append(Paragraph("<b>Kontrol Listesi</b>", h3))
        rows = [["Kod", "Madde", "Cevap", "Açıklama"]]
        for m in sm:
            c = cevaplar.get(m["kod"]) or {}
            cv = c.get("cevap") or "-"
            mark = "✓" if cv == "evet" else ("✗" if cv == "hayir" else "—")
            rows.append([m["kod"], m["metin"], mark, (c.get("aciklama") or "")[:60]])
        cktab = Table(rows, colWidths=[14 * mm, 110 * mm, 18 * mm, 40 * mm])
        cktab.setStyle(TableStyle([
            ("GRID", (0, 0), (-1, -1), 0.3, colors.grey),
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1e40af")),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("FONTNAME", (0, 0), (-1, -1), font_name),
            ("FONTNAME", (0, 0), (-1, 0), bold_font),
            ("FONTSIZE", (0, 0), (-1, -1), 9),
            ("ALIGN", (2, 1), (2, -1), "CENTER"),
        ]))
        story.append(cktab)
        story.append(Spacer(1, 3 * mm))

    # Foto grid
    fotos = t.get("fotograflar") or []
    if fotos:
        story.append(Paragraph("<b>Fotoğraflar</b>", h3))
        rows = []
        cur = []
        for f in fotos[:6]:
            cur.append(_photo_rl(f.get("storage_path"), 55 * mm, 40 * mm))
            if len(cur) == 3:
                rows.append(cur); cur = []
        if cur:
            while len(cur) < 3:
                cur.append("")
            rows.append(cur)
        if rows:
            ptab = Table(rows, colWidths=[60 * mm, 60 * mm, 60 * mm])
            ptab.setStyle(TableStyle([("GRID", (0, 0), (-1, -1), 0.3, colors.lightgrey)]))
            story.append(ptab)

    # İmzalar
    story.append(Spacer(1, 6 * mm))
    signatures = [
        ["Test Yapan", "Kontrol Mühendisi", "Yüklenici"],
        ["", "", ""],
        ["Ad: ______________", "Ad: ______________", "Ad: ______________"],
        ["İmza: ____________", "İmza: ____________", "İmza: ____________"],
    ]
    st = Table(signatures, colWidths=[60 * mm, 60 * mm, 60 * mm], rowHeights=[6 * mm, 20 * mm, 6 * mm, 6 * mm])
    st.setStyle(TableStyle([
        ("FONTNAME", (0, 0), (-1, -1), font_name),
        ("FONTSIZE", (0, 0), (-1, -1), 9),
        ("ALIGN", (0, 0), (-1, -1), "CENTER"),
        ("LINEBELOW", (0, 1), (-1, 1), 0.5, colors.black),
    ]))
    story.append(st)

    pdf.build(story)
    return buf.getvalue()


@router.get("/mek-test/kayitlar/{tid}/pdf")
async def test_pdf(tid: str, user: dict = Depends(get_current_user)):
    require_permission(user, "mek_test_view")
    flt = {"id": tid, "is_deleted": {"$ne": True}}
    scope = _firma_scope(user)
    if scope:
        flt["firma_adi"] = scope
    t = await db.mek_testler.find_one(flt)
    if not t:
        raise HTTPException(404, "Test bulunamadı")
    sablon = await db.mek_test_sablonlari.find_one({"id": t.get("sablon_id")})
    font_name, bold_font = _register_unicode_font()
    blok_adi = await _blok_info((t.get("konum") or {}).get("blok_id"))
    pdf_bytes = _test_pdf_bytes(t, sablon, font_name, bold_font, blok_adi)
    return StreamingResponse(io.BytesIO(pdf_bytes), media_type="application/pdf",
                             headers={"Content-Disposition": f'attachment; filename="test_{tid[:8]}.pdf"'})


@router.get("/mek-test/blok-pdf")
async def blok_test_pdf(blok_id: str = Query(...), sablon_id: Optional[str] = Query(None), user: dict = Depends(get_current_user)):
    """Bloğun tüm testleri tek PDF'de birleştirilmiş çıkış."""
    require_permission(user, "mek_test_view")
    flt = {"konum.blok_id": blok_id, "is_deleted": {"$ne": True}}
    scope = _firma_scope(user)
    if scope:
        flt["firma_adi"] = scope
    if sablon_id:
        flt["sablon_id"] = sablon_id
    rows = await db.mek_testler.find(flt).sort("konum.kat_kod", 1).to_list(length=500)
    if not rows:
        raise HTTPException(404, "Test bulunamadı")
    font_name, bold_font = _register_unicode_font()
    from pypdf import PdfReader, PdfWriter
    writer = PdfWriter()
    blok_adi = await _blok_info(blok_id)
    sablonlar_cache = {}
    for t in rows:
        sid = t.get("sablon_id")
        if sid not in sablonlar_cache:
            sablonlar_cache[sid] = await db.mek_test_sablonlari.find_one({"id": sid})
        b = _test_pdf_bytes(t, sablonlar_cache[sid], font_name, bold_font, blok_adi)
        for p in PdfReader(io.BytesIO(b)).pages:
            writer.add_page(p)
    out = io.BytesIO()
    writer.write(out)
    out.seek(0)
    return StreamingResponse(out, media_type="application/pdf",
                             headers={"Content-Disposition": f'attachment; filename="blok_{blok_adi}_testler.pdf"'})


# ==================== Dashboard stats ====================
# (ncr_stats route is defined above, right after /mek-ncr listing — this block intentionally left empty.)
