"""KVKK ve yasal metinler: sürümlü metinler, değiştirilemez onay kayıtları ve onay kapısı.

Koleksiyonlar
  yasal_metinler          tür başına bir belge (ad, onay tipi, zorunluluk, public yol, sıra)
  yasal_metin_surumleri   sürümler: taslak → yayında → arşiv. Yayındaki/arşivdeki sürüm değiştirilemez, silinmez.
  user_consents           yalnızca eklenir (insert-only); güncelleme/silme uç noktası yoktur.

Onay tipi
  okundu  → kullanıcı "Okudum" der (Aydınlatma Metni). Her yeni sürümde bir kez.
  onay    → onay kutusu (Açık Rıza, Kullanım Koşulları). `zorunlu=True` ise onaylanmadan uygulama kullanılamaz.
  yok     → yalnızca yayımlanır (ör. Çerez Politikası).

Kapı: zorunlu bekleyen kalem varsa `users.yasal_bekleyen=True`; get_current_user bu kullanıcıya yalnızca
/api/auth, /api/yasal ve /api/users/me uçlarını açar (detail: YASAL_ONAY_GEREKLI).
"""
from __future__ import annotations

import re
import uuid
from datetime import datetime, timezone, timedelta
from typing import Optional

import nh3
from fastapi import HTTPException

YER_TUTUCU = "<p>[Avukat tarafından hazırlanacak metin]</p>"

# Varsayılan metin türleri. Hukuki içerik YAZILMAZ; yalnızca yer tutucu.
VARSAYILAN_METINLER = [
    {"tur": "aydinlatma", "ad": "Aydınlatma Metni", "onay_tipi": "okundu", "zorunlu": True, "public_yol": "kvkk", "sira": 1},
    {"tur": "acik_riza", "ad": "Açık Rıza Metni", "onay_tipi": "onay", "zorunlu": False, "public_yol": "acik-riza", "sira": 2},
    {"tur": "kullanim_kosullari", "ad": "Kullanım Koşulları", "onay_tipi": "onay", "zorunlu": True,
     "public_yol": "kullanim-kosullari", "sira": 3},
    {"tur": "gizlilik_cerez", "ad": "Gizlilik ve Çerez Politikası", "onay_tipi": "yok", "zorunlu": False,
     "public_yol": "gizlilik", "sira": 4},
]
ONAY_TIPLERI = ("okundu", "onay", "yok")
ISLEMLER = ("onay", "okundu", "geri_cekme")
KANALLAR = ("kayit", "yeniden_onay", "profil")
TASLAK, YAYINDA, ARSIV = "taslak", "yayinda", "arsiv"

# İzin verilen HTML (TipTap StarterKit çıktısı). Script/stil/olay öznitelikleri temizlenir.
_IZINLI_ETIKETLER = {"p", "br", "strong", "b", "em", "i", "u", "s", "h1", "h2", "h3", "h4", "ul", "ol", "li",
                     "blockquote", "a", "hr", "code", "pre"}
_IZINLI_OZNITELIKLER = {"a": {"href", "title", "target"}}

KAPI_ACIK_YOLLAR = ("/api/auth/", "/api/yasal/", "/api/users/me/", "/api/kvkk-basvuru", "/health")
TR_SAAT = timezone(timedelta(hours=3))


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def tr_saat(iso: Optional[str]) -> str:
    """UTC ISO → 'GG.AA.YYYY SS:DD (TSİ)'."""
    if not iso:
        return ""
    try:
        d = datetime.fromisoformat(iso.replace("Z", "+00:00"))
        if d.tzinfo is None:
            d = d.replace(tzinfo=timezone.utc)
        return d.astimezone(TR_SAAT).strftime("%d.%m.%Y %H:%M (TSİ)")
    except ValueError:
        return iso


def temizle_html(html: str) -> str:
    return nh3.clean(html or "", tags=_IZINLI_ETIKETLER, attributes=_IZINLI_OZNITELIKLER,
                     url_schemes={"http", "https", "mailto"}, link_rel="noopener noreferrer")


def tur_slug(ad: str) -> str:
    tablo = str.maketrans("çğıöşüÇĞİÖŞÜ", "cgiosuCGIOSU")
    s = re.sub(r"[^a-z0-9]+", "_", (ad or "").translate(tablo).lower()).strip("_")
    return s[:40] or "metin"


def istemci_bilgisi(request) -> dict:
    """IP (proxy arkasında X-Forwarded-For'un ilk değeri) ve tarayıcı bilgisi."""
    ip = None
    if request is not None:
        xff = request.headers.get("x-forwarded-for")
        ip = xff.split(",")[0].strip() if xff else (request.client.host if request.client else None)
    ua = request.headers.get("user-agent", "")[:400] if request is not None else ""
    return {"ip": ip, "user_agent": ua}


# ---------------------------------------------------------------- başlangıç

async def varsayilanlari_olustur(db) -> None:
    """Metin türleri yoksa oluştur; her birine yer tutuculu TASLAK v1 ekle (yayınlanmaz).

    Eski 'Kullanıcı Sözleşmesi' (ayarlar.user_agreement) yönetici tarafından düzenlenmişse içeriği
    Kullanım Koşulları için taslak v1 olarak aktarılır ve eski kayıt silinir.
    """
    await db.user_consents.create_index([("user_id", 1), ("metin_id", 1), ("tarih", -1)])
    await db.yasal_metin_surumleri.create_index([("metin_id", 1), ("surum_no", 1)], unique=True)
    eski = await db.ayarlar.find_one({"key": "user_agreement"})
    for v in VARSAYILAN_METINLER:
        if await db.yasal_metinler.find_one({"tur": v["tur"]}):
            continue
        mid = str(uuid.uuid4())
        await db.yasal_metinler.insert_one({**v, "id": mid, "aktif": True, "created_at": now_iso()})
        icerik, ozet = YER_TUTUCU, "İlk sürüm"
        if v["tur"] == "kullanim_kosullari" and eski and eski.get("content"):
            from html import escape
            icerik = "".join(f"<p>{escape(x)}</p>" for x in eski["content"].split("\n") if x.strip())
            ozet = "Eski 'Kullanıcı Sözleşmesi' metninden aktarıldı — avukat kontrolü gerekli"
        await db.yasal_metin_surumleri.insert_one({
            "id": str(uuid.uuid4()), "metin_id": mid, "tur": v["tur"], "surum_no": 1, "durum": TASLAK,
            "icerik_html": temizle_html(icerik), "dosya": None, "degisiklik_ozeti": ozet,
            "yururluk_tarihi": None, "created_at": now_iso(), "updated_at": now_iso(),
        })
    if eski:
        await db.ayarlar.delete_one({"key": "user_agreement"})


# ---------------------------------------------------------------- sorgular

async def metin_by_tur(db, tur: str) -> dict:
    m = await db.yasal_metinler.find_one({"tur": tur, "aktif": True}, {"_id": 0})
    if not m:
        raise HTTPException(status_code=404, detail="Metin bulunamadı")
    return m


async def yayindaki(db, metin_id: str) -> Optional[dict]:
    return await db.yasal_metin_surumleri.find_one({"metin_id": metin_id, "durum": YAYINDA}, {"_id": 0})


async def yayindaki_metinler(db) -> list:
    """[(metin, yayındaki_sürüm)] — sıraya göre."""
    out = []
    async for m in db.yasal_metinler.find({"aktif": True}, {"_id": 0}).sort("sira", 1):
        s = await yayindaki(db, m["id"])
        if s:
            out.append((m, s))
    return out


async def kullanici_durumu(db, user_id: str) -> dict:
    """{metin_id: son kayıt} — her metin için en son işlem."""
    son = {}
    async for c in db.user_consents.find({"user_id": user_id}, {"_id": 0}).sort("tarih", 1):
        son[c["metin_id"]] = c
    return son


async def okundu_surumleri(db, user_id: str) -> set:
    return {c["surum_id"] async for c in db.user_consents.find({"user_id": user_id, "islem": "okundu"}, {"surum_id": 1})}


def _kalem(m: dict, s: dict, gerekce: str) -> dict:
    return {"metin_id": m["id"], "tur": m["tur"], "ad": m["ad"], "onay_tipi": m["onay_tipi"], "zorunlu": m["zorunlu"],
            "surum_id": s["id"], "surum_no": s["surum_no"], "degisiklik_ozeti": s.get("degisiklik_ozeti"),
            "yururluk_tarihi": s.get("yururluk_tarihi"), "icerik_html": s.get("icerik_html"),
            "dosya": (s.get("dosya") or {}).get("ad"), "public_yol": m.get("public_yol"), "neden": gerekce}


async def bekleyen_kalemler(db, user_id: str) -> list:
    """Kullanıcının devam etmeden önce okuması/onaylaması gereken yayındaki metinler."""
    son = await kullanici_durumu(db, user_id)
    okunan = await okundu_surumleri(db, user_id)
    out = []
    for m, s in await yayindaki_metinler(db):
        if m["onay_tipi"] == "okundu":
            if s["id"] not in okunan:
                out.append(_kalem(m, s, "yeni" if m["id"] in son else "ilk"))
        elif m["onay_tipi"] == "onay" and m.get("zorunlu"):
            c = son.get(m["id"])
            if not c or c["islem"] != "onay" or c["surum_id"] != s["id"]:
                neden = "geri_cekildi" if c and c["islem"] == "geri_cekme" else ("yeni" if c else "ilk")
                out.append(_kalem(m, s, neden))
    return out


async def bayrak_guncelle(db, user_id: str) -> bool:
    bekleyen = bool(await bekleyen_kalemler(db, user_id))
    await db.users.update_one({"id": user_id}, {"$set": {"yasal_bekleyen": bekleyen}})
    return bekleyen


# ---------------------------------------------------------------- kayıt

async def kaydet(db, user: dict, kalemler: list, kanal: str, istemci: dict) -> list:
    """Onay/okundu/geri çekme kayıtlarını ekle (insert-only). kalemler: [{surum_id, islem}]."""
    if kanal not in KANALLAR:
        raise HTTPException(status_code=400, detail="Geçersiz kanal")
    eklenen = []
    for k in kalemler:
        islem = k.get("islem")
        if islem not in ISLEMLER:
            raise HTTPException(status_code=400, detail="Geçersiz işlem")
        s = await db.yasal_metin_surumleri.find_one({"id": k.get("surum_id")}, {"_id": 0})
        if not s or s["durum"] != YAYINDA:
            raise HTTPException(status_code=400, detail="Yalnızca yayındaki sürüm onaylanabilir")
        m = await db.yasal_metinler.find_one({"id": s["metin_id"]}, {"_id": 0})
        beklenen = "okundu" if m["onay_tipi"] == "okundu" else "onay"
        if m["onay_tipi"] == "yok" or (islem != "geri_cekme" and islem != beklenen):
            raise HTTPException(status_code=400, detail=f"{m['ad']} için bu işlem yapılamaz")
        if islem == "geri_cekme" and m["onay_tipi"] != "onay":
            raise HTTPException(status_code=400, detail="Yalnızca onay verilen metinlerde rıza geri çekilebilir")
        doc = {
            "id": str(uuid.uuid4()), "user_id": user["id"], "firma_adi": user.get("firma_adi"),
            "metin_id": m["id"], "tur": m["tur"], "metin_adi": m["ad"], "surum_id": s["id"], "surum_no": s["surum_no"],
            "islem": islem, "tarih": now_iso(), "ip": istemci.get("ip"), "user_agent": istemci.get("user_agent"),
            "kanal": kanal,
        }
        await db.user_consents.insert_one(dict(doc))
        eklenen.append(doc)
    return eklenen
