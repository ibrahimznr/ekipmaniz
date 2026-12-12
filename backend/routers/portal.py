"""
Müşteri (firma) portalı — /api/portal

- Admin her firma için süresiz (iptal edilebilir) bir portal linki üretir: /portal/{token}
- Admin firmaya bağlı portal hesapları açar (ad, e-posta, şifre). Portal hesabı ana uygulamaya GİREMEZ:
  token'ı `typ: "portal"` taşır ve `users` koleksiyonunda yoktur (routers/auth.py get_current_user reddeder).
- Portal kullanıcısı yalnız kendi firmasının (`raporlar.firma`) onaylı periyodik kontrol raporlarını görür ve
  PDF'ini indirir; salt okunur. Giriş yalnız kendi firmasının linkinden yapılır.

Koleksiyonlar: portal_linkleri (firma_adi, token, aktif), portal_hesaplari (firma_adi, email, password).
"""
from __future__ import annotations

import asyncio
import re
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Optional
from urllib.parse import quote

import jwt
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import Response
from fastapi.security import HTTPAuthorizationCredentials
from pydantic import BaseModel, Field

from database import db
from routers.auth import ALGORITHM, SECRET_KEY, get_current_user, get_password_hash, security, verify_password
from routers.ekstralar import _hiz

router = APIRouter(prefix="/portal", tags=["portal"])

TOKEN_TIPI = "portal"
OTURUM_SAAT = 12
EPOSTA_RE = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")
RAPOR_ALANLARI = {"_id": 0, "id": 1, "rapor_no": 1, "ekipman_adi": 1, "kategori": 1, "alt_kategori": 1,
                  "seri_no": 1, "marka_model": 1, "lokasyon": 1, "proje_adi": 1, "uygunluk": 1,
                  "gecerlilik_tarihi": 1, "sonraki_kontrol_tarihi": 1, "rapor_tarihi": 1, "periyodik_onay": 1}


def _simdi() -> str:
    return datetime.now(timezone.utc).isoformat()


def _admin(user: dict):
    if user.get("role") != "admin":
        raise HTTPException(403, "Bu işlem için yetkiniz yok")


async def _firma_adlari() -> set:
    """Sistemdeki firmalar (kullanıcı/proje) + portalda kartı açılmış firmalar."""
    from services.firma_names import collect_firmalar
    adlar = {f.get("ad") for f in (await collect_firmalar(db)).get("firmalar", [])}
    async for k in db.portal_firmalari.find({}, {"_id": 0, "firma_adi": 1}):
        adlar.add(k["firma_adi"])
    return {a for a in adlar if a}


async def _firma_var(firma_adi: str) -> str:
    ad = (firma_adi or "").strip()
    if not ad or ad not in await _firma_adlari():
        raise HTTPException(400, "Firma bulunamadı")
    return ad


def _hesap_ozet(h: dict) -> dict:
    return {k: h.get(k) for k in ("id", "firma_adi", "ad", "email", "aktif", "created_at", "last_login")}


# ---------------------------------------------------------------- admin: firma kartları

TELEFON_RE = re.compile(r"^\+?[0-9 ()-]{10,20}$")
KART_ALANLARI = ("isyeri_unvani", "sube", "adres", "vergi_dairesi", "vergi_no",
                 "yetkili_ad", "yetkili_unvan", "yetkili_email", "yetkili_telefon", "sabit_telefon", "notlar")


class FirmaKarti(BaseModel):
    isyeri_unvani: str = Field(..., min_length=2, max_length=250)
    sube: Optional[str] = Field(None, max_length=120)
    adres: str = Field(..., min_length=5, max_length=500)
    vergi_dairesi: Optional[str] = Field(None, max_length=120)
    vergi_no: Optional[str] = Field(None, max_length=11)
    yetkili_ad: str = Field(..., min_length=3, max_length=120)
    yetkili_unvan: Optional[str] = Field(None, max_length=120)
    yetkili_email: str = Field(..., max_length=254)
    yetkili_telefon: str = Field(..., max_length=20)
    sabit_telefon: Optional[str] = Field(None, max_length=20)
    notlar: Optional[str] = Field(None, max_length=1000)
    # Bu müşterinin ekipmanlarının periyodik kontrolünü yapan firma (pk_firmalari.id)
    pk_firma_id: Optional[str] = Field(None, max_length=64)


async def _pk_firma_dogrula(pk_firma_id: Optional[str]) -> Optional[str]:
    pid = (pk_firma_id or "").strip() or None
    if pid and not await db.pk_firmalari.find_one({"id": pid}, {"_id": 1}):
        raise HTTPException(422, "Seçilen periyodik kontrol firması bulunamadı")
    return pid


class FirmaGirdi(FirmaKarti):
    firma_adi: str = Field(..., min_length=2, max_length=120)


def _kart_temizle(g: FirmaKarti) -> dict:
    d = {k: (getattr(g, k) or "").strip() or None for k in KART_ALANLARI}
    for k in ("isyeri_unvani", "adres", "yetkili_ad", "yetkili_email", "yetkili_telefon"):
        if not d[k]:
            raise HTTPException(422, "Zorunlu alanlar boş bırakılamaz")
    d["yetkili_email"] = d["yetkili_email"].lower()
    if not EPOSTA_RE.match(d["yetkili_email"]):
        raise HTTPException(422, "Firma yetkilisi e-posta adresi geçersiz")
    for k, ad in (("yetkili_telefon", "Cep telefonu"), ("sabit_telefon", "Sabit telefon")):
        if d[k] and not TELEFON_RE.match(d[k]):
            raise HTTPException(422, f"{ad} geçersiz")
    if d["vergi_no"] and not re.fullmatch(r"\d{10,11}", d["vergi_no"]):
        raise HTTPException(422, "Vergi/TC kimlik no 10 ya da 11 haneli olmalı")
    return d


@router.get("/admin/firmalar")
async def firmalar(current_user: dict = Depends(get_current_user)):
    """Firma listesi: sistemdeki firmalar + kartı olanlar; her birinin kartı (varsa)."""
    _admin(current_user)
    kartlar = {k["firma_adi"]: k async for k in db.portal_firmalari.find({}, {"_id": 0})}
    pk_adlari = {f["id"]: f.get("kisa_ad") or f["unvan"]
                 async for f in db.pk_firmalari.find({}, {"_id": 0, "id": 1, "unvan": 1, "kisa_ad": 1})}
    for k in kartlar.values():
        k["pk_firma_adi"] = pk_adlari.get(k.get("pk_firma_id"))
    adlar = await _firma_adlari()
    from services.firma_names import normalize_firma
    return [{"ad": a, "kart": kartlar.get(a)} for a in sorted(adlar, key=normalize_firma)]


@router.post("/admin/firmalar")
async def firma_ekle(g: FirmaGirdi, current_user: dict = Depends(get_current_user)):
    """Firma kartı oluşturur. Ad sistemdeki bir firmayla (büyük/küçük harf, Türkçe karakter
    duyarsız) eşleşirse o yazım kullanılır; böylece mevcut raporlar portalda görünür."""
    _admin(current_user)
    from services.firma_names import clean_firma_input, normalize_firma
    ad = clean_firma_input(g.firma_adi)
    if len(ad) < 2:
        raise HTTPException(422, "Firma adı en az 2 karakter olmalı")
    for mevcut in await _firma_adlari():
        if normalize_firma(mevcut) == normalize_firma(ad):
            ad = mevcut
            break
    if await db.portal_firmalari.find_one({"firma_adi": ad}, {"_id": 1}):
        raise HTTPException(400, "Bu firmanın kartı zaten var; düzenleyin")
    kart = {"id": str(uuid.uuid4()), "firma_adi": ad, **_kart_temizle(g),
            "pk_firma_id": await _pk_firma_dogrula(g.pk_firma_id), "created_at": _simdi(),
            "created_by": current_user.get("id"), "updated_at": None}
    await db.portal_firmalari.insert_one(dict(kart))
    return kart


@router.put("/admin/firmalar/{kart_id}")
async def firma_guncelle(kart_id: str, g: FirmaKarti, current_user: dict = Depends(get_current_user)):
    """Kart bilgilerini günceller. Firma adı değişmez (raporlar, link ve hesaplar ona bağlı)."""
    _admin(current_user)
    d = {**_kart_temizle(g), "pk_firma_id": await _pk_firma_dogrula(g.pk_firma_id), "updated_at": _simdi(), "updated_by": current_user.get("id")}
    k = await db.portal_firmalari.find_one_and_update({"id": kart_id}, {"$set": d}, projection={"_id": 0},
                                                     return_document=True)
    if not k:
        raise HTTPException(404, "Firma kartı bulunamadı")
    return k


@router.delete("/admin/firmalar/{kart_id}")
async def firma_karti_sil(kart_id: str, current_user: dict = Depends(get_current_user)):
    """Yalnız kartı siler; portal linki ya da hesabı olan firmanın kartı silinmez."""
    _admin(current_user)
    k = await db.portal_firmalari.find_one({"id": kart_id}, {"_id": 0, "firma_adi": 1})
    if not k:
        raise HTTPException(404, "Firma kartı bulunamadı")
    f = k["firma_adi"]
    if await db.portal_linkleri.find_one({"firma_adi": f, "aktif": True}, {"_id": 1}) or \
            await db.portal_hesaplari.find_one({"firma_adi": f}, {"_id": 1}):
        raise HTTPException(400, "Önce firmanın portal linkini iptal edip hesaplarını silin")
    await db.portal_firmalari.delete_one({"id": kart_id})
    return {"silindi": True}


# ---------------------------------------------------------------- admin: linkler

class LinkGirdi(BaseModel):
    firma_adi: str = Field(min_length=1, max_length=200)


@router.get("/admin/linkler")
async def linkler(current_user: dict = Depends(get_current_user)):
    _admin(current_user)
    return await db.portal_linkleri.find({"aktif": True}, {"_id": 0}).sort("firma_adi", 1).to_list(1000)


@router.post("/admin/linkler")
async def link_olustur(g: LinkGirdi, current_user: dict = Depends(get_current_user)):
    """Firmanın aktif linki varsa onu döndürür; yoksa süresiz yeni link üretir."""
    _admin(current_user)
    firma = await _firma_var(g.firma_adi)
    mevcut = await db.portal_linkleri.find_one({"firma_adi": firma, "aktif": True}, {"_id": 0})
    if mevcut:
        return mevcut
    link = {"id": str(uuid.uuid4()), "firma_adi": firma, "token": secrets.token_urlsafe(24), "aktif": True,
            "created_at": _simdi(), "created_by": current_user["id"]}
    await db.portal_linkleri.insert_one(dict(link))
    return link


@router.delete("/admin/linkler/{link_id}")
async def link_iptal(link_id: str, current_user: dict = Depends(get_current_user)):
    """Linki iptal eder (eski link artık açılmaz; yeni link üretilebilir)."""
    _admin(current_user)
    r = await db.portal_linkleri.update_one({"id": link_id, "aktif": True},
                                            {"$set": {"aktif": False, "iptal_tarihi": _simdi()}})
    if not r.matched_count:
        raise HTTPException(404, "Link bulunamadı")
    return {"ok": True}


# ---------------------------------------------------------------- admin: hesaplar

class HesapGirdi(BaseModel):
    firma_adi: str = Field(min_length=1, max_length=200)
    ad: str = Field(min_length=2, max_length=120)
    email: str = Field(min_length=5, max_length=200)
    password: str = Field(min_length=8, max_length=128)


class HesapGuncelle(BaseModel):
    ad: Optional[str] = Field(default=None, min_length=2, max_length=120)
    aktif: Optional[bool] = None
    password: Optional[str] = Field(default=None, min_length=8, max_length=128)


@router.get("/admin/hesaplar")
async def hesaplar(firma_adi: Optional[str] = None, current_user: dict = Depends(get_current_user)):
    _admin(current_user)
    flt = {"firma_adi": firma_adi} if firma_adi else {}
    return [_hesap_ozet(h) for h in await db.portal_hesaplari.find(flt, {"_id": 0}).sort("ad", 1).to_list(2000)]


@router.post("/admin/hesaplar")
async def hesap_olustur(g: HesapGirdi, current_user: dict = Depends(get_current_user)):
    _admin(current_user)
    firma = await _firma_var(g.firma_adi)
    email = g.email.strip().lower()
    if not EPOSTA_RE.match(email):
        raise HTTPException(422, "Geçerli bir e-posta girin")
    if await db.portal_hesaplari.find_one({"email": email}, {"_id": 1}):
        raise HTTPException(400, "Bu e-posta ile bir portal hesabı zaten var")
    h = {"id": str(uuid.uuid4()), "firma_adi": firma, "ad": g.ad.strip(), "email": email,
         "password": get_password_hash(g.password), "aktif": True, "created_at": _simdi(),
         "created_by": current_user["id"], "last_login": None}
    await db.portal_hesaplari.insert_one(dict(h))
    return _hesap_ozet(h)


@router.put("/admin/hesaplar/{hesap_id}")
async def hesap_guncelle(hesap_id: str, g: HesapGuncelle, current_user: dict = Depends(get_current_user)):
    _admin(current_user)
    alanlar = {}
    if g.ad is not None:
        alanlar["ad"] = g.ad.strip()
    if g.aktif is not None:
        alanlar["aktif"] = g.aktif
    if g.password:
        alanlar["password"] = get_password_hash(g.password)
        alanlar["oturum"] = None   # şifre değişince açık portal oturumları düşer
    if g.aktif is False:
        alanlar["oturum"] = None
    if not alanlar:
        raise HTTPException(400, "Değişiklik yok")
    r = await db.portal_hesaplari.update_one({"id": hesap_id}, {"$set": alanlar})
    if not r.matched_count:
        raise HTTPException(404, "Hesap bulunamadı")
    return _hesap_ozet(await db.portal_hesaplari.find_one({"id": hesap_id}, {"_id": 0}))


@router.delete("/admin/hesaplar/{hesap_id}")
async def hesap_sil(hesap_id: str, current_user: dict = Depends(get_current_user)):
    _admin(current_user)
    r = await db.portal_hesaplari.delete_one({"id": hesap_id})
    if not r.deleted_count:
        raise HTTPException(404, "Hesap bulunamadı")
    return {"ok": True}


# ---------------------------------------------------------------- public: link + giriş

async def _link(token: str) -> dict:
    link = await db.portal_linkleri.find_one({"token": token, "aktif": True}, {"_id": 0})
    if not link:
        raise HTTPException(404, "Portal linki geçersiz ya da iptal edilmiş")
    return link


class GirisGirdi(BaseModel):
    email: str = Field(min_length=3, max_length=200)
    password: str = Field(min_length=1, max_length=128)


@router.get("/giris/{token}")
async def giris_bilgisi(token: str, request: Request):
    _hiz(request)
    await _link(token)
    # Firma adı girişten önce gösterilmez (link başkasının eline geçse de firma açığa çıkmaz)
    return {"gecerli": True}


@router.post("/giris/{token}")
async def giris(token: str, g: GirisGirdi, request: Request):
    _hiz(request)
    link = await _link(token)
    h = await db.portal_hesaplari.find_one({"email": g.email.strip().lower()}, {"_id": 0})
    # Aynı hata: hesap yok / şifre yanlış / başka firmanın linki / pasif hesap
    if not h or not h.get("aktif") or h.get("firma_adi") != link["firma_adi"] \
            or not verify_password(g.password, h["password"]):
        raise HTTPException(401, "E-posta veya şifre hatalı")
    oturum = secrets.token_urlsafe(16)
    await db.portal_hesaplari.update_one({"id": h["id"]}, {"$set": {"oturum": oturum, "last_login": _simdi()}})
    tok = jwt.encode({"sub": h["id"], "typ": TOKEN_TIPI, "oturum": oturum,
                      "exp": datetime.now(timezone.utc) + timedelta(hours=OTURUM_SAAT)}, SECRET_KEY, algorithm=ALGORITHM)
    return {"access_token": tok, "hesap": {"ad": h["ad"], "email": h["email"], "firma_adi": h["firma_adi"]}}


# ---------------------------------------------------------------- portal kullanıcısı

async def portal_kullanicisi(credentials: Optional[HTTPAuthorizationCredentials] = Depends(security)) -> dict:
    if not credentials or not credentials.credentials:
        raise HTTPException(401, "Kimlik doğrulaması gerekli")
    try:
        p = jwt.decode(credentials.credentials, SECRET_KEY, algorithms=[ALGORITHM])
    except jwt.PyJWTError:
        raise HTTPException(401, "Oturum süresi doldu, yeniden giriş yapın")
    if p.get("typ") != TOKEN_TIPI:
        raise HTTPException(401, "Geçersiz portal oturumu")
    h = await db.portal_hesaplari.find_one({"id": p.get("sub")}, {"_id": 0})
    if not h or not h.get("aktif") or not h.get("oturum") or h.get("oturum") != p.get("oturum"):
        raise HTTPException(401, "Oturum süresi doldu, yeniden giriş yapın")
    # Firmanın aktif linki iptal edildiyse portal kapanır
    if not await db.portal_linkleri.find_one({"firma_adi": h["firma_adi"], "aktif": True}, {"_id": 1}):
        raise HTTPException(401, "Portal erişimi kapatıldı")
    return h


def _onayli(firma: str, **ek) -> dict:
    return {"firma": firma, "periyodik_durum": "Onaylandi", "is_deleted": {"$ne": True}, **ek}


@router.get("/me")
async def ben(h: dict = Depends(portal_kullanicisi)):
    return {"ad": h["ad"], "email": h["email"], "firma_adi": h["firma_adi"]}


@router.post("/cikis")
async def cikis(h: dict = Depends(portal_kullanicisi)):
    await db.portal_hesaplari.update_one({"id": h["id"]}, {"$set": {"oturum": None}})
    return {"ok": True}


@router.get("/raporlar")
async def raporlar(q: Optional[str] = None, h: dict = Depends(portal_kullanicisi)):
    flt = _onayli(h["firma_adi"])
    if q and q.strip():
        desen = {"$regex": re.escape(q.strip()[:80]), "$options": "i"}
        flt["$or"] = [{k: desen} for k in ("rapor_no", "ekipman_adi", "seri_no", "alt_kategori", "proje_adi", "lokasyon")]
    liste = await db.raporlar.find(flt, RAPOR_ALANLARI).sort("rapor_no", -1).to_list(2000)
    return {"firma_adi": h["firma_adi"], "raporlar": liste}


@router.get("/raporlar/{rapor_id}/pdf")
async def rapor_pdf(rapor_id: str, h: dict = Depends(portal_kullanicisi)):
    from services.rapor_pdf import render_single_pdf
    rapor = await db.raporlar.find_one(_onayli(h["firma_adi"], id=rapor_id), {"_id": 0})
    if not rapor:
        raise HTTPException(404, "Rapor bulunamadı")
    medya = await db.medya_dosyalari.find({"rapor_id": rapor_id}, {"_id": 0}).to_list(200)
    pdf = await asyncio.to_thread(render_single_pdf, rapor, medya)
    ad = f"{rapor.get('rapor_no') or 'rapor'}.pdf"
    return Response(pdf, media_type="application/pdf", headers={
        "Content-Disposition": f"inline; filename=\"rapor.pdf\"; filename*=UTF-8''{quote(ad)}"})
