"""
Mekanik Tesisat FAZ 4 — Sevkiyat + Numune modelleri.
Koleksiyonlar: mek_sevkiyatlar, mek_numuneler
"""
from datetime import datetime, timezone
from typing import List, Optional
from pydantic import BaseModel, Field


class SevkiyatFoto(BaseModel):
    file_id: str
    storage_path: str
    dosya_adi: Optional[str] = None
    yuklenme_tarihi: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    tur: Optional[str] = None  # irsaliye | etiket | diger


class SevkiyatMetraj(BaseModel):
    """Metraj saha takibi için malzeme/çap/blok (metraj ekranından girilen sevkiyatlarda dolu)."""
    malzeme: str
    cap: str = ""
    blok_tipi: str = ""        # boş = ortak depo
    ortak_depo: bool = False


class MekSevkiyat(BaseModel):
    """Bir sevkiyat kaydı — onaylı bir kalem+marka için (metraj girişinde onay kalemi isteğe bağlı)."""
    id: str
    proje_id: str
    tarih: str  # ISO date (teslim tarihi)
    irsaliye_no: str
    onay_kalemi_id: Optional[str] = None
    # Marka snapshot'u (onay_kalemi'ndeki sira'ya karşılık gelen marka'nın kopyası)
    marka_sira: Optional[int] = None
    marka: Optional[str] = None
    firma_unvani: Optional[str] = None
    miktar: float
    birim: str  # adet, m, m2, m3, kg, ton, lt...
    parti_lot_no: Optional[str] = None
    # Belge kontrolü — teslim tarihinde markanın belgesi geçerli miydi?
    belge_kontrolu: Optional[str] = None  # "Gecerli" | "Dolmus" | "YokBilinmiyor" | "OnaysizMarka" | "OnayKalemiYok"
    kabul_durumu: str = "Kabul"  # Kabul | Sartli | Red
    teslim_alan: Optional[str] = None
    aciklama: Optional[str] = None
    fotolar: List[SevkiyatFoto] = []
    metraj: Optional[SevkiyatMetraj] = None
    firma_adi: Optional[str] = None
    is_deleted: bool = False
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    updated_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    created_by: Optional[str] = None


class SahitNumune(BaseModel):
    var: bool = False
    saklama_yeri: Optional[str] = None


class MekNumune(BaseModel):
    """Sevkiyata bağlı numune ve laboratuvar sonucu."""
    id: str
    proje_id: str
    sevkiyat_id: str
    numune_tarihi: str
    alinan_miktar: Optional[float] = None
    alinan_birim: Optional[str] = None
    muhur_no: Optional[str] = None
    sahit_numune: SahitNumune = SahitNumune()
    laboratuvar_adi: Optional[str] = None
    gonderim_tarihi: Optional[str] = None
    istenen_deneyler: List[str] = []
    rapor_no: Optional[str] = None
    rapor_tarihi: Optional[str] = None
    sonuc: str = "Bekleniyor"  # Uygun | UygunDegil | Bekleniyor
    rapor_pdf_storage_path: Optional[str] = None
    rapor_pdf_adi: Optional[str] = None
    ncr_id: Optional[str] = None  # Uygun değil sonucuyla açılan NCR
    firma_adi: Optional[str] = None
    is_deleted: bool = False
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    updated_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    created_by: Optional[str] = None
