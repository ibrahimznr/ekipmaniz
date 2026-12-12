"""
Periyodik kontrol yetkilisi bilgileri (Oda sicil no, branş, diploma tarihi/no, Bakanlık kayıt no).

- Rolde `yetkili_bilgisi_zorunlu: True` ise (ör. "Periyodik Kontrol Mekanik/Elektronik Yetkilisi") o roldeki
  kullanıcıların `users.yetkili_bilgileri` alanı eksiksiz olmalıdır.
- Admin rolü atarken bilgileri girebilir; girmezse kullanıcıda `yetkili_bekleyen: True` olur ve kullanıcı
  bilgileri girene kadar yalnız kapıda açık uçları kullanabilir (`get_current_user` → 403 YETKILI_BILGI_GEREKLI).
"""
from datetime import date, datetime, timezone
import re
import uuid
from typing import Optional

from pydantic import BaseModel, Field, field_validator

KOD = "YETKILI_BILGI_GEREKLI"
ALANLAR = ("oda_sicil_no", "brans", "diploma_tarihi", "diploma_no", "bakanlik_kayit_no")
GECIS_ID = "rol_yetkili_bilgisi_2026_12"
ROL_AD_DESENI = r"periyodik\s+kontrol.*yetkili"


class YetkiliBilgileri(BaseModel):
    oda_sicil_no: str = Field(min_length=1, max_length=50)
    brans: str = Field(min_length=2, max_length=120)
    diploma_tarihi: str = Field(min_length=10, max_length=10)   # YYYY-MM-DD
    diploma_no: str = Field(min_length=1, max_length=50)
    bakanlik_kayit_no: str = Field(min_length=2, max_length=50)

    @field_validator("oda_sicil_no", "brans", "diploma_no", mode="before")
    @classmethod
    def _kirp(cls, v):
        return (v or "").strip() if isinstance(v, str) or v is None else v

    @field_validator("bakanlik_kayit_no", mode="before")
    @classmethod
    def _bakanlik(cls, v):
        v = re.sub(r"\s+", "", str(v or "")).upper()
        if not re.fullmatch(r"K[0-9A-Z./\-]+", v):
            raise ValueError("Bakanlık kayıt numarası K harfiyle başlamalıdır (ör. K12345)")
        return v

    @field_validator("diploma_tarihi")
    @classmethod
    def _tarih(cls, v):
        try:
            d = date.fromisoformat(v)
        except ValueError:
            raise ValueError("Diploma tarihi geçersiz")
        if d > date.today() or d.year < 1940:
            raise ValueError("Diploma tarihi geçersiz")
        return v


# Muayene raporunun 9. bölümündeki yetkili alanları (models.rapor.FormAlanlari)
RAPOR_YETKILI_ALANLARI = ("yetkili_adi", "yetkili_unvan", "yetkili_belge_no", "yetkili_diploma_no",
                          "yetkili_bakanlik_kayit_no")


def rapor_yetkili_alanlari(user: dict) -> dict:
    """Yeni raporda 9. bölüm: raporu oluşturan yetkilinin hesabındaki bilgiler (formda değiştirilemez).
    Kullanıcının yetkili bilgisi yoksa boş sözlük (gönderilen değerler olduğu gibi kalır)."""
    yb = (user or {}).get("yetkili_bilgileri") or {}
    if not yb:
        return {}
    ad = " ".join(x for x in ((user.get("ad") or "").strip(), (user.get("soyad") or "").strip()) if x)
    return {
        "yetkili_adi": ad or user.get("username"),
        "yetkili_unvan": yb.get("brans") or None,
        "yetkili_belge_no": yb.get("oda_sicil_no") or None,
        "yetkili_diploma_no": yb.get("diploma_no") or None,
        "yetkili_bakanlik_kayit_no": yb.get("bakanlik_kayit_no") or None,
    }


def eksiksiz(bilgi: Optional[dict]) -> bool:
    if not isinstance(bilgi, dict):
        return False
    try:
        YetkiliBilgileri(**{k: bilgi.get(k) for k in ALANLAR})
        return True
    except Exception:
        return False


async def zorunlu_mu(db, user: dict) -> bool:
    if user.get("role") == "admin" or not user.get("rol_id"):
        return False
    rol = await db.roller.find_one({"id": user["rol_id"]}, {"_id": 0, "yetkili_bilgisi_zorunlu": 1})
    return bool(rol and rol.get("yetkili_bilgisi_zorunlu"))


async def bayrak_guncelle(db, user_id: str) -> bool:
    """users.yetkili_bekleyen alanını rol + bilgilere göre yeniden hesaplar ve döndürür."""
    user = await db.users.find_one({"id": user_id}, {"_id": 0, "role": 1, "rol_id": 1, "yetkili_bilgileri": 1})
    if not user:
        return False
    bekleyen = await zorunlu_mu(db, user) and not eksiksiz(user.get("yetkili_bilgileri"))
    await db.users.update_one({"id": user_id}, {"$set": {"yetkili_bekleyen": bekleyen}})
    return bekleyen


async def bildirim_gonder(db, user_id: str):
    """Bilgiler eksikse kullanıcıya bildirim (aynı okunmamış bildirim tekrar eklenmez)."""
    if await db.notifications.find_one({"recipient_id": user_id, "type": "yetkili_bilgi", "is_read": False}, {"_id": 1}):
        return
    await db.notifications.insert_one({
        "id": str(uuid.uuid4()), "recipient_id": user_id, "type": "yetkili_bilgi", "is_read": False,
        "title": "Yetkili bilgilerinizi girin",
        "message": "Periyodik kontrol yetkilisi olarak Oda sicil no, branş, diploma ve Bakanlık kayıt bilgilerinizi girmeniz gerekiyor.",
        "link": "/yetkili-bilgileri", "created_at": datetime.now(timezone.utc).isoformat()})


async def rol_kullanicilarini_guncelle(db, rol_id: str) -> int:
    """Rolün zorunluluk işareti değişince o roldeki kullanıcıların bayrağını yeniler."""
    n = 0
    async for u in db.users.find({"rol_id": rol_id, "role": {"$ne": "admin"}}, {"_id": 0, "id": 1}):
        if await bayrak_guncelle(db, u["id"]):
            await bildirim_gonder(db, u["id"])
        n += 1
    return n


async def gecis(db):
    """Tek seferlik: adı "Periyodik Kontrol ... Yetkilisi" olan rollere zorunluluk işareti."""
    if await db.sistem_gecisleri.find_one({"id": GECIS_ID}, {"_id": 1}):
        return
    roller = await db.roller.find({"ad": {"$regex": ROL_AD_DESENI, "$options": "i"}}, {"_id": 0, "id": 1}).to_list(50)
    for r in roller:
        await db.roller.update_one({"id": r["id"]}, {"$set": {"yetkili_bilgisi_zorunlu": True}})
        await rol_kullanicilarini_guncelle(db, r["id"])
    await db.sistem_gecisleri.insert_one({"id": GECIS_ID, "rol_sayisi": len(roller),
                                          "created_at": datetime.now(timezone.utc).isoformat()})
