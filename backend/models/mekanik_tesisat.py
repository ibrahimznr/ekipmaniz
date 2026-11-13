"""
Mekanik Tesisat Models — TOKİ Mekanik Kontrol Mühendisi Periyodik Kontrol Modülü.

Kapsam (bölüm = section):
  - sihhi           → Sıhhi Tesisat
  - isitma          → Isıtma / Kazan Dairesi
  - havalandirma    → Havalandırma ve Klima
  - yangin          → Yangın Tesisatı

Hiyerarşi: Proje → Blok → Daire.
Form: hazır checklist maddesi + serbest "eksik/kusur" kayıtları.
"""
from datetime import datetime, timezone
from typing import List, Optional
from pydantic import BaseModel, Field


SECTION_KEYS = ["sihhi", "isitma", "havalandirma", "yangin"]
SECTION_LABELS = {
    "sihhi": "Sıhhi Tesisat",
    "isitma": "Isıtma / Kazan Dairesi",
    "havalandirma": "Havalandırma ve Klima",
    "yangin": "Yangın Tesisatı",
}


class MekanikChecklistItem(BaseModel):
    """Hazır checklist maddesi — kontrol sonucu U/UD/NA."""
    section: str                          # SECTION_KEYS
    code: str                             # örn. SH-01
    label: str                            # Türkçe madde metni
    result: str = "U"                     # U | UD | NA (uygulanamaz)
    aciklama: Optional[str] = None


class MekanikDefect(BaseModel):
    """Serbest eksik/kusur kaydı."""
    section: Optional[str] = None         # SECTION_KEYS (opsiyonel)
    description: str                      # Zorunlu, kısa metin
    severity: str = "Orta"                # Düşük | Orta | Yüksek
    photo_url: Optional[str] = None


class MekanikTesisatInspection(BaseModel):
    id: str
    # Proje > Blok > Daire hiyerarşisi
    project_id: Optional[str] = None
    project_adi: Optional[str] = None
    blok_adi: Optional[str] = None
    daire_no: Optional[str] = None
    # Firma izolasyonu
    company_id: Optional[str] = None
    firma_adi: Optional[str] = None
    # Kontrolör
    inspector_adi: Optional[str] = None
    inspection_date: Optional[str] = None
    # Sonuç
    status: str = "Taslak"                # Taslak | Tamamlandı | Uygun | Uygun Değil
    notes: Optional[str] = None
    items: List[MekanikChecklistItem] = Field(default_factory=list)
    defects: List[MekanikDefect] = Field(default_factory=list)
    # Meta
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    updated_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    created_by: Optional[str] = None
    is_deleted: bool = False


class MekanikTesisatCreate(BaseModel):
    project_id: Optional[str] = None
    project_adi: Optional[str] = None
    blok_adi: Optional[str] = None
    daire_no: Optional[str] = None
    firma_adi: Optional[str] = None
    inspector_adi: Optional[str] = None
    inspection_date: Optional[str] = None
    status: str = "Taslak"
    notes: Optional[str] = None
    items: List[MekanikChecklistItem] = Field(default_factory=list)
    defects: List[MekanikDefect] = Field(default_factory=list)


class MekanikTesisatUpdate(BaseModel):
    project_id: Optional[str] = None
    project_adi: Optional[str] = None
    blok_adi: Optional[str] = None
    daire_no: Optional[str] = None
    firma_adi: Optional[str] = None
    inspector_adi: Optional[str] = None
    inspection_date: Optional[str] = None
    status: Optional[str] = None
    notes: Optional[str] = None
    items: Optional[List[MekanikChecklistItem]] = None
    defects: Optional[List[MekanikDefect]] = None
