"""
Sync Router — Çevrimdışı-First mimari için toplu senkronizasyon.

POST /api/sync/batch
    body: { "operations": [
        { "op_id": "<client uuid>", "entity": "raporlar",
          "action": "create" | "update" | "delete",
          "data": { ...doc... }, "client_ts": "ISO8601" }
      ] }
    ret:  { "results": [
        { "op_id": ..., "status": "ok" | "conflict" | "error" | "skipped",
          "detail": "...", "server_doc": {optional latest doc} }
      ] }

Conflict resolution:
    - CREATE: id (uuid) çakışıyorsa mevcut kaydı korur, "skipped" döner.
    - UPDATE: server_doc.updated_at > client_ts ise "conflict" (server kazandı).
    - DELETE: soft-delete, is_deleted=true set edilir.

Kullanıcı firma izolasyonu ve admin bypass tüm işlemlerde uygulanır.
"""

import logging
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from database import db
from routers.auth import get_current_user

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/sync", tags=["Sync"])

# İzin verilen entity → mongo collection eşleşmesi (whitelist)
ALLOWED_ENTITIES = {
    "raporlar": "raporlar",
    "metraj": "metraj_cetveli",
    "iskele_bilesenleri": "iskele_bilesenleri",
    "makineler": "makineler",
}


class SyncOperation(BaseModel):
    op_id: str
    entity: str
    action: str  # create | update | delete
    data: Dict[str, Any]
    client_ts: Optional[str] = None


class SyncBatchRequest(BaseModel):
    operations: List[SyncOperation]


def _parse_iso(s: Optional[str]) -> Optional[datetime]:
    if not s:
        return None
    try:
        # ISO with Z or offset
        s2 = s.replace("Z", "+00:00") if isinstance(s, str) else s
        dt = datetime.fromisoformat(s2)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt
    except Exception:
        return None


async def _apply_op(op: SyncOperation, current_user: dict) -> Dict[str, Any]:
    if op.entity not in ALLOWED_ENTITIES:
        return {"op_id": op.op_id, "status": "error", "detail": f"entity '{op.entity}' izinli değil"}

    coll_name = ALLOWED_ENTITIES[op.entity]
    coll = db[coll_name]

    doc_id = op.data.get("id")
    if not doc_id:
        return {"op_id": op.op_id, "status": "error", "detail": "data.id (uuid) zorunlu"}

    # Firma izolasyonu — admin bypass
    is_admin = current_user.get("role") == "admin"
    user_firma = (current_user.get("firma") or "").strip()

    action = (op.action or "").lower()
    now_iso = datetime.now(timezone.utc).isoformat()

    try:
        if action == "create":
            existing = await coll.find_one({"id": doc_id})
            if existing:
                return {"op_id": op.op_id, "status": "skipped", "detail": "aynı id ile kayıt mevcut", "server_doc_id": doc_id}
            # Kullanıcının firmasına zorla — admin değilse
            if not is_admin and user_firma:
                op.data["firma"] = user_firma
            op.data.setdefault("created_at", now_iso)
            op.data["updated_at"] = now_iso
            op.data.setdefault("is_deleted", False)
            await coll.insert_one(op.data)
            return {"op_id": op.op_id, "status": "ok", "detail": "created", "server_doc_id": doc_id}

        elif action == "update":
            existing = await coll.find_one({"id": doc_id})
            if not existing:
                # yoksa create'e düşür
                if not is_admin and user_firma:
                    op.data["firma"] = user_firma
                op.data.setdefault("created_at", now_iso)
                op.data["updated_at"] = now_iso
                op.data.setdefault("is_deleted", False)
                await coll.insert_one(op.data)
                return {"op_id": op.op_id, "status": "ok", "detail": "created (upsert)", "server_doc_id": doc_id}

            # Firma sahipliği kontrol
            if not is_admin and existing.get("firma") and existing["firma"] != user_firma:
                return {"op_id": op.op_id, "status": "error", "detail": "farklı firmaya ait kayıt"}

            # Conflict: server_doc.updated_at > client_ts ise reddet
            server_ts = _parse_iso(existing.get("updated_at"))
            client_ts = _parse_iso(op.client_ts)
            if server_ts and client_ts and server_ts > client_ts:
                return {
                    "op_id": op.op_id,
                    "status": "conflict",
                    "detail": f"sunucudaki kayıt daha yeni ({existing.get('updated_at')})",
                    "server_doc_id": doc_id,
                }

            update_data = {k: v for k, v in op.data.items() if k != "id" and k != "_id"}
            update_data["updated_at"] = now_iso
            await coll.update_one({"id": doc_id}, {"$set": update_data})
            return {"op_id": op.op_id, "status": "ok", "detail": "updated", "server_doc_id": doc_id}

        elif action == "delete":
            existing = await coll.find_one({"id": doc_id})
            if not existing:
                return {"op_id": op.op_id, "status": "skipped", "detail": "kayıt bulunamadı"}
            if not is_admin and existing.get("firma") and existing["firma"] != user_firma:
                return {"op_id": op.op_id, "status": "error", "detail": "farklı firmaya ait kayıt"}
            await coll.update_one(
                {"id": doc_id},
                {"$set": {"is_deleted": True, "deleted_at": now_iso, "deleted_by": current_user.get("username")}},
            )
            return {"op_id": op.op_id, "status": "ok", "detail": "soft-deleted", "server_doc_id": doc_id}

        else:
            return {"op_id": op.op_id, "status": "error", "detail": f"bilinmeyen action: {action}"}
    except Exception as e:
        logger.exception(f"Sync op failed [{op.entity}/{action} {doc_id}]: {e}")
        return {"op_id": op.op_id, "status": "error", "detail": str(e)}


@router.post("/batch")
async def sync_batch(
    payload: SyncBatchRequest,
    current_user: dict = Depends(get_current_user),
):
    """
    Çevrimdışı biriken op'ları sunucuya push eder.
    Sırayla işler, hepsinin sonucunu döner (op_id ile eşleştirilebilir).
    Bir op'un başarısızlığı diğerlerini bloklamaz.
    """
    if not payload.operations:
        return {"results": []}
    if len(payload.operations) > 500:
        raise HTTPException(status_code=413, detail="Tek batch'te en fazla 500 op olabilir")

    results = []
    for op in payload.operations:
        r = await _apply_op(op, current_user)
        results.append(r)

    ok = sum(1 for r in results if r["status"] == "ok")
    conflict = sum(1 for r in results if r["status"] == "conflict")
    return {"results": results, "summary": {"total": len(results), "ok": ok, "conflict": conflict}}


@router.get("/ping")
async def sync_ping(current_user: dict = Depends(get_current_user)):
    """Bağlantı testi — SyncEngine online kontrolü için hafif endpoint."""
    return {"ok": True, "server_time": datetime.now(timezone.utc).isoformat(), "user": current_user.get("username")}
