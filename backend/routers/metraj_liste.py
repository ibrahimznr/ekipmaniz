"""Metraj listeleri, kalemleri ve düzeltme geçmişi — /api/metraj/listeler, /api/metraj/kalemler.

Yetki
  metraj_view          listeleri/kalemleri/geçmişi görme
  metraj_create        liste oluşturma/düzenleme, manuel kalem ekleme, taslak/kontrolde durumu
  metraj_onay_create   düzeltme, geri alma, onaylama (rol ekranında "Proje Mühendisi / Şef" rolüne verilir)
Firma izolasyonu: her uç `apply_firma_scope` ile; kalem/düzeltme her zaman bağlı listenin firmasıyla yazılır.
Başka firmanın liste/kalem id'si → 404. firma_adi boş non-admin → okuma boş, yazma 403.

Kurallar
  - proje_miktari yalnızca kalem oluşturulurken (manuel giriş ya da otomatik metraj) yazılır; sonradan değişmez.
  - Her düzeltme alan başına `metraj_duzeltmeleri`'ne bir kayıt yazar; sebep zorunlu (≥5 karakter).
  - Geri alma duzeltilmis_miktar'ı bir önceki değere döndürür ve geçmişe yeni kayıt olarak yazılır.
  - Onaylı listede herhangi bir değişiklik: durum → kontrolde, revizyon +1.
  - Blok adedi değişikliği de sebep ister ve geçmişe liste düzeyinde (kalem_id=None, alan=blok_adedi) yazılır.
  - Toplam = geçerli × (1 + fire) × blok adedi; proje özeti, Excel/PDF ve Excel'den geri yükleme: services/metraj_cikti.py
  - Çakışma: istemci kalemi okuduğu andaki `guncelleme_tarihi`'ni `base_updated_at` olarak gönderir;
    arada değiştiyse 409 + sunucudaki kalem (üzerine yazılmaz, kullanıcı seçer).
"""
import io
import uuid
from typing import Any, Dict, List, Optional
from urllib.parse import quote

from fastapi import APIRouter, Body, Depends, File, HTTPException, Query, UploadFile
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict, Field

from database import db
from routers.auth import get_current_user
from services.cakisma import cakisma_kontrol
from services.metraj_cap import cap_sira_anahtari, normalize_cap
from services.metraj_cikti import excel_olustur, excel_oku, farklari_bul, ozet_hesapla, pdf_olustur
from services.metraj_liste import (
    BIRIMLER, BOLUM_ONERILERI, DURUMLAR, DUZELTILEBILIR, GUVENLER, KAYNAKLAR, MALZEME_ONERILERI, SEBEP_EN_AZ,
    SISTEMLER, VARSAYILAN_FIRE, cakisma_belgesi, geri_alinacak, kalem_hesapla, kullanici_adi, revizyon_uygula,
    sayi_mi, simdi,
)
from services.permissions import apply_firma_scope, has_permission, require_permission, require_write_firma, scoped_proje

router = APIRouter(prefix="/metraj", tags=["Metraj Listeleri"])

ONAY_IZNI = "metraj_onay_create"


# ------------------------------------------------------------------ modeller

class ListeGirdi(BaseModel):
    proje_id: str = Field(min_length=1)
    blok_tipi: str = Field(default="", max_length=40)
    blok_adedi: int = Field(default=1, ge=1, le=1000)
    sistem: str = "Diğer"
    baslik: str = Field(default="", max_length=200)
    aciklama: str = Field(default="", max_length=2000)
    varsayilan_fire_orani: float = Field(default=VARSAYILAN_FIRE, ge=0, le=100)
    sebep: str = Field(default="", max_length=500)  # yalnızca güncellemede blok adedi değişirse zorunlu


class DurumGirdi(BaseModel):
    durum: str


class KalemGirdi(BaseModel):
    id: Optional[str] = Field(default=None, max_length=64)
    bolum: str = Field(default="", max_length=120)
    malzeme: str = Field(min_length=1, max_length=200)
    cap: str = Field(default="", max_length=40)
    birim: str = "m"
    proje_miktari: Optional[float] = Field(default=None, ge=0)
    fire_orani: Optional[float] = Field(default=None, ge=0, le=100)
    guven: str = "yüksek"
    not_: str = Field(default="", max_length=1000, alias="not")

    model_config = ConfigDict(populate_by_name=True)


class KalemlerGirdi(BaseModel):
    id: Optional[str] = None  # çevrimdışı işlem kimliği (yok sayılır)
    liste_id: Optional[str] = None
    kalemler: List[KalemGirdi] = Field(min_length=1, max_length=200)


class DuzeltGirdi(BaseModel):
    """Düz gövde: değiştirilen alanlar + sebep. Gönderilmeyen alan değişmez; null göndermek alanı boşaltır."""
    id: Optional[str] = Field(default=None, max_length=64)  # istemci işlem kimliği (tekrar gönderimde çift kayıt olmaz)
    kalem_id: Optional[str] = None
    sebep: str = ""
    duzeltilmis_miktar: Optional[float] = Field(default=None, ge=0)
    cap: Optional[str] = Field(default=None, max_length=40)
    malzeme: Optional[str] = Field(default=None, max_length=200)
    bolum: Optional[str] = Field(default=None, max_length=120)
    birim: Optional[str] = None
    fire_orani: Optional[float] = Field(default=None, ge=0, le=100)
    guven: Optional[str] = None
    not_: Optional[str] = Field(default=None, max_length=1000, alias="not")

    model_config = ConfigDict(populate_by_name=True, extra="ignore")


class GeriAlGirdi(BaseModel):
    id: Optional[str] = Field(default=None, max_length=64)
    kalem_id: Optional[str] = None
    sebep: str = ""
    islem: Optional[str] = None

    model_config = ConfigDict(extra="ignore")


# ------------------------------------------------------------------ yardımcılar

def _sebep_kontrol(sebep: str, ne: str = "Düzeltme sebebi zorunlu") -> str:
    s = (sebep or "").strip()
    if len(s) < SEBEP_EN_AZ:
        raise HTTPException(422, f"{ne} (en az {SEBEP_EN_AZ} karakter)")
    return s


async def _liste(liste_id: str, user: dict) -> dict:
    liste = await db.metraj_listeleri.find_one(apply_firma_scope({"id": liste_id}, user), {"_id": 0})
    if not liste:
        raise HTTPException(404, "Metraj listesi bulunamadı")
    return liste


async def _kalem(kalem_id: str, user: dict) -> dict:
    kalem = await db.metraj_kalemleri.find_one(apply_firma_scope({"id": kalem_id}, user), {"_id": 0})
    if not kalem:
        raise HTTPException(404, "Metraj kalemi bulunamadı")
    return kalem


def _onay_gerekli(user: dict, neden: str):
    if not has_permission(user, ONAY_IZNI):
        raise HTTPException(403, f"{neden} yalnızca 'Metraj Düzeltme ve Onay' yetkisi olan kullanıcılar yapabilir "
                                 "(proje mühendisi / şef).")


async def _sayaclar(liste_idler: List[str]) -> Dict[str, dict]:
    if not liste_idler:
        return {}
    boru = [
        {"$match": {"liste_id": {"$in": liste_idler}}},
        {"$group": {
            "_id": "$liste_id",
            "kalem_sayisi": {"$sum": 1},
            "duzeltilmis_sayisi": {"$sum": {"$cond": [{"$ne": [{"$ifNull": ["$duzeltilmis_miktar", None]}, None]}, 1, 0]}},
            "olculemez_sayisi": {"$sum": {"$cond": [{"$eq": ["$guven", "ölçülemez"]}, 1, 0]}},
        }},
    ]
    return {r["_id"]: {k: v for k, v in r.items() if k != "_id"} async for r in db.metraj_kalemleri.aggregate(boru)}


async def _proje_adlari(idler) -> Dict[str, str]:
    idler = [i for i in set(idler) if i]
    if not idler:
        return {}
    return {p["id"]: p.get("proje_adi") or "" async for p in db.projeler.find({"id": {"$in": idler}}, {"_id": 0, "id": 1, "proje_adi": 1})}


def _ozet(kalemler: List[dict], blok_adedi: int) -> List[dict]:
    """Malzeme + çap + birim bazında toplamlar (geçerli miktar, fire dahil, × blok adedi)."""
    gruplar: Dict[tuple, dict] = {}
    for k in kalemler:
        if k.get("gecerli_miktar") is None:
            continue
        anahtar = (k.get("malzeme") or "", k.get("cap") or "", k.get("birim") or "")
        g = gruplar.setdefault(anahtar, {"malzeme": anahtar[0], "cap": anahtar[1], "birim": anahtar[2],
                                         "gecerli": 0.0, "fire_dahil": 0.0})
        g["gecerli"] += k["gecerli_miktar"]
        g["fire_dahil"] += k.get("fire_dahil") or 0.0
    out = []
    for g in sorted(gruplar.values(), key=lambda x: (x["malzeme"].casefold(), cap_sira_anahtari(x["cap"]))):
        g["gecerli"] = round(g["gecerli"], 3)
        g["fire_dahil"] = round(g["fire_dahil"], 3)
        g["toplam_blok"] = round(g["fire_dahil"] * (blok_adedi or 1), 3)
        out.append(g)
    return out


async def _gecmis_yaz(kalem: dict, alan: str, eski, yeni, sebep: str, user: dict, islem_id: Optional[str],
                      geri_alinan_id: Optional[str] = None, tarih: Optional[str] = None) -> dict:
    kayit = {
        "id": str(uuid.uuid4()), "kalem_id": kalem["id"], "liste_id": kalem["liste_id"], "firma_adi": kalem["firma_adi"],
        "alan": alan, "eski_deger": eski, "yeni_deger": yeni, "sebep": sebep,
        "kullanici": user.get("id"), "kullanici_adi": kullanici_adi(user), "tarih": tarih or simdi(),
        "islem_id": islem_id, "geri_alinan_id": geri_alinan_id,
    }
    await db.metraj_duzeltmeleri.insert_one(dict(kayit))
    return kayit


def _alan_dogrula(alan: str, deger):
    if alan == "duzeltilmis_miktar":
        if deger is not None and (not sayi_mi(deger) or deger < 0):
            raise HTTPException(422, "Düzeltilmiş miktar 0 veya daha büyük bir sayı olmalı")
        return float(deger) if deger is not None else None
    if alan == "cap":
        return normalize_cap(deger)
    if alan == "malzeme":
        d = (deger or "").strip()
        if not d:
            raise HTTPException(422, "Malzeme boş olamaz")
        return d
    if alan == "birim":
        if deger not in BIRIMLER:
            raise HTTPException(422, f"Birim şunlardan biri olmalı: {', '.join(BIRIMLER)}")
        return deger
    if alan == "fire_orani":
        if not sayi_mi(deger) or not 0 <= deger <= 100:
            raise HTTPException(422, "Fire oranı 0–100 arası olmalı")
        return float(deger)
    if alan == "guven":
        if deger not in GUVENLER:
            raise HTTPException(422, f"Güven şunlardan biri olmalı: {', '.join(GUVENLER)}")
        return deger
    return (deger or "").strip()


# ------------------------------------------------------------------ öneriler

@router.get("/oneriler")
async def oneriler(user: dict = Depends(get_current_user)):
    require_permission(user, "metraj_view")
    flt = apply_firma_scope({}, user)
    bolumler = [b for b in await db.metraj_kalemleri.distinct("bolum", flt) if b]
    malzemeler = [m for m in await db.metraj_kalemleri.distinct("malzeme", flt) if m]
    bloklar = [b for b in await db.metraj_listeleri.distinct("blok_tipi", flt) if b]
    def birlestir(a, b):
        gorulen, out = set(), []
        for x in [*a, *sorted(b)]:
            if x.casefold() not in gorulen:
                gorulen.add(x.casefold())
                out.append(x)
        return out
    return {
        "sistemler": SISTEMLER, "durumlar": DURUMLAR, "birimler": BIRIMLER, "guvenler": GUVENLER, "kaynaklar": KAYNAKLAR,
        "bolumler": birlestir(BOLUM_ONERILERI, bolumler), "malzemeler": birlestir(MALZEME_ONERILERI, malzemeler),
        "blok_tipleri": birlestir(["A", "A1", "B", "B1", "C"], bloklar),
        "varsayilan_fire_orani": VARSAYILAN_FIRE, "sebep_en_az": SEBEP_EN_AZ,
        "duzeltme_yetkisi": has_permission(user, ONAY_IZNI), "ekleme_yetkisi": has_permission(user, "metraj_create"),
    }


# ------------------------------------------------------------------ listeler

@router.get("/listeler")
async def listeleri_getir(
    proje_id: Optional[str] = None, blok_tipi: Optional[str] = None, sistem: Optional[str] = None,
    durum: Optional[str] = None, user: dict = Depends(get_current_user),
):
    require_permission(user, "metraj_view")
    flt: Dict[str, Any] = {}
    if proje_id:
        flt["proje_id"] = None if proje_id == "__projesiz__" else proje_id
    if blok_tipi:
        flt["blok_tipi"] = blok_tipi
    if sistem:
        flt["sistem"] = sistem
    if durum:
        flt["durum"] = durum
    listeler = await db.metraj_listeleri.find(apply_firma_scope(flt, user), {"_id": 0}) \
        .sort("guncelleme_tarihi", -1).to_list(2000)
    sayac = await _sayaclar([l["id"] for l in listeler])
    adlar = await _proje_adlari(l.get("proje_id") for l in listeler)
    for l in listeler:
        l.update({"kalem_sayisi": 0, "duzeltilmis_sayisi": 0, "olculemez_sayisi": 0, **sayac.get(l["id"], {})})
        l["proje_adi"] = adlar.get(l.get("proje_id"), "")
    return listeler


@router.post("/listeler")
async def liste_olustur(body: ListeGirdi, user: dict = Depends(get_current_user)):
    require_permission(user, "metraj_create")
    if body.sistem not in SISTEMLER:
        raise HTTPException(422, f"Sistem şunlardan biri olmalı: {', '.join(SISTEMLER)}")
    proje = await scoped_proje(user, body.proje_id, {"_id": 0, "firma_adi": 1, "proje_adi": 1})
    firma = require_write_firma(user, proje.get("firma_adi"))
    if not firma:
        raise HTTPException(400, "Projenin firması tanımlı değil; önce projeye firma atayın")
    now = simdi()
    blok = body.blok_tipi.strip()
    liste = {
        "id": str(uuid.uuid4()), "firma_adi": firma, "proje_id": body.proje_id, "blok_tipi": blok,
        "blok_adedi": body.blok_adedi, "sistem": body.sistem,
        "baslik": body.baslik.strip() or f"{body.sistem}{' – ' + blok + ' Blok' if blok else ''}",
        "aciklama": body.aciklama, "durum": "taslak", "revizyon": 0, "varsayilan_fire_orani": body.varsayilan_fire_orani,
        "olusturan": user.get("id"), "olusturan_adi": kullanici_adi(user), "olusturma_tarihi": now,
        "guncelleyen": user.get("id"), "guncelleyen_adi": kullanici_adi(user), "guncelleme_tarihi": now,
    }
    await db.metraj_listeleri.insert_one(dict(liste))
    return {**liste, "proje_adi": proje.get("proje_adi") or "", "kalem_sayisi": 0, "duzeltilmis_sayisi": 0,
            "olculemez_sayisi": 0}


@router.get("/listeler/{liste_id}")
async def liste_getir(liste_id: str, user: dict = Depends(get_current_user)):
    require_permission(user, "metraj_view")
    liste = await _liste(liste_id, user)
    kalemler = await db.metraj_kalemleri.find({"liste_id": liste_id}, {"_id": 0}).sort("sira", 1).to_list(5000)
    duzeltilen = set(await db.metraj_duzeltmeleri.distinct("kalem_id", {"liste_id": liste_id}))
    for k in kalemler:
        k["duzeltme_var"] = k["id"] in duzeltilen
    adlar = await _proje_adlari([liste.get("proje_id")])
    liste["proje_adi"] = adlar.get(liste.get("proje_id"), "")
    liste.update({
        "kalem_sayisi": len(kalemler),
        "duzeltilmis_sayisi": sum(1 for k in kalemler if k.get("duzeltilmis_miktar") is not None),
        "olculemez_sayisi": sum(1 for k in kalemler if k.get("guven") == "ölçülemez"),
    })
    return {"liste": liste, "kalemler": kalemler, "ozet": _ozet(kalemler, liste.get("blok_adedi") or 1)}


@router.put("/listeler/{liste_id}")
async def liste_guncelle(liste_id: str, body: ListeGirdi, user: dict = Depends(get_current_user)):
    require_permission(user, "metraj_create")
    liste = await _liste(liste_id, user)
    if liste.get("durum") == "onaylı":
        _onay_gerekli(user, "Onaylı listeyi değiştirmeyi")
    if body.sistem not in SISTEMLER:
        raise HTTPException(422, f"Sistem şunlardan biri olmalı: {', '.join(SISTEMLER)}")
    if body.proje_id != liste.get("proje_id"):
        proje = await scoped_proje(user, body.proje_id, {"_id": 0, "firma_adi": 1})
        if proje.get("firma_adi") != liste["firma_adi"]:
            raise HTTPException(400, "Liste başka bir firmanın projesine taşınamaz")
    require_write_firma(user, liste["firma_adi"])
    eski_adet = int(liste.get("blok_adedi") or 1)
    if body.blok_adedi != eski_adet:
        sebep = _sebep_kontrol(body.sebep, "Blok adedi değişikliği için sebep zorunlu")
        await db.metraj_duzeltmeleri.insert_one({
            "id": str(uuid.uuid4()), "kalem_id": None, "liste_id": liste_id, "firma_adi": liste["firma_adi"],
            "alan": "blok_adedi", "eski_deger": eski_adet, "yeni_deger": body.blok_adedi, "sebep": sebep,
            "kullanici": user.get("id"), "kullanici_adi": kullanici_adi(user), "tarih": simdi(),
            "islem_id": None, "geri_alinan_id": None,
        })
    await db.metraj_listeleri.update_one({"id": liste_id}, {"$set": {
        "proje_id": body.proje_id, "blok_tipi": body.blok_tipi.strip(), "blok_adedi": body.blok_adedi,
        "sistem": body.sistem, "baslik": body.baslik.strip() or liste.get("baslik"), "aciklama": body.aciklama,
        "varsayilan_fire_orani": body.varsayilan_fire_orani}})
    await revizyon_uygula(db, liste, user)
    return await liste_getir(liste_id, user)


@router.put("/listeler/{liste_id}/durum")
async def durum_degistir(liste_id: str, body: DurumGirdi, user: dict = Depends(get_current_user)):
    require_permission(user, "metraj_view")
    if body.durum not in DURUMLAR:
        raise HTTPException(422, f"Durum şunlardan biri olmalı: {', '.join(DURUMLAR)}")
    liste = await _liste(liste_id, user)
    require_write_firma(user, liste["firma_adi"])
    if body.durum == "onaylı" or liste.get("durum") == "onaylı":
        _onay_gerekli(user, "Onaylama ve onayı kaldırmayı")
    else:
        require_permission(user, "metraj_create")
    now = simdi()
    set_ = {"durum": body.durum, "guncelleyen": user.get("id"), "guncelleyen_adi": kullanici_adi(user),
            "guncelleme_tarihi": now}
    if body.durum == "onaylı":
        set_["onay_bilgisi"] = {"tarih": now, "kullanici": user.get("id"), "kullanici_adi": kullanici_adi(user),
                                "revizyon": liste.get("revizyon", 0)}
    await db.metraj_listeleri.update_one({"id": liste_id}, {"$set": set_})
    return await liste_getir(liste_id, user)


@router.delete("/listeler/{liste_id}")
async def liste_sil(liste_id: str, user: dict = Depends(get_current_user)):
    require_permission(user, "metraj_create")
    liste = await _liste(liste_id, user)
    require_write_firma(user, liste["firma_adi"])
    if liste.get("durum") != "taslak":
        raise HTTPException(409, "Yalnızca taslak listeler silinebilir")
    if await db.metraj_duzeltmeleri.find_one({"liste_id": liste_id}, {"_id": 1}):
        raise HTTPException(409, "Düzeltme geçmişi olan liste silinemez")
    from routers.metraj_proje import liste_okumalarini_sil
    await liste_okumalarini_sil(liste_id, liste["firma_adi"])
    from routers.metraj_hesap import hesaplari_sil
    await hesaplari_sil(liste_id, liste["firma_adi"])
    await db.metraj_kalemleri.delete_many({"liste_id": liste_id, "firma_adi": liste["firma_adi"]})
    await db.metraj_listeleri.delete_one({"id": liste_id, "firma_adi": liste["firma_adi"]})
    return {"ok": True}


@router.get("/listeler/{liste_id}/gecmis")
async def liste_gecmisi(liste_id: str, user: dict = Depends(get_current_user)):
    require_permission(user, "metraj_view")
    await _liste(liste_id, user)
    return await db.metraj_duzeltmeleri.find({"liste_id": liste_id}, {"_id": 0}).sort("tarih", -1).to_list(5000)


# ------------------------------------------------------------------ kalemler

async def kalemleri_ekle(liste_id: str, body: KalemlerGirdi, user: dict, kaynak: str = "manuel",
                         referanslar: Optional[List[Optional[dict]]] = None) -> dict:
    require_permission(user, "metraj_create")
    liste = await _liste(liste_id, user)
    firma = require_write_firma(user, liste["firma_adi"])
    if liste.get("durum") == "onaylı":
        _onay_gerekli(user, "Onaylı listeye kalem eklemeyi")
    son = await db.metraj_kalemleri.find_one({"liste_id": liste_id}, {"_id": 0, "sira": 1}, sort=[("sira", -1)])
    sira = (son or {}).get("sira") or 0
    now = simdi()
    eklenen, mevcut = [], 0
    for i, g in enumerate(body.kalemler):
        if g.birim not in BIRIMLER:
            raise HTTPException(422, f"Birim şunlardan biri olmalı: {', '.join(BIRIMLER)}")
        if g.guven not in GUVENLER:
            raise HTTPException(422, f"Güven şunlardan biri olmalı: {', '.join(GUVENLER)}")
        if g.id:
            var = await db.metraj_kalemleri.find_one({"id": g.id}, {"_id": 0, "liste_id": 1})
            if var:
                if var["liste_id"] != liste_id:
                    raise HTTPException(409, "Kalem kimliği başka bir listede kullanılıyor")
                mevcut += 1  # tekrar gönderim: çift kayıt olmaz
                continue
        sira += 1
        kalem = kalem_hesapla({
            "id": g.id or str(uuid.uuid4()), "liste_id": liste_id, "firma_adi": firma, "sira": sira,
            "bolum": g.bolum.strip(), "malzeme": g.malzeme.strip(), "cap": g.cap, "birim": g.birim,
            "proje_miktari": g.proje_miktari, "duzeltilmis_miktar": None,
            "fire_orani": g.fire_orani if g.fire_orani is not None else liste.get("varsayilan_fire_orani", VARSAYILAN_FIRE),
            "kaynak": kaynak, "guven": g.guven,
            "kaynak_referansi": (referanslar[i] if referanslar else None), "not": g.not_.strip(),
            "olusturan": user.get("id"), "olusturan_adi": kullanici_adi(user), "olusturma_tarihi": now,
            "guncelleme_tarihi": now,
        })
        await db.metraj_kalemleri.insert_one(dict(kalem))
        eklenen.append(kalem)
    if eklenen:
        await revizyon_uygula(db, liste, user)
    return {"eklenen": eklenen, "mevcut": mevcut}


@router.post("/listeler/{liste_id}/kalemler")
async def kalem_ekle(liste_id: str, body: KalemlerGirdi, user: dict = Depends(get_current_user)):
    return await kalemleri_ekle(liste_id, body, user)


@router.delete("/kalemler/{kalem_id}")
async def kalem_sil(kalem_id: str, user: dict = Depends(get_current_user)):
    require_permission(user, "metraj_create")
    kalem = await _kalem(kalem_id, user)
    require_write_firma(user, kalem["firma_adi"])
    liste = await _liste(kalem["liste_id"], user)
    if liste.get("durum") != "taslak":
        raise HTTPException(409, "Yalnızca taslak listede kalem silinebilir; düzeltme kullanın")
    if await db.metraj_duzeltmeleri.find_one({"kalem_id": kalem_id}, {"_id": 1}):
        raise HTTPException(409, "Düzeltme geçmişi olan kalem silinemez")
    await db.metraj_kalemleri.delete_one({"id": kalem_id, "firma_adi": kalem["firma_adi"]})
    await revizyon_uygula(db, liste, user)
    return {"ok": True}


async def duzelt(kalem_id: str, body: DuzeltGirdi, user: dict, base_updated_at: Optional[str] = None) -> dict:
    _onay_gerekli(user, "Düzeltmeyi")
    kalem = await _kalem(kalem_id, user)
    require_write_firma(user, kalem["firma_adi"])
    if body.id and await db.metraj_duzeltmeleri.find_one({"islem_id": body.id, "kalem_id": kalem_id}, {"_id": 1}):
        return {"kalem": kalem, "kayitlar": [], "tekrar": True}
    sebep = _sebep_kontrol(body.sebep)
    alanlar = {}
    for alan in DUZELTILEBILIR:
        model_adi = "not_" if alan == "not" else alan
        if model_adi in body.model_fields_set:
            alanlar[alan] = _alan_dogrula(alan, getattr(body, model_adi))
    degisen = {a: v for a, v in alanlar.items() if v != kalem.get(a)}
    if not degisen:
        raise HTTPException(422, "Değişiklik yok")
    cakisma_kontrol(cakisma_belgesi(kalem), base_updated_at)
    liste = await _liste(kalem["liste_id"], user)
    now = simdi()
    kayitlar = [await _gecmis_yaz(kalem, a, kalem.get(a), v, sebep, user, body.id, tarih=now) for a, v in degisen.items()]
    yeni = kalem_hesapla({**kalem, **degisen, "guncelleme_tarihi": now, "guncelleyen": user.get("id"),
                          "guncelleyen_adi": kullanici_adi(user)})
    await db.metraj_kalemleri.update_one({"id": kalem_id}, {"$set": {k: v for k, v in yeni.items() if k != "id"}})
    await revizyon_uygula(db, liste, user)
    return {"kalem": yeni, "kayitlar": kayitlar}


@router.post("/kalemler/{kalem_id}/duzelt")
async def kalem_duzelt(kalem_id: str, body: DuzeltGirdi, user: dict = Depends(get_current_user),
                       base_updated_at: Optional[str] = Query(default=None)):
    return await duzelt(kalem_id, body, user, base_updated_at)


async def geri_al(kalem_id: str, body: GeriAlGirdi, user: dict, base_updated_at: Optional[str] = None) -> dict:
    _onay_gerekli(user, "Düzeltmeyi geri almayı")
    kalem = await _kalem(kalem_id, user)
    require_write_firma(user, kalem["firma_adi"])
    if body.id and await db.metraj_duzeltmeleri.find_one({"islem_id": body.id, "kalem_id": kalem_id}, {"_id": 1}):
        return {"kalem": kalem, "kayitlar": [], "tekrar": True}
    gecmis = await db.metraj_duzeltmeleri.find({"kalem_id": kalem_id, "alan": "duzeltilmis_miktar"}, {"_id": 0}).to_list(5000)
    hedef = geri_alinacak(gecmis)
    if not hedef:
        raise HTTPException(422, "Geri alınacak miktar düzeltmesi yok")
    cakisma_kontrol(cakisma_belgesi(kalem), base_updated_at)
    sebep = (body.sebep or "").strip()
    sebep = sebep if len(sebep) >= SEBEP_EN_AZ else "Düzeltme geri alındı"
    liste = await _liste(kalem["liste_id"], user)
    now = simdi()
    onceki = hedef.get("eski_deger")
    kayit = await _gecmis_yaz(kalem, "duzeltilmis_miktar", kalem.get("duzeltilmis_miktar"), onceki, sebep, user,
                              body.id, geri_alinan_id=hedef["id"], tarih=now)
    yeni = kalem_hesapla({**kalem, "duzeltilmis_miktar": onceki, "guncelleme_tarihi": now,
                          "guncelleyen": user.get("id"), "guncelleyen_adi": kullanici_adi(user)})
    await db.metraj_kalemleri.update_one({"id": kalem_id}, {"$set": {k: v for k, v in yeni.items() if k != "id"}})
    await revizyon_uygula(db, liste, user)
    return {"kalem": yeni, "kayitlar": [kayit]}


@router.post("/kalemler/{kalem_id}/geri-al")
async def kalem_geri_al(kalem_id: str, body: GeriAlGirdi = Body(default_factory=GeriAlGirdi),
                        user: dict = Depends(get_current_user), base_updated_at: Optional[str] = Query(default=None)):
    return await geri_al(kalem_id, body, user, base_updated_at)


@router.get("/kalemler/{kalem_id}/gecmis")
async def kalem_gecmisi(kalem_id: str, user: dict = Depends(get_current_user)):
    require_permission(user, "metraj_view")
    kalem = await _kalem(kalem_id, user)
    kayitlar = await db.metraj_duzeltmeleri.find({"kalem_id": kalem_id}, {"_id": 0}).sort("tarih", -1).to_list(5000)
    hedef = geri_alinacak(kayitlar)
    return {"kalem": kalem, "kayitlar": kayitlar, "geri_alinabilir": hedef is not None,
            "geri_alinacak_deger": hedef.get("eski_deger") if hedef else None}


# ------------------------------------------------------------------ proje özeti, Excel, PDF

XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


def _dosya(icerik: bytes, ad: str, tur: str) -> StreamingResponse:
    return StreamingResponse(io.BytesIO(icerik), media_type=tur,
                             headers={"Content-Disposition": f"attachment; filename*=UTF-8''{quote(ad.replace(' ', '_'))}"})


async def _cikti_verisi(listeler: List[dict]) -> tuple:
    idler = [l["id"] for l in listeler]
    kalemler = await db.metraj_kalemleri.find({"liste_id": {"$in": idler}}, {"_id": 0}).to_list(50000) if idler else []
    gecmis = await db.metraj_duzeltmeleri.find({"liste_id": {"$in": idler}}, {"_id": 0}).to_list(50000) if idler else []
    return kalemler, gecmis


async def _proje_listeleri(proje_id: str, sistem: str, user: dict) -> tuple:
    require_permission(user, "metraj_view")
    if sistem not in SISTEMLER:
        raise HTTPException(422, f"Sistem şunlardan biri olmalı: {', '.join(SISTEMLER)}")
    proje = await scoped_proje(user, proje_id, {"_id": 0, "id": 1, "proje_adi": 1})
    listeler = await db.metraj_listeleri.find(apply_firma_scope({"proje_id": proje_id, "sistem": sistem}, user),
                                              {"_id": 0}).to_list(500)
    return proje, listeler


@router.get("/ozet")
async def proje_ozeti(proje_id: str = Query(..., min_length=1), sistem: str = Query(...),
                      user: dict = Depends(get_current_user)):
    """Seçilen proje + sistemdeki bütün blok tiplerinin malzeme + çap bazında birleşik özeti."""
    proje, listeler = await _proje_listeleri(proje_id, sistem, user)
    kalemler, _ = await _cikti_verisi(listeler)
    return {"proje_id": proje_id, "proje_adi": proje.get("proje_adi") or "", "sistem": sistem,
            **ozet_hesapla(listeler, kalemler)}


@router.get("/ozet/excel")
async def proje_ozeti_excel(proje_id: str = Query(..., min_length=1), sistem: str = Query(...),
                            user: dict = Depends(get_current_user)):
    proje, listeler = await _proje_listeleri(proje_id, sistem, user)
    kalemler, gecmis = await _cikti_verisi(listeler)
    icerik = excel_olustur(proje.get("proje_adi") or "", sistem, listeler, kalemler, gecmis, kullanici_adi(user))
    return _dosya(icerik, f"Metraj_{proje.get('proje_adi') or 'proje'}_{sistem}.xlsx", XLSX)


@router.get("/ozet/pdf")
async def proje_ozeti_pdf(proje_id: str = Query(..., min_length=1), sistem: str = Query(...),
                          user: dict = Depends(get_current_user)):
    proje, listeler = await _proje_listeleri(proje_id, sistem, user)
    kalemler, gecmis = await _cikti_verisi(listeler)
    icerik = pdf_olustur(proje.get("proje_adi") or "", sistem, listeler, kalemler, gecmis, kullanici_adi(user))
    return _dosya(icerik, f"Metraj_{proje.get('proje_adi') or 'proje'}_{sistem}.pdf", "application/pdf")


@router.get("/listeler/{liste_id}/excel")
async def liste_excel(liste_id: str, user: dict = Depends(get_current_user)):
    """Tek liste için aynı biçim: bir blok sayfası + Özet (geri yüklenebilir)."""
    require_permission(user, "metraj_view")
    liste = await _liste(liste_id, user)
    kalemler, gecmis = await _cikti_verisi([liste])
    adlar = await _proje_adlari([liste.get("proje_id")])
    icerik = excel_olustur(adlar.get(liste.get("proje_id"), ""), liste.get("sistem"), [liste], kalemler, gecmis,
                           kullanici_adi(user))
    return _dosya(icerik, f"Metraj_{liste.get('sistem')}_{liste.get('blok_tipi') or 'liste'}.xlsx", XLSX)


@router.get("/listeler/{liste_id}/pdf")
async def liste_pdf(liste_id: str, user: dict = Depends(get_current_user)):
    require_permission(user, "metraj_view")
    liste = await _liste(liste_id, user)
    kalemler, gecmis = await _cikti_verisi([liste])
    adlar = await _proje_adlari([liste.get("proje_id")])
    icerik = pdf_olustur(adlar.get(liste.get("proje_id"), ""), liste.get("sistem"), [liste], kalemler, gecmis,
                         kullanici_adi(user))
    return _dosya(icerik, f"Metraj_{liste.get('sistem')}_{liste.get('blok_tipi') or 'liste'}.pdf", "application/pdf")


# ------------------------------------------------------------------ Excel'den geri yükleme

EXCEL_EN_BUYUK = 10 * 1024 * 1024


class IceAktarSatiri(BaseModel):
    kalem_id: str = Field(min_length=1, max_length=64)
    yeni: Optional[float] = Field(default=None, ge=0)
    sebep: str = Field(default="", max_length=500)
    guncelleme_tarihi: Optional[str] = None


class IceAktarGirdi(BaseModel):
    satirlar: List[IceAktarSatiri] = Field(min_length=1, max_length=2000)
    toplu_sebep: str = Field(default="", max_length=500)


@router.post("/excel-ice-aktar/onizle")
async def excel_onizle(dosya: UploadFile = File(...), user: dict = Depends(get_current_user)):
    """İndirilen Excel'deki Düzeltilmiş farklarını kaydetmeden gösterir (eski → yeni); proje miktarı değişiklikleri uyarıdır."""
    _onay_gerekli(user, "Excel'den düzeltme yüklemeyi")
    icerik = await dosya.read(EXCEL_EN_BUYUK + 1)
    if len(icerik) > EXCEL_EN_BUYUK:
        raise HTTPException(413, "Dosya 10 MB'tan büyük olamaz")
    try:
        satirlar = excel_oku(icerik)
    except Exception:  # noqa: BLE001 — bozuk / xlsx olmayan dosya
        raise HTTPException(422, "Dosya okunamadı. Ekipmanİz'den indirilen .xlsx dosyasını yükleyin.")
    if not satirlar:
        raise HTTPException(422, "Dosyada kalem satırı bulunamadı. Ekipmanİz'den indirilen metraj Excel'ini yükleyin.")
    idler = list({s["kalem_id"] for s in satirlar})
    kalemler = {k["id"]: k async for k in db.metraj_kalemleri.find(apply_firma_scope({"id": {"$in": idler}}, user), {"_id": 0})}
    liste_idler = list({k["liste_id"] for k in kalemler.values()})
    listeler = {l["id"]: l async for l in db.metraj_listeleri.find(apply_firma_scope({"id": {"$in": liste_idler}}, user), {"_id": 0})}
    kalemler = {i: k for i, k in kalemler.items() if k["liste_id"] in listeler}
    return {"satir_sayisi": len(satirlar), **farklari_bul(satirlar, kalemler, listeler)}


@router.post("/excel-ice-aktar/uygula")
async def excel_uygula(body: IceAktarGirdi, user: dict = Depends(get_current_user)):
    """Önizlemede onaylanan satırları düzeltme akışıyla kaydeder. Her satırda sebep zorunlu (satır sebebi ya da toplu sebep);
    biri bile eksikse hiçbir şey kaydedilmez. Önizlemeden sonra değişmiş kalem çakışma olarak döner, üzerine yazılmaz."""
    _onay_gerekli(user, "Excel'den düzeltme yüklemeyi")
    toplu = (body.toplu_sebep or "").strip()
    eksik = [s.kalem_id for s in body.satirlar if len((s.sebep or "").strip() or toplu) < SEBEP_EN_AZ]
    if eksik:
        raise HTTPException(422, {"message": f"{len(eksik)} satırda sebep eksik (en az {SEBEP_EN_AZ} karakter). "
                                             "Hiçbir değişiklik kaydedilmedi.", "eksik": eksik})
    uygulanan, cakisma, atlanan = [], [], []
    for s in body.satirlar:
        sebep = (s.sebep or "").strip() or toplu
        try:
            sonuc = await duzelt(s.kalem_id, DuzeltGirdi(duzeltilmis_miktar=s.yeni, sebep=sebep), user,
                                 s.guncelleme_tarihi)
            uygulanan.append({"kalem_id": s.kalem_id, "kalem": sonuc["kalem"]})
        except HTTPException as e:
            if e.status_code == 409:
                cakisma.append({"kalem_id": s.kalem_id, "mesaj": "Önizlemeden sonra başka biri değiştirdi; kaydedilmedi"})
            elif e.status_code == 404:
                atlanan.append({"kalem_id": s.kalem_id, "mesaj": "Kalem bulunamadı"})
            elif e.status_code == 422:
                atlanan.append({"kalem_id": s.kalem_id, "mesaj": str(e.detail)})
            else:
                raise
    return {"uygulanan": len(uygulanan), "kalemler": [u["kalem"] for u in uygulanan], "cakisma": cakisma,
            "atlanan": atlanan}
