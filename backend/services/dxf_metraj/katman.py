"""Katman rolleri ve katman adına göre otomatik öneri (Faz 5)."""
from __future__ import annotations

import re

# (rol, etiket, grup) — grup: tesisat | etiket | nokta | aks | mimari | diger
ROLLER = [
    ("pis_su_boru", "Pis su borusu", "tesisat"),
    ("yagmur_boru", "Yağmur borusu", "tesisat"),
    ("temiz_su_boru", "Temiz (soğuk) su borusu", "tesisat"),
    ("sicak_su_boru", "Sıcak su borusu", "tesisat"),
    ("isitma_boru", "Isıtma borusu", "tesisat"),
    ("havalandirma_kanali", "Havalandırma kanalı", "tesisat"),
    ("cap_yazisi", "Çap yazısı", "etiket"),
    ("kolon_etiketi", "Kolon etiketi (PS-03…)", "nokta"),
    ("rogar", "Rögar", "nokta"),
    ("suzgec", "Süzgeç", "nokta"),
    ("yagmur_kolon_etiketi", "Yağmur kolonu etiketi", "nokta"),
    ("menfez", "Menfez / difüzör", "nokta"),
    ("aks_cizgisi", "Aks çizgisi (+ etiketleri)", "aks"),
    ("aks_etiketi", "Aks etiketi / balonu", "aks"),
    ("kat_basligi", "Kat başlığı (… KAT PLANI)", "etiket"),
    ("mimari_duvar", "Mimari — duvar", "mimari"),
    ("mimari_beton", "Mimari — betonarme", "mimari"),
    ("mimari_ince", "Mimari — altlık (ince)", "mimari"),
    ("mahal_adi", "Mahal adı", "etiket"),
    ("yok_say", "Yok say", "diger"),
]
ROL_KEYS = [r[0] for r in ROLLER]
TESISAT_ROLLERI = [r[0] for r in ROLLER if r[2] == "tesisat"]
MIMARI_ROLLER = {"mimari_duvar", "mimari_beton", "mimari_ince"}
AKS_ROLLERI = {"aks_cizgisi", "aks_etiketi"}

_TR = str.maketrans("çğıöşüÇĞİÖŞÜâîû", "cgiosuCGIOSUaiu")


def sade(metin: str) -> str:
    """Büyük harf, Türkçe karakterler ASCII'ye (eşleme ve arama için)."""
    return (metin or "").translate(_TR).upper()


def _var(ad: str, *parcalar: str) -> bool:
    return all(re.search(p, ad) for p in parcalar)


def oner(katman_adi: str) -> str | None:
    """Katman adından rol önerisi; emin değilse None."""
    a = sade(katman_adi)
    if a in ("0", "DEFPOINTS") or _var(a, r"DIM|OLCU|HATCH|TARAMA|VIEWPORT|VPORT|ANTET|CERCEVE"):
        return "yok_say"
    if _var(a, r"YAGMUR", r"KOLON") and _var(a, r"\bNO\b|ETIKET|NUMARA|\bNO$"):
        return "yagmur_kolon_etiketi"
    if _var(a, r"KOLON") and _var(a, r"\bNO\b|ETIKET|NUMARA|\bNO$"):
        return "kolon_etiketi"
    if _var(a, r"YAGMUR") and _var(a, r"BORU|HAT"):
        return "yagmur_boru"
    if _var(a, r"ROGAR|MUAYENE BACA"):
        return "rogar"
    if _var(a, r"SUZGEC|SIFON|DRAIN"):
        return "suzgec"
    if _var(a, r"PIS") and _var(a, r"BORU|HAT"):
        return "pis_su_boru"
    if _var(a, r"SICAK") and _var(a, r"BORU|HAT"):
        return "sicak_su_boru"
    if _var(a, r"TEM|SOGUK") and _var(a, r"BORU|HAT|SU"):
        return "temiz_su_boru"
    if _var(a, r"ISITMA|KALORIFER|RADYATOR|HEAT") and _var(a, r"BORU|HAT|PIPE"):
        return "isitma_boru"
    if _var(a, r"CDFF|MENFEZ|DIFUZOR|ANEMOSTAT|GRILL|DIFF"):
        return "menfez"
    if _var(a, r"DUCT|KANAL"):
        return "havalandirma_kanali"
    if _var(a, r"\bCAP\b|CAP YAZI|CAP-|DIAMETER|\bDN\b"):
        return "cap_yazisi"
    if _var(a, r"^AKS|[-_ ]AKS|GRID|AXIS"):
        return "aks_cizgisi"
    if _var(a, r"KAT") and _var(a, r"BASLIK|ADI|PLAN"):
        return "kat_basligi"
    if _var(a, r"MAHAL"):
        return "mahal_adi"
    if _var(a, r"BETON|PERDE|KOLON-|COLUMN"):
        return "mimari_beton"
    if _var(a, r"DUVAR|WALL"):
        return "mimari_duvar"
    if _var(a, r"PENCERE|KAPI|DOSEME|MERDIVEN|WINDOW|DOOR|MIMARI|ARCH"):
        return "mimari_ince"
    return None


def esleme_hazirla(katmanlar: list[str], kayitli: dict | None) -> dict:
    """Her katman için {rol, kaynak: kayitli|oneri|yok}."""
    kayitli = kayitli or {}
    sonuc = {}
    for k in katmanlar:
        if kayitli.get(k) in ROL_KEYS:
            sonuc[k] = {"rol": kayitli[k], "kaynak": "kayitli"}
        else:
            o = oner(k)
            sonuc[k] = {"rol": o, "kaynak": "oneri" if o else "yok"}
    return sonuc
