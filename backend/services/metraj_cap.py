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
