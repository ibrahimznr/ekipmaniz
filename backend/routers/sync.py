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
from pydantic import BaseModel

from database import db
from routers.auth import get_current_user
from services.permissions import require_permission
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
    "metraj":            {"coll": "metraj_cetveli",    "view": "metraj_view",  "create": "metraj_create"},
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


class SyncBatchRequest(BaseModel):
    operations: List[SyncOperation]


def _strip_offline_fields(data: Dict[str, Any]) -> None:
    """OFFLINE- ile başlayan sunucu-üretimli alanları sil."""
    for key in ("rapor_no", "bileşen_no", "bilesen_no", "makine_no", "iskele_no"):
        v = data.get(key)
        if isinstance(v, str) and v.startswith("OFFLINE-"):
            data.pop(key, None)


def _firma_of(user: dict) -> str:
    return (user.get("firma") or user.get("firma_adi") or "").strip()


async def _apply_generic(entity: str, op: SyncOperation, user: dict) -> Dict[str, Any]:
    """Raporlar dışı entity'ler için generic create/update/delete."""
    meta = ENTITY_PERMS[entity]
    coll = db[meta["coll"]]
    action = (op.action or "").lower()
    doc_id = op.data.get("id")
    if not doc_id:
        return {"op_id": op.op_id, "status": "invalid", "detail": "data.id (uuid) zorunlu"}

    is_admin = user.get("role") == "admin"
    firma = _firma_of(user)
    now_iso = datetime.now(timezone.utc).isoformat()

    try:
        require_permission(user, meta["create"])
    except HTTPException:
        return {"op_id": op.op_id, "status": "forbidden", "detail": "yetki yok"}

    _strip_offline_fields(op.data)

    try:
        if action == "create":
            existing = await coll.find_one({"id": doc_id})
            if existing:
                existing.pop("_id", None)
                return {"op_id": op.op_id, "status": "skipped", "detail": "id mevcut", "server_doc": existing}
            if not is_admin and firma:
                op.data["firma"] = firma
                op.data.setdefault("firma_adi", firma)
            op.data.setdefault("created_at", now_iso)
            op.data["updated_at"] = now_iso
            op.data.setdefault("is_deleted", False)
            await coll.insert_one(op.data)
            doc = await coll.find_one({"id": doc_id})
            if doc: doc.pop("_id", None)
            return {"op_id": op.op_id, "status": "ok", "detail": "created", "server_doc": doc}

        if action == "update":
            existing = await coll.find_one({"id": doc_id})
            if not existing:
                return {"op_id": op.op_id, "status": "invalid", "detail": "kayıt bulunamadı"}
            efirma = existing.get("firma") or existing.get("firma_adi")
            if not is_admin and efirma and efirma != firma:
                return {"op_id": op.op_id, "status": "forbidden", "detail": "farklı firmaya ait kayıt"}
            if not op.force and op.base_updated_at:
                if existing.get("updated_at") and str(existing["updated_at"]) != op.base_updated_at:
                    existing.pop("_id", None)
                    return {"op_id": op.op_id, "status": "conflict",
                            "detail": "sunucudaki updated_at farklı", "server_doc": existing}
            upd = {k: v for k, v in op.data.items() if k not in ("id", "_id")}
            upd["updated_at"] = now_iso
            await coll.update_one({"id": doc_id}, {"$set": upd})
            doc = await coll.find_one({"id": doc_id})
            if doc: doc.pop("_id", None)
            return {"op_id": op.op_id, "status": "ok", "detail": "updated", "server_doc": doc}

        if action == "delete":
            existing = await coll.find_one({"id": doc_id})
            if not existing:
                return {"op_id": op.op_id, "status": "skipped", "detail": "kayıt yok"}
            efirma = existing.get("firma") or existing.get("firma_adi")
            if not is_admin and efirma and efirma != firma:
                return {"op_id": op.op_id, "status": "forbidden", "detail": "farklı firmaya ait kayıt"}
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


async def _apply_op(op: SyncOperation, user: dict) -> Dict[str, Any]:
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
        # İdempotency: aynı (op_id, user_id) daha önce işlendiyse saklı sonucu döndür
        prev = await db.sync_ops.find_one({"op_id": op.op_id, "user_id": user_id})
        if prev and prev.get("result"):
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
