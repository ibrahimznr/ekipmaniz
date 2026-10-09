"""Fire Extinguisher Models — Yangın Söndürme Cihazı Periyodik Kontrol."""
from datetime import datetime, timezone
from typing import List, Optional
from pydantic import BaseModel, Field


class FireExtItem(BaseModel):
    """Her bir yangın tüpü satırı (image_773438.png)."""
    sira_no: Optional[int] = None
    seri_no: Optional[str] = None
    ilgili_bolum: Optional[str] = None
    ysc_tipi: Optional[str] = None            # KKT | CO2 | Köpüklü | Sulu | Toz | Diğer
    imalatci: Optional[str] = None
    agirlik_kg: Optional[float] = None
    # Kontrol kriterleri (True = Uygun)
    muhur_basinc_durumu: bool = True
    hortum_lans: bool = True
    hasar_korozayon_sizdirmazlik: bool = True
    tipine_uygun_bulundurulma: bool = True
    bulundugu_yer: bool = True
    tupe_ulasma_mesafesi: bool = True
    duvara_baglanti_montaj: bool = True
    kalite_belgesi: bool = True
    # Genel sonuç
    genel_sonuc: str = "U"                    # "U" | "UD"
    aciklama: Optional[str] = None


class FireExtInspection(BaseModel):
    id: str
    project_id: Optional[str] = None
    project_adi: Optional[str] = None
    company_id: Optional[str] = None
    firma_adi: Optional[str] = None
    inspection_date: Optional[str] = None
    inspector_id: Optional[str] = None
    inspector_adi: Optional[str] = None
    status: str = "Uygun"                     # Uygun | Uygun Değil | Taslak | Tamamlandı
    report_pdf_url: Optional[str] = None
    items: List[FireExtItem] = Field(default_factory=list)
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    updated_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    created_by: Optional[str] = None
    is_deleted: bool = False


class FireExtInspectionCreate(BaseModel):
    project_id: Optional[str] = None
    project_adi: Optional[str] = None
    company_id: Optional[str] = None
    firma_adi: Optional[str] = None
    inspection_date: Optional[str] = None
    inspector_adi: Optional[str] = None
    status: str = "Uygun"
    items: List[FireExtItem] = Field(default_factory=list)


class FireExtInspectionUpdate(BaseModel):
    project_id: Optional[str] = None
    project_adi: Optional[str] = None
    firma_adi: Optional[str] = None
    inspection_date: Optional[str] = None
    inspector_adi: Optional[str] = None
    status: Optional[str] = None
    items: Optional[List[FireExtItem]] = None
