"""Kullanıcı yaşam döngüsü: pasifleştirme, planlı silme ve anonimleştirme.

Hesap durumu (`users.hesap_durumu`, alan yoksa "aktif"):
  aktif → pasif (geri alınabilir) → aktif
  aktif|pasif → silinmek_uzere (30 gün bekleme; iptal → pasif) → silindi
  aktif|pasif|silinmek_uzere → silindi (anonimleştirme, geri alınamaz)

Silinen kullanıcının iş kayıtları (rapor, NCR, test, imalat, metraj…) silinmez; kayıtlardaki kimlik kopyaları
(kullanıcı adı, e-posta, telefon, ad-soyad) "Silinmiş kullanıcı #<kısa id>" ile değiştirilir. Kayıtlardaki
kullanıcı id'si (uuid) korunur; kişiyi tanımlamaz ve anonim kullanıcı belgesine bağlanır.

Denetim kayıtları (`denetim_kayitlari`) silinmez; yaşam döngüsü kayıtlarında hedefin e-postası değil anonim id'si tutulur.
"""
import asyncio
import hashlib
import hmac
import logging
import os
import re
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import HTTPException

logger = logging.getLogger(__name__)

AKTIF, PASIF, SILINMEK_UZERE, SILINDI = "aktif", "pasif", "silinmek_uzere", "silindi"
HESAP_DURUMLARI = (AKTIF, PASIF, SILINMEK_UZERE, SILINDI)
KAPALI_DURUMLAR = {PASIF, SILINMEK_UZERE, SILINDI}
BEKLEME_GUN = 30
SISTEM = {"id": "sistem", "email": None, "role": "admin"}

# Kimlik kopyası tutan anahtar adları (değer kullanıcı adı / ad-soyad ile birebir eşitse değiştirilir).
_KIMLIK_ANAHTARI = re.compile(
    r"(^|_)(by|username|kullanici|kullanici_adi|olusturan|kaydeden|yukleyen|yapan|gonderen|onaylayan|"
    r"kapatan|eden|sorumlu|author|user|ad_soyad|adi_soyadi)(_|$)",
    re.IGNORECASE,
)
# Taranmayacak koleksiyonlar (kendi işlemleri ayrı yapılır ya da kişisel veri içermez).
_ATLANAN_KOLEKSIYONLAR = {"users", "rejected_registrations"}


def hesap_durumu(user: dict) -> str:
    return (user or {}).get("hesap_durumu") or AKTIF


def anon_kisa_id(user_id: str) -> str:
    return (user_id or "").replace("-", "")[:8]


def anon_etiket(user_id: str) -> str:
    return f"Silinmiş kullanıcı #{anon_kisa_id(user_id)}"


def _now() -> datetime:
    return datetime.now(timezone.utc)


def email_hash(email: str) -> str:
    """Ret kara listesi için e-postanın anahtarlı özeti (e-postanın kendisi saklanmaz)."""
    key = ("reject-list:" + (os.environ.get("SECRET_KEY") or "")).encode()
    return hmac.new(key, (email or "").strip().lower().encode(), hashlib.sha256).hexdigest()


# ---------------------------------------------------------------- yetki ve korumalar

def assert_can_manage(actor: dict, target: dict) -> None:
    """Şimdilik yalnızca platform admin (firma yöneticisi rolü yok).

    Firma yöneticisi rolü eklendiğinde: `firma_scope(actor)` hedefin `firma_adi` alanına eşit olmalı; değilse 404.
    """
    if actor.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Bu işlem için yetkiniz yok")
    if target.get("id") == actor.get("id"):
        raise HTTPException(status_code=400, detail="Kendi hesabınız üzerinde bu işlemi yapamazsınız")


async def assert_not_last_admin(db, target: dict) -> None:
    if target.get("role") != "admin" or hesap_durumu(target) != AKTIF:
        return
    others = await db.users.count_documents({
        "role": "admin", "id": {"$ne": target["id"]},
        "hesap_durumu": {"$nin": sorted(KAPALI_DURUMLAR)},
    })
    if others == 0:
        raise HTTPException(status_code=400, detail="Sistemdeki son aktif Platform Yöneticisi kapatılamaz veya silinemez")


# ---------------------------------------------------------------- denetim kaydı

async def audit(db, tip: str, actor: dict, target: dict, gerekce: Optional[str] = None, **detay) -> None:
    """Yaşam döngüsü denetim kaydı: hedefin e-postası/adı yazılmaz, anonim id yazılır."""
    await db.denetim_kayitlari.insert_one({
        "id": str(uuid.uuid4()),
        "tip": tip,
        "tarih": _now().isoformat(),
        "yapan_id": actor.get("id"),
        "yapan_email": actor.get("email"),
        "hedef_id": target.get("id"),
        "hedef_anon_id": "#" + anon_kisa_id(target.get("id", "")),
        "gerekce": (gerekce or None),
        **detay,
    })


# ---------------------------------------------------------------- durum geçişleri

async def pasiflestir(db, actor: dict, target: dict, gerekce: Optional[str] = None) -> None:
    if hesap_durumu(target) == SILINDI:
        raise HTTPException(status_code=400, detail="Silinmiş kullanıcı üzerinde işlem yapılamaz")
    await assert_not_last_admin(db, target)
    await db.users.update_one({"id": target["id"]}, {
        "$set": {"hesap_durumu": PASIF, "pasif_tarihi": _now().isoformat(), "active_session_token": None},
        "$unset": {"silme_tarihi": ""},
    })
    await audit(db, "kullanici_pasiflestirildi", actor, target, gerekce, onceki_durum=hesap_durumu(target))


async def aktiflestir(db, actor: dict, target: dict, gerekce: Optional[str] = None) -> None:
    durum = hesap_durumu(target)
    if durum == SILINDI:
        raise HTTPException(status_code=400, detail="Silinmiş kullanıcı geri açılamaz")
    if durum == AKTIF:
        raise HTTPException(status_code=400, detail="Kullanıcı zaten aktif")
    await db.users.update_one({"id": target["id"]}, {
        "$set": {"hesap_durumu": AKTIF},
        "$unset": {"pasif_tarihi": "", "silme_tarihi": ""},
    })
    await audit(db, "kullanici_aktiflestirildi", actor, target, gerekce, onceki_durum=durum)


async def silme_planla(db, actor: dict, target: dict, gerekce: Optional[str] = None, gun: int = BEKLEME_GUN) -> str:
    if hesap_durumu(target) == SILINDI:
        raise HTTPException(status_code=400, detail="Kullanıcı zaten silinmiş")
    await assert_not_last_admin(db, target)
    silme_tarihi = (_now() + timedelta(days=gun)).isoformat()
    await db.users.update_one({"id": target["id"]}, {"$set": {
        "hesap_durumu": SILINMEK_UZERE, "silme_tarihi": silme_tarihi,
        "pasif_tarihi": target.get("pasif_tarihi") or _now().isoformat(), "active_session_token": None,
    }})
    await audit(db, "kullanici_silme_planlandi", actor, target, gerekce, silme_tarihi=silme_tarihi,
                onceki_durum=hesap_durumu(target))
    return silme_tarihi


async def silme_iptal(db, actor: dict, target: dict, gerekce: Optional[str] = None) -> None:
    if hesap_durumu(target) != SILINMEK_UZERE:
        raise HTTPException(status_code=400, detail="Planlanmış bir silme yok")
    await db.users.update_one({"id": target["id"]}, {"$set": {"hesap_durumu": PASIF}, "$unset": {"silme_tarihi": ""}})
    await audit(db, "kullanici_silme_iptal", actor, target, gerekce)


# ---------------------------------------------------------------- anonimleştirme

def _kimlik_degerleri(user: dict) -> dict:
    ad_soyad = " ".join(x for x in [(user.get("ad") or "").strip(), (user.get("soyad") or "").strip()] if x)
    telefon_rakam = re.sub(r"\D", "", user.get("telefon") or "")
    return {
        "email": (user.get("email") or "").strip().lower(),
        "username": (user.get("username") or "").strip(),
        "ad_soyad": ad_soyad,
        "telefon": (user.get("telefon") or "").strip(),
        "telefon_rakam": telefon_rakam if len(telefon_rakam) >= 7 else "",
    }


def _temizle(value, kimlik: dict, etiket: str, key: str = ""):
    """Değerdeki kimlik kopyalarını etiketle değiştir. (yeni_değer, değişti_mi) döner."""
    if isinstance(value, str):
        yeni = value
        if kimlik["email"] and kimlik["email"] in yeni.lower():
            yeni = re.sub(re.escape(kimlik["email"]), etiket, yeni, flags=re.IGNORECASE)
        if kimlik["telefon"] and kimlik["telefon"] in yeni:
            yeni = yeni.replace(kimlik["telefon"], etiket)
        if kimlik["telefon_rakam"] and len(yeni) <= 32 and re.sub(r"\D", "", yeni) == kimlik["telefon_rakam"]:
            yeni = etiket  # farklı biçimde yazılmış aynı telefon numarası
        if key and _KIMLIK_ANAHTARI.search(key):
            if kimlik["username"] and yeni.strip() == kimlik["username"]:
                yeni = etiket
            elif kimlik["ad_soyad"] and yeni.strip().lower() == kimlik["ad_soyad"].lower():
                yeni = etiket
        return yeni, yeni != value
    if isinstance(value, dict):
        degisti = False
        out = {}
        for k, v in value.items():
            nv, d = _temizle(v, kimlik, etiket, k)
            out[k] = nv
            degisti = degisti or d
        return out, degisti
    if isinstance(value, list):
        degisti = False
        out = []
        for v in value:
            nv, d = _temizle(v, kimlik, etiket, key)
            out.append(nv)
            degisti = degisti or d
        return out, degisti
    return value, False


async def kimlik_kopyalarini_temizle(db, user: dict, koleksiyonlar: Optional[list] = None) -> dict:
    """Tüm koleksiyonlarda kullanıcının kimlik kopyalarını anonim etiketle değiştir. {koleksiyon: adet} döner."""
    kimlik = _kimlik_degerleri(user)
    etiket = anon_etiket(user["id"])
    if koleksiyonlar is None:
        koleksiyonlar = [c for c in await db.list_collection_names()
                         if c not in _ATLANAN_KOLEKSIYONLAR and not c.startswith("system.")]
    sonuc = {}
    for ad in koleksiyonlar:
        n = 0
        async for doc in db[ad].find({}):
            _id = doc.pop("_id")
            yeni, degisti = _temizle(doc, kimlik, etiket)
            if degisti:
                await db[ad].replace_one({"_id": _id}, yeni)
                n += 1
        if n:
            sonuc[ad] = n
    return sonuc


async def anonimlestir(db, actor: dict, target: dict, gerekce: Optional[str] = None) -> dict:
    """Kişisel verileri sil, iş kayıtlarındaki kimlik kopyalarını anonimleştir. Geri alınamaz."""
    if hesap_durumu(target) == SILINDI:
        raise HTTPException(status_code=400, detail="Kullanıcı zaten silinmiş")
    await assert_not_last_admin(db, target)
    uid = target["id"]
    kisa = anon_kisa_id(uid)
    etiket = anon_etiket(uid)

    # 1) Kullanıcıya ait kişisel koleksiyonlar (iş kaydı değil): bildirimler, Ekstralar (çekiliş/kelime)
    sahip_anahtarlari = [x for x in {uid, target.get("username"), (target.get("email") or "").split("@")[0]} if x]
    silinen = {
        "notifications": (await db.notifications.delete_many({"recipient_id": uid})).deleted_count,
        "draws": (await db.draws.delete_many({"user_id": {"$in": sahip_anahtarlari}})).deleted_count,
        "vocabulary": (await db.vocabulary.delete_many({"user_id": {"$in": sahip_anahtarlari}})).deleted_count,
    }

    # 2) İş kayıtlarındaki kimlik kopyaları (yazar adı, e-posta, telefon) → etiket
    degisen = await kimlik_kopyalarini_temizle(db, target)

    # 3) Kullanıcı belgesi: kişisel alanlar silinir, giriş imkânsız hale gelir
    await db.users.update_one({"id": uid}, {
        "$set": {
            "username": etiket,
            "email": f"silinmis-{kisa}@example.com",
            "password": "!" + secrets.token_hex(32),  # hiçbir şifreyle eşleşmez
            "ad": etiket, "soyad": None, "sehir": None, "dogum_tarihi": None, "telefon": None,
            "profil_resmi": None, "verification_code": None, "active_session_token": None,
            "permissions": {}, "email_verified": False,
            "hesap_durumu": SILINDI, "silinme_tarihi": _now().isoformat(),
        },
        "$unset": {"silme_tarihi": "", "silme_talebi": "", "pasif_tarihi": "", "last_login": ""},
    })

    # 4) Önceki denetim kayıtlarında hedefin e-postası tutulmuşsa kaldır
    await db.denetim_kayitlari.update_many({"hedef_id": uid}, {"$set": {"hedef_email": None, "hedef_anon_id": "#" + kisa}})
    await db.denetim_kayitlari.update_many({"yapan_id": uid}, {"$set": {"yapan_email": None}})

    await audit(db, "kullanici_silindi_anonimlestirildi", actor, target, gerekce,
                onceki_durum=hesap_durumu(target), silinen=silinen, anonimlestirilen=degisen)
    logger.info("Kullanıcı anonimleştirildi #%s", kisa)
    return {"silinen": silinen, "anonimlestirilen": degisen}


# ---------------------------------------------------------------- zamanlanmış silme

async def zamani_gelenleri_sil(db) -> int:
    simdi = _now().isoformat()
    n = 0
    async for u in db.users.find({"hesap_durumu": SILINMEK_UZERE, "silme_tarihi": {"$lte": simdi}}, {"_id": 0}):
        try:
            await anonimlestir(db, SISTEM, u, gerekce=f"{BEKLEME_GUN} günlük bekleme süresi doldu")
            n += 1
        except HTTPException as e:
            logger.warning("Planlı silme yapılamadı #%s: %s", anon_kisa_id(u.get("id", "")), e.detail)
    return n


async def zamanlanmis_silme_dongusu(db, aralik_sn: int = 3600) -> None:
    while True:
        try:
            n = await zamani_gelenleri_sil(db)
            if n:
                logger.info("Planlı silme: %d kullanıcı anonimleştirildi", n)
        except Exception:  # döngü düşmesin
            logger.exception("Planlı silme döngüsü hatası")
        await asyncio.sleep(aralik_sn)
