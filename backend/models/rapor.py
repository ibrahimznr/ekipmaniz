from pydantic import BaseModel, Field, ConfigDict, model_validator
from typing import List, Optional
from datetime import datetime, timezone
import uuid

# ---- Muayene formu 9 başlık: yeni alanlar (eski kayıtlarda yok → None) ----
# 1 Genel Bilgiler / 1.1 Periyodik Kontrol Metodu / 2 Ekipman / 2.1 Etiket / 2.2 Tespit Edilen /
# 3 Test Değerleri / 4 Ölçüm Aletleri / 5 Muayene Kriterleri / 6 Kusurlar / 7 Notlar (aciklama) /
# 8 Sonuç ve Kanaat / 9 Yetkili Kişi ve Onay
_K = dict(default=None, max_length=300)
_U = dict(default=None, max_length=4000)


class TestDegeri(BaseModel):
    ad: Optional[str] = Field(**_K)
    deger: Optional[str] = Field(**_K)
    birim: Optional[str] = Field(**_K)
    sonuc: Optional[str] = Field(**_K)


class OlcumAleti(BaseModel):
    alet: Optional[str] = Field(**_K)
    marka_seri: Optional[str] = Field(**_K)
    kalibrasyon_tarihi: Optional[str] = Field(**_K)
    gecerlilik_tarihi: Optional[str] = Field(**_K)


class MuayeneKriteri(BaseModel):
    kriter: Optional[str] = Field(**_K)
    sonuc: Optional[str] = Field(**_K)   # Uygun / Uygun Değil / Uygulanamaz
    kusur_nedeni: Optional[str] = Field(default=None, max_length=1000)   # "Uygun Değil" için (formda zorunlu)


class Kusur(BaseModel):
    kriter: Optional[str] = Field(**_K)  # doluysa "Uygun Değil" kriterinden otomatik oluşturuldu
    aciklama: Optional[str] = Field(default=None, max_length=1600)
    derece: Optional[str] = Field(**_K)  # Hafif / Ağır
    oneri: Optional[str] = Field(default=None, max_length=1000)


class FormAlanlari(BaseModel):
    muayene_tarihi: Optional[str] = Field(**_K)
    kontrol_baslangic: Optional[str] = Field(**_K)   # YYYY-MM-DDTHH:MM (yerel saat)
    kontrol_bitis: Optional[str] = Field(**_K)
    kontrol_turu: Optional[str] = Field(**_K)        # İlk / Periyodik / Tekrar
    kontrol_standardi: Optional[str] = Field(**_K)
    kontrol_metodu: Optional[str] = Field(**_U)
    uretici: Optional[str] = Field(**_K)
    test_degerleri: Optional[List[TestDegeri]] = Field(default=None, max_length=100)
    olcum_aletleri: Optional[List[OlcumAleti]] = Field(default=None, max_length=50)
    muayene_kriterleri: Optional[List[MuayeneKriteri]] = Field(default=None, max_length=200)
    kusurlar: Optional[List[Kusur]] = Field(default=None, max_length=100)
    kanaat: Optional[str] = Field(**_U)
    sonraki_kontrol_tarihi: Optional[str] = Field(**_K)
    yetkili_adi: Optional[str] = Field(**_K)
    yetkili_unvan: Optional[str] = Field(**_K)
    yetkili_belge_no: Optional[str] = Field(**_K)          # oda sicil no
    yetkili_diploma_no: Optional[str] = Field(**_K)
    yetkili_bakanlik_kayit_no: Optional[str] = Field(**_K)

    @model_validator(mode="after")
    def _kontrol_suresi(self):
        b, s = self.kontrol_baslangic, self.kontrol_bitis
        if b and s and s < b:
            raise ValueError("Periyodik kontrol bitişi başlangıçtan önce olamaz")
        return self


FORM_ALANLARI = set(FormAlanlari.model_fields)


class _KusurNedeniZorunlu(BaseModel):
    """Yazma modelleri için: "Uygun Değil" kriterinde kusur nedeni zorunlu (okuma modeli `Rapor`
    eski kayıtları bozmamak için bu kuralı uygulamaz)."""

    @model_validator(mode="after")
    def _kusur_nedeni(self):
        for i, k in enumerate(getattr(self, "muayene_kriterleri", None) or [], 1):
            if k.sonuc == "Uygun Değil" and (k.kriter or "").strip() and not (k.kusur_nedeni or "").strip():
                raise ValueError(f'Muayene kriteri {i}: "Uygun Değil" için kusur nedeni zorunlu')
        return self


class Rapor(FormAlanlari):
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
    periyodik_onay: Optional[dict] = None   # {onaylayan_adi, onay_tarihi} — PDF 9. bölüm
    rapor_tarihi: Optional[str] = None      # raporun imzalandığı tarih (YYYY-MM-DD); yalnız sunucu yazar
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

class RaporCreate(FormAlanlari, _KusurNedeniZorunlu):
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

class RaporUpdate(FormAlanlari, _KusurNedeniZorunlu):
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
