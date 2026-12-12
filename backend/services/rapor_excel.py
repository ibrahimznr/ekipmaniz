"""Ekipman (rapor) Excel sütun kataloğu: dışa aktarma (kullanıcı sütun seçer) ve içe aktarma şablonu
aynı listeden üretilir. Muayene formu (9 başlık) değişince yalnız buradaki SUTUNLAR güncellenir.

Liste alanları (test değerleri, ölçüm aletleri, muayene kriterleri, kusurlar) tek hücrede, her kayıt
ayrı satırda ve parçalar " | " ile ayrılarak yazılır; içe aktarmada aynı biçim okunur.
"""
from __future__ import annotations

from datetime import date, datetime
from typing import Any, Dict, List, Optional

AYRAC = " | "

# Liste alanları: hücredeki " | " parçalarının sırası
LISTE_PARCALARI = {
    "test_degerleri": ("ad", "deger", "birim", "sonuc"),
    "olcum_aletleri": ("alet", "marka_seri", "kalibrasyon_tarihi", "gecerlilik_tarihi"),
    "muayene_kriterleri": ("kriter", "sonuc", "kusur_nedeni"),
    "kusurlar": ("aciklama", "derece", "oneri"),
}

# anahtar, başlık, grup, varsayılan (dışa aktarmada önceden seçili), içe aktarılabilir, açıklama
_S = [
    # Genel
    ("rapor_no", "Rapor No", "Genel", True, False, "Sistem verir"),
    ("ekipman_adi", "Ekipman Adı", "Genel", True, True, "Zorunlu"),
    ("kategori", "Kategori", "Genel", True, True, "Zorunlu"),
    ("alt_kategori", "Alt Kategori", "Genel", True, True, "Ekipman türü"),
    ("firma", "Firma", "Genel", True, True, "Boşsa projenin firması; yönetici dışında projenin firması yazılır"),
    ("proje_adi", "Proje", "Genel", True, False, "İçe aktarmada pencerede seçilen proje"),
    ("sehir", "Şehir", "Genel", True, True, "Zorunlu; Şehir Listesi sayfasındaki adlardan biri"),
    ("lokasyon", "Lokasyon", "Genel", True, True, ""),
    ("durum", "Durum", "Genel", True, False, "Aktif / Pasif"),
    # 1. Genel bilgiler / 1.1 Metot
    ("muayene_tarihi", "Muayene Tarihi", "1. Muayene Bilgileri", True, True, "GG.AA.YYYY ya da YYYY-AA-GG"),
    ("kontrol_baslangic", "Kontrol Başlangıcı", "1. Muayene Bilgileri", False, True, "Tarih ve saat"),
    ("kontrol_bitis", "Kontrol Bitişi", "1. Muayene Bilgileri", False, True, "Tarih ve saat; başlangıçtan önce olamaz"),
    ("kontrol_turu", "Kontrol Türü", "1. Muayene Bilgileri", True, True, "İlk kontrol / Periyodik kontrol / Tekrar kontrol"),
    ("kontrol_standardi", "Kontrol Standardı", "1. Muayene Bilgileri", True, True, ""),
    ("kontrol_metodu", "Kontrol Metodu", "1. Muayene Bilgileri", False, True, ""),
    # 2. Ekipman / 2.1 Etiket
    ("marka_model", "Marka/Model", "2. Ekipman Bilgileri", True, True, ""),
    ("seri_no", "Seri No", "2. Ekipman Bilgileri", True, True, ""),
    ("uretici", "Üretici", "2. Ekipman Bilgileri", False, True, ""),
    ("uretim_yili", "Üretim Yılı", "2. Ekipman Bilgileri", True, True, ""),
    ("kapasite", "Kapasite", "2. Ekipman Bilgileri", True, True, ""),
    ("kaldirma_yuksekligi", "Kaldırma Yüksekliği", "2. Ekipman Bilgileri", False, True, ""),
    ("en_mm", "En (mm)", "2. Ekipman Bilgileri", False, True, ""),
    ("boy_mm", "Boy (mm)", "2. Ekipman Bilgileri", False, True, ""),
    ("yukseklik_mm", "Yükseklik (mm)", "2. Ekipman Bilgileri", False, True, ""),
    # 2.2 Halat / zincir / kanca / sapan
    ("halat_capi", "Halat Çapı", "2.2 Halat, Zincir, Kanca, Sapan", False, True, ""),
    ("zincir_bakla_capi", "Zincir Bakla Çapı", "2.2 Halat, Zincir, Kanca, Sapan", False, True, ""),
    ("zincir_bakla_ic_genislik", "Zincir Bakla İç Genişlik", "2.2 Halat, Zincir, Kanca, Sapan", False, True, ""),
    ("zincir_bakla_ic_uzunluk", "Zincir Bakla İç Uzunluk", "2.2 Halat, Zincir, Kanca, Sapan", False, True, ""),
    ("kanca_tipi", "Kanca Tipi", "2.2 Halat, Zincir, Kanca, Sapan", False, True, ""),
    ("kanca_sapi", "Kanca Sapı", "2.2 Halat, Zincir, Kanca, Sapan", False, True, ""),
    ("kanca_agiz_acikligi", "Kanca Ağız Açıklığı", "2.2 Halat, Zincir, Kanca, Sapan", False, True, ""),
    ("kanca_capi", "Kanca Çapı", "2.2 Halat, Zincir, Kanca, Sapan", False, True, ""),
    ("kanca_s_kalinligi", "Kanca S Kalınlığı", "2.2 Halat, Zincir, Kanca, Sapan", False, True, ""),
    ("kanca_et_kalinligi", "Kanca Et Kalınlığı", "2.2 Halat, Zincir, Kanca, Sapan", False, True, ""),
    ("zincir_sapan_uzunlugu", "Zincir Sapan Uzunluğu", "2.2 Halat, Zincir, Kanca, Sapan", False, True, ""),
    ("zincir_sapan_kapasite", "Zincir Sapan Kapasite", "2.2 Halat, Zincir, Kanca, Sapan", False, True, ""),
    ("bez_sapan_uzunlugu", "Bez Sapan Uzunluğu", "2.2 Halat, Zincir, Kanca, Sapan", False, True, ""),
    ("bez_sapan_kapasite", "Bez Sapan Kapasite", "2.2 Halat, Zincir, Kanca, Sapan", False, True, ""),
    ("bez_sapan_emniyet_faktoru", "Bez Sapan Emniyet Faktörü", "2.2 Halat, Zincir, Kanca, Sapan", False, True, ""),
    # 3–6 listeler
    ("test_degerleri", "Test Değerleri", "3–6 Test, Ölçüm, Kriter, Kusur", False, True,
     "Her satıra bir değer: Ad | Değer | Birim | Sonuç"),
    ("olcum_aletleri", "Ölçüm Aletleri", "3–6 Test, Ölçüm, Kriter, Kusur", False, True,
     "Her satıra bir alet: Alet | Marka/Seri | Kalibrasyon tarihi | Geçerlilik tarihi"),
    ("muayene_kriterleri", "Muayene Kriterleri", "3–6 Test, Ölçüm, Kriter, Kusur", False, True,
     "Her satıra bir kriter: Kriter | Uygun / Uygun Değil / Uygulanamaz | Kusur nedeni (Uygun Değil ise zorunlu)"),
    ("kusurlar", "Kusurlar", "3–6 Test, Ölçüm, Kriter, Kusur", False, True,
     "Her satıra bir kusur: Açıklama | Hafif / Ağır | Öneri"),
    # 7–8
    ("aciklama", "Notlar / Açıklama", "7–8 Notlar, Sonuç ve Kanaat", True, True, ""),
    ("uygunluk", "Uygunluk", "7–8 Notlar, Sonuç ve Kanaat", True, True, "Uygun / Uygun Değil"),
    ("kanaat", "Kanaat", "7–8 Notlar, Sonuç ve Kanaat", False, True, ""),
    ("periyot", "Periyot", "7–8 Notlar, Sonuç ve Kanaat", True, True, "3 Aylık / 6 Aylık / 12 Aylık"),
    ("gecerlilik_tarihi", "Geçerlilik Tarihi", "7–8 Notlar, Sonuç ve Kanaat", True, True, "GG.AA.YYYY ya da YYYY-AA-GG"),
    ("sonraki_kontrol_tarihi", "Sonraki Kontrol Tarihi", "7–8 Notlar, Sonuç ve Kanaat", False, True,
     "GG.AA.YYYY ya da YYYY-AA-GG"),
    # 9. Yetkili ve onay (içe aktarmada içe aktaranın yetkili bilgileri yazılır)
    ("yetkili_adi", "Yetkili Adı Soyadı", "9. Yetkili ve Onay", False, False, ""),
    ("yetkili_unvan", "Yetkili Unvan (Branş)", "9. Yetkili ve Onay", False, False, ""),
    ("yetkili_belge_no", "Oda Sicil No", "9. Yetkili ve Onay", False, False, ""),
    ("yetkili_diploma_no", "Diploma No", "9. Yetkili ve Onay", False, False, ""),
    ("yetkili_bakanlik_kayit_no", "Bakanlık Kayıt No", "9. Yetkili ve Onay", False, False, ""),
    ("periyodik_durum", "Onay Durumu", "9. Yetkili ve Onay", False, False, ""),
    ("__onaylayan__", "Onaylayan", "9. Yetkili ve Onay", False, False, ""),
    ("rapor_tarihi", "Rapor Tarihi", "9. Yetkili ve Onay", False, False, ""),
    # Kayıt
    ("created_by_username", "Oluşturan", "Kayıt", False, False, ""),
    ("__created_at__", "Oluşturma Tarihi", "Kayıt", True, False, ""),
    ("fiziki_qr_linki", "Bağlantı", "Kayıt", True, True, "Ekipman üzerindeki fiziki karekodun adresi (https://…)"),
]

SUTUNLAR: List[Dict[str, Any]] = [
    {"anahtar": a, "baslik": b, "grup": g, "varsayilan": v, "ice_aktarilir": i, "aciklama": d}
    for a, b, g, v, i, d in _S
]
SUTUN = {s["anahtar"]: s for s in SUTUNLAR}
VARSAYILAN = [s["anahtar"] for s in SUTUNLAR if s["varsayilan"]]
ICE_AKTARILIR = [s for s in SUTUNLAR if s["ice_aktarilir"]]
ZORUNLU = ("ekipman_adi", "kategori", "sehir")

ONAY_DURUMLARI = {"Taslak": "Taslak", "Iade": "İade edildi", "OnayBekliyor": "Onay bekliyor", "Onaylandi": "Onaylandı"}

# Eski şablon / eski dışa aktarma başlıkları → anahtar (eski dosyalar içe aktarılabilsin)
_ESKI_BASLIKLAR = {"Açıklama": "aciklama", "Alt Kategori": "alt_kategori"}


def katalog() -> List[Dict[str, Any]]:
    """Arayüz için gruplu katalog."""
    gruplar: Dict[str, List[Dict[str, Any]]] = {}
    for s in SUTUNLAR:
        gruplar.setdefault(s["grup"], []).append({k: s[k] for k in ("anahtar", "baslik", "varsayilan")})
    return [{"grup": g, "sutunlar": v} for g, v in gruplar.items()]


def secimi_dogrula(secim: Optional[List[str]]) -> List[str]:
    """Boş/None → varsayılan; bilinmeyen anahtar → ValueError. Katalog sırası korunur."""
    if not secim:
        return list(VARSAYILAN)
    bilinmeyen = [k for k in secim if k not in SUTUN]
    if bilinmeyen:
        raise ValueError(f"Bilinmeyen sütun: {', '.join(bilinmeyen[:5])}")
    istenen = set(secim)
    return [s["anahtar"] for s in SUTUNLAR if s["anahtar"] in istenen]


def _tarih_metni(v) -> str:
    if not v:
        return ""
    if isinstance(v, str):
        try:
            v = datetime.fromisoformat(v.replace("Z", "+00:00"))
        except ValueError:
            return v
    return v.strftime("%Y-%m-%d %H:%M") if isinstance(v, datetime) else str(v)


def liste_metni(anahtar: str, liste) -> str:
    satirlar = []
    for x in liste or []:
        if not isinstance(x, dict):
            continue
        parcalar = [str(x.get(p) or "").strip() for p in LISTE_PARCALARI[anahtar]]
        while parcalar and not parcalar[-1]:
            parcalar.pop()
        if any(parcalar):
            satirlar.append(AYRAC.join(parcalar))
    return "\n".join(satirlar)


def hucre_degeri(rapor: dict, anahtar: str):
    if anahtar == "__created_at__":
        return _tarih_metni(rapor.get("created_at"))
    if anahtar == "__onaylayan__":
        return ((rapor.get("periyodik_onay") or {}).get("onaylayan_adi")) or ""
    if anahtar == "periyodik_durum":
        return ONAY_DURUMLARI.get(rapor.get("periyodik_durum") or "", rapor.get("periyodik_durum") or "")
    if anahtar in LISTE_PARCALARI:
        return liste_metni(anahtar, rapor.get(anahtar))
    if anahtar in ("kontrol_baslangic", "kontrol_bitis"):
        return (rapor.get(anahtar) or "").replace("T", " ")
    v = rapor.get(anahtar)
    return "" if v is None else v


# ─────────────────────────── içe aktarma ───────────────────────────

def _norm(metin) -> str:
    t = str(metin or "").strip().replace("İ", "i").replace("I", "ı").lower()
    return " ".join(t.translate(str.maketrans("ığüşöç", "igusoc")).split())


_BASLIK_ANAHTAR = {_norm(s["baslik"]): s["anahtar"] for s in ICE_AKTARILIR}
_BASLIK_ANAHTAR.update({_norm(b): a for b, a in _ESKI_BASLIKLAR.items()})


def baslik_esle(basliklar) -> Dict[int, str]:
    """Başlık satırı → {sütun indeksi: anahtar}. Tanınmayan sütunlar yok sayılır."""
    return {i: _BASLIK_ANAHTAR[_norm(b)] for i, b in enumerate(basliklar) if b and _norm(b) in _BASLIK_ANAHTAR}


def _tarih(v, saatli: bool = False) -> Optional[str]:
    if v in (None, ""):
        return None
    if isinstance(v, datetime):
        return v.strftime("%Y-%m-%dT%H:%M") if saatli else v.date().isoformat()
    if isinstance(v, date):
        return v.isoformat()
    s = str(v).strip()
    for bicim in ("%d.%m.%Y %H:%M", "%Y-%m-%d %H:%M", "%Y-%m-%dT%H:%M", "%d.%m.%Y", "%Y-%m-%d", "%d/%m/%Y"):
        try:
            d = datetime.strptime(s[:16] if "%H" in bicim else s[:10], bicim)
            return d.strftime("%Y-%m-%dT%H:%M") if saatli else d.date().isoformat()
        except ValueError:
            continue
    raise ValueError(f"tarih okunamadı: '{s}'")


def _secenek(v: str, secenekler, ad: str) -> str:
    for s in secenekler:
        if _norm(s) == _norm(v) or _norm(s).split()[0] == _norm(v):
            return s
    raise ValueError(f"{ad} geçersiz: '{v}' ({' / '.join(secenekler)})")


KONTROL_TURLERI = ("İlk kontrol", "Periyodik kontrol", "Tekrar kontrol")
UYGUNLUK = ("Uygun", "Uygun Değil")
KRITER_SONUCLARI = ("Uygun", "Uygun Değil", "Uygulanamaz")
KUSUR_DERECELERI = ("Hafif", "Ağır")
PERIYOTLAR = ("3 Aylık", "6 Aylık", "12 Aylık")


def _liste(anahtar: str, metin) -> list:
    out = []
    for satir in str(metin or "").splitlines():
        if not satir.strip():
            continue
        parcalar = [p.strip() for p in satir.split("|")]
        kayit = {p: (parcalar[i] if i < len(parcalar) and parcalar[i] else None)
                 for i, p in enumerate(LISTE_PARCALARI[anahtar])}
        if anahtar == "muayene_kriterleri" and kayit["sonuc"]:
            kayit["sonuc"] = _secenek(kayit["sonuc"], KRITER_SONUCLARI, "Kriter sonucu")
        if anahtar == "kusurlar" and kayit["derece"]:
            kayit["derece"] = _secenek(kayit["derece"], KUSUR_DERECELERI, "Kusur derecesi")
        if anahtar == "olcum_aletleri":
            for t in ("kalibrasyon_tarihi", "gecerlilik_tarihi"):
                if kayit[t]:
                    kayit[t] = _tarih(kayit[t])
        out.append(kayit)
    return out


def kusurlari_esitle(kriterler: list, kusurlar: list) -> list:
    """Formdaki gibi: "Uygun Değil" kriterlerinin kusur satırları ("Kriter: neden", `kriter` dolu).
    Dosyada o kriterle başlayan kusur satırı varsa derece/öneri ondan alınır; diğer satırlar elle eklenmiş kusurdur."""
    def ad(k):
        return (k or "").strip().rstrip(" ,;:.")
    otomatik, kullanilan = [], set()
    for k in kriterler:
        if k.get("sonuc") != "Uygun Değil" or not ad(k.get("kriter")):
            continue
        kad = ad(k["kriter"])
        eslesen = next((i for i, x in enumerate(kusurlar) if i not in kullanilan and (
            (x.get("aciklama") or "").strip() == kad or (x.get("aciklama") or "").startswith(f"{kad}:"))), None)
        if eslesen is not None:
            kullanilan.add(eslesen)
        x = kusurlar[eslesen] if eslesen is not None else {}
        neden = (k.get("kusur_nedeni") or "").strip()
        otomatik.append({"kriter": kad, "aciklama": f"{kad}: {neden}" if neden else kad,
                         "derece": x.get("derece"), "oneri": x.get("oneri")})
    return otomatik + [x for i, x in enumerate(kusurlar) if i not in kullanilan]


def satir_oku(satir, esleme: Dict[int, str]) -> Dict[str, Any]:
    """Excel satırı → rapor alanları (ham, doğrulanmamış). Hatalı değer → ValueError."""
    d: Dict[str, Any] = {}
    for i, anahtar in esleme.items():
        v = satir[i] if i < len(satir) else None
        if v is None or (isinstance(v, str) and not v.strip()):
            continue
        if anahtar in LISTE_PARCALARI:
            d[anahtar] = _liste(anahtar, v)
        elif anahtar in ("muayene_tarihi", "gecerlilik_tarihi", "sonraki_kontrol_tarihi"):
            d[anahtar] = _tarih(v)
        elif anahtar in ("kontrol_baslangic", "kontrol_bitis"):
            d[anahtar] = _tarih(v, saatli=True)
        elif anahtar == "uretim_yili" and isinstance(v, float) and v.is_integer():
            d[anahtar] = str(int(v))
        else:
            d[anahtar] = str(v).strip() if not isinstance(v, (int, float)) else (
                str(int(v)) if isinstance(v, float) and v.is_integer() else str(v))
    if d.get("kontrol_turu"):
        d["kontrol_turu"] = _secenek(d["kontrol_turu"], KONTROL_TURLERI, "Kontrol türü")
    if d.get("uygunluk"):
        d["uygunluk"] = _secenek(d["uygunluk"], UYGUNLUK, "Uygunluk")
    if d.get("muayene_kriterleri"):
        d["kusurlar"] = kusurlari_esitle(d["muayene_kriterleri"], d.get("kusurlar") or [])
    if d.get("periyot"):
        p = d["periyot"]
        d["periyot"] = _secenek(p if "ay" in _norm(p) else f"{p} Aylık", PERIYOTLAR, "Periyot")
    return d
