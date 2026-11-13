"""Mekanik Tesisat Faz 1 Models: Blok/Kat/Daire, Paftalar, Pafta Notları."""
from datetime import datetime, timezone
from typing import List, Optional

from pydantic import BaseModel, Field


# -------- Blok / Kat / Daire --------
class Kat(BaseModel):
    kod: str                       # "3B", "2B", "1B", "Z", "1K", "2K", "3K"
    ad: str                        # "3. Bodrum Kat"
    kot: Optional[float] = None    # mt, pozitif/negatif
    sira: int = 0                  # sort order


class Daire(BaseModel):
    kat_kod: str                   # "Z", "1K"
    daire_no: str                  # "1", "D5"
    daire_tipi: Optional[str] = None  # "3+1", "2+1"


class Aks(BaseModel):
    ad: str                        # "1", "2'", "A", "D1"


class Akslar(BaseModel):
    dikey: List[Aks] = Field(default_factory=list)
    yatay: List[Aks] = Field(default_factory=list)


class MekBlokBase(BaseModel):
    proje_id: str
    blok_adi: str
    blok_tipi: Optional[str] = None
    aciklama: Optional[str] = None
    referans_blok_id: Optional[str] = None
    katlar: List[Kat] = Field(default_factory=list)
    daireler: List[Daire] = Field(default_factory=list)
    akslar: Akslar = Field(default_factory=Akslar)


class MekBlokCreate(MekBlokBase):
    pass


class MekBlokUpdate(BaseModel):
    blok_adi: Optional[str] = None
    blok_tipi: Optional[str] = None
    aciklama: Optional[str] = None
    referans_blok_id: Optional[str] = None
    katlar: Optional[List[Kat]] = None
    daireler: Optional[List[Daire]] = None
    akslar: Optional[Akslar] = None


class MekBlok(MekBlokBase):
    id: str
    firma_adi: Optional[str] = None
    is_deleted: bool = False
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    updated_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    created_by: Optional[str] = None


# -------- Paftalar --------
DISIPLIN_KEYS = [
    "sihhi", "isitma", "havalandirma", "yangin", "dogalgaz",
    "vaziyet", "detaylar", "mahal", "diger",
]
DISIPLIN_LABELS = {
    "sihhi": "Sıhhi Tesisat",
    "isitma": "Isıtma",
    "havalandirma": "Havalandırma",
    "yangin": "Yangın",
    "dogalgaz": "Doğalgaz",
    "vaziyet": "Vaziyet/Altyapı",
    "detaylar": "Detaylar",
    "mahal": "Mahal Listesi/Şartname",
    "diger": "Diğer",
}


class Revizyon(BaseModel):
    rev_no: str                    # "Rev-0", "Rev-1", "A", "B"
    rev_tarihi: Optional[str] = None
    aciklama: Optional[str] = None
    dosya_id: str                  # uuid
    dosya_adi: str
    dosya_turu: str                # pdf/dwg/dxf/docx/xlsx/jpg
    boyut: int = 0                 # bytes
    storage_path: Optional[str] = None
    yukleyen: Optional[str] = None
    yukleme_tarihi: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


class MekPaftaBase(BaseModel):
    proje_id: str
    blok_idleri: List[str] = Field(default_factory=list)   # boş = vaziyet/genel
    disiplin: str                  # DISIPLIN_KEYS içinden biri
    pafta_adi: str
    pafta_no: Optional[str] = None


class MekPaftaCreate(MekPaftaBase):
    pass


class MekPaftaUpdate(BaseModel):
    blok_idleri: Optional[List[str]] = None
    disiplin: Optional[str] = None
    pafta_adi: Optional[str] = None
    pafta_no: Optional[str] = None
    gecerli_rev_no: Optional[str] = None


class MekPafta(MekPaftaBase):
    id: str
    firma_adi: Optional[str] = None
    revizyonlar: List[Revizyon] = Field(default_factory=list)
    gecerli_rev_no: Optional[str] = None
    is_deleted: bool = False
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    updated_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    created_by: Optional[str] = None


# -------- Pafta Notları (Saha pinleri) --------
class PaftaFotograf(BaseModel):
    dosya_id: str
    storage_path: str
    url: Optional[str] = None


class MekPaftaNotBase(BaseModel):
    pafta_id: str
    rev_no: str
    sayfa: int = 1
    x: float                       # 0..1
    y: float                       # 0..1
    baslik: Optional[str] = None
    aciklama: Optional[str] = None
    durum: str = "Acik"            # Acik | Cozuldu | Bilgi
    fotograflar: List[PaftaFotograf] = Field(default_factory=list)


class MekPaftaNotCreate(MekPaftaNotBase):
    pass


class MekPaftaNotUpdate(BaseModel):
    baslik: Optional[str] = None
    aciklama: Optional[str] = None
    durum: Optional[str] = None
    x: Optional[float] = None
    y: Optional[float] = None
    fotograflar: Optional[List[PaftaFotograf]] = None


class MekPaftaNot(MekPaftaNotBase):
    id: str
    firma_adi: Optional[str] = None
    is_deleted: bool = False
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    updated_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    created_by: Optional[str] = None
