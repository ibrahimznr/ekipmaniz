"""Kişisel veri saklama süreleri ve imha.

Her veri türü için süre (gün) yönetici tarafından girilir. Varsayılan süre BOŞTUR: gerçek süreleri firma avukatı /
KVKK danışmanı belirler. Süresi boş olan tür için hiçbir şey silinmez.

Günlük görev süresi dolan kayıtları siler ya da anonimleştirir; her çalışma (hiçbir şey silinmese de)
`imha_kayitlari` koleksiyonuna bir imha kaydı yazar. İmha kayıtlarında kişisel veri tutulmaz, yalnızca adet.
"""
from __future__ import annotations

import asyncio
import logging
import uuid
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import HTTPException

from services import user_lifecycle as ul

logger = logging.getLogger(__name__)

SURE_YER_TUTUCU = "[Süre avukat / KVKK danışmanı tarafından belirlenecek]"

VARSAYILAN_POLITIKALAR = [
    {"tur": "pasif_kullanici", "ad": "Pasif kullanıcı hesapları", "islem": "anonimlestirme", "uygulanabilir": True,
     "aciklama": "Pasifleştirildiği tarihten itibaren süre dolan hesaplar anonimleştirilir (iş kayıtları korunur)."},
    {"tur": "reddedilen_basvuru", "ad": "Reddedilen kayıt başvuruları", "islem": "silme", "uygulanabilir": True,
     "aciklama": "Reddedilen başvurulardan kalan engel listesi kaydı (e-posta özeti) son ret tarihinden itibaren silinir."},
    {"tur": "oturum_ip", "ad": "Oturum ve IP kayıtları", "islem": "silme", "uygulanabilir": True,
     "aciklama": "Son giriş zamanı, ziyaretçi mesajlarındaki ve KVKK başvurularındaki IP / tarayıcı bilgisi silinir. "
                 "KVKK onay kayıtlarındaki IP ispat amaçlı tutulur ve bu kapsama girmez."},
    {"tur": "aday_cv", "ad": "İK — aday CV'leri", "islem": "silme", "uygulanabilir": False,
     "aciklama": "İK modülü eklendiğinde etkinleşir; şu an işlenecek kayıt yok."},
]


def _now() -> datetime:
    return datetime.now(timezone.utc)


async def varsayilanlari_olustur(db) -> None:
    for p in VARSAYILAN_POLITIKALAR:
        await db.saklama_politikalari.update_one(
            {"tur": p["tur"]},
            {"$setOnInsert": {"sure_gun": None, "updated_at": None, "updated_by": None},
             "$set": {k: v for k, v in p.items() if k != "tur"}},
            upsert=True,
        )


# ---------------------------------------------------------------- işleyiciler (adet döndürür)

async def _pasif_kullanici(db, kesim: str) -> int:
    n = 0
    async for u in db.users.find({"hesap_durumu": ul.PASIF, "pasif_tarihi": {"$lte": kesim}}, {"_id": 0}):
        try:
            await ul.anonimlestir(db, ul.SISTEM, u, gerekce="Saklama süresi doldu")
            n += 1
        except HTTPException as e:  # ör. son admin
            logger.warning("Saklama: hesap anonimleştirilemedi #%s: %s", ul.anon_kisa_id(u["id"]), e.detail)
    return n


async def _reddedilen_basvuru(db, kesim: str) -> int:
    flt = {"$or": [{"last_rejected_at": {"$lte": kesim}},
                   {"last_rejected_at": {"$exists": False}, "first_rejected_at": {"$lte": kesim}}]}
    return (await db.rejected_registrations.delete_many(flt)).deleted_count


async def _oturum_ip(db, kesim: str) -> int:
    n = (await db.users.update_many({"last_login": {"$lte": kesim}}, {"$unset": {"last_login": ""}})).modified_count
    n += (await db.ziyaretci_mesajlari.update_many(
        {"created_at": {"$lte": kesim}, "ip": {"$nin": [None, ""]}}, {"$set": {"ip": None}})).modified_count
    n += (await db.kvkk_basvurulari.update_many(
        {"created_at": {"$lte": kesim}, "$or": [{"ip": {"$nin": [None, ""]}}, {"user_agent": {"$nin": [None, ""]}}]},
        {"$set": {"ip": None, "user_agent": None}})).modified_count
    return n


async def _aday_cv(db, kesim: str) -> int:
    return 0


ISLEYICILER = {"pasif_kullanici": _pasif_kullanici, "reddedilen_basvuru": _reddedilen_basvuru,
               "oturum_ip": _oturum_ip, "aday_cv": _aday_cv}


async def calistir(db, tetikleyen: str = "sistem", yapan: Optional[dict] = None) -> dict:
    """Tüm politikaları uygula ve tek bir imha kaydı yaz."""
    simdi = _now()
    kalemler = []
    async for p in db.saklama_politikalari.find({}, {"_id": 0}).sort("tur", 1):
        kalem = {"tur": p["tur"], "ad": p["ad"], "islem": p["islem"], "sure_gun": p.get("sure_gun"), "adet": 0}
        if not p.get("sure_gun") or not p.get("uygulanabilir"):
            kalem["atlandi"] = "süre belirlenmedi" if not p.get("sure_gun") else "modül yok"
        else:
            kesim = (simdi - timedelta(days=int(p["sure_gun"]))).isoformat()
            kalem["kesim_tarihi"] = kesim
            try:
                kalem["adet"] = await ISLEYICILER[p["tur"]](db, kesim)
            except Exception as e:  # bir tür hata verse de diğerleri çalışsın
                logger.exception("Saklama işleyicisi hatası: %s", p["tur"])
                kalem["hata"] = str(e)[:300]
        kalemler.append(kalem)
    kayit = {
        "id": str(uuid.uuid4()), "tarih": simdi.isoformat(), "tetikleyen": tetikleyen,
        "yapan_id": (yapan or {}).get("id"), "yapan_username": (yapan or {}).get("username"),
        "kalemler": kalemler, "toplam": sum(k["adet"] for k in kalemler),
    }
    await db.imha_kayitlari.insert_one(dict(kayit))
    if kayit["toplam"]:
        logger.info("Saklama/imha: %d kayıt işlendi", kayit["toplam"])
    return kayit


async def gunluk_dongu(db, kontrol_sn: int = 3600) -> None:
    """Saatte bir bakar; son sistem çalışmasından 24 saat geçtiyse çalıştırır (yeniden başlatmalar tekrar tetiklemez)."""
    await asyncio.sleep(60)
    while True:
        try:
            son = await db.imha_kayitlari.find_one({"tetikleyen": "sistem"}, {"tarih": 1}, sort=[("tarih", -1)])
            if not son or son["tarih"] <= (_now() - timedelta(hours=24)).isoformat():
                await calistir(db, "sistem")
        except Exception:
            logger.exception("Saklama döngüsü hatası")
        await asyncio.sleep(kontrol_sn)
