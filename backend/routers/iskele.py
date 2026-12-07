from fastapi import APIRouter, HTTPException, Depends, UploadFile, File, Form, Query, BackgroundTasks
from fastapi.responses import StreamingResponse, JSONResponse, FileResponse
from typing import List, Optional, Dict, Any
from datetime import datetime, timezone
from pydantic import BaseModel
from pathlib import Path
import io
import os
import uuid
import zipfile
import json
import csv
import base64
import logging

logger = logging.getLogger(__name__)

from openpyxl import Workbook, load_workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.utils import get_column_letter
from openpyxl.chart import PieChart, Reference
from openpyxl.chart.label import DataLabelList

from models import IskeleBileseni, IskeleBileseniCreate
from routers.auth import get_current_user
from database import db
from services.permissions import apply_firma_scope, firma_scope, require_write_firma, user_write_firma

router = APIRouter(tags=["Iskele"])

# Request model for filtered export
class IskeleBileseniFilteredExportRequest(BaseModel):
    firma: Optional[str] = None
    proje_id: Optional[str] = None
    bilesen_adi_search: Optional[str] = None

# ==================== İSKELE BİLEŞEN ADLARI ====================

@router.get("/iskele-bilesen-adlari")
async def get_iskele_bilesen_adlari(current_user: dict = Depends(get_current_user)):
    bilesen_adlari = await db.iskele_bilesen_adlari.find({}, {"_id": 0}).to_list(1000)
    return bilesen_adlari

@router.post("/iskele-bilesen-adlari")
async def create_iskele_bilesen_adi(
    bilesen_adi: str,
    aciklama: Optional[str] = None,
    current_user: dict = Depends(get_current_user)
):
    if current_user["role"] != "admin":
        raise HTTPException(status_code=403, detail="Bu işlem için yetkiniz yok")
    
    existing = await db.iskele_bilesen_adlari.find_one({"bilesen_adi": bilesen_adi}, {"_id": 0})
    if existing:
        raise HTTPException(status_code=400, detail="Bu bileşen adı zaten mevcut")
    
    bilesen_id = str(uuid.uuid4())
    bilesen_data = {
        "id": bilesen_id,
        "bilesen_adi": bilesen_adi,
        "aciklama": aciklama,
        "created_at": datetime.now(timezone.utc).isoformat()
    }
    
    await db.iskele_bilesen_adlari.insert_one(bilesen_data)
    created = await db.iskele_bilesen_adlari.find_one({"id": bilesen_id}, {"_id": 0})
    return created

@router.put("/iskele-bilesen-adlari/{bilesen_id}")
async def update_iskele_bilesen_adi(
    bilesen_id: str,
    bilesen_adi: str,
    aciklama: Optional[str] = None,
    current_user: dict = Depends(get_current_user)
):
    if current_user["role"] != "admin":
        raise HTTPException(status_code=403, detail="Bu işlem için yetkiniz yok")
    
    existing = await db.iskele_bilesen_adlari.find_one({"id": bilesen_id}, {"_id": 0})
    if not existing:
        raise HTTPException(status_code=404, detail="Bileşen adı bulunamadı")
    
    update_data = {
        "bilesen_adi": bilesen_adi,
        "aciklama": aciklama
    }
    
    await db.iskele_bilesen_adlari.update_one({"id": bilesen_id}, {"$set": update_data})
    updated = await db.iskele_bilesen_adlari.find_one({"id": bilesen_id}, {"_id": 0})
    return updated

@router.delete("/iskele-bilesen-adlari/{bilesen_id}")
async def delete_iskele_bilesen_adi(
    bilesen_id: str,
    current_user: dict = Depends(get_current_user)
):
    if current_user["role"] != "admin":
        raise HTTPException(status_code=403, detail="Bu işlem için yetkiniz yok")
    
    result = await db.iskele_bilesen_adlari.delete_one({"id": bilesen_id})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Bileşen adı bulunamadı")
    
    return {"message": "Bileşen adı silindi"}


# ===== TOPLU EKLEME: Şablon İndir + Excel Yükle =====

@router.get("/iskele-bilesen-adlari/template/excel")
async def download_bilesen_adi_template(current_user: dict = Depends(get_current_user)):
    """Boş şablon Excel dosyası indir"""
    if current_user["role"] != "admin":
        raise HTTPException(status_code=403, detail="Bu işlem için yetkiniz yok")

    wb = Workbook()
    ws = wb.active
    ws.title = "Bilesen Adlari"

    # Headers
    headers = ["Sıra No", "Ekipman Adı", "Seri No", "Açıklama"]
    header_fill = PatternFill(start_color="1E40AF", end_color="1E40AF", fill_type="solid")
    header_font = Font(name="Calibri", size=11, bold=True, color="FFFFFF")
    align_center = Alignment(horizontal="center", vertical="center", wrap_text=True)
    thin = Side(border_style="thin", color="CBD5E1")
    border = Border(top=thin, bottom=thin, left=thin, right=thin)

    for col_idx, h in enumerate(headers, 1):
        cell = ws.cell(row=1, column=col_idx, value=h)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = align_center
        cell.border = border

    # Örnek satırlar
    sample_rows = [
        [1, "AR DİKME LW 2.00 M", "2617200", "Örnek - Ekipman adı (zorunlu), Seri No opsiyoneldir"],
        [2, "BE O-ALÜ ERİŞİM PLATFORMU T9 1.57 M MERD.SİZ", "3871157", ""],
        [3, "AR ÇAPRAZ ELEMAN LW 1.09X2.00 M", "2683109", ""],
    ]
    for r_idx, row in enumerate(sample_rows, 2):
        for c_idx, val in enumerate(row, 1):
            cell = ws.cell(row=r_idx, column=c_idx, value=val)
            cell.border = border
            cell.alignment = Alignment(horizontal="left" if c_idx == 2 else "center", vertical="center", wrap_text=True)

    # Sütun genişlikleri
    ws.column_dimensions["A"].width = 10
    ws.column_dimensions["B"].width = 50
    ws.column_dimensions["C"].width = 18
    ws.column_dimensions["D"].width = 40
    ws.row_dimensions[1].height = 28

    # Talimat sayfası
    ws2 = wb.create_sheet("Talimatlar")
    instructions = [
        "Ekipmanİz - İskele Bileşen Adları Toplu Yükleme Şablonu",
        "",
        "1. 'Bilesen Adlari' sekmesinde her satıra bir bileşen ekleyin.",
        "2. 'Ekipman Adı' alanı zorunludur. Boş satırlar atlanır.",
        "3. 'Sıra No' bilgi amaçlıdır; sistem otomatik sıralar.",
        "4. 'Seri No' opsiyoneldir (varsa yazın).",
        "5. 'Açıklama' opsiyoneldir.",
        "6. Aynı bileşen adı tekrar yüklenirse atlanır (yinelenenler eklenmez).",
        "7. Dosyayı kaydedip 'Toplu Yükle' butonu ile sisteme yükleyin.",
    ]
    for r_idx, txt in enumerate(instructions, 1):
        c = ws2.cell(row=r_idx, column=1, value=txt)
        if r_idx == 1:
            c.font = Font(bold=True, size=14, color="1E40AF")
        elif r_idx in (3, 4, 5, 6, 7, 8, 9):
            c.font = Font(size=11)
    ws2.column_dimensions["A"].width = 80

    output = io.BytesIO()
    wb.save(output)
    output.seek(0)
    return StreamingResponse(
        output,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="iskele_bilesen_adlari_sablon.xlsx"'}
    )


@router.post("/iskele-bilesen-adlari/bulk-upload")
async def bulk_upload_bilesen_adlari(
    file: UploadFile = File(...),
    current_user: dict = Depends(get_current_user)
):
    """Doldurulmuş şablonu yükleyip toplu bileşen adı ekle"""
    if current_user["role"] != "admin":
        raise HTTPException(status_code=403, detail="Bu işlem için yetkiniz yok")

    if not file.filename.lower().endswith((".xlsx", ".xls")):
        raise HTTPException(status_code=400, detail="Sadece Excel (.xlsx) dosyaları kabul edilir")

    try:
        content = await file.read()
        wb = load_workbook(io.BytesIO(content), data_only=True)
        # 'Bilesen Adlari' sekmesini tercih et; yoksa ilk sekme
        if "Bilesen Adlari" in wb.sheetnames:
            ws = wb["Bilesen Adlari"]
        else:
            ws = wb.active
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Excel dosyası okunamadı: {e}")

    added = 0
    skipped_existing = 0
    skipped_empty = 0
    failed_rows = []

    # Header'ı algıla: ilk satır
    first_row = [str(c.value).strip().lower() if c.value is not None else "" for c in ws[1]]

    # Sütun indeksleri (varsayılan: A=sıra, B=ekipman adı, C=seri no, D=açıklama)
    idx_ad = 1  # B
    idx_seri = 2  # C
    idx_aciklama = 3  # D

    # Header eşleştirmesi
    for i, h in enumerate(first_row):
        if "ekipman" in h or "bileşen" in h or "bilesen" in h or h == "ad":
            idx_ad = i
        elif "seri" in h:
            idx_seri = i
        elif "açıklama" in h or "aciklama" in h:
            idx_aciklama = i

    # 2. satırdan itibaren oku
    rows = list(ws.iter_rows(min_row=2, values_only=True))

    for row_no, row in enumerate(rows, 2):
        try:
            if not row or idx_ad >= len(row):
                skipped_empty += 1
                continue
            ad_val = row[idx_ad]
            if ad_val is None or str(ad_val).strip() == "":
                skipped_empty += 1
                continue
            bilesen_adi = str(ad_val).strip()

            # Seri No
            seri_no = None
            if idx_seri < len(row) and row[idx_seri] is not None:
                seri_no_raw = row[idx_seri]
                if isinstance(seri_no_raw, float) and seri_no_raw.is_integer():
                    seri_no = str(int(seri_no_raw))
                else:
                    seri_no = str(seri_no_raw).strip() or None

            # Açıklama
            aciklama = None
            if idx_aciklama < len(row) and row[idx_aciklama] is not None:
                aciklama = str(row[idx_aciklama]).strip() or None

            # Mevcut mu?
            existing = await db.iskele_bilesen_adlari.find_one({"bilesen_adi": bilesen_adi}, {"_id": 0})
            if existing:
                skipped_existing += 1
                continue

            doc = {
                "id": str(uuid.uuid4()),
                "bilesen_adi": bilesen_adi,
                "seri_no": seri_no,
                "aciklama": aciklama,
                "created_at": datetime.now(timezone.utc).isoformat(),
            }
            await db.iskele_bilesen_adlari.insert_one(doc)
            added += 1
        except Exception as e:
            failed_rows.append({"row": row_no, "error": str(e)})

    return {
        "message": "Toplu yükleme tamamlandı",
        "added": added,
        "skipped_existing": skipped_existing,
        "skipped_empty": skipped_empty,
        "failed_rows": failed_rows,
        "total_processed": added + skipped_existing + skipped_empty + len(failed_rows),
    }


@router.post("/iskele-bilesen-adlari/bulk-create")
async def bulk_create_bilesen_adlari(
    items: List[dict],
    current_user: dict = Depends(get_current_user)
):
    """JSON ile birden çok bileşen adı ekle (manuel toplu satır girişi için)"""
    if current_user["role"] != "admin":
        raise HTTPException(status_code=403, detail="Bu işlem için yetkiniz yok")

    added = 0
    skipped_existing = 0
    skipped_empty = 0
    for item in items:
        ad = (item.get("bilesen_adi") or "").strip()
        if not ad:
            skipped_empty += 1
            continue
        existing = await db.iskele_bilesen_adlari.find_one({"bilesen_adi": ad}, {"_id": 0})
        if existing:
            skipped_existing += 1
            continue
        doc = {
            "id": str(uuid.uuid4()),
            "bilesen_adi": ad,
            "seri_no": (item.get("seri_no") or None),
            "aciklama": (item.get("aciklama") or None),
            "created_at": datetime.now(timezone.utc).isoformat(),
        }
        await db.iskele_bilesen_adlari.insert_one(doc)
        added += 1

    return {
        "message": "Toplu ekleme tamamlandı",
        "added": added,
        "skipped_existing": skipped_existing,
        "skipped_empty": skipped_empty,
    }

# ==================== İSKELE BİLEŞENLERİ ====================

@router.get("/iskele-bilesenleri")
async def get_iskele_bilesenleri(
    current_user: dict = Depends(get_current_user),
    limit: int = 500
):
    from services.permissions import require_permission
    require_permission(current_user, "iskele_view")
    query = {"is_deleted": {"$ne": True}}
    apply_firma_scope(query, current_user, "firma_adi")
    
    bilesenleri = await db.iskele_bilesenleri.find(query, {"_id": 0}).to_list(limit)
    return bilesenleri

@router.post("/iskele-bilesenleri")
async def create_iskele_bileseni(
    bilesen: IskeleBileseniCreate,
    current_user: dict = Depends(get_current_user)
):
    if current_user["role"] not in ["admin", "inspector"]:
        raise HTTPException(status_code=403, detail="İskele bileşeni ekleme yetkiniz yok")
    from services.permissions import require_permission
    require_permission(current_user, "iskele_create")
    
    proje = await db.projeler.find_one({"id": bilesen.proje_id}, {"_id": 0})
    if not proje:
        raise HTTPException(status_code=404, detail="Proje bulunamadı")
    
    bilesen_id = str(uuid.uuid4())
    bilesen_data = {
        **bilesen.model_dump(),
        "id": bilesen_id,
        "proje_adi": proje.get("proje_adi", ""),
        "iskele_periyodu": "6 Aylık",
        "created_by": current_user["id"],
        "created_by_username": current_user.get("username", current_user.get("email", "")),
        "created_at": datetime.now(timezone.utc).isoformat(),
        "updated_at": datetime.now(timezone.utc).isoformat()
    }
    
    bilesen_data["firma_adi"] = require_write_firma(current_user, bilesen_data.get("firma_adi"))
    await db.iskele_bilesenleri.insert_one(bilesen_data)
    
    created = await db.iskele_bilesenleri.find_one({"id": bilesen_id}, {"_id": 0})
    return created

@router.get("/iskele-bilesenleri/filter-options")
async def get_iskele_filter_options(current_user: dict = Depends(get_current_user)):
    """Filtreleme için firma ve proje listesini getir"""
    bilesenleri = await db.iskele_bilesenleri.find(
        apply_firma_scope({}, current_user, "firma_adi"),
        {"_id": 0, "firma_adi": 1, "proje_id": 1, "proje_adi": 1},
    ).to_list(100000)
    
    firmalar = set()
    projeler = {}
    
    for b in bilesenleri:
        if b.get('firma_adi'):
            firmalar.add(b['firma_adi'])
        if b.get('proje_id') and b.get('proje_adi'):
            projeler[b['proje_id']] = b['proje_adi']
    
    return {
        "firmalar": sorted(list(firmalar)),
        "projeler": [{"id": k, "adi": v} for k, v in sorted(projeler.items(), key=lambda x: x[1])]
    }

@router.get("/iskele-bilesenleri/{bilesen_id}")
async def get_iskele_bileseni(
    bilesen_id: str,
    current_user: dict = Depends(get_current_user)
):
    query = {"id": bilesen_id, "is_deleted": {"$ne": True}}
    apply_firma_scope(query, current_user, "firma_adi")
    bilesen = await db.iskele_bilesenleri.find_one(query, {"_id": 0})
    if not bilesen:
        raise HTTPException(status_code=404, detail="İskele bileşeni bulunamadı")
    return bilesen

@router.put("/iskele-bilesenleri/{bilesen_id}")
async def update_iskele_bileseni(
    bilesen_id: str,
    bilesen_update: IskeleBileseniCreate,
    current_user: dict = Depends(get_current_user)
):
    if current_user["role"] not in ["admin", "inspector"]:
        raise HTTPException(status_code=403, detail="İskele bileşeni güncelleme yetkiniz yok")
    
    exist_query = {"id": bilesen_id, "is_deleted": {"$ne": True}}
    apply_firma_scope(exist_query, current_user, "firma_adi")
    existing = await db.iskele_bilesenleri.find_one(exist_query, {"_id": 0})
    if not existing:
        raise HTTPException(status_code=404, detail="İskele bileşeni bulunamadı")
    
    update_data = bilesen_update.model_dump()
    update_data["firma_adi"] = require_write_firma(current_user, update_data.get("firma_adi"))
    update_data["updated_at"] = datetime.now(timezone.utc).isoformat()
    update_data["iskele_periyodu"] = "6 Aylık"
    
    await db.iskele_bilesenleri.update_one(
        {"id": bilesen_id},
        {"$set": update_data}
    )
    
    updated = await db.iskele_bilesenleri.find_one({"id": bilesen_id}, {"_id": 0})
    return updated

@router.delete("/iskele-bilesenleri/{bilesen_id}")
async def delete_iskele_bileseni(
    bilesen_id: str,
    current_user: dict = Depends(get_current_user)
):
    if current_user["role"] not in ["admin", "inspector"]:
        raise HTTPException(status_code=403, detail="İskele bileşeni silme yetkiniz yok")

    now_iso = datetime.now(timezone.utc).isoformat()
    result = await db.iskele_bilesenleri.update_one(
        apply_firma_scope({"id": bilesen_id, "is_deleted": {"$ne": True}}, current_user, "firma_adi"),
        {"$set": {
            "is_deleted": True,
            "deleted_at": now_iso,
            "deleted_by": current_user.get("id"),
            "deleted_by_username": current_user.get("username") or "Bilinmiyor",
        }},
    )
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="İskele bileşeni bulunamadı")

    return {"message": "İskele bileşeni geri dönüşüm kutusuna taşındı", "soft_deleted": True}

@router.post("/iskele-bilesenleri/bulk-delete")
async def bulk_delete_iskele_bilesenleri_route(
    bilesen_ids: List[str],
    current_user: dict = Depends(get_current_user)
):
    if current_user["role"] not in ["admin", "inspector"]:
        raise HTTPException(status_code=403, detail="İskele bileşeni silme yetkiniz yok")

    if not bilesen_ids:
        raise HTTPException(status_code=400, detail="Silinecek bileşen ID'leri belirtilmedi")

    now_iso = datetime.now(timezone.utc).isoformat()
    result = await db.iskele_bilesenleri.update_many(
        apply_firma_scope({"id": {"$in": bilesen_ids}, "is_deleted": {"$ne": True}}, current_user, "firma_adi"),
        {"$set": {
            "is_deleted": True,
            "deleted_at": now_iso,
            "deleted_by": current_user.get("id"),
            "deleted_by_username": current_user.get("username") or "Bilinmiyor",
        }},
    )
    return {
        "message": f"{result.modified_count} iskele bileşeni geri dönüşüm kutusuna taşındı",
        "deleted_count": result.modified_count,
        "soft_deleted": True,
    }

# ==================== İSKELE EXCEL ====================

@router.get("/iskele-bilesenleri/excel/export")
async def export_iskele_excel(current_user: dict = Depends(get_current_user)):
    query = {"is_deleted": {"$ne": True}}
    apply_firma_scope(query, current_user, "firma_adi")
    
    bilesenleri = await db.iskele_bilesenleri.find(query, {"_id": 0}).to_list(1000)
    
    wb = Workbook()
    ws = wb.active
    ws.title = "İskele Bileşenleri"
    
    headers = [
        "Bileşen Adı", "Malzeme Kodu", "Bileşen Adedi", "Firma Adı",
        "Geçerlilik Tarihi", "Uygunluk", "Açıklama", "Proje Adı"
    ]
    
    header_fill = PatternFill(start_color="1e40af", end_color="1e40af", fill_type="solid")
    header_font = Font(color="FFFFFF", bold=True)
    
    for col, header in enumerate(headers, 1):
        cell = ws.cell(row=1, column=col, value=header)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="center", vertical="center")
    
    for row_idx, bilesen in enumerate(bilesenleri, 2):
        ws.cell(row=row_idx, column=1, value=bilesen.get("bileşen_adi", ""))
        ws.cell(row=row_idx, column=2, value=bilesen.get("malzeme_kodu", ""))
        ws.cell(row=row_idx, column=3, value=bilesen.get("bileşen_adedi", 0))
        ws.cell(row=row_idx, column=4, value=bilesen.get("firma_adi", ""))
        ws.cell(row=row_idx, column=5, value=bilesen.get("gecerlilik_tarihi", ""))
        ws.cell(row=row_idx, column=6, value=bilesen.get("uygunluk", ""))
        ws.cell(row=row_idx, column=7, value=bilesen.get("aciklama", ""))
        ws.cell(row=row_idx, column=8, value=bilesen.get("proje_adi", ""))
    
    for col in ws.columns:
        column = col[0].column_letter
        ws.column_dimensions[column].width = 20
    
    excel_file = io.BytesIO()
    wb.save(excel_file)
    excel_file.seek(0)
    
    return StreamingResponse(
        excel_file,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f"attachment; filename=iskele_bilesenleri_{datetime.now().strftime('%Y%m%d')}.xlsx"}
    )


EXPORT_THRESHOLD_ITEMS = 200           # Bu eşiğin üzerinde arka plan jobu tetiklenir
EXPORT_THRESHOLD_BYTES = 250 * 1024 * 1024  # 250 MB (tahmini)
EXPORT_DIR = ROOT_PATH = None  # Tanım aşağıda


def _get_export_dir() -> Path:
    """Lazy import to avoid module-level path issues."""
    from pathlib import Path as _Path
    d = _Path(__file__).parent.parent.parent / "uploads" / "exports"
    d.mkdir(parents=True, exist_ok=True)
    return d


def _safe_segment(text: str, fallback: str = "bilesen") -> str:
    if not text:
        return fallback
    cleaned = "".join(c if c.isalnum() or c in ("-", "_") else "_" for c in str(text)).strip("_")
    return (cleaned or fallback)[:60]


def _ext_from_mime(mime: str) -> str:
    return {
        "image/png": "png", "image/jpeg": "jpg", "image/jpg": "jpg",
        "image/gif": "gif", "image/webp": "webp", "application/pdf": "pdf",
    }.get(mime, "bin")


def _build_iskele_query(
    current_user: dict,
    proje_id: Optional[str],
    firma_adi: Optional[str],
    uygunluk: Optional[str],
    search: Optional[str],
) -> Dict[str, Any]:
    query: Dict[str, Any] = {}
    # Deny-by-default: tüm non-admin roller kendi firmasıyla sınırlı; ?firma_adi= yalnızca admin için
    if firma_scope(current_user) is None:
        if firma_adi and firma_adi != "all":
            query["firma_adi"] = firma_adi
    else:
        apply_firma_scope(query, current_user, "firma_adi")
    if proje_id and proje_id != "all":
        query["proje_id"] = proje_id
    if uygunluk and uygunluk != "all":
        query["uygunluk"] = uygunluk
    if search:
        # MongoDB regex search (case-insensitive) — daha verimli, in-memory filter'a göre
        regex = {"$regex": search, "$options": "i"}
        query["$or"] = [
            {"bileşen_adi": regex}, {"malzeme_kodu": regex},
            {"firma_adi": regex}, {"proje_adi": regex},
        ]
    return query


async def _iter_bilesenler_batched(query: Dict[str, Any], batch_size: int = 100):
    """
    Motor async cursor — RAM'i koruyarak `batch_size` paketler halinde yield eder.
    Tüm koleksiyonu .to_list() ile çekmek yerine asenkron sayfalandırma.
    """
    cursor = db.iskele_bilesenleri.find(query, {"_id": 0}).batch_size(batch_size)
    async for doc in cursor:
        yield doc


def _component_to_zip_entries(b: dict):
    """
    Tek bir bileşen için ZIP'e yazılacak medya entry'lerini ve özet bilgileri üretir.
    Generator: (path, bytes_iterator) tuple'ları yield eder + en sonda summary dict.
    """
    bid = b.get("id", "unknown")
    kod = _safe_segment(b.get("malzeme_kodu") or b.get("bileşen_adi"), "bilesen")
    folder = f"medya/{kod}__{bid[:8]}"

    gorseller = b.get("gorseller", []) or []
    medya_refs = []
    media_entries = []

    for idx, img in enumerate(gorseller, start=1):
        try:
            if isinstance(img, str) and img.startswith("data:"):
                header, b64data = img.split(",", 1)
                mime = header.split(";")[0].replace("data:", "") or "application/octet-stream"
                ext = _ext_from_mime(mime)
                file_bytes = base64.b64decode(b64data)
                file_name = f"{folder}/img_{idx:02d}.{ext}"
                media_entries.append((file_name, file_bytes))
                medya_refs.append({"file": file_name, "mime": mime, "size": len(file_bytes)})
            elif isinstance(img, str) and (img.startswith("http") or img.startswith("/")):
                medya_refs.append({"file": img, "mime": None, "size": None, "external": True})
        except Exception as e:
            medya_refs.append({"file": None, "error": str(e)})

    slim = {k: v for k, v in b.items() if k != "gorseller"}
    slim["medya_klasoru"] = folder if medya_refs else None
    slim["medya"] = medya_refs

    csv_row = [
        b.get("bileşen_adi", ""), b.get("malzeme_kodu", ""),
        b.get("bileşen_adedi", ""), b.get("firma_adi", ""),
        b.get("proje_adi", ""), b.get("gecerlilik_tarihi", ""),
        b.get("uygunluk", ""), (b.get("aciklama", "") or "").replace("\n", " "),
        b.get("created_at", ""), len(medya_refs),
        folder if medya_refs else "",
    ]
    return media_entries, slim, csv_row


async def _estimate_export_size(query: Dict[str, Any]) -> tuple:
    """
    Sayım + tahmini bayt boyutu. Her bileşenin görsellerinin yaklaşık base64 uzunluğunu
    okuyarak büyüklük tahmini yapar (gorseller alanını fetch etmeden $size + agg ile).
    """
    total_count = await db.iskele_bilesenleri.count_documents(query)
    # Tahmini medya boyutu — aggregation ile gorseller dizi uzunluğunu topla
    pipeline = [
        {"$match": query},
        {"$project": {"media_count": {"$size": {"$ifNull": ["$gorseller", []]}}}},
        {"$group": {"_id": None, "total_media": {"$sum": "$media_count"}}},
    ]
    cursor = db.iskele_bilesenleri.aggregate(pipeline)
    media_total = 0
    async for row in cursor:
        media_total = row.get("total_media", 0)
    # Kaba tahmin: ortalama 200 KB / görsel (base64 decode sonrası)
    estimated_bytes = media_total * 200 * 1024
    return total_count, media_total, estimated_bytes


def _make_readme(total_items: int, filter_info: dict) -> bytes:
    return (
        f"Ekipmanİz - İskele Bileşenleri Toplu Dışa Aktarım\n"
        f"Oluşturulma: {datetime.now(timezone.utc).isoformat()}\n"
        f"Kayıt Sayısı: {total_items}\n"
        f"Filtre: {json.dumps(filter_info, ensure_ascii=False)}\n\n"
        f"Yapı:\n"
        f" - data/components.json : Tüm detay veriler.\n"
        f" - data/components.csv  : Tablolaştırılmış özet (UTF-8 BOM).\n"
        f" - medya/<malzeme_kodu>__<id>/ : Her bileşenin görselleri.\n"
        f" - errors.log : (varsa) işlem sırasında oluşan hata kayıtları.\n"
    ).encode("utf-8")


async def _stream_zip_generator(
    query: Dict[str, Any], filter_info: dict, batch_size: int = 100
):
    """
    zipstream-ng ile streaming ZIP üretici.
    DB'den batch_size paketler halinde okur, ZipStream'e ekler.
    Tek iterasyon ile ZIP chunk'larını response'a yield eder.
    """
    from zipstream import ZipStream, ZIP_DEFLATED

    zs = ZipStream(compress_type=ZIP_DEFLATED)

    slim_components: List[dict] = []
    csv_rows: List[list] = [[
        "bilesen_adi", "malzeme_kodu", "bilesen_adedi", "firma_adi",
        "proje_adi", "gecerlilik_tarihi", "uygunluk", "aciklama",
        "olusturma_tarihi", "medya_dosya_sayisi", "medya_klasoru",
    ]]
    errors: List[str] = []

    # Motor batch cursor — RAM'i koruyarak okur
    processed = 0
    async for b in _iter_bilesenler_batched(query, batch_size=batch_size):
        try:
            media_entries, slim, csv_row = _component_to_zip_entries(b)
            for fname, fbytes in media_entries:
                zs.add(fbytes, fname)
            slim_components.append(slim)
            csv_rows.append(csv_row)
            processed += 1
        except Exception as e:
            errors.append(f"[{b.get('id', '?')}] {e}")
            logger.exception("Bileşen işlenirken hata: %s", e)

    # README + JSON + CSV
    zs.add(_make_readme(processed, filter_info), "README.txt")

    zs.add(json.dumps({
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "filter": filter_info,
        "total": processed,
        "items": slim_components,
    }, ensure_ascii=False, indent=2).encode("utf-8"), "data/components.json")

    csv_buf = io.StringIO()
    csv.writer(csv_buf, quoting=csv.QUOTE_MINIMAL).writerows(csv_rows)
    zs.add(csv_buf.getvalue().encode("utf-8-sig"), "data/components.csv")

    if errors:
        zs.add(("\n".join(errors)).encode("utf-8"), "errors.log")

    # ZipStream iterable — chunk'lar üretildikçe yield et
    for chunk in zs:
        yield chunk


async def _build_zip_to_disk(task_id: str, query: Dict[str, Any], filter_info: dict):
    """
    Arka plan jobu: zipstream-ng ile ZIP'i diske yazar.
    İlerleme her N bileşende bir MongoDB'deki export_tasks belgesine güncellenir.
    """
    from zipstream import ZipStream, ZIP_DEFLATED
    export_dir = _get_export_dir()
    output_path = export_dir / f"{task_id}.zip"

    total_items = await db.iskele_bilesenleri.count_documents(query)
    await db.export_tasks.update_one(
        {"id": task_id},
        {"$set": {"status": "processing", "total_items": total_items, "progress": 0}},
    )

    zs = ZipStream(compress_type=ZIP_DEFLATED)

    slim_components: List[dict] = []
    csv_rows: List[list] = [[
        "bilesen_adi", "malzeme_kodu", "bilesen_adedi", "firma_adi",
        "proje_adi", "gecerlilik_tarihi", "uygunluk", "aciklama",
        "olusturma_tarihi", "medya_dosya_sayisi", "medya_klasoru",
    ]]
    errors: List[Dict[str, Any]] = []
    media_count = 0

    try:
        # Önce tüm verileri ZipStream'e ekle (batch okuma)
        processed = 0
        async for b in _iter_bilesenler_batched(query, batch_size=100):
            try:
                media_entries, slim, csv_row = _component_to_zip_entries(b)
                for fname, fbytes in media_entries:
                    zs.add(fbytes, fname)
                    media_count += 1
                slim_components.append(slim)
                csv_rows.append(csv_row)
                processed += 1
            except Exception as e:
                errors.append({"id": b.get("id", "?"), "error": str(e)})
                logger.exception("Bileşen işlenirken hata")

            # İlerleme güncellemesi (her 10 bileşende)
            if processed % 10 == 0 or processed == total_items:
                progress = int((processed / total_items) * 100) if total_items else 100
                await db.export_tasks.update_one(
                    {"id": task_id},
                    {"$set": {
                        "processed_items": processed,
                        "progress": min(progress, 95),  # son %5 finalize için
                        "media_count": media_count,
                    }},
                )

        # README + JSON + CSV
        zs.add(_make_readme(processed, filter_info), "README.txt")
        zs.add(json.dumps({
            "exported_at": datetime.now(timezone.utc).isoformat(),
            "filter": filter_info,
            "total": processed,
            "items": slim_components,
        }, ensure_ascii=False, indent=2).encode("utf-8"), "data/components.json")

        csv_buf = io.StringIO()
        csv.writer(csv_buf, quoting=csv.QUOTE_MINIMAL).writerows(csv_rows)
        zs.add(csv_buf.getvalue().encode("utf-8-sig"), "data/components.csv")

        if errors:
            zs.add(json.dumps(errors, ensure_ascii=False, indent=2).encode("utf-8"), "errors.json")

        # Diske yaz - ZipStream'i iterate ederek chunk chunk
        with open(output_path, "wb") as out_fh:
            for chunk in zs:
                out_fh.write(chunk)

        file_size = output_path.stat().st_size
        await db.export_tasks.update_one(
            {"id": task_id},
            {"$set": {
                "status": "completed",
                "progress": 100,
                "processed_items": processed,
                "media_count": media_count,
                "file_path": str(output_path),
                "file_size_bytes": file_size,
                "errors": errors,
                "completed_at": datetime.now(timezone.utc).isoformat(),
            }},
        )
        logger.info(f"Export task {task_id} tamamlandı: {processed} bileşen, {media_count} medya, {file_size/(1024*1024):.1f} MB")
    except Exception as e:
        logger.exception("Export task failed: %s", task_id)
        await db.export_tasks.update_one(
            {"id": task_id},
            {"$set": {
                "status": "failed",
                "error": str(e),
                "completed_at": datetime.now(timezone.utc).isoformat(),
            }},
        )
        try:
            if output_path.exists():
                output_path.unlink()
        except Exception:
            pass


@router.get("/iskele-bilesenleri/export/zip")
async def export_iskele_zip(
    background_tasks: BackgroundTasks,
    proje_id: Optional[str] = None,
    firma_adi: Optional[str] = None,
    uygunluk: Optional[str] = None,
    search: Optional[str] = None,
    force_background: bool = False,
    current_user: dict = Depends(get_current_user),
):
    """
    Optimize Edilmiş Toplu Dışa Aktarım:
    - Eşik (200 bileşen / 250 MB) altında: zipstream-ng + Motor batch cursor ile DOĞRUDAN STREAM
    - Eşik üstünde: BackgroundTasks ile arka plan jobu başlatır, 202 ile task_id döner
    """
    query = _build_iskele_query(current_user, proje_id, firma_adi, uygunluk, search)

    total_count, media_total, estimated_bytes = await _estimate_export_size(query)

    if total_count == 0:
        raise HTTPException(status_code=404, detail="Filtreye uygun bileşen bulunamadı")

    should_background = (
        force_background
        or total_count >= EXPORT_THRESHOLD_ITEMS
        or estimated_bytes >= EXPORT_THRESHOLD_BYTES
    )

    filter_info = {
        "proje_id": proje_id, "firma_adi": firma_adi,
        "uygunluk": uygunluk, "search": search,
    }

    # === BÜYÜK EXPORT: arka plan jobu ===
    if should_background:
        from models.export_task import ExportTask
        task = ExportTask(
            total_items=total_count,
            media_count=media_total,
            filter=filter_info,
            created_by=current_user.get("id"),
        )
        doc = task.model_dump()
        doc["created_at"] = doc["created_at"].isoformat()
        await db.export_tasks.insert_one(doc)

        background_tasks.add_task(_build_zip_to_disk, task.id, query, filter_info)

        return JSONResponse(
            status_code=202,
            content={
                "task_id": task.id,
                "status": "pending",
                "total_items": total_count,
                "estimated_size_mb": round(estimated_bytes / (1024 * 1024), 1),
                "message": "Dosyanız arka planda hazırlanıyor. İlerleme için status endpoint'ini kullanın.",
                "status_url": f"/api/iskele-bilesenleri/export/status/{task.id}",
                "download_url": f"/api/iskele-bilesenleri/export/download/{task.id}",
            },
        )

    # === KÜÇÜK EXPORT: doğrudan stream ===
    filename = f"iskele_bilesenleri_{datetime.now().strftime('%Y%m%d_%H%M%S')}.zip"
    return StreamingResponse(
        _stream_zip_generator(query, filter_info, batch_size=100),
        media_type="application/zip",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Cache-Control": "no-store",
            "X-Total-Items": str(total_count),
            "X-Media-Count": str(media_total),
        },
    )


@router.get("/iskele-bilesenleri/export/status/{task_id}")
async def get_export_task_status(task_id: str, current_user: dict = Depends(get_current_user)):
    """Arka plan export jobunun durumunu sorgular."""
    task = await db.export_tasks.find_one({"id": task_id}, {"_id": 0})
    if not task:
        raise HTTPException(status_code=404, detail="Export görevi bulunamadı")
    # Yetki: yalnızca jobu oluşturan kullanıcı veya admin
    if current_user.get("role") != "admin" and task.get("created_by") != current_user.get("id"):
        raise HTTPException(status_code=403, detail="Bu göreve erişim yetkiniz yok")
    return task


@router.get("/iskele-bilesenleri/export/download/{task_id}")
async def download_export_task(task_id: str, current_user: dict = Depends(get_current_user)):
    """Tamamlanmış arka plan exportunun ZIP dosyasını indirir."""
    task = await db.export_tasks.find_one({"id": task_id}, {"_id": 0})
    if not task:
        raise HTTPException(status_code=404, detail="Export görevi bulunamadı")
    if current_user.get("role") != "admin" and task.get("created_by") != current_user.get("id"):
        raise HTTPException(status_code=403, detail="Bu göreve erişim yetkiniz yok")
    if task.get("status") != "completed":
        raise HTTPException(status_code=409, detail=f"Görev henüz tamamlanmadı (durum: {task.get('status')})")

    file_path = task.get("file_path")
    if not file_path or not os.path.exists(file_path):
        raise HTTPException(status_code=410, detail="Export dosyası bulunamadı veya silindi")

    filename = f"iskele_bilesenleri_{task_id[:8]}.zip"
    return FileResponse(file_path, media_type="application/zip", filename=filename)

@router.get("/iskele-bilesenleri/excel/template")
async def download_iskele_template():
    wb = Workbook()
    ws = wb.active
    ws.title = "İskele Bileşenleri Şablonu"
    
    headers = [
        "Bileşen Adı", "Malzeme Kodu", "Bileşen Adedi", "Firma Adı",
        "Geçerlilik Tarihi", "Uygunluk", "Açıklama"
    ]
    
    header_fill = PatternFill(start_color="1e40af", end_color="1e40af", fill_type="solid")
    header_font = Font(color="FFFFFF", bold=True)
    
    for col, header in enumerate(headers, 1):
        cell = ws.cell(row=1, column=col, value=header)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="center", vertical="center")
    
    examples = [
        ["Çelik Direk", "CD-001", 10, "ABC İnşaat", "2025-12-31", "Uygun", "Standart çelik direk"],
        ["Bağlantı Elemanı", "BE-002", 50, "XYZ Yapı", "2025-06-30", "Uygun", ""],
        ["Destek Parçası", "DP-003", 25, "Test Firma", "", "Uygun Değil", "Kontrol gerekli"]
    ]
    
    for row_idx, example in enumerate(examples, 2):
        for col, value in enumerate(example, 1):
            ws.cell(row=row_idx, column=col, value=value)
    
    for col in ws.columns:
        column = col[0].column_letter
        ws.column_dimensions[column].width = 20
    
    excel_file = io.BytesIO()
    wb.save(excel_file)
    excel_file.seek(0)
    
    return StreamingResponse(
        excel_file,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": "attachment; filename=iskele_bilesenleri_sablonu.xlsx"}
    )

@router.post("/iskele-bilesenleri/excel/import")
async def import_iskele_excel(
    file: UploadFile = File(...),
    proje_id: str = Form(...),
    current_user: dict = Depends(get_current_user)
):
    if current_user["role"] not in ["admin", "inspector"]:
        raise HTTPException(status_code=403, detail="İskele bileşeni içe aktarma yetkiniz yok")
    require_write_firma(current_user)  # firması olmayan non-admin → 403
    
    if not file.filename.endswith(('.xlsx', '.xls')):
        raise HTTPException(status_code=400, detail="Sadece Excel dosyaları yüklenebilir")
    
    proje = await db.projeler.find_one({"id": proje_id}, {"_id": 0})
    if not proje:
        raise HTTPException(status_code=404, detail="Proje bulunamadı")
    
    proje_adi = proje.get("proje_adi", "")
    
    content = await file.read()
    excel_file = io.BytesIO(content)
    
    try:
        wb = load_workbook(excel_file)
        ws = wb.active
        
        imported_count = 0
        errors = []
        
        for row_idx, row in enumerate(ws.iter_rows(min_row=2, values_only=True), 2):
            if not any(row):
                continue
            
            try:
                def get_cell(index):
                    return row[index] if index < len(row) and row[index] is not None else None
                
                bilesen_adi = str(get_cell(0)) if get_cell(0) else ""
                malzeme_kodu = str(get_cell(1)) if get_cell(1) else ""
                bilesen_adedi_raw = get_cell(2)
                firma_adi = str(get_cell(3)) if get_cell(3) else ""
                # Non-admin dosyadaki firmayı değil kendi firmasını yazar
                firma_adi = user_write_firma(current_user, firma_adi) or ""
                gecerlilik_tarihi = str(get_cell(4)) if get_cell(4) else None
                uygunluk = str(get_cell(5)) if get_cell(5) else "Uygun"
                aciklama = str(get_cell(6)) if get_cell(6) else None
                
                if not bilesen_adi or not malzeme_kodu or not firma_adi:
                    errors.append(f"Satır {row_idx}: Zorunlu alanlar eksik")
                    continue
                
                try:
                    bilesen_adedi = int(bilesen_adedi_raw) if bilesen_adedi_raw else 1
                    if bilesen_adedi < 1:
                        errors.append(f"Satır {row_idx}: Bileşen adedi en az 1 olmalıdır")
                        continue
                except (ValueError, TypeError):
                    errors.append(f"Satır {row_idx}: Bileşen adedi geçersiz")
                    continue
                
                bilesen_id = str(uuid.uuid4())
                bilesen_data = {
                    "id": bilesen_id,
                    "proje_id": proje_id,
                    "proje_adi": proje_adi,
                    "bileşen_adi": bilesen_adi,
                    "malzeme_kodu": malzeme_kodu,
                    "bileşen_adedi": bilesen_adedi,
                    "firma_adi": firma_adi,
                    "iskele_periyodu": "6 Aylık",
                    "gecerlilik_tarihi": gecerlilik_tarihi,
                    "uygunluk": uygunluk,
                    "aciklama": aciklama,
                    "gorseller": [],
                    "created_by": current_user["id"],
                    "created_by_username": current_user.get("username", current_user.get("email", "")),
                    "created_at": datetime.now(timezone.utc).isoformat(),
                    "updated_at": datetime.now(timezone.utc).isoformat()
                }
                
                await db.iskele_bilesenleri.insert_one(bilesen_data)
                imported_count += 1
                
            except Exception as e:
                errors.append(f"Satır {row_idx}: {str(e)}")
                continue
        
        return {
            "message": f"{imported_count} iskele bileşeni başarıyla içe aktarıldı",
            "imported_count": imported_count,
            "errors": errors
        }
    
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Excel dosyası işlenemedi: {str(e)}")


# ==================== FİLTRELENMİŞ İSTATİSTİKLER VE EXCEL EXPORT ====================

@router.get("/iskele-bilesenleri/stats/filtered")
async def get_iskele_bilesenleri_filtered_stats(
    firma: Optional[str] = Query(None),
    proje_id: Optional[str] = Query(None),
    bilesen_adi_search: Optional[str] = Query(None),
    current_user: dict = Depends(get_current_user)
):
    """Filtrelenmiş iskele bileşenleri istatistiklerini getir"""
    query = {}
    # Deny-by-default: ?firma= yalnızca admin için; diğerleri kendi firmasıyla sınırlı
    if firma_scope(current_user) is None:
        if firma and firma != 'all':
            query["firma_adi"] = firma
    else:
        apply_firma_scope(query, current_user, "firma_adi")
    if proje_id and proje_id != 'all':
        query["proje_id"] = proje_id
    
    bilesenleri = await db.iskele_bilesenleri.find(query, {"_id": 0}).to_list(100000)
    
    # Apply search filter in Python (for partial match)
    if bilesen_adi_search:
        search_lower = bilesen_adi_search.lower()
        bilesenleri = [b for b in bilesenleri if search_lower in (b.get('bileşen_adi', '') or '').lower()]

    def _adet(b):
        """bileşen_adedi alanını güvenli şekilde integer olarak döndür."""
        val = b.get('bileşen_adedi')
        try:
            if val is None or val == '':
                return 0
            return int(float(val))
        except (ValueError, TypeError):
            return 0

    # Belge (kayıt) sayısı — referans için
    total_records = len(bilesenleri)

    # Adet bazlı toplamlar (sahadaki gerçek miktar)
    total = sum(_adet(b) for b in bilesenleri)
    uygun = sum(_adet(b) for b in bilesenleri if b.get('uygunluk') == 'Uygun')
    uygun_degil = sum(_adet(b) for b in bilesenleri if b.get('uygunluk') == 'Uygun Değil')

    # Uygunluk oranı (adet bazlı)
    uygunluk_orani = round((uygun / total) * 100, 1) if total > 0 else 0
    
    # Bileşen dağılımı (adet bazlı toplam — zaten doğruydu)
    bilesen_map = {}
    for b in bilesenleri:
        adi = b.get('bileşen_adi')
        if adi:
            bilesen_map[adi] = bilesen_map.get(adi, 0) + _adet(b)
    
    bilesen_dagilim = [
        {"bileşen_adi": k, "count": v}
        for k, v in sorted(bilesen_map.items(), key=lambda x: x[1], reverse=True)
    ]
    
    return {
        # Adet bazlı (saha gerçeği)
        "total": total,
        "uygun": uygun,
        "uygun_degil": uygun_degil,
        "uygunluk_orani": uygunluk_orani,
        # Dashboard widget'ı eski anahtar adlarıyla uyumlu olsun diye
        "toplam": total,
        # Belge sayısı (kaç farklı kayıt var — referans amaçlı)
        "total_records": total_records,
        "bilesen_dagilim": bilesen_dagilim
    }


async def _get_stok_detay_rows(current_user: dict) -> list:
    """Bileşen adına göre gruplanmış stok satırlarını döndürür."""
    # Deny-by-default: tüm non-admin roller yalnızca kendi firmasının stoğunu görür
    query = apply_firma_scope({}, current_user, "firma_adi")

    pipeline = [
        {"$match": query},
        {"$group": {
            "_id": "$bileşen_adi",
            "toplam_stok": {"$sum": {"$convert": {
                "input": "$bileşen_adedi", "to": "double",
                "onError": 0, "onNull": 0
            }}},
            "malzeme_kodu": {"$first": "$malzeme_kodu"},
            "firma_adi": {"$first": "$firma_adi"},
        }},
        {"$sort": {"_id": 1}},
    ]

    rows = await db.iskele_bilesenleri.aggregate(pipeline).to_list(10000)
    return [
        {
            "bilesen_adi": r["_id"] or "Bilinmeyen",
            "malzeme_kodu": r.get("malzeme_kodu") or "-",
            "toplam_stok": int(r.get("toplam_stok") or 0),
            "firma_adi": r.get("firma_adi") or "-",
        }
        for r in rows
    ]


@router.get("/iskele-bilesenleri/stats/stok-detay")
async def get_iskele_stok_detay(current_user: dict = Depends(get_current_user)):
    """Bileşen adına göre gruplanmış stok detayı (Dashboard tablosu için)"""
    return await _get_stok_detay_rows(current_user)


@router.get("/iskele-bilesenleri/stats/stok-detay/excel")
async def export_stok_detay_excel(
    search: Optional[str] = Query(None),
    current_user: dict = Depends(get_current_user)
):
    """Bileşen stok detay tablosunu Excel olarak dışa aktar (arama filtresi destekli)"""
    rows = await _get_stok_detay_rows(current_user)

    if search and search.strip():
        q = search.strip().lower()
        rows = [
            r for r in rows
            if q in r["bilesen_adi"].lower()
            or q in r["malzeme_kodu"].lower()
            or q in r["firma_adi"].lower()
        ]

    wb = Workbook()
    ws = wb.active
    ws.title = "Bileşen Stok Detayı"

    headers = ["Bileşen Adı", "Malzeme Kodu", "Toplam Stok Adedi", "Firma"]
    header_fill = PatternFill(start_color="0e7490", end_color="0e7490", fill_type="solid")
    header_font = Font(color="FFFFFF", bold=True)

    for col, header in enumerate(headers, 1):
        cell = ws.cell(row=1, column=col, value=header)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="center", vertical="center")

    for row_idx, r in enumerate(rows, 2):
        ws.cell(row=row_idx, column=1, value=r["bilesen_adi"])
        ws.cell(row=row_idx, column=2, value=r["malzeme_kodu"])
        ws.cell(row=row_idx, column=3, value=r["toplam_stok"])
        ws.cell(row=row_idx, column=4, value=r["firma_adi"])

    # Genel toplam satırı
    total_row = len(rows) + 2
    total_font = Font(bold=True)
    ws.cell(row=total_row, column=1, value="GENEL TOPLAM").font = total_font
    ws.cell(row=total_row, column=3, value=sum(r["toplam_stok"] for r in rows)).font = total_font

    for col in ws.columns:
        ws.column_dimensions[col[0].column_letter].width = 24

    excel_file = io.BytesIO()
    wb.save(excel_file)
    excel_file.seek(0)

    return StreamingResponse(
        excel_file,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f"attachment; filename=bilesen_stok_detay_{datetime.now().strftime('%Y%m%d')}.xlsx"}
    )


@router.post("/iskele-bilesenleri/excel/export-filtered")
async def export_iskele_bilesenleri_filtered(
    request: IskeleBileseniFilteredExportRequest,
    current_user: dict = Depends(get_current_user)
):
    """Filtrelenmiş iskele bileşenlerini Dashboard görünümünde Excel'e aktar"""
    query = {}
    # Deny-by-default: firma filtresi yalnızca admin için; diğerleri kendi firmasıyla sınırlı
    if firma_scope(current_user) is None:
        if request.firma and request.firma != 'all':
            query["firma_adi"] = request.firma
    else:
        apply_firma_scope(query, current_user, "firma_adi")
    if request.proje_id and request.proje_id != 'all':
        query["proje_id"] = request.proje_id
    
    bilesenleri = await db.iskele_bilesenleri.find(query, {"_id": 0}).to_list(100000)
    
    # Apply search filter
    if request.bilesen_adi_search:
        search_lower = request.bilesen_adi_search.lower()
        bilesenleri = [b for b in bilesenleri if search_lower in (b.get('bileşen_adi', '') or '').lower()]
    
    if not bilesenleri:
        raise HTTPException(status_code=404, detail="Filtrelere uyan bileşen bulunamadı")
    
    # Calculate stats
    today = datetime.now(timezone.utc)
    total = len(bilesenleri)
    uygun = sum(1 for b in bilesenleri if b.get('uygunluk') == 'Uygun')
    uygun_degil = sum(1 for b in bilesenleri if b.get('uygunluk') == 'Uygun Değil')
    uygunluk_orani = round((uygun / total) * 100, 1) if total > 0 else 0
    
    # Bileşen dağılımı
    bilesen_map = {}
    for b in bilesenleri:
        adi = b.get('bileşen_adi')
        if adi:
            bilesen_map[adi] = bilesen_map.get(adi, 0) + b.get('bileşen_adedi', 1)
    bilesen_list = sorted(bilesen_map.items(), key=lambda x: x[1], reverse=True)
    
    # Firma dağılımı
    firma_map = {}
    for b in bilesenleri:
        firma = b.get('firma_adi')
        if firma:
            firma_map[firma] = firma_map.get(firma, 0) + b.get('bileşen_adedi', 1)
    firma_list = sorted(firma_map.items(), key=lambda x: x[1], reverse=True)
    
    # Create workbook
    wb = Workbook()
    
    # ===== DASHBOARD SHEET =====
    ws_dashboard = wb.active
    ws_dashboard.title = "Dashboard"
    ws_dashboard.sheet_view.showGridLines = False
    
    # Set column widths
    for col in range(1, 25):
        ws_dashboard.column_dimensions[get_column_letter(col)].width = 6
    
    # Colors
    teal_border = Side(style='medium', color='0d9488')
    green_border = Side(style='medium', color='16a34a')
    red_border = Side(style='medium', color='dc2626')
    blue_border = Side(style='medium', color='2563eb')
    
    teal_fill = PatternFill(start_color='ccfbf1', end_color='ccfbf1', fill_type='solid')
    green_fill = PatternFill(start_color='dcfce7', end_color='dcfce7', fill_type='solid')
    red_fill = PatternFill(start_color='fee2e2', end_color='fee2e2', fill_type='solid')
    blue_fill = PatternFill(start_color='dbeafe', end_color='dbeafe', fill_type='solid')
    white_fill = PatternFill(start_color='FFFFFF', end_color='FFFFFF', fill_type='solid')
    header_fill = PatternFill(start_color='f3f4f6', end_color='f3f4f6', fill_type='solid')
    
    # White background
    for row in range(1, 50):
        for col in range(1, 25):
            ws_dashboard.cell(row=row, column=col).fill = white_fill
    
    # Title
    title_cell = ws_dashboard.cell(row=2, column=2, value="İskele Bileşenleri Dashboard")
    title_cell.font = Font(bold=True, size=18, color='0d9488')
    ws_dashboard.merge_cells('B2:T2')
    
    # Filter info
    filter_info = []
    if request.firma and request.firma != 'all':
        filter_info.append(f"Firma: {request.firma}")
    if request.proje_id and request.proje_id != 'all':
        proje = await db.projeler.find_one({"id": request.proje_id}, {"_id": 0})
        if proje:
            filter_info.append(f"Proje: {proje.get('proje_adi', '')}")
    if request.bilesen_adi_search:
        filter_info.append(f"Arama: {request.bilesen_adi_search}")
    
    filter_text = " | ".join(filter_info) if filter_info else "Tüm Veriler"
    filter_cell = ws_dashboard.cell(row=3, column=2, value=f"Filtreler: {filter_text}  |  Oluşturma: {today.strftime('%d.%m.%Y %H:%M')}")
    filter_cell.font = Font(size=10, color='6b7280', italic=True)
    ws_dashboard.merge_cells('B3:T3')
    
    # Helper function to create card
    def create_card(start_row, start_col, end_col, title, value, border_color, fill_color, text_color):
        title_cell = ws_dashboard.cell(row=start_row, column=start_col, value=title)
        title_cell.font = Font(bold=True, size=10, color='374151')
        title_cell.alignment = Alignment(horizontal='center', vertical='center')
        
        value_cell = ws_dashboard.cell(row=start_row + 1, column=start_col, value=value)
        value_cell.font = Font(bold=True, size=28, color=text_color)
        value_cell.alignment = Alignment(horizontal='center', vertical='center')
        
        ws_dashboard.merge_cells(start_row=start_row, start_column=start_col, end_row=start_row, end_column=end_col)
        ws_dashboard.merge_cells(start_row=start_row + 1, start_column=start_col, end_row=start_row + 1, end_column=end_col)
        
        for row in range(start_row, start_row + 2):
            for col in range(start_col, end_col + 1):
                cell = ws_dashboard.cell(row=row, column=col)
                cell.fill = fill_color
                left = border_color if col == start_col else None
                right = border_color if col == end_col else None
                top = border_color if row == start_row else None
                bottom = border_color if row == start_row + 1 else None
                cell.border = Border(left=left, right=right, top=top, bottom=bottom)
    
    # Create stat cards (Row 5-6)
    create_card(5, 2, 5, "Toplam", total, teal_border, teal_fill, '0d9488')
    create_card(5, 7, 10, "Uygun", uygun, green_border, green_fill, '16a34a')
    create_card(5, 12, 15, "Uygun Değil", uygun_degil, red_border, red_fill, 'dc2626')
    create_card(5, 17, 20, f"Oran (%{uygunluk_orani})", f"{uygunluk_orani}%", blue_border, blue_fill, '2563eb')
    
    # Distribution tables
    row_colors = ['ccfbf1', 'a7f3d0', 'fef3c7', 'fecaca', 'ddd6fe', 'bfdbfe', 'fbcfe8', 'e0e7ff']
    
    def create_distribution_table(start_row, start_col, title, data_list, max_items=10):
        t_cell = ws_dashboard.cell(row=start_row, column=start_col, value=title)
        t_cell.font = Font(bold=True, size=12, color='1f2937')
        ws_dashboard.merge_cells(start_row=start_row, start_column=start_col, end_row=start_row, end_column=start_col + 5)
        
        ws_dashboard.cell(row=start_row + 2, column=start_col, value="Ad").font = Font(bold=True, size=10, color='374151')
        ws_dashboard.cell(row=start_row + 2, column=start_col).fill = header_fill
        ws_dashboard.merge_cells(start_row=start_row + 2, start_column=start_col, end_row=start_row + 2, end_column=start_col + 3)
        
        ws_dashboard.cell(row=start_row + 2, column=start_col + 4, value="Adet").font = Font(bold=True, size=10, color='374151')
        ws_dashboard.cell(row=start_row + 2, column=start_col + 4).fill = header_fill
        ws_dashboard.cell(row=start_row + 2, column=start_col + 4).alignment = Alignment(horizontal='center')
        
        ws_dashboard.cell(row=start_row + 2, column=start_col + 5, value="Oran").font = Font(bold=True, size=10, color='374151')
        ws_dashboard.cell(row=start_row + 2, column=start_col + 5).fill = header_fill
        ws_dashboard.cell(row=start_row + 2, column=start_col + 5).alignment = Alignment(horizontal='center')
        
        for idx, (name, count) in enumerate(data_list[:max_items]):
            row_num = start_row + 3 + idx
            percentage = round((count / total) * 100) if total > 0 else 0
            color = row_colors[idx % len(row_colors)]
            row_fill = PatternFill(start_color=color, end_color=color, fill_type='solid')
            
            name_cell = ws_dashboard.cell(row=row_num, column=start_col, value=name[:25] if len(name) > 25 else name)
            name_cell.font = Font(size=9, color='374151')
            name_cell.fill = row_fill
            ws_dashboard.merge_cells(start_row=row_num, start_column=start_col, end_row=row_num, end_column=start_col + 3)
            
            count_cell = ws_dashboard.cell(row=row_num, column=start_col + 4, value=count)
            count_cell.font = Font(size=9, color='374151', bold=True)
            count_cell.fill = row_fill
            count_cell.alignment = Alignment(horizontal='center')
            
            pct_cell = ws_dashboard.cell(row=row_num, column=start_col + 5, value=f"%{percentage}")
            pct_cell.font = Font(size=9, color='6b7280')
            pct_cell.fill = row_fill
            pct_cell.alignment = Alignment(horizontal='center')
    
    # Bileşen Dağılımı (Row 9, Col B)
    create_distribution_table(9, 2, "Bileşen Dağılımı", bilesen_list, 10)
    
    # Firma Dağılımı (Row 9, Col I)
    create_distribution_table(9, 9, "Firma Dağılımı", firma_list, 10)
    
    # Pie chart data (hidden sheet)
    ws_chart_data = wb.create_sheet("ChartData")
    ws_chart_data.cell(row=1, column=1, value="Uygunluk")
    ws_chart_data.cell(row=1, column=2, value="Adet")
    ws_chart_data.cell(row=2, column=1, value="Uygun")
    ws_chart_data.cell(row=2, column=2, value=uygun)
    ws_chart_data.cell(row=3, column=1, value="Uygun Değil")
    ws_chart_data.cell(row=3, column=2, value=uygun_degil)
    ws_chart_data.sheet_state = 'hidden'
    
    # Pie chart
    pie = PieChart()
    pie.title = "Uygunluk Durumu"
    labels = Reference(ws_chart_data, min_col=1, min_row=2, max_row=3)
    data = Reference(ws_chart_data, min_col=2, min_row=1, max_row=3)
    pie.add_data(data, titles_from_data=True)
    pie.set_categories(labels)
    pie.dataLabels = DataLabelList()
    pie.dataLabels.showPercent = True
    pie.dataLabels.showVal = True
    pie.width = 10
    pie.height = 7
    ws_dashboard.add_chart(pie, "P9")
    
    # ===== DATA SHEET =====
    ws_data = wb.create_sheet("Bileşenler")
    
    headers = ["Bileşen Adı", "Malzeme Kodu", "Adet", "Firma", "Proje", "Uygunluk", "Geçerlilik", "Açıklama"]
    header_fill_data = PatternFill(start_color="0d9488", end_color="0d9488", fill_type="solid")
    header_font = Font(color="FFFFFF", bold=True)
    
    for col, header in enumerate(headers, 1):
        cell = ws_data.cell(row=1, column=col, value=header)
        cell.fill = header_fill_data
        cell.font = header_font
        cell.alignment = Alignment(horizontal="center", vertical="center")
    
    for row_idx, bilesen in enumerate(bilesenleri, 2):
        ws_data.cell(row=row_idx, column=1, value=bilesen.get("bileşen_adi", ""))
        ws_data.cell(row=row_idx, column=2, value=bilesen.get("malzeme_kodu", ""))
        ws_data.cell(row=row_idx, column=3, value=bilesen.get("bileşen_adedi", 1))
        ws_data.cell(row=row_idx, column=4, value=bilesen.get("firma_adi", ""))
        ws_data.cell(row=row_idx, column=5, value=bilesen.get("proje_adi", ""))
        ws_data.cell(row=row_idx, column=6, value=bilesen.get("uygunluk", ""))
        ws_data.cell(row=row_idx, column=7, value=bilesen.get("gecerlilik_tarihi", ""))
        ws_data.cell(row=row_idx, column=8, value=bilesen.get("aciklama", ""))
    
    # Auto-fit columns
    for col in ws_data.columns:
        max_length = 0
        column = col[0].column_letter
        for cell in col:
            try:
                if len(str(cell.value)) > max_length:
                    max_length = len(str(cell.value))
            except Exception:
                pass
        ws_data.column_dimensions[column].width = min(max_length + 2, 40)
    
    excel_file = io.BytesIO()
    wb.save(excel_file)
    excel_file.seek(0)
    
    # Filename
    filter_parts = []
    if request.firma and request.firma != 'all':
        filter_parts.append(request.firma[:10])
    if request.proje_id and request.proje_id != 'all':
        filter_parts.append("proje")
    if request.bilesen_adi_search:
        filter_parts.append("arama")
    
    filter_suffix = "_".join(filter_parts) if filter_parts else "tum"
    filename = f"iskele_bilesenleri_{filter_suffix}_{total}_adet.xlsx"
    
    return StreamingResponse(
        excel_file,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f"attachment; filename={filename}"}
    )
