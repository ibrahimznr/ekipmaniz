"""
Mekanik Tesisat FAZ 4 — Cihaz Listesi (hidrofor, kazan, akümülasyon/genleşme tankı vb).
Koleksiyon: mek_cihazlar

Mevcut Ekipmanlar (raporlar) modülüne paralel çalışır; her cihaz bir blok + mahal'e
bağlanır. Basınçlı kaplar için periyodik kontrol tarihi takibi otomatik hesaplanır:
`sonraki_kontrol_tarihi` eksik ise bugünden 365 gün sonrası varsayılır; durum etiketi
(`kontrol_durumu`) "Gecerli" / "60Gun" / "30Gun" / "Gecmis" olarak döner.

Uçlar (prefix: /api/mek):
  POST   /cihazlar                  — yeni cihaz
  GET    /cihazlar?proje_id=&blok_id=  — liste
  GET    /cihazlar/{id}             — detay
  PUT    /cihazlar/{id}             — güncelle
  DELETE /cihazlar/{id}             — soft-delete
  GET    /cihazlar/ozet?proje_id=   — basınçlı kap kontrol özeti
"""
from datetime import datetime, timezone, date, timedelta
from typing import Any, Dict, List, Optional
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from motor.motor_asyncio import AsyncIOMotorClient
import os

from routers.auth import get_current_user
from services.permissions import require_permission, assert_same_firma


MONGO_URL = os.environ["MONGO_URL"]
DB_NAME = os.environ["DB_NAME"]
db = AsyncIOMotorClient(MONGO_URL)[DB_NAME]

router = APIRouter(prefix="/api/mek", tags=["mek-cihaz"])


# ============== Modeller ==============
CIHAZ_TURLERI = [
    "Hidrofor", "Kazan", "AkumulasyonTanki", "GenlesmeTanki",
    "Isi Pompasi", "Esanjor", "Boyler", "Pompa", "Fan", "Jenerator",
    "KlimaIcUnit", "KlimaDisUnit", "Vana", "Diger",
]


class MekCihazBase(BaseModel):
    proje_id: str
    cihaz_turu: str = "Diger"           # yukarıdaki listeden
    cihaz_adi: str                      # ör. "Bodrum Hidroforu"
    marka: Optional[str] = None
    model: Optional[str] = None
    kapasite_metni: Optional[str] = None  # ör. "V=2000 Lt", "Q=10 m³/h"
    adet: int = 1
    blok_id: Optional[str] = None
    mahal_adi: Optional[str] = None
    basincli_kap: bool = False
    son_kontrol_tarihi: Optional[str] = None     # YYYY-MM-DD
    sonraki_kontrol_tarihi: Optional[str] = None # YYYY-MM-DD
    seri_no: Optional[str] = None
    aciklama: Optional[str] = None


class MekCihazCreate(MekCihazBase):
    pass


class MekCihazUpdate(BaseModel):
    cihaz_turu: Optional[str] = None
    cihaz_adi: Optional[str] = None
    marka: Optional[str] = None
    model: Optional[str] = None
    kapasite_metni: Optional[str] = None
    adet: Optional[int] = None
    blok_id: Optional[str] = None
    mahal_adi: Optional[str] = None
    basincli_kap: Optional[bool] = None
    son_kontrol_tarihi: Optional[str] = None
    sonraki_kontrol_tarihi: Optional[str] = None
    seri_no: Optional[str] = None
    aciklama: Optional[str] = None


# ============== Yardımcılar ==============
def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _firma_scope(user: dict) -> Optional[str]:
    if user.get("role") == "admin":
        return None
    fa = user.get("firma_adi")
    return fa if fa else "__NO_FIRMA_DENY__"


def _clean(d: dict) -> dict:
    d.pop("_id", None)
    return d


async def _project_firma(proje_id: str) -> Optional[str]:
    doc = await db.projeler.find_one({"id": proje_id})
    return (doc or {}).get("firma_adi")


def _kontrol_durumu(sonraki: Optional[str]) -> Dict[str, Any]:
    """Basınçlı kap periyodik kontrol tarihi için durum etiketi."""
    if not sonraki:
        return {"status": "Yok", "kalan_gun": None}
    try:
        t = date.fromisoformat(sonraki[:10])
    except (ValueError, TypeError):
        return {"status": "Yok", "kalan_gun": None}
    kalan = (t - date.today()).days
    if kalan < 0:
        return {"status": "Gecmis", "kalan_gun": kalan}
    if kalan <= 30:
        return {"status": "30Gun", "kalan_gun": kalan}
    if kalan <= 60:
        return {"status": "60Gun", "kalan_gun": kalan}
    return {"status": "Gecerli", "kalan_gun": kalan}


def _enrich(doc: dict) -> dict:
    """Kayıt üzerinden hesaplanan alanları ekle."""
    if doc.get("basincli_kap"):
        doc["kontrol_durumu"] = _kontrol_durumu(doc.get("sonraki_kontrol_tarihi"))
    else:
        doc["kontrol_durumu"] = None
    return doc


# ============== CRUD ==============
@router.post("/cihazlar", status_code=201)
async def create_cihaz(payload: MekCihazCreate, user: dict = Depends(get_current_user)):
    require_permission(user, "mek_sevkiyat_create")  # Cihaz eklemek için sevkiyat/mek yetkisi yeterli
    firma = await _project_firma(payload.proje_id)
    assert_same_firma(user, firma)
    # Basınçlı kap seçildi ama sonraki kontrol yoksa, bugünden 365 gün ileriye varsayalım
    sonraki = payload.sonraki_kontrol_tarihi
    if payload.basincli_kap and not sonraki:
        sonraki = (date.today() + timedelta(days=365)).isoformat()
    doc = payload.model_dump()
    doc["sonraki_kontrol_tarihi"] = sonraki
    doc["id"] = str(uuid.uuid4())
    doc["firma_adi"] = firma or user.get("firma_adi")
    doc["is_deleted"] = False
    doc["created_at"] = _now_iso()
    doc["updated_at"] = doc["created_at"]
    doc["created_by"] = user.get("username") or user.get("email")
    await db.mek_cihazlar.insert_one(doc.copy())
    return _enrich(_clean(doc))


@router.get("/cihazlar")
async def list_cihazlar(
    proje_id: Optional[str] = None,
    blok_id: Optional[str] = None,
    basincli_kap: Optional[bool] = None,
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_sevkiyat_view")
    flt: Dict[str, Any] = {"is_deleted": {"$ne": True}}
    if proje_id:
        flt["proje_id"] = proje_id
    if blok_id:
        flt["blok_id"] = blok_id
    if basincli_kap is not None:
        flt["basincli_kap"] = basincli_kap
    scope = _firma_scope(user)
    if scope:
        flt["firma_adi"] = scope
    docs = await db.mek_cihazlar.find(flt).sort("cihaz_adi", 1).to_list(5000)
    return [_enrich(_clean(d)) for d in docs]


@router.get("/cihazlar/ozet")
async def cihazlar_ozet(
    proje_id: str = Query(...),
    user: dict = Depends(get_current_user),
):
    """Basınçlı kapların kontrol durum sayaçları."""
    require_permission(user, "mek_sevkiyat_view")
    flt: Dict[str, Any] = {"is_deleted": {"$ne": True}, "proje_id": proje_id, "basincli_kap": True}
    scope = _firma_scope(user)
    if scope:
        flt["firma_adi"] = scope
    docs = await db.mek_cihazlar.find(flt).to_list(5000)
    counts = {"Gecerli": 0, "60Gun": 0, "30Gun": 0, "Gecmis": 0, "Yok": 0}
    for d in docs:
        s = _kontrol_durumu(d.get("sonraki_kontrol_tarihi")).get("status", "Yok")
        counts[s] = counts.get(s, 0) + 1
    counts["toplam"] = len(docs)
    return counts


@router.get("/cihazlar/{cid}")
async def get_cihaz(cid: str, user: dict = Depends(get_current_user)):
    require_permission(user, "mek_sevkiyat_view")
    flt: Dict[str, Any] = {"id": cid, "is_deleted": {"$ne": True}}
    scope = _firma_scope(user)
    if scope:
        flt["firma_adi"] = scope
    doc = await db.mek_cihazlar.find_one(flt)
    if not doc:
        raise HTTPException(404, "Cihaz bulunamadı")
    return _enrich(_clean(doc))


@router.put("/cihazlar/{cid}")
async def update_cihaz(cid: str, payload: MekCihazUpdate, user: dict = Depends(get_current_user)):
    require_permission(user, "mek_sevkiyat_create")
    flt: Dict[str, Any] = {"id": cid, "is_deleted": {"$ne": True}}
    scope = _firma_scope(user)
    if scope:
        flt["firma_adi"] = scope
    update = {k: v for k, v in payload.model_dump(exclude_unset=True).items()}
    # Basınçlı kap için sonraki tarih eksik verildiyse +365 gün varsayalım
    if update.get("basincli_kap") and not (update.get("sonraki_kontrol_tarihi")):
        existing = await db.mek_cihazlar.find_one(flt)
        if existing and not existing.get("sonraki_kontrol_tarihi"):
            update["sonraki_kontrol_tarihi"] = (date.today() + timedelta(days=365)).isoformat()
    update["updated_at"] = _now_iso()
    r = await db.mek_cihazlar.update_one(flt, {"$set": update})
    if r.matched_count == 0:
        raise HTTPException(404, "Cihaz bulunamadı")
    doc = await db.mek_cihazlar.find_one(flt)
    return _enrich(_clean(doc))


@router.delete("/cihazlar/{cid}")
async def delete_cihaz(cid: str, user: dict = Depends(get_current_user)):
    require_permission(user, "mek_sevkiyat_create")
    flt: Dict[str, Any] = {"id": cid, "is_deleted": {"$ne": True}}
    scope = _firma_scope(user)
    if scope:
        flt["firma_adi"] = scope
    r = await db.mek_cihazlar.update_one(flt, {"$set": {"is_deleted": True, "updated_at": _now_iso()}})
    if r.matched_count == 0:
        raise HTTPException(404, "Cihaz bulunamadı")
    return {"ok": True}
