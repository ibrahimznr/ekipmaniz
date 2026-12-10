"""
Metraj saha takibi — gelen malzeme girişi, metraj × gelen karşılaştırması, aynı blok tipine toplu düzeltme.

Uçlar (prefix /api/metraj):
  GET    /saha/secenekler?proje_id=          blok tipleri ve metrajdaki malzeme/çap önerileri
  POST   /gelen-malzeme                      gelen malzeme (mevcut `mek_sevkiyatlar` kaydına, metraj alanlarıyla)
  GET    /gelen-malzeme?proje_id=&blok_tipi=
  DELETE /gelen-malzeme/{id}                 yumuşak silme (sevkiyatla aynı)
  POST   /gelen-malzeme/{id}/foto            irsaliye fotoğrafı (GridFS `metraj_saha`)
  GET    /gelen-malzeme/{id}/foto/{fid}
  GET    /saha-karsilastirma?proje_id=&blok_tipi=
  GET    /kalemler/{id}/benzerler            aynı blok tipindeki diğer listelerde aynı malzeme+çap+birim kalemleri
  POST   /kalemler/{id}/benzerlere-uygula    seçilen her kaleme ayrı düzeltme kaydı (M1 düzeltme akışı)

Firma: okuma `apply_firma_scope` / `scoped_proje`; yazma proje firmasıyla `require_write_firma`.
"""
from __future__ import annotations

import uuid
from datetime import date
from typing import List, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import Response
from motor.motor_asyncio import AsyncIOMotorGridFSBucket
from pydantic import BaseModel, Field

from database import db
from models.mek_sevkiyat import MekSevkiyat, SevkiyatFoto
from routers.auth import get_current_user
from routers.metraj_liste import DuzeltGirdi, _kalem, _liste, duzelt
from services import metraj_saha as saha
from services.metraj_cap import normalize_cap
from services.metraj_liste import BIRIMLER, SEBEP_EN_AZ, kullanici_adi, simdi
from services.permissions import apply_firma_scope, require_permission, require_write_firma, scoped_proje

router = APIRouter(prefix="/metraj", tags=["Metraj — saha takibi"])

FOTO_MAX = 20 * 1024 * 1024
FOTO_TUR = {"jpg": "image/jpeg", "jpeg": "image/jpeg", "png": "image/png", "webp": "image/webp"}


def _kova():
    return AsyncIOMotorGridFSBucket(db, bucket_name=saha.KOVA)


async def _proje(user: dict, proje_id: str) -> dict:
    return await scoped_proje(user, proje_id, {"_id": 0, "id": 1, "proje_adi": 1, "firma_adi": 1})


def _gelen_filtre(proje_id: str, blok_tipi: Optional[str]) -> dict:
    flt = {"proje_id": proje_id, "metraj": {"$type": "object"}, "is_deleted": {"$ne": True},
           "kabul_durumu": {"$ne": "Red"}}
    if blok_tipi is not None:
        flt["metraj.blok_tipi"] = blok_tipi
    return flt


# ------------------------------------------------------------------ seçenekler

@router.get("/saha/secenekler")
async def secenekler(proje_id: str, user: dict = Depends(get_current_user)):
    require_permission(user, "metraj_view")
    await _proje(user, proje_id)
    listeler = await db.metraj_listeleri.find(apply_firma_scope({"proje_id": proje_id}, user),
                                              {"_id": 0, "id": 1, "blok_tipi": 1}).to_list(500)
    ids = [l["id"] for l in listeler]
    cift = {}
    async for k in db.metraj_kalemleri.find(apply_firma_scope({"liste_id": {"$in": ids}}, user),
                                            {"_id": 0, "malzeme": 1, "cap": 1, "birim": 1}):
        a = saha.anahtar(k.get("malzeme"), k.get("cap"), k.get("birim"))
        cift.setdefault(a, {"malzeme": k.get("malzeme"), "cap": k.get("cap") or "", "birim": k.get("birim") or "m"})
    return {"blok_tipleri": sorted({l.get("blok_tipi") or "" for l in listeler} - {""}),
            "kalemler": sorted(cift.values(), key=lambda x: (x["malzeme"].casefold(), x["cap"])),
            "birimler": BIRIMLER, "sebep_onerisi": saha.SEBEP_ONERISI}


# ------------------------------------------------------------------ gelen malzeme

class GelenGirdi(BaseModel):
    proje_id: str
    blok_tipi: str = Field(default="", max_length=40)       # boş = ortak depo
    malzeme: str = Field(min_length=1, max_length=200)
    cap: str = Field(default="", max_length=40)
    miktar: float = Field(gt=0, le=10_000_000)
    birim: str = "m"
    irsaliye_no: str = Field(min_length=1, max_length=80)
    tarih: str = Field(default_factory=lambda: date.today().isoformat(), max_length=10)
    aciklama: str = Field(default="", max_length=1000)


@router.post("/gelen-malzeme")
async def gelen_ekle(body: GelenGirdi, user: dict = Depends(get_current_user)):
    require_permission(user, "metraj_create")
    proje = await _proje(user, body.proje_id)
    firma = require_write_firma(user, proje.get("firma_adi"))
    if body.birim not in BIRIMLER:
        raise HTTPException(422, f"Birim şunlardan biri olmalı: {', '.join(BIRIMLER)}")
    try:
        date.fromisoformat(body.tarih)
    except ValueError:
        raise HTTPException(422, "Tarih YYYY-AA-GG biçiminde olmalı")
    blok = body.blok_tipi.strip()
    doc = MekSevkiyat(
        id=str(uuid.uuid4()), proje_id=body.proje_id, tarih=body.tarih, irsaliye_no=body.irsaliye_no.strip(),
        miktar=body.miktar, birim=body.birim, belge_kontrolu="OnayKalemiYok", kabul_durumu="Kabul",
        teslim_alan=kullanici_adi(user), aciklama=body.aciklama.strip() or None,
        metraj={"malzeme": " ".join(body.malzeme.split()), "cap": normalize_cap(body.cap), "blok_tipi": blok,
                "ortak_depo": not blok},
        firma_adi=firma, created_by=user.get("email"),
    ).model_dump()
    await db.mek_sevkiyatlar.insert_one(dict(doc))
    return doc


@router.get("/gelen-malzeme")
async def gelen_listele(proje_id: str, blok_tipi: Optional[str] = Query(default=None),
                        user: dict = Depends(get_current_user)):
    require_permission(user, "metraj_view")
    await _proje(user, proje_id)
    flt = _gelen_filtre(proje_id, blok_tipi)
    flt.pop("kabul_durumu")
    return await db.mek_sevkiyatlar.find(apply_firma_scope(flt, user), {"_id": 0}).sort(
        [("tarih", -1), ("created_at", -1)]).to_list(5000)


async def _gelen(gid: str, user: dict) -> dict:
    d = await db.mek_sevkiyatlar.find_one(apply_firma_scope(
        {"id": gid, "metraj": {"$type": "object"}, "is_deleted": {"$ne": True}}, user), {"_id": 0})
    if not d:
        raise HTTPException(404, "Gelen malzeme kaydı bulunamadı")
    return d


@router.delete("/gelen-malzeme/{gid}")
async def gelen_sil(gid: str, user: dict = Depends(get_current_user)):
    require_permission(user, "metraj_create")
    d = await _gelen(gid, user)
    require_write_firma(user, d.get("firma_adi"))
    await db.mek_sevkiyatlar.update_one({"id": gid, "firma_adi": d.get("firma_adi")},
                                        {"$set": {"is_deleted": True, "updated_at": simdi()}})
    return {"ok": True}


@router.post("/gelen-malzeme/{gid}/foto")
async def gelen_foto(gid: str, dosya: UploadFile = File(...), tur: str = Form("irsaliye"),
                     user: dict = Depends(get_current_user)):
    require_permission(user, "metraj_create")
    d = await _gelen(gid, user)
    firma = require_write_firma(user, d.get("firma_adi"))
    ext = (dosya.filename or "foto.jpg").rsplit(".", 1)[-1].lower()
    if ext not in FOTO_TUR:
        raise HTTPException(400, "JPG/PNG/WEBP kabul edilir")
    icerik = await dosya.read(FOTO_MAX + 1)
    if len(icerik) > FOTO_MAX:
        raise HTTPException(413, "Fotoğraf 20 MB'dan büyük olamaz")
    oid = await _kova().upload_from_stream(dosya.filename or f"irsaliye.{ext}", icerik,
                                           metadata={"mime": FOTO_TUR[ext], "firma_adi": firma, "sevkiyat_id": gid})
    foto = SevkiyatFoto(file_id=str(uuid.uuid4()), storage_path=f"gridfs:{saha.KOVA}:{oid}",
                        dosya_adi=dosya.filename, tur=tur if tur in ("irsaliye", "etiket", "diger") else "irsaliye"
                        ).model_dump()
    await db.mek_sevkiyatlar.update_one({"id": gid, "firma_adi": d.get("firma_adi")},
                                        {"$push": {"fotolar": foto}, "$set": {"updated_at": simdi()}})
    return foto


@router.get("/gelen-malzeme/{gid}/foto/{fid}")
async def gelen_foto_getir(gid: str, fid: str, user: dict = Depends(get_current_user)):
    require_permission(user, "metraj_view")
    d = await _gelen(gid, user)
    foto = next((f for f in d.get("fotolar") or [] if f.get("file_id") == fid), None)
    if not foto or not str(foto.get("storage_path")).startswith("gridfs:"):
        raise HTTPException(404, "Fotoğraf bulunamadı")
    icerik, mime = await saha.foto_oku(foto["storage_path"])
    if icerik is None:
        raise HTTPException(404, "Fotoğraf bulunamadı")
    return Response(icerik, media_type=mime, headers={"Cache-Control": "private, max-age=86400"})


# ------------------------------------------------------------------ karşılaştırma

@router.get("/saha-karsilastirma")
async def karsilastirma(proje_id: str, blok_tipi: Optional[str] = Query(default=None),
                        user: dict = Depends(get_current_user)):
    require_permission(user, "metraj_view")
    proje = await _proje(user, proje_id)
    lflt = {"proje_id": proje_id}
    if blok_tipi is not None:
        lflt["blok_tipi"] = blok_tipi
    listeler = await db.metraj_listeleri.find(apply_firma_scope(lflt, user), {"_id": 0}).to_list(500)
    kalemler = await db.metraj_kalemleri.find(
        apply_firma_scope({"liste_id": {"$in": [l["id"] for l in listeler]}}, user), {"_id": 0}).to_list(50000)
    gelenler = await db.mek_sevkiyatlar.find(apply_firma_scope(_gelen_filtre(proje_id, blok_tipi), user),
                                             {"_id": 0}).to_list(20000)
    is_kalemleri = await db.mek_is_kalemleri.find(
        apply_firma_scope({"proje_id": proje_id, "is_deleted": {"$ne": True}}, user, "firma_adi"),
        {"_id": 0, "id": 1, "grup": 1}).to_list(2000)
    kayitlar = await db.mek_imalat_kayitlari.find(
        apply_firma_scope({"proje_id": proje_id, "is_deleted": {"$ne": True}}, user, "firma_adi"),
        {"_id": 0, "is_kalemi_id": 1, "durum": 1, "yuzde": 1}).to_list(50000)
    ilerleme = saha.imalat_ilerlemesi(is_kalemleri, kayitlar)
    satirlar = saha.karsilastir(listeler, kalemler, gelenler, ilerleme)
    tum_bloklar = await db.metraj_listeleri.distinct("blok_tipi", apply_firma_scope({"proje_id": proje_id}, user))
    return {
        "proje": {"id": proje["id"], "proje_adi": proje.get("proje_adi") or ""},
        "blok_tipi": blok_tipi, "blok_tipleri": sorted(b for b in tum_bloklar if b), "ilerleme": ilerleme,
        "satirlar": satirlar, "sebep_onerisi": saha.SEBEP_ONERISI,
        "ozet": {"kirmizi": sum(1 for s in satirlar if (s["uyari"] or {}).get("seviye") == "kirmizi"),
                 "sari": sum(1 for s in satirlar if (s["uyari"] or {}).get("seviye") == "sari"),
                 "satir": len(satirlar)},
        "esikler": {"kirmizi_oran": saha.KIRMIZI_ORAN, "sari_oran": saha.SARI_ORAN,
                    "ilerleme_esik": saha.ILERLEME_ESIK},
    }


# ------------------------------------------------------------------ aynı blok tipine uygula

async def _benzerler(kalem: dict, liste: dict, user: dict) -> List[dict]:
    blok = (liste.get("blok_tipi") or "").strip()
    if not blok:
        return []
    a = saha.anahtar(kalem.get("malzeme"), kalem.get("cap"), kalem.get("birim"))
    listeler = await db.metraj_listeleri.find(
        apply_firma_scope({"blok_tipi": blok, "id": {"$ne": liste["id"]}}, user), {"_id": 0}).to_list(500)
    lmap = {l["id"]: l for l in listeler}
    projeler = {p["id"]: p.get("proje_adi") or "" async for p in db.projeler.find(
        {"id": {"$in": list({l.get("proje_id") for l in listeler if l.get("proje_id")})}}, {"_id": 0, "id": 1, "proje_adi": 1})}
    out = []
    async for k in db.metraj_kalemleri.find(apply_firma_scope({"liste_id": {"$in": list(lmap)}}, user), {"_id": 0}):
        if saha.anahtar(k.get("malzeme"), k.get("cap"), k.get("birim")) != a:
            continue
        if (k.get("bolum") or "").strip().casefold() != (kalem.get("bolum") or "").strip().casefold():
            continue
        l = lmap[k["liste_id"]]
        out.append({"kalem_id": k["id"], "liste_id": l["id"], "liste_baslik": l.get("baslik") or "",
                    "proje_adi": projeler.get(l.get("proje_id"), ""), "sistem": l.get("sistem") or "",
                    "blok_tipi": l.get("blok_tipi"), "durum": l.get("durum"), "bolum": k.get("bolum") or "",
                    "proje_miktari": k.get("proje_miktari"), "duzeltilmis_miktar": k.get("duzeltilmis_miktar"),
                    "gecerli_miktar": k.get("gecerli_miktar"), "guven": k.get("guven")})
    out.sort(key=lambda x: (x["proje_adi"].casefold(), x["liste_baslik"].casefold()))
    return out


@router.get("/kalemler/{kalem_id}/benzerler")
async def benzerler(kalem_id: str, user: dict = Depends(get_current_user)):
    require_permission(user, "metraj_view")
    kalem = await _kalem(kalem_id, user)
    liste = await _liste(kalem["liste_id"], user)
    return {"blok_tipi": liste.get("blok_tipi") or "", "benzerler": await _benzerler(kalem, liste, user)}


class BenzerGirdi(BaseModel):
    kalem_idler: List[str] = Field(min_length=1, max_length=200)
    duzeltilmis_miktar: float = Field(ge=0)
    sebep: str = Field(max_length=500)


@router.post("/kalemler/{kalem_id}/benzerlere-uygula")
async def benzerlere_uygula(kalem_id: str, body: BenzerGirdi, user: dict = Depends(get_current_user)):
    """Bir bloğun gerçek imalat ölçüsünü aynı blok tipindeki diğer listelere uygular; her kaleme ayrı düzeltme."""
    if len(body.sebep.strip()) < SEBEP_EN_AZ:
        raise HTTPException(422, f"Düzeltme sebebi zorunlu (en az {SEBEP_EN_AZ} karakter)")
    kalem = await _kalem(kalem_id, user)
    liste = await _liste(kalem["liste_id"], user)
    adaylar = {b["kalem_id"]: b for b in await _benzerler(kalem, liste, user)}
    sebep = f"{body.sebep.strip()} — {liste.get('baslik') or 'kaynak liste'} ({liste.get('blok_tipi')}) ölçüsünden uygulandı"
    sonuc = []
    for kid in dict.fromkeys(body.kalem_idler):
        if kid not in adaylar:
            sonuc.append({"kalem_id": kid, "ok": False, "hata": "Aynı blok tipinde eşleşen kalem değil"})
            continue
        try:
            r = await duzelt(kid, DuzeltGirdi(id=str(uuid.uuid4()), sebep=sebep,
                                              duzeltilmis_miktar=body.duzeltilmis_miktar), user)
            sonuc.append({"kalem_id": kid, "liste_id": adaylar[kid]["liste_id"], "ok": True,
                          "kayit": len(r.get("kayitlar") or [])})
        except HTTPException as e:
            sonuc.append({"kalem_id": kid, "ok": False, "hata": e.detail if isinstance(e.detail, str) else "Uygulanamadı"})
    return {"uygulanan": sum(1 for s in sonuc if s["ok"]), "sonuc": sonuc}

