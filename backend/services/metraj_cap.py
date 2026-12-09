"""Metraj kalemi çap yazımının normalizasyonu.

Aynı çapın farklı yazımları tek biçime indirilir; toplamlar ve öneriler bu biçimle gruplanır.
  1 1/4"  ·  1¼''  ·  1¼"  ·  1-1/4 inç  →  1¼"
  1/2  ·  ½''  ·  0.5"?  (ondalık inç dönüştürülmez)  →  ½"
  dn 50  ·  DN50  →  DN50
  ø110  ·  Ø 110 mm  ·  fi110  →  Ø110
Tanınmayan yazım boşlukları sadeleştirilip olduğu gibi döner (bilgi kaybolmaz).

Aynı kurallar frontend'de `utils/metrajCap.js` içinde birebir uygulanır (çevrimdışı giriş için);
birini değiştirirken diğerini de değiştirin — `tests/test_metraj_liste.py` örnekleri ikisi için de geçerlidir.
"""
import re

_KESIR_KARAKTER = {"½": "1/2", "¼": "1/4", "¾": "3/4", "⅛": "1/8", "⅜": "3/8", "⅝": "5/8", "⅞": "7/8"}
_KARAKTER_KESIR = {v: k for k, v in _KESIR_KARAKTER.items()}
# İnç işaretinin yazımları: ", '', ″, “ ”, ´´, ’’, inç / inch / in
_INC = re.compile(r"(?:\"|''|″|“|”|´´|’’|‘‘|\binç\b|\binch\b|\bin\b)\s*$", re.IGNORECASE)
_INC_DESEN = re.compile(r"^(?:(\d+)(?:\s+|-|\s*-\s*))?(\d+)/(\d+)$|^(\d+)$")


def normalize_cap(metin) -> str:
    if metin is None:
        return ""
    s = " ".join(str(metin).strip().split())
    if not s:
        return ""
    # DN
    m = re.fullmatch(r"(?i)dn\s*(\d+)", s)
    if m:
        return f"DN{int(m.group(1))}"
    # Ø (dış çap, mm)
    m = re.fullmatch(r"(?i)(?:ø|Ø|⌀|fi|phi)\s*(\d+(?:[.,]\d+)?)\s*(?:mm)?", s)
    if m:
        sayi = m.group(1).replace(",", ".")
        sayi = sayi.rstrip("0").rstrip(".") if "." in sayi else str(int(sayi))
        return f"Ø{sayi}"
    # İnç: önce kesir karakterlerini a/b yazımına çevir
    t = s
    for k, v in _KESIR_KARAKTER.items():
        t = t.replace(k, f" {v}")
    inc_var = bool(_INC.search(t))
    t = _INC.sub("", t).strip()
    t = " ".join(t.split())
    m = _INC_DESEN.fullmatch(t)
    if m and (inc_var or m.group(2)):  # kesirli ya da inç işaretli → inç
        if m.group(4):
            return f'{int(m.group(4))}"'
        tam, pay, payda = m.group(1), int(m.group(2)), int(m.group(3))
        if payda == 0:
            return s
        kesir = f"{pay}/{payda}"
        kesir_y = _KARAKTER_KESIR.get(kesir, ("" if not tam else " ") + kesir)
        return f'{int(tam) if tam else ""}{kesir_y}"'
    return s


# ------------------------------------------------------------------ sıralama

# DN (nominal çap, mm) → inç karşılığı. Tabloda olmayan DN değerleri yaklaşık olarak DN/25,4 ile çevrilir.
DN_INC = {
    6: 0.125, 8: 0.25, 10: 0.375, 15: 0.5, 20: 0.75, 25: 1.0, 32: 1.25, 40: 1.5, 50: 2.0, 65: 2.5, 80: 3.0,
    100: 4.0, 125: 5.0, 150: 6.0, 200: 8.0, 250: 10.0, 300: 12.0,
}


def cap_inc(cap) -> "float | None":
    """Çapı inç değerine çevirir; büyükten küçüğe sıralama ve DN ↔ inç eşlemesi için tek ölçüt.

      6" → 6 · 2½" → 2.5 · 1¼" → 1.25 · ½" → 0.5 · DN50 → 2 · DN65 → 2.5 · Ø110 → 110/25,4 (mm dış çap)
    Tanınmayan ya da boş çap → None (sıralamada sona kalır).
    """
    s = normalize_cap(cap)
    if not s:
        return None
    m = re.fullmatch(r"DN(\d+)", s)
    if m:
        dn = int(m.group(1))
        return DN_INC.get(dn, round(dn / 25.4, 3))
    m = re.fullmatch(r"Ø(\d+(?:\.\d+)?)", s)
    if m:
        return round(float(m.group(1)) / 25.4, 3)
    if not s.endswith('"'):
        return None
    t = s[:-1]
    for k, v in _KESIR_KARAKTER.items():
        t = t.replace(k, f" {v}")
    m = _INC_DESEN.fullmatch(" ".join(t.split()))
    if not m:
        return None
    if m.group(4):
        return float(m.group(4))
    payda = int(m.group(3))
    if payda == 0:
        return None
    return (int(m.group(1)) if m.group(1) else 0) + int(m.group(2)) / payda


def cap_sira_anahtari(cap):
    """sorted(..., key=cap_sira_anahtari): büyük çap önce, çapsız/tanınmayan en sonda (kendi içinde alfabetik)."""
    inc = cap_inc(cap)
    return (1, 0.0, normalize_cap(cap)) if inc is None else (0, -inc, "")
