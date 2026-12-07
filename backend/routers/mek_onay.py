"""
Mekanik Tesisat FAZ 4 — Malzeme Onayı + Belge Takibi Router.

Endpointler (prefix: /api/mek):
  Dosya:
    POST   /onay-dosyalari                           — oluştur
    GET    /onay-dosyalari                           — liste (proje_id, durum)
    GET    /onay-dosyalari/{id}                      — detay (kalemlerle birlikte)
    PUT    /onay-dosyalari/{id}                      — güncelle (başlık/durum)
    DELETE /onay-dosyalari/{id}                      — soft delete
    POST   /onay-dosyalari/{id}/onay-pdf             — onay yazısı PDF yükle
    GET    /onay-dosyalari/{id}/onay-pdf             — onay yazısı PDF indir

  Kalem:
    POST   /onay-kalemleri                           — oluştur
    PUT    /onay-kalemleri/{id}                      — güncelle (ör. sira/malzeme/markalar)
    DELETE /onay-kalemleri/{id}                      — soft delete
    PUT    /onay-kalemleri/{id}/markalar/{sira}/durum — marka durumu değiştir (Önerildi/Onaylandı/Reddedildi)
    POST   /onay-kalemleri/{id}/markalar/{sira}/belge — yeni belge PDF yükle (eskisi geçmişe taşınır)
    GET    /onay-kalemleri/{id}/markalar/{sira}/belge — mevcut belge PDF indir

  Excel:
    GET    /onay/excel/template                      — boş TOKİ Malzeme Öneri ve Onay Formu şablonu
    POST   /onay-dosyalari/{id}/excel/import         — Excel'den kalem içe aktar (preview mi? değil—direkt)
    POST   /onay-dosyalari/{id}/excel/preview        — import öncesi önizleme
    GET    /onay-dosyalari/{id}/excel/export         — Form biçiminde Excel çıktı

  Raporlar:
    GET    /onay/kullanilacak-markalar?proje_id=     — kalem başı tek satır (kullanılacak marka + yedekler)
    GET    /onay/eksik-onay?proje_id=                — mahal "Projede var=Evet" + hiçbir kaleme bağlanmamış maddeler
    GET    /onay/belge-ozet?proje_id=                — dashboard widget verileri
"""
import io
import re
import uuid
from datetime import date, datetime, timezone
from typing import Any, Dict, List, Optional

import openpyxl
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import Response, StreamingResponse
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

from database import db
from models.mek_onay import (
    MARKA_DURUMLARI,
    MekOnayDosyasiCreate,
    MekOnayDosyasiUpdate,
    MekOnayKalemiCreate,
    MekOnayKalemiUpdate,
    OnayBelgeGecmisi,
    OnayMarka,
)
from routers.auth import get_current_user
from services.object_storage import build_upload_path, get_object, put_object
from services.permissions import require_permission, require_write_firma, scoped_proje

router = APIRouter(prefix="/api/mek", tags=["Mekanik Tesisat — Faz 4 (Malzeme Onayı)"])


# ============== Yardımcılar ==============
def _firma_scope(user: dict) -> Optional[str]:
    from services.permissions import firma_scope
    return firma_scope(user)


def _clean(doc: dict) -> dict:
    doc.pop("_id", None)
    return doc


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _today() -> date:
    return datetime.now(timezone.utc).date()


def _parse_date(s: Optional[str]) -> Optional[date]:
    if not s:
        return None
    try:
        # ISO ya da YYYY-MM-DD
        return datetime.fromisoformat(str(s).split("T")[0]).date()
    except Exception:
        return None


def _kalan_gun(gecerlilik: Optional[str]) -> Optional[int]:
    d = _parse_date(gecerlilik)
    if not d:
        return None
    return (d - _today()).days


def _belge_statu(kalan: Optional[int]) -> str:
    """Süresi dolmuş / 30 gün içinde / 60 gün içinde / Geçerli / Bilinmiyor."""
    if kalan is None:
        return "Bilinmiyor"
    if kalan < 0:
        return "Süresi dolmuş"
    if kalan <= 30:
        return "30 gün içinde"
    if kalan <= 60:
        return "60 gün içinde"
    return "Geçerli"


def _enrich_marka(m: dict) -> dict:
    kalan = _kalan_gun(m.get("belge_gecerlilik_tarihi"))
    m["kalan_gun"] = kalan
    m["belge_statusu"] = _belge_statu(kalan)
    return m


def _kullanilacak_marka(kalem: dict) -> Optional[dict]:
    """Sırası en küçük 'Onaylandı' markayı döner. Yoksa None."""
    onaylilar = [m for m in (kalem.get("markalar") or []) if m.get("durum") == "Onaylandı"]
    if not onaylilar:
        return None
    onaylilar.sort(key=lambda m: m.get("sira") or 999)
    return onaylilar[0]


# ============== Dosya CRUD ==============
@router.post("/onay-dosyalari", status_code=201)
async def create_onay_dosyasi(
    payload: MekOnayDosyasiCreate,
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_onay_create")
    doc = payload.model_dump()
    doc["id"] = str(uuid.uuid4())
    proje = await scoped_proje(user, doc.get("proje_id"), {"_id": 0, "firma_adi": 1})
    doc["firma_adi"] = require_write_firma(user, proje.get("firma_adi"))
    doc["is_deleted"] = False
    doc["created_at"] = _now_iso()
    doc["updated_at"] = doc["created_at"]
    doc["created_by"] = user.get("username") or user.get("email")
    await db.mek_onay_dosyalari.insert_one(doc.copy())
    return _clean(doc)


@router.get("/onay-dosyalari")
async def list_onay_dosyalari(
    proje_id: Optional[str] = None,
    durum: Optional[str] = None,
    q: Optional[str] = None,
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_onay_view")
    flt: dict = {"is_deleted": {"$ne": True}}
    scope = _firma_scope(user)
    if scope:
        flt["firma_adi"] = scope
    if proje_id:
        flt["proje_id"] = proje_id
    if durum:
        flt["durum"] = durum
    if q:
        flt["$or"] = [
            {"dosya_adi": {"$regex": re.escape(q), "$options": "i"}},
            {"sunum_yazisi.sayi": {"$regex": re.escape(q), "$options": "i"}},
        ]
    docs = await db.mek_onay_dosyalari.find(flt).sort("created_at", -1).to_list(500)
    # Her dosya için kalem sayısı
    out = []
    for d in docs:
        d = _clean(d)
        kalem_sayi = await db.mek_onay_kalemleri.count_documents({"dosya_id": d["id"], "is_deleted": {"$ne": True}})
        d["kalem_sayisi"] = kalem_sayi
        out.append(d)
    return out


@router.get("/onay-dosyalari/{dosya_id}")
async def get_onay_dosyasi(
    dosya_id: str,
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_onay_view")
    flt = {"id": dosya_id, "is_deleted": {"$ne": True}}
    scope = _firma_scope(user)
    if scope:
        flt["firma_adi"] = scope
    doc = await db.mek_onay_dosyalari.find_one(flt)
    if not doc:
        raise HTTPException(404, "Onay dosyası bulunamadı")
    doc = _clean(doc)
    kalemler = await db.mek_onay_kalemleri.find(
        {"dosya_id": dosya_id, "is_deleted": {"$ne": True}}
    ).sort("sira_no", 1).to_list(2000)
    for k in kalemler:
        _clean(k)
        for m in k.get("markalar") or []:
            _enrich_marka(m)
        km = _kullanilacak_marka(k)
        k["kullanilacak_marka"] = _enrich_marka(dict(km)) if km else None
    doc["kalemler"] = kalemler
    return doc


@router.put("/onay-dosyalari/{dosya_id}")
async def update_onay_dosyasi(
    dosya_id: str,
    payload: MekOnayDosyasiUpdate,
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_onay_create")
    flt = {"id": dosya_id, "is_deleted": {"$ne": True}}
    scope = _firma_scope(user)
    if scope:
        flt["firma_adi"] = scope
    upd = {k: v for k, v in payload.model_dump(exclude_unset=True).items() if v is not None}
    if not upd:
        raise HTTPException(400, "Güncellenecek alan yok")
    upd["updated_at"] = _now_iso()
    r = await db.mek_onay_dosyalari.update_one(flt, {"$set": upd})
    if r.matched_count == 0:
        raise HTTPException(404, "Onay dosyası bulunamadı")
    doc = await db.mek_onay_dosyalari.find_one(flt)
    return _clean(doc)


@router.delete("/onay-dosyalari/{dosya_id}")
async def delete_onay_dosyasi(
    dosya_id: str,
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_onay_create")
    flt = {"id": dosya_id, "is_deleted": {"$ne": True}}
    scope = _firma_scope(user)
    if scope:
        flt["firma_adi"] = scope
    r = await db.mek_onay_dosyalari.update_one(flt, {"$set": {"is_deleted": True, "updated_at": _now_iso()}})
    if r.matched_count == 0:
        raise HTTPException(404, "Onay dosyası bulunamadı")
    await db.mek_onay_kalemleri.update_many(
        {"dosya_id": dosya_id, "is_deleted": {"$ne": True}},
        {"$set": {"is_deleted": True, "updated_at": _now_iso()}},
    )
    return {"ok": True}


@router.post("/onay-dosyalari/{dosya_id}/onay-pdf")
async def upload_onay_pdf(
    dosya_id: str,
    file: UploadFile = File(...),
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_onay_create")
    flt = {"id": dosya_id, "is_deleted": {"$ne": True}}
    scope = _firma_scope(user)
    if scope:
        flt["firma_adi"] = scope
    doc = await db.mek_onay_dosyalari.find_one(flt)
    if not doc:
        raise HTTPException(404, "Onay dosyası bulunamadı")
    content = await file.read()
    if len(content) > 50 * 1024 * 1024:
        raise HTTPException(413, "PDF 50 MB'dan büyük olamaz")
    ext = (file.filename or "onay.pdf").rsplit(".", 1)[-1].lower()
    if ext != "pdf":
        raise HTTPException(400, "Sadece PDF kabul edilir")
    file_id = str(uuid.uuid4())
    storage_path = build_upload_path(f"{file_id}.pdf")
    put = put_object(storage_path, content, "application/pdf")
    if not put:
        raise HTTPException(500, "Storage yüklemesi başarısız")
    stored = put.get("path") or storage_path
    new_onay = dict(doc.get("onay_yazisi") or {})
    new_onay["pdf_storage_path"] = stored
    new_onay["pdf_adi"] = file.filename or f"{file_id}.pdf"
    await db.mek_onay_dosyalari.update_one(
        {"id": dosya_id},
        {"$set": {"onay_yazisi": new_onay, "updated_at": _now_iso()}},
    )
    return {"ok": True, "pdf_storage_path": stored, "pdf_adi": new_onay["pdf_adi"]}


@router.get("/onay-dosyalari/{dosya_id}/onay-pdf")
async def get_onay_pdf(
    dosya_id: str,
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_onay_view")
    flt = {"id": dosya_id, "is_deleted": {"$ne": True}}
    scope = _firma_scope(user)
    if scope:
        flt["firma_adi"] = scope
    doc = await db.mek_onay_dosyalari.find_one(flt)
    if not doc:
        raise HTTPException(404, "Onay dosyası bulunamadı")
    sp = (doc.get("onay_yazisi") or {}).get("pdf_storage_path")
    if not sp:
        raise HTTPException(404, "Onay yazısı PDF yüklenmemiş")
    got = get_object(sp)
    if not got:
        raise HTTPException(404, "PDF storage'da bulunamadı")
    data, ct = got
    ad = (doc.get("onay_yazisi") or {}).get("pdf_adi") or "onay.pdf"
    return Response(
        content=data,
        media_type=ct or "application/pdf",
        headers={"Content-Disposition": f'inline; filename="{ad}"'},
    )


# ============== Kalem CRUD ==============
async def _resolve_dosya_or_404(dosya_id: str, user: dict):
    flt = {"id": dosya_id, "is_deleted": {"$ne": True}}
    scope = _firma_scope(user)
    if scope:
        flt["firma_adi"] = scope
    doc = await db.mek_onay_dosyalari.find_one(flt)
    if not doc:
        raise HTTPException(404, "Onay dosyası bulunamadı")
    return doc


@router.post("/onay-kalemleri", status_code=201)
async def create_kalem(
    payload: MekOnayKalemiCreate,
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_onay_create")
    dosya = await _resolve_dosya_or_404(payload.dosya_id, user)
    doc = payload.model_dump(by_alias=True)
    doc["id"] = str(uuid.uuid4())
    doc["proje_id"] = dosya.get("proje_id")
    doc["firma_adi"] = dosya.get("firma_adi")
    doc["is_deleted"] = False
    doc["created_at"] = _now_iso()
    doc["updated_at"] = doc["created_at"]
    doc["created_by"] = user.get("username") or user.get("email")
    await db.mek_onay_kalemleri.insert_one(doc.copy())
    return _clean(doc)


@router.put("/onay-kalemleri/{kalem_id}")
async def update_kalem(
    kalem_id: str,
    payload: MekOnayKalemiUpdate,
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_onay_create")
    flt = {"id": kalem_id, "is_deleted": {"$ne": True}}
    scope = _firma_scope(user)
    if scope:
        flt["firma_adi"] = scope
    upd = {k: v for k, v in payload.model_dump(exclude_unset=True, by_alias=True).items() if v is not None}
    if not upd:
        raise HTTPException(400, "Güncellenecek alan yok")
    upd["updated_at"] = _now_iso()
    r = await db.mek_onay_kalemleri.update_one(flt, {"$set": upd})
    if r.matched_count == 0:
        raise HTTPException(404, "Kalem bulunamadı")
    doc = await db.mek_onay_kalemleri.find_one(flt)
    return _clean(doc)


@router.delete("/onay-kalemleri/{kalem_id}")
async def delete_kalem(
    kalem_id: str,
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_onay_create")
    flt = {"id": kalem_id, "is_deleted": {"$ne": True}}
    scope = _firma_scope(user)
    if scope:
        flt["firma_adi"] = scope
    r = await db.mek_onay_kalemleri.update_one(flt, {"$set": {"is_deleted": True, "updated_at": _now_iso()}})
    if r.matched_count == 0:
        raise HTTPException(404, "Kalem bulunamadı")
    return {"ok": True}


@router.put("/onay-kalemleri/{kalem_id}/markalar/{sira}/durum")
async def set_marka_durum(
    kalem_id: str,
    sira: int,
    durum: str = Query(..., description=f"{MARKA_DURUMLARI}"),
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_onay_create")
    if durum not in MARKA_DURUMLARI:
        raise HTTPException(400, f"Geçersiz durum. Kabul: {MARKA_DURUMLARI}")
    flt = {"id": kalem_id, "is_deleted": {"$ne": True}}
    scope = _firma_scope(user)
    if scope:
        flt["firma_adi"] = scope
    kalem = await db.mek_onay_kalemleri.find_one(flt)
    if not kalem:
        raise HTTPException(404, "Kalem bulunamadı")
    markalar = list(kalem.get("markalar") or [])
    found = False
    for m in markalar:
        if int(m.get("sira") or 0) == int(sira):
            m["durum"] = durum
            found = True
            break
    if not found:
        raise HTTPException(404, "Marka sırası bulunamadı")
    await db.mek_onay_kalemleri.update_one(
        {"id": kalem_id},
        {"$set": {"markalar": markalar, "updated_at": _now_iso()}},
    )
    return {"ok": True}


@router.post("/onay-kalemleri/{kalem_id}/markalar/{sira}/belge")
async def upload_marka_belgesi(
    kalem_id: str,
    sira: int,
    file: UploadFile = File(...),
    yeni_belge_no: Optional[str] = Form(None),
    yeni_gecerlilik: Optional[str] = Form(None),
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_onay_create")
    flt = {"id": kalem_id, "is_deleted": {"$ne": True}}
    scope = _firma_scope(user)
    if scope:
        flt["firma_adi"] = scope
    kalem = await db.mek_onay_kalemleri.find_one(flt)
    if not kalem:
        raise HTTPException(404, "Kalem bulunamadı")

    content = await file.read()
    if len(content) > 30 * 1024 * 1024:
        raise HTTPException(413, "Belge 30 MB'dan büyük olamaz")
    ext = (file.filename or "belge.pdf").rsplit(".", 1)[-1].lower()
    if ext not in {"pdf", "jpg", "jpeg", "png"}:
        raise HTTPException(400, "PDF/JPG/PNG kabul edilir")
    file_id = str(uuid.uuid4())
    storage_path = build_upload_path(f"{file_id}.{ext}")
    mime = "application/pdf" if ext == "pdf" else f"image/{ 'jpeg' if ext == 'jpg' else ext }"
    put = put_object(storage_path, content, mime)
    if not put:
        raise HTTPException(500, "Storage yüklemesi başarısız")
    stored = put.get("path") or storage_path

    markalar = list(kalem.get("markalar") or [])
    gecmis = list(kalem.get("marka_gecmisi") or [])
    found = None
    for m in markalar:
        if int(m.get("sira") or 0) == int(sira):
            found = m
            break
    if not found:
        raise HTTPException(404, "Marka sırası bulunamadı")

    # Eski belge varsa geçmişe at
    if found.get("belge_pdf_storage_path"):
        gecmis.append(
            OnayBelgeGecmisi(
                belge_no=found.get("belge_no"),
                belge_gecerlilik_tarihi=found.get("belge_gecerlilik_tarihi"),
                belge_pdf_storage_path=found.get("belge_pdf_storage_path"),
                belge_pdf_adi=found.get("belge_pdf_adi"),
            ).model_dump()
        )

    found["belge_pdf_storage_path"] = stored
    found["belge_pdf_adi"] = file.filename or f"{file_id}.{ext}"
    if yeni_belge_no:
        found["belge_no"] = yeni_belge_no
    if yeni_gecerlilik:
        found["belge_gecerlilik_tarihi"] = yeni_gecerlilik

    await db.mek_onay_kalemleri.update_one(
        {"id": kalem_id},
        {"$set": {"markalar": markalar, "marka_gecmisi": gecmis, "updated_at": _now_iso()}},
    )
    return {"ok": True, "belge_pdf_storage_path": stored}


@router.get("/onay-kalemleri/{kalem_id}/markalar/{sira}/belge")
async def get_marka_belgesi(
    kalem_id: str,
    sira: int,
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_onay_view")
    flt = {"id": kalem_id, "is_deleted": {"$ne": True}}
    scope = _firma_scope(user)
    if scope:
        flt["firma_adi"] = scope
    kalem = await db.mek_onay_kalemleri.find_one(flt)
    if not kalem:
        raise HTTPException(404, "Kalem bulunamadı")
    m = next((x for x in (kalem.get("markalar") or []) if int(x.get("sira") or 0) == int(sira)), None)
    if not m or not m.get("belge_pdf_storage_path"):
        raise HTTPException(404, "Belge bulunamadı")
    got = get_object(m["belge_pdf_storage_path"])
    if not got:
        raise HTTPException(404, "Belge storage'da bulunamadı")
    data, ct = got
    ad = m.get("belge_pdf_adi") or "belge.pdf"
    return Response(
        content=data,
        media_type=ct or "application/pdf",
        headers={"Content-Disposition": f'inline; filename="{ad}"'},
    )


# ============== Excel: TOKİ Malzeme Öneri ve Onay Formu ==============
TOKI_HEADERS = [
    ("Sıra No", 8),
    ("Malzeme Cinsi", 42),
    ("Firma Unvanı ve Markası", 38),
    ("Standart Adı / No / Tarihi", 26),
    ("TSE Belge No", 18),
    ("Geçerlilik Tarihi", 16),
    ("Durum", 14),
]


def _style_header(cell):
    cell.font = Font(bold=True, color="FFFFFF", size=10)
    cell.fill = PatternFill("solid", fgColor="0F766E")  # teal-700
    cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
    cell.border = Border(
        left=Side(style="thin", color="999999"),
        right=Side(style="thin", color="999999"),
        top=Side(style="thin", color="999999"),
        bottom=Side(style="thin", color="999999"),
    )


def _style_body(cell):
    cell.alignment = Alignment(horizontal="left", vertical="center", wrap_text=True)
    cell.border = Border(
        left=Side(style="thin", color="DDDDDD"),
        right=Side(style="thin", color="DDDDDD"),
        top=Side(style="thin", color="DDDDDD"),
        bottom=Side(style="thin", color="DDDDDD"),
    )


@router.get("/onay/excel/template")
async def excel_template(user: dict = Depends(get_current_user)):
    require_permission(user, "mek_onay_view")
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Malzeme Onay"
    # Header
    for i, (h, w) in enumerate(TOKI_HEADERS, start=1):
        c = ws.cell(row=1, column=i, value=h)
        _style_header(c)
        ws.column_dimensions[get_column_letter(i)].width = w
    ws.row_dimensions[1].height = 32

    # Örnek satırlar (birleştirilmiş kalem: 2 markalı)
    sample = [
        [1, "PP-R Boru ve Ek Parçaları (Ø20-Ø110)", "ABC San. Tic. A.Ş. — ABCFlow", "TS EN ISO 15874-2", "TSE-123/45", "2026-10-20", "Önerildi"],
        [1, "", "XYZ Plastik — XYZPro", "TS EN ISO 15874-2", "TSE-500/22", "2027-02-15", "Önerildi"],
        [2, "Kanalizasyon Borusu (PVC Ø50-Ø200)", "DEF Yapı — DEFPipe", "TS EN 1329-1", "TSE-900/11", "2025-12-05", "Önerildi"],
    ]
    for r_idx, row in enumerate(sample, start=2):
        for c_idx, val in enumerate(row, start=1):
            c = ws.cell(row=r_idx, column=c_idx, value=val)
            _style_body(c)
    # Birleştir: ilk kalem 2 marka satırı
    ws.merge_cells(start_row=2, start_column=1, end_row=3, end_column=1)
    ws.merge_cells(start_row=2, start_column=2, end_row=3, end_column=2)

    # Talimatlar sayfası
    ws2 = wb.create_sheet("Talimatlar")
    lines = [
        "Mekanik Tesisat — Malzeme Öneri ve Onay Formu Şablonu",
        "",
        "• Her satır bir marka önerisidir. Aynı kaleme birden fazla marka girilecekse 'Sıra No' ve 'Malzeme Cinsi' hücrelerini birleştirin (üst-alta).",
        "• Durum sütununu boş bırakabilirsiniz; varsayılan: Önerildi.",
        "• Geçerlilik Tarihi biçimi: YYYY-MM-DD (ör. 2026-10-20).",
        "• Import sonrası sistem her markaya sıra atar: aynı kalem içinde yukarıdan aşağıya 1, 2, 3...",
        "• Kullanılacak marka = en küçük sıralı 'Onaylandı' olandır. Diğer onaylı markalar yedek sayılır.",
    ]
    for i, ln in enumerate(lines, start=1):
        ws2.cell(row=i, column=1, value=ln)
    ws2.column_dimensions["A"].width = 110

    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    return StreamingResponse(
        buf,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="malzeme_onay_sablon.xlsx"'},
    )


def _row_cells(ws, r: int) -> List[Any]:
    return [ws.cell(row=r, column=c).value for c in range(1, 8)]


def _parse_toki_excel(content: bytes) -> Dict[str, Any]:
    """TOKİ Malzeme Öneri ve Onay Formu Excel'ini parse eder.
    Birleştirilmiş 'Sıra No' ve 'Malzeme Cinsi' hücrelerini aşağı yayar.
    Döner: {"items": [{sira_no, malzeme_cinsi, markalar: [...], warnings: []}], "warnings": [str]}
    """
    try:
        wb = openpyxl.load_workbook(io.BytesIO(content), data_only=True)
    except Exception as e:
        raise HTTPException(400, f"Excel okunamadı: {e}")
    ws = wb.active
    warnings: List[str] = []
    # Merged cell'ler için üst-sol değeri alt satırlara yay
    last_sira = None
    last_malzeme = None
    items_by_sira: Dict[int, Dict[str, Any]] = {}
    for r in range(2, ws.max_row + 1):
        row = _row_cells(ws, r)
        if all(v is None or (isinstance(v, str) and not v.strip()) for v in row):
            continue
        sira_v, malzeme_v, firma_v, standart_v, belge_no_v, gecerlilik_v, durum_v = row
        # Sıra ve malzeme merge'den yayılmış olmalı
        try:
            sira = int(sira_v) if sira_v not in (None, "") else last_sira
        except Exception:
            sira = last_sira
        if sira is None:
            warnings.append(f"Satır {r}: Sıra No bulunamadı, atlandı")
            continue
        last_sira = sira
        if malzeme_v and str(malzeme_v).strip():
            last_malzeme = str(malzeme_v).strip()
        malzeme = last_malzeme
        if not malzeme:
            warnings.append(f"Satır {r}: Malzeme Cinsi boş, atlandı")
            continue
        if not firma_v or not str(firma_v).strip():
            warnings.append(f"Satır {r}: Firma/Marka boş, atlandı")
            continue
        firma_raw = str(firma_v).strip()
        # "ABC San. — ABCFlow" veya "ABC — ABCFlow" biçimi
        m = re.split(r"\s*[—\-–]\s*", firma_raw, maxsplit=1)
        firma_unvani = m[0].strip() if m else firma_raw
        marka_adi = (m[1].strip() if len(m) > 1 else firma_raw)
        gecerlilik = None
        if gecerlilik_v:
            if isinstance(gecerlilik_v, datetime):
                gecerlilik = gecerlilik_v.date().isoformat()
            else:
                d = _parse_date(str(gecerlilik_v))
                gecerlilik = d.isoformat() if d else str(gecerlilik_v)
        durum = str(durum_v).strip() if durum_v else "Önerildi"
        if durum not in MARKA_DURUMLARI:
            # Tipik varyasyonları eşle
            dl = durum.lower()
            if "red" in dl or "üstü" in dl or "çiz" in dl or "ustu cizili" in dl:
                durum = "Reddedildi"
            elif "onay" in dl:
                durum = "Onaylandı"
            else:
                durum = "Önerildi"
        bucket = items_by_sira.setdefault(sira, {"sira_no": sira, "malzeme_cinsi": malzeme, "markalar": []})
        bucket["markalar"].append(
            {
                "sira": len(bucket["markalar"]) + 1,
                "firma_unvani": firma_unvani,
                "marka": marka_adi,
                "standart": str(standart_v).strip() if standart_v else None,
                "belge_no": str(belge_no_v).strip() if belge_no_v else None,
                "belge_gecerlilik_tarihi": gecerlilik,
                "durum": durum,
            }
        )
    items = sorted(items_by_sira.values(), key=lambda x: x["sira_no"])
    return {"items": items, "warnings": warnings}


@router.post("/onay-dosyalari/{dosya_id}/excel/preview")
async def excel_preview(
    dosya_id: str,
    file: UploadFile = File(...),
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_onay_create")
    await _resolve_dosya_or_404(dosya_id, user)
    content = await file.read()
    if len(content) > 10 * 1024 * 1024:
        raise HTTPException(413, "Excel 10 MB'dan büyük olamaz")
    parsed = _parse_toki_excel(content)
    return parsed


@router.post("/onay-dosyalari/{dosya_id}/excel/import")
async def excel_import(
    dosya_id: str,
    file: UploadFile = File(...),
    replace: bool = Query(False, description="True ise mevcut kalemler önce silinir"),
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_onay_create")
    dosya = await _resolve_dosya_or_404(dosya_id, user)
    content = await file.read()
    if len(content) > 10 * 1024 * 1024:
        raise HTTPException(413, "Excel 10 MB'dan büyük olamaz")
    parsed = _parse_toki_excel(content)
    if replace:
        await db.mek_onay_kalemleri.update_many(
            {"dosya_id": dosya_id, "is_deleted": {"$ne": True}},
            {"$set": {"is_deleted": True, "updated_at": _now_iso()}},
        )
    # Mevcut en yüksek sıra_no'yu bul (replace değilse append)
    max_cur = 0
    if not replace:
        cur = await db.mek_onay_kalemleri.find(
            {"dosya_id": dosya_id, "is_deleted": {"$ne": True}}
        ).sort("sira_no", -1).to_list(1)
        if cur:
            max_cur = int(cur[0].get("sira_no") or 0)

    created_ids: List[str] = []
    for i, it in enumerate(parsed["items"], start=1):
        doc = {
            "id": str(uuid.uuid4()),
            "dosya_id": dosya_id,
            "proje_id": dosya.get("proje_id"),
            "firma_adi": dosya.get("firma_adi"),
            "sira_no": (max_cur + i) if not replace else it["sira_no"],
            "malzeme_cinsi": it["malzeme_cinsi"],
            "mahal_maddesi_idleri": [],
            "markalar": it["markalar"],
            "marka_gecmisi": [],
            "is_deleted": False,
            "created_at": _now_iso(),
            "updated_at": _now_iso(),
            "created_by": user.get("username") or user.get("email"),
        }
        await db.mek_onay_kalemleri.insert_one(doc.copy())
        created_ids.append(doc["id"])

    return {
        "ok": True,
        "eklenen": len(created_ids),
        "uyarilar": parsed["warnings"],
    }


@router.get("/onay-dosyalari/{dosya_id}/excel/export")
async def excel_export(
    dosya_id: str,
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_onay_view")
    dosya = await _resolve_dosya_or_404(dosya_id, user)
    kalemler = await db.mek_onay_kalemleri.find(
        {"dosya_id": dosya_id, "is_deleted": {"$ne": True}}
    ).sort("sira_no", 1).to_list(5000)

    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Malzeme Onay"
    for i, (h, w) in enumerate(TOKI_HEADERS, start=1):
        c = ws.cell(row=1, column=i, value=h)
        _style_header(c)
        ws.column_dimensions[get_column_letter(i)].width = w
    ws.row_dimensions[1].height = 32

    r = 2
    for k in kalemler:
        markalar = sorted(k.get("markalar") or [], key=lambda m: m.get("sira") or 999)
        if not markalar:
            markalar = [{"sira": 1, "firma_unvani": "", "marka": "", "standart": "", "belge_no": "", "belge_gecerlilik_tarihi": "", "durum": "Önerildi"}]
        start_r = r
        for m in markalar:
            firma_marka = f"{m.get('firma_unvani') or ''} — {m.get('marka') or ''}".strip(" —")
            cells = [
                k.get("sira_no"),
                k.get("malzeme_cinsi"),
                firma_marka,
                m.get("standart") or "",
                m.get("belge_no") or "",
                m.get("belge_gecerlilik_tarihi") or "",
                m.get("durum") or "Önerildi",
            ]
            for ci, v in enumerate(cells, start=1):
                c = ws.cell(row=r, column=ci, value=v)
                _style_body(c)
                if ci == 7:  # Durum renklendir
                    if (v or "").lower().startswith("onay"):
                        c.fill = PatternFill("solid", fgColor="D1FAE5")  # emerald-100
                    elif (v or "").lower().startswith("red"):
                        c.fill = PatternFill("solid", fgColor="FEE2E2")  # red-100
                        c.font = Font(strike=True)  # üstü çizili
            r += 1
        if len(markalar) > 1:
            ws.merge_cells(start_row=start_r, start_column=1, end_row=r - 1, end_column=1)
            ws.merge_cells(start_row=start_r, start_column=2, end_row=r - 1, end_column=2)

    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    fname = f"{(dosya.get('dosya_adi') or 'onay').replace(' ', '_')}.xlsx"
    return StreamingResponse(
        buf,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{fname}"'},
    )


# ============== Raporlar ==============
@router.get("/onay/kullanilacak-markalar")
async def kullanilacak_markalar(
    proje_id: Optional[str] = None,
    dosya_id: Optional[str] = None,
    user: dict = Depends(get_current_user),
):
    """Kalem başı tek satır. Alanlar: dosya_id, kalem_id, sira_no, malzeme_cinsi, kullanılacak marka ve geçerli yedekler."""
    require_permission(user, "mek_onay_view")
    scope = _firma_scope(user)
    flt: dict = {"is_deleted": {"$ne": True}}
    if proje_id:
        flt["proje_id"] = proje_id
    if dosya_id:
        flt["dosya_id"] = dosya_id
    if scope:
        flt["firma_adi"] = scope
    kalemler = await db.mek_onay_kalemleri.find(flt).sort("sira_no", 1).to_list(5000)
    out = []
    for k in kalemler:
        _clean(k)
        for m in k.get("markalar") or []:
            _enrich_marka(m)
        km = _kullanilacak_marka(k)
        yedekler = [m for m in (k.get("markalar") or []) if m.get("durum") == "Onaylandı" and m is not km and (m.get("kalan_gun") is None or m["kalan_gun"] >= 0)]
        out.append(
            {
                "dosya_id": k.get("dosya_id"),
                "kalem_id": k.get("id"),
                "sira_no": k.get("sira_no"),
                "malzeme_cinsi": k.get("malzeme_cinsi"),
                "kullanilacak_marka": km,
                "yedekler": yedekler,
                "onayli_var_mi": km is not None,
            }
        )
    # Kritik en üstte: onaylı yok ya da belge süresi dolmuş
    def rank(row):
        if not row["onayli_var_mi"]:
            return 0
        km = row["kullanilacak_marka"]
        if (km.get("kalan_gun") or 999) < 0 and not row["yedekler"]:
            return 1
        if (km.get("kalan_gun") or 999) < 30:
            return 2
        return 3
    out.sort(key=rank)
    return out


@router.get("/onay/eksik-onay")
async def eksik_onay(
    proje_id: str,
    user: dict = Depends(get_current_user),
):
    """Mahal listesinde projede_var=Evet olan ve hiçbir kaleme bağlanmamış maddeler.
    Faz 4-C henüz yoksa boş liste döner; mahal_maddeleri koleksiyonu hazır olduğunda doğru veri gelir.
    """
    require_permission(user, "mek_onay_view")
    scope = _firma_scope(user)
    # Aktif mahal maddeleri: projede_var alanı "Hayir" olmayan her şey "Evet" sayılır (eski kayıtlarda alan yok)
    mflt: dict = {
        "proje_id": proje_id,
        "is_deleted": {"$ne": True},
        "projede_var": {"$ne": "Hayir"},
    }
    if scope:
        mflt["firma_adi"] = scope
    maddeler = await db.mek_mahal_maddeleri.find(mflt).to_list(10000)
    if not maddeler:
        return []
    # Hangi maddeler kaleme bağlanmış?
    kflt: dict = {"is_deleted": {"$ne": True}, "proje_id": proje_id}
    if scope:
        kflt["firma_adi"] = scope
    kalemler = await db.mek_onay_kalemleri.find(kflt, {"mahal_maddesi_idleri": 1}).to_list(10000)
    linked_ids = set()
    for k in kalemler:
        for mid in k.get("mahal_maddesi_idleri") or []:
            linked_ids.add(mid)
    eksikler = [m for m in maddeler if m.get("id") not in linked_ids]
    for e in eksikler:
        _clean(e)
    return eksikler


@router.get("/onay/belge-ozet")
async def belge_ozet(
    proje_id: Optional[str] = None,
    user: dict = Depends(get_current_user),
):
    """Dashboard widget için özet sayaç."""
    require_permission(user, "mek_onay_view")
    scope = _firma_scope(user)
    flt: dict = {"is_deleted": {"$ne": True}}
    if proje_id:
        flt["proje_id"] = proje_id
    if scope:
        flt["firma_adi"] = scope
    kalemler = await db.mek_onay_kalemleri.find(flt).to_list(10000)
    expired = 0
    in_30 = 0
    in_60 = 0
    valid = 0
    kullanilacak_eksik = 0
    for k in kalemler:
        km = _kullanilacak_marka(k)
        if not km:
            kullanilacak_eksik += 1
            continue
        kalan = _kalan_gun(km.get("belge_gecerlilik_tarihi"))
        statu = _belge_statu(kalan)
        if statu == "Süresi dolmuş":
            expired += 1
        elif statu == "30 gün içinde":
            in_30 += 1
        elif statu == "60 gün içinde":
            in_60 += 1
        else:
            valid += 1
    return {
        "toplam_kalem": len(kalemler),
        "onayli_yok": kullanilacak_eksik,
        "belge_dolmus": expired,
        "belge_30_gun": in_30,
        "belge_60_gun": in_60,
        "belge_gecerli": valid,
    }
