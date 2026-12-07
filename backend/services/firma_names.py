"""
Firma adı yardımcıları: normalizasyon, girdi temizleme ve "tek kaynak" firma listesi.

Not: Firma izolasyonu `firma_adi` üzerinde TAM eşleşme ile çalışır (services/permissions.py).
Bu yüzden aynı firmanın farklı yazımları ("DORA YAPI" / "Dora Yapı") farklı firmalar gibi davranır.
Bu modül farklı yazımları tespit eder ve yeni kayıtlarda mevcut yazıma oturtur.
Frontend karşılığı: frontend/src/lib/firma.js (aynı normalizasyon kuralı).
"""
import re
import unicodedata
from collections import Counter, defaultdict
from typing import Optional

from fastapi import HTTPException

_TR_MAP = str.maketrans({"ç": "c", "ğ": "g", "ı": "i", "ö": "o", "ş": "s", "ü": "u", "â": "a", "î": "i", "û": "u"})


def normalize_firma(name: Optional[str]) -> str:
    """Büyük/küçük harf ve Türkçe karakter duyarsız karşılaştırma anahtarı."""
    if not name:
        return ""
    s = str(name).strip().replace("İ", "i").replace("I", "ı").lower()
    s = unicodedata.normalize("NFD", s)
    s = "".join(ch for ch in s if not unicodedata.combining(ch))
    s = s.translate(_TR_MAP)
    s = re.sub(r"[^a-z0-9 ]+", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def clean_firma_input(value: Optional[str]) -> str:
    """Kırpar ve iç boşlukları teke indirir. None → ''."""
    return re.sub(r"\s+", " ", (value or "").strip())


async def collect_firmalar(db) -> dict:
    """Kullanıcılar ve projelerdeki firma_adi değerlerinden benzersiz firma listesi.

    Dönüş:
      firmalar: [{ad, kullanici_sayisi, proje_sayisi, yazimlar: [{ad, kullanici_sayisi, proje_sayisi}]}]
      farkli_yazimlar: aynı firmanın birden fazla yazımı olan gruplar
    """
    user_counts = Counter()
    proje_counts = Counter()
    async for u in db.users.find({"firma_adi": {"$nin": [None, ""]}}, {"_id": 0, "firma_adi": 1}):
        user_counts[u["firma_adi"]] += 1
    async for p in db.projeler.find({"firma_adi": {"$nin": [None, ""]}, "is_deleted": {"$ne": True}},
                                    {"_id": 0, "firma_adi": 1}):
        proje_counts[p["firma_adi"]] += 1

    groups = defaultdict(list)
    for name in set(user_counts) | set(proje_counts):
        if clean_firma_input(name):
            groups[normalize_firma(name)].append(name)

    firmalar, farkli = [], []
    for key, names in groups.items():
        yazimlar = sorted(
            ({"ad": n, "kullanici_sayisi": user_counts[n], "proje_sayisi": proje_counts[n]} for n in names),
            key=lambda y: (-(y["kullanici_sayisi"] + y["proje_sayisi"]), y["ad"]),
        )
        entry = {
            "ad": yazimlar[0]["ad"],  # en çok kullanılan yazım kanonik kabul edilir
            "kullanici_sayisi": sum(y["kullanici_sayisi"] for y in yazimlar),
            "proje_sayisi": sum(y["proje_sayisi"] for y in yazimlar),
            "yazimlar": yazimlar,
        }
        firmalar.append(entry)
        if len(yazimlar) > 1:
            farkli.append({"anahtar": key, "yazimlar": yazimlar})

    firmalar.sort(key=lambda f: normalize_firma(f["ad"]))
    return {"firmalar": firmalar, "farkli_yazimlar": farkli}


async def resolve_user_firma(db, value: Optional[str], role: str) -> Optional[str]:
    """Admin formundan gelen firma adını doğrular ve kanonik yazıma oturtur.
    - Kırpılır; boş/yalnız boşluk ise: admin (Platform Yöneticisi) → None, diğer roller → 400.
    - Mevcut bir firmayla normalize edilmiş hali aynıysa mevcut (kanonik) yazım kullanılır,
      böylece "dora yapi" girilse bile kullanıcı "DORA YAPI" verilerini görür.
    """
    name = clean_firma_input(value)
    if not name:
        if role == "admin":
            return None
        raise HTTPException(status_code=400, detail="Firma seçimi zorunludur")
    key = normalize_firma(name)
    if not key:
        raise HTTPException(status_code=400, detail="Geçersiz firma adı")
    for f in (await collect_firmalar(db))["firmalar"]:
        if normalize_firma(f["ad"]) == key:
            return f["ad"]
    return name
