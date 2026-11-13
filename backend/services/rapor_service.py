# Rapor Service — create/update/delete + helpers.
# Hem REST hem /api/sync tarafindan kullanilir.
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, Optional

from fastapi import HTTPException

from database import db
from utils import generate_rapor_no
from services.permissions import require_permission


class ServiceError(Exception):
    def __init__(self, code: str, detail: str, server_doc: Optional[Dict[str, Any]] = None):
        super().__init__(detail)
        self.code = code
        self.detail = detail
        self.server_doc = server_doc


# TOKI sehirleri kodlari utils/SEHIRLER'den okunur.
try:
    from utils import SEHIRLER as _SEHIRLER
except Exception:
    _SEHIRLER = []


def _firma_of(user: dict) -> str:
    return (user.get("firma") or user.get("firma_adi") or "").strip()


async def create_rapor_from_dict(data: Dict[str, Any], user: dict) -> Dict[str, Any]:
    try:
        require_permission(user, "rapor_create")
    except HTTPException:
        raise ServiceError("forbidden", "rapor_create yetkisi yok")

    proje_id = data.get("proje_id")
    if not proje_id:
        raise ServiceError("invalid", "proje_id zorunlu")
    proje = await db.projeler.find_one({"id": proje_id}, {"_id": 0})
    if not proje:
        raise ServiceError("invalid", "Proje bulunamadi")

    sehir = data.get("sehir") or ""
    sehir_kodu = None
    if _SEHIRLER:
        s_obj = next((s for s in _SEHIRLER if s.get("isim") == sehir), None)
        if not s_obj:
            raise ServiceError("invalid", "Gecersiz sehir")
        sehir_kodu = s_obj.get("kod")

    rapor_no = await generate_rapor_no(sehir)
    doc_id = data.get("id") or str(uuid.uuid4())

    now = datetime.now(timezone.utc).isoformat()
    doc: Dict[str, Any] = {
        "id": doc_id,
        "rapor_no": rapor_no,
        "proje_id": proje["id"],
        "proje_adi": proje.get("proje_adi"),
        "sehir": sehir,
        "sehir_kodu": sehir_kodu or data.get("sehir_kodu"),
        "created_by": user.get("id"),
        "created_by_username": user.get("username"),
        "ekipman_adi": data.get("ekipman_adi"),
        "kategori": data.get("kategori"),
        "alt_kategori": data.get("alt_kategori"),
        "firma": data.get("firma") or _firma_of(user),
        "lokasyon": data.get("lokasyon"),
        "marka_model": data.get("marka_model"),
        "seri_no": data.get("seri_no"),
        "periyot": data.get("periyot"),
        "gecerlilik_tarihi": data.get("gecerlilik_tarihi"),
        "aciklama": data.get("aciklama"),
        "uygunluk": data.get("uygunluk"),
        "fiziki_qr_linki": data.get("fiziki_qr_linki"),
        "pdf_qr_boyutu": data.get("pdf_qr_boyutu") or "orta",
        "is_deleted": False,
        "created_at": now,
        "updated_at": now,
    }

    existing = await db.raporlar.find_one({"id": doc_id})
    if existing:
        existing.pop("_id", None)
        return existing  # idempotent: zaten varsa onu dondur

    # Extra teknik alanlar (opsiyonel) — data'dan al
    for key in (
        "uretim_yili", "kapasite", "kaldirma_yuksekligi", "en_mm", "boy_mm",
        "yukseklik_mm", "halat_capi", "zincir_bakla_capi",
        "zincir_bakla_ic_genislik", "zincir_bakla_ic_uzunluk",
        "kanca_tipi", "kanca_sapi", "kanca_agiz_acikligi", "kanca_capi",
        "kanca_s_kalinligi", "kanca_et_kalinligi",
        "zincir_sapan_uzunlugu", "zincir_sapan_kapasite",
        "bez_sapan_uzunlugu", "bez_sapan_kapasite", "bez_sapan_emniyet_faktoru",
    ):
        if key in data:
            doc[key] = data[key]

    await db.raporlar.insert_one(doc)
    doc.pop("_id", None)
    return doc


async def update_rapor_from_dict(
    rapor_id: str, data: Dict[str, Any], user: dict,
    base_updated_at: Optional[str] = None, force: bool = False,
) -> Dict[str, Any]:
    try:
        require_permission(user, "rapor_create")
    except HTTPException:
        raise ServiceError("forbidden", "rapor_create yetkisi yok")

    if not rapor_id:
        raise ServiceError("invalid", "rapor_id zorunlu")
    existing = await db.raporlar.find_one({"id": rapor_id})
    if not existing:
        raise ServiceError("invalid", "Rapor bulunamadi")

    is_admin = user.get("role") == "admin"
    firma = _firma_of(user)
    efirma = existing.get("firma") or existing.get("firma_adi")
    if not is_admin and efirma and efirma != firma:
        raise ServiceError("forbidden", "farkli firmaya ait kayit")

    if not force and base_updated_at:
        if existing.get("updated_at") and str(existing["updated_at"]) != base_updated_at:
            existing.pop("_id", None)
            raise ServiceError("conflict", "sunucudaki updated_at farkli", server_doc=existing)

    # rapor_no asla istemciden alinmaz
    data.pop("rapor_no", None)
    upd = {k: v for k, v in data.items() if k not in ("id", "_id", "created_at")}
    upd["updated_at"] = datetime.now(timezone.utc).isoformat()
    await db.raporlar.update_one({"id": rapor_id}, {"$set": upd})
    doc = await db.raporlar.find_one({"id": rapor_id})
    if doc: doc.pop("_id", None)
    return doc


async def soft_delete_rapor(rapor_id: str, user: dict) -> Dict[str, Any]:
    try:
        require_permission(user, "rapor_create")
    except HTTPException:
        raise ServiceError("forbidden", "rapor_create yetkisi yok")

    existing = await db.raporlar.find_one({"id": rapor_id})
    if not existing:
        raise ServiceError("invalid", "Rapor bulunamadi")

    is_admin = user.get("role") == "admin"
    firma = _firma_of(user)
    efirma = existing.get("firma") or existing.get("firma_adi")
    if not is_admin and efirma and efirma != firma:
        raise ServiceError("forbidden", "farkli firmaya ait kayit")

    now = datetime.now(timezone.utc).isoformat()
    await db.raporlar.update_one({"id": rapor_id}, {"$set": {
        "is_deleted": True, "deleted_at": now,
        "deleted_by": user.get("username") or user.get("id"),
        "updated_at": now,
    }})
    doc = await db.raporlar.find_one({"id": rapor_id})
    if doc: doc.pop("_id", None)
    return doc
