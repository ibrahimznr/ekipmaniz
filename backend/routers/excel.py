from fastapi import APIRouter, HTTPException, Depends, UploadFile, File, Form, Query
from fastapi.responses import StreamingResponse
from typing import List, Optional
from datetime import datetime, timezone
from pydantic import BaseModel
import io

from openpyxl import Workbook, load_workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.utils import get_column_letter
from openpyxl.chart import PieChart, Reference
from openpyxl.chart.label import DataLabelList

from models import Rapor
from routers.auth import get_current_user
from services.permissions import require_write_firma, scoped_proje
from database import db
from utils import generate_rapor_no
from constants import SEHIRLER

router = APIRouter(prefix="/excel", tags=["Excel"])

# ─────────────────────────── Rapor sütunları ───────────────────────────
# Katalog services/rapor_excel.py'de (dışa aktarma seçimi + içe aktarma şablonu aynı listeden).
from services import rapor_excel as rx


def _sutunlar(secim) -> list:
    try:
        return rx.secimi_dogrula(secim)
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e))


def _write_rapor_headers(ws, sutunlar, header_fill_hex="1e40af", start_row=1):
    """Seçilen sütunların başlıklarını yaz, formatla, genişlikleri ayarla."""
    header_fill = PatternFill(start_color=header_fill_hex, end_color=header_fill_hex, fill_type="solid")
    header_font = Font(color="FFFFFF", bold=True)
    for idx, anahtar in enumerate(sutunlar, 1):
        title = rx.SUTUN[anahtar]["baslik"]
        cell = ws.cell(row=start_row, column=idx, value=title)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        genislik = 48 if anahtar in rx.LISTE_PARCALARI else max(14, min(len(title) + 4, 32))
        ws.column_dimensions[get_column_letter(idx)].width = genislik
    ws.row_dimensions[start_row].height = 32


def _write_rapor_row(ws, row_idx, rapor, sutunlar):
    """Bir rapor kaydını seçilen sütun sırasına göre yaz. Bağlantı hyperlink, listeler çok satırlı."""
    for idx, anahtar in enumerate(sutunlar, 1):
        value = rx.hucre_degeri(rapor, anahtar)
        cell = ws.cell(row=row_idx, column=idx, value=value)
        if anahtar == "fiziki_qr_linki" and value:
            cell.hyperlink = value
            cell.font = Font(color="1155CC", underline="single")
        elif anahtar in rx.LISTE_PARCALARI or anahtar in ("kontrol_metodu", "kanaat", "aciklama"):
            cell.alignment = Alignment(wrap_text=True, vertical="top")


@router.get("/sutunlar")
async def excel_sutunlari(current_user: dict = Depends(get_current_user)):
    """Dışa aktarmada seçilebilecek sütunlar (gruplu) ve varsayılan seçim."""
    return {"gruplar": rx.katalog(), "varsayilan": rx.VARSAYILAN}


# Request model for selective export
class ExcelExportRequest(BaseModel):
    rapor_ids: List[str]
    sutunlar: Optional[List[str]] = None   # boş → varsayılan sütunlar (services/rapor_excel.VARSAYILAN)

# Request model for filtered export
class FilteredExcelExportRequest(BaseModel):
    proje_id: Optional[str] = None
    sehir: Optional[str] = None
    firma: Optional[str] = None
    sutunlar: Optional[List[str]] = None

@router.post("/export")
async def export_excel_selected(request: ExcelExportRequest, current_user: dict = Depends(get_current_user)):
    """Seçili raporları Excel'e aktar"""
    if not request.rapor_ids:
        raise HTTPException(status_code=400, detail="En az bir rapor seçilmelidir")
    sutunlar = _sutunlar(request.sutunlar)
    
    raporlar = await db.raporlar.find({"id": {"$in": request.rapor_ids}, "is_deleted": {"$ne": True}}, {"_id": 0}).to_list(10000)
    # Admin dışı kullanıcılar sadece kendi firmalarının raporlarını export edebilir
    # (firmasız non-admin → hiçbiri; PK firması kullanıcısı → atanmış müşterileri de)
    from services.permissions import firma_kapsaminda
    raporlar = [r for r in raporlar if firma_kapsaminda(current_user, r.get("firma"))]
    
    if not raporlar:
        raise HTTPException(status_code=404, detail="Seçilen raporlar bulunamadı")
    
    wb = Workbook()
    ws = wb.active
    ws.title = "Raporlar"

    _write_rapor_headers(ws, sutunlar, header_fill_hex="1e40af")
    for row_idx, rapor in enumerate(raporlar, 2):
        _write_rapor_row(ws, row_idx, rapor, sutunlar)

    ws.freeze_panes = "A2"

    excel_file = io.BytesIO()
    wb.save(excel_file)
    excel_file.seek(0)
    
    return StreamingResponse(
        excel_file,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f"attachment; filename=raporlar_{len(raporlar)}_adet.xlsx"}
    )

@router.post("/export-filtered")
async def export_excel_filtered(request: FilteredExcelExportRequest, current_user: dict = Depends(get_current_user)):
    """Filtrelenmiş raporları Dashboard görünümünde Excel'e aktar"""
    sutunlar = _sutunlar(request.sutunlar)
    
    # Build query based on filters
    query = {"is_deleted": {"$ne": True}}
    if request.proje_id and request.proje_id != 'all':
        query["proje_id"] = request.proje_id
    if request.sehir and request.sehir != 'all':
        query["sehir"] = request.sehir
    if request.firma and request.firma != 'all':
        query["firma"] = request.firma
    # Admin dışı kullanıcılar sadece kendi firmalarının raporlarını export edebilir
    from services.permissions import apply_firma_scope
    apply_firma_scope(query, current_user, "firma")
    
    raporlar = await db.raporlar.find(query, {"_id": 0}).to_list(10000)
    
    if not raporlar:
        raise HTTPException(status_code=404, detail="Filtrelere uyan rapor bulunamadı")
    
    # Calculate statistics
    today = datetime.now(timezone.utc)
    current_month = today.month
    current_year = today.year
    
    total_count = len(raporlar)
    uygun_count = len([r for r in raporlar if r.get('uygunluk') == 'Uygun'])
    uygun_degil_count = len([r for r in raporlar if r.get('uygunluk') == 'Uygun Değil'])
    
    # This month's reports
    monthly_count = 0
    for r in raporlar:
        created_at = r.get('created_at')
        if created_at:
            if isinstance(created_at, str):
                try:
                    created_at = datetime.fromisoformat(created_at.replace('Z', '+00:00'))
                except Exception:
                    continue
            if created_at.month == current_month and created_at.year == current_year:
                monthly_count += 1
    
    # Category distribution
    kategori_map = {}
    for r in raporlar:
        kategori = r.get('kategori')
        if kategori:
            kategori_map[kategori] = kategori_map.get(kategori, 0) + 1
    kategori_list = sorted(kategori_map.items(), key=lambda x: x[1], reverse=True)
    
    # Firma distribution
    firma_map = {}
    firma_uygun_map = {}
    firma_uygun_degil_map = {}
    for r in raporlar:
        firma = r.get('firma')
        if firma:
            firma_map[firma] = firma_map.get(firma, 0) + 1
            if r.get('uygunluk') == 'Uygun':
                firma_uygun_map[firma] = firma_uygun_map.get(firma, 0) + 1
            elif r.get('uygunluk') == 'Uygun Değil':
                firma_uygun_degil_map[firma] = firma_uygun_degil_map.get(firma, 0) + 1
    firma_list = sorted(firma_map.items(), key=lambda x: x[1], reverse=True)
    
    # Proje distribution
    proje_map = {}
    for r in raporlar:
        proje_adi = r.get('proje_adi')
        if proje_adi:
            proje_map[proje_adi] = proje_map.get(proje_adi, 0) + 1
    proje_list = sorted(proje_map.items(), key=lambda x: x[1], reverse=True)
    
    # Create workbook
    wb = Workbook()
    
    # ===== DASHBOARD SHEET =====
    ws_dashboard = wb.active
    ws_dashboard.title = "Dashboard"
    
    # Hide gridlines
    ws_dashboard.sheet_view.showGridLines = False
    
    # Set column widths
    for col in range(1, 30):
        ws_dashboard.column_dimensions[get_column_letter(col)].width = 5
    
    # Define colors
    blue_border = Side(style='medium', color='1e40af')
    purple_border = Side(style='medium', color='7c3aed')
    green_border = Side(style='medium', color='16a34a')
    red_border = Side(style='medium', color='dc2626')
    
    blue_fill = PatternFill(start_color='dbeafe', end_color='dbeafe', fill_type='solid')
    purple_fill = PatternFill(start_color='ede9fe', end_color='ede9fe', fill_type='solid')
    green_fill = PatternFill(start_color='dcfce7', end_color='dcfce7', fill_type='solid')
    red_fill = PatternFill(start_color='fee2e2', end_color='fee2e2', fill_type='solid')
    white_fill = PatternFill(start_color='FFFFFF', end_color='FFFFFF', fill_type='solid')
    header_fill = PatternFill(start_color='f3f4f6', end_color='f3f4f6', fill_type='solid')
    
    # Apply white background
    for row in range(1, 70):
        for col in range(1, 30):
            ws_dashboard.cell(row=row, column=col).fill = white_fill
    
    # Title
    title_cell = ws_dashboard.cell(row=2, column=2, value="Ekipmanİz Dashboard Raporu")
    title_cell.font = Font(bold=True, size=18, color='1e40af')
    ws_dashboard.merge_cells('B2:Z2')
    
    # Filter info
    filter_info = []
    if request.proje_id and request.proje_id != 'all':
        proje = await db.projeler.find_one({"id": request.proje_id}, {"_id": 0})
        if proje:
            filter_info.append(f"Proje: {proje.get('proje_adi', '')}")
    if request.sehir and request.sehir != 'all':
        filter_info.append(f"İl: {request.sehir}")
    if request.firma and request.firma != 'all':
        filter_info.append(f"Firma: {request.firma}")
    
    filter_text = " | ".join(filter_info) if filter_info else "Tüm Veriler"
    filter_cell = ws_dashboard.cell(row=3, column=2, value=f"Filtreler: {filter_text}  |  Oluşturma: {today.strftime('%d.%m.%Y %H:%M')}")
    filter_cell.font = Font(size=10, color='6b7280', italic=True)
    ws_dashboard.merge_cells('B3:Z3')
    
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
    create_card(5, 2, 5, "Toplam Rapor", total_count, blue_border, blue_fill, '1e40af')
    create_card(5, 7, 10, "Bu Ay", monthly_count, purple_border, purple_fill, '7c3aed')
    create_card(5, 12, 15, "Uygun", uygun_count, green_border, green_fill, '16a34a')
    create_card(5, 17, 20, "Uygun Değil", uygun_degil_count, red_border, red_fill, 'dc2626')
    
    # ===== DISTRIBUTION TABLES =====
    row_colors = ['e0e7ff', 'ddd6fe', 'dcfce7', 'fef3c7', 'fee2e2', 'e0f2fe', 'fce7f3', 'ecfccb']
    
    def create_distribution_table(start_row, start_col, title, data_list, max_items=10):
        # Title
        t_cell = ws_dashboard.cell(row=start_row, column=start_col, value=title)
        t_cell.font = Font(bold=True, size=12, color='1f2937')
        ws_dashboard.merge_cells(start_row=start_row, start_column=start_col, end_row=start_row, end_column=start_col + 5)
        
        # Headers
        ws_dashboard.cell(row=start_row + 2, column=start_col, value="Ad").font = Font(bold=True, size=10, color='374151')
        ws_dashboard.cell(row=start_row + 2, column=start_col).fill = header_fill
        ws_dashboard.merge_cells(start_row=start_row + 2, start_column=start_col, end_row=start_row + 2, end_column=start_col + 3)
        
        ws_dashboard.cell(row=start_row + 2, column=start_col + 4, value="Adet").font = Font(bold=True, size=10, color='374151')
        ws_dashboard.cell(row=start_row + 2, column=start_col + 4).fill = header_fill
        ws_dashboard.cell(row=start_row + 2, column=start_col + 4).alignment = Alignment(horizontal='center')
        
        ws_dashboard.cell(row=start_row + 2, column=start_col + 5, value="Oran").font = Font(bold=True, size=10, color='374151')
        ws_dashboard.cell(row=start_row + 2, column=start_col + 5).fill = header_fill
        ws_dashboard.cell(row=start_row + 2, column=start_col + 5).alignment = Alignment(horizontal='center')
        
        # Data rows
        for idx, (name, count) in enumerate(data_list[:max_items]):
            row_num = start_row + 3 + idx
            percentage = round((count / total_count) * 100) if total_count > 0 else 0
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
    
    # Kategori Dağılımı (Row 9, Col B)
    create_distribution_table(9, 2, "Kategori Dağılımı", kategori_list, 10)
    
    # Firma Dağılımı (Row 9, Col I)
    create_distribution_table(9, 9, "Firmalara Göre Dağılım", firma_list, 10)
    
    # Proje Dağılımı (Row 9, Col P)
    create_distribution_table(9, 16, "Projelere Göre Dağılım", proje_list, 10)
    
    # ===== PIE CHART DATA (Hidden Sheet) =====
    ws_chart_data = wb.create_sheet("ChartData")
    
    # Uygunluk pie chart data
    ws_chart_data.cell(row=1, column=1, value="Uygunluk")
    ws_chart_data.cell(row=1, column=2, value="Adet")
    ws_chart_data.cell(row=2, column=1, value="Uygun")
    ws_chart_data.cell(row=2, column=2, value=uygun_count)
    ws_chart_data.cell(row=3, column=1, value="Uygun Değil")
    ws_chart_data.cell(row=3, column=2, value=uygun_degil_count)
    
    # Firma Uygunluk data (Top 5 firms)
    ws_chart_data.cell(row=5, column=1, value="Firma")
    ws_chart_data.cell(row=5, column=2, value="Uygun")
    ws_chart_data.cell(row=5, column=3, value="Uygun Değil")
    
    top_firmalar = firma_list[:5]
    for idx, (firma, count) in enumerate(top_firmalar):
        row = 6 + idx
        ws_chart_data.cell(row=row, column=1, value=firma[:20] if len(firma) > 20 else firma)
        ws_chart_data.cell(row=row, column=2, value=firma_uygun_map.get(firma, 0))
        ws_chart_data.cell(row=row, column=3, value=firma_uygun_degil_map.get(firma, 0))
    
    # Hide the chart data sheet
    ws_chart_data.sheet_state = 'hidden'
    
    # ===== CREATE PIE CHART FOR UYGUNLUK =====
    pie_uygunluk = PieChart()
    pie_uygunluk.title = "Uygunluk Durumu"
    
    labels_uygunluk = Reference(ws_chart_data, min_col=1, min_row=2, max_row=3)
    data_uygunluk = Reference(ws_chart_data, min_col=2, min_row=1, max_row=3)
    pie_uygunluk.add_data(data_uygunluk, titles_from_data=True)
    pie_uygunluk.set_categories(labels_uygunluk)
    
    pie_uygunluk.dataLabels = DataLabelList()
    pie_uygunluk.dataLabels.showPercent = True
    pie_uygunluk.dataLabels.showVal = True
    pie_uygunluk.dataLabels.showCatName = False
    
    pie_uygunluk.width = 12
    pie_uygunluk.height = 8
    
    # Add pie chart to dashboard
    ws_dashboard.add_chart(pie_uygunluk, "W9")
    
    # ===== PIE CHART FOR FIRMA UYGUNLUK (Stacked Bar Alternative) =====
    # Create a second pie chart showing firma distribution
    if len(top_firmalar) > 0:
        pie_firma = PieChart()
        pie_firma.title = "En Çok Rapor Olan Firmalar"
        
        # Use firma_list data for pie
        ws_chart_data.cell(row=15, column=1, value="Firma")
        ws_chart_data.cell(row=15, column=2, value="Toplam")
        for idx, (firma, count) in enumerate(top_firmalar):
            row = 16 + idx
            ws_chart_data.cell(row=row, column=1, value=firma[:15] if len(firma) > 15 else firma)
            ws_chart_data.cell(row=row, column=2, value=count)
        
        labels_firma = Reference(ws_chart_data, min_col=1, min_row=16, max_row=15 + len(top_firmalar))
        data_firma = Reference(ws_chart_data, min_col=2, min_row=15, max_row=15 + len(top_firmalar))
        pie_firma.add_data(data_firma, titles_from_data=True)
        pie_firma.set_categories(labels_firma)
        
        pie_firma.dataLabels = DataLabelList()
        pie_firma.dataLabels.showPercent = True
        pie_firma.dataLabels.showVal = False
        pie_firma.dataLabels.showCatName = True
        
        pie_firma.width = 12
        pie_firma.height = 8
        
        ws_dashboard.add_chart(pie_firma, "W22")
    
    # Set wider columns for distribution tables
    for col in ['B', 'C', 'D', 'E', 'F', 'G', 'I', 'J', 'K', 'L', 'M', 'N', 'P', 'Q', 'R', 'S', 'T', 'U']:
        ws_dashboard.column_dimensions[col].width = 7
    
    # ===== RAPORLAR (DATA) SHEET =====
    ws_data = wb.create_sheet("Raporlar")

    _write_rapor_headers(ws_data, sutunlar, header_fill_hex="217346")
    for row_idx, rapor in enumerate(raporlar, 2):
        _write_rapor_row(ws_data, row_idx, rapor, sutunlar)

    ws_data.freeze_panes = "A2"

    excel_file = io.BytesIO()
    wb.save(excel_file)
    excel_file.seek(0)
    
    # Create filename
    filter_parts = []
    if request.proje_id and request.proje_id != 'all':
        filter_parts.append("proje")
    if request.sehir and request.sehir != 'all':
        filter_parts.append(request.sehir)
    if request.firma and request.firma != 'all':
        filter_parts.append("firma")
    
    filter_suffix = "_".join(filter_parts) if filter_parts else "tum"
    filename = f"dashboard_{filter_suffix}_{total_count}_adet.xlsx"
    
    return StreamingResponse(
        excel_file,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f"attachment; filename={filename}"}
    )

@router.get("/export-all")
async def export_excel(sutunlar: Optional[str] = Query(None, description="Virgülle ayrılmış sütun anahtarları"),
                       current_user: dict = Depends(get_current_user)):
    """Tüm raporları Excel'e aktar (silinmişler hariç, admin dışı: kendi firma)"""
    secim = _sutunlar([k.strip() for k in (sutunlar or "").split(",") if k.strip()])
    query = {"is_deleted": {"$ne": True}}
    from services.permissions import apply_firma_scope
    apply_firma_scope(query, current_user, "firma")
    raporlar = await db.raporlar.find(query, {"_id": 0}).to_list(10000)
    
    wb = Workbook()
    ws = wb.active
    ws.title = "Raporlar"

    _write_rapor_headers(ws, secim, header_fill_hex="1e40af")
    for row_idx, rapor in enumerate(raporlar, 2):
        _write_rapor_row(ws, row_idx, rapor, secim)

    ws.freeze_panes = "A2"

    excel_file = io.BytesIO()
    wb.save(excel_file)
    excel_file.seek(0)
    
    return StreamingResponse(
        excel_file,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": "attachment; filename=raporlar.xlsx"}
    )

_SABLON_ORNEKLER = [
    {"sehir": "İstanbul", "ekipman_adi": "Kule Vinç KV-1", "kategori": "Kaldırma ve İletme Ekipmanları",
     "alt_kategori": "Krenler / Kule Vinç", "lokasyon": "A Blok", "muayene_tarihi": "2026-12-15",
     "kontrol_turu": "Periyodik kontrol", "kontrol_standardi": "TS EN 14439", "marka_model": "Örnek Marka KV",
     "seri_no": "SN-0001", "uretici": "Örnek Üretici", "uretim_yili": "2019", "kapasite": "8 ton",
     "muayene_kriterleri": "Taşıyıcı yapı ve bağlantılar | Uygun\nFren sistemi | Uygun Değil | Fren balatası aşınmış",
     "kusurlar": "Fren sistemi: Fren balatası aşınmış | Ağır | Balata değiştirilmeli",
     "test_degerleri": "Yük testi | 8 | ton | Uygun",
     "olcum_aletleri": "Dinamometre | Örnek / D-01 | 2026-01-10 | 2027-01-10",
     "uygunluk": "Uygun Değil", "kanaat": "Kusur giderilmeden kullanılmamalıdır.", "periyot": "12 Aylık",
     "gecerlilik_tarihi": "2027-12-15"},
    {"sehir": "Ankara", "ekipman_adi": "Hidrofor H2", "kategori": "Basınçlı Kap ve Tesisatlar",
     "alt_kategori": "Hidrofor", "lokasyon": "Ankara Fabrika", "marka_model": "Örnek", "seri_no": "SN-0002",
     "uygunluk": "Uygun", "periyot": "12 Aylık", "gecerlilik_tarihi": "2027-09-30"},
]


@router.get("/template")
async def download_template():
    """İçe aktarma şablonu: içe aktarılabilir tüm sütunlar (services/rapor_excel), örnek satırlar,
    sütun açıklamaları ve şehir listesi. Sütunlar başlığa göre okunur; sıra ve eksik sütun önemli değil."""
    wb = Workbook()
    ws = wb.active
    ws.title = "Rapor Şablonu"
    sutunlar = [s["anahtar"] for s in rx.ICE_AKTARILIR]
    header_fill = PatternFill(start_color="1e40af", end_color="1e40af", fill_type="solid")
    zorunlu_fill = PatternFill(start_color="b91c1c", end_color="b91c1c", fill_type="solid")
    for col, anahtar in enumerate(sutunlar, 1):
        s = rx.SUTUN[anahtar]
        cell = ws.cell(row=1, column=col, value=s["baslik"])
        cell.fill = zorunlu_fill if anahtar in rx.ZORUNLU else header_fill
        cell.font = Font(color="FFFFFF", bold=True)
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        ws.column_dimensions[get_column_letter(col)].width = 48 if anahtar in rx.LISTE_PARCALARI else 20
    ws.row_dimensions[1].height = 32
    for row_idx, ornek in enumerate(_SABLON_ORNEKLER, 2):
        for col, anahtar in enumerate(sutunlar, 1):
            cell = ws.cell(row=row_idx, column=col, value=ornek.get(anahtar, ""))
            if anahtar in rx.LISTE_PARCALARI:
                cell.alignment = Alignment(wrap_text=True, vertical="top")
    ws.freeze_panes = "B2"

    ws_aciklama = wb.create_sheet("Sütun Açıklamaları")
    for col, baslik in enumerate(("Bölüm", "Sütun", "Zorunlu", "Açıklama"), 1):
        c = ws_aciklama.cell(row=1, column=col, value=baslik)
        c.font = Font(bold=True)
    for row_idx, anahtar in enumerate(sutunlar, 2):
        s = rx.SUTUN[anahtar]
        ws_aciklama.cell(row=row_idx, column=1, value=s["grup"])
        ws_aciklama.cell(row=row_idx, column=2, value=s["baslik"])
        ws_aciklama.cell(row=row_idx, column=3, value="Evet" if anahtar in rx.ZORUNLU else "")
        ws_aciklama.cell(row=row_idx, column=4, value=s["aciklama"])
    son = len(sutunlar) + 3
    for i, not_ in enumerate((
        "Sütunlar başlık adına göre okunur: sıra önemli değil, kullanmadığınız sütunu silebilirsiniz.",
        "Liste sütunlarında (Test Değerleri, Ölçüm Aletleri, Muayene Kriterleri, Kusurlar) her kayıt ayrı satıra "
        "(Excel'de Alt+Enter) yazılır, parçalar \" | \" ile ayrılır.",
        "9. bölüm (yetkili kişi) bilgileri içe aktaran kullanıcının periyodik kontrol yetkilisi bilgilerinden yazılır.",
        "Sistemden dışa aktarılan bir dosya da (aynı başlıklarla) içe aktarılabilir; Rapor No gibi sistem alanları yok sayılır.",
    )):
        ws_aciklama.cell(row=son + i, column=1, value=not_)
    for col, w in zip("ABCD", (30, 28, 10, 90)):
        ws_aciklama.column_dimensions[col].width = w

    ws_cities = wb.create_sheet("Şehir Listesi")
    ws_cities.cell(row=1, column=1, value="Geçerli Şehirler (Büyük/küçük harf önemli değil)")
    ws_cities.cell(row=1, column=1).font = Font(bold=True, size=12)
    for idx, sehir in enumerate(SEHIRLER, 2):
        ws_cities.cell(row=idx, column=1, value=sehir["isim"])
    ws_cities.column_dimensions['A'].width = 25

    excel_file = io.BytesIO()
    wb.save(excel_file)
    excel_file.seek(0)
    return StreamingResponse(
        excel_file,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": "attachment; filename=rapor_sablonu.xlsx"}
    )


def _sehir_bul(sehir: str):
    n = rx._norm(sehir)
    return next((s for s in SEHIRLER if rx._norm(s["isim"]) == n), None)


@router.post("/import")
async def import_excel(
    file: UploadFile = File(...),
    proje_id: str = Form(...),
    current_user: dict = Depends(get_current_user)
):
    """Şablondaki (ya da dışa aktarılmış dosyadaki) sütunlar başlığa göre okunur. Her satır muayene
    formu kurallarıyla (FormAlanlari, "Uygun Değil" kriterde kusur nedeni) doğrulanır; hatalı satır
    atlanır ve satır numarasıyla bildirilir. 9. bölüm içe aktaranın yetkili bilgilerinden yazılır."""
    from pydantic import ValidationError
    from models.rapor import FORM_ALANLARI, RaporCreate
    from services.yetkili import rapor_yetkili_alanlari

    if current_user["role"] not in ["admin", "inspector"]:
        raise HTTPException(status_code=403, detail="Excel içe aktarma yetkiniz yok")
    if not file.filename.lower().endswith(('.xlsx', '.xlsm')):
        raise HTTPException(status_code=400, detail="Sadece Excel (.xlsx) dosyaları yüklenebilir")

    require_write_firma(current_user)
    proje = await scoped_proje(current_user, proje_id)
    proje_adi = proje.get("proje_adi", "")
    yetkili = rapor_yetkili_alanlari(current_user)

    try:
        wb = load_workbook(io.BytesIO(await file.read()), data_only=True)
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Excel dosyası okunamadı: {e}")
    ws = wb["Rapor Şablonu"] if "Rapor Şablonu" in wb.sheetnames else (
        wb["Raporlar"] if "Raporlar" in wb.sheetnames else wb.active)
    satirlar = ws.iter_rows(values_only=True)
    basliklar = next(satirlar, None) or ()
    esleme = rx.baslik_esle(basliklar)
    eksik = [rx.SUTUN[k]["baslik"] for k in ("ekipman_adi", "kategori", "sehir") if k not in esleme.values()]
    if eksik:
        raise HTTPException(status_code=400, detail="Başlık satırında zorunlu sütun yok: " + ", ".join(eksik)
                            + ". Güncel şablonu indirip kullanın.")

    imported_count = 0
    errors = []
    for row_idx, row in enumerate(satirlar, 2):
        if not any(v not in (None, "") for v in row):
            continue
        try:
            d = rx.satir_oku(row, esleme)
        except ValueError as e:
            errors.append(f"Satır {row_idx}: {e}")
            continue
        if not d.get("ekipman_adi") or not d.get("kategori"):
            errors.append(f"Satır {row_idx}: Zorunlu alanlar eksik (Ekipman Adı, Kategori)")
            continue
        if not d.get("sehir"):
            errors.append(f"Satır {row_idx}: Şehir alanı zorunludur")
            continue
        sehir_obj = _sehir_bul(d["sehir"])
        if not sehir_obj:
            errors.append(f"Satır {row_idx}: Geçersiz şehir - '{d['sehir']}'")
            continue
        try:
            # Non-admin: Excel'deki firma yok sayılır, projenin/kendi firması yazılır
            firma = require_write_firma(current_user, d.get("firma") or proje.get("firma_adi")) or d.get("firma")
            if not firma:
                errors.append(f"Satır {row_idx}: Firma belirlenemedi")
                continue
            girdi = RaporCreate(proje_id=proje_id, sehir=sehir_obj["isim"], firma=firma, **{
                k: v for k, v in d.items() if k not in ("sehir", "firma")})
        except ValidationError as e:
            ilk = e.errors()[0]
            errors.append(f"Satır {row_idx}: {ilk.get('msg', 'geçersiz değer').replace('Value error, ', '')}")
            continue
        except HTTPException as e:
            errors.append(f"Satır {row_idx}: {e.detail}")
            continue
        govde = girdi.model_dump(exclude_none=True)
        govde.pop("proje_id", None)
        rapor = Rapor(
            **{k: v for k, v in govde.items() if k not in FORM_ALANLARI},
            **{**{k: v for k, v in govde.items() if k in FORM_ALANLARI}, **yetkili},
            rapor_no=await generate_rapor_no(sehir_obj["isim"]),
            proje_id=proje["id"], proje_adi=proje_adi, sehir_kodu=sehir_obj["kod"],
            created_by=current_user["id"],
            created_by_username=current_user.get("username", current_user.get("email", "")),
        )
        doc = rapor.model_dump()
        doc["created_at"] = doc["created_at"].isoformat()
        doc["updated_at"] = doc["updated_at"].isoformat()
        await db.raporlar.insert_one(doc)
        imported_count += 1

    return {
        "message": f"{imported_count} rapor başarıyla içe aktarıldı",
        "imported_count": imported_count,
        "errors": errors,
    }
