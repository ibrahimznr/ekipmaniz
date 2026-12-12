"""Periyodik kontrol firmaları (muayene kuruluşları) — yalnız platform admin.

Periyodik kontrolü gerçekleştiren firmanın bilgileri, logosu, akreditasyonları, ölçü aletleri
(kalibrasyon tarihleri) ve ekipman muayene (eski adıyla akredite muayene) belgeleri.

Koleksiyon `pk_firmalari` global platform verisidir (müşteri firmasına bağlı değil); okuma ve
yazma yalnız `role == "admin"`. Dosyalar (logo, belge taramaları) GridFS `pk_firma` kovasında;
belgedeki `dosyalar` listesi firmaya yüklenen dosyaları tutar, kayıtlar bunlara `dosya_id` ile bağlanır.
Kaydedilen firmada hiçbir kayda bağlı olmayan dosyalar kayıt sırasında silinir.
"""
from __future__ import annotations

import re
import uuid
from datetime import date, datetime, timezone
from typing import List, Optional
from urllib.parse import quote

from bson import ObjectId
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import Response
from motor.motor_asyncio import AsyncIOMotorGridFSBucket
from pydantic import BaseModel, Field, field_validator

from database import db
from routers.auth import get_current_user

router = APIRouter(prefix="/pk-firmalari", tags=["periyodik-kontrol-firmalari"])

KOVA = "pk_firma"
GORSEL = {"jpg": "image/jpeg", "jpeg": "image/jpeg", "png": "image/png", "webp": "image/webp"}
BELGE = {**GORSEL, "pdf": "application/pdf"}
LOGO_MAX = 2 * 1024 * 1024
BELGE_MAX = 20 * 1024 * 1024
EPOSTA_RE = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")
TELEFON_RE = re.compile(r"^\+?[0-9 ()-]{7,20}$")


def _simdi() -> str:
    return datetime.now(timezone.utc).isoformat()


def _admin(user: dict):
    if user.get("role") != "admin":
        raise HTTPException(403, "Bu işlem için yetkiniz yok")


def _kova() -> AsyncIOMotorGridFSBucket:
    return AsyncIOMotorGridFSBucket(db, bucket_name=KOVA)


def _tarih(v: Optional[str], ad: str) -> Optional[str]:
    v = (v or "").strip()
    if not v:
        return None
    try:
        return date.fromisoformat(v[:10]).isoformat()
    except ValueError:
        raise ValueError(f"{ad} geçersiz (YYYY-AA-GG)")


def _bos(v):
    return (v or "").strip() or None if isinstance(v, str) or v is None else v


class _Kalem(BaseModel):
    id: Optional[str] = None
    dosya_id: Optional[str] = None

    @field_validator("*", mode="before")
    @classmethod
    def _kirp(cls, v):
        return v.strip() if isinstance(v, str) else v


class Akreditasyon(_Kalem):
    kurum: str = Field("TÜRKAK", max_length=120)
    akreditasyon_no: str = Field(..., min_length=2, max_length=60)
    standart: str = Field("TS EN ISO/IEC 17020", max_length=120)
    tip: Optional[str] = Field(None, max_length=20)             # A / B / C tipi muayene kuruluşu
    kapsam: Optional[str] = Field(None, max_length=2000)
    baslangic_tarihi: Optional[str] = None
    gecerlilik_tarihi: Optional[str] = None


class OlcuAleti(_Kalem):
    alet_adi: str = Field(..., min_length=2, max_length=120)
    marka_model: Optional[str] = Field(None, max_length=120)
    seri_no: Optional[str] = Field(None, max_length=80)
    olcum_araligi: Optional[str] = Field(None, max_length=120)
    kalibrasyon_kurulusu: Optional[str] = Field(None, max_length=160)
    sertifika_no: Optional[str] = Field(None, max_length=80)
    kalibrasyon_tarihi: str
    gecerlilik_tarihi: Optional[str] = None


class MuayeneBelgesi(_Kalem):
    ekipman_grubu: str = Field(..., min_length=2, max_length=200)   # ör. Kaldırma ve iletme ekipmanları
    kapsam: Optional[str] = Field(None, max_length=2000)
    belge_no: Optional[str] = Field(None, max_length=80)
    veren_kurum: Optional[str] = Field(None, max_length=160)
    baslangic_tarihi: Optional[str] = None
    gecerlilik_tarihi: str


class FirmaGirdi(BaseModel):
    unvan: str = Field(..., min_length=2, max_length=250)
    kisa_ad: Optional[str] = Field(None, max_length=80)
    adres: Optional[str] = Field(None, max_length=500)
    telefon: Optional[str] = Field(None, max_length=20)
    eposta: Optional[str] = Field(None, max_length=254)
    web: Optional[str] = Field(None, max_length=200)
    vergi_dairesi: Optional[str] = Field(None, max_length=120)
    vergi_no: Optional[str] = Field(None, max_length=11)
    mersis_no: Optional[str] = Field(None, max_length=16)
    sorumlu_mudur: Optional[str] = Field(None, max_length=120)
    notlar: Optional[str] = Field(None, max_length=2000)
    aktif: bool = True
    logo_dosya_id: Optional[str] = None
    akreditasyonlar: List[Akreditasyon] = Field(default_factory=list, max_length=50)
    olcu_aletleri: List[OlcuAleti] = Field(default_factory=list, max_length=500)
    muayene_belgeleri: List[MuayeneBelgesi] = Field(default_factory=list, max_length=200)


TARIH_ALANLARI = {
    "akreditasyonlar": (("baslangic_tarihi", "Akreditasyon başlangıç tarihi"), ("gecerlilik_tarihi", "Akreditasyon geçerlilik tarihi")),
    "olcu_aletleri": (("kalibrasyon_tarihi", "Kalibrasyon tarihi"), ("gecerlilik_tarihi", "Kalibrasyon geçerlilik tarihi")),
    "muayene_belgeleri": (("baslangic_tarihi", "Belge başlangıç tarihi"), ("gecerlilik_tarihi", "Belge geçerlilik tarihi")),
}


def _temizle(g: FirmaGirdi, dosya_idleri: set) -> dict:
    d = g.model_dump()
    for k in ("unvan", "kisa_ad", "adres", "telefon", "eposta", "web", "vergi_dairesi", "vergi_no", "mersis_no",
              "sorumlu_mudur", "notlar", "logo_dosya_id"):
        d[k] = _bos(d[k])
    if not d["unvan"] or len(d["unvan"]) < 2:
        raise HTTPException(422, "Firma unvanı zorunlu")
    if d["eposta"]:
        d["eposta"] = d["eposta"].lower()
        if not EPOSTA_RE.match(d["eposta"]):
            raise HTTPException(422, "E-posta adresi geçersiz")
    if d["telefon"] and not TELEFON_RE.match(d["telefon"]):
        raise HTTPException(422, "Telefon geçersiz")
    if d["vergi_no"] and not re.fullmatch(r"\d{10,11}", d["vergi_no"]):
        raise HTTPException(422, "Vergi/TC kimlik no 10 ya da 11 haneli olmalı")
    if d["mersis_no"] and not re.fullmatch(r"\d{16}", d["mersis_no"]):
        raise HTTPException(422, "MERSİS no 16 haneli olmalı")
    if d["logo_dosya_id"] and d["logo_dosya_id"] not in dosya_idleri:
        raise HTTPException(422, "Logo dosyası bulunamadı")
    for liste, tarihler in TARIH_ALANLARI.items():
        for i, k in enumerate(d[liste], 1):
            for alan in k:
                if isinstance(k[alan], str):
                    k[alan] = k[alan].strip() or None
            try:
                for alan, ad in tarihler:
                    k[alan] = _tarih(k.get(alan), ad)
            except ValueError as e:
                raise HTTPException(422, f"{i}. satır: {e}")
            bas, bit = k.get(tarihler[0][0]), k.get(tarihler[1][0])
            if bas and bit and bit < bas:
                raise HTTPException(422, f"{i}. satır: geçerlilik tarihi başlangıçtan önce olamaz")
            if k.get("dosya_id") and k["dosya_id"] not in dosya_idleri:
                raise HTTPException(422, f"{i}. satırın belgesi bulunamadı")
            k["id"] = k.get("id") or str(uuid.uuid4())
    for k in d["olcu_aletleri"]:
        if not k["kalibrasyon_tarihi"]:
            raise HTTPException(422, "Ölçü aletinin kalibrasyon tarihi zorunlu")
    for k in d["muayene_belgeleri"]:
        if not k["gecerlilik_tarihi"]:
            raise HTTPException(422, "Muayene belgesinin geçerlilik tarihi zorunlu")
    return d


def _kullanilan(d: dict) -> set:
    s = {d.get("logo_dosya_id")}
    for liste in TARIH_ALANLARI:
        s |= {k.get("dosya_id") for k in d.get(liste) or []}
    return {x for x in s if x}


async def _gridfs_sil(dosyalar: list):
    for f in dosyalar:
        try:
            await _kova().delete(ObjectId(f["oid"]))
        except Exception:
            pass


def _cikti(d: dict) -> dict:
    d.pop("_id", None)
    d["dosyalar"] = [{k: f.get(k) for k in ("id", "ad", "mime", "boyut", "tur", "yuklenme")} for f in d.get("dosyalar") or []]
    return d


async def _mukerrer_kontrol(d: dict, haric_id: Optional[str] = None):
    """Unvan ya da kısa ad, başka bir firmanın unvanı ya da kısa adıyla aynıysa (büyük/küçük harf ve
    Türkçe karakter duyarsız) 409 "Bu firma kayıtlı". Kayıtta firma eşleşmesi tek anlamlı kalsın diye."""
    from services.firma_names import normalize_firma
    yeni = {normalize_firma(d.get("unvan")), normalize_firma(d.get("kisa_ad"))} - {""}
    async for f in db.pk_firmalari.find({"id": {"$ne": haric_id}}, {"_id": 0, "unvan": 1, "kisa_ad": 1}):
        if yeni & ({normalize_firma(f.get("unvan")), normalize_firma(f.get("kisa_ad"))} - {""}):
            raise HTTPException(409, f"Bu firma kayıtlı: {f['unvan']}")


def kayit_adi(f: dict) -> str:
    """Kullanıcının firma_adi alanına yazılan ad: kısa ad varsa o, yoksa unvan."""
    return f.get("kisa_ad") or f["unvan"]


async def kayit_firmasi_bul(girdi: Optional[str]) -> Optional[str]:
    """Kayıt formundaki firma adını aktif periyodik kontrol firmalarıyla eşleştirir.
    Büyük/küçük harf ve Türkçe karakter duyarsız: kısa adla ya da unvanla birebir, ya da unvanın
    baştaki kelime(ler)iyle (ör. "ekipmaniz" → "Ekipmanİz Mühendislik Ltd.") tek bir firmaya
    oturuyorsa kanonik adı (kayit_adi) döner; yoksa None."""
    from services.firma_names import clean_firma_input, normalize_firma
    n = normalize_firma(clean_firma_input(girdi))
    if len(n) < 2:
        return None
    firmalar = [f async for f in db.pk_firmalari.find({"aktif": {"$ne": False}}, {"_id": 0, "unvan": 1, "kisa_ad": 1})]
    tam = [f for f in firmalar if n in (normalize_firma(f.get("kisa_ad")), normalize_firma(f["unvan"]))]
    if not tam:
        tam = [f for f in firmalar if normalize_firma(f["unvan"]).startswith(n + " ")]
    adlar = {kayit_adi(f) for f in tam}
    return adlar.pop() if len(adlar) == 1 else None


async def _firma(fid: str) -> dict:
    d = await db.pk_firmalari.find_one({"id": fid}, {"_id": 0})
    if not d:
        raise HTTPException(404, "Periyodik kontrol firması bulunamadı")
    return d


async def _yetkililer() -> dict:
    """PK firma id → periyodik kontrol yetkilileri. Bir kullanıcı en fazla bir firmada sayılır:
    platform admin `pk_firma_id` ile; diğerleri firma adı PK firmasıyla eşleşip yetkili rolünde
    (rol `yetkili_bilgisi_zorunlu`) ya da yetkili bilgileri girilmişse."""
    from services import user_lifecycle as ul
    from services.firma_names import normalize_firma
    firmalar = [f async for f in db.pk_firmalari.find({}, {"_id": 0, "id": 1, "unvan": 1, "kisa_ad": 1})]
    adlar = {}
    for f in firmalar:
        for a in (f.get("kisa_ad"), f.get("unvan")):
            if a:
                adlar.setdefault(normalize_firma(a), f["id"])
    yetkili_roller = {r["id"] async for r in db.roller.find({"yetkili_bilgisi_zorunlu": True}, {"_id": 0, "id": 1})}
    sonuc = {f["id"]: [] for f in firmalar}
    async for u in db.users.find({"hesap_durumu": {"$nin": sorted(ul.KAPALI_DURUMLAR)}},
                                 {"_id": 0, "id": 1, "ad": 1, "soyad": 1, "username": 1, "email": 1, "role": 1,
                                  "rol_id": 1, "firma_adi": 1, "pk_firma_id": 1, "yetkili_bilgileri": 1}):
        if u.get("role") == "admin":
            fid = u.get("pk_firma_id")
        elif u.get("rol_id") in yetkili_roller or u.get("yetkili_bilgileri"):
            fid = adlar.get(normalize_firma(u.get("firma_adi")))
        else:
            fid = None
        if fid in sonuc:
            yb = u.get("yetkili_bilgileri") or {}
            sonuc[fid].append({
                "id": u["id"], "ad": " ".join(x for x in (u.get("ad"), u.get("soyad")) if x) or u.get("username"),
                "email": u.get("email"), "admin": u.get("role") == "admin",
                "brans": yb.get("brans"), "oda_sicil_no": yb.get("oda_sicil_no"),
                "bilgiler_tam": all(yb.get(k) for k in ("oda_sicil_no", "brans", "diploma_tarihi", "diploma_no",
                                                        "bakanlik_kayit_no")),
            })
    for v in sonuc.values():
        v.sort(key=lambda x: (x["ad"] or "").lower())
    return sonuc


@router.get("")
async def listele(current_user: dict = Depends(get_current_user)):
    """Firmalar; her birinde `yetkililer` (periyodik kontrol yetkilileri, salt okunur)."""
    _admin(current_user)
    yetkililer = await _yetkililer()
    return [{**_cikti(d), "yetkililer": yetkililer.get(d["id"], [])}
            async for d in db.pk_firmalari.find({}, {"_id": 0}).sort("unvan", 1)]


@router.get("/olcu-aletleri")
async def projenin_olcu_aletleri(proje_id: str, current_user: dict = Depends(get_current_user)):
    """Ekipman (muayene) formu için periyodik kontrol firması ve ölçü aletleri. Firma sırasıyla:
    formu dolduran yetkilinin bağlı olduğu PK firması ("yetkili"); projenin (müşteri) firmasına Müşteri Portalı'nda atanmış PK firması ("atama"); adı projenin
    firmasıyla eşleşen PK firması ("proje"); kullanıcının kendi firması ("kullanici"). Proje kullanıcının göremediği bir projeyse 404
    (scoped_proje); non-admin yalnız kendi firmasının projesini görebildiği için başka firmanın
    aletleri dönmez. Yanıtta yalnız form için gereken alanlar ve geçerlilik durumu var."""
    from services.firma_names import normalize_firma
    from services.permissions import scoped_proje
    from services.permissions import kullanicinin_pk_firmasi
    proje = await scoped_proje(current_user, proje_id, {"_id": 0, "firma_adi": 1})
    firmalar = [f async for f in db.pk_firmalari.find({"aktif": {"$ne": False}},
                                                      {"_id": 0, "id": 1, "unvan": 1, "kisa_ad": 1, "olcu_aletleri": 1})]
    bugun = date.today().isoformat()
    secilen, kaynak = None, None
    # 1) muayeneyi yapan yetkilinin bağlı olduğu PK firması (admin: pk_firma_id, diğerleri: firması)
    kpk = await kullanicinin_pk_firmasi(current_user)
    if kpk:
        secilen = next((x for x in firmalar if x["id"] == kpk["id"]), None)
        kaynak = "yetkili" if secilen else None
    pf = proje.get("firma_adi")
    if pf and not secilen:
        n = normalize_firma(pf)
        async for k in db.portal_firmalari.find({"pk_firma_id": {"$nin": [None, ""]}},
                                                {"_id": 0, "firma_adi": 1, "pk_firma_id": 1}):
            if normalize_firma(k["firma_adi"]) == n:
                secilen = next((x for x in firmalar if x["id"] == k["pk_firma_id"]), None)
                kaynak = "atama" if secilen else None
                break
    for aday, kyn in ((pf, "proje"), (current_user.get("firma_adi"), "kullanici")):
        if secilen or not aday:
            continue
        n = normalize_firma(aday)
        secilen = next((x for x in firmalar if n in (normalize_firma(x.get("kisa_ad")), normalize_firma(x["unvan"]))), None)
        kaynak = kyn if secilen else None
    if secilen:
        f = secilen
        aletler = [{
            "alet": k.get("alet_adi"),
            "marka_seri": " / ".join(v for v in (k.get("marka_model"), k.get("seri_no")) if v) or None,
            "kalibrasyon_tarihi": k.get("kalibrasyon_tarihi"),
            "gecerlilik_tarihi": k.get("gecerlilik_tarihi"),
            "suresi_dolmus": bool(k.get("gecerlilik_tarihi") and k["gecerlilik_tarihi"] < bugun),
        } for k in f.get("olcu_aletleri") or []]
        return {"firma": f["unvan"], "kisa_ad": f.get("kisa_ad"), "kaynak": kaynak, "aletler": aletler}
    return {"firma": None, "kisa_ad": None, "kaynak": None, "aletler": []}


@router.get("/{fid}")
async def getir(fid: str, current_user: dict = Depends(get_current_user)):
    _admin(current_user)
    return _cikti(await _firma(fid))


@router.post("")
async def olustur(g: FirmaGirdi, current_user: dict = Depends(get_current_user)):
    _admin(current_user)
    d = _temizle(g, set())
    await _mukerrer_kontrol(d)
    d.update({"id": str(uuid.uuid4()), "dosyalar": [], "created_at": _simdi(), "created_by": current_user.get("id"),
              "updated_at": None})
    await db.pk_firmalari.insert_one(dict(d))
    return _cikti(d)


@router.put("/{fid}")
async def guncelle(fid: str, g: FirmaGirdi, current_user: dict = Depends(get_current_user)):
    _admin(current_user)
    eski = await _firma(fid)
    dosyalar = eski.get("dosyalar") or []
    d = _temizle(g, {f["id"] for f in dosyalar})
    await _mukerrer_kontrol(d, fid)
    kullanilan = _kullanilan(d)
    kalan = [f for f in dosyalar if f["id"] in kullanilan]
    await _gridfs_sil([f for f in dosyalar if f["id"] not in kullanilan])
    d.update({"dosyalar": kalan, "updated_at": _simdi(), "updated_by": current_user.get("id")})
    await db.pk_firmalari.update_one({"id": fid}, {"$set": d})
    return _cikti({**eski, **d})


@router.delete("/{fid}")
async def sil(fid: str, current_user: dict = Depends(get_current_user)):
    _admin(current_user)
    d = await _firma(fid)
    await _gridfs_sil(d.get("dosyalar") or [])
    await db.pk_firmalari.delete_one({"id": fid})
    return {"silindi": True}


@router.post("/{fid}/dosyalar")
async def dosya_yukle(fid: str, dosya: UploadFile = File(...), tur: str = Form("belge"),
                      current_user: dict = Depends(get_current_user)):
    """Logo (tur=logo: JPG/PNG/WEBP ≤2 MB) ya da belge (PDF/JPG/PNG/WEBP ≤20 MB) yükler.
    Dosya firmaya eklenir; bir kayda bağlanıp firma kaydedilmezse sonraki kayıtta silinir."""
    _admin(current_user)
    await _firma(fid)
    tur = "logo" if tur == "logo" else "belge"
    izinli, sinir = (GORSEL, LOGO_MAX) if tur == "logo" else (BELGE, BELGE_MAX)
    ext = (dosya.filename or "").rsplit(".", 1)[-1].lower()
    if ext not in izinli:
        raise HTTPException(400, "Logo için JPG/PNG/WEBP" if tur == "logo" else "PDF/JPG/PNG/WEBP kabul edilir")
    icerik = await dosya.read(sinir + 1)
    if len(icerik) > sinir:
        raise HTTPException(413, f"Dosya {sinir // (1024 * 1024)} MB'dan büyük olamaz")
    if not icerik:
        raise HTTPException(400, "Dosya boş")
    ad = (dosya.filename or f"{tur}.{ext}")[-150:]
    oid = await _kova().upload_from_stream(ad, icerik, metadata={"mime": izinli[ext], "pk_firma_id": fid})
    kayit = {"id": str(uuid.uuid4()), "oid": str(oid), "ad": ad, "mime": izinli[ext], "boyut": len(icerik),
             "tur": tur, "yuklenme": _simdi()}
    await db.pk_firmalari.update_one({"id": fid}, {"$push": {"dosyalar": kayit}})
    return {k: kayit[k] for k in ("id", "ad", "mime", "boyut", "tur", "yuklenme")}


@router.get("/{fid}/dosyalar/{dosya_id}")
async def dosya_getir(fid: str, dosya_id: str, current_user: dict = Depends(get_current_user)):
    _admin(current_user)
    d = await _firma(fid)
    f = next((x for x in d.get("dosyalar") or [] if x["id"] == dosya_id), None)
    if not f:
        raise HTTPException(404, "Dosya bulunamadı")
    try:
        akis = await _kova().open_download_stream(ObjectId(f["oid"]))
        icerik = await akis.read()
    except Exception:
        raise HTTPException(404, "Dosya bulunamadı")
    return Response(icerik, media_type=f["mime"], headers={
        "Cache-Control": "private, max-age=3600",
        "Content-Disposition": f"inline; filename*=UTF-8''{quote(f['ad'])}",
        "X-Content-Type-Options": "nosniff"})
