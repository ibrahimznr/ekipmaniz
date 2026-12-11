"""
Ekstralar — paylaşılabilir anonim linkler ve giriş ekranında gösterilecek ekstra uygulamalar.

Uygulamalar: cekilis (ziyaretçi kendi çekilişini tarayıcısında yapar, sunucuya veri yazılmaz/okunmaz),
kelime (linki oluşturan admin'in kelime havuzuyla quiz / cümle pratiği / salt-okunur liste; ekleme-silme yok,
quiz sonucu sahibin istatistiklerine yazılmaz), zeka ve bir_islem (yalnız tarayıcıda çalışan oyunlar).

Yönetim (yalnız platform admin):
  GET    /api/ekstralar/paylasimlar               uygulama başına etkin link + giriş ekranı ayarı
  POST   /api/ekstralar/paylasimlar               {uygulama, son_kullanma?} → yeni link (eskisi iptal olur)
  DELETE /api/ekstralar/paylasimlar/{uygulama}    etkin linki iptal et
  PUT    /api/ekstralar/giris-ekrani              {uygulamalar: [...]} giriş ekranında görünecekler
Ziyaretçi (giriş gerektirmez; IP başına hız sınırı). Erişim: ?token=<link> ya da ?uygulama=<kod> (giriş ekranında açıksa):
  GET    /api/ekstralar/public/giris-ekrani
  GET    /api/ekstralar/public/erisim
  GET    /api/ekstralar/public/kelime/kelimeler | /kelime/arama?q= | /kelime/quiz
  POST   /api/ekstralar/public/kelime/quiz/kontrol | /kelime/pratik
"""
from __future__ import annotations

import random
import secrets
import time
import uuid
from collections import defaultdict, deque
from datetime import date, datetime, timezone
from difflib import get_close_matches
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field

from database import db
from routers.auth import get_current_user
from routers.vocabulary import analyze_sentence

router = APIRouter(prefix="/ekstralar", tags=["Ekstralar"])

UYGULAMALAR = {"cekilis": "Çekiliş", "kelime": "İngilizce kelime", "zeka": "Zeka oyunu", "bir_islem": "Bir İşlem"}
AYAR_ID = "giris_ekrani"
HIZ_LIMIT, HIZ_PENCERE = 120, 60          # IP başına dakikada en çok 120 ziyaretçi isteği
_istekler: dict = defaultdict(deque)
KELIME_ALANLARI = {"_id": 0, "id": 1, "word": 1, "meaning": 1, "sentence": 1, "word_type": 1, "added_date": 1}


def _simdi() -> str:
    return datetime.now(timezone.utc).isoformat()


def _admin(user: dict):
    if user.get("role") != "admin":
        raise HTTPException(403, "Bu işlem yalnızca admin yetkisi gerektirir")


def _kelime_sahibi(user: dict) -> str:
    """Kelime havuzunun sahibi — routers/vocabulary.py ile aynı kural."""
    return user.get("username") or (user.get("email") or "").split("@")[0]


def _gecerli(p: dict) -> bool:
    if not p or not p.get("aktif"):
        return False
    sk = p.get("son_kullanma")
    return not sk or date.fromisoformat(sk) >= datetime.now(timezone.utc).date()


def _hiz(request: Request):
    ip = request.client.host if request.client else "?"
    simdi = time.monotonic()
    q = _istekler[ip]
    while q and simdi - q[0] > HIZ_PENCERE:
        q.popleft()
    if len(q) >= HIZ_LIMIT:
        raise HTTPException(429, "Çok fazla istek. Lütfen biraz sonra tekrar deneyin.")
    q.append(simdi)


async def _ayar() -> dict:
    return await db.ekstra_ayarlari.find_one({"id": AYAR_ID}, {"_id": 0}) or {"id": AYAR_ID, "uygulamalar": []}


# ------------------------------------------------------------------ yönetim

def _link_ozet(p: Optional[dict]) -> Optional[dict]:
    if not p:
        return None
    return {k: p.get(k) for k in ("id", "uygulama", "token", "son_kullanma", "olusturan_adi", "olusturma_tarihi")} | {
        "gecerli": _gecerli(p)}


@router.get("/paylasimlar")
async def paylasimlar(user: dict = Depends(get_current_user)):
    _admin(user)
    aktifler = {p["uygulama"]: p async for p in db.ekstra_paylasimlar.find({"aktif": True}, {"_id": 0})}
    ayar = await _ayar()
    return {
        "uygulamalar": [{"kod": k, "ad": ad, "link": _link_ozet(aktifler.get(k)),
                         "giris_ekraninda": k in (ayar.get("uygulamalar") or [])} for k, ad in UYGULAMALAR.items()],
        "giris_ekrani": ayar.get("uygulamalar") or [],
    }


class LinkGirdi(BaseModel):
    uygulama: str
    son_kullanma: Optional[str] = Field(default=None, max_length=10)


@router.post("/paylasimlar")
async def link_olustur(body: LinkGirdi, user: dict = Depends(get_current_user)):
    _admin(user)
    if body.uygulama not in UYGULAMALAR:
        raise HTTPException(422, "Bilinmeyen uygulama")
    if body.son_kullanma:
        try:
            if date.fromisoformat(body.son_kullanma) < datetime.now(timezone.utc).date():
                raise HTTPException(422, "Son kullanma tarihi geçmiş olamaz")
        except ValueError:
            raise HTTPException(422, "Son kullanma tarihi YYYY-AA-GG biçiminde olmalı")
    await db.ekstra_paylasimlar.update_many({"uygulama": body.uygulama, "aktif": True},
                                            {"$set": {"aktif": False, "iptal_tarihi": _simdi()}})
    doc = {"id": str(uuid.uuid4()), "uygulama": body.uygulama, "token": secrets.token_urlsafe(24), "aktif": True,
           "son_kullanma": body.son_kullanma or None, "kelime_sahibi": _kelime_sahibi(user),
           "olusturan": user.get("id"), "olusturan_adi": user.get("username") or "", "olusturma_tarihi": _simdi()}
    await db.ekstra_paylasimlar.insert_one(dict(doc))
    return _link_ozet(doc)


@router.delete("/paylasimlar/{uygulama}")
async def link_iptal(uygulama: str, user: dict = Depends(get_current_user)):
    _admin(user)
    r = await db.ekstra_paylasimlar.update_many({"uygulama": uygulama, "aktif": True},
                                                {"$set": {"aktif": False, "iptal_tarihi": _simdi()}})
    return {"iptal": r.modified_count}


class GirisGirdi(BaseModel):
    uygulamalar: List[str] = Field(default_factory=list, max_length=len(UYGULAMALAR))


@router.put("/giris-ekrani")
async def giris_ekrani_kaydet(body: GirisGirdi, user: dict = Depends(get_current_user)):
    _admin(user)
    bilinmeyen = [u for u in body.uygulamalar if u not in UYGULAMALAR]
    if bilinmeyen:
        raise HTTPException(422, f"Bilinmeyen uygulama: {', '.join(bilinmeyen)}")
    secili = [k for k in UYGULAMALAR if k in body.uygulamalar]
    doc = {"id": AYAR_ID, "uygulamalar": secili, "kelime_sahibi": _kelime_sahibi(user),
           "guncelleyen": user.get("id"), "guncelleme_tarihi": _simdi()}
    await db.ekstra_ayarlari.update_one({"id": AYAR_ID}, {"$set": doc}, upsert=True)
    return {"uygulamalar": secili}


# ------------------------------------------------------------------ ziyaretçi

async def _erisim(token: Optional[str], uygulama: Optional[str]) -> dict:
    """Link ya da giriş ekranı izniyle erişimi doğrular → {uygulama, kaynak, kelime_sahibi}."""
    if token:
        p = await db.ekstra_paylasimlar.find_one({"token": token}, {"_id": 0})
        if not _gecerli(p):
            raise HTTPException(404, "Bu bağlantı geçersiz, süresi dolmuş ya da iptal edilmiş.")
        return {"uygulama": p["uygulama"], "kaynak": "link", "kelime_sahibi": p.get("kelime_sahibi")}
    if uygulama:
        ayar = await _ayar()
        if uygulama in UYGULAMALAR and uygulama in (ayar.get("uygulamalar") or []):
            return {"uygulama": uygulama, "kaynak": "giris", "kelime_sahibi": ayar.get("kelime_sahibi")}
    raise HTTPException(404, "Bu uygulama giriş yapmadan kullanıma açık değil.")


async def _kelime_erisim(token, uygulama) -> str:
    e = await _erisim(token, uygulama)
    if e["uygulama"] != "kelime" or not e.get("kelime_sahibi"):
        raise HTTPException(404, "Bu bağlantı kelime uygulaması için değil.")
    return e["kelime_sahibi"]


@router.get("/public/giris-ekrani")
async def public_giris_ekrani(request: Request):
    _hiz(request)
    ayar = await _ayar()
    return {"uygulamalar": [{"kod": k, "ad": UYGULAMALAR[k]} for k in ayar.get("uygulamalar") or [] if k in UYGULAMALAR]}


@router.get("/public/erisim")
async def public_erisim(request: Request, token: Optional[str] = None, uygulama: Optional[str] = None):
    _hiz(request)
    e = await _erisim(token, uygulama)
    out = {"uygulama": e["uygulama"], "ad": UYGULAMALAR[e["uygulama"]], "kaynak": e["kaynak"]}
    if e["uygulama"] == "kelime":
        out["kelime_sayisi"] = await db.vocabulary.count_documents({"user_id": e.get("kelime_sahibi") or "\0"})
    return out


@router.get("/public/kelime/kelimeler")
async def public_kelimeler(request: Request, token: Optional[str] = None, uygulama: Optional[str] = None):
    _hiz(request)
    sahip = await _kelime_erisim(token, uygulama)
    return await db.vocabulary.find({"user_id": sahip}, KELIME_ALANLARI).sort("word", 1).to_list(5000)


@router.get("/public/kelime/arama")
async def public_arama(request: Request, q: str = Query(..., min_length=1, max_length=100),
                       token: Optional[str] = None, uygulama: Optional[str] = None):
    _hiz(request)
    sahip = await _kelime_erisim(token, uygulama)
    tam = await db.vocabulary.find_one({"user_id": sahip, "word": q.lower().strip()}, KELIME_ALANLARI)
    if tam:
        return {"found": True, "exact_match": tam, "suggestions": []}
    hepsi = await db.vocabulary.find({"user_id": sahip}, KELIME_ALANLARI).to_list(5000)
    harita = {w["word"]: w for w in hepsi}
    eslesen = get_close_matches(q.lower().strip(), list(harita), n=5, cutoff=0.6)
    return {"found": False, "exact_match": None, "suggestions": [harita[m] for m in eslesen]}


@router.get("/public/kelime/quiz")
async def public_quiz(request: Request, token: Optional[str] = None, uygulama: Optional[str] = None):
    _hiz(request)
    sahip = await _kelime_erisim(token, uygulama)
    kelimeler = await db.vocabulary.find({"user_id": sahip}, {"_id": 0, "id": 1, "meaning": 1}).to_list(5000)
    if len(kelimeler) < 5:
        raise HTTPException(400, f"Quiz için havuzda en az 5 kelime gerekli (şu an {len(kelimeler)}).")
    # Doğru cevap ziyaretçiye gönderilmez; kontrol sunucuda yapılır
    return [{"word_id": w["id"], "meaning": w["meaning"]} for w in random.sample(kelimeler, 5)]


class QuizCevap(BaseModel):
    word_id: str = Field(max_length=64)
    answer: str = Field(default="", max_length=200)


class QuizKontrol(BaseModel):
    answers: List[QuizCevap] = Field(max_length=20)


@router.post("/public/kelime/quiz/kontrol")
async def public_quiz_kontrol(body: QuizKontrol, request: Request, token: Optional[str] = None,
                              uygulama: Optional[str] = None):
    _hiz(request)
    sahip = await _kelime_erisim(token, uygulama)
    kelimeler = {w["id"]: w async for w in db.vocabulary.find(
        {"user_id": sahip, "id": {"$in": [a.word_id for a in body.answers]}}, KELIME_ALANLARI)}
    sonuc, puan = [], 0
    for a in body.answers:
        w = kelimeler.get(a.word_id)
        if not w:
            continue
        dogru = a.answer.lower().strip() == w["word"].lower().strip()
        puan += dogru
        sonuc.append({"word_id": a.word_id, "word": w["word"], "meaning": w["meaning"], "user_answer": a.answer,
                      "correct": dogru, "sentence": w.get("sentence") or ""})
    toplam = len(sonuc)
    return {"score": puan, "total": toplam, "percentage": round(puan / toplam * 100, 2) if toplam else 0,
            "results": sonuc}


class Pratik(BaseModel):
    sentence: str = Field(max_length=500)


@router.post("/public/kelime/pratik")
async def public_pratik(body: Pratik, request: Request, token: Optional[str] = None, uygulama: Optional[str] = None):
    _hiz(request)
    sahip = await _kelime_erisim(token, uygulama)
    cumle = body.sentence.strip()
    if not cumle:
        raise HTTPException(400, "Cümle boş olamaz")
    kelimeler = await db.vocabulary.find({"user_id": sahip}, {"_id": 0, "word": 1, "meaning": 1}).to_list(5000)
    if len(kelimeler) < 3:
        raise HTTPException(400, f"Pratik için havuzda en az 3 kelime gerekli (şu an {len(kelimeler)}).")
    secilen = random.sample(kelimeler, 3)
    return {"sentence": cumle, "target_words": secilen, "feedback": analyze_sentence(cumle, [w["word"] for w in secilen])}
