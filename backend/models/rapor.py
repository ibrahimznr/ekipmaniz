from pydantic import BaseModel, Field, ConfigDict
from typing import Optional
from datetime import datetime, timezone
import uuid

class Rapor(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    rapor_no: str
    proje_id: str
    proje_adi: str
    sehir: str
    sehir_kodu: str
    ekipman_adi: str
    kategori: str
    alt_kategori: Optional[str] = None
    firma: str
    lokasyon: Optional[str] = None
    marka_model: Optional[str] = None
    seri_no: Optional[str] = None
    periyot: Optional[str] = None  # 3/6/12 Aylık
    gecerlilik_tarihi: Optional[str] = None
    aciklama: Optional[str] = None
    uygunluk: Optional[str] = None  # Uygun/Uygun Değil
    durum: str = "Aktif"  # Aktif/Pasif
    # Periyodik kontrol iş emri bağlantısı (routers/periyodik.py yazar): Taslak/Iade/OnayBekliyor/Onaylandi
    periyodik_is_emri_id: Optional[str] = None
    periyodik_durum: Optional[str] = None
    fiziki_qr_linki: Optional[str] = None  # Ekipman üzerindeki fiziki karekodun URL'i
    pdf_qr_boyutu: Optional[str] = "orta"  # kucuk / orta / buyuk
    # Teknik özellikler
    uretim_yili: Optional[str] = None
    kapasite: Optional[str] = None
    kaldirma_yuksekligi: Optional[str] = None
    en_mm: Optional[str] = None
    boy_mm: Optional[str] = None
    yukseklik_mm: Optional[str] = None
    # Halat/Zincir/Kanca/Sapan teknik özellikleri
    halat_capi: Optional[str] = None
    zincir_bakla_capi: Optional[str] = None
    zincir_bakla_ic_genislik: Optional[str] = None
    zincir_bakla_ic_uzunluk: Optional[str] = None
    kanca_tipi: Optional[str] = None
    kanca_sapi: Optional[str] = None
    kanca_agiz_acikligi: Optional[str] = None
    kanca_capi: Optional[str] = None
    kanca_s_kalinligi: Optional[str] = None
    kanca_et_kalinligi: Optional[str] = None
    zincir_sapan_uzunlugu: Optional[str] = None
    zincir_sapan_kapasite: Optional[str] = None
    bez_sapan_uzunlugu: Optional[str] = None
    bez_sapan_kapasite: Optional[str] = None
    bez_sapan_emniyet_faktoru: Optional[str] = None
    created_by: str
    created_by_username: str
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    updated_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

class RaporCreate(BaseModel):
    proje_id: str
    sehir: str
    ekipman_adi: str
    kategori: str
    alt_kategori: Optional[str] = None
    firma: str
    lokasyon: Optional[str] = None
    marka_model: Optional[str] = None
    seri_no: Optional[str] = None
    periyot: Optional[str] = None
    gecerlilik_tarihi: Optional[str] = None
    aciklama: Optional[str] = None
    uygunluk: Optional[str] = None
    fiziki_qr_linki: Optional[str] = None
    pdf_qr_boyutu: Optional[str] = "orta"
    uretim_yili: Optional[str] = None
    kapasite: Optional[str] = None
    kaldirma_yuksekligi: Optional[str] = None
    en_mm: Optional[str] = None
    boy_mm: Optional[str] = None
    yukseklik_mm: Optional[str] = None
    halat_capi: Optional[str] = None
    zincir_bakla_capi: Optional[str] = None
    zincir_bakla_ic_genislik: Optional[str] = None
    zincir_bakla_ic_uzunluk: Optional[str] = None
    kanca_tipi: Optional[str] = None
    kanca_sapi: Optional[str] = None
    kanca_agiz_acikligi: Optional[str] = None
    kanca_capi: Optional[str] = None
    kanca_s_kalinligi: Optional[str] = None
    kanca_et_kalinligi: Optional[str] = None
    zincir_sapan_uzunlugu: Optional[str] = None
    zincir_sapan_kapasite: Optional[str] = None
    bez_sapan_uzunlugu: Optional[str] = None
    bez_sapan_kapasite: Optional[str] = None
    bez_sapan_emniyet_faktoru: Optional[str] = None

class RaporUpdate(BaseModel):
    rapor_no: Optional[str] = None
    proje_id: Optional[str] = None
    sehir: Optional[str] = None
    ekipman_adi: Optional[str] = None
    kategori: Optional[str] = None
    alt_kategori: Optional[str] = None
    firma: Optional[str] = None
    lokasyon: Optional[str] = None
    marka_model: Optional[str] = None
    seri_no: Optional[str] = None
    periyot: Optional[str] = None
    gecerlilik_tarihi: Optional[str] = None
    aciklama: Optional[str] = None
    uygunluk: Optional[str] = None
    fiziki_qr_linki: Optional[str] = None
    pdf_qr_boyutu: Optional[str] = None
    uretim_yili: Optional[str] = None
    kapasite: Optional[str] = None
    kaldirma_yuksekligi: Optional[str] = None
    en_mm: Optional[str] = None
    boy_mm: Optional[str] = None
    yukseklik_mm: Optional[str] = None
    halat_capi: Optional[str] = None
    zincir_bakla_capi: Optional[str] = None
    zincir_bakla_ic_genislik: Optional[str] = None
    zincir_bakla_ic_uzunluk: Optional[str] = None
    kanca_tipi: Optional[str] = None
    kanca_sapi: Optional[str] = None
    kanca_agiz_acikligi: Optional[str] = None
    kanca_capi: Optional[str] = None
    kanca_s_kalinligi: Optional[str] = None
    kanca_et_kalinligi: Optional[str] = None
    zincir_sapan_uzunlugu: Optional[str] = None
    zincir_sapan_kapasite: Optional[str] = None
    bez_sapan_uzunlugu: Optional[str] = None
    bez_sapan_kapasite: Optional[str] = None
    bez_sapan_emniyet_faktoru: Optional[str] = None
