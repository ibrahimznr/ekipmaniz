"""
Mekanik Tesisat FAZ 4 — Mahal Listesi modelleri.
Koleksiyon: mek_mahal_maddeleri
Bir madde: belirli bir mahal (ör. "BANYO") + opsiyonel daire_tipi (ör. "A") +
ilgili imalat/malzeme açıklaması. Onay kalemleriyle çapraz referans
`mek_onay_kalemleri.mahal_maddesi_idleri` içinde kurulur.
"""
from datetime import datetime, timezone
from typing import List, Optional

from pydantic import BaseModel, Field


class MekMahalMaddesiBase(BaseModel):
    proje_id: str
    blok_id: Optional[str] = None                 # opsiyonel — belli bir blok için özelleşirse
    daire_tipi: Optional[str] = None              # ör. "A", "A1", "B" ...
    mahal_adi: str                                # ör. "BANYO", "MUTFAK", "SALON"
    sira_no: int = 0                              # dosya içindeki sıralama
    aciklama: Optional[str] = None                # imalat/malzeme kısa tarifi (parse edildi)
    poz_no: Optional[str] = None                  # TOKİ birim fiyat poz numarası (ör. "15.300.1004")
    bolum: Optional[str] = None                   # bölüm/kategori (ör. "Sıhhi Tesisat", "Isıtma")
    projede_var: str = "Evet"                     # "Evet" / "Hayir" — Hayır ise eksik onay raporundan çıkar


class MekMahalMaddesiCreate(MekMahalMaddesiBase):
    pass


class MekMahalMaddesiUpdate(BaseModel):
    blok_id: Optional[str] = None
    daire_tipi: Optional[str] = None
    mahal_adi: Optional[str] = None
    sira_no: Optional[int] = None
    aciklama: Optional[str] = None
    poz_no: Optional[str] = None
    bolum: Optional[str] = None
    projede_var: Optional[str] = None


class MekMahalMaddesi(MekMahalMaddesiBase):
    id: str
    firma_adi: Optional[str] = None
    is_deleted: bool = False
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    updated_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    created_by: Optional[str] = None
