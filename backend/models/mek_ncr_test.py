"""Mekanik NCR + Test Faz 3 Models."""
from datetime import datetime, timezone
from typing import List, Optional, Any

from pydantic import BaseModel, Field


# ==================== Uygunsuzluk (NCR) ====================

class NcrDayanak(BaseModel):
    tip: str  # "mahal_listesi" | "teknik_sartname" | "proje" | "yonetmelik" | "diger"
    madde_no: Optional[str] = None
    alinti: Optional[str] = None


class NcrKonum(BaseModel):
    blok_id: str
    kat_kod: Optional[str] = None
    daire_no: Optional[str] = None
    is_kalemi_id: Optional[str] = None
    pafta_pini: Optional[dict] = None  # {pafta_id, rev_no, sayfa, x, y}


class NcrPhoto(BaseModel):
    url: str
    storage_path: Optional[str] = None
    aciklama: Optional[str] = None


class NcrGecmis(BaseModel):
    tarih: str
    kullanici: Optional[str] = None
    eski_durum: Optional[str] = None
    yeni_durum: str
    not_: Optional[str] = Field(default=None, alias="not")

    class Config:
        populate_by_name = True


class NcrCreate(BaseModel):
    # İsteğe bağlı istemci kimliği (uuid): çevrimdışı kuyruktan tekrar gönderimde çift kayıt oluşmasın.
    id: Optional[str] = None
    proje_id: str
    baslik: str
    aciklama: str
    konum: NcrKonum
    dayanak: Optional[NcrDayanak] = None
    onem: str = "Orta"  # Dusuk / Orta / Yuksek / IsGuvenligi
    sorumlu_firma: Optional[str] = None
    sorumlu_kisi: Optional[str] = None
    termin_tarihi: Optional[str] = None
    tespit_fotograflari: Optional[List[NcrPhoto]] = None


class NcrUpdate(BaseModel):
    baslik: Optional[str] = None
    aciklama: Optional[str] = None
    konum: Optional[NcrKonum] = None
    dayanak: Optional[NcrDayanak] = None
    onem: Optional[str] = None
    sorumlu_firma: Optional[str] = None
    sorumlu_kisi: Optional[str] = None
    termin_tarihi: Optional[str] = None
    durum: Optional[str] = None  # Acik / Duzeltiliyor / KontrolBekliyor / Kapandi
    tespit_fotograflari: Optional[List[NcrPhoto]] = None
    kapanis_fotograflari: Optional[List[NcrPhoto]] = None
    kapanis_aciklamasi: Optional[str] = None


# ==================== Test Şablon + Kayıt ====================

class TestChecklistItem(BaseModel):
    kod: str
    metin: str


class TestSablon(BaseModel):
    id: Optional[str] = None
    ad: str
    aktif: bool = True
    alanlar: dict  # {"basinc_bar": True, "sure_dk": True, ...}
    kontrol_maddeleri: List[TestChecklistItem] = []
    firma_adi: Optional[str] = None


class TestSablonCreate(BaseModel):
    ad: str
    aktif: bool = True
    alanlar: Optional[dict] = None
    kontrol_maddeleri: Optional[List[TestChecklistItem]] = None


class TestKonum(BaseModel):
    blok_id: str
    kat_kod: Optional[str] = None
    daire_no: Optional[str] = None
    kolon_adi: Optional[str] = None


class TestChecklistAnswer(BaseModel):
    kod: str
    cevap: str  # "evet" | "hayir"
    aciklama: Optional[str] = None


class TestKayitCreate(BaseModel):
    # İsteğe bağlı istemci kimliği (uuid): çevrimdışı kuyruktan tekrar gönderimde çift kayıt oluşmasın.
    id: Optional[str] = None
    proje_id: str
    sablon_id: str
    konum: TestKonum
    tarih: Optional[str] = None
    test_basinci: Optional[float] = None
    bekleme_sure_dk: Optional[int] = None
    baslangic_basinci: Optional[float] = None
    bitis_basinci: Optional[float] = None
    manometre_ekipman_id: Optional[str] = None
    manometre_seri_no: Optional[str] = None
    kalibrasyon_tarihi: Optional[str] = None
    akiskan: Optional[str] = None  # su/hava
    cevaplar: Optional[List[TestChecklistAnswer]] = None
    sonuc: Optional[str] = None  # "Uygun" | "UygunDegil"
    aciklama: Optional[str] = None
    fotograflar: Optional[List[NcrPhoto]] = None


class TestKayitUpdate(BaseModel):
    tarih: Optional[str] = None
    test_basinci: Optional[float] = None
    bekleme_sure_dk: Optional[int] = None
    baslangic_basinci: Optional[float] = None
    bitis_basinci: Optional[float] = None
    manometre_ekipman_id: Optional[str] = None
    manometre_seri_no: Optional[str] = None
    kalibrasyon_tarihi: Optional[str] = None
    akiskan: Optional[str] = None
    cevaplar: Optional[List[TestChecklistAnswer]] = None
    sonuc: Optional[str] = None
    aciklama: Optional[str] = None
    fotograflar: Optional[List[NcrPhoto]] = None


class BatchTestCreate(BaseModel):
    """Bir kattaki tüm daireler için aynı şablonla toplu kayıt yaratır."""
    proje_id: str
    sablon_id: str
    blok_id: str
    kat_kod: str
    daire_nolari: List[str]  # bir dizi daire no
    # başlangıç değerleri — her kaydı sonradan tek tek düzenlenir
    tarih: Optional[str] = None
    test_basinci: Optional[float] = None
    bekleme_sure_dk: Optional[int] = None
    manometre_ekipman_id: Optional[str] = None
    akiskan: Optional[str] = None
