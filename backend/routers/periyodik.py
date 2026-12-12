"""
Periyodik Kontrol Raporu Oluştur — iş emrinden müşteriye gönderime kadar 6 aşamalı akış.

1) İş emri: firma/proje, tarih, muayene hizmetleri (ekipman kategorisi + türü) ve muayene personeli seçilir.
2) Muayene girişi: personel iş emrini kabul eder; muayeneleri mevcut ekipman (rapor) formuyla girer
   ya da var olan ekipmanı bağlar.
3) Onaya gönderme: personel taslak/iade muayeneleri onaya gönderir.
4) Onay: `periyodik_onay_create` yetkilisi onaylar ya da gerekçeyle iade eder (kendi muayenesini onaylayamaz).
5) E-imza: henüz entegrasyon yok (yer tutucu) — onaylanan muayene gönderime hazırdır.
6) Gönderim: iş emri için giriş gerektirmeyen, iptal edilebilir link (yalnız onaylı raporlar) + e-posta.

Koleksiyonlar: periyodik_is_emirleri (firma_adi), periyodik_muayeneler (firma_adi, is_emri_id, rapor_id).
Onaydaki/onaylı muayenenin raporu düzenlenemez ve silinemez (raporlar.periyodik_durum).
"""
from __future__ import annotations

import re
import secrets
import uuid
from datetime import date, datetime, timezone
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import Response
from pydantic import BaseModel, Field

from database import db
from routers.auth import get_current_user
from routers.ekstralar import _hiz
from services.permissions import (
    apply_firma_scope, firma_kapsaminda, has_permission, require_permission, require_write_firma,
    scoped_proje,
)

router = APIRouter(prefix="/periyodik", tags=["Periyodik Kontrol"])

DUZENLENEMEZ = ("OnayBekliyor", "Onaylandi")   # raporlar.periyodik_durum bu değerlerdeyken rapor kilitli
RAPOR_OZET = {"_id": 0, "id": 1, "rapor_no": 1, "ekipman_adi": 1, "kategori": 1, "alt_kategori": 1,
              "seri_no": 1, "marka_model": 1, "uygunluk": 1, "gecerlilik_tarihi": 1, "periyot": 1,
              "lokasyon": 1, "created_by": 1, "created_by_username": 1, "firma": 1, "is_deleted": 1}
EPOSTA_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def _simdi() -> str:
    return datetime.now(timezone.utc).isoformat()


def _ad(u: dict) -> str:
    ad = f"{u.get('ad') or ''} {u.get('soyad') or ''}".strip()
    return ad or u.get("username") or (u.get("email") or "").split("@")[0] or "?"


# ---------------- modeller ----------------
class Hizmet(BaseModel):
    kategori: str = Field(min_length=1, max_length=200)
    alt_kategori: Optional[str] = Field(default=None, max_length=300)
    adet: int = Field(default=1, ge=1, le=10000)


class IsEmriGirdi(BaseModel):
    proje_id: str
    tarih: str                                   # YYYY-MM-DD
    personel_id: str
    hizmetler: List[Hizmet] = Field(min_length=1, max_length=100)
    musteri_adi: Optional[str] = Field(default=None, max_length=200)
    musteri_eposta: Optional[str] = Field(default=None, max_length=200)
    sehir: Optional[str] = Field(default=None, max_length=100)
    aciklama: Optional[str] = Field(default=None, max_length=2000)
    # İşyeri bilgileri
    isyeri_unvani: Optional[str] = Field(default=None, max_length=300)
    isyeri_adresi: Optional[str] = Field(default=None, max_length=1000)
    sgk_sicil_no: Optional[str] = Field(default=None, max_length=50)
    isg_katip_sozlesme_id: Optional[str] = Field(default=None, max_length=50)
    # 1.1 Periyodik Kontrol Metodu — iş emrinden bağlanan ekipmanlara yazılır
    kontrol_standardi: Optional[str] = Field(default=None, max_length=300)
    kontrol_metodu: Optional[str] = Field(default=None, max_length=4000)


class SebepGirdi(BaseModel):
    sebep: str = Field(min_length=5, max_length=1000)


class MuayeneBagla(BaseModel):
    rapor_id: str


class OnayaGonder(BaseModel):
    muayene_ids: List[str] = Field(min_length=1, max_length=200)


class EpostaGirdi(BaseModel):
    eposta: Optional[str] = Field(default=None, max_length=200)


# ---------------- yardımcılar ----------------
async def _is_emri(is_emri_id: str, user: dict) -> dict:
    """Firma scope'lu iş emri; görme hakkı: iş emri görüntüleme, onay görüntüleme ya da atanmış personel."""
    ie = await db.periyodik_is_emirleri.find_one(apply_firma_scope({"id": is_emri_id}, user), {"_id": 0})
    if not ie or not (
        ie.get("personel_id") == user.get("id")
        or has_permission(user, "periyodik_view")
        or has_permission(user, "periyodik_onay_view")
    ):
        raise HTTPException(404, "İş emri bulunamadı")
    return ie


def _personel_mi(ie: dict, user: dict):
    if ie.get("personel_id") != user.get("id"):
        raise HTTPException(403, "Bu işlemi yalnızca iş emrine atanmış muayene personeli yapabilir")


async def _yeni_no() -> str:
    yil = datetime.now(timezone.utc).year
    s = await db.periyodik_sayac.find_one_and_update(
        {"id": f"is_emri_{yil}"}, {"$inc": {"son": 1}}, upsert=True, return_document=True,
    )
    return f"IE-{yil}-{int(s['son']):04d}"


METOT_ALANLARI = ("kontrol_standardi", "kontrol_metodu")


async def _metodu_yaz(ie: dict, rapor_id: str):
    """İş emrindeki periyodik kontrol metodunu ekipmana yazar; ekipmanda doldurulmuş alana dokunmaz."""
    for k in METOT_ALANLARI:
        if ie.get(k):
            await db.raporlar.update_one(
                {"id": rapor_id, "$or": [{k: {"$exists": False}}, {k: None}, {k: ""}]}, {"$set": {k: ie[k]}})


async def _rapor_durumu(rapor_id: str, durum: Optional[str], is_emri_id: Optional[str]):
    await db.raporlar.update_one({"id": rapor_id}, {"$set": {
        "periyodik_durum": durum, "periyodik_is_emri_id": is_emri_id}})


async def _muayeneler(is_emri_id: str) -> list:
    ms = await db.periyodik_muayeneler.find({"is_emri_id": is_emri_id}, {"_id": 0}).sort("created_at", 1).to_list(1000)
    raporlar = await db.raporlar.find({"id": {"$in": [m["rapor_id"] for m in ms]}}, RAPOR_OZET).to_list(1000)
    by_id = {r["id"]: r for r in raporlar}
    for m in ms:
        m["rapor"] = by_id.get(m["rapor_id"])
    return ms


def _ozet_durum(ie: dict, ms: list) -> dict:
    sayim = {"Taslak": 0, "Iade": 0, "OnayBekliyor": 0, "Onaylandi": 0}
    for m in ms:
        sayim[m["durum"]] = sayim.get(m["durum"], 0) + 1
    return {**sayim, "toplam": len(ms), "gonderime_hazir": sayim["Onaylandi"] > 0}


def _paylasim_disari(ie: dict) -> Optional[dict]:
    p = ie.get("paylasim")
    if not p or not p.get("aktif"):
        return None
    return {"token": p["token"], "olusturma": p.get("olusturma")}


# ---------------- 1) iş emri ----------------
@router.get("/personel")
async def personel_listesi(proje_id: str, user: dict = Depends(get_current_user)):
    """İş emrine atanabilecek muayene personeli: projenin periyodik kontrol firmasının yetkilileri."""
    require_permission(user, "periyodik_create")
    proje = await scoped_proje(user, proje_id)
    out = [{"id": u["id"], "ad": _ad(u)} for u in await _atanabilir_personel(proje, user)]
    return sorted(out, key=lambda x: x["ad"].lower())


async def _atanabilir_personel(proje: dict, user: dict) -> list:
    """Projenin periyodik kontrol firmalarının (firmanın kendisi bir PK firmasıysa o + Müşteri Portalı
    ataması) ekipman ekleme yetkili periyodik kontrol yetkilileri. Platform admin bunlardan biri olmak
    için o PK firmasına atanmış olmalı. Admin olmayan istekte yalnız kendi firma kapsamındaki kullanıcılar."""
    from services.yetkili import pk_yetkili_haritasi, projenin_pk_firma_idleri
    ids = await projenin_pk_firma_idleri(db, proje.get("firma_adi"))
    if not ids:
        return []
    harita = await pk_yetkili_haritasi(db)
    out, gorulen = [], set()
    for fid in ids:
        for u in harita.get(fid, []):
            if u["id"] in gorulen or not has_permission(u, "rapor_create"):
                continue
            if user.get("role") != "admin" and (u.get("role") == "admin" or not firma_kapsaminda(user, u.get("firma_adi"))):
                continue
            gorulen.add(u["id"])
            out.append(u)
    return out


@router.get("/is-emirleri")
async def is_emirleri(kapsam: str = "tumu", user: dict = Depends(get_current_user)):
    """kapsam=benim → bana atananlar; tumu → firmamın iş emirleri (periyodik_view)."""
    flt: dict = {}
    if kapsam == "benim":
        flt["personel_id"] = user.get("id")
    else:
        require_permission(user, "periyodik_view")
    apply_firma_scope(flt, user)
    ies = await db.periyodik_is_emirleri.find(flt, {"_id": 0}).sort("created_at", -1).to_list(1000)
    ids = [i["id"] for i in ies]
    sayilar: dict = {}
    async for row in db.periyodik_muayeneler.aggregate([
        {"$match": {"is_emri_id": {"$in": ids}}},
        {"$group": {"_id": {"i": "$is_emri_id", "d": "$durum"}, "n": {"$sum": 1}}},
    ]):
        sayilar.setdefault(row["_id"]["i"], {})[row["_id"]["d"]] = row["n"]
    for ie in ies:
        s = sayilar.get(ie["id"], {})
        ie["muayene_sayilari"] = {**{"Taslak": 0, "Iade": 0, "OnayBekliyor": 0, "Onaylandi": 0}, **s,
                                  "toplam": sum(s.values())}
        ie["paylasim"] = _paylasim_disari(ie)
    return ies


@router.post("/is-emirleri")
async def is_emri_olustur(g: IsEmriGirdi, user: dict = Depends(get_current_user)):
    require_permission(user, "periyodik_create")
    proje = await scoped_proje(user, g.proje_id)
    firma = require_write_firma(user, proje.get("firma_adi"))
    try:
        date.fromisoformat(g.tarih)
    except ValueError:
        raise HTTPException(422, "Tarih YYYY-AA-GG biçiminde olmalı")
    sgk = re.sub(r"[\s.\-]", "", g.sgk_sicil_no or "")
    if sgk and not sgk.isdigit():
        raise HTTPException(422, "SGK sicil numarası yalnız rakamlardan oluşmalı")
    if g.musteri_eposta and not EPOSTA_RE.match(g.musteri_eposta.strip()):
        raise HTTPException(422, "Müşteri e-posta adresi geçersiz")
    p = next((u for u in await _atanabilir_personel(proje, user) if u["id"] == g.personel_id), None)
    if not p:
        raise HTTPException(422, "Seçilen muayene personeli bu iş emrine atanamaz: projenin periyodik kontrol "
                                 "firmasının yetkilisi değil")
    doc = {
        "id": str(uuid.uuid4()), "is_emri_no": await _yeni_no(), "firma_adi": firma,
        "proje_id": proje["id"], "proje_adi": proje.get("proje_adi"), "sehir": g.sehir or proje.get("sehir"),
        "tarih": g.tarih, "hizmetler": [h.model_dump() for h in g.hizmetler],
        "musteri_adi": (g.musteri_adi or "").strip() or None,
        "musteri_eposta": (g.musteri_eposta or "").strip() or None,
        "aciklama": (g.aciklama or "").strip() or None,
        **{k: (getattr(g, k) or "").strip() or None
           for k in ("isyeri_unvani", "isyeri_adresi", "sgk_sicil_no", "isg_katip_sozlesme_id",
                     "kontrol_standardi", "kontrol_metodu")},
        "personel_id": p["id"], "personel_adi": _ad(p), "durum": "Atandi", "red_sebebi": None,
        "olusturan_id": user.get("id"), "olusturan_adi": _ad(user),
        "paylasim": None, "gonderimler": [], "created_at": _simdi(), "updated_at": _simdi(),
    }
    await db.periyodik_is_emirleri.insert_one(dict(doc))
    return doc


@router.get("/is-emirleri/{is_emri_id}")
async def is_emri_detay(is_emri_id: str, user: dict = Depends(get_current_user)):
    ie = await _is_emri(is_emri_id, user)
    ms = await _muayeneler(is_emri_id)
    ie["muayeneler"] = ms
    ie["ozet"] = _ozet_durum(ie, ms)
    ie["paylasim"] = _paylasim_disari(ie)
    return ie


@router.delete("/is-emirleri/{is_emri_id}")
async def is_emri_sil(is_emri_id: str, user: dict = Depends(get_current_user)):
    require_permission(user, "periyodik_create")
    ie = await _is_emri(is_emri_id, user)
    if await db.periyodik_muayeneler.count_documents({"is_emri_id": ie["id"]}):
        raise HTTPException(409, "Muayene girilmiş iş emri silinemez")
    await db.periyodik_is_emirleri.delete_one(apply_firma_scope({"id": ie["id"]}, user))
    return {"ok": True}


# ---------------- 2) görev kabulü + muayene girişi ----------------
@router.post("/is-emirleri/{is_emri_id}/kabul")
async def kabul(is_emri_id: str, user: dict = Depends(get_current_user)):
    ie = await _is_emri(is_emri_id, user)
    _personel_mi(ie, user)
    if ie["durum"] not in ("Atandi", "Reddedildi"):
        raise HTTPException(409, "İş emri zaten kabul edilmiş")
    await db.periyodik_is_emirleri.update_one({"id": ie["id"]}, {"$set": {
        "durum": "Kabul", "red_sebebi": None, "kabul_tarihi": _simdi(), "updated_at": _simdi()}})
    return {"ok": True}


@router.post("/is-emirleri/{is_emri_id}/red")
async def red(is_emri_id: str, g: SebepGirdi, user: dict = Depends(get_current_user)):
    ie = await _is_emri(is_emri_id, user)
    _personel_mi(ie, user)
    if ie["durum"] != "Atandi":
        raise HTTPException(409, "Yalnız kabul bekleyen iş emri reddedilebilir")
    await db.periyodik_is_emirleri.update_one({"id": ie["id"]}, {"$set": {
        "durum": "Reddedildi", "red_sebebi": g.sebep.strip(), "updated_at": _simdi()}})
    return {"ok": True}


@router.post("/is-emirleri/{is_emri_id}/muayeneler")
async def muayene_bagla(is_emri_id: str, g: MuayeneBagla, user: dict = Depends(get_current_user)):
    ie = await _is_emri(is_emri_id, user)
    _personel_mi(ie, user)
    if ie["durum"] != "Kabul":
        raise HTTPException(409, "Muayene girmek için önce iş emrini kabul edin")
    flt = apply_firma_scope({"id": g.rapor_id, "is_deleted": {"$ne": True}}, user, "firma")
    if ie.get("firma_adi"):
        flt.setdefault("$and", []).append({"firma": ie["firma_adi"]})
    rapor = await db.raporlar.find_one(flt, {"_id": 0, "id": 1})
    if not rapor:
        raise HTTPException(404, "Ekipman bulunamadı")
    if await db.periyodik_muayeneler.find_one({"rapor_id": rapor["id"]}, {"_id": 1}):
        raise HTTPException(409, "Bu ekipman zaten bir iş emrine bağlı")
    m = {"id": str(uuid.uuid4()), "is_emri_id": ie["id"], "is_emri_no": ie["is_emri_no"],
         "firma_adi": ie.get("firma_adi"), "rapor_id": rapor["id"], "durum": "Taslak",
         "personel_id": user["id"], "personel_adi": _ad(user), "gecmis": [],
         "created_at": _simdi(), "updated_at": _simdi()}
    await db.periyodik_muayeneler.insert_one(dict(m))
    await _rapor_durumu(rapor["id"], "Taslak", ie["id"])
    await _metodu_yaz(ie, rapor["id"])
    return m


@router.delete("/is-emirleri/{is_emri_id}/muayeneler/{muayene_id}")
async def muayene_cikar(is_emri_id: str, muayene_id: str, user: dict = Depends(get_current_user)):
    ie = await _is_emri(is_emri_id, user)
    _personel_mi(ie, user)
    m = await db.periyodik_muayeneler.find_one({"id": muayene_id, "is_emri_id": ie["id"]}, {"_id": 0})
    if not m:
        raise HTTPException(404, "Muayene bulunamadı")
    if m["durum"] in DUZENLENEMEZ:
        raise HTTPException(409, "Onaydaki ya da onaylanmış muayene iş emrinden çıkarılamaz")
    await db.periyodik_muayeneler.delete_one({"id": m["id"]})
    await _rapor_durumu(m["rapor_id"], None, None)
    return {"ok": True}


# ---------------- 3) onaya gönderme ----------------
@router.post("/muayeneler/onaya-gonder")
async def onaya_gonder(g: OnayaGonder, user: dict = Depends(get_current_user)):
    flt = apply_firma_scope({"id": {"$in": g.muayene_ids}, "personel_id": user.get("id"),
                             "durum": {"$in": ["Taslak", "Iade"]}}, user)
    ms = await db.periyodik_muayeneler.find(flt, {"_id": 0, "id": 1, "rapor_id": 1}).to_list(200)
    if not ms:
        raise HTTPException(409, "Onaya gönderilecek muayene yok")
    zaman = _simdi()
    await db.periyodik_muayeneler.update_many({"id": {"$in": [m["id"] for m in ms]}}, {
        "$set": {"durum": "OnayBekliyor", "gonderim_tarihi": zaman, "iade_sebebi": None, "updated_at": zaman},
        "$push": {"gecmis": {"olay": "onaya_gonderildi", "kim": _ad(user), "tarih": zaman}}})
    await db.raporlar.update_many({"id": {"$in": [m["rapor_id"] for m in ms]}},
                                  {"$set": {"periyodik_durum": "OnayBekliyor"}})
    return {"gonderilen": len(ms)}


# ---------------- 4) onay ----------------
@router.get("/onay-bekleyenler")
async def onay_bekleyenler(user: dict = Depends(get_current_user)):
    require_permission(user, "periyodik_onay_view")
    ms = await db.periyodik_muayeneler.find(apply_firma_scope({"durum": "OnayBekliyor"}, user), {"_id": 0}) \
        .sort("gonderim_tarihi", 1).to_list(1000)
    raporlar = await db.raporlar.find({"id": {"$in": [m["rapor_id"] for m in ms]}}, RAPOR_OZET).to_list(1000)
    by_id = {r["id"]: r for r in raporlar}
    ies = await db.periyodik_is_emirleri.find({"id": {"$in": list({m["is_emri_id"] for m in ms})}},
                                              {"_id": 0, "id": 1, "proje_adi": 1, "musteri_adi": 1}).to_list(1000)
    ie_by = {i["id"]: i for i in ies}
    for m in ms:
        m["rapor"] = by_id.get(m["rapor_id"])
        m["is_emri"] = ie_by.get(m["is_emri_id"])
        m["kendi"] = m.get("personel_id") == user.get("id") or (m["rapor"] or {}).get("created_by") == user.get("id")
    return ms


async def _onay_muayenesi(muayene_id: str, user: dict) -> dict:
    require_permission(user, "periyodik_onay_create")
    m = await db.periyodik_muayeneler.find_one(apply_firma_scope({"id": muayene_id}, user), {"_id": 0})
    if not m:
        raise HTTPException(404, "Muayene bulunamadı")
    if m["durum"] != "OnayBekliyor":
        raise HTTPException(409, "Muayene onay beklemiyor")
    rapor = await db.raporlar.find_one({"id": m["rapor_id"]}, {"_id": 0, "created_by": 1})
    if m.get("personel_id") == user.get("id") or (rapor or {}).get("created_by") == user.get("id"):
        raise HTTPException(403, "Kendi girdiğiniz muayeneyi onaylayamazsınız")
    return m


@router.post("/muayeneler/{muayene_id}/onayla")
async def onayla(muayene_id: str, user: dict = Depends(get_current_user)):
    m = await _onay_muayenesi(muayene_id, user)
    zaman = _simdi()
    await db.periyodik_muayeneler.update_one({"id": m["id"]}, {
        "$set": {"durum": "Onaylandi", "onaylayan_id": user["id"], "onaylayan_adi": _ad(user),
                 "onay_tarihi": zaman, "imza_durumu": "Entegrasyon bekleniyor", "updated_at": zaman},
        "$push": {"gecmis": {"olay": "onaylandi", "kim": _ad(user), "tarih": zaman}}})
    await _rapor_durumu(m["rapor_id"], "Onaylandi", m["is_emri_id"])
    await db.raporlar.update_one({"id": m["rapor_id"]}, {"$set": {
        "periyodik_onay": {"onaylayan_adi": _ad(user), "onay_tarihi": zaman},
        # Rapor tarihi = imza tarihi; e-imza entegrasyonu gelene kadar onay tarihi kullanılır
        "rapor_tarihi": zaman[:10]}})
    return {"ok": True}


@router.post("/muayeneler/{muayene_id}/iade")
async def iade(muayene_id: str, g: SebepGirdi, user: dict = Depends(get_current_user)):
    m = await _onay_muayenesi(muayene_id, user)
    zaman = _simdi()
    await db.periyodik_muayeneler.update_one({"id": m["id"]}, {
        "$set": {"durum": "Iade", "iade_sebebi": g.sebep.strip(), "updated_at": zaman},
        "$push": {"gecmis": {"olay": "iade", "kim": _ad(user), "tarih": zaman, "sebep": g.sebep.strip()}}})
    await _rapor_durumu(m["rapor_id"], "Iade", m["is_emri_id"])
    await db.raporlar.update_one({"id": m["rapor_id"]}, {"$set": {"periyodik_onay": None, "rapor_tarihi": None}})
    return {"ok": True}


# ---------------- özet (ana kutular) ----------------
@router.get("/ozet")
async def ozet(user: dict = Depends(get_current_user)):
    uid = user.get("id")
    out = {
        "gorev_kabulu_bekleyen": await db.periyodik_is_emirleri.count_documents(
            apply_firma_scope({"personel_id": uid, "durum": "Atandi"}, user)),
        "onaya_gonderilmeyi_bekleyen": await db.periyodik_muayeneler.count_documents(
            apply_firma_scope({"personel_id": uid, "durum": {"$in": ["Taslak", "Iade"]}}, user)),
        "onay_bekleyen": None, "gonderime_hazir": None,
    }
    if has_permission(user, "periyodik_onay_view"):
        out["onay_bekleyen"] = await db.periyodik_muayeneler.count_documents(
            apply_firma_scope({"durum": "OnayBekliyor"}, user))
    if has_permission(user, "periyodik_view"):
        ids = await db.periyodik_muayeneler.distinct("is_emri_id", apply_firma_scope({"durum": "Onaylandi"}, user))
        out["gonderime_hazir"] = await db.periyodik_is_emirleri.count_documents(
            apply_firma_scope({"id": {"$in": ids}, "gonderimler": {"$size": 0}, "paylasim": None}, user))
    return out


# ---------------- 6) gönderim ----------------
async def _gonderim_is_emri(is_emri_id: str, user: dict) -> dict:
    require_permission(user, "periyodik_create")
    ie = await _is_emri(is_emri_id, user)
    if not await db.periyodik_muayeneler.count_documents({"is_emri_id": ie["id"], "durum": "Onaylandi"}):
        raise HTTPException(409, "Gönderilecek onaylı muayene yok")
    return ie


@router.post("/is-emirleri/{is_emri_id}/paylasim")
async def paylasim_olustur(is_emri_id: str, user: dict = Depends(get_current_user)):
    ie = await _gonderim_is_emri(is_emri_id, user)
    p = {"token": secrets.token_urlsafe(24), "aktif": True, "olusturma": _simdi(), "olusturan": _ad(user)}
    await db.periyodik_is_emirleri.update_one({"id": ie["id"]}, {"$set": {"paylasim": p, "updated_at": _simdi()}})
    return {"token": p["token"], "olusturma": p["olusturma"]}


@router.delete("/is-emirleri/{is_emri_id}/paylasim")
async def paylasim_iptal(is_emri_id: str, user: dict = Depends(get_current_user)):
    require_permission(user, "periyodik_create")
    ie = await _is_emri(is_emri_id, user)
    await db.periyodik_is_emirleri.update_one({"id": ie["id"]}, {"$set": {"paylasim.aktif": False,
                                                                          "updated_at": _simdi()}})
    return {"ok": True}


@router.post("/is-emirleri/{is_emri_id}/eposta")
async def eposta_gonder(is_emri_id: str, g: EpostaGirdi, request: Request, user: dict = Depends(get_current_user)):
    from html import escape
    from services import mail
    ie = await _gonderim_is_emri(is_emri_id, user)
    alici = (g.eposta or ie.get("musteri_eposta") or "").strip()
    if not EPOSTA_RE.match(alici):
        raise HTTPException(422, "Geçerli bir müşteri e-posta adresi girin")
    if not mail.is_configured():
        raise HTTPException(503, "E-posta sunucusu (SMTP) tanımlı değil. Paylaşım linkini kopyalayıp gönderin.")
    p = ie.get("paylasim") or {}
    if not p.get("aktif"):
        p = {"token": secrets.token_urlsafe(24), "aktif": True, "olusturma": _simdi(), "olusturan": _ad(user)}
        await db.periyodik_is_emirleri.update_one({"id": ie["id"]}, {"$set": {"paylasim": p}})
    kok = (request.headers.get("origin") or "").rstrip("/")
    if not re.match(r"^https?://[A-Za-z0-9.\-]+(:\d+)?$", kok):
        raise HTTPException(400, "Bağlantı adresi belirlenemedi")
    link = f"{kok}/pk/{p['token']}"
    n = await db.periyodik_muayeneler.count_documents({"is_emri_id": ie["id"], "durum": "Onaylandi"})
    konu = f"Periyodik kontrol raporlarınız — {ie['is_emri_no']}"
    metin = (f"Merhaba,\n\n{ie.get('proje_adi') or ''} için {n} periyodik kontrol raporu hazır.\n"
             f"Raporları görüntülemek ve indirmek için: {link}\n\nEkipmanİz")
    html = (f"<p>Merhaba,</p><p>{escape(ie.get('proje_adi') or '')} için <b>{n}</b> periyodik kontrol raporu hazır.</p>"
            f"<p><a href=\"{escape(link)}\">Raporları görüntüle ve indir</a></p><p>Ekipmanİz</p>")
    try:
        await mail.send_mail(alici, ie.get("musteri_adi") or "", konu, html, metin)
    except Exception:
        raise HTTPException(502, "E-posta gönderilemedi. SMTP ayarlarını kontrol edin.")
    await db.periyodik_is_emirleri.update_one({"id": ie["id"]}, {"$push": {"gonderimler": {
        "tarih": _simdi(), "eposta": alici, "gonderen": _ad(user), "rapor_sayisi": n}}})
    return {"ok": True, "eposta": alici}


# ---------------- müşteri (giriş gerektirmez) ----------------
async def _public_is_emri(token: str) -> dict:
    if not token or len(token) > 100:
        raise HTTPException(404, "Bağlantı geçersiz")
    ie = await db.periyodik_is_emirleri.find_one({"paylasim.token": token, "paylasim.aktif": True}, {"_id": 0})
    if not ie:
        raise HTTPException(404, "Bağlantı geçersiz ya da iptal edilmiş")
    return ie


@router.get("/public/{token}")
async def public_is_emri(token: str, request: Request):
    _hiz(request)
    ie = await _public_is_emri(token)
    ms = await db.periyodik_muayeneler.find({"is_emri_id": ie["id"], "durum": "Onaylandi"},
                                            {"_id": 0, "rapor_id": 1, "onay_tarihi": 1}).to_list(1000)
    onay = {m["rapor_id"]: m.get("onay_tarihi") for m in ms}
    raporlar = await db.raporlar.find({"id": {"$in": list(onay)}, "is_deleted": {"$ne": True}}, {
        "_id": 0, "id": 1, "rapor_no": 1, "ekipman_adi": 1, "kategori": 1, "alt_kategori": 1, "seri_no": 1,
        "marka_model": 1, "uygunluk": 1, "gecerlilik_tarihi": 1}).to_list(1000)
    for r in raporlar:
        r["onay_tarihi"] = onay.get(r["id"])
    return {"is_emri_no": ie["is_emri_no"], "proje_adi": ie.get("proje_adi"), "musteri_adi": ie.get("musteri_adi"),
            "isyeri_unvani": ie.get("isyeri_unvani"),
            "firma_adi": ie.get("firma_adi"), "tarih": ie.get("tarih"),
            "raporlar": sorted(raporlar, key=lambda r: r.get("rapor_no") or "")}


@router.get("/public/{token}/pdf/{rapor_id}")
async def public_pdf(token: str, rapor_id: str, request: Request):
    from urllib.parse import quote
    from services.rapor_pdf import render_single_pdf
    import asyncio
    _hiz(request)
    ie = await _public_is_emri(token)
    if not await db.periyodik_muayeneler.find_one({"is_emri_id": ie["id"], "rapor_id": rapor_id,
                                                   "durum": "Onaylandi"}, {"_id": 1}):
        raise HTTPException(404, "Rapor bulunamadı")
    rapor = await db.raporlar.find_one({"id": rapor_id, "is_deleted": {"$ne": True}}, {"_id": 0})
    if not rapor:
        raise HTTPException(404, "Rapor bulunamadı")
    medya = await db.medya_dosyalari.find({"rapor_id": rapor_id}, {"_id": 0}).to_list(200)
    pdf = await asyncio.to_thread(render_single_pdf, rapor, medya)
    ad = f"{rapor.get('rapor_no') or 'rapor'}.pdf"
    return Response(pdf, media_type="application/pdf", headers={
        "Content-Disposition": f"inline; filename=\"rapor.pdf\"; filename*=UTF-8''{quote(ad)}"})
