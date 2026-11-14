"""
Mekanik Tesisat FAZ 4 — Malzeme Onayı modelleri.
Koleksiyonlar: mek_onay_dosyalari, mek_onay_kalemleri
"""
from datetime import datetime, timezone
from typing import List, Optional

from pydantic import BaseModel, Field


# ----------------- Dosya üst başlıkları -----------------
class SunumYazisi(BaseModel):
    sayi: Optional[str] = None
    tarih: Optional[str] = None  # ISO (YYYY-MM-DD)


class OnayYazisi(BaseModel):
    sayi: Optional[str] = None
    tarih: Optional[str] = None  # ISO
    pdf_storage_path: Optional[str] = None
    pdf_adi: Optional[str] = None


ONAY_DURUMLARI = ["Hazırlanıyor", "Sunuldu", "Onaylandı", "Kısmen onaylandı", "Reddedildi"]


class MekOnayDosyasiBase(BaseModel):
    proje_id: str
    dosya_adi: str
    sunum_yazisi: SunumYazisi = Field(default_factory=SunumYazisi)
    onay_yazisi: OnayYazisi = Field(default_factory=OnayYazisi)
    durum: str = "Hazırlanıyor"
    aciklama: Optional[str] = None


class MekOnayDosyasiCreate(MekOnayDosyasiBase):
    pass


class MekOnayDosyasiUpdate(BaseModel):
    dosya_adi: Optional[str] = None
    sunum_yazisi: Optional[SunumYazisi] = None
    onay_yazisi: Optional[OnayYazisi] = None
    durum: Optional[str] = None
    aciklama: Optional[str] = None


class MekOnayDosyasi(MekOnayDosyasiBase):
    id: str
    firma_adi: Optional[str] = None
    is_deleted: bool = False
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    updated_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    created_by: Optional[str] = None


# ----------------- Kalemler (satırlar) -----------------
MARKA_DURUMLARI = ["Önerildi", "Onaylandı", "Reddedildi"]


class OnayMarka(BaseModel):
    sira: int                                    # 1, 2, 3... kullanılacak marka = en küçük "Onaylandı"
    firma_unvani: Optional[str] = None
    marka: str
    standart: Optional[str] = None               # ör. TS EN 1329-1
    belge_no: Optional[str] = None
    belge_gecerlilik_tarihi: Optional[str] = None  # ISO (YYYY-MM-DD)
    belge_pdf_storage_path: Optional[str] = None
    belge_pdf_adi: Optional[str] = None
    durum: str = "Önerildi"                      # Önerildi | Onaylandı | Reddedildi
    not_: Optional[str] = Field(default=None, alias="not")

    class Config:
        populate_by_name = True


class OnayBelgeGecmisi(BaseModel):
    """Marka belgesi yenilendiğinde eskisi geçmişte tutulur."""
    belge_no: Optional[str] = None
    belge_gecerlilik_tarihi: Optional[str] = None
    belge_pdf_storage_path: Optional[str] = None
    belge_pdf_adi: Optional[str] = None
    kaydedildigi_tarih: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


class MekOnayKalemiBase(BaseModel):
    dosya_id: str
    sira_no: int                                 # dosya içindeki satır numarası
    malzeme_cinsi: str
    mahal_maddesi_idleri: List[str] = Field(default_factory=list)
    markalar: List[OnayMarka] = Field(default_factory=list)
    marka_gecmisi: List[OnayBelgeGecmisi] = Field(default_factory=list)
    aciklama: Optional[str] = None


class MekOnayKalemiCreate(MekOnayKalemiBase):
    pass


class MekOnayKalemiUpdate(BaseModel):
    sira_no: Optional[int] = None
    malzeme_cinsi: Optional[str] = None
    mahal_maddesi_idleri: Optional[List[str]] = None
    markalar: Optional[List[OnayMarka]] = None
    aciklama: Optional[str] = None


class MekOnayKalemi(MekOnayKalemiBase):
    id: str
    proje_id: Optional[str] = None               # sorgu kolaylığı için dosyadan kopyalanır
    firma_adi: Optional[str] = None
    is_deleted: bool = False
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    updated_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    created_by: Optional[str] = None
