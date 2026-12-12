# Rapor Service — create/update/delete + helpers.
# Hem REST hem /api/sync tarafindan kullanilir.
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, Optional

from fastapi import HTTPException

from database import db
from utils import generate_rapor_no
from services.permissions import apply_firma_scope, require_permission, require_write_firma
from services.cakisma import cakisma_var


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


def _form_alanlari(data: Dict[str, Any]) -> Dict[str, Any]:
    """Muayene formu 9 başlık alanları (models.rapor.FormAlanlari ile doğrulanır)."""
    from pydantic import ValidationError
    from models.rapor import FORM_ALANLARI, FormAlanlari
    gelen = {k: data[k] for k in FORM_ALANLARI if k in data}
    if not gelen:
        return {}
    try:
        return FormAlanlari(**gelen).model_dump(include=set(gelen))
    except ValidationError:
        raise ServiceError("invalid", "Muayene formu alanları geçersiz")


def _write_firma(user: dict, requested=None) -> Optional[str]:
    """require_write_firma'nın ServiceError karşılığı (firmasız non-admin → forbidden)."""
    try:
        return require_write_firma(user, requested)
    except HTTPException as e:
        raise ServiceError("forbidden", e.detail)


async def _scoped_existing(rapor_id: str, user: dict) -> Optional[Dict[str, Any]]:
    """Raporu firma scope'u ile getirir (başka firmanınki → None, varlığı sızdırılmaz)."""
    return await db.raporlar.find_one(apply_firma_scope({"id": rapor_id}, user, "firma"))


async def create_rapor_from_dict(data: Dict[str, Any], user: dict) -> Dict[str, Any]:
    try:
        require_permission(user, "rapor_create")
    except HTTPException:
        raise ServiceError("forbidden", "rapor_create yetkisi yok")

    proje_id = data.get("proje_id")
    if not proje_id:
        raise ServiceError("invalid", "proje_id zorunlu")
    _write_firma(user)
    # Proje kullanıcının firmasına ait olmalı
    proje = await db.projeler.find_one(apply_firma_scope({"id": proje_id}, user), {"_id": 0})
    if not proje:
        raise ServiceError("invalid", "Proje bulunamadi")
    rapor_firma = _write_firma(user, data.get("firma") or proje.get("firma_adi"))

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
        "firma": rapor_firma,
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

    if await db.raporlar.find_one({"id": doc_id}, {"_id": 1}):
        existing = await _scoped_existing(doc_id, user)
        if not existing:
            # Aynı id başka firmanın kaydı: içeriği döndürme
            raise ServiceError("forbidden", "id baska bir kayitta kullaniliyor")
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
    doc.update(_form_alanlari(data))
    from services.yetkili import rapor_yetkili_alanlari
    doc.update(rapor_yetkili_alanlari(user))   # 9. bölüm: oluşturan yetkilinin bilgileri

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
    _write_firma(user)
    existing = await _scoped_existing(rapor_id, user)
    if not existing:
        raise ServiceError("invalid", "Rapor bulunamadi")
    if existing.get("periyodik_durum") in ("OnayBekliyor", "Onaylandi"):
        raise ServiceError("forbidden", "Onaydaki/onaylı muayenenin ekipman kaydı değiştirilemez")

    if not force and base_updated_at:
        if cakisma_var(existing, base_updated_at):
            existing.pop("_id", None)
            raise ServiceError("conflict", "sunucudaki updated_at farkli", server_doc=existing)

    # rapor_no asla istemciden alinmaz
    data.pop("rapor_no", None)
    upd = {k: v for k, v in data.items() if k not in ("id", "_id", "created_at", "periyodik_durum",
                                                      "periyodik_is_emri_id", "periyodik_onay", "rapor_tarihi")}
    upd.update(_form_alanlari(data))
    from services.yetkili import RAPOR_YETKILI_ALANLARI
    for k in RAPOR_YETKILI_ALANLARI:   # yetkili bilgileri rapor oluşturulduktan sonra değişmez
        upd.pop(k, None)
    # Başka firmaya / başka firmanın projesine taşınamaz
    if "firma" in upd:
        upd["firma"] = _write_firma(user, upd["firma"])
    upd.pop("firma_adi", None)
    if upd.get("proje_id") and upd["proje_id"] != existing.get("proje_id"):
        proje = await db.projeler.find_one(apply_firma_scope({"id": upd["proje_id"]}, user), {"_id": 0})
        if not proje:
            raise ServiceError("invalid", "Proje bulunamadi")
        upd["proje_adi"] = proje.get("proje_adi")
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

    _write_firma(user)
    existing = await _scoped_existing(rapor_id or "", user)
    if not existing:
        raise ServiceError("invalid", "Rapor bulunamadi")
    if existing.get("periyodik_durum") in ("OnayBekliyor", "Onaylandi"):
        raise ServiceError("forbidden", "Onaydaki/onaylı muayenenin ekipman kaydı silinemez")

    now = datetime.now(timezone.utc).isoformat()
    await db.raporlar.update_one({"id": rapor_id}, {"$set": {
        "is_deleted": True, "deleted_at": now,
        "deleted_by": user.get("username") or user.get("id"),
        "updated_at": now,
    }})
    doc = await db.raporlar.find_one({"id": rapor_id})
    if doc: doc.pop("_id", None)
    return doc
