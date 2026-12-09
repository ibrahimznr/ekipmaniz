"""
Kullanıcı rolleri (admin tarafından yönetilir) — koleksiyon: db.roller

Bir rol = ad + açıklama + izin seçenekleri (her modül için görüntüleyebilir / yazabilir).
- Platform Yöneticisi (iç kod `admin`) bu koleksiyonda DEĞİLDİR; sabittir, düzenlenemez/silinemez.
- İç rol kodları değişmez: rolde en az bir "yazabilir" (`*_create`) izni varsa kullanıcının `role`
  alanı `inspector`, yoksa `viewer` olur. Böylece `role in ["admin", "inspector"]` gibi eski
  kontroller "yazabilir" anlamıyla çalışmaya devam eder.
- Rol kullanıcıya atanınca rolün izinleri kullanıcının `permissions` alanına kopyalanır; rol
  düzenlenince o roldeki tüm kullanıcılara yeniden uygulanır (kullanıcı bazlı ince ayar, bir
  sonraki rol düzenlemesine kadar geçerlidir).
- Kullanıcı belgesinde `rol_id` tutulur. Eski kayıtlar başlangıçta `rol_id = role` (inspector/viewer)
  ile eşlenir; bu iki sistem rolü aynı id ile oluşturulur.
"""
from datetime import datetime, timezone
import uuid

from fastapi import HTTPException

from services.permissions import PERMISSION_KEYS, default_permissions

ADMIN_ROL_ADI = "Platform Yöneticisi"


def _simdi() -> str:
    return datetime.now(timezone.utc).isoformat()


def temiz_izinler(izinler: dict | None) -> dict:
    """Yalnız bilinen anahtarlar; yazabilir açıksa görüntüleyebilir de açılır."""
    gelen = izinler or {}
    out = {k: bool(gelen.get(k, False)) for k in PERMISSION_KEYS}
    for k in PERMISSION_KEYS:
        if k.endswith("_create") and out[k]:
            out[k[: -len("_create")] + "_view"] = True
    return out


def ic_kod(izinler: dict) -> str:
    """İç rol kodu (değiştirilmez): yazma izni varsa inspector, yoksa viewer."""
    return "inspector" if any(v for k, v in (izinler or {}).items() if k.endswith("_create")) else "viewer"


def _sistem_rolleri():
    yazabilir = {k: True for k in PERMISSION_KEYS}
    return [
        {"id": "inspector", "ad": "Müfettiş", "aciklama": "Tüm modülleri görüntüleyebilir ve kayıt ekleyebilir",
         "permissions": yazabilir, "varsayilan": False},
        {"id": "viewer", "ad": "Görüntüleyici", "aciklama": "Kayıtları yalnızca görüntüleyebilir",
         "permissions": default_permissions(), "varsayilan": True},
    ]


async def varsayilanlari_olustur(db):
    """Başlangıç: iki sistem rolünü (yoksa) oluşturur, rol_id'si olmayan kullanıcıları eşler.
    Mevcut kullanıcıların izinlerine DOKUNMAZ."""
    await db.roller.create_index("id", unique=True)
    for r in _sistem_rolleri():
        await db.roller.update_one(
            {"id": r["id"]},
            {"$setOnInsert": {**r, "created_at": _simdi(), "updated_at": _simdi()}},
            upsert=True,
        )
    # Varsayılan rol hiç yoksa (silinmiş vb.) görüntüleyiciyi ya da ilk rolü varsayılan yap
    if not await db.roller.find_one({"varsayilan": True}):
        ilk = await db.roller.find_one({"id": "viewer"}) or await db.roller.find_one({})
        if ilk:
            await db.roller.update_one({"id": ilk["id"]}, {"$set": {"varsayilan": True}})
    for kod in ("inspector", "viewer"):
        if await db.roller.find_one({"id": kod}, {"_id": 1}):
            await db.users.update_many(
                {"role": kod, "$or": [{"rol_id": {"$exists": False}}, {"rol_id": None}]},
                {"$set": {"rol_id": kod}},
            )


async def rol_getir(db, rol_id: str) -> dict:
    rol = await db.roller.find_one({"id": rol_id}, {"_id": 0})
    if not rol:
        raise HTTPException(status_code=400, detail="Geçersiz rol")
    return rol


async def varsayilan_rol(db) -> dict | None:
    return await db.roller.find_one({"varsayilan": True}, {"_id": 0})


def kullanici_rol_alanlari(rol: dict) -> dict:
    """Kullanıcı belgesine yazılacak rol alanları."""
    izinler = temiz_izinler(rol.get("permissions"))
    return {"rol_id": rol["id"], "role": ic_kod(izinler), "permissions": izinler}


async def rol_adlari(db) -> dict:
    return {r["id"]: r["ad"] async for r in db.roller.find({}, {"_id": 0, "id": 1, "ad": 1})}


def rol_adi(user: dict, adlar: dict) -> str:
    if user.get("role") == "admin":
        return ADMIN_ROL_ADI
    rid = user.get("rol_id") or user.get("role")
    return adlar.get(rid) or {"inspector": "Müfettiş", "viewer": "Görüntüleyici"}.get(user.get("role"), "")


def yeni_rol_id() -> str:
    return str(uuid.uuid4())
