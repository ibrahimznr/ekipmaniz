"""
Raf Inspection Models — Endüstriyel Raf Sistemleri Periyodik Kontrol
Pydantic + MongoDB. Diğer modüllerle uyumlu (firma izolasyonu, soft-delete).
"""
from datetime import datetime, timezone
from typing import List, Optional

from pydantic import BaseModel, Field


class RafTechnicalSpecs(BaseModel):
    """image_1.png: Teknik özellikler + yerleşim şeması"""
    section: Optional[str] = None
    rack_class: Optional[str] = None
    num_levels: Optional[int] = None
    column_height: Optional[float] = None            # mt
    traverse_capacity: Optional[float] = None        # kg
    pallet_depth: Optional[float] = None             # cm
    aisle_width: Optional[float] = None              # cm
    main_column_protection_height: Optional[float] = None  # cm
    traverse_length: Optional[float] = None          # cm
    traverse_width: Optional[float] = None           # cm (Travers Genişliği)
    traverse_depth: Optional[float] = None           # cm (Travers Derinliği)
    # Kesitler (Genişlik/Derinlik)
    column_dim_x: Optional[float] = None
    column_dim_y: Optional[float] = None
    bracing_dim_x: Optional[float] = None
    bracing_dim_y: Optional[float] = None
    traverse_dim_x: Optional[float] = None
    traverse_dim_y: Optional[float] = None
    # Kroki (base64 PNG veya JSON string)
    layout_sketch_data: Optional[str] = None


class RafChecklistEntry(BaseModel):
    """image_0.png: Her raf satırı"""
    rack_no: Optional[str] = None
    has_column_deformation: bool = False
    has_traverse_deflection: bool = False
    has_traverse_deformation: bool = False
    has_horizontal_bracing_issue: bool = False
    has_diagonal_bracing_issue: bool = False
    has_safety_pin_issue: bool = False
    risk_level: int = 0  # 0=Yeşil, 1=Turuncu, 2=Kırmızı
    description: Optional[str] = "UYGUN"


class RafInspection(BaseModel):
    id: str
    project_id: Optional[str] = None
    project_adi: Optional[str] = None
    company_id: Optional[str] = None
    firma_adi: Optional[str] = None
    inspection_date: Optional[str] = None            # ISO date
    inspector_id: Optional[str] = None
    inspector_adi: Optional[str] = None
    status: str = "Taslak"                           # Taslak | Tamamlandı
    report_pdf_url: Optional[str] = None
    technical_specs: Optional[RafTechnicalSpecs] = None
    entries: List[RafChecklistEntry] = Field(default_factory=list)
    # meta
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    updated_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    created_by: Optional[str] = None
    is_deleted: bool = False


class RafInspectionCreate(BaseModel):
    project_id: Optional[str] = None
    project_adi: Optional[str] = None
    company_id: Optional[str] = None
    firma_adi: Optional[str] = None
    inspection_date: Optional[str] = None
    inspector_id: Optional[str] = None
    inspector_adi: Optional[str] = None
    status: str = "Taslak"
    technical_specs: Optional[RafTechnicalSpecs] = None
    entries: List[RafChecklistEntry] = Field(default_factory=list)


class RafInspectionUpdate(BaseModel):
    project_id: Optional[str] = None
    project_adi: Optional[str] = None
    company_id: Optional[str] = None
    firma_adi: Optional[str] = None
    inspection_date: Optional[str] = None
    inspector_adi: Optional[str] = None
    status: Optional[str] = None
    technical_specs: Optional[RafTechnicalSpecs] = None
    entries: Optional[List[RafChecklistEntry]] = None
