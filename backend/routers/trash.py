"""
Trash / Soft Delete modülü — Silinen kayıtları geri dönüşüm kutusunda toplar.
Desteklenen türler: rapor, makine, iskele (iskele bileşeni), cephe (cephe iskelesi), mesaj.
"""
from fastapi import APIRouter, HTTPException, Depends
from datetime import datetime, timezone, timedelta
from typing import Optional
from pathlib import Path

from routers.auth import get_current_user
from database import db

router = APIRouter(prefix="/admin/trash", tags=["Geri Dönüşüm Kutusu"])

# Soft-delete filtresi — bunu tüm aktif liste sorgularında kullanacağız
NOT_DELETED = {"is_deleted": {"$ne": True}}


def _require_admin(current_user: dict):
    if current_user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Bu işlem yalnızca admin yetkisi gerektirir")


# Öge türü → koleksiyon + gösterim etiketi + ad/kod alanları
ITEM_TYPES: dict[str, dict] = {
    "rapor": {
        "collection": "raporlar",
        "label": "Rapor",
        "name_fields": ["ekipman_adi"],
        "code_field": "rapor_no",
    },
    "makine": {
        "collection": "makineler",
        "label": "Makine",
        "name_fields": ["makine_turu", "aciklama"],
        "code_field": "plaka_seri_no",
    },
    "iskele": {
        "collection": "iskele_bilesenleri",
        "label": "İskele Bileşeni",
        "name_fields": ["bileşen_adi", "bilesen_adi"],
        "code_field": "malzeme_kodu",
    },
    "cephe": {
        "collection": "cephe_iskeleleri",
        "label": "Cephe İskelesi",
        "name_fields": ["proje_adi", "blok_yapi_adi"],
        "code_field": "lokasyon",
    },
    "mesaj": {
        "collection": "ziyaretci_mesajlari",
        "label": "Ziyaretçi Mesajı",
        "name_fields": ["ad_soyad"],
        "code_field": "email",
    },
}

# Otomatik kalıcı silme eşiği
AUTO_PURGE_DAYS = 30


def _get_type_meta(item_type: str) -> dict:
    meta = ITEM_TYPES.get(item_type)
    if not meta:
        raise HTTPException(status_code=400, detail=f"Geçersiz öge türü: {item_type}")
    return meta


def _label_for(item_type: str, doc: dict) -> str:
    meta = ITEM_TYPES[item_type]
    parts = []
    for f in meta["name_fields"]:
        v = doc.get(f)
        if v:
            parts.append(str(v))
    return " - ".join(parts) if parts else "(başlıksız)"


def _code_for(item_type: str, doc: dict) -> str:
    meta = ITEM_TYPES[item_type]
    return str(doc.get(meta["code_field"]) or "")


def _serialize(item_type: str, doc: dict) -> dict:
    return {
        "id": doc.get("id"),
        "item_type": item_type,
        "type_label": ITEM_TYPES[item_type]["label"],
        "name": _label_for(item_type, doc),
        "code": _code_for(item_type, doc),
        "deleted_at": doc.get("deleted_at"),
        "deleted_by": doc.get("deleted_by"),
        "deleted_by_username": doc.get("deleted_by_username") or "Bilinmiyor",
        "created_at": doc.get("created_at"),
    }


async def soft_delete_document(
    collection_name: str,
    query: dict,
    current_user: dict,
) -> int:
    """Verilen sorguya uyan tüm belgeleri soft-delete işaretler. Etkilenen sayıyı döner."""
    now_iso = datetime.now(timezone.utc).isoformat()
    patch = {
        "is_deleted": True,
        "deleted_at": now_iso,
        "deleted_by": current_user.get("id"),
        "deleted_by_username": current_user.get("username") or current_user.get("email") or "Bilinmiyor",
    }
    # Sadece henüz silinmemişleri hedefle (idempotent)
    q = {**query, "is_deleted": {"$ne": True}}
    result = await db[collection_name].update_many(q, {"$set": patch})
    return result.modified_count


# ─────────────────────────── ENDPOINTS ────────────────────────────

@router.get("")
async def list_trash(
    item_type: Optional[str] = None,
    current_user: dict = Depends(get_current_user),
):
    """
    Geri dönüşüm kutusundaki tüm silinmiş ögeleri getirir.
    Query param `item_type` verilirse (rapor/makine/iskele/cephe/mesaj) sadece o tür.
    """
    _require_admin(current_user)

    types_to_query = [item_type] if item_type else list(ITEM_TYPES.keys())
    all_items: list[dict] = []
    for t in types_to_query:
        meta = _get_type_meta(t)
        docs = await db[meta["collection"]].find(
            {"is_deleted": True}, {"_id": 0}
        ).sort("deleted_at", -1).to_list(1000)
        for d in docs:
            all_items.append(_serialize(t, d))

    all_items.sort(key=lambda x: x.get("deleted_at") or "", reverse=True)
    return {
        "items": all_items,
        "count": len(all_items),
        "auto_purge_days": AUTO_PURGE_DAYS,
    }


@router.get("/count")
async def trash_count(current_user: dict = Depends(get_current_user)):
    """Tüm türler için silinmiş öge sayısı."""
    _require_admin(current_user)
    counts = {}
    total = 0
    for t, meta in ITEM_TYPES.items():
        c = await db[meta["collection"]].count_documents({"is_deleted": True})
        counts[t] = c
        total += c
    return {"total": total, "by_type": counts}


@router.post("/restore/{item_type}/{item_id}")
async def restore_item(
    item_type: str,
    item_id: str,
    current_user: dict = Depends(get_current_user),
):
    """Silinmiş bir ögeyi geri yükler (is_deleted=False)."""
    _require_admin(current_user)
    meta = _get_type_meta(item_type)

    result = await db[meta["collection"]].update_one(
        {"id": item_id, "is_deleted": True},
        {"$unset": {"is_deleted": "", "deleted_at": "", "deleted_by": "", "deleted_by_username": ""}},
    )
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Silinmiş öge bulunamadı")

    return {"ok": True, "message": f"{meta['label']} geri yüklendi"}


async def _hard_delete_one(item_type: str, item_id: str) -> bool:
    """Ögeyi ve varsa bağlı medya dosyalarını fiziksel olarak siler."""
    meta = ITEM_TYPES[item_type]
    coll = db[meta["collection"]]

    # Rapor için bağlı medya dosyalarını da temizle
    if item_type == "rapor":
        dosyalar = await db.medya_dosyalari.find(
            {"rapor_id": item_id}, {"_id": 0}
        ).to_list(500)
        for dosya in dosyalar:
            try:
                p = Path(dosya.get("dosya_yolu", ""))
                if p.exists():
                    p.unlink()
            except Exception:
                pass
        await db.medya_dosyalari.delete_many({"rapor_id": item_id})

    # Mesaj için notification cascade
    if item_type == "mesaj":
        await db.notifications.delete_many(
            {"type": "visitor_message", "meta.mesaj_id": item_id}
        )

    result = await coll.delete_one({"id": item_id})
    return result.deleted_count > 0


@router.delete("/permanent/{item_type}/{item_id}")
async def permanent_delete(
    item_type: str,
    item_id: str,
    current_user: dict = Depends(get_current_user),
):
    """Ögeyi veritabanından tamamen siler (geri alınamaz)."""
    _require_admin(current_user)
    meta = _get_type_meta(item_type)

    # Yalnızca zaten soft-delete durumdaki ögeler kalıcı silinebilir
    existing = await db[meta["collection"]].find_one({"id": item_id}, {"_id": 0, "is_deleted": 1})
    if not existing:
        raise HTTPException(status_code=404, detail="Öge bulunamadı")
    if not existing.get("is_deleted"):
        raise HTTPException(
            status_code=400,
            detail="Kalıcı silmeden önce öge geri dönüşüm kutusuna taşınmalı",
        )

    ok = await _hard_delete_one(item_type, item_id)
    if not ok:
        raise HTTPException(status_code=404, detail="Öge silinemedi")
    return {"ok": True, "message": f"{meta['label']} kalıcı olarak silindi"}


@router.delete("/empty")
async def empty_trash(
    item_type: Optional[str] = None,
    current_user: dict = Depends(get_current_user),
):
    """
    Çöp kutusundaki tüm ögeleri kalıcı olarak siler.
    Query param `item_type` verilirse sadece o türü boşaltır.
    """
    _require_admin(current_user)
    types_to_purge = [item_type] if item_type else list(ITEM_TYPES.keys())

    purged: dict[str, int] = {}
    total = 0
    for t in types_to_purge:
        meta = _get_type_meta(t)
        docs = await db[meta["collection"]].find(
            {"is_deleted": True}, {"_id": 0, "id": 1}
        ).to_list(10000)
        c = 0
        for d in docs:
            if await _hard_delete_one(t, d["id"]):
                c += 1
        purged[t] = c
        total += c

    return {"ok": True, "total_purged": total, "purged_by_type": purged}


@router.post("/auto-purge")
async def auto_purge_old(current_user: dict = Depends(get_current_user)):
    """
    30 günden eski silinmiş ögeleri kalıcı olarak siler.
    Manuel tetiklenebilir; deploy planına göre scheduler (cron) tarafından çağrılabilir.
    """
    _require_admin(current_user)
    cutoff = (datetime.now(timezone.utc) - timedelta(days=AUTO_PURGE_DAYS)).isoformat()

    purged: dict[str, int] = {}
    total = 0
    for t, meta in ITEM_TYPES.items():
        docs = await db[meta["collection"]].find(
            {"is_deleted": True, "deleted_at": {"$lt": cutoff}},
            {"_id": 0, "id": 1},
        ).to_list(10000)
        c = 0
        for d in docs:
            if await _hard_delete_one(t, d["id"]):
                c += 1
        purged[t] = c
        total += c
    return {
        "ok": True,
        "cutoff_iso": cutoff,
        "auto_purge_days": AUTO_PURGE_DAYS,
        "total_purged": total,
        "purged_by_type": purged,
    }
