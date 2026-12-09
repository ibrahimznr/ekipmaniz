"""
Mekanik Tesisat Faz 5 — DXF'ten otomatik metraj ve aks ölçülü konum paftası.

Prefix: /api/mek/dxf   Yetki: mek_dxf_view / mek_dxf_create   Firma: proje firması (scoped_proje)

Akış:
  1) POST /isler                (DXF yükle ya da Faz 1 pafta revizyonu seç) → arka planda okunur
     GET  /isler/{id}           ilerleme, katman özeti, katman eşlemesi (kayıtlı + öneri)
  2) PUT  /esleme               proje bazlı katman → rol eşlemesi (aynı projenin tüm bloklarında kullanılır)
  3) POST /isler/{id}/bolgeler/oto, PUT /isler/{id}/bolgeler   kat paftası bölgeleri (+ blok/kat bağlama)
     GET  /isler/{id}/genel     bölge seçimi için bütün çizim (seyreltilmiş)
  4) POST /isler/{id}/hesapla   bölge × tesisat → sonuç (metraj, noktalar, akslar) + önizleme
  5) GET  /sonuclar/{id}[/pdf|/excel|/dxf], POST /sonuclar/{id}/metraj-aktar

Okunan DXF, dosya içeriğinin SHA-256'sı ile sıkıştırılmış JSON olarak object storage'a yazılır
(mek_dxf/onbellek/<sha>.json.gz); aynı dosya tekrar okunmaz. DWG kabul edilmez (açık mesaj).
"""
from __future__ import annotations

import asyncio
import gzip
import hashlib
import json
import uuid
from collections import OrderedDict
from datetime import datetime, timezone
from typing import List, Optional

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field

from database import db
from routers.auth import get_current_user
from services.dxf_metraj import bolge as bolge_mod
from services.dxf_metraj import cikti, hesap, katman, okuyucu
from services.object_storage import get_object, put_object
from services.permissions import (
    apply_firma_scope, has_permission, require_permission, require_write_firma, scoped_proje,
)

router = APIRouter(prefix="/api/mek/dxf", tags=["Mekanik Tesisat — Faz 5 DXF Metraj"])

MAX_BOYUT = 120 * 1024 * 1024
BIRIMLER = ("cm", "mm", "m")


def _simdi() -> str:
    return datetime.now(timezone.utc).isoformat()


def _temiz(d: Optional[dict]) -> Optional[dict]:
    if d:
        d.pop("_id", None)
    return d


def _yazan(user: dict) -> str:
    return user.get("username") or user.get("email") or ""


# ------------------------------------------------------------ önbellek
_BELLEK: "OrderedDict[str, dict]" = OrderedDict()
_BELLEK_MAX = 3


def _onbellek_yolu(sha: str) -> str:
    return f"mek_dxf/onbellek/{sha}.json.gz"


def _veri_yukle(sha: str) -> dict:
    if sha in _BELLEK:
        _BELLEK.move_to_end(sha)
        return _BELLEK[sha]
    got = get_object(_onbellek_yolu(sha))
    if not got:
        raise HTTPException(409, "Okunmuş DXF önbellekte bulunamadı; dosyayı yeniden işleyin")
    veri = json.loads(gzip.decompress(got[0]).decode("utf-8"))
    _BELLEK[sha] = veri
    while len(_BELLEK) > _BELLEK_MAX:
        _BELLEK.popitem(last=False)
    return veri


async def _is_getir(is_id: str, user: dict) -> dict:
    d = await db.mek_dxf_isler.find_one(apply_firma_scope({"id": is_id}, user), {"_id": 0})
    if not d:
        raise HTTPException(404, "DXF işi bulunamadı")
    return d


async def _esleme_getir(proje_id: str, firma_adi) -> dict:
    d = await db.mek_dxf_esleme.find_one({"proje_id": proje_id, "firma_adi": firma_adi}, {"_id": 0})
    return (d or {}).get("esleme") or {}


def _gecerli_esleme(esleme: dict) -> dict:
    return {k: v for k, v in (esleme or {}).items() if v in katman.ROL_KEYS}


# ------------------------------------------------------------ arka plan okuma
async def _isle(is_id: str):
    is_ = await db.mek_dxf_isler.find_one({"id": is_id}, {"_id": 0})
    if not is_:
        return
    try:
        sha = is_["sha256"]
        kayit = await db.mek_dxf_onbellek.find_one({"sha256": sha}, {"_id": 0})
        if kayit and get_object(_onbellek_yolu(sha)):
            ozet = kayit["ozet"]
        else:
            got = get_object(is_["storage_path"])
            if not got:
                raise RuntimeError("Kaynak DXF dosyası storage'da bulunamadı")
            veri_bayt = got[0]
            durum = {"yuzde": 0}

            def ilerleme(y):
                durum["yuzde"] = y

            gorev = asyncio.create_task(asyncio.to_thread(okuyucu.oku, veri_bayt, ilerleme))
            while not gorev.done():
                await db.mek_dxf_isler.update_one({"id": is_id}, {"$set": {"ilerleme": int(durum["yuzde"] * 0.9)}})
                await asyncio.sleep(0.7)
            veri = gorev.result()
            await db.mek_dxf_isler.update_one({"id": is_id}, {"$set": {"ilerleme": 92}})
            sikistirilmis = await asyncio.to_thread(
                lambda: gzip.compress(json.dumps(veri, ensure_ascii=False, separators=(",", ":")).encode("utf-8"), 6))
            if not put_object(_onbellek_yolu(sha), sikistirilmis, "application/gzip"):
                raise RuntimeError("Önbellek storage'a yazılamadı")
            ozet = {
                "katmanlar": [{"ad": k, **veri["sayac"][k]} for k in veri["katmanlar"]],
                "bbox": veri["bbox"],
                "birim_onerisi": okuyucu.birim_onerisi(veri.get("birim_kodu", 0)),
                "eleman": {"seg": len(veri["seg"]), "txt": len(veri["txt"]), "cir": len(veri["cir"]), "ins": len(veri["ins"])},
            }
            await db.mek_dxf_onbellek.update_one(
                {"sha256": sha}, {"$set": {"sha256": sha, "ozet": ozet, "created_at": _simdi()}}, upsert=True)
            _BELLEK[sha] = veri
            while len(_BELLEK) > _BELLEK_MAX:
                _BELLEK.popitem(last=False)
        guncel = {"durum": "hazir", "ilerleme": 100, "ozet": ozet, "updated_at": _simdi()}
        if not is_.get("birim_secildi"):
            guncel["birim"] = ozet.get("birim_onerisi", "cm")
        await db.mek_dxf_isler.update_one({"id": is_id}, {"$set": guncel})
    except okuyucu.DxfOkumaHatasi as e:
        await db.mek_dxf_isler.update_one({"id": is_id}, {"$set": {"durum": "hata", "hata": str(e)}})
    except Exception as e:  # pragma: no cover - beklenmeyen
        await db.mek_dxf_isler.update_one({"id": is_id}, {"$set": {"durum": "hata", "hata": f"DXF işlenemedi: {e}"}})


# ------------------------------------------------------------ uç noktalar
@router.get("/katman-rolleri")
async def katman_rolleri(user: dict = Depends(get_current_user)):
    require_permission(user, "mek_dxf_view")
    return {
        "roller": [{"rol": r, "etiket": e, "grup": g} for r, e, g in katman.ROLLER],
        "tesisatlar": [{"rol": r, "etiket": e} for r, e, g in katman.ROLLER if g == "tesisat"],
        "birimler": list(BIRIMLER),
        "not": cikti.NOT_METNI,
    }


@router.post("/isler", status_code=201)
async def is_olustur(
    background: BackgroundTasks,
    proje_id: str = Form(...),
    birim: Optional[str] = Form(None),
    pafta_id: Optional[str] = Form(None),
    rev_no: Optional[str] = Form(None),
    file: Optional[UploadFile] = File(None),
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_dxf_create")
    proje = await scoped_proje(user, proje_id, {"_id": 0, "firma_adi": 1, "proje_adi": 1})
    firma = require_write_firma(user, proje.get("firma_adi"))
    if birim and birim not in BIRIMLER:
        raise HTTPException(400, "Birim cm, mm ya da m olmalı")

    if file is not None:
        dosya_adi = file.filename or "plan.dxf"
        veri = await file.read()
        if len(veri) > MAX_BOYUT:
            raise HTTPException(413, f"Dosya {MAX_BOYUT // (1024 * 1024)} MB'dan büyük olamaz")
        if okuyucu.dwg_mi(dosya_adi, veri):
            raise HTTPException(400, okuyucu.DWG_MESAJI)
        if not dosya_adi.lower().endswith(".dxf"):
            raise HTTPException(400, "Yalnızca DXF dosyası yüklenebilir. " + okuyucu.DWG_MESAJI)
        sha = hashlib.sha256(veri).hexdigest()
        yol = f"mek_dxf/kaynak/{sha}.dxf"
        if not get_object(yol) and not put_object(yol, veri, "image/vnd.dxf"):
            raise HTTPException(500, "Dosya storage'a yüklenemedi")
        kaynak = {"tur": "yukleme", "dosya_adi": dosya_adi, "boyut": len(veri)}
    elif pafta_id:
        pafta = await db.mek_paftalar.find_one(
            apply_firma_scope({"id": pafta_id, "is_deleted": {"$ne": True}, "proje_id": proje_id}, user), {"_id": 0})
        if not pafta:
            raise HTTPException(404, "Pafta bulunamadı")
        revler = pafta.get("revizyonlar") or []
        rev = next((r for r in revler if r.get("rev_no") == (rev_no or pafta.get("gecerli_rev_no"))), None)
        if not rev:
            raise HTTPException(404, "Revizyon bulunamadı")
        if (rev.get("dosya_turu") or "").lower() == "dwg":
            raise HTTPException(400, okuyucu.DWG_MESAJI)
        if (rev.get("dosya_turu") or "").lower() != "dxf":
            raise HTTPException(400, "Seçilen revizyon bir DXF dosyası değil")
        got = get_object(rev.get("storage_path") or "")
        if not got:
            raise HTTPException(404, "Pafta dosyası storage'da bulunamadı")
        if okuyucu.dwg_mi("", got[0]):
            raise HTTPException(400, okuyucu.DWG_MESAJI)
        sha = hashlib.sha256(got[0]).hexdigest()
        yol = rev["storage_path"]
        kaynak = {"tur": "pafta", "pafta_id": pafta_id, "rev_no": rev["rev_no"], "dosya_adi": rev.get("dosya_adi"),
                  "pafta_adi": pafta.get("pafta_adi"), "boyut": rev.get("boyut")}
    else:
        raise HTTPException(400, "DXF dosyası yükleyin ya da bir pafta revizyonu seçin")

    is_ = {
        "id": str(uuid.uuid4()), "proje_id": proje_id, "firma_adi": firma, "kaynak": kaynak,
        "sha256": sha, "storage_path": yol, "birim": birim or "cm", "birim_secildi": bool(birim),
        "durum": "isleniyor", "ilerleme": 0, "bolgeler": [],
        "created_at": _simdi(), "updated_at": _simdi(), "created_by": _yazan(user),
    }
    await db.mek_dxf_isler.insert_one(dict(is_))
    background.add_task(_isle, is_["id"])
    return is_


@router.get("/isler")
async def isleri_listele(proje_id: Optional[str] = None, user: dict = Depends(get_current_user)):
    require_permission(user, "mek_dxf_view")
    flt = {}
    if proje_id:
        flt["proje_id"] = proje_id
    docs = await db.mek_dxf_isler.find(apply_firma_scope(flt, user), {"_id": 0}).sort("created_at", -1).to_list(200)
    for d in docs:
        d.pop("ozet", None)
    return docs


@router.get("/isler/{is_id}")
async def is_detay(is_id: str, user: dict = Depends(get_current_user)):
    require_permission(user, "mek_dxf_view")
    is_ = await _is_getir(is_id, user)
    if is_.get("durum") == "hazir":
        kayitli = await _esleme_getir(is_["proje_id"], is_.get("firma_adi"))
        adlar = [k["ad"] for k in is_["ozet"]["katmanlar"]]
        is_["esleme"] = katman.esleme_hazirla(adlar, kayitli)
        is_["esleme_tam"] = bool(kayitli) and all(a in kayitli for a in adlar)
    return is_


class IsGuncelle(BaseModel):
    birim: Optional[str] = None


@router.put("/isler/{is_id}")
async def is_guncelle(is_id: str, body: IsGuncelle, user: dict = Depends(get_current_user)):
    require_permission(user, "mek_dxf_create")
    is_ = await _is_getir(is_id, user)
    guncel = {"updated_at": _simdi()}
    if body.birim:
        if body.birim not in BIRIMLER:
            raise HTTPException(400, "Birim cm, mm ya da m olmalı")
        guncel.update(birim=body.birim, birim_secildi=True)
    await db.mek_dxf_isler.update_one({"id": is_["id"]}, {"$set": guncel})
    return {**is_, **guncel}


@router.delete("/isler/{is_id}")
async def is_sil(is_id: str, user: dict = Depends(get_current_user)):
    require_permission(user, "mek_dxf_create")
    is_ = await _is_getir(is_id, user)
    await db.mek_dxf_isler.delete_one({"id": is_["id"]})
    await db.mek_dxf_sonuclar.delete_many({"is_id": is_["id"]})
    return {"ok": True}


class EslemeGirdi(BaseModel):
    proje_id: str
    esleme: dict = Field(default_factory=dict)


@router.get("/esleme")
async def esleme_oku(proje_id: str = Query(...), user: dict = Depends(get_current_user)):
    require_permission(user, "mek_dxf_view")
    proje = await scoped_proje(user, proje_id, {"_id": 0, "firma_adi": 1})
    return {"proje_id": proje_id, "esleme": await _esleme_getir(proje_id, proje.get("firma_adi"))}


@router.put("/esleme")
async def esleme_kaydet(body: EslemeGirdi, user: dict = Depends(get_current_user)):
    """Gönderilen katmanlar mevcut proje eşlemesine eklenir/güncellenir (başka DXF'lerin katmanları silinmez)."""
    require_permission(user, "mek_dxf_create")
    proje = await scoped_proje(user, body.proje_id, {"_id": 0, "firma_adi": 1})
    firma = require_write_firma(user, proje.get("firma_adi"))
    gecersiz = [k for k, v in body.esleme.items() if v not in katman.ROL_KEYS]
    if gecersiz:
        raise HTTPException(400, f"Geçersiz rol: {', '.join(gecersiz[:5])}")
    mevcut = await _esleme_getir(body.proje_id, firma)
    yeni = {**mevcut, **body.esleme}
    await db.mek_dxf_esleme.update_one(
        {"proje_id": body.proje_id, "firma_adi": firma},
        {"$set": {"proje_id": body.proje_id, "firma_adi": firma, "esleme": yeni,
                  "updated_at": _simdi(), "updated_by": _yazan(user)}},
        upsert=True,
    )
    return {"proje_id": body.proje_id, "esleme": yeni}


async def _hazir_veri(is_id: str, user: dict):
    is_ = await _is_getir(is_id, user)
    if is_.get("durum") != "hazir":
        raise HTTPException(409, "DXF henüz işlenmedi")
    veri = await asyncio.to_thread(_veri_yukle, is_["sha256"])
    esleme = _gecerli_esleme(await _esleme_getir(is_["proje_id"], is_.get("firma_adi")))
    return is_, veri, esleme


@router.get("/isler/{is_id}/genel")
async def genel(is_id: str, user: dict = Depends(get_current_user)):
    require_permission(user, "mek_dxf_view")
    is_, veri, esleme = await _hazir_veri(is_id, user)
    return await asyncio.to_thread(cikti.genel_onizleme, veri, esleme)


@router.post("/isler/{is_id}/bolgeler/oto")
async def bolgeleri_bul(is_id: str, user: dict = Depends(get_current_user)):
    require_permission(user, "mek_dxf_create")
    is_, veri, esleme = await _hazir_veri(is_id, user)
    if not esleme:
        raise HTTPException(400, "Önce katman eşlemesini kaydedin")
    bolgeler = await asyncio.to_thread(bolge_mod.bolgeleri_bul, veri, esleme, is_.get("birim", "cm"))
    # Önceki bağlamaları (ada göre) koru
    eski = {b.get("ad"): b for b in is_.get("bolgeler") or []}
    for b in bolgeler:
        if b["ad"] in eski:
            b["blok_id"] = eski[b["ad"]].get("blok_id")
            b["kat_kod"] = eski[b["ad"]].get("kat_kod")
    await db.mek_dxf_isler.update_one({"id": is_["id"]}, {"$set": {"bolgeler": bolgeler, "updated_at": _simdi()}})
    return {"bolgeler": bolgeler}


class Bolge(BaseModel):
    id: str
    ad: str = Field(min_length=1, max_length=120)
    kutu: List[float] = Field(min_length=4, max_length=4)
    blok_id: Optional[str] = None
    kat_kod: Optional[str] = None
    kat_kodu_tahmini: Optional[str] = None
    oto: bool = False


class Bolgeler(BaseModel):
    bolgeler: List[Bolge]


@router.put("/isler/{is_id}/bolgeler")
async def bolgeleri_kaydet(is_id: str, body: Bolgeler, user: dict = Depends(get_current_user)):
    require_permission(user, "mek_dxf_create")
    is_ = await _is_getir(is_id, user)
    bloklar = {b["id"]: b async for b in db.mek_bloklar.find(
        apply_firma_scope({"proje_id": is_["proje_id"], "is_deleted": {"$ne": True}}, user), {"_id": 0, "id": 1, "katlar": 1})}
    liste = []
    for b in body.bolgeler:
        d = b.model_dump()
        k = d["kutu"]
        d["kutu"] = [min(k[0], k[2]), min(k[1], k[3]), max(k[0], k[2]), max(k[1], k[3])]
        if d["blok_id"] and d["blok_id"] not in bloklar:
            raise HTTPException(400, "Blok bu projeye ait değil")
        if d["blok_id"] and d["kat_kod"] and d["kat_kod"] not in {kk.get("kod") for kk in bloklar[d["blok_id"]].get("katlar") or []}:
            raise HTTPException(400, f"Kat {d['kat_kod']} seçilen blokta yok")
        liste.append(d)
    await db.mek_dxf_isler.update_one({"id": is_["id"]}, {"$set": {"bolgeler": liste, "updated_at": _simdi()}})
    return {"bolgeler": liste}


class HesapGirdi(BaseModel):
    bolge_id: str
    tesisat: str
    kat_sayisi: Optional[int] = Field(default=None, ge=1, le=200)
    kat_yuksekligi_m: Optional[float] = Field(default=None, gt=0, le=20)


async def _bilgi(is_: dict, bolge: dict) -> dict:
    proje = await db.projeler.find_one({"id": is_["proje_id"]}, {"_id": 0, "proje_adi": 1})
    bilgi = {"proje": (proje or {}).get("proje_adi"), "blok": None, "kat": bolge.get("ad"), "kot": None,
             "kaynak": (is_.get("kaynak") or {}).get("dosya_adi")}
    if bolge.get("blok_id"):
        blok = await db.mek_bloklar.find_one({"id": bolge["blok_id"]}, {"_id": 0, "blok_adi": 1, "katlar": 1})
        if blok:
            bilgi["blok"] = blok.get("blok_adi")
            kat = next((k for k in blok.get("katlar") or [] if k.get("kod") == bolge.get("kat_kod")), None)
            if kat:
                bilgi["kat"] = kat.get("ad") or bilgi["kat"]
                if kat.get("kot") is not None:
                    bilgi["kot"] = f"{kat['kot']:+.2f} m"
    return bilgi


@router.post("/isler/{is_id}/hesapla")
async def hesapla(is_id: str, body: HesapGirdi, user: dict = Depends(get_current_user)):
    require_permission(user, "mek_dxf_create")
    if body.tesisat not in katman.TESISAT_ROLLERI:
        raise HTTPException(400, "Geçersiz tesisat türü")
    is_, veri, esleme = await _hazir_veri(is_id, user)
    if body.tesisat not in esleme.values():
        raise HTTPException(400, "Bu tesisat türüne eşlenmiş katman yok; katman eşlemesini kontrol edin")
    bolge = next((b for b in is_.get("bolgeler") or [] if b["id"] == body.bolge_id), None)
    if not bolge:
        raise HTTPException(404, "Bölge bulunamadı")
    birim = is_.get("birim", "cm")
    sonuc = await asyncio.to_thread(hesap.hesapla, veri, esleme, bolge["kutu"], birim, body.tesisat,
                                    body.kat_sayisi, body.kat_yuksekligi_m)
    sonuc_id = str(uuid.uuid4())
    yol = f"mek_dxf/sonuc/{sonuc_id}.json.gz"
    if not put_object(yol, gzip.compress(json.dumps(sonuc, ensure_ascii=False).encode("utf-8")), "application/gzip"):
        raise HTTPException(500, "Sonuç storage'a yazılamadı")
    tesisat_adi = next(e for r, e, _ in katman.ROLLER if r == body.tesisat)
    kayit = {
        "id": sonuc_id, "is_id": is_["id"], "proje_id": is_["proje_id"], "firma_adi": is_.get("firma_adi"),
        "bolge": bolge, "tesisat": body.tesisat, "tesisat_adi": tesisat_adi, "birim": birim,
        "parametreler": body.model_dump(), "storage_path": yol, "esleme": esleme,
        "ozet": sonuc["ozet"], "metraj": sonuc["metraj"], "uyarilar": sonuc["uyarilar"],
        "bilgi": await _bilgi(is_, bolge),
        "created_at": _simdi(), "created_by": _yazan(user),
    }
    await db.mek_dxf_sonuclar.insert_one(dict(kayit))
    onizleme = await asyncio.to_thread(cikti.onizleme, veri, esleme, bolge["kutu"], body.tesisat, sonuc)
    return {"sonuc": {**kayit, "noktalar": sonuc["noktalar"], "akslar": sonuc["akslar"]},
            "onizleme": onizleme, "not": cikti.NOT_METNI}


async def _sonuc_getir(sonuc_id: str, user: dict):
    kayit = await db.mek_dxf_sonuclar.find_one(apply_firma_scope({"id": sonuc_id}, user), {"_id": 0})
    if not kayit:
        raise HTTPException(404, "Sonuç bulunamadı")
    got = get_object(kayit["storage_path"])
    if not got:
        raise HTTPException(404, "Sonuç dosyası bulunamadı")
    return kayit, json.loads(gzip.decompress(got[0]).decode("utf-8"))


@router.get("/sonuclar")
async def sonuclari_listele(is_id: Optional[str] = None, proje_id: Optional[str] = None,
                            user: dict = Depends(get_current_user)):
    require_permission(user, "mek_dxf_view")
    flt = {}
    if is_id:
        flt["is_id"] = is_id
    if proje_id:
        flt["proje_id"] = proje_id
    return await db.mek_dxf_sonuclar.find(apply_firma_scope(flt, user), {"_id": 0, "esleme": 0}).sort(
        "created_at", -1).to_list(200)


@router.get("/sonuclar/{sonuc_id}")
async def sonuc_detay(sonuc_id: str, user: dict = Depends(get_current_user)):
    require_permission(user, "mek_dxf_view")
    kayit, sonuc = await _sonuc_getir(sonuc_id, user)
    is_ = await db.mek_dxf_isler.find_one({"id": kayit["is_id"]}, {"_id": 0, "sha256": 1})
    onizleme = None
    if is_:
        veri = await asyncio.to_thread(_veri_yukle, is_["sha256"])
        onizleme = await asyncio.to_thread(cikti.onizleme, veri, kayit["esleme"], kayit["bolge"]["kutu"],
                                           kayit["tesisat"], sonuc)
    return {"sonuc": {**kayit, "noktalar": sonuc["noktalar"], "akslar": sonuc["akslar"]},
            "onizleme": onizleme, "not": cikti.NOT_METNI}


def _dosya_adi(kayit: dict, uzanti: str) -> str:
    import re
    ad = f"{kayit['bilgi'].get('blok') or ''}_{kayit['bolge'].get('ad') or ''}_{kayit['tesisat']}"
    ad = re.sub(r"[^\w.-]+", "_", ad, flags=re.UNICODE).strip("_") or "dxf_metraj"
    return f"{ad}.{uzanti}"


def _indir(icerik: bytes, tur: str, ad: str) -> Response:
    from urllib.parse import quote
    return Response(content=icerik, media_type=tur, headers={
        "Content-Disposition": f"attachment; filename=\"dosya.{ad.rsplit('.', 1)[-1]}\"; filename*=UTF-8''{quote(ad)}"})


@router.get("/sonuclar/{sonuc_id}/pdf")
async def sonuc_pdf(sonuc_id: str, yazi_boyu: float = Query(12, ge=12, le=24), user: dict = Depends(get_current_user)):
    require_permission(user, "mek_dxf_view")
    kayit, sonuc = await _sonuc_getir(sonuc_id, user)
    is_ = await db.mek_dxf_isler.find_one({"id": kayit["is_id"]}, {"_id": 0, "sha256": 1})
    if not is_:
        raise HTTPException(404, "DXF işi bulunamadı")
    veri = await asyncio.to_thread(_veri_yukle, is_["sha256"])
    pdf = await asyncio.to_thread(cikti.pdf_pafta, veri, kayit["esleme"], kayit["bolge"]["kutu"], kayit["birim"],
                                  kayit["tesisat_adi"], sonuc, kayit["bilgi"], yazi_boyu)
    return _indir(pdf, "application/pdf", _dosya_adi(kayit, "pdf"))


@router.get("/sonuclar/{sonuc_id}/excel")
async def sonuc_excel(sonuc_id: str, user: dict = Depends(get_current_user)):
    require_permission(user, "mek_dxf_view")
    kayit, sonuc = await _sonuc_getir(sonuc_id, user)
    xlsx = await asyncio.to_thread(cikti.excel, sonuc, kayit["bilgi"], kayit["tesisat_adi"])
    return _indir(xlsx, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", _dosya_adi(kayit, "xlsx"))


@router.get("/sonuclar/{sonuc_id}/dxf")
async def sonuc_dxf(sonuc_id: str, user: dict = Depends(get_current_user)):
    require_permission(user, "mek_dxf_view")
    kayit, sonuc = await _sonuc_getir(sonuc_id, user)
    is_ = await db.mek_dxf_isler.find_one({"id": kayit["is_id"]}, {"_id": 0, "sha256": 1})
    if not is_:
        raise HTTPException(404, "DXF işi bulunamadı")
    veri = await asyncio.to_thread(_veri_yukle, is_["sha256"])
    icerik = await asyncio.to_thread(cikti.dxf, veri, kayit["esleme"], kayit["bolge"]["kutu"], kayit["birim"], sonuc)
    return _indir(icerik, "image/vnd.dxf", _dosya_adi(kayit, "dxf"))


class AktarSatiri(BaseModel):
    anahtar: str                       # "<sinif>|<cap>" — sonuc.metraj satırı
    malzeme_adi: str = Field(default="", max_length=200)
    bolum: str = Field(default="", max_length=120)
    dahil: bool = True


class AktarGirdi(BaseModel):
    liste_id: str
    satirlar: List[AktarSatiri]


def _anahtar(r: dict) -> str:
    return f"{r['sinif']}|{r['cap'] if r['cap'] is not None else ''}"


@router.post("/sonuclar/{sonuc_id}/metraj-aktar")
async def metraj_aktar(sonuc_id: str, body: AktarGirdi, user: dict = Depends(get_current_user)):
    """Sonucu metraj listesine 'otomatik' kaynaklı kalemler olarak ekler (proje_miktari = ölçülen uzunluk).
    Aynı sonuç aynı listeye tekrar aktarılırsa kalemler çoğalmaz (kalem id'si sonuç+satır+listeden türetilir)."""
    from routers.metraj_liste import KalemGirdi, KalemlerGirdi, kalemleri_ekle
    require_permission(user, "mek_dxf_create")
    if not has_permission(user, "metraj_create"):
        raise HTTPException(403, "Metraj listesine ekleme yetkiniz yok")
    kayit = await db.mek_dxf_sonuclar.find_one(apply_firma_scope({"id": sonuc_id}, user), {"_id": 0})
    if not kayit:
        raise HTTPException(404, "Sonuç bulunamadı")
    liste = await db.metraj_listeleri.find_one(apply_firma_scope({"id": body.liste_id}, user), {"_id": 0})
    if not liste:
        raise HTTPException(404, "Metraj listesi bulunamadı")
    if liste.get("firma_adi") != kayit.get("firma_adi"):
        raise HTTPException(400, "Sonuç ve metraj listesi aynı firmaya ait olmalı")
    kaynak = {_anahtar(r): r for r in kayit["metraj"]}
    katmanlar = sorted(k for k, v in (kayit.get("esleme") or {}).items() if v == kayit.get("tesisat"))
    bilgi = kayit.get("bilgi") or {}
    kalemler, referanslar = [], []
    for s in body.satirlar:
        if not s.dahil:
            continue
        r = kaynak.get(s.anahtar)
        if not r:
            raise HTTPException(400, f"Metraj satırı bulunamadı: {s.anahtar}")
        dusey = r.get("tur") == "dusey"
        kalemler.append(KalemGirdi(
            id=str(uuid.uuid5(uuid.NAMESPACE_URL, f"mek-dxf/{sonuc_id}/{s.anahtar}/{body.liste_id}")),
            bolum=s.bolum.strip() or ("Kolonlar" if dusey else (bilgi.get("kat") or "")),
            malzeme=s.malzeme_adi.strip() or kayit["tesisat_adi"],
            cap=f"Ø{r['cap']}" if r["cap"] else "", birim="m", proje_miktari=r["uzunluk_m"],
            # çap yazısı bulunamayan ya da kat × yükseklikle tahmin edilen düşey borular daha az güvenilir
            guven="düşük" if (dusey or not r["cap"]) else "orta",
            **{"not": r.get("sinif_adi") or ""},
        ))
        referanslar.append({
            "tur": "mek_dxf", "sonuc_id": sonuc_id, "anahtar": s.anahtar,
            "dosya_adi": bilgi.get("kaynak"), "katmanlar": katmanlar,
            "cizim_alani": {"ad": (kayit.get("bolge") or {}).get("ad"), "blok": bilgi.get("blok"), "kat": bilgi.get("kat"),
                            "kutu": (kayit.get("bolge") or {}).get("kutu")},
            "olculen_parca_sayisi": r.get("parca_sayisi"),
        })
    if not kalemler:
        raise HTTPException(400, "Aktarılacak satır seçilmedi")
    sonuc = await kalemleri_ekle(body.liste_id, KalemlerGirdi(kalemler=kalemler), user, kaynak="otomatik",
                                 referanslar=referanslar)
    return {"ok": True, "eklenen": len(sonuc["eklenen"]), "mevcut": sonuc["mevcut"], "liste_id": body.liste_id}
