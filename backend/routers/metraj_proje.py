"""Metraj listesi — "Projeden hesapla" okuma adımı (M3): /api/metraj/...

Bu adımda yalnızca dosya okunur, geometri/yazılar saklanır ve gösterilir. Çap atama ve metraj üretimi M4'te.

Uçlar
  GET  /metraj/proje-okuma/destek                     DWG çevirici var mı, en büyük dosya
  POST /metraj/listeler/{id}/proje-dosyalari          DXF/DWG yükle → 202; okuma ARKA PLANDA (ayrı süreç)
  GET  /metraj/listeler/{id}/proje-dosyalari          proje revizyonları (eski okumalar silinmez) + aktif
  PUT  /metraj/listeler/{id}/proje-dosyalari/aktif    listenin kullanacağı revizyonu seç
  GET  /metraj/proje-okumalari/{id}                   durum, ilerleme, katman özeti
  GET  /metraj/proje-okumalari/{id}/onizleme          sadeleştirilmiş çizim (gzip JSON)
  PUT  /metraj/proje-okumalari/{id}/birim             "Bu ölçü sahada kaç metre?" → birim katsayısı (listeye de yazılır)
  PUT  /metraj/proje-okumalari/{id}/alanlar           plan (ölçekli) / şema (ölçeksiz) alanları + katman başına alan özeti

Yetki: görme metraj_view; yükleme/birim/alan metraj_create. Firma: okuma her zaman bağlı listenin firmasıyla yazılır
(`require_write_firma`); okumada `apply_firma_scope`; başka firmanın id'si → 404.
Geometri Mongo belgesine gömülmez (16 MB sınırı): GridFS 'metraj_proje' kovasında; belgede yalnızca referans.
"""
from __future__ import annotations

import asyncio
import hashlib
import uuid
from typing import List, Optional

from bson import ObjectId
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field

from database import db
from routers.auth import get_current_user
from services import metraj_proje as servis
from services import metraj_proje_okuyucu as okuyucu
from services.metraj_liste import kullanici_adi, simdi
from services.permissions import apply_firma_scope, require_permission, require_write_firma

router = APIRouter(prefix="/metraj", tags=["Metraj — Projeden hesapla"])

MAX_BOYUT = 200 * 1024 * 1024
PARCA = 1024 * 1024
ALAN_TURLERI = ("plan", "sema")
_LISTE_ALANLARI = {"_id": 0, "id": 1, "firma_adi": 1, "proje_id": 1, "proje_okuma_id": 1, "birim_katsayisi": 1,
                   "durum": 1}
_OZETSIZ = {"_id": 0, "ozet.katmanlar": 0, "ozet.belirsiz_ornekler": 0, "alan_ozeti": 0}


async def _liste(liste_id: str, user: dict) -> dict:
    liste = await db.metraj_listeleri.find_one(apply_firma_scope({"id": liste_id}, user), _LISTE_ALANLARI)
    if not liste:
        raise HTTPException(404, "Metraj listesi bulunamadı")
    return liste


async def _okuma(okuma_id: str, user: dict, projeksiyon: Optional[dict] = None) -> dict:
    d = await db.metraj_proje_okumalari.find_one(apply_firma_scope({"id": okuma_id}, user), projeksiyon or {"_id": 0})
    if not d:
        raise HTTPException(404, "Proje okuması bulunamadı")
    return d


def _destek() -> dict:
    return {"dwg": bool(okuyucu.dwg2dxf_yolu()), "max_mb": MAX_BOYUT // (1024 * 1024),
            "dwg_mesaji": None if okuyucu.dwg2dxf_yolu() else okuyucu.DWG_ELLE_MESAJI}


@router.get("/proje-okuma/destek")
async def destek(user: dict = Depends(get_current_user)):
    require_permission(user, "metraj_view")
    return _destek()


@router.post("/listeler/{liste_id}/proje-dosyalari", status_code=202)
async def dosya_yukle(liste_id: str, dosya: UploadFile = File(...), user: dict = Depends(get_current_user)):
    require_permission(user, "metraj_create")
    liste = await _liste(liste_id, user)
    firma = require_write_firma(user, liste["firma_adi"])
    ad = (dosya.filename or "proje.dxf").replace("\\", "/").split("/")[-1][:200]
    uzanti = ad.lower().rsplit(".", 1)[-1] if "." in ad else ""
    ilk = await dosya.read(PARCA)
    if not ilk:
        raise HTTPException(422, "Dosya boş")
    if okuyucu.dwg_mi(ad, ilk):
        tur = "dwg"
        if not okuyucu.dwg2dxf_yolu():
            raise HTTPException(422, okuyucu.DWG_ELLE_MESAJI)
    elif uzanti == "dxf" or ilk[:22].startswith(b"AutoCAD Binary DXF"):
        tur = "dxf"
    else:
        raise HTTPException(422, "Yalnızca DXF ya da DWG dosyası yüklenebilir")

    okuma_id = str(uuid.uuid4())
    kova = servis.kova(db)
    yukleme = kova.open_upload_stream(ad, metadata={"okuma_id": okuma_id, "firma_adi": firma, "tur": "kaynak"})
    sha = hashlib.sha256()
    boyut = 0
    parca = ilk
    try:
        while parca:
            boyut += len(parca)
            if boyut > MAX_BOYUT:
                raise HTTPException(413, f"Dosya {MAX_BOYUT // (1024 * 1024)} MB'tan büyük olamaz")
            sha.update(parca)
            await yukleme.write(parca)
            parca = await dosya.read(PARCA)
        await yukleme.close()
    except BaseException:
        await yukleme.abort()
        raise

    onceki = await db.metraj_proje_okumalari.find(
        {"liste_id": liste_id, "firma_adi": firma}, {"_id": 0, "revizyon_no": 1}).sort("revizyon_no", -1).to_list(1)
    revizyon = (onceki[0]["revizyon_no"] + 1) if onceki else 1
    aktif = None
    if liste.get("proje_okuma_id"):
        aktif = await db.metraj_proje_okumalari.find_one({"id": liste["proje_okuma_id"], "firma_adi": firma},
                                                         {"_id": 0, "birim_katsayisi": 1, "birim_dogrulama": 1})
    belge = {
        "id": okuma_id, "liste_id": liste_id, "proje_id": liste.get("proje_id"), "firma_adi": firma,
        "revizyon_no": revizyon, "dosya_adi": ad, "tur": tur, "boyut": boyut, "sha256": sha.hexdigest(),
        "kaynak_dosya_id": str(yukleme._id),
        "durum": "bekliyor", "ilerleme": 0, "asama": "Kuyrukta", "hata": None,
        "birim_katsayisi": None, "birim_dogrulama": None, "alanlar": [], "alan_ozeti": None,
        "yukleyen": user.get("id"), "yukleyen_adi": kullanici_adi(user), "tarih": simdi(),
    }
    if aktif and aktif.get("birim_katsayisi"):
        belge["birim_katsayisi"] = aktif["birim_katsayisi"]
        belge["birim_dogrulama"] = {**(aktif.get("birim_dogrulama") or {}), "kaynak": "onceki_revizyon"}
    await db.metraj_proje_okumalari.insert_one(dict(belge))
    servis.is_baslat(db, okuma_id)
    belge.pop("_id", None)
    return belge


@router.get("/listeler/{liste_id}/proje-dosyalari")
async def revizyonlar(liste_id: str, user: dict = Depends(get_current_user)):
    require_permission(user, "metraj_view")
    liste = await _liste(liste_id, user)
    kayitlar = await db.metraj_proje_okumalari.find(
        apply_firma_scope({"liste_id": liste_id}, user), _OZETSIZ).sort("revizyon_no", -1).to_list(200)
    return {"aktif_id": liste.get("proje_okuma_id"), "birim_katsayisi": liste.get("birim_katsayisi"),
            "revizyonlar": kayitlar, "destek": _destek()}


class AktifGirdi(BaseModel):
    okuma_id: str


@router.put("/listeler/{liste_id}/proje-dosyalari/aktif")
async def aktif_sec(liste_id: str, body: AktifGirdi, user: dict = Depends(get_current_user)):
    require_permission(user, "metraj_create")
    liste = await _liste(liste_id, user)
    require_write_firma(user, liste["firma_adi"])
    okuma = await _okuma(body.okuma_id, user, {"_id": 0, "liste_id": 1, "durum": 1, "birim_katsayisi": 1})
    if okuma["liste_id"] != liste_id:
        raise HTTPException(404, "Proje okuması bulunamadı")
    if okuma["durum"] != "hazir":
        raise HTTPException(409, "Yalnızca okuması tamamlanmış bir revizyon seçilebilir")
    await db.metraj_listeleri.update_one({"id": liste_id, "firma_adi": liste["firma_adi"]}, {"$set": {
        "proje_okuma_id": body.okuma_id, "birim_katsayisi": okuma.get("birim_katsayisi")}})
    return {"ok": True}


@router.get("/proje-okumalari/{okuma_id}")
async def okuma_getir(okuma_id: str, user: dict = Depends(get_current_user)):
    require_permission(user, "metraj_view")
    return await _okuma(okuma_id, user)


@router.get("/proje-okumalari/{okuma_id}/onizleme")
async def onizleme(okuma_id: str, user: dict = Depends(get_current_user)):
    require_permission(user, "metraj_view")
    d = await _okuma(okuma_id, user, {"_id": 0, "durum": 1, "onizleme_dosya_id": 1})
    if d.get("durum") != "hazir" or not d.get("onizleme_dosya_id"):
        raise HTTPException(409, "Dosya henüz işlenmedi")
    akis = await servis.kova(db).open_download_stream(ObjectId(d["onizleme_dosya_id"]))
    icerik = await akis.read()
    return Response(icerik, media_type="application/json",
                    headers={"Content-Encoding": "gzip", "Cache-Control": "private, max-age=86400"})


class BirimGirdi(BaseModel):
    olcu_birim: float = Field(gt=0)          # çizimdeki uzunluk (çizim birimi)
    saha_metre: float = Field(gt=0, le=10000)
    cizgi: Optional[List[float]] = Field(default=None, min_length=4, max_length=4)


@router.put("/proje-okumalari/{okuma_id}/birim")
async def birim_kaydet(okuma_id: str, body: BirimGirdi, user: dict = Depends(get_current_user)):
    require_permission(user, "metraj_create")
    okuma = await _okuma(okuma_id, user, {"_id": 0, "liste_id": 1, "firma_adi": 1, "durum": 1})
    require_write_firma(user, okuma["firma_adi"])
    if okuma["durum"] != "hazir":
        raise HTTPException(409, "Dosya henüz işlenmedi")
    katsayi = body.saha_metre / body.olcu_birim
    if not 1e-6 <= katsayi <= 100:
        raise HTTPException(422, "Birim katsayısı makul değil; ölçüyü ve metre değerini kontrol edin")
    dogrulama = {"olcu_birim": body.olcu_birim, "saha_metre": body.saha_metre, "cizgi": body.cizgi,
                 "kaynak": "kullanici", "kullanici": user.get("id"), "kullanici_adi": kullanici_adi(user),
                 "tarih": simdi()}
    await db.metraj_proje_okumalari.update_one({"id": okuma_id, "firma_adi": okuma["firma_adi"]}, {"$set": {
        "birim_katsayisi": katsayi, "birim_dogrulama": dogrulama}})
    await db.metraj_listeleri.update_one(
        {"id": okuma["liste_id"], "firma_adi": okuma["firma_adi"], "proje_okuma_id": okuma_id},
        {"$set": {"birim_katsayisi": katsayi}})
    return await _okuma(okuma_id, user)


class Alan(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()), max_length=64)
    tur: str
    kutu: List[float] = Field(min_length=4, max_length=4)
    ad: str = Field(default="", max_length=80)


class AlanlarGirdi(BaseModel):
    alanlar: List[Alan] = Field(default_factory=list, max_length=200)


def _alan_ozeti_hesapla(paket: bytes, alanlar: list) -> dict:
    return okuyucu.alan_ozeti(okuyucu.geometri_ac(paket), alanlar)


@router.put("/proje-okumalari/{okuma_id}/alanlar")
async def alanlari_kaydet(okuma_id: str, body: AlanlarGirdi, user: dict = Depends(get_current_user)):
    require_permission(user, "metraj_create")
    okuma = await _okuma(okuma_id, user, {"_id": 0, "firma_adi": 1, "durum": 1, "geometri_dosya_id": 1})
    require_write_firma(user, okuma["firma_adi"])
    if okuma["durum"] != "hazir":
        raise HTTPException(409, "Dosya henüz işlenmedi")
    alanlar = []
    for a in body.alanlar:
        if a.tur not in ALAN_TURLERI:
            raise HTTPException(422, "Alan türü 'plan' ya da 'sema' olmalı")
        x1, y1, x2, y2 = a.kutu
        if not (x2 > x1 and y2 > y1):
            raise HTTPException(422, "Alan dikdörtgeni geçersiz")
        alanlar.append({"id": a.id, "tur": a.tur, "kutu": [x1, y1, x2, y2], "ad": a.ad.strip()})
    alan_ozeti = None
    if alanlar:
        akis = await servis.kova(db).open_download_stream(ObjectId(okuma["geometri_dosya_id"]))
        paket = await akis.read()
        alan_ozeti = await asyncio.to_thread(_alan_ozeti_hesapla, paket, alanlar)
    await db.metraj_proje_okumalari.update_one({"id": okuma_id, "firma_adi": okuma["firma_adi"]}, {"$set": {
        "alanlar": alanlar, "alan_ozeti": alan_ozeti, "alan_guncelleyen_adi": kullanici_adi(user),
        "alan_tarih": simdi()}})
    return await _okuma(okuma_id, user)


async def liste_okumalarini_sil(liste_id: str, firma_adi):
    """Liste silinirken bağlı okumaları ve GridFS dosyalarını kaldırır."""
    kova = servis.kova(db)
    async for d in db.metraj_proje_okumalari.find({"liste_id": liste_id, "firma_adi": firma_adi}, {"_id": 0}):
        for alan in ("kaynak_dosya_id", "geometri_dosya_id", "onizleme_dosya_id"):
            if d.get(alan):
                try:
                    await kova.delete(ObjectId(d[alan]))
                except Exception:
                    pass
    await db.metraj_proje_okumalari.delete_many({"liste_id": liste_id, "firma_adi": firma_adi})
