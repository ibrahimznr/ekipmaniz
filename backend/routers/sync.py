# Sync Router — Çevrimdışı-first senkronizasyon.
# - İdempotency: sync_ops koleksiyonunda (op_id, user_id) ikilisiyle sonuç saklanır.
# - Create'te istemci id korunur, OFFLINE- rapor_no strip, rapor_no sunucuda üretilir.
# - Update: base_updated_at karşılaştırması (client_ts kullanılmaz).
# - force=true → conflict atlanır, permission atlanmaz.
# - status: ok | skipped | conflict | forbidden | invalid | error (+ server_doc)
import logging
from datetime import datetime, timezone, timedelta
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ValidationError

from database import db
from routers.auth import get_current_user
from services.permissions import apply_firma_scope, apply_proje_scope, require_permission, require_write_firma
from services.cakisma import cakisma_var
from services.rapor_service import (
    create_rapor_from_dict,
    update_rapor_from_dict,
    soft_delete_rapor,
    ServiceError,
)

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/sync", tags=["Sync"])

# entity → (collection, view_perm, create_perm)
ENTITY_PERMS: Dict[str, Dict[str, str]] = {
    "raporlar":          {"coll": "raporlar",          "view": "rapor_view",   "create": "rapor_create"},
    "makineler":         {"coll": "makineler",         "view": "rapor_view",   "create": "rapor_create"},
    "iskele_bilesenleri":{"coll": "iskele_bilesenleri","view": "iskele_view",  "create": "iskele_create"},
    "cephe_iskeleleri":  {"coll": "cephe_iskeleleri",  "view": "cephe_view",   "create": "cephe_create"},
    "metraj":            {"coll": "metraj_cetvelleri", "view": "metraj_view",  "create": "metraj_create"},
    "gdraft":            {"coll": "gdraft",            "view": "gdraft_view",  "create": "gdraft_create"},
}


class SyncOperation(BaseModel):
    op_id: str
    entity: str
    action: str
    data: Dict[str, Any]
    base_updated_at: Optional[str] = None  # update çakışma kontrolü
    force: bool = False
    client_ts: Optional[str] = None  # backward-compat; artık kullanılmıyor
    # İşlemi çevrimdışıyken kuyruğa alan kullanıcı. Verilmişse oturumdaki kullanıcıyla aynı olmalı:
    # aynı cihazda başka kullanıcının kuyruğu bu oturumla uygulanmaz.
    owner_user_id: Optional[str] = None


class SyncBatchRequest(BaseModel):
    operations: List[SyncOperation]


def _strip_offline_fields(data: Dict[str, Any]) -> None:
    """OFFLINE- ile başlayan sunucu-üretimli alanları sil."""
    for key in ("rapor_no", "bileşen_no", "bilesen_no", "makine_no", "iskele_no"):
        v = data.get(key)
        if isinstance(v, str) and v.startswith("OFFLINE-"):
            data.pop(key, None)


# entity → firma alanı (None: kendi firma alanı yok, proje üzerinden scope'lanır)
ENTITY_FIRMA_FIELD: Dict[str, Optional[str]] = {
    "makineler": "firma",
    "iskele_bilesenleri": "firma_adi",
    "cephe_iskeleleri": None,
    "metraj": "firma_adi",
    "gdraft": "firma_adi",
}


async def _scoped(entity: str, flt: Dict[str, Any], user: dict) -> Dict[str, Any]:
    field = ENTITY_FIRMA_FIELD.get(entity)
    if field:
        return apply_firma_scope(flt, user, field)
    return await apply_proje_scope(flt, user)


async def _apply_generic(entity: str, op: SyncOperation, user: dict) -> Dict[str, Any]:
    """Raporlar dışı entity'ler için generic create/update/delete."""
    meta = ENTITY_PERMS[entity]
    coll = db[meta["coll"]]
    action = (op.action or "").lower()
    doc_id = op.data.get("id")
    if not doc_id:
        return {"op_id": op.op_id, "status": "invalid", "detail": "data.id (uuid) zorunlu"}

    field = ENTITY_FIRMA_FIELD.get(entity)
    now_iso = datetime.now(timezone.utc).isoformat()

    try:
        require_permission(user, meta["create"])
        require_write_firma(user)  # firmasız non-admin hiçbir şey yazamaz
    except HTTPException as e:
        return {"op_id": op.op_id, "status": "forbidden", "detail": e.detail or "yetki yok"}

    async def _check_proje(proje_id) -> bool:
        if not proje_id:
            return True
        return bool(await db.projeler.find_one(apply_firma_scope({"id": proje_id}, user), {"_id": 1}))

    _strip_offline_fields(op.data)

    try:
        if action == "create":
            if await coll.find_one({"id": doc_id}, {"_id": 1}):
                existing = await coll.find_one(await _scoped(entity, {"id": doc_id}, user))
                if not existing:  # başka firmanın kaydı: içeriği döndürme
                    return {"op_id": op.op_id, "status": "forbidden", "detail": "id başka bir kayıtta kullanılıyor"}
                existing.pop("_id", None)
                return {"op_id": op.op_id, "status": "skipped", "detail": "id mevcut", "server_doc": existing}
            if not await _check_proje(op.data.get("proje_id")):
                return {"op_id": op.op_id, "status": "forbidden", "detail": "proje bulunamadı"}
            if field:
                op.data[field] = require_write_firma(user, op.data.get(field))
            elif not op.data.get("proje_id") and user.get("role") != "admin":
                return {"op_id": op.op_id, "status": "invalid", "detail": "proje_id zorunlu"}
            op.data.setdefault("created_at", now_iso)
            op.data["updated_at"] = now_iso
            op.data.setdefault("is_deleted", False)
            await coll.insert_one(op.data)
            doc = await coll.find_one({"id": doc_id})
            if doc: doc.pop("_id", None)
            return {"op_id": op.op_id, "status": "ok", "detail": "created", "server_doc": doc}

        if action == "update":
            existing = await coll.find_one(await _scoped(entity, {"id": doc_id}, user))
            if not existing:
                return {"op_id": op.op_id, "status": "invalid", "detail": "kayıt bulunamadı"}
            if not op.force and op.base_updated_at:
                if cakisma_var(existing, op.base_updated_at):
                    existing.pop("_id", None)
                    return {"op_id": op.op_id, "status": "conflict",
                            "detail": "sunucudaki updated_at farklı", "server_doc": existing}
            upd = {k: v for k, v in op.data.items() if k not in ("id", "_id")}
            # Başka firmaya / başka firmanın projesine taşınamaz
            if field and field in upd:
                upd[field] = require_write_firma(user, upd[field])
            if upd.get("proje_id") and upd["proje_id"] != existing.get("proje_id"):
                if not await _check_proje(upd["proje_id"]):
                    return {"op_id": op.op_id, "status": "forbidden", "detail": "proje bulunamadı"}
            upd["updated_at"] = now_iso
            await coll.update_one({"id": doc_id}, {"$set": upd})
            doc = await coll.find_one({"id": doc_id})
            if doc: doc.pop("_id", None)
            return {"op_id": op.op_id, "status": "ok", "detail": "updated", "server_doc": doc}

        if action == "delete":
            existing = await coll.find_one(await _scoped(entity, {"id": doc_id}, user))
            if not existing:
                return {"op_id": op.op_id, "status": "skipped", "detail": "kayıt yok"}
            await coll.update_one({"id": doc_id}, {"$set": {
                "is_deleted": True, "deleted_at": now_iso,
                "deleted_by": user.get("username") or user.get("id"),
            }})
            doc = await coll.find_one({"id": doc_id})
            if doc: doc.pop("_id", None)
            return {"op_id": op.op_id, "status": "ok", "detail": "soft-deleted", "server_doc": doc}

        return {"op_id": op.op_id, "status": "invalid", "detail": f"bilinmeyen action: {action}"}
    except Exception as e:
        logger.exception("Generic sync op failed")
        return {"op_id": op.op_id, "status": "error", "detail": str(e)}


async def _apply_rapor(op: SyncOperation, user: dict) -> Dict[str, Any]:
    """Rapor create/update/delete → rapor_service'e delege."""
    action = (op.action or "").lower()
    _strip_offline_fields(op.data)
    try:
        if action == "create":
            doc = await create_rapor_from_dict(op.data, user)
            return {"op_id": op.op_id, "status": "ok", "detail": "created", "server_doc": doc}
        if action == "update":
            doc = await update_rapor_from_dict(
                op.data.get("id"), op.data, user,
                base_updated_at=op.base_updated_at, force=op.force,
            )
            return {"op_id": op.op_id, "status": "ok", "detail": "updated", "server_doc": doc}
        if action == "delete":
            doc = await soft_delete_rapor(op.data.get("id"), user)
            return {"op_id": op.op_id, "status": "ok", "detail": "soft-deleted", "server_doc": doc}
        return {"op_id": op.op_id, "status": "invalid", "detail": f"bilinmeyen action: {action}"}
    except ServiceError as e:
        return {"op_id": op.op_id, "status": e.code, "detail": e.detail, "server_doc": e.server_doc}
    except Exception as e:
        logger.exception("Rapor sync op failed")
        return {"op_id": op.op_id, "status": "error", "detail": str(e)}


# Mekanik Tesisat: kuyruktaki işlem, REST ucunun kendi fonksiyonuyla uygulanır (aynı doğrulama,
# yetki ve firma kontrolü). Ayrı bir yazma yolu yoktur.
MEK_ENTITIES = {"mek_imalat_kayit", "mek_ncr", "mek_test_kayit"}
# Metraj listeleri (REST uçlarıyla aynı fonksiyonlar): kalem ekleme, düzeltme, düzeltmeyi geri alma.
# Eski cetvel işlemleri (metraj_satirlar / metraj) cetveller taşındığı için reddedilir.
METRAJ_ENTITIES = {"metraj_kalemler", "metraj_duzeltme", "metraj_geri_al"}
REST_ENTITIES = MEK_ENTITIES | METRAJ_ENTITIES | {"metraj_satirlar"}


def _http_to_status(e: HTTPException) -> str:
    if e.status_code in (401, 403):
        return "forbidden"
    # Yalnızca çakışma kontrolünün 409'u (code=CONFLICT) "çakışma"dır; diğer 409'lar (ör. istemci
    # kimliği başka kayıtta) "Benimkini kullan" ile de çözülemez → geçersiz.
    if e.status_code == 409 and isinstance(e.detail, dict) and e.detail.get("code") == "CONFLICT":
        return "conflict"
    return "invalid"


def _http_sonuc(op: SyncOperation, e: HTTPException) -> Dict[str, Any]:
    """REST ucunun HTTPException'ını sync sonucuna çevir; 409'da sunucudaki güncel kayıt da döner."""
    sonuc = {"op_id": op.op_id, "status": _http_to_status(e), "detail": e.detail}
    if isinstance(e.detail, dict):
        sonuc["detail"] = e.detail.get("message") or e.detail.get("code") or "hata"
        if e.detail.get("server_doc") is not None:
            sonuc["server_doc"] = e.detail["server_doc"]
    return sonuc


async def _apply_mek(op: SyncOperation, user: dict) -> Dict[str, Any]:
    from models.mek_imalat import MekImalatUpsert
    from models.mek_ncr_test import NcrCreate, NcrUpdate, TestKayitCreate, TestKayitUpdate
    from routers import mek_imalat, mek_ncr_test

    action = (op.action or "").lower()
    data = dict(op.data or {})
    # Çakışma kontrolü: kaydın okunduğu andaki updated_at; "Benimkini kullan" (force) ise atlanır
    base = None if op.force else op.base_updated_at
    try:
        if op.entity == "metraj_satirlar":
            from routers.metraj import TASINDI_MESAJI
            return {"op_id": op.op_id, "status": "invalid", "detail": TASINDI_MESAJI}
        if op.entity in METRAJ_ENTITIES:
            return await _apply_metraj(op, user, data, base)
        if op.entity == "mek_imalat_kayit" and action in ("create", "update", "upsert"):
            data.pop("id", None)  # upsert anahtarı proje/blok/kat/daire/iş kalemi
            doc = await mek_imalat.upsert_kayit(MekImalatUpsert(**data), user, base_updated_at=base)
            return {"op_id": op.op_id, "status": "ok", "detail": "upserted", "server_doc": doc}
        if op.entity == "mek_ncr" and action == "create":
            doc = await mek_ncr_test.create_ncr(NcrCreate(**data), user)
            return {"op_id": op.op_id, "status": "ok", "detail": "created", "server_doc": doc}
        if op.entity == "mek_ncr" and action == "update":
            ncr_id = data.pop("id", None)
            if not ncr_id:
                return {"op_id": op.op_id, "status": "invalid", "detail": "data.id zorunlu"}
            alanlar = set(NcrUpdate.model_fields)
            doc = await mek_ncr_test.update_ncr(
                ncr_id, NcrUpdate(**{k: v for k, v in data.items() if k in alanlar}), user, base_updated_at=base)
            return {"op_id": op.op_id, "status": "ok", "detail": "updated", "server_doc": doc}
        if op.entity == "mek_test_kayit" and action == "create":
            doc = await mek_ncr_test.create_test_kayit(TestKayitCreate(**data), user)
            return {"op_id": op.op_id, "status": "ok", "detail": "created", "server_doc": doc}
        if op.entity == "mek_test_kayit" and action == "update":
            tid = data.pop("id", None)
            if not tid:
                return {"op_id": op.op_id, "status": "invalid", "detail": "data.id zorunlu"}
            alanlar = set(TestKayitUpdate.model_fields)
            doc = await mek_ncr_test.update_test_kayit(
                tid, TestKayitUpdate(**{k: v for k, v in data.items() if k in alanlar}), user, base_updated_at=base)
            return {"op_id": op.op_id, "status": "ok", "detail": "updated", "server_doc": doc}
        return {"op_id": op.op_id, "status": "invalid", "detail": f"desteklenmeyen işlem: {op.entity}/{action}"}
    except HTTPException as e:
        return _http_sonuc(op, e)
    except ValidationError as e:
        return {"op_id": op.op_id, "status": "invalid", "detail": str(e)[:500]}
    except Exception as e:
        logger.exception("Mek sync op failed")
        return {"op_id": op.op_id, "status": "error", "detail": str(e)}


async def _apply_metraj(op: SyncOperation, user: dict, data: Dict[str, Any], base: Optional[str]) -> Dict[str, Any]:
    """Metraj listesi işlemleri. Hata/çakışma `_apply_mek` içindeki ortak yakalayıcıya bırakılır."""
    from routers import metraj_liste as ml
    action = (op.action or "").lower()
    if op.entity == "metraj_kalemler" and action == "create":
        liste_id = data.get("liste_id")
        if not liste_id:
            return {"op_id": op.op_id, "status": "invalid", "detail": "liste_id zorunlu"}
        sonuc = await ml.kalemleri_ekle(liste_id, ml.KalemlerGirdi(**data), user)
        return {"op_id": op.op_id, "status": "ok", "detail": f"{len(sonuc['eklenen'])} kalem eklendi"}
    if op.entity in ("metraj_duzeltme", "metraj_geri_al") and action in ("create", "update"):
        kalem_id = data.get("kalem_id")
        if not kalem_id:
            return {"op_id": op.op_id, "status": "invalid", "detail": "kalem_id zorunlu"}
        if op.entity == "metraj_duzeltme":
            sonuc = await ml.duzelt(kalem_id, ml.DuzeltGirdi(**data), user, base_updated_at=base)
        else:
            sonuc = await ml.geri_al(kalem_id, ml.GeriAlGirdi(**data), user, base_updated_at=base)
        return {"op_id": op.op_id, "status": "ok", "detail": "uygulandı", "server_doc": sonuc["kalem"]}
    return {"op_id": op.op_id, "status": "invalid", "detail": f"desteklenmeyen işlem: {op.entity}/{action}"}


async def _apply_op(op: SyncOperation, user: dict) -> Dict[str, Any]:
    if op.entity == "metraj":
        from routers.metraj import TASINDI_MESAJI
        return {"op_id": op.op_id, "status": "invalid", "detail": TASINDI_MESAJI}
    if op.entity in REST_ENTITIES:
        return await _apply_mek(op, user)
    if op.entity not in ENTITY_PERMS:
        return {"op_id": op.op_id, "status": "invalid", "detail": f"entity '{op.entity}' izinli değil"}
    if op.entity == "raporlar":
        return await _apply_rapor(op, user)
    return await _apply_generic(op.entity, op, user)


@router.post("/batch")
async def sync_batch(payload: SyncBatchRequest, current_user: dict = Depends(get_current_user)):
    if not payload.operations:
        return {"results": []}
    if len(payload.operations) > 500:
        raise HTTPException(status_code=413, detail="Tek batch'te en fazla 500 op olabilir")

    user_id = current_user.get("id") or current_user.get("username")
    results: List[Dict[str, Any]] = []
    for op in payload.operations:
        if op.owner_user_id and str(op.owner_user_id) != str(current_user.get("id") or ""):
            results.append({"op_id": op.op_id, "status": "forbidden",
                            "detail": "İşlem başka bir kullanıcıya ait; bu oturumla gönderilemez"})
            continue
        # İdempotency: aynı (op_id, user_id) daha önce UYGULANDIYSA saklı sonucu döndür. Uygulanmamış
        # sonuçlar (çakışma, yetki, geçersiz) tekrar denenir: ör. kullanıcı çakışmada "Benimkini kullan"
        # dediğinde aynı op force=true ile yeniden gelir ve bu kez yazılmalıdır.
        prev = await db.sync_ops.find_one({"op_id": op.op_id, "user_id": user_id})
        if prev and (prev.get("result") or {}).get("status") == "ok":
            r = prev["result"]
            r["op_id"] = op.op_id
            r["replayed"] = True
            results.append(r)
            continue
        r = await _apply_op(op, current_user)
        try:
            await db.sync_ops.update_one(
                {"op_id": op.op_id, "user_id": user_id},
                {"$set": {
                    "op_id": op.op_id, "user_id": user_id, "entity": op.entity, "action": op.action,
                    "result": r, "updated_at": datetime.now(timezone.utc).isoformat(),
                    "ttl_at": datetime.now(timezone.utc) + timedelta(days=30),
                }},
                upsert=True,
            )
        except Exception as e:
            logger.warning("sync_ops persist failed: %s", e)
        results.append(r)

    ok = sum(1 for r in results if r["status"] == "ok")
    conflict = sum(1 for r in results if r["status"] == "conflict")
    forbidden = sum(1 for r in results if r["status"] == "forbidden")
    return {"results": results, "summary": {"total": len(results), "ok": ok, "conflict": conflict, "forbidden": forbidden}}


@router.get("/ping")
async def sync_ping(current_user: dict = Depends(get_current_user)):
    return {"ok": True, "server_time": datetime.now(timezone.utc).isoformat(), "user": current_user.get("username")}
