"""Mekanik İmalat Faz 2 Models."""
from datetime import datetime, timezone
from typing import List, Optional, Dict, Any

from pydantic import BaseModel, Field


# -------- İş Kalemi Şablonu --------
UYGULAMA_SEVIYELERI = {"blok", "kat", "daire"}
BIRIMLER = {"adet", "m", "kat", "daire", "nokta"}


class MekIsKalemi(BaseModel):
    id: str
    proje_id: str
    firma_adi: Optional[str] = None
    ad: str
    grup: str
    uygulama_seviyesi: str = "kat"       # blok / kat / daire
    birim: str = "kat"
    sira: int = 0
    aktif: bool = True
    is_deleted: bool = False
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    updated_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


class MekIsKalemiCreate(BaseModel):
    proje_id: str
    ad: str
    grup: str
    uygulama_seviyesi: str = "kat"
    birim: str = "kat"
    sira: int = 0
    aktif: bool = True


class MekIsKalemiUpdate(BaseModel):
    ad: Optional[str] = None
    grup: Optional[str] = None
    uygulama_seviyesi: Optional[str] = None
    birim: Optional[str] = None
    sira: Optional[int] = None
    aktif: Optional[bool] = None


# -------- İmalat Kaydı --------
IMALAT_DURUMLARI = ["Baslanmadi", "Devam", "Tamamlandi", "KontrolEdildi", "Uygunsuz"]
IMALAT_DURUM_LABELS = {
    "Baslanmadi": "Başlanmadı",
    "Devam": "Devam ediyor",
    "Tamamlandi": "Tamamlandı",
    "KontrolEdildi": "Kontrol edildi",
    "Uygunsuz": "Uygunsuz",
}


class PaftaPini(BaseModel):
    pafta_id: str
    rev_no: Optional[str] = None
    sayfa: int = 1
    x: float
    y: float


class ImalatFotograf(BaseModel):
    dosya_id: str
    storage_path: str
    url: Optional[str] = None


class DurumGecmisi(BaseModel):
    tarih: str
    kullanici: Optional[str] = None
    eski_durum: Optional[str] = None
    yeni_durum: str
    yuzde: Optional[int] = None
    not_: Optional[str] = None


class MekImalatKayit(BaseModel):
    id: str
    proje_id: str
    blok_id: str
    kat_kod: Optional[str] = None       # "Z", "1K"
    daire_no: Optional[str] = None
    is_kalemi_id: str
    durum: str = "Baslanmadi"
    yuzde: Optional[int] = None
    tarih: Optional[str] = None
    ekip_veya_taseron: Optional[str] = None
    not_alan: Optional[str] = Field(default=None, alias="not")
    fotograflar: List[ImalatFotograf] = Field(default_factory=list)
    pafta_pini: Optional[PaftaPini] = None
    gecmis: List[DurumGecmisi] = Field(default_factory=list)
    firma_adi: Optional[str] = None
    is_deleted: bool = False
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    updated_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    created_by: Optional[str] = None

    class Config:
        populate_by_name = True


class MekImalatUpsert(BaseModel):
    proje_id: str
    blok_id: str
    kat_kod: Optional[str] = None
    daire_no: Optional[str] = None
    is_kalemi_id: str
    durum: str
    yuzde: Optional[int] = None
    tarih: Optional[str] = None
    ekip_veya_taseron: Optional[str] = None
    not_: Optional[str] = Field(default=None, alias="not")
    fotograflar: Optional[List[ImalatFotograf]] = None
    pafta_pini: Optional[PaftaPini] = None

    class Config:
        populate_by_name = True


# -------- Vaziyet Planı --------
class BlokKonumu(BaseModel):
    blok_id: str
    # Normalized polygon vertices (0..1 relative to image). min 3.
    polygon: List[List[float]]     # [[x,y],[x,y],...]


class MekVaziyetPlan(BaseModel):
    id: str
    proje_id: str
    firma_adi: Optional[str] = None
    dosya_id: Optional[str] = None
    storage_path: Optional[str] = None
    url: Optional[str] = None
    dosya_adi: Optional[str] = None
    blok_konumlari: List[BlokKonumu] = Field(default_factory=list)
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    updated_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


class VaziyetKonumUpdate(BaseModel):
    blok_konumlari: List[BlokKonumu]
