"""
G-Draft Model - Doğalgaz Röleve ve Çizim Modülü
"""
from pydantic import BaseModel, Field, ConfigDict
from typing import Optional, List, Dict, Any
from datetime import datetime, timezone
import uuid


class GDraft(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))

    # Bağlı Rapor (opsiyonel)
    rapor_id: Optional[str] = None
    rapor_no: Optional[str] = None

    # Genel
    tarih: Optional[str] = None
    olcuyu_alan: Optional[str] = None
    ek_notlar: Optional[str] = None

    # Abone Detay
    tesisat_sayac_no: Optional[str] = None
    ad_soyad: Optional[str] = None
    mahalle: Optional[str] = None
    cadde: Optional[str] = None
    sokak: Optional[str] = None
    no: Optional[str] = None

    # Teknik Detay
    kat_sayisi: Optional[int] = None
    toplam_daire_sayisi: Optional[int] = None
    proje_tipi: Optional[str] = None  # "sifir" | "revizyon"
    abonelik_durumu: Optional[str] = None
    gaz_kesim_tarihi: Optional[str] = None
    gaz_acim_tarihi: Optional[str] = None

    # Teknik Kontrol Listesi
    mahaller_belirtildi: Optional[bool] = None
    pencereler_menfezler_gosterildi: Optional[bool] = None
    mevcut_hat_tipi: Optional[str] = None
    hat_degisecek_mi: Optional[bool] = None
    mutfak_balkonu: Optional[str] = None  # "acik" | "kapali"
    cihaz_tipi: Optional[str] = None  # "Kombi" | "Şofben" | ...
    baca_cikis_yeri: Optional[str] = None
    baca_tipi: Optional[str] = None  # "Hermetik" | "Yarı Hermetik"

    # Çizim Verisi (canvas)
    drawing_data_url: Optional[str] = None  # base64 data URL of canvas
    symbols: List[Dict[str, Any]] = Field(default_factory=list)  # [{type, x, y, rotation, label}]
    strokes: List[Dict[str, Any]] = Field(default_factory=list)  # serialized free-hand strokes

    # PDF Output
    pdf_path: Optional[str] = None  # /uploads/gdraft/<id>.pdf
    pdf_url: Optional[str] = None

    # Meta
    created_by: Optional[str] = None
    created_by_username: Optional[str] = None
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    updated_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class GDraftCreate(BaseModel):
    rapor_id: Optional[str] = None
    rapor_no: Optional[str] = None

    tarih: Optional[str] = None
    olcuyu_alan: Optional[str] = None
    ek_notlar: Optional[str] = None

    tesisat_sayac_no: Optional[str] = None
    ad_soyad: Optional[str] = None
    mahalle: Optional[str] = None
    cadde: Optional[str] = None
    sokak: Optional[str] = None
    no: Optional[str] = None

    kat_sayisi: Optional[int] = None
    toplam_daire_sayisi: Optional[int] = None
    proje_tipi: Optional[str] = None
    abonelik_durumu: Optional[str] = None
    gaz_kesim_tarihi: Optional[str] = None
    gaz_acim_tarihi: Optional[str] = None

    mahaller_belirtildi: Optional[bool] = None
    pencereler_menfezler_gosterildi: Optional[bool] = None
    mevcut_hat_tipi: Optional[str] = None
    hat_degisecek_mi: Optional[bool] = None
    mutfak_balkonu: Optional[str] = None
    cihaz_tipi: Optional[str] = None
    baca_cikis_yeri: Optional[str] = None
    baca_tipi: Optional[str] = None

    drawing_data_url: Optional[str] = None
    symbols: List[Dict[str, Any]] = Field(default_factory=list)
    strokes: List[Dict[str, Any]] = Field(default_factory=list)


class GDraftUpdate(GDraftCreate):
    pass
