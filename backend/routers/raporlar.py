from fastapi import APIRouter, HTTPException, Depends, Request, Query
from fastapi.responses import StreamingResponse, Response
from pydantic import BaseModel
from typing import Annotated, List, Optional
from services.cakisma import cakisma_kontrol
from datetime import datetime, timezone
from pathlib import Path
import io
import os
import re
import zipfile
import shutil
import tempfile
import qrcode
from qrcode.constants import ERROR_CORRECT_M

from models import Rapor, RaporCreate, RaporUpdate
from services import yetkili as yt
from models.rapor import FORM_ALANLARI
from routers.auth import get_current_user
from database import db
from services.permissions import apply_firma_scope, require_write_firma, scoped_proje
from services.file_access import PUBLIC_TTL, signed_upload_url
from utils import generate_rapor_no
from constants import SEHIRLER

router = APIRouter(prefix="/raporlar", tags=["Raporlar"])

# ZIP Export Request Model
class ZipExportRequest(BaseModel):
    rapor_ids: List[str]

# Migration için model
class RaporMigration(BaseModel):
    id: str
    rapor_no: str
    proje_id: str
    proje_adi: Optional[str] = ""
    sehir: Optional[str] = ""
    sehir_kodu: Optional[str] = ""
    ekipman_adi: Optional[str] = ""
    kategori: Optional[str] = ""
    alt_kategori: Optional[str] = ""
    firma: Optional[str] = ""
    lokasyon: Optional[str] = ""
    marka_model: Optional[str] = ""
    seri_no: Optional[str] = ""
    periyot: Optional[str] = ""
    gecerlilik_tarihi: Optional[str] = ""
    aciklama: Optional[str] = ""
    uygunluk: Optional[str] = ""
    durum: Optional[str] = "Aktif"
    created_by: Optional[str] = ""
    created_by_username: Optional[str] = ""
    created_at: Optional[str] = None
    updated_at: Optional[str] = None

@router.get("", response_model=List[Rapor])
async def get_raporlar(
    arama: Optional[str] = None,
    kategori: Optional[str] = None,
    alt_kategori: Optional[str] = None,
    periyot: Optional[str] = None,
    uygunluk: Optional[str] = None,
    firma: Optional[str] = None,
    proje_id: Optional[str] = None,
    seri_no: Optional[str] = None,
    limit: int = 500,
    skip: int = 0,
    current_user: dict = Depends(get_current_user)
):
    from services.permissions import require_permission
    require_permission(current_user, "rapor_view")
    query = {"is_deleted": {"$ne": True}}
    
    # Proje filtresi - en öncelikli
    if proje_id:
        query["proje_id"] = proje_id
    
    user_firma = current_user.get("firma_adi")
    is_admin = current_user.get("role") == "admin"
    # Strict scope: non-admin firma_adi boşsa deny-by-default; ?firma= yalnızca admin için
    if is_admin and firma:
        query["firma"] = firma
    else:
        apply_firma_scope(query, current_user, "firma")
    
    if arama:
        # ReDoS/regex-injection önlemek için kullanıcı girişini escape et
        arama_escaped = re.escape(arama)
        existing_firma = query.get("firma")  # scope filtresinden geliyor (str veya sentinel)
        or_block = [
            {"rapor_no": {"$regex": arama_escaped, "$options": "i"}},
            {"ekipman_adi": {"$regex": arama_escaped, "$options": "i"}},
            {"firma": {"$regex": arama_escaped, "$options": "i"}},
            {"seri_no": {"$regex": arama_escaped, "$options": "i"}},
            {"fiziki_qr_linki": {"$regex": arama_escaped, "$options": "i"}}
        ]
        if existing_firma is not None:
            # firma kapsamını koruyarak $or ekle
            query.pop("firma", None)
            query["$and"] = [{"firma": existing_firma}, {"$or": or_block}]
        else:
            query["$or"] = or_block
    
    if kategori:
        query["kategori"] = kategori

    if alt_kategori:
        query["alt_kategori"] = alt_kategori
    
    if periyot:
        query["periyot"] = periyot
    
    if uygunluk:
        query["uygunluk"] = uygunluk

    if seri_no:
        # Seri no için substring/case-insensitive arama (regex-injection önlemek için escape)
        query["seri_no"] = {"$regex": re.escape(seri_no), "$options": "i"}
    
    raporlar = await db.raporlar.find(query, {"_id": 0}).sort("created_at", -1).skip(skip).limit(limit).to_list(limit)
    
    for rapor in raporlar:
        if isinstance(rapor['created_at'], str):
            rapor['created_at'] = datetime.fromisoformat(rapor['created_at'])
        if isinstance(rapor['updated_at'], str):
            rapor['updated_at'] = datetime.fromisoformat(rapor['updated_at'])
        if 'created_by_username' not in rapor or not rapor['created_by_username']:
            rapor['created_by_username'] = 'Bilinmiyor'
    
    return raporlar

@router.get("/{rapor_id}", response_model=Rapor)
async def get_rapor(rapor_id: str, current_user: dict = Depends(get_current_user)):
    query = {"id": rapor_id, "is_deleted": {"$ne": True}}
    # Firma scope (deny-by-default: firmasız non-admin hiçbir rapor göremez)
    apply_firma_scope(query, current_user, "firma")
    rapor = await db.raporlar.find_one(query, {"_id": 0})
    if not rapor:
        raise HTTPException(status_code=404, detail="Rapor bulunamadı")
    
    if isinstance(rapor['created_at'], str):
        rapor['created_at'] = datetime.fromisoformat(rapor['created_at'])
    if isinstance(rapor['updated_at'], str):
        rapor['updated_at'] = datetime.fromisoformat(rapor['updated_at'])
    if 'created_by_username' not in rapor or not rapor['created_by_username']:
        rapor['created_by_username'] = 'Bilinmiyor'
    
    return rapor

@router.post("", response_model=Rapor)
async def create_rapor(rapor_create: RaporCreate, current_user: dict = Depends(get_current_user)):
    from services.permissions import require_permission
    if current_user["role"] not in ["admin", "inspector"]:
        raise HTTPException(status_code=403, detail="Rapor oluşturma yetkiniz yok")
    require_permission(current_user, "rapor_create")
    # Proje kullanıcının firmasına ait olmalı; rapor firması non-admin için her zaman kendi firması
    proje = await scoped_proje(current_user, rapor_create.proje_id)
    rapor_firma = require_write_firma(current_user, rapor_create.firma or proje.get("firma_adi"))
    
    sehir_obj = next((s for s in SEHIRLER if s["isim"] == rapor_create.sehir), None)
    if not sehir_obj:
        raise HTTPException(status_code=400, detail="Geçersiz şehir")
    
    rapor_no = await generate_rapor_no(rapor_create.sehir)
    
    rapor = Rapor(
        rapor_no=rapor_no,
        proje_id=proje["id"],
        proje_adi=proje["proje_adi"],
        sehir=rapor_create.sehir,
        sehir_kodu=sehir_obj["kod"],
        created_by=current_user["id"],
        created_by_username=current_user["username"],
        ekipman_adi=rapor_create.ekipman_adi,
        kategori=rapor_create.kategori,
        alt_kategori=rapor_create.alt_kategori,
        firma=rapor_firma,
        lokasyon=rapor_create.lokasyon,
        marka_model=rapor_create.marka_model,
        seri_no=rapor_create.seri_no,
        periyot=rapor_create.periyot,
        gecerlilik_tarihi=rapor_create.gecerlilik_tarihi,
        aciklama=rapor_create.aciklama,
        uygunluk=rapor_create.uygunluk,
        fiziki_qr_linki=rapor_create.fiziki_qr_linki,
        pdf_qr_boyutu=rapor_create.pdf_qr_boyutu or "orta",
        uretim_yili=rapor_create.uretim_yili,
        kapasite=rapor_create.kapasite,
        kaldirma_yuksekligi=rapor_create.kaldirma_yuksekligi,
        en_mm=rapor_create.en_mm,
        boy_mm=rapor_create.boy_mm,
        yukseklik_mm=rapor_create.yukseklik_mm,
        halat_capi=rapor_create.halat_capi,
        zincir_bakla_capi=rapor_create.zincir_bakla_capi,
        zincir_bakla_ic_genislik=rapor_create.zincir_bakla_ic_genislik,
        zincir_bakla_ic_uzunluk=rapor_create.zincir_bakla_ic_uzunluk,
        kanca_tipi=rapor_create.kanca_tipi,
        kanca_sapi=rapor_create.kanca_sapi,
        kanca_agiz_acikligi=rapor_create.kanca_agiz_acikligi,
        kanca_capi=rapor_create.kanca_capi,
        kanca_s_kalinligi=rapor_create.kanca_s_kalinligi,
        kanca_et_kalinligi=rapor_create.kanca_et_kalinligi,
        zincir_sapan_uzunlugu=rapor_create.zincir_sapan_uzunlugu,
        zincir_sapan_kapasite=rapor_create.zincir_sapan_kapasite,
        bez_sapan_uzunlugu=rapor_create.bez_sapan_uzunlugu,
        bez_sapan_kapasite=rapor_create.bez_sapan_kapasite,
        bez_sapan_emniyet_faktoru=rapor_create.bez_sapan_emniyet_faktoru,
        **{**rapor_create.model_dump(include=FORM_ALANLARI), **yt.rapor_yetkili_alanlari(current_user)},
    )
    
    doc = rapor.model_dump()
    doc['created_at'] = doc['created_at'].isoformat()
    doc['updated_at'] = doc['updated_at'].isoformat()
    await db.raporlar.insert_one(doc)
    
    return rapor

@router.post("/{rapor_id}/duplicate", response_model=Rapor)
async def duplicate_rapor(rapor_id: str, current_user: dict = Depends(get_current_user)):
    """
    Var olan bir raporu tüm alanlarıyla (metadata) kopyalar. Medya dosyaları
    kopyalanmaz — yeni raporun kendi medya seti boş başlar. Yeni bir rapor_no
    otomatik atanır.
    """
    if current_user["role"] not in ["admin", "inspector"]:
        raise HTTPException(status_code=403, detail="Rapor kopyalama yetkiniz yok")
    require_write_firma(current_user)

    source = await db.raporlar.find_one(
        apply_firma_scope({"id": rapor_id, "is_deleted": {"$ne": True}}, current_user, "firma"), {"_id": 0}
    )
    if not source:
        raise HTTPException(status_code=404, detail="Rapor bulunamadı")

    new_rapor_no = await generate_rapor_no(source.get("sehir") or "")

    new_rapor = Rapor(
        rapor_no=new_rapor_no,
        proje_id=source.get("proje_id"),
        proje_adi=source.get("proje_adi"),
        sehir=source.get("sehir"),
        sehir_kodu=source.get("sehir_kodu"),
        created_by=current_user["id"],
        created_by_username=current_user["username"],
        ekipman_adi=source.get("ekipman_adi"),
        kategori=source.get("kategori"),
        alt_kategori=source.get("alt_kategori"),
        firma=source.get("firma"),
        lokasyon=source.get("lokasyon"),
        marka_model=source.get("marka_model"),
        seri_no=source.get("seri_no"),
        periyot=source.get("periyot"),
        gecerlilik_tarihi=source.get("gecerlilik_tarihi"),
        aciklama=source.get("aciklama"),
        uygunluk=source.get("uygunluk"),
        durum=source.get("durum") or "Aktif",
        fiziki_qr_linki=source.get("fiziki_qr_linki"),
        pdf_qr_boyutu=source.get("pdf_qr_boyutu") or "orta",
        uretim_yili=source.get("uretim_yili"),
        kapasite=source.get("kapasite"),
        kaldirma_yuksekligi=source.get("kaldirma_yuksekligi"),
        en_mm=source.get("en_mm"),
        boy_mm=source.get("boy_mm"),
        yukseklik_mm=source.get("yukseklik_mm"),
    )

    doc = new_rapor.model_dump()
    doc['created_at'] = doc['created_at'].isoformat()
    doc['updated_at'] = doc['updated_at'].isoformat()
    await db.raporlar.insert_one(doc)

    return new_rapor

@router.put("/{rapor_id}", response_model=Rapor)
async def update_rapor(
    rapor_id: str,
    rapor_update: RaporUpdate,
    current_user: dict = Depends(get_current_user),
    base_updated_at: Annotated[Optional[str], Query(description="Raporun okunduğu andaki updated_at (çakışma kontrolü)")] = None,
):
    if current_user["role"] not in ["admin", "inspector"]:
        raise HTTPException(status_code=403, detail="Rapor düzenleme yetkiniz yok")
    
    # Firma scope: admin dışı yalnız kendi firmasının raporlarını düzenleyebilir;
    # firma_adi boş non-admin için sentinel sayesinde HİÇBİR rapor bulunamaz.
    scope = {"id": rapor_id}
    apply_firma_scope(scope, current_user, "firma")
    rapor = await db.raporlar.find_one(scope, {"_id": 0})
    if not rapor:
        raise HTTPException(status_code=404, detail="Rapor bulunamadı")
    if rapor.get("periyodik_durum") in ("OnayBekliyor", "Onaylandi"):
        raise HTTPException(status_code=409, detail="Onaya gönderilmiş ya da onaylanmış muayenenin ekipman kaydı değiştirilemez")
    cakisma_kontrol(rapor, base_updated_at)

    update_data = {k: v for k, v in rapor_update.model_dump().items() if v is not None}
    for k in yt.RAPOR_YETKILI_ALANLARI:   # 9. bölüm yetkili bilgileri rapor oluşturulduktan sonra değişmez
        update_data.pop(k, None)
    # Kontrol bitişi başlangıçtan önce olamaz (yalnız biri güncelleniyorsa kayıttakiyle karşılaştır)
    _bas = update_data.get("kontrol_baslangic", rapor.get("kontrol_baslangic"))
    _bit = update_data.get("kontrol_bitis", rapor.get("kontrol_bitis"))
    if _bas and _bit and _bit < _bas:
        raise HTTPException(status_code=422, detail="Periyodik kontrol bitişi başlangıçtan önce olamaz")

    # Rapor başka firmaya/projeye taşınamaz (non-admin): firma her zaman kendi firması,
    # proje değişiyorsa yeni proje de kullanıcının firmasına ait olmalı.
    if "firma" in update_data:
        update_data["firma"] = require_write_firma(current_user, update_data["firma"])
    if "proje_id" in update_data and update_data["proje_id"] != rapor.get("proje_id"):
        yeni_proje = await scoped_proje(current_user, update_data["proje_id"])
        update_data["proje_adi"] = yeni_proje.get("proje_adi")

    # rapor_no değişiyorsa benzersizlik kontrolü
    new_rapor_no = update_data.get("rapor_no")
    if new_rapor_no is not None:
        cleaned = new_rapor_no.strip()
        if not cleaned:
            raise HTTPException(status_code=400, detail="Rapor numarası boş olamaz")
        if cleaned != rapor.get("rapor_no"):
            exists = await db.raporlar.find_one(
                {"rapor_no": cleaned, "id": {"$ne": rapor_id}},
                {"_id": 0, "id": 1},
            )
            if exists:
                raise HTTPException(
                    status_code=409,
                    detail=f"'{cleaned}' rapor numarası başka bir raporda kullanılıyor",
                )
        update_data["rapor_no"] = cleaned

    update_data["updated_at"] = datetime.now(timezone.utc).isoformat()
    
    # id + firma scope ile güncelle (başka firmayı etkileme)
    update_filter = {"id": rapor_id}
    apply_firma_scope(update_filter, current_user, "firma")
    await db.raporlar.update_one(update_filter, {"$set": update_data})
    
    updated_rapor = await db.raporlar.find_one({"id": rapor_id}, {"_id": 0})
    if isinstance(updated_rapor['created_at'], str):
        updated_rapor['created_at'] = datetime.fromisoformat(updated_rapor['created_at'])
    if isinstance(updated_rapor['updated_at'], str):
        updated_rapor['updated_at'] = datetime.fromisoformat(updated_rapor['updated_at'])
    
    return updated_rapor

@router.delete("/{rapor_id}")
async def delete_rapor(rapor_id: str, current_user: dict = Depends(get_current_user)):
    if current_user["role"] not in ["admin", "inspector"]:
        raise HTTPException(status_code=403, detail="Rapor silme yetkiniz yok")

    # Firma scope: admin dışı yalnız kendi firmasının raporlarını silebilir
    scope = {"id": rapor_id, "is_deleted": {"$ne": True}}
    apply_firma_scope(scope, current_user, "firma")
    # Onaydaki/onaylı periyodik kontrol muayenesinin kaydı silinemez
    scope["periyodik_durum"] = {"$nin": ["OnayBekliyor", "Onaylandi"]}

    # Soft delete — kayıt geri dönüşüm kutusuna taşınır
    now_iso = datetime.now(timezone.utc).isoformat()
    result = await db.raporlar.update_one(
        scope,
        {"$set": {
            "is_deleted": True,
            "deleted_at": now_iso,
            "deleted_by": current_user.get("id"),
            "deleted_by_username": current_user.get("username") or "Bilinmiyor",
        }},
    )
    if result.matched_count == 0:
        kilitli = {k: v for k, v in scope.items() if k != "periyodik_durum"}
        kilitli["periyodik_durum"] = {"$in": ["OnayBekliyor", "Onaylandi"]}
        if await db.raporlar.find_one(kilitli, {"_id": 1}):
            raise HTTPException(status_code=409, detail="Onaya gönderilmiş ya da onaylanmış muayenenin ekipman kaydı silinemez")
        raise HTTPException(status_code=404, detail="Rapor bulunamadı")

    return {"message": "Rapor geri dönüşüm kutusuna taşındı", "soft_deleted": True}

@router.patch("/{rapor_id}/durum")
async def toggle_rapor_durum(rapor_id: str, current_user: dict = Depends(get_current_user)):
    if current_user["role"] not in ["admin", "inspector"]:
        raise HTTPException(status_code=403, detail="Rapor durumunu değiştirme yetkiniz yok")
    
    scope = apply_firma_scope({"id": rapor_id, "is_deleted": {"$ne": True}}, current_user, "firma")
    rapor = await db.raporlar.find_one(scope, {"_id": 0})
    if not rapor:
        raise HTTPException(status_code=404, detail="Rapor bulunamadı")
    
    yeni_durum = "Pasif" if rapor.get("durum", "Aktif") == "Aktif" else "Aktif"
    
    await db.raporlar.update_one(
        scope,
        {"$set": {"durum": yeni_durum, "updated_at": datetime.now(timezone.utc).isoformat()}}
    )
    
    return {"message": f"Rapor durumu {yeni_durum} olarak güncellendi", "durum": yeni_durum}

@router.post("/bulk-pdf")
async def bulk_pdf_raporlar(
    request: ZipExportRequest,
    current_user: dict = Depends(get_current_user)
):
    """
    Seçilen raporlar için toplu PDF üretir.
    - Rapor sayısı <= 5 → tek birleşik PDF (`toplu_raporlar.pdf`)
    - Rapor sayısı > 5 → her rapor için ayrı PDF, tümü tek ZIP (`ekipmaniz_raporlari.zip`)
    Her rapor: kurumsal bilgi tablosu + alt alta saha görselleri.
    """
    from services.rapor_pdf import render_merged_pdf, render_single_pdf

    rapor_ids = request.rapor_ids
    if not rapor_ids:
        raise HTTPException(status_code=400, detail="En az bir rapor seçilmelidir")
    if len(rapor_ids) > 100:
        raise HTTPException(status_code=400, detail="En fazla 100 rapor seçilebilir")

    # Raporları çek (seçim sırasını koru, silinmişleri atla, firma scope)
    bulk_query = {"id": {"$in": rapor_ids}, "is_deleted": {"$ne": True}}
    apply_firma_scope(bulk_query, current_user, "firma")
    raporlar_raw = await db.raporlar.find(bulk_query, {"_id": 0}).to_list(100)
    if not raporlar_raw:
        raise HTTPException(status_code=404, detail="Seçilen raporlar bulunamadı")
    by_id = {r["id"]: r for r in raporlar_raw}
    ordered = [by_id[rid] for rid in rapor_ids if rid in by_id]

    # Her rapor için medyaları çek
    items = []
    for rapor in ordered:
        medyalar = await db.medya_dosyalari.find(
            {"rapor_id": rapor["id"]}, {"_id": 0}
        ).to_list(200)
        items.append((rapor, medyalar))

    # Hibrit: <=5 birleşik PDF, >5 ZIP
    def _safe_name(s: str, fallback: str = "rapor") -> str:
        cleaned = "".join(
            ch if (ch.isalnum() or ch in ("-", "_", ".", " ")) else "_"
            for ch in (s or "").strip()
        )
        cleaned = cleaned.replace(" ", "_")
        while "__" in cleaned:
            cleaned = cleaned.replace("__", "_")
        cleaned = cleaned.strip("._")
        return cleaned or fallback

    def _content_disposition(filename: str, ascii_fallback: str = "rapor.pdf") -> str:
        """RFC 5987 uyumlu Content-Disposition header — Türkçe karakter destekli.
        HTTP header Latin-1 zorunlu olduğu için UTF-8 filename URL-encode edilir."""
        from urllib.parse import quote
        # ASCII-only fallback için tehlikeli karakterleri temizle
        ascii_safe = "".join(ch if (32 <= ord(ch) < 127) and ch not in '"\\' else "_" for ch in filename)
        if not ascii_safe.strip("._"):
            ascii_safe = ascii_fallback
        utf8_enc = quote(filename, safe='')
        return f'attachment; filename="{ascii_safe}"; filename*=UTF-8\'\'{utf8_enc}'

    if len(items) <= 5:
        import asyncio
        pdf_bytes = await asyncio.to_thread(render_merged_pdf, items)
        if len(items) > 1:
            filename = "toplu_raporlar.pdf"
        else:
            filename = f"{_safe_name(ordered[0].get('rapor_no'), 'rapor')}.pdf"
        return StreamingResponse(
            io.BytesIO(pdf_bytes),
            media_type="application/pdf",
            headers={
                "Content-Disposition": _content_disposition(filename, "rapor.pdf"),
                "Content-Length": str(len(pdf_bytes)),
                "X-Accel-Buffering": "no",
                "Cache-Control": "no-store",
            },
        )

    # ZIP modu — kategori klasörlerine ayır, dosya adı ekipman adı.
    # Streaming: her PDF üretildikten sonra bytes hemen client'a akmaya başlar,
    # böylece Cloudflare/proxy 524 timeout'una takılmaz (uzun süren toplu operasyonlar).
    from zipstream import ZipStream
    import asyncio

    zs = ZipStream(sized=False)
    used_names: dict = {}

    def _build_entry_for(rapor, medyalar):
        """CPU-bound PDF üretimi — thread'de çalıştırılacak."""
        single_pdf = render_single_pdf(rapor, medyalar)
        kategori_folder = _safe_name(rapor.get("kategori") or "", "Diger")
        base_name = _safe_name(rapor.get("rapor_no") or "", "rapor")
        key = kategori_folder
        names_in_folder = used_names.setdefault(key, set())
        candidate = f"{base_name}.pdf"
        n = 2
        while candidate in names_in_folder:
            candidate = f"{base_name}_{n}.pdf"
            n += 1
        names_in_folder.add(candidate)
        return single_pdf, f"{kategori_folder}/{candidate}"

    async def zip_generator():
        # Her raporu sırasıyla üret, ZIP entry ekle ve yığılan bytes'ı akıt.
        for rapor, medyalar in items:
            try:
                pdf_bytes, arcname = await asyncio.to_thread(_build_entry_for, rapor, medyalar)
            except Exception:
                # Tek bir rapor hata verirse ZIP'i bozmamak için atla
                continue
            zs.add(pdf_bytes, arcname)
            # Bu rapor için üretilen ZIP parçalarını akıt → Cloudflare canlı görsün
            for chunk in zs.all_files():
                yield chunk
        # Kapanış (central directory) bytes'ları
        for chunk in zs.finalize():
            yield chunk

    return StreamingResponse(
        zip_generator(),
        media_type="application/zip",
        headers={
            "Content-Disposition": 'attachment; filename="ekipmaniz_raporlari.zip"',
            "X-Accel-Buffering": "no",  # Nginx proxy buffering kapat — anında flush
            "Cache-Control": "no-store",
        },
    )


@router.post("/bulk-delete")
async def bulk_delete_raporlar(rapor_ids: List[str], current_user: dict = Depends(get_current_user)):
    if current_user["role"] not in ["admin", "inspector"]:
        raise HTTPException(status_code=403, detail="Rapor silme yetkiniz yok")

    # Soft delete — kayıtları geri dönüşüm kutusuna taşı
    now_iso = datetime.now(timezone.utc).isoformat()
    result = await db.raporlar.update_many(
        apply_firma_scope({"id": {"$in": rapor_ids}, "is_deleted": {"$ne": True},
                           "periyodik_durum": {"$nin": ["OnayBekliyor", "Onaylandi"]}}, current_user, "firma"),
        {"$set": {
            "is_deleted": True,
            "deleted_at": now_iso,
            "deleted_by": current_user.get("id"),
            "deleted_by_username": current_user.get("username") or "Bilinmiyor",
        }},
    )
    return {
        "message": f"{result.modified_count} rapor geri dönüşüm kutusuna taşındı",
        "deleted_count": result.modified_count,
        "soft_deleted": True,
    }

# ZIP Export Route - Seçili raporları ZIP olarak indir
@router.post("/zip-export")
async def zip_export_raporlar(
    request: ZipExportRequest,
    current_user: dict = Depends(get_current_user)
):
    """
    Seçilen raporları kategoriye göre gruplandırılmış klasör yapısıyla ZIP dosyası olarak indirir.
    
    Yapı:
    ZIP/
    ├── Kategori_A/
    │   ├── RAPOR_001/
    │   │   ├── bilgi.txt
    │   │   └── dosyalar...
    │   └── RAPOR_002/
    ├── Kategori_B/
    │   └── RAPOR_003/
    └── ...
    """
    rapor_ids = request.rapor_ids
    
    if not rapor_ids:
        raise HTTPException(status_code=400, detail="En az bir rapor seçilmelidir")
    
    if len(rapor_ids) > 100:
        raise HTTPException(status_code=400, detail="En fazla 100 rapor seçilebilir")
    
    # Seçilen raporları getir (silinmişleri atla, firma scope)
    zip_query = {"id": {"$in": rapor_ids}, "is_deleted": {"$ne": True}}
    apply_firma_scope(zip_query, current_user, "firma")
    raporlar = await db.raporlar.find(zip_query, {"_id": 0}).to_list(100)
    
    if not raporlar:
        raise HTTPException(status_code=404, detail="Seçilen raporlar bulunamadı")
    
    # Geçici klasör oluştur
    temp_dir = tempfile.mkdtemp()
    
    try:
        # Raporları kategoriye göre grupla
        kategori_raporlar = {}
        for rapor in raporlar:
            kategori = rapor.get("kategori", "Kategorisiz")
            if kategori not in kategori_raporlar:
                kategori_raporlar[kategori] = []
            kategori_raporlar[kategori].append(rapor)
        
        # Her kategori için klasör oluştur ve raporları içine yerleştir
        for kategori, kategori_rapor_listesi in kategori_raporlar.items():
            # Kategori klasör adını güvenli hale getir
            safe_kategori = "".join(c if c.isalnum() or c in "-_ ()" else "_" for c in kategori)
            kategori_folder = os.path.join(temp_dir, safe_kategori)
            os.makedirs(kategori_folder, exist_ok=True)
            
            # Bu kategorideki her rapor için klasör oluştur
            for rapor in kategori_rapor_listesi:
                rapor_no = rapor.get("rapor_no", f"RAPOR_{rapor.get('id', 'unknown')[:8]}")
                # Klasör adını güvenli hale getir (özel karakterleri kaldır)
                safe_rapor_no = "".join(c if c.isalnum() or c in "-_" else "_" for c in rapor_no)
                rapor_folder = os.path.join(kategori_folder, f"RAPOR_{safe_rapor_no}")
                os.makedirs(rapor_folder, exist_ok=True)
                
                # bilgi.txt dosyası oluştur
                bilgi_content = f"""╔══════════════════════════════════════════════════════════════╗
║                    RAPOR BİLGİLERİ                           ║
╚══════════════════════════════════════════════════════════════╝

📋 Rapor No        : {rapor.get('rapor_no', 'Belirtilmemiş')}
📅 Oluşturma Tarihi: {rapor.get('created_at', 'Belirtilmemiş')[:10] if rapor.get('created_at') else 'Belirtilmemiş'}
🏢 Firma           : {rapor.get('firma', 'Belirtilmemiş')}
🔧 Ekipman Adı     : {rapor.get('ekipman_adi', 'Belirtilmemiş')}
📂 Kategori        : {rapor.get('kategori', 'Belirtilmemiş')}
📁 Alt Kategori    : {rapor.get('alt_kategori', 'Belirtilmemiş')}
📍 Lokasyon        : {rapor.get('lokasyon', 'Belirtilmemiş')}
🏭 Marka/Model     : {rapor.get('marka_model', 'Belirtilmemiş')}
🔢 Seri No         : {rapor.get('seri_no', 'Belirtilmemiş')}
⏱️ Periyot         : {rapor.get('periyot', 'Belirtilmemiş')}
📅 Geçerlilik      : {rapor.get('gecerlilik_tarihi', 'Belirtilmemiş')}
✅ Uygunluk        : {rapor.get('uygunluk', 'Belirtilmemiş')}
🏙️ Şehir           : {rapor.get('sehir', 'Belirtilmemiş')}
📝 Proje           : {rapor.get('proje_adi', 'Belirtilmemiş')}
👤 Oluşturan       : {rapor.get('created_by_username', 'Belirtilmemiş')}
📊 Durum           : {rapor.get('durum', 'Aktif')}

═══════════════════════════════════════════════════════════════
📝 AÇIKLAMA:
───────────────────────────────────────────────────────────────
{rapor.get('aciklama', 'Açıklama bulunmamaktadır.')}
═══════════════════════════════════════════════════════════════

Bu dosya Ekipmanİz - Ekipmanın Dijital İzi tarafından 
otomatik olarak oluşturulmuştur.
Tarih: {datetime.now(timezone.utc).strftime('%d.%m.%Y %H:%M:%S')} UTC
"""
                
                bilgi_path = os.path.join(rapor_folder, "bilgi.txt")
                with open(bilgi_path, "w", encoding="utf-8") as f:
                    f.write(bilgi_content)
                
                # Rapora ait dosyaları kopyala (disk fallback + object storage fallback)
                rapor_id = rapor.get("id")
                dosyalar = await db.medya_dosyalari.find({"rapor_id": rapor_id}, {"_id": 0}).to_list(100)

                # Rapor PDF'ini üret ve klasöre koy
                try:
                    from services.rapor_pdf import render_single_pdf
                    pdf_bytes = render_single_pdf(rapor, dosyalar)
                    pdf_name = f"{safe_rapor_no}.pdf"
                    pdf_dest = os.path.join(rapor_folder, pdf_name)
                    with open(pdf_dest, "wb") as f:
                        f.write(pdf_bytes)
                except Exception as _pdf_err:
                    # PDF üretilemezse rapor klasörünü bozma, sadece log
                    print(f"[zip-export] PDF üretilemedi ({rapor_id}): {_pdf_err}")

                from services.object_storage import get_object

                for idx, dosya in enumerate(dosyalar):
                    original_name = dosya.get("dosya_adi", f"dosya_{idx}")
                    # Dosya adını güvenli hale getir
                    safe_name = "".join(c if c.isalnum() or c in ".-_" else "_" for c in original_name)
                    dest_path = os.path.join(rapor_folder, safe_name)

                    # Aynı isimde dosya varsa numara ekle
                    counter = 1
                    base_name, ext = os.path.splitext(safe_name)
                    while os.path.exists(dest_path):
                        dest_path = os.path.join(rapor_folder, f"{base_name}_{counter}{ext}")
                        counter += 1

                    content = None
                    # 1) Diskten okumayı dene
                    disk_path_str = dosya.get("dosya_yolu")
                    if disk_path_str:
                        try:
                            p = Path(disk_path_str)
                            if p.exists():
                                content = p.read_bytes()
                        except Exception:
                            content = None

                    # 2) Object storage fallback
                    if content is None and dosya.get("storage_path"):
                        try:
                            obj = get_object(dosya["storage_path"])
                            if obj:
                                content, _ct = obj
                        except Exception:
                            content = None

                    if content is None:
                        # Kaynak erişilemez — bu medyayı atla ama rapor klasörünü bozma
                        continue

                    with open(dest_path, "wb") as f:
                        f.write(content)
        
        # ZIP dosyası oluştur
        zip_buffer = io.BytesIO()
        
        with zipfile.ZipFile(zip_buffer, 'w', zipfile.ZIP_DEFLATED) as zip_file:
            for root, dirs, files in os.walk(temp_dir):
                for file in files:
                    file_path = os.path.join(root, file)
                    arcname = os.path.relpath(file_path, temp_dir)
                    zip_file.write(file_path, arcname)
        
        zip_buffer.seek(0)
        
        # Dosya adı oluştur - kategori sayısını da ekle
        now = datetime.now(timezone.utc)
        username = current_user.get("username", "user")
        kategori_count = len(kategori_raporlar)
        rapor_count = len(raporlar)
        zip_filename = f"Raporlar_{kategori_count}Kategori_{rapor_count}Rapor_{now.strftime('%Y%m%d_%H%M')}.zip"
        
        return StreamingResponse(
            zip_buffer,
            media_type="application/zip",
            headers={
                "Content-Disposition": f'attachment; filename="{zip_filename}"',
                "Content-Type": "application/zip"
            }
        )
        
    finally:
        # Geçici klasörü temizle
        shutil.rmtree(temp_dir, ignore_errors=True)


# Proje bazlı ZIP Export - Projeye ait tüm raporları ve medyaları indir
@router.get("/proje-zip-export/{proje_id}")
async def proje_zip_export(
    proje_id: str,
    current_user: dict = Depends(get_current_user)
):
    """
    Belirli bir projeye ait tüm raporları ve medya dosyalarını 
    kategoriye ve rapor numarasına göre gruplandırılmış ZIP olarak indirir.
    
    Yapı:
    ProjeAdi_Raporlar/
    ├── Kategori_A/
    │   ├── RaporNo_001/
    │   │   ├── bilgi.txt
    │   │   ├── resim1.jpg
    │   │   └── rapor.pdf
    │   └── RaporNo_002/
    ├── Kategori_B/
    │   └── RaporNo_003/
    └── proje_ozet.txt
    """
    
    # Proje bilgilerini getir (firma scope'u ile)
    proje = await scoped_proje(current_user, proje_id)
    
    proje_adi = proje.get("proje_adi", "Proje")
    
    # Projeye ait, kullanıcının firmasına ait ve silinmemiş raporlar
    raporlar = await db.raporlar.find(
        apply_firma_scope({"proje_id": proje_id, "is_deleted": {"$ne": True}}, current_user, "firma"),
        {"_id": 0},
    ).to_list(1000)
    
    if not raporlar:
        raise HTTPException(status_code=404, detail="Bu projeye ait rapor bulunamadı")
    
    # Geçici klasör oluştur
    temp_dir = tempfile.mkdtemp()
    
    # Ana proje klasörü - güvenli isim
    safe_proje_adi = "".join(c if c.isalnum() or c in "-_ ()" else "_" for c in proje_adi)
    proje_folder = os.path.join(temp_dir, f"{safe_proje_adi}_Raporlar")
    os.makedirs(proje_folder, exist_ok=True)
    
    try:
        # Raporları kategoriye göre grupla
        kategori_raporlar = {}
        for rapor in raporlar:
            kategori = rapor.get("kategori", "Kategorisiz")
            if kategori not in kategori_raporlar:
                kategori_raporlar[kategori] = []
            kategori_raporlar[kategori].append(rapor)
        
        # İstatistikler için sayaçlar
        toplam_dosya = 0
        toplam_resim = 0
        toplam_pdf = 0
        
        # Her kategori için klasör oluştur
        for kategori, kategori_rapor_listesi in kategori_raporlar.items():
            safe_kategori = "".join(c if c.isalnum() or c in "-_ ()" else "_" for c in kategori)
            kategori_folder = os.path.join(proje_folder, safe_kategori)
            os.makedirs(kategori_folder, exist_ok=True)
            
            # Bu kategorideki her rapor için klasör oluştur
            for rapor in kategori_rapor_listesi:
                rapor_no = rapor.get("rapor_no", f"RAPOR_{rapor.get('id', 'unknown')[:8]}")
                safe_rapor_no = "".join(c if c.isalnum() or c in "-_" else "_" for c in rapor_no)
                rapor_folder = os.path.join(kategori_folder, safe_rapor_no)
                os.makedirs(rapor_folder, exist_ok=True)
                
                # bilgi.txt dosyası oluştur
                bilgi_content = f"""╔══════════════════════════════════════════════════════════════╗
║                    RAPOR BİLGİLERİ                           ║
╚══════════════════════════════════════════════════════════════╝

📋 Rapor No        : {rapor.get('rapor_no', 'Belirtilmemiş')}
📅 Oluşturma Tarihi: {rapor.get('created_at', 'Belirtilmemiş')[:10] if rapor.get('created_at') else 'Belirtilmemiş'}
🏢 Firma           : {rapor.get('firma', 'Belirtilmemiş')}
🔧 Ekipman Adı     : {rapor.get('ekipman_adi', 'Belirtilmemiş')}
📂 Kategori        : {rapor.get('kategori', 'Belirtilmemiş')}
📁 Alt Kategori    : {rapor.get('alt_kategori', 'Belirtilmemiş')}
📍 Lokasyon        : {rapor.get('lokasyon', 'Belirtilmemiş')}
🏭 Marka/Model     : {rapor.get('marka_model', 'Belirtilmemiş')}
🔢 Seri No         : {rapor.get('seri_no', 'Belirtilmemiş')}
⏱️ Periyot         : {rapor.get('periyot', 'Belirtilmemiş')}
📅 Geçerlilik      : {rapor.get('gecerlilik_tarihi', 'Belirtilmemiş')}
✅ Uygunluk        : {rapor.get('uygunluk', 'Belirtilmemiş')}
🏙️ Şehir           : {rapor.get('sehir', 'Belirtilmemiş')}
📝 Proje           : {rapor.get('proje_adi', 'Belirtilmemiş')}
👤 Oluşturan       : {rapor.get('created_by_username', 'Belirtilmemiş')}
📊 Durum           : {rapor.get('durum', 'Aktif')}

═══════════════════════════════════════════════════════════════
📝 AÇIKLAMA:
───────────────────────────────────────────────────────────────
{rapor.get('aciklama', 'Açıklama bulunmamaktadır.')}
═══════════════════════════════════════════════════════════════
"""
                
                bilgi_path = os.path.join(rapor_folder, "bilgi.txt")
                with open(bilgi_path, "w", encoding="utf-8") as f:
                    f.write(bilgi_content)
                
                # Rapora ait medya dosyalarını kopyala (disk + object storage fallback)
                rapor_id = rapor.get("id")
                dosyalar = await db.medya_dosyalari.find({"rapor_id": rapor_id}, {"_id": 0}).to_list(100)

                # Rapor PDF'i
                try:
                    from services.rapor_pdf import render_single_pdf
                    pdf_bytes = render_single_pdf(rapor, dosyalar)
                    pdf_name = f"{safe_rapor_no}.pdf"
                    pdf_dest = os.path.join(rapor_folder, pdf_name)
                    with open(pdf_dest, "wb") as f:
                        f.write(pdf_bytes)
                    toplam_dosya += 1
                    toplam_pdf += 1
                except Exception as _pdf_err:
                    print(f"[proje-zip] PDF üretilemedi ({rapor_id}): {_pdf_err}")

                from services.object_storage import get_object

                for idx, dosya in enumerate(dosyalar):
                    original_name = dosya.get("dosya_adi", f"dosya_{idx}")
                    safe_name = "".join(c if c.isalnum() or c in ".-_" else "_" for c in original_name)
                    dest_path = os.path.join(rapor_folder, safe_name)

                    counter = 1
                    base_name, ext = os.path.splitext(safe_name)
                    while os.path.exists(dest_path):
                        dest_path = os.path.join(rapor_folder, f"{base_name}_{counter}{ext}")
                        counter += 1

                    content = None
                    disk_path_str = dosya.get("dosya_yolu")
                    if disk_path_str:
                        try:
                            p = Path(disk_path_str)
                            if p.exists():
                                content = p.read_bytes()
                        except Exception:
                            content = None

                    if content is None and dosya.get("storage_path"):
                        try:
                            obj = get_object(dosya["storage_path"])
                            if obj:
                                content, _ct = obj
                        except Exception:
                            content = None

                    if content is None:
                        continue

                    with open(dest_path, "wb") as f:
                        f.write(content)
                    toplam_dosya += 1

                    # Dosya türü istatistikleri
                    ext_lower = ext.lower()
                    if ext_lower in ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp']:
                        toplam_resim += 1
                    elif ext_lower == '.pdf':
                        toplam_pdf += 1
        
        # Proje özet dosyası oluştur
        ozet_content = f"""╔══════════════════════════════════════════════════════════════╗
║                    PROJE ÖZETİ                                ║
╚══════════════════════════════════════════════════════════════╝

🏗️ PROJE BİLGİLERİ
───────────────────────────────────────────────────────────────
📁 Proje Adı       : {proje_adi}
🏢 Firma           : {proje.get('firma_adi', 'Belirtilmemiş')}
📍 Lokasyon        : {proje.get('lokasyon', 'Belirtilmemiş')}
📅 Başlangıç       : {proje.get('baslangic_tarihi', 'Belirtilmemiş')}
📅 Bitiş           : {proje.get('bitis_tarihi', 'Belirtilmemiş')}
📊 Durum           : {proje.get('durum', 'Aktif')}

═══════════════════════════════════════════════════════════════
📊 İSTATİSTİKLER
───────────────────────────────────────────────────────────────
📋 Toplam Rapor    : {len(raporlar)}
📂 Kategori Sayısı : {len(kategori_raporlar)}
🖼️ Toplam Resim    : {toplam_resim}
📄 Toplam PDF      : {toplam_pdf}
📁 Toplam Dosya    : {toplam_dosya}

═══════════════════════════════════════════════════════════════
📂 KATEGORİ DAĞILIMI
───────────────────────────────────────────────────────────────
"""
        for kategori, rapor_listesi in kategori_raporlar.items():
            ozet_content += f"• {kategori}: {len(rapor_listesi)} rapor\n"
        
        ozet_content += f"""
═══════════════════════════════════════════════════════════════

Bu dosya Ekipmanİz - Ekipmanın Dijital İzi tarafından 
otomatik olarak oluşturulmuştur.
Tarih: {datetime.now(timezone.utc).strftime('%d.%m.%Y %H:%M:%S')} UTC
İndiren: {current_user.get("username", "user")}
"""
        
        ozet_path = os.path.join(proje_folder, "proje_ozet.txt")
        with open(ozet_path, "w", encoding="utf-8") as f:
            f.write(ozet_content)
        
        # ZIP dosyası oluştur
        zip_buffer = io.BytesIO()
        
        with zipfile.ZipFile(zip_buffer, 'w', zipfile.ZIP_DEFLATED) as zip_file:
            for root, dirs, files in os.walk(temp_dir):
                for file in files:
                    file_path = os.path.join(root, file)
                    arcname = os.path.relpath(file_path, temp_dir)
                    zip_file.write(file_path, arcname)
        
        zip_buffer.seek(0)
        
        # Dosya adı oluştur
        now = datetime.now(timezone.utc)
        zip_filename = f"{safe_proje_adi}_{len(raporlar)}Rapor_{toplam_dosya}Dosya_{now.strftime('%Y%m%d_%H%M')}.zip"
        
        return StreamingResponse(
            zip_buffer,
            media_type="application/zip",
            headers={
                "Content-Disposition": f'attachment; filename="{zip_filename}"',
                "Content-Type": "application/zip"
            }
        )
        
    finally:
        # Geçici klasörü temizle
        shutil.rmtree(temp_dir, ignore_errors=True)



# Migration endpoint - raporu ID ile birlikte oluştur
@router.post("/migrate")
async def migrate_rapor(rapor_data: RaporMigration, current_user: dict = Depends(get_current_user)):
    """Migration için rapor oluştur - ID dahil tüm verilerle"""
    if current_user["role"] != "admin":
        raise HTTPException(status_code=403, detail="Bu işlem için yetkiniz yok")
    
    doc = rapor_data.model_dump()
    
    # Tarihleri ayarla
    if doc.get('created_at') is None:
        doc['created_at'] = datetime.now(timezone.utc).isoformat()
    if doc.get('updated_at') is None:
        doc['updated_at'] = datetime.now(timezone.utc).isoformat()
    
    # Eğer aynı ID'li rapor varsa sil
    await db.raporlar.delete_one({"id": doc['id']})
    
    await db.raporlar.insert_one(doc)
    return {"message": "Rapor aktarıldı", "id": doc['id']}

# Bulk migration endpoint - çoklu rapor aktarımı
@router.post("/migrate-bulk")
async def migrate_raporlar_bulk(raporlar: List[RaporMigration], current_user: dict = Depends(get_current_user)):
    """Migration için toplu rapor aktarımı"""
    if current_user["role"] != "admin":
        raise HTTPException(status_code=403, detail="Bu işlem için yetkiniz yok")
    
    success_count = 0
    for rapor_data in raporlar:
        try:
            doc = rapor_data.model_dump()
            if doc.get('created_at') is None:
                doc['created_at'] = datetime.now(timezone.utc).isoformat()
            if doc.get('updated_at') is None:
                doc['updated_at'] = datetime.now(timezone.utc).isoformat()
            
            await db.raporlar.delete_one({"id": doc['id']})
            await db.raporlar.insert_one(doc)
            success_count += 1
        except Exception as e:
            pass
    
    return {"message": f"{success_count}/{len(raporlar)} rapor aktarıldı", "success_count": success_count}



# ==================== PUBLIC RAPOR GÖRÜNTÜLEME ====================

# Public QR doğrulama yanıtında dönen alanlar (yalnızca doğrulama için gerekenler).
PUBLIC_RAPOR_ALANLARI = (
    "id", "rapor_no", "ekipman_adi", "kategori", "alt_kategori", "seri_no",
    "gecerlilik_tarihi", "uygunluk", "firma",
)
_PUBLIC_GORSEL_UZANTILARI = {"jpg", "jpeg", "png", "webp", "gif"}


@router.get("/public/{rapor_id}")
async def get_public_rapor(rapor_id: str):
    """
    Public QR doğrulama — login gerektirmez.
    Yalnızca doğrulama alanlarını döndürür: rapor no, ekipman türü (kategori/alt kategori) ve adı,
    seri/etiket no, kontrol tarihi, geçerlilik tarihi, sonuç (uygunluk) ve kontrolü yapan firma.
    Görseller süreli imzalı bağlantıyla verilir (PDF ve diğer dosyalar verilmez).
    Silinmiş raporlar 404.
    """
    rapor = await db.raporlar.find_one({"id": rapor_id, "is_deleted": {"$ne": True}}, {"_id": 0})
    if not rapor:
        raise HTTPException(status_code=404, detail="Rapor bulunamadı")

    public = {k: rapor.get(k) for k in PUBLIC_RAPOR_ALANLARI}
    # Kontrol tarihi: raporun oluşturulma tarihi (ayrı bir alan yok)
    public["kontrol_tarihi"] = rapor.get("created_at")

    medya = await db.medya_dosyalari.find(
        {"rapor_id": rapor_id},
        {"_id": 0, "id": 1, "dosya_adi": 1, "dosya_yolu": 1},
    ).to_list(100)
    gorseller = []
    for dosya in medya:
        ad = dosya.get("dosya_adi") or ""
        ext = ad.rsplit(".", 1)[-1].lower() if "." in ad else ""
        filename = os.path.basename((dosya.get("dosya_yolu") or "").replace("\\", "/"))
        if ext in _PUBLIC_GORSEL_UZANTILARI and filename:
            gorseller.append({
                "id": dosya.get("id"),
                "dosya_adi": ad,
                "url": signed_upload_url(filename, PUBLIC_TTL),
            })

    return {
        "rapor": public,
        "medya_dosyalari": gorseller,
    }


@router.get("/public/{rapor_id}/qr")
async def get_rapor_qr_code(rapor_id: str, request: Request):
    """
    Rapor için QR kod oluştur
    QR kod, public rapor görüntüleme sayfasına yönlendirir
    """
    # Rapor var mı kontrol et
    rapor = await db.raporlar.find_one({"id": rapor_id}, {"_id": 0, "id": 1, "rapor_no": 1})
    if not rapor:
        raise HTTPException(status_code=404, detail="Rapor bulunamadı")
    
    # Frontend URL'ini oluştur
    # Request'ten host bilgisini al
    host = request.headers.get("x-forwarded-host") or request.headers.get("host") or "localhost"
    scheme = request.headers.get("x-forwarded-proto") or "https"
    
    # Public rapor sayfası URL'i
    public_url = f"{scheme}://{host}/rapor/{rapor_id}"
    
    # QR kod oluştur
    qr = qrcode.QRCode(
        version=1,
        error_correction=ERROR_CORRECT_M,
        box_size=10,
        border=4,
    )
    qr.add_data(public_url)
    qr.make(fit=True)
    
    # PNG olarak kaydet
    img = qr.make_image(fill_color="black", back_color="white")
    
    # BytesIO'ya yaz
    img_buffer = io.BytesIO()
    img.save(img_buffer, format='PNG')
    img_buffer.seek(0)
    
    return Response(
        content=img_buffer.getvalue(),
        media_type="image/png",
        headers={
            "Content-Disposition": f'inline; filename="rapor_{rapor.get("rapor_no", rapor_id)}_qr.png"'
        }
    )


@router.get("/public/{rapor_id}/share-info")
async def get_rapor_share_info(rapor_id: str, request: Request):
    """
    Rapor paylaşım bilgilerini getir (URL ve QR kod URL)
    """
    rapor = await db.raporlar.find_one({"id": rapor_id}, {"_id": 0, "id": 1, "rapor_no": 1, "ekipman_adi": 1})
    if not rapor:
        raise HTTPException(status_code=404, detail="Rapor bulunamadı")
    
    # URL'leri oluştur
    host = request.headers.get("x-forwarded-host") or request.headers.get("host") or "localhost"
    scheme = request.headers.get("x-forwarded-proto") or "https"
    base_url = f"{scheme}://{host}"
    
    return {
        "rapor_id": rapor_id,
        "rapor_no": rapor.get("rapor_no"),
        "ekipman_adi": rapor.get("ekipman_adi"),
        "public_url": f"{base_url}/rapor/{rapor_id}",
        "qr_code_url": f"{base_url}/api/raporlar/public/{rapor_id}/qr"
    }
