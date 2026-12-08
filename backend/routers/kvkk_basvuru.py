"""KVKK md. 11 ilgili kişi başvuruları — /api/kvkk-basvuru

Public   : başvuru formu (e-posta doğrulaması ile kimlik teyidi), doğrulama bağlantısı
Kullanıcı: Profil > Gizlilik'ten başvuru (giriş yapmış kişi doğrulanmış sayılır), kendi başvuruları
Yönetici : liste (30 günlük yasal süre, 7 gün kala uyarı), durum/cevap, kişisel veri dökümü (JSON/PDF),
           silme talebini onaylama (K1 anonimleştirme akışı)

Firma: yönetim uçları yalnızca platform admin; kullanıcı yalnızca kendi user_id'sinin başvurularını görür.
"""
from __future__ import annotations

import hashlib
import math
import os
import secrets
import time
import uuid
from datetime import datetime, timedelta, timezone
from html import escape
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import Response
from pydantic import BaseModel, EmailStr, Field

from database import db
from routers.auth import get_current_user
from services import kisisel_veri as kv
from services import mail
from services import user_lifecycle as ul
from services.yasal import istemci_bilgisi, tr_saat

router = APIRouter(prefix="/kvkk-basvuru", tags=["KVKK Başvuruları"])

TURLER = {
    "ogrenme": "Verilerimi öğrenmek istiyorum",
    "duzeltme": "Verilerimin düzeltilmesini istiyorum",
    "silme": "Verilerimin silinmesini istiyorum",
    "riza_geri_cekme": "Onayımı geri çekiyorum",
    "diger": "Diğer",
}
DURUMLAR = ("dogrulama_bekliyor", "yeni", "islemde", "sonuclandi", "reddedildi")
ACIK_DURUMLAR = ("yeni", "islemde")
YASAL_SURE_GUN = 30
UYARI_GUN = 7
DOGRULAMA_SAAT = 24
_ip_kayit: dict = {}


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _admin(user: dict):
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Bu işlem yalnızca yönetici içindir")


def _hiz_siniri(ip: str, limit: int = 5, pencere: int = 3600):
    simdi = time.time()
    kayit = [t for t in _ip_kayit.get(ip, []) if simdi - t < pencere]
    if len(kayit) >= limit:
        raise HTTPException(status_code=429, detail="Çok fazla başvuru. Lütfen daha sonra tekrar deneyin.")
    kayit.append(simdi)
    _ip_kayit[ip] = kayit


def _sure_bilgisi(b: dict) -> dict:
    """30 günlük yasal süre: başvurunun doğrulandığı (alındığı) andan itibaren."""
    if not b.get("basvuru_tarihi"):
        return {"son_tarih": None, "kalan_gun": None, "uyari": False, "gecikti": False}
    son = datetime.fromisoformat(b["basvuru_tarihi"]) + timedelta(days=YASAL_SURE_GUN)
    kalan = math.ceil((son - _now()).total_seconds() / 86400)
    acik = b["durum"] in ACIK_DURUMLAR
    return {"son_tarih": son.isoformat(), "kalan_gun": kalan if acik else None,
            "uyari": acik and 0 <= kalan <= UYARI_GUN, "gecikti": acik and kalan < 0}


def _cikti(b: dict, admin: bool = False) -> dict:
    out = {k: v for k, v in b.items() if k not in ("_id", "dogrulama")}
    if not admin:
        out.pop("ip", None)
        out.pop("user_agent", None)
        out.pop("gecmis", None)
    out["tur_adi"] = TURLER.get(b["tur"], b["tur"])
    out.update(_sure_bilgisi(b))
    return out


def _gecmis(durum: str, yapan: Optional[dict], not_: Optional[str] = None) -> dict:
    return {"tarih": _now().isoformat(), "durum": durum, "yapan": (yapan or {}).get("username") or "sistem", "not": not_}


async def _yeni_no() -> str:
    yil = _now().year
    n = await db.kvkk_basvurulari.count_documents({"basvuru_no": {"$regex": f"^KVKK-{yil}-"}}) + 1
    return f"KVKK-{yil}-{n:04d}"


async def _admin_bildir(b: dict):
    async for a in db.users.find({"role": "admin", "hesap_durumu": {"$nin": list(ul.KAPALI_DURUMLAR)}}, {"id": 1}):
        await db.notifications.insert_one({
            "id": str(uuid.uuid4()), "recipient_id": a["id"], "type": "system", "is_read": False,
            "title": f"Yeni KVKK başvurusu ({b['basvuru_no']})", "message": TURLER[b["tur"]],
            "link": "/admin/kvkk-basvurulari", "created_at": _now().isoformat()})


def _frontend_url(request: Request) -> str:
    return (os.environ.get("FRONTEND_URL") or request.headers.get("origin") or "http://localhost:3000").rstrip("/")


# ═══════════════════════════════════════════════════════════════ PUBLIC

class PublicBasvuru(BaseModel):
    tur: str
    aciklama: str = Field(min_length=3, max_length=3000)
    ad_soyad: str = Field(min_length=2, max_length=120)
    email: EmailStr
    telefon: Optional[str] = Field(default=None, max_length=30)


class Dogrula(BaseModel):
    token: str = Field(min_length=10, max_length=200)


@router.post("/public", status_code=201)
async def public_basvuru(body: PublicBasvuru, request: Request):
    if body.tur not in TURLER:
        raise HTTPException(status_code=400, detail="Geçersiz talep türü")
    ist = istemci_bilgisi(request)
    _hiz_siniri(ist["ip"] or "?")
    if not mail.is_configured():
        raise HTTPException(status_code=503, detail="E-posta doğrulaması şu an gönderilemiyor. Lütfen daha sonra deneyin "
                                                    "ya da hesabınıza giriş yaparak Profil > Gizlilik'ten başvurun.")
    token = secrets.token_urlsafe(32)
    simdi = _now()
    b = {
        "id": str(uuid.uuid4()), "basvuru_no": None, "tur": body.tur, "aciklama": body.aciklama.strip(),
        "iletisim": {"ad_soyad": body.ad_soyad.strip(), "email": str(body.email).lower().strip(), "telefon": body.telefon},
        "kanal": "public", "user_id": None, "firma_adi": None, "durum": "dogrulama_bekliyor",
        "created_at": simdi.isoformat(), "basvuru_tarihi": None, "cevap": None, "cevap_tarihi": None,
        "dogrulama": {"token_hash": _hash(token), "son": (simdi + timedelta(hours=DOGRULAMA_SAAT)).isoformat()},
        "gecmis": [_gecmis("dogrulama_bekliyor", None, "Public form")], **ist,
    }
    await db.kvkk_basvurulari.insert_one(dict(b))
    link = f"{_frontend_url(request)}/kvkk-basvuru/dogrula?t={token}"
    ad = escape(body.ad_soyad)
    try:
        await mail.send_mail(
            b["iletisim"]["email"], body.ad_soyad, "Ekipmanİz — KVKK başvurunuzu doğrulayın",
            f"<p>Merhaba {ad},</p><p>KVKK başvurunuzun işleme alınması için e-posta adresinizi doğrulayın:</p>"
            f"<p><a href=\"{escape(link)}\">Başvurumu doğrula</a></p><p>Bağlantı {DOGRULAMA_SAAT} saat geçerlidir. "
            f"Bu başvuruyu siz yapmadıysanız bu e-postayı dikkate almayın.</p>",
            f"Merhaba {body.ad_soyad},\n\nKVKK başvurunuzu doğrulamak için: {link}\n\n"
            f"Bağlantı {DOGRULAMA_SAAT} saat geçerlidir. Bu başvuruyu siz yapmadıysanız dikkate almayın.")
    except Exception:
        await db.kvkk_basvurulari.delete_one({"id": b["id"]})
        raise HTTPException(status_code=503, detail="Doğrulama e-postası gönderilemedi. Lütfen daha sonra deneyin.")
    return {"ok": True, "mesaj": "Başvurunuzun alınması için e-posta adresinize gönderilen bağlantıyı onaylayın."}


@router.post("/public/dogrula")
async def public_dogrula(body: Dogrula):
    b = await db.kvkk_basvurulari.find_one({"dogrulama.token_hash": _hash(body.token)}, {"_id": 0})
    if not b:
        raise HTTPException(status_code=404, detail="Doğrulama bağlantısı geçersiz ya da daha önce kullanılmış")
    if b["durum"] != "dogrulama_bekliyor":
        return {"ok": True, "basvuru_no": b["basvuru_no"], "mesaj": "Başvurunuz zaten doğrulanmış."}
    if b["dogrulama"]["son"] < _now().isoformat():
        raise HTTPException(status_code=410, detail="Doğrulama bağlantısının süresi dolmuş; lütfen yeniden başvurun")
    u = await db.users.find_one({"email": b["iletisim"]["email"], "hesap_durumu": {"$ne": ul.SILINDI}},
                                {"_id": 0, "id": 1, "firma_adi": 1})
    no = await _yeni_no()
    await db.kvkk_basvurulari.update_one({"id": b["id"]}, {
        "$set": {"durum": "yeni", "basvuru_no": no, "basvuru_tarihi": _now().isoformat(),
                 "user_id": (u or {}).get("id"), "firma_adi": (u or {}).get("firma_adi")},
        "$unset": {"dogrulama": ""},
        "$push": {"gecmis": _gecmis("yeni", None, "E-posta doğrulandı")}})
    await _admin_bildir({**b, "basvuru_no": no})
    return {"ok": True, "basvuru_no": no, "mesaj": f"Başvurunuz alındı ({no}). En geç {YASAL_SURE_GUN} gün içinde yanıtlanacaktır."}


# ═══════════════════════════════════════════════════════════════ KULLANICI

class KullaniciBasvuru(BaseModel):
    tur: str
    aciklama: str = Field(min_length=3, max_length=3000)
    telefon: Optional[str] = Field(default=None, max_length=30)


@router.post("", status_code=201)
async def basvuru_olustur(body: KullaniciBasvuru, request: Request, current_user: dict = Depends(get_current_user)):
    if body.tur not in TURLER:
        raise HTTPException(status_code=400, detail="Geçersiz talep türü")
    simdi = _now().isoformat()
    ad = " ".join(x for x in (current_user.get("ad"), current_user.get("soyad")) if x) or current_user.get("username")
    b = {
        "id": str(uuid.uuid4()), "basvuru_no": await _yeni_no(), "tur": body.tur, "aciklama": body.aciklama.strip(),
        "iletisim": {"ad_soyad": ad, "email": current_user.get("email"), "telefon": body.telefon or current_user.get("telefon")},
        "kanal": "profil", "user_id": current_user["id"], "firma_adi": current_user.get("firma_adi"), "durum": "yeni",
        "created_at": simdi, "basvuru_tarihi": simdi, "cevap": None, "cevap_tarihi": None,
        "gecmis": [_gecmis("yeni", current_user, "Profil > Gizlilik")], **istemci_bilgisi(request),
    }
    await db.kvkk_basvurulari.insert_one(dict(b))
    await _admin_bildir(b)
    return _cikti(b)


@router.get("/benim")
async def benim(current_user: dict = Depends(get_current_user)):
    return [_cikti(b) async for b in db.kvkk_basvurulari.find(
        {"user_id": current_user["id"], "durum": {"$ne": "dogrulama_bekliyor"}}, {"_id": 0}).sort("created_at", -1)]


# ═══════════════════════════════════════════════════════════════ YÖNETİCİ

class DurumGuncelle(BaseModel):
    durum: str
    cevap: Optional[str] = Field(default=None, max_length=5000)
    not_: Optional[str] = Field(default=None, alias="not", max_length=1000)
    eposta_gonder: bool = True


class SilmeOnay(BaseModel):
    gerekce: Optional[str] = Field(default=None, max_length=500)


async def _basvuru(bid: str) -> dict:
    b = await db.kvkk_basvurulari.find_one({"id": bid}, {"_id": 0})
    if not b:
        raise HTTPException(status_code=404, detail="Başvuru bulunamadı")
    return b


@router.get("/admin")
async def admin_liste(durum: Optional[str] = None, current_user: dict = Depends(get_current_user)):
    _admin(current_user)
    flt: dict = {"durum": {"$ne": "dogrulama_bekliyor"}}
    if durum == "acik":
        flt["durum"] = {"$in": list(ACIK_DURUMLAR)}
    elif durum in DURUMLAR:
        flt["durum"] = durum
    liste = [_cikti(b, admin=True) async for b in db.kvkk_basvurulari.find(flt, {"_id": 0}).sort("basvuru_tarihi", -1)]
    ozet = {"acik": sum(1 for b in liste if b["durum"] in ACIK_DURUMLAR),
            "uyari": sum(1 for b in liste if b["uyari"]), "gecikti": sum(1 for b in liste if b["gecikti"])}
    return {"basvurular": liste, "ozet": ozet}


@router.get("/admin/ozet")
async def admin_ozet(current_user: dict = Depends(get_current_user)):
    _admin(current_user)
    acik = [_cikti(b, True) async for b in db.kvkk_basvurulari.find({"durum": {"$in": list(ACIK_DURUMLAR)}}, {"_id": 0})]
    return {"acik": len(acik), "uyari": sum(1 for b in acik if b["uyari"]), "gecikti": sum(1 for b in acik if b["gecikti"])}


@router.get("/admin/{bid}")
async def admin_detay(bid: str, current_user: dict = Depends(get_current_user)):
    _admin(current_user)
    b = await _basvuru(bid)
    out = _cikti(b, admin=True)
    if b.get("user_id"):
        u = await db.users.find_one({"id": b["user_id"]}, {"_id": 0, "id": 1, "username": 1, "email": 1, "firma_adi": 1,
                                                           "hesap_durumu": 1, "role": 1})
        out["kullanici"] = u
    return out


async def _cevap_gonder(b: dict, durum: str, cevap: str) -> bool:
    ilet = b.get("iletisim") or {}
    if not ilet.get("email") or not mail.is_configured():
        return False
    durum_adi = {"sonuclandi": "sonuçlandı", "reddedildi": "reddedildi", "islemde": "işleme alındı"}.get(durum, durum)
    try:
        await mail.send_mail(
            ilet["email"], ilet.get("ad_soyad") or "", f"Ekipmanİz — KVKK başvurunuz ({b['basvuru_no']}) {durum_adi}",
            f"<p>Merhaba {escape(ilet.get('ad_soyad') or '')},</p><p>{b['basvuru_no']} numaralı başvurunuz {durum_adi}.</p>"
            f"<div style=\"border-left:3px solid #0e7490;padding-left:10px\">{escape(cevap).replace(chr(10), '<br>')}</div>",
            f"Merhaba {ilet.get('ad_soyad') or ''},\n\n{b['basvuru_no']} numaralı başvurunuz {durum_adi}.\n\n{cevap}")
        return True
    except Exception:
        return False


@router.post("/admin/{bid}/durum")
async def admin_durum(bid: str, body: DurumGuncelle, current_user: dict = Depends(get_current_user)):
    _admin(current_user)
    b = await _basvuru(bid)
    if body.durum not in ("yeni", "islemde", "sonuclandi", "reddedildi"):
        raise HTTPException(status_code=400, detail="Geçersiz durum")
    if b["durum"] == "dogrulama_bekliyor":
        raise HTTPException(status_code=409, detail="E-posta doğrulaması tamamlanmamış başvuru işlenemez")
    if b["durum"] in ("sonuclandi", "reddedildi"):
        raise HTTPException(status_code=409, detail="Sonuçlanmış başvuru değiştirilemez")
    cevap = (body.cevap or "").strip()
    deg = {"durum": body.durum}
    if body.durum in ("sonuclandi", "reddedildi"):
        if not cevap:
            raise HTTPException(status_code=400, detail="Sonuçlandırmak / reddetmek için cevap yazın")
        deg.update({"cevap": cevap, "cevap_tarihi": _now().isoformat(), "cevaplayan_id": current_user["id"]})
    await db.kvkk_basvurulari.update_one({"id": bid}, {"$set": deg, "$push": {"gecmis": _gecmis(body.durum, current_user, body.not_)}})
    gonderildi = await _cevap_gonder(b, body.durum, cevap) if cevap and body.eposta_gonder else False
    return {**_cikti(await _basvuru(bid), admin=True), "eposta_gonderildi": gonderildi}


async def _basvuru_kullanicisi(b: dict) -> dict:
    if not b.get("user_id"):
        raise HTTPException(status_code=404, detail="Başvurunun eşleştiği bir kullanıcı hesabı yok")
    u = await db.users.find_one({"id": b["user_id"]}, {"_id": 0})
    if not u:
        raise HTTPException(status_code=404, detail="Kullanıcı bulunamadı")
    return u


@router.get("/admin/{bid}/dokum")
async def admin_dokum(bid: str, bicim: str = Query("json", pattern="^(json|pdf)$"),
                      current_user: dict = Depends(get_current_user)):
    """Başvurana ait kişisel veri dökümü (JSON + okunur PDF)."""
    _admin(current_user)
    b = await _basvuru(bid)
    u = await _basvuru_kullanicisi(b)
    if ul.hesap_durumu(u) == ul.SILINDI:
        raise HTTPException(status_code=409, detail="Hesap anonimleştirilmiş; döküm alınamaz")
    veri = await kv.dokum(db, u)
    await db.kvkk_basvurulari.update_one({"id": bid}, {"$push": {"gecmis": _gecmis(
        b["durum"], current_user, f"Veri dökümü alındı ({bicim.upper()})")}})
    ad = f"kisisel-veri-{b.get('basvuru_no') or bid[:8]}"
    if bicim == "pdf":
        return Response(kv.dokum_pdf(veri), media_type="application/pdf",
                        headers={"Content-Disposition": f'attachment; filename="{ad}.pdf"'})
    return Response(kv.dokum_json(veri), media_type="application/json",
                    headers={"Content-Disposition": f'attachment; filename="{ad}.json"'})


@router.post("/admin/{bid}/silme-onayla")
async def admin_silme_onayla(bid: str, body: SilmeOnay, current_user: dict = Depends(get_current_user)):
    """Silme talebini onayla: K1 anonimleştirme akışı çalışır, başvuru sonuçlanır."""
    _admin(current_user)
    b = await _basvuru(bid)
    if b["tur"] != "silme":
        raise HTTPException(status_code=400, detail="Yalnızca silme başvurusu için")
    if b["durum"] not in ACIK_DURUMLAR:
        raise HTTPException(status_code=409, detail="Başvuru açık değil")
    u = await _basvuru_kullanicisi(b)
    ul.assert_can_manage(current_user, u)
    cevap = ("Talebiniz üzerine hesabınız silinmiş ve kişisel verileriniz anonimleştirilmiştir. Yasal saklama "
             "yükümlülüğü bulunan iş kayıtlarında kimliğinizi belirleyen bilgiler kaldırılmıştır.")
    # Önce yanıt e-postası (anonimleştirme e-postayı da siler)
    gonderildi = await _cevap_gonder(b, "sonuclandi", cevap)
    sonuc = await ul.anonimlestir(db, current_user, u, body.gerekce or f"KVKK başvurusu {b.get('basvuru_no')}")
    simdi = _now().isoformat()
    await db.kvkk_basvurulari.update_one({"id": bid}, {
        "$set": {"durum": "sonuclandi", "cevap": cevap, "cevap_tarihi": simdi, "cevaplayan_id": current_user["id"]},
        "$push": {"gecmis": _gecmis("sonuclandi", current_user, "Silme onaylandı; hesap anonimleştirildi")}})
    return {"ok": True, "eposta_gonderildi": gonderildi, **sonuc}


@router.get("/turler")
async def turler():
    return TURLER
