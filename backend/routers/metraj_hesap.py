"""
Metraj — "Projeden hesapla" M4: katman eşleme, hat zincirleri, çap atama, kontrol ve listeye aktarma.

Koleksiyonlar
  metraj_proje_hesaplari     okuma başına bir hesap belgesi (eşleme, alan eşleme, çizgi ataması, zincir
                             düzeltmeleri, bölümler, semboller, kolonlar, ayarlar + küçük sonuç özeti). Zincir
                             çizgileri GridFS `metraj_proje` kovasında (`zincir_dosya_id`, gzip JSON).
  metraj_esleme_sablonlari   firma + proje başına katman eşleme şablonu; aynı projenin diğer blok dosyalarında
                             otomatik önerilir.

Hiçbir sonuç onaysız listeye yazılmaz: kalemler yalnızca `POST .../aktar` ile (çap belirsiz grup boşken) yazılır.
Yeniden aktarımda (yeni revizyon) aynı (bölüm, malzeme, çap) anahtarlı otomatik kalemin yalnızca proje_miktari
güncellenir; duzeltilmis_miktar korunur. Elle girilmiş (kaynak=manuel) kalemlere hiç dokunulmaz.

Firma: tüm okuma/yazma `apply_firma_scope`, yazma `require_write_firma(user, okuma.firma_adi)`.
"""
from __future__ import annotations

import asyncio
import gzip
import json
import uuid
from typing import List, Optional

from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel, Field

from database import db
from routers.auth import get_current_user
from routers.metraj_liste import KalemGirdi, KalemlerGirdi, _gecmis_yaz, _onay_gerekli, kalemleri_ekle
from services import metraj_hesap as hesap
from services import metraj_proje as servis
from services import metraj_proje_okuyucu as okuyucu
from services.metraj_cap import normalize_cap
from services.metraj_liste import kalem_hesapla, kullanici_adi, revizyon_uygula, sayi_mi, simdi
from services.permissions import apply_firma_scope, require_permission, require_write_firma

router = APIRouter(prefix="/metraj", tags=["Metraj — Projeden hesapla (M4)"])

DEGISIM_ESIGI = 0.05      # yeni proje miktarı eskisinden %5'ten fazla farklıysa düzeltmeli kalemde uyarı
_DURUM_ALANLARI = ("esleme", "alan_esleme", "cizgi_atama", "zincir_duzeltme", "bolumler", "semboller", "kolonlar",
                   "ayarlar")
# Önceki revizyonun hesabından taşınanlar (koordinat/ada bağlı olanlar; öğe/zincir kimlikleri taşınmaz)
_TASINAN = ("alan_esleme", "bolumler", "semboller", "kolonlar", "ayarlar")


# ------------------------------------------------------------------ modeller

class Esleme(BaseModel):
    katman: str = Field(max_length=300)
    tur: str
    malzeme: str = Field(default="", max_length=200)
    sistem: str = Field(default="", max_length=60)
    cift: bool = False


class AlanEsleme(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()), max_length=64)
    katman: str = Field(max_length=300)
    kutu: List[float] = Field(min_length=4, max_length=4)
    tur: str
    malzeme: str = Field(default="", max_length=200)
    sistem: str = Field(default="", max_length=60)
    cift: bool = False


class CizgiAtama(BaseModel):
    oge: int = Field(ge=0)
    tur: str
    malzeme: str = Field(default="", max_length=200)
    sistem: str = Field(default="", max_length=60)
    cift: bool = False


class ZincirDuzeltme(BaseModel):
    zincir: str = Field(max_length=64)
    cap: Optional[str] = Field(default=None, max_length=40)
    haric: bool = False
    bolum: Optional[str] = Field(default=None, max_length=120)


class Bolum(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()), max_length=64)
    ad: str = Field(min_length=1, max_length=120)
    kutu: List[float] = Field(min_length=4, max_length=4)


class Sembol(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()), max_length=64)
    aday_id: Optional[str] = Field(default=None, max_length=64)
    kutu: Optional[List[float]] = Field(default=None, min_length=4, max_length=4)
    tur: str = "diger"
    ad: str = Field(default="", max_length=200)
    bolum: Optional[str] = Field(default=None, max_length=120)


class Kolon(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()), max_length=64)
    no: str = Field(min_length=1, max_length=40)
    baslangic_kat: int = Field(ge=-20, le=200)
    bitis_kat: int = Field(ge=-20, le=200)
    kat_yuksekligi: Optional[float] = Field(default=None, gt=0, le=20)
    caplar: List[str] = Field(default_factory=list, max_length=220)
    cift: bool = False
    malzeme: str = Field(default="", max_length=200)
    bolum: str = Field(default="Kolonlar", max_length=120)
    oneriden: bool = False


class Ayarlar(BaseModel):
    uc_tol_cm: float = Field(default=1.0, gt=0, le=50)
    bosluk_cm: float = Field(default=3.0, ge=0, le=100)
    etiket_mesafe_cm: float = Field(default=75.0, gt=0, le=1000)
    kat_yuksekligi: float = Field(default=2.91, gt=0, le=20)
    yuk_tol_yuzde: float = Field(default=1.0, ge=0, le=50)


class HesapGirdi(BaseModel):
    """Gönderilen alanlar değişir, gönderilmeyenler korunur. Boş gövde = yeniden hesapla."""
    esleme: Optional[List[Esleme]] = Field(default=None, max_length=5000)
    alan_esleme: Optional[List[AlanEsleme]] = Field(default=None, max_length=500)
    cizgi_atama: Optional[List[CizgiAtama]] = Field(default=None, max_length=20000)
    zincir_duzeltme: Optional[List[ZincirDuzeltme]] = Field(default=None, max_length=20000)
    bolumler: Optional[List[Bolum]] = Field(default=None, max_length=200)
    semboller: Optional[List[Sembol]] = Field(default=None, max_length=500)
    kolonlar: Optional[List[Kolon]] = Field(default=None, max_length=500)
    ayarlar: Optional[Ayarlar] = None


class SecGirdi(BaseModel):
    x: float
    y: float
    r: float = Field(gt=0)


class AktarGirdi(BaseModel):
    fittings: bool = False


# ------------------------------------------------------------------ yardımcılar

async def _okuma(okuma_id: str, user: dict) -> dict:
    d = await db.metraj_proje_okumalari.find_one(apply_firma_scope({"id": okuma_id}, user),
                                                 {"_id": 0, "ozet.belirsiz_ornekler": 0, "alan_ozeti": 0})
    if not d:
        raise HTTPException(404, "Proje okuması bulunamadı")
    return d


async def _liste(liste_id: str, user: dict) -> dict:
    d = await db.metraj_listeleri.find_one(apply_firma_scope({"id": liste_id}, user), {"_id": 0})
    if not d:
        raise HTTPException(404, "Metraj listesi bulunamadı")
    return d


def _tur_kontrol(tur: str):
    if tur not in hesap.ESLEME_TURLERI:
        raise HTTPException(422, "Eşleme türü boru, mimari, sembol ya da yok olmalı")


def _spec(e) -> dict:
    d = {"tur": e.tur}
    if e.tur == "boru":
        if not e.malzeme.strip():
            raise HTTPException(422, "Boru eşlemesinde malzeme seçilmeli")
        d.update({"malzeme": e.malzeme.strip(), "sistem": e.sistem.strip(), "cift": bool(e.cift)})
    return d


def _esleme_dict(liste_: list) -> dict:
    return {e["katman"]: {k: v for k, v in e.items() if k not in ("katman", "kaynak")} for e in liste_ or []}


def _durum(belge: dict) -> dict:
    """Belgedeki saklama biçiminden (listeler) hesap motorunun beklediği biçime."""
    return {
        "esleme": _esleme_dict(belge.get("esleme")),
        "alan_esleme": belge.get("alan_esleme") or [],
        "cizgi_atama": {str(c["oge"]): {k: v for k, v in c.items() if k != "oge"} for c in belge.get("cizgi_atama") or []},
        "zincir_duzeltme": {z["zincir"]: z for z in belge.get("zincir_duzeltme") or []},
        "bolumler": belge.get("bolumler") or [],
        "semboller": belge.get("semboller") or [],
        "kolonlar": belge.get("kolonlar") or [],
        "ayarlar": belge.get("ayarlar") or {},
    }


async def _sablon(firma: str, proje_id: Optional[str]) -> dict:
    if not proje_id:
        return {}
    s = await db.metraj_esleme_sablonlari.find_one({"firma_adi": firma, "proje_id": proje_id}, {"_id": 0})
    return _esleme_dict((s or {}).get("esleme"))


async def _yeni_belge(okuma: dict, liste: dict) -> dict:
    """Okuma için ilk hesap belgesi: şablondan/öneriden eşleme + önceki revizyonun alanları."""
    katmanlar = [k["ad"] for k in (okuma.get("ozet") or {}).get("katmanlar") or []]
    sablon = await _sablon(okuma["firma_adi"], liste.get("proje_id"))
    esleme = hesap.esleme_hazirla(katmanlar, sablon, liste.get("sistem") or "")
    belge = {"id": str(uuid.uuid4()), "okuma_id": okuma["id"], "liste_id": okuma["liste_id"],
             "firma_adi": okuma["firma_adi"], "revizyon_no": okuma.get("revizyon_no"),
             "esleme": [{"katman": k, **v} for k, v in esleme.items()], "alan_esleme": [], "cizgi_atama": [],
             "zincir_duzeltme": [], "bolumler": [], "semboller": [], "kolonlar": [], "ayarlar": {},
             "sablondan": bool(sablon), "hesaplandi": False, "olusturma_tarihi": simdi()}
    onceki = await db.metraj_proje_hesaplari.find(
        {"liste_id": okuma["liste_id"], "firma_adi": okuma["firma_adi"], "okuma_id": {"$ne": okuma["id"]}},
        {"_id": 0}).sort("revizyon_no", -1).to_list(1)
    if onceki:
        for a in _TASINAN:
            belge[a] = onceki[0].get(a) or belge[a]
        belge["onceki_hesap_okuma_id"] = onceki[0]["okuma_id"]
    return belge


async def _belge(okuma: dict, liste: dict) -> dict:
    b = await db.metraj_proje_hesaplari.find_one({"okuma_id": okuma["id"], "firma_adi": okuma["firma_adi"]},
                                                 {"_id": 0})
    return b or await _yeni_belge(okuma, liste)


async def _geometri(okuma: dict) -> bytes:
    akis = await servis.kova(db).open_download_stream(ObjectId(okuma["geometri_dosya_id"]))
    return await akis.read()


def _hesapla(paket: bytes, durum: dict, katsayi: float, alanlar: list) -> dict:
    return hesap.hesapla(okuyucu.geometri_ac(paket), durum, katsayi, alanlar)


_OZET_ALANLARI = ("ayarlar", "gruplar", "belirsiz", "cap_toplam", "kalemler", "kolon_kalemleri", "sembol_kalemleri",
                  "sembol_adaylari", "fittings", "yuk_uyarilari", "kolon_onerileri", "istatistik", "onay_hazir")


async def _hesapla_kaydet(belge: dict, okuma: dict, user: dict) -> dict:
    if okuma.get("durum") != "hazir":
        raise HTTPException(409, "Dosya henüz işlenmedi")
    paket = await _geometri(okuma)
    sonuc = await asyncio.to_thread(_hesapla, paket, _durum(belge), okuma.get("birim_katsayisi") or 0.01,
                                    okuma.get("alanlar") or [])
    zincir_gz = gzip.compress(json.dumps(sonuc["zincirler"], ensure_ascii=False, separators=(",", ":"))
                              .encode("utf-8"), 6)
    kova = servis.kova(db)
    yeni_id = await kova.upload_from_stream(f"hesap-{okuma['id']}.json.gz", zincir_gz,
                                            metadata={"okuma_id": okuma["id"], "tur": "zincir"})
    eski_id = belge.get("zincir_dosya_id")
    belge.update({k: sonuc[k] for k in _OZET_ALANLARI})
    belge.update({"hesaplandi": True, "zincir_dosya_id": str(yeni_id), "hesap_tarihi": simdi(),
                  "hesaplayan_adi": kullanici_adi(user), "girdi_alan_tarih": okuma.get("alan_tarih"),
                  "girdi_katsayi": okuma.get("birim_katsayisi")})
    await db.metraj_proje_hesaplari.replace_one({"okuma_id": okuma["id"], "firma_adi": okuma["firma_adi"]},
                                                belge, upsert=True)
    if eski_id:
        try:
            await kova.delete(ObjectId(eski_id))
        except Exception:
            pass
    return belge


def _yanit(belge: dict, okuma: dict) -> dict:
    out = {k: v for k, v in belge.items() if k != "_id"}
    out["eskimis"] = bool(belge.get("hesaplandi")) and (
        belge.get("girdi_alan_tarih") != okuma.get("alan_tarih")
        or belge.get("girdi_katsayi") != okuma.get("birim_katsayisi"))
    out["birim_dogrulandi"] = bool(okuma.get("birim_dogrulama"))
    out["sembol_turleri"] = hesap.SEMBOL_TURLERI
    return out


# ------------------------------------------------------------------ uçlar

@router.get("/proje-hesaplari/{okuma_id}")
async def hesap_getir(okuma_id: str, user: dict = Depends(get_current_user)):
    require_permission(user, "metraj_view")
    okuma = await _okuma(okuma_id, user)
    liste = await _liste(okuma["liste_id"], user)
    return _yanit(await _belge(okuma, liste), okuma)


@router.get("/proje-hesaplari/{okuma_id}/zincirler")
async def zincirler(okuma_id: str, user: dict = Depends(get_current_user)):
    require_permission(user, "metraj_view")
    okuma = await _okuma(okuma_id, user)
    b = await db.metraj_proje_hesaplari.find_one({"okuma_id": okuma_id, "firma_adi": okuma["firma_adi"]},
                                                 {"_id": 0, "zincir_dosya_id": 1})
    if not b or not b.get("zincir_dosya_id"):
        raise HTTPException(409, "Henüz hesaplanmadı")
    akis = await servis.kova(db).open_download_stream(ObjectId(b["zincir_dosya_id"]))
    return Response(await akis.read(), media_type="application/json",
                    headers={"Content-Encoding": "gzip", "Cache-Control": "no-store"})


@router.put("/proje-hesaplari/{okuma_id}")
async def hesap_kaydet(okuma_id: str, body: HesapGirdi, user: dict = Depends(get_current_user)):
    require_permission(user, "metraj_create")
    okuma = await _okuma(okuma_id, user)
    firma = require_write_firma(user, okuma["firma_adi"])
    liste = await _liste(okuma["liste_id"], user)
    belge = await _belge(okuma, liste)
    katmanlar = {k["ad"] for k in (okuma.get("ozet") or {}).get("katmanlar") or []}

    if body.esleme is not None:
        mevcut = _esleme_dict(belge.get("esleme"))
        for e in body.esleme:
            _tur_kontrol(e.tur)
            if e.katman not in katmanlar:
                raise HTTPException(422, f"Katman bulunamadı: {e.katman}")
            mevcut[e.katman] = _spec(e)
        belge["esleme"] = [{"katman": k, **v} for k, v in mevcut.items()]
        # şablon: firma + proje başına; aynı projenin diğer blok dosyalarında önerilir
        if liste.get("proje_id"):
            s = await _sablon(firma, liste["proje_id"])
            s.update({k: v for k, v in mevcut.items()})
            await db.metraj_esleme_sablonlari.update_one(
                {"firma_adi": firma, "proje_id": liste["proje_id"]},
                {"$set": {"esleme": [{"katman": k, **v} for k, v in s.items()], "guncelleyen_adi": kullanici_adi(user),
                          "guncelleme_tarihi": simdi()},
                 "$setOnInsert": {"id": str(uuid.uuid4())}}, upsert=True)
    if body.alan_esleme is not None:
        out = []
        for a in body.alan_esleme:
            _tur_kontrol(a.tur)
            x1, y1, x2, y2 = a.kutu
            if not (x2 > x1 and y2 > y1):
                raise HTTPException(422, "Alan dikdörtgeni geçersiz")
            out.append({"id": a.id, "katman": a.katman, "kutu": [x1, y1, x2, y2], **_spec(a)})
        belge["alan_esleme"] = out
    if body.cizgi_atama is not None:
        out = []
        for c in body.cizgi_atama:
            _tur_kontrol(c.tur)
            out.append({"oge": c.oge, **_spec(c)})
        belge["cizgi_atama"] = out
    if body.zincir_duzeltme is not None:
        onceki = {z["zincir"]: z for z in belge.get("zincir_duzeltme") or []}
        out = []
        for z in body.zincir_duzeltme:
            cap = normalize_cap(z.cap) if z.cap else None
            if not cap and not z.haric and z.bolum is None:
                continue
            d = {"zincir": z.zincir, "cap": cap, "haric": z.haric, "bolum": z.bolum.strip() if z.bolum is not None else None}
            eski = onceki.get(z.zincir) or {}
            d["kullanici_adi"] = eski.get("kullanici_adi") if {k: eski.get(k) for k in ("cap", "haric", "bolum")} == \
                {k: d[k] for k in ("cap", "haric", "bolum")} else kullanici_adi(user)
            d["tarih"] = eski.get("tarih") if d["kullanici_adi"] == eski.get("kullanici_adi") and eski else simdi()
            out.append(d)
        belge["zincir_duzeltme"] = out
    if body.bolumler is not None:
        out = []
        for b in body.bolumler:
            x1, y1, x2, y2 = b.kutu
            if not (x2 > x1 and y2 > y1):
                raise HTTPException(422, "Bölüm dikdörtgeni geçersiz")
            out.append({"id": b.id, "ad": b.ad.strip(), "kutu": [x1, y1, x2, y2]})
        belge["bolumler"] = out
    if body.semboller is not None:
        out = []
        for s in body.semboller:
            if s.tur not in hesap.SEMBOL_TURLERI:
                raise HTTPException(422, "Sembol türü geçersiz")
            if not s.aday_id and not s.kutu:
                raise HTTPException(422, "Sembol için aday ya da dikdörtgen gerekli")
            out.append(s.model_dump())
        belge["semboller"] = out
    if body.kolonlar is not None:
        out = []
        for k in body.kolonlar:
            if k.bitis_kat <= k.baslangic_kat:
                raise HTTPException(422, f"Kolon {k.no}: bitiş katı başlangıç katından büyük olmalı")
            d = k.model_dump()
            d["caplar"] = [normalize_cap(c) for c in k.caplar]
            out.append(d)
        belge["kolonlar"] = out
    if body.ayarlar is not None:
        belge["ayarlar"] = body.ayarlar.model_dump()
    belge["guncelleyen_adi"] = kullanici_adi(user)
    belge = await _hesapla_kaydet(belge, okuma, user)
    return _yanit(belge, okuma)


def _sec(paket: bytes, x: float, y: float, r: float):
    import numpy as np
    geo = okuyucu.geometri_ac(paket)
    s = geo["seg"]
    if not len(s):
        return None
    ax, ay, bx, by = s[:, 1], s[:, 2], s[:, 3], s[:, 4]
    dx, dy = bx - ax, by - ay
    L2 = dx * dx + dy * dy
    t = np.clip(np.where(L2 > 0, ((x - ax) * dx + (y - ay) * dy) / np.where(L2 > 0, L2, 1), 0), 0, 1)
    d = np.hypot(x - (ax + t * dx), y - (ay + t * dy))
    i = int(np.argmin(d))
    if d[i] > r:
        return None
    oge = int(s[i, 6])
    m = s[:, 6] == oge
    return {"oge": oge, "katman": geo["katmanlar"][int(s[i, 0])], "uzunluk_birim": float(s[m, 5].sum()),
            "cizgi": [round(float(v), 3) for row in s[m][:, 1:5] for v in row][:4000],
            "kapali": oge in set(geo.get("kapali_ogeler") or [])}


@router.post("/proje-hesaplari/{okuma_id}/cizgi-sec")
async def cizgi_sec(okuma_id: str, body: SecGirdi, user: dict = Depends(get_current_user)):
    """Önizlemede dokunulan noktaya en yakın çizim öğesi (tek tek çizgi ataması için)."""
    require_permission(user, "metraj_view")
    okuma = await _okuma(okuma_id, user)
    if okuma.get("durum") != "hazir":
        raise HTTPException(409, "Dosya henüz işlenmedi")
    sonuc = await asyncio.to_thread(_sec, await _geometri(okuma), body.x, body.y, body.r)
    if not sonuc:
        raise HTTPException(404, "Dokunulan yerde çizgi yok")
    sonuc["uzunluk_m"] = round(sonuc["uzunluk_birim"] * (okuma.get("birim_katsayisi") or 0.01), 3)
    return sonuc


def _anahtar(bolum, malzeme, cap) -> tuple:
    return ((bolum or "").strip().casefold(), (malzeme or "").strip().casefold(), normalize_cap(cap))


@router.post("/proje-hesaplari/{okuma_id}/aktar")
async def aktar(okuma_id: str, body: AktarGirdi, user: dict = Depends(get_current_user)):
    """'Onayla ve metraja aktar' (fittings=false: boru + kolon + sembol) ya da fittings tahmini (fittings=true)."""
    require_permission(user, "metraj_create")
    okuma = await _okuma(okuma_id, user)
    firma = require_write_firma(user, okuma["firma_adi"])
    liste = await _liste(okuma["liste_id"], user)
    if liste.get("durum") == "onaylı":
        _onay_gerekli(user, "Onaylı listeye aktarmayı")
    belge = await db.metraj_proje_hesaplari.find_one({"okuma_id": okuma_id, "firma_adi": firma}, {"_id": 0})
    if not belge or not belge.get("hesaplandi"):
        raise HTTPException(409, "Önce hesaplayın")
    if _yanit(belge, okuma)["eskimis"]:
        raise HTTPException(409, "Birim ya da alanlar değişti; önce yeniden hesaplayın")
    if not okuma.get("birim_dogrulama"):
        raise HTTPException(409, "Önce birimi doğrulayın ('Bu ölçü sahada kaç metre?')")
    if belge.get("belirsiz"):
        raise HTTPException(409, f"Çap belirsiz {len(belge['belirsiz'])} hat var; çap atayın ya da "
                                 "'metraja girmez' deyin")

    kapsam = "fittings" if body.fittings else "metraj"
    if body.fittings:
        yeniler = [{"bolum": f["bolum"], "malzeme": f["malzeme"], "cap": f["cap"], "birim": "adet",
                    "proje_miktari": float(f["adet"]), "guven": "orta", "tur": "fittings"}
                   for f in belge.get("fittings") or []]
        kaynak = "otomatik-tahmin"
    else:
        yeniler = (belge.get("kalemler") or []) + (belge.get("kolon_kalemleri") or []) + \
                  (belge.get("sembol_kalemleri") or [])
        kaynak = "otomatik"
    if not yeniler:
        raise HTTPException(409, "Aktarılacak kalem yok")

    now = simdi()
    ref_ortak = {"tur": "proje_hesap", "kapsam": kapsam, "okuma_id": okuma_id,
                 "revizyon_no": okuma.get("revizyon_no"), "dosya_adi": okuma.get("dosya_adi"), "tarih": now,
                 "aktaran_adi": kullanici_adi(user)}
    tum = await db.metraj_kalemleri.find({"liste_id": liste["id"], "firma_adi": firma}, {"_id": 0}).to_list(20000)
    otomatik = {}
    manuel = set()
    for k in tum:
        ref = k.get("kaynak_referansi") or {}
        a = _anahtar(k.get("bolum"), k.get("malzeme"), k.get("cap"))
        if ref.get("tur") == "proje_hesap" and ref.get("kapsam", "metraj") == kapsam:
            otomatik[a] = k
        elif k.get("kaynak") == "manuel":
            manuel.add(a)

    eklenecek, refler, guncellenen, uyarilar = [], [], 0, 0
    gorulen = set()
    for y in yeniler:
        a = _anahtar(y["bolum"], y["malzeme"], y["cap"])
        gorulen.add(a)
        ref = {**ref_ortak, "tur_detay": y.get("tur"), "zincir_sayisi": y.get("zincir_sayisi")}
        eski = otomatik.get(a)
        if eski is None:
            not_ = y.get("not") or ""
            if a in manuel:
                not_ = (not_ + "; " if not_ else "") + "Aynı bölüm/malzeme/çapta elle girilmiş kalem var: çift sayım olmasın"
            eklenecek.append(KalemGirdi(bolum=y["bolum"], malzeme=y["malzeme"], cap=y["cap"], birim=y["birim"],
                                        proje_miktari=y["proje_miktari"], guven=y["guven"], **{"not": not_[:1000]}))
            refler.append(ref)
            continue
        yeni_m = y["proje_miktari"]
        eski_m = eski.get("proje_miktari")
        set_ = {"kaynak_referansi": ref, "projede_bulunamadi": False, "guncelleme_tarihi": now}
        uyari = None
        if sayi_mi(eski_m) and sayi_mi(yeni_m) and sayi_mi(eski.get("duzeltilmis_miktar")):
            if abs(yeni_m - eski_m) > DEGISIM_ESIGI * max(abs(eski_m), 1e-9):
                uyari = {"tur": "proje_degisti", "eski": eski_m, "yeni": yeni_m,
                         "duzeltme": eski["duzeltilmis_miktar"], "revizyon_no": okuma.get("revizyon_no"),
                         "metin": f"Proje değişti: eski {eski_m:g}, yeni {yeni_m:g}, düzeltmeniz "
                                  f"{eski['duzeltilmis_miktar']:g}, kontrol edin"}
                uyarilar += 1
        set_["proje_uyarisi"] = uyari
        if eski_m != yeni_m:
            set_["proje_miktari"] = yeni_m
        guven_duz = await db.metraj_duzeltmeleri.find_one({"kalem_id": eski["id"], "alan": "guven"}, {"_id": 1})
        if not guven_duz:
            set_["guven"] = y["guven"]
        yeni_kalem = kalem_hesapla({**eski, **set_})
        set_.update({k: yeni_kalem[k] for k in ("gecerli_miktar", "fire_dahil", "kaynak")})
        await db.metraj_kalemleri.update_one({"id": eski["id"], "firma_adi": firma}, {"$set": set_})
        if eski_m != yeni_m:
            await _gecmis_yaz(eski, "proje_miktari", eski_m, yeni_m,
                              f"Projeden yeniden hesaplandı (revizyon {okuma.get('revizyon_no')})", user, None)
        guncellenen += 1

    bulunamayan = 0
    for a, k in otomatik.items():
        if a in gorulen or k.get("projede_bulunamadi"):
            continue
        await db.metraj_kalemleri.update_one({"id": k["id"], "firma_adi": firma}, {"$set": {
            "projede_bulunamadi": True, "guncelleme_tarihi": now,
            "proje_uyarisi": {"tur": "projede_bulunamadi", "revizyon_no": okuma.get("revizyon_no"),
                              "metin": f"Projede bulunamadı (revizyon {okuma.get('revizyon_no')}); kontrol edin"}}})
        bulunamayan += 1

    eklenen = 0
    for i in range(0, len(eklenecek), 200):
        r = await kalemleri_ekle(liste["id"], KalemlerGirdi(kalemler=eklenecek[i:i + 200]), user, kaynak=kaynak,
                                 referanslar=refler[i:i + 200])
        eklenen += len(r["eklenen"])
    if guncellenen or bulunamayan:
        await revizyon_uygula(db, liste, user)
    await db.metraj_proje_hesaplari.update_one({"okuma_id": okuma_id, "firma_adi": firma}, {"$set": {
        f"aktarim.{kapsam}": {"tarih": now, "kullanici_adi": kullanici_adi(user), "eklenen": eklenen,
                              "guncellenen": guncellenen, "bulunamayan": bulunamayan}}})
    return {"eklenen": eklenen, "guncellenen": guncellenen, "projede_bulunamadi": bulunamayan,
            "uyari": uyarilar, "kapsam": kapsam}


async def hesaplari_sil(liste_id: str, firma_adi):
    """Liste silinirken hesap belgelerini ve zincir dosyalarını kaldırır."""
    kova = servis.kova(db)
    async for d in db.metraj_proje_hesaplari.find({"liste_id": liste_id, "firma_adi": firma_adi},
                                                  {"_id": 0, "zincir_dosya_id": 1}):
        if d.get("zincir_dosya_id"):
            try:
                await kova.delete(ObjectId(d["zincir_dosya_id"]))
            except Exception:
                pass
    await db.metraj_proje_hesaplari.delete_many({"liste_id": liste_id, "firma_adi": firma_adi})
