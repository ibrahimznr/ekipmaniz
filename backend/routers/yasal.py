"""KVKK ve Yasal Metinler — /api/yasal

Public   : yayındaki metin, sürüm geçmişi (taslaklar hariç), ekli dosya, kayıt formu için metin listesi
Kullanıcı: bekleyen onaylar, onay/okundu kaydı, kendi kayıtları, rıza geri çekme
Yönetici : metin türleri, taslak sürüm CRUD, PDF/DOCX yükleme, yayınlama, onay raporu, PDF/Excel dışa aktarma

Onay kayıtları (user_consents) yalnızca eklenir; bu router'da güncelleme/silme yoktur.
Firma: yönetici uçları yalnızca platform admin (firma yöneticisi rolü yok); kullanıcı uçları yalnızca kendi user_id'si.
"""
from __future__ import annotations

import io
import os
import uuid
from pathlib import Path
from typing import List, Optional

from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, UploadFile
from fastapi.responses import FileResponse, StreamingResponse
from pydantic import BaseModel, Field

from database import db
from routers.auth import get_current_user
from services import yasal as ys

router = APIRouter(prefix="/yasal", tags=["Yasal Metinler"])

ROOT = Path(__file__).resolve().parent.parent
YASAL_DIR = ROOT.parent / "uploads" / "yasal"
FONT_YOLU = ROOT.parent / "frontend" / "public" / "fonts" / "LiberationSans.ttf"
MAX_DOSYA = 10 * 1024 * 1024
DOSYA_TIPLERI = {
    ".pdf": "application/pdf",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
}


def _admin(user: dict):
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Bu işlem yalnızca yönetici içindir")


def _surum_ozet(s: dict) -> dict:
    return {k: s.get(k) for k in ("id", "metin_id", "tur", "surum_no", "durum", "degisiklik_ozeti",
                                  "yururluk_tarihi", "created_at", "updated_at", "yayin_tarihi")} | {
        "dosya": (s.get("dosya") or {}).get("ad"), "dosya_tipi": (s.get("dosya") or {}).get("tip")}


def _public_surum(m: dict, s: dict) -> dict:
    return {**_surum_ozet(s), "ad": m["ad"], "public_yol": m.get("public_yol"), "onay_tipi": m["onay_tipi"],
            "zorunlu": m["zorunlu"], "icerik_html": s.get("icerik_html") or "",
            "son_guncelleme": s.get("yayin_tarihi") or s.get("updated_at")}


async def _metin_by_yol(yol: str) -> dict:
    m = await db.yasal_metinler.find_one({"aktif": True, "$or": [{"public_yol": yol}, {"tur": yol}]}, {"_id": 0})
    if not m:
        raise HTTPException(status_code=404, detail="Metin bulunamadı")
    return m


async def _tum_bayraklar():
    """Yayın/ayar değişikliğinden sonra tüm aktif kullanıcıların onay bayrağını yeniden hesapla."""
    async for u in db.users.find({"hesap_durumu": {"$nin": ["silindi"]}}, {"id": 1}):
        await ys.bayrak_guncelle(db, u["id"])


# ═══════════════════════════════════════════════════════════════ PUBLIC

@router.get("/public/metinler")
async def public_metinler():
    """Yayındaki tüm metinler (içeriksiz) — kayıt formu ve alt bilgi bağlantıları için."""
    return [_public_surum(m, s) | {"icerik_html": None} for m, s in await ys.yayindaki_metinler(db)]


@router.get("/public/{yol}")
async def public_metin(yol: str):
    m = await _metin_by_yol(yol)
    s = await ys.yayindaki(db, m["id"])
    if not s:
        raise HTTPException(status_code=404, detail="Bu metin henüz yayımlanmadı")
    return _public_surum(m, s)


@router.get("/public/{yol}/surumler")
async def public_surumler(yol: str):
    m = await _metin_by_yol(yol)
    out = [_surum_ozet(s) async for s in db.yasal_metin_surumleri.find(
        {"metin_id": m["id"], "durum": {"$in": [ys.YAYINDA, ys.ARSIV]}}, {"_id": 0}).sort("surum_no", -1)]
    return {"ad": m["ad"], "public_yol": m.get("public_yol"), "surumler": out}


@router.get("/public/{yol}/v/{no}")
async def public_surum(yol: str, no: int):
    m = await _metin_by_yol(yol)
    s = await db.yasal_metin_surumleri.find_one(
        {"metin_id": m["id"], "surum_no": no, "durum": {"$in": [ys.YAYINDA, ys.ARSIV]}}, {"_id": 0})
    if not s:
        raise HTTPException(status_code=404, detail="Sürüm bulunamadı")
    return _public_surum(m, s)


@router.get("/dosya/{surum_id}")
async def surum_dosyasi(surum_id: str):
    """Yayındaki/arşivdeki sürümün ekli PDF/DOCX dosyası (taslak dosyalar public değildir)."""
    s = await db.yasal_metin_surumleri.find_one({"id": surum_id, "durum": {"$in": [ys.YAYINDA, ys.ARSIV]}})
    if not s or not s.get("dosya"):
        raise HTTPException(status_code=404, detail="Dosya bulunamadı")
    return _dosya_yaniti(s)


def _dosya_yaniti(s: dict):
    d = s["dosya"]
    yol = YASAL_DIR / Path(d["path"]).name
    if not yol.exists():
        raise HTTPException(status_code=404, detail="Dosya bulunamadı")
    return FileResponse(yol, media_type=d["tip"], filename=d["ad"],
                        content_disposition_type="inline" if d["tip"] == DOSYA_TIPLERI[".pdf"] else "attachment")


# ═══════════════════════════════════════════════════════════════ KULLANICI

class OnayKalemi(BaseModel):
    surum_id: str
    islem: str


class OnayIstegi(BaseModel):
    kalemler: List[OnayKalemi]
    kanal: str = "yeniden_onay"


class GeriCekIstegi(BaseModel):
    metin_id: str


@router.get("/bekleyen")
async def bekleyen(current_user: dict = Depends(get_current_user)):
    kalemler = await ys.bekleyen_kalemler(db, current_user["id"])
    await db.users.update_one({"id": current_user["id"]}, {"$set": {"yasal_bekleyen": bool(kalemler)}})
    return {"kalemler": kalemler}


@router.post("/onay")
async def onay_ver(body: OnayIstegi, request: Request, current_user: dict = Depends(get_current_user)):
    if body.kanal not in ("yeniden_onay", "profil"):
        raise HTTPException(status_code=400, detail="Geçersiz kanal")
    eklenen = await ys.kaydet(db, current_user, [k.model_dump() for k in body.kalemler], body.kanal,
                              ys.istemci_bilgisi(request))
    kalemler = await ys.bekleyen_kalemler(db, current_user["id"])
    await db.users.update_one({"id": current_user["id"]}, {"$set": {"yasal_bekleyen": bool(kalemler)}})
    return {"eklenen": len(eklenen), "kalemler": kalemler}


@router.get("/benim")
async def benim(current_user: dict = Depends(get_current_user)):
    """Profil > Gizlilik: her yayındaki metin için durum + tüm geçmiş kayıtlar."""
    son = await ys.kullanici_durumu(db, current_user["id"])
    okunan = await ys.okundu_surumleri(db, current_user["id"])
    metinler = []
    for m, s in await ys.yayindaki_metinler(db):
        c = son.get(m["id"])
        if m["onay_tipi"] == "okundu":
            durum = "okundu" if s["id"] in okunan else "bekliyor"
        elif m["onay_tipi"] == "onay":
            if c and c["islem"] == "onay":
                durum = "onaylandi" if c["surum_id"] == s["id"] else "eski_surum"
            else:
                durum = "geri_cekildi" if c else "onaylanmadi"
        else:
            durum = "bilgi"
        metinler.append({**_public_surum(m, s), "icerik_html": None, "metin_id": m["id"], "surum_id": s["id"],
                         "durum": durum, "son_kayit": c, "son_kayit_tr": ys.tr_saat(c["tarih"]) if c else None})
    gecmis = [c | {"tarih_tr": ys.tr_saat(c["tarih"])} async for c in db.user_consents.find(
        {"user_id": current_user["id"]}, {"_id": 0, "user_agent": 0}).sort("tarih", -1)]
    return {"metinler": metinler, "gecmis": gecmis}


@router.post("/geri-cek")
async def geri_cek(body: GeriCekIstegi, request: Request, current_user: dict = Depends(get_current_user)):
    m = await db.yasal_metinler.find_one({"id": body.metin_id, "aktif": True}, {"_id": 0})
    if not m or m["onay_tipi"] != "onay":
        raise HTTPException(status_code=400, detail="Bu metin için rıza geri çekilemez")
    s = await ys.yayindaki(db, m["id"])
    if not s:
        raise HTTPException(status_code=404, detail="Yayındaki sürüm yok")
    son = (await ys.kullanici_durumu(db, current_user["id"])).get(m["id"])
    if not son or son["islem"] != "onay":
        raise HTTPException(status_code=400, detail="Geri çekilecek bir onay yok")
    await ys.kaydet(db, current_user, [{"surum_id": s["id"], "islem": "geri_cekme"}], "profil",
                    ys.istemci_bilgisi(request))
    bekleyen_var = await ys.bayrak_guncelle(db, current_user["id"])
    return {"ok": True, "zorunlu": m["zorunlu"], "hesap_kilitli": bekleyen_var}


# ═══════════════════════════════════════════════════════════════ YÖNETİCİ

class MetinOlustur(BaseModel):
    ad: str = Field(min_length=2, max_length=120)
    onay_tipi: str = "onay"
    zorunlu: bool = False
    public_yol: Optional[str] = None


class MetinGuncelle(BaseModel):
    ad: Optional[str] = Field(default=None, min_length=2, max_length=120)
    onay_tipi: Optional[str] = None
    zorunlu: Optional[bool] = None
    sira: Optional[int] = None


class SurumIcerik(BaseModel):
    icerik_html: Optional[str] = None
    degisiklik_ozeti: Optional[str] = Field(default=None, max_length=1000)
    yururluk_tarihi: Optional[str] = None  # YYYY-MM-DD


async def _surum(surum_id: str) -> dict:
    s = await db.yasal_metin_surumleri.find_one({"id": surum_id}, {"_id": 0})
    if not s:
        raise HTTPException(status_code=404, detail="Sürüm bulunamadı")
    return s


async def _taslak(surum_id: str) -> dict:
    s = await _surum(surum_id)
    if s["durum"] != ys.TASLAK:
        raise HTTPException(status_code=409, detail="Yayındaki ya da arşivdeki sürüm değiştirilemez; yeni sürüm oluşturun")
    return s


@router.get("/admin/metinler")
async def admin_metinler(current_user: dict = Depends(get_current_user)):
    _admin(current_user)
    out = []
    async for m in db.yasal_metinler.find({"aktif": True}, {"_id": 0}).sort("sira", 1):
        surumler = [_surum_ozet(s) async for s in db.yasal_metin_surumleri.find(
            {"metin_id": m["id"]}, {"_id": 0}).sort("surum_no", -1)]
        yayinda = next((s for s in surumler if s["durum"] == ys.YAYINDA), None)
        onaylayan = 0
        if yayinda:
            islem = "okundu" if m["onay_tipi"] == "okundu" else "onay"
            onaylayan = len(await db.user_consents.distinct("user_id", {"surum_id": yayinda["id"], "islem": islem}))
        out.append({**m, "surumler": surumler, "yayinda": yayinda, "onaylayan_sayisi": onaylayan})
    return out


@router.post("/admin/metinler")
async def admin_metin_olustur(body: MetinOlustur, current_user: dict = Depends(get_current_user)):
    _admin(current_user)
    if body.onay_tipi not in ys.ONAY_TIPLERI:
        raise HTTPException(status_code=400, detail="Geçersiz onay tipi")
    tur = ys.tur_slug(body.ad)
    if await db.yasal_metinler.find_one({"tur": tur}):
        tur = f"{tur}_{uuid.uuid4().hex[:4]}"
    yol = ys.tur_slug(body.public_yol or body.ad).replace("_", "-")
    if await db.yasal_metinler.find_one({"public_yol": yol}):
        yol = f"{yol}-{uuid.uuid4().hex[:4]}"
    sira = (await db.yasal_metinler.count_documents({})) + 1
    m = {"id": str(uuid.uuid4()), "tur": tur, "ad": body.ad.strip(), "onay_tipi": body.onay_tipi,
         "zorunlu": body.zorunlu and body.onay_tipi != "yok", "public_yol": yol, "sira": sira, "aktif": True,
         "created_at": ys.now_iso()}
    await db.yasal_metinler.insert_one(dict(m))
    await db.yasal_metin_surumleri.insert_one({
        "id": str(uuid.uuid4()), "metin_id": m["id"], "tur": tur, "surum_no": 1, "durum": ys.TASLAK,
        "icerik_html": ys.YER_TUTUCU, "dosya": None, "degisiklik_ozeti": "İlk sürüm", "yururluk_tarihi": None,
        "created_at": ys.now_iso(), "updated_at": ys.now_iso()})
    return m


@router.patch("/admin/metinler/{metin_id}")
async def admin_metin_guncelle(metin_id: str, body: MetinGuncelle, current_user: dict = Depends(get_current_user)):
    _admin(current_user)
    m = await db.yasal_metinler.find_one({"id": metin_id, "aktif": True}, {"_id": 0})
    if not m:
        raise HTTPException(status_code=404, detail="Metin bulunamadı")
    deg = {k: v for k, v in body.model_dump().items() if v is not None}
    if "onay_tipi" in deg and deg["onay_tipi"] not in ys.ONAY_TIPLERI:
        raise HTTPException(status_code=400, detail="Geçersiz onay tipi")
    if (deg.get("onay_tipi") or m["onay_tipi"]) == "yok":
        deg["zorunlu"] = False
    if deg:
        await db.yasal_metinler.update_one({"id": metin_id}, {"$set": deg})
    if {"onay_tipi", "zorunlu"} & deg.keys():
        await _tum_bayraklar()
    return await db.yasal_metinler.find_one({"id": metin_id}, {"_id": 0})


@router.get("/admin/surumler/{surum_id}")
async def admin_surum(surum_id: str, current_user: dict = Depends(get_current_user)):
    _admin(current_user)
    s = await _surum(surum_id)
    return s | _surum_ozet(s)


@router.delete("/admin/metinler/{metin_id}")
async def admin_metin_kaldir(metin_id: str, current_user: dict = Depends(get_current_user)):
    """Eklenen (varsayılan olmayan) metin türünü kaldırır. Sürümler ve onay kayıtları silinmez."""
    _admin(current_user)
    m = await db.yasal_metinler.find_one({"id": metin_id, "aktif": True}, {"_id": 0})
    if not m:
        raise HTTPException(status_code=404, detail="Metin bulunamadı")
    if m["tur"] in {v["tur"] for v in ys.VARSAYILAN_METINLER}:
        raise HTTPException(status_code=400, detail="Varsayılan metin türleri kaldırılamaz")
    await db.yasal_metinler.update_one({"id": metin_id}, {"$set": {"aktif": False, "kaldirilma_tarihi": ys.now_iso()}})
    await _tum_bayraklar()
    return {"ok": True}


@router.post("/admin/metinler/{metin_id}/surumler")
async def admin_yeni_surum(metin_id: str, current_user: dict = Depends(get_current_user)):
    """Yeni taslak: yayındaki (yoksa son) sürümün içeriğinden kopyalanır. Metin başına tek taslak."""
    _admin(current_user)
    m = await db.yasal_metinler.find_one({"id": metin_id, "aktif": True}, {"_id": 0})
    if not m:
        raise HTTPException(status_code=404, detail="Metin bulunamadı")
    if await db.yasal_metin_surumleri.find_one({"metin_id": metin_id, "durum": ys.TASLAK}):
        raise HTTPException(status_code=409, detail="Bu metnin zaten bir taslağı var")
    son = await db.yasal_metin_surumleri.find_one({"metin_id": metin_id}, {"_id": 0}, sort=[("surum_no", -1)])
    kaynak = await ys.yayindaki(db, metin_id) or son
    s = {"id": str(uuid.uuid4()), "metin_id": metin_id, "tur": m["tur"], "surum_no": (son["surum_no"] if son else 0) + 1,
         "durum": ys.TASLAK, "icerik_html": (kaynak or {}).get("icerik_html") or ys.YER_TUTUCU, "dosya": None,
         "degisiklik_ozeti": "", "yururluk_tarihi": None, "created_at": ys.now_iso(), "updated_at": ys.now_iso()}
    await db.yasal_metin_surumleri.insert_one(dict(s))
    return s


@router.put("/admin/surumler/{surum_id}")
async def admin_surum_guncelle(surum_id: str, body: SurumIcerik, current_user: dict = Depends(get_current_user)):
    _admin(current_user)
    await _taslak(surum_id)
    deg = {"updated_at": ys.now_iso()}
    if body.icerik_html is not None:
        if len(body.icerik_html) > 2_000_000:
            raise HTTPException(status_code=413, detail="Metin çok uzun")
        deg["icerik_html"] = ys.temizle_html(body.icerik_html)
    if body.degisiklik_ozeti is not None:
        deg["degisiklik_ozeti"] = body.degisiklik_ozeti.strip()
    if body.yururluk_tarihi is not None:
        deg["yururluk_tarihi"] = body.yururluk_tarihi or None
    await db.yasal_metin_surumleri.update_one({"id": surum_id, "durum": ys.TASLAK}, {"$set": deg})
    return await _surum(surum_id)


@router.delete("/admin/surumler/{surum_id}")
async def admin_taslak_sil(surum_id: str, current_user: dict = Depends(get_current_user)):
    _admin(current_user)
    s = await _taslak(surum_id)
    await db.yasal_metin_surumleri.delete_one({"id": surum_id, "durum": ys.TASLAK})
    if s.get("dosya"):
        (YASAL_DIR / Path(s["dosya"]["path"]).name).unlink(missing_ok=True)
    return {"ok": True}


def _docx_html(veri: bytes) -> str:
    from html import escape
    from docx import Document
    doc = Document(io.BytesIO(veri))
    parca = []
    for p in doc.paragraphs:
        t = p.text.strip()
        if not t:
            continue
        stil = (p.style.name or "").lower() if p.style is not None else ""
        etiket = "h2" if stil.startswith("heading 1") or stil == "title" else "h3" if stil.startswith("heading") else "p"
        parca.append(f"<{etiket}>{escape(t)}</{etiket}>")
    return "".join(parca)


@router.post("/admin/surumler/{surum_id}/dosya")
async def admin_dosya_yukle(surum_id: str, dosya: UploadFile = File(...), current_user: dict = Depends(get_current_user)):
    """Taslağa PDF/DOCX ekle. DOCX'in paragrafları düzenlenebilir içerik olarak da aktarılır."""
    _admin(current_user)
    s = await _taslak(surum_id)
    uzanti = Path(dosya.filename or "").suffix.lower()
    if uzanti not in DOSYA_TIPLERI:
        raise HTTPException(status_code=400, detail="Yalnızca PDF veya DOCX yüklenebilir")
    veri = await dosya.read(MAX_DOSYA + 1)
    if len(veri) > MAX_DOSYA:
        raise HTTPException(status_code=413, detail="Dosya 10 MB'den büyük olamaz")
    if uzanti == ".pdf" and not veri.startswith(b"%PDF"):
        raise HTTPException(status_code=400, detail="Geçersiz PDF dosyası")
    if uzanti == ".docx" and not veri.startswith(b"PK"):
        raise HTTPException(status_code=400, detail="Geçersiz DOCX dosyası")
    deg = {"updated_at": ys.now_iso()}
    if uzanti == ".docx":
        try:
            html = _docx_html(veri)
        except Exception:
            raise HTTPException(status_code=400, detail="DOCX dosyası okunamadı")
        if html:
            deg["icerik_html"] = ys.temizle_html(html)
    YASAL_DIR.mkdir(parents=True, exist_ok=True)
    ad = f"{uuid.uuid4().hex}{uzanti}"
    (YASAL_DIR / ad).write_bytes(veri)
    if s.get("dosya"):
        (YASAL_DIR / Path(s["dosya"]["path"]).name).unlink(missing_ok=True)
    gosterim = os.path.basename(dosya.filename or f"metin{uzanti}")[:150]
    deg["dosya"] = {"ad": gosterim, "path": f"yasal/{ad}", "tip": DOSYA_TIPLERI[uzanti], "boyut": len(veri)}
    await db.yasal_metin_surumleri.update_one({"id": surum_id}, {"$set": deg})
    return await _surum(surum_id)


@router.delete("/admin/surumler/{surum_id}/dosya")
async def admin_dosya_sil(surum_id: str, current_user: dict = Depends(get_current_user)):
    _admin(current_user)
    s = await _taslak(surum_id)
    if s.get("dosya"):
        (YASAL_DIR / Path(s["dosya"]["path"]).name).unlink(missing_ok=True)
    await db.yasal_metin_surumleri.update_one({"id": surum_id}, {"$set": {"dosya": None, "updated_at": ys.now_iso()}})
    return {"ok": True}


@router.get("/admin/surumler/{surum_id}/dosya")
async def admin_dosya_indir(surum_id: str, current_user: dict = Depends(get_current_user)):
    _admin(current_user)
    s = await _surum(surum_id)
    if not s.get("dosya"):
        raise HTTPException(status_code=404, detail="Dosya bulunamadı")
    return _dosya_yaniti(s)


@router.post("/admin/surumler/{surum_id}/yayinla")
async def admin_yayinla(surum_id: str, current_user: dict = Depends(get_current_user)):
    _admin(current_user)
    s = await _taslak(surum_id)
    if not (s.get("icerik_html") or "").strip() and not s.get("dosya"):
        raise HTTPException(status_code=400, detail="Boş metin yayımlanamaz")
    if s["surum_no"] > 1 and not (s.get("degisiklik_ozeti") or "").strip():
        raise HTTPException(status_code=400, detail="Yeni sürüm için değişiklik özeti zorunludur")
    simdi = ys.now_iso()
    await db.yasal_metin_surumleri.update_many(
        {"metin_id": s["metin_id"], "durum": ys.YAYINDA}, {"$set": {"durum": ys.ARSIV, "arsiv_tarihi": simdi}})
    await db.yasal_metin_surumleri.update_one({"id": surum_id}, {"$set": {
        "durum": ys.YAYINDA, "yayin_tarihi": simdi, "yayinlayan_id": current_user["id"],
        "yururluk_tarihi": s.get("yururluk_tarihi") or simdi[:10]}})
    await db.denetim_kayitlari.insert_one({
        "id": str(uuid.uuid4()), "tip": "yasal_metin_yayinlandi", "tarih": simdi, "actor_id": current_user["id"],
        "actor_username": current_user.get("username"), "metin_id": s["metin_id"], "surum_no": s["surum_no"]})
    await _tum_bayraklar()
    return await _surum(surum_id)


# ─────────────────────────────────────────────────── rapor

def _kullanici_ozet(u: dict) -> dict:
    ad = " ".join(x for x in (u.get("ad"), u.get("soyad")) if x) or u.get("username")
    return {"id": u["id"], "ad": ad, "email": u.get("email"), "firma_adi": u.get("firma_adi"),
            "hesap_durumu": u.get("hesap_durumu") or "aktif"}


@router.get("/admin/rapor")
async def admin_rapor(metin_id: str, surum_id: Optional[str] = None, firma: Optional[str] = None,
                      current_user: dict = Depends(get_current_user)):
    """Seçili metin/sürüm için onaylayan ve onaylamayan kullanıcılar."""
    _admin(current_user)
    m = await db.yasal_metinler.find_one({"id": metin_id}, {"_id": 0})
    if not m:
        raise HTTPException(status_code=404, detail="Metin bulunamadı")
    s = await _surum(surum_id) if surum_id else await ys.yayindaki(db, metin_id)
    if not s or s["metin_id"] != metin_id:
        raise HTTPException(status_code=404, detail="Sürüm bulunamadı")
    islem = "okundu" if m["onay_tipi"] == "okundu" else "onay"
    uflt = {"hesap_durumu": {"$ne": "silindi"}, "approval_status": {"$nin": ["pending", "rejected"]}}
    if firma:
        uflt["firma_adi"] = firma
    # Her kullanıcının bu metindeki son kaydı
    son = {}
    async for c in db.user_consents.find({"metin_id": metin_id}, {"_id": 0}).sort("tarih", 1):
        son[c["user_id"]] = c
    onaylayan, onaylamayan = [], []
    async for u in db.users.find(uflt, {"_id": 0, "id": 1, "ad": 1, "soyad": 1, "username": 1, "email": 1,
                                        "firma_adi": 1, "hesap_durumu": 1}).sort("firma_adi", 1):
        c = son.get(u["id"])
        satir = _kullanici_ozet(u)
        if islem == "okundu":
            kayit = await db.user_consents.find_one({"user_id": u["id"], "surum_id": s["id"], "islem": "okundu"},
                                                    {"_id": 0})
        else:
            kayit = c if c and c["islem"] == "onay" and c["surum_id"] == s["id"] else None
        if kayit:
            onaylayan.append(satir | {"tarih": kayit["tarih"], "tarih_tr": ys.tr_saat(kayit["tarih"]), "ip": kayit.get("ip"),
                                      "kanal": kayit.get("kanal")})
        else:
            onaylamayan.append(satir | {"son_islem": c["islem"] if c else None, "son_surum_no": c["surum_no"] if c else None})
    firmalar = sorted(x for x in await db.users.distinct("firma_adi", {"hesap_durumu": {"$ne": "silindi"}}) if x)
    return {"metin": m, "surum": _surum_ozet(s), "onaylayan": onaylayan, "onaylamayan": onaylamayan, "firmalar": firmalar}


async def _kayitlar(user_id: Optional[str], firma: Optional[str]) -> tuple[str, list, dict]:
    if user_id:
        u = await db.users.find_one({"id": user_id}, {"_id": 0})
        if not u:
            raise HTTPException(status_code=404, detail="Kullanıcı bulunamadı")
        kullanicilar = {u["id"]: _kullanici_ozet(u)}
        baslik = f"{kullanicilar[u['id']]['ad']} ({u.get('firma_adi') or '-'})"
        flt = {"user_id": user_id}
    elif firma:
        kullanicilar = {u["id"]: _kullanici_ozet(u) async for u in db.users.find({"firma_adi": firma}, {"_id": 0})}
        baslik = f"Firma: {firma}"
        flt = {"$or": [{"firma_adi": firma}, {"user_id": {"$in": list(kullanicilar)}}]}
    else:
        raise HTTPException(status_code=400, detail="Kullanıcı ya da firma seçin")
    kayitlar = [c async for c in db.user_consents.find(flt, {"_id": 0}).sort([("user_id", 1), ("tarih", 1)])]
    return baslik, kayitlar, kullanicilar


@router.get("/admin/kullanici/{user_id}")
async def admin_kullanici_onaylari(user_id: str, current_user: dict = Depends(get_current_user)):
    _admin(current_user)
    _, kayitlar, _ = await _kayitlar(user_id, None)
    return [c | {"tarih_tr": ys.tr_saat(c["tarih"])} for c in reversed(kayitlar)]


ISLEM_ADI = {"onay": "Onay", "okundu": "Okundu", "geri_cekme": "Geri çekme"}
KANAL_ADI = {"kayit": "Kayıt formu", "yeniden_onay": "Yeniden onay", "profil": "Profil"}


@router.get("/admin/disari-aktar")
async def admin_disari_aktar(bicim: str = Query("pdf", pattern="^(pdf|xlsx)$"), user_id: Optional[str] = None,
                             firma: Optional[str] = None, current_user: dict = Depends(get_current_user)):
    _admin(current_user)
    baslik, kayitlar, kullanicilar = await _kayitlar(user_id, firma)
    satirlar = []
    for c in kayitlar:
        u = kullanicilar.get(c["user_id"]) or {"ad": c["user_id"][:8], "email": ""}
        satirlar.append([u["ad"], u.get("email") or "", c.get("firma_adi") or "", c.get("metin_adi") or c["tur"],
                         f"v{c['surum_no']}", ISLEM_ADI.get(c["islem"], c["islem"]), c["tarih"], ys.tr_saat(c["tarih"]),
                         c.get("ip") or "", KANAL_ADI.get(c.get("kanal"), c.get("kanal") or ""), c.get("user_agent") or ""])
    dosya_adi = f"kvkk-onaylari-{ys.now_iso()[:10]}"
    if bicim == "xlsx":
        return _xlsx(baslik, satirlar, dosya_adi)
    return _pdf(baslik, satirlar, dosya_adi)


SUTUNLAR = ["Kullanıcı", "E-posta", "Firma", "Metin", "Sürüm", "İşlem", "Tarih (UTC)", "Tarih (TSİ)", "IP", "Kanal",
            "Cihaz / tarayıcı"]


def _xlsx(baslik: str, satirlar: list, ad: str):
    from openpyxl import Workbook
    from openpyxl.styles import Font
    wb = Workbook()
    ws = wb.active
    ws.title = "KVKK Onayları"
    ws.append([f"KVKK onay kayıtları — {baslik}"])
    ws["A1"].font = Font(bold=True, size=13)
    ws.append([f"Oluşturulma: {ys.tr_saat(ys.now_iso())}"])
    ws.append([])
    ws.append(SUTUNLAR)
    for h in ws[4]:
        h.font = Font(bold=True)
    for r in satirlar:
        ws.append(r)
    for i, gen in enumerate([24, 30, 22, 26, 8, 12, 30, 22, 16, 14, 50], start=1):
        ws.column_dimensions[chr(64 + i)].width = gen
    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    return StreamingResponse(buf, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                             headers={"Content-Disposition": f'attachment; filename="{ad}.xlsx"'})


def _pdf(baslik: str, satirlar: list, ad: str):
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4, landscape
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.lib.units import mm
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont
    from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
    from xml.sax.saxutils import escape

    font = "Helvetica"
    if FONT_YOLU.exists():
        if "KvkkSans" not in pdfmetrics.getRegisteredFontNames():
            pdfmetrics.registerFont(TTFont("KvkkSans", str(FONT_YOLU)))
        font = "KvkkSans"
    baslik_st = ParagraphStyle("b", fontName=font, fontSize=13, leading=16)
    kucuk = ParagraphStyle("k", fontName=font, fontSize=7, leading=9)
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=landscape(A4), leftMargin=10 * mm, rightMargin=10 * mm,
                            topMargin=10 * mm, bottomMargin=10 * mm, title="KVKK onay kayıtları")
    sutun = [0, 1, 2, 3, 4, 5, 7, 6, 8, 9]  # cihaz bilgisi PDF'te yer kaplamasın diye yalnızca Excel'de
    veri = [[Paragraph(escape(SUTUNLAR[i]), kucuk) for i in sutun]]
    for r in satirlar:
        veri.append([Paragraph(escape(str(r[i])), kucuk) for i in sutun])
    if len(veri) == 1:
        veri.append([Paragraph("Kayıt yok", kucuk)] + [""] * (len(sutun) - 1))
    gen = [34, 48, 34, 38, 12, 18, 32, 40, 24, 22]
    t = Table(veri, colWidths=[g * mm for g in gen], repeatRows=1)
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#E2E8F0")),
        ("GRID", (0, 0), (-1, -1), 0.25, colors.HexColor("#94A3B8")),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
    ]))
    doc.build([Paragraph(escape(f"KVKK onay kayıtları — {baslik}"), baslik_st),
               Paragraph(escape(f"Oluşturulma: {ys.tr_saat(ys.now_iso())} · Kayıt sayısı: {len(satirlar)}"), kucuk),
               Spacer(1, 4 * mm), t])
    buf.seek(0)
    return StreamingResponse(buf, media_type="application/pdf",
                             headers={"Content-Disposition": f'attachment; filename="{ad}.pdf"'})
