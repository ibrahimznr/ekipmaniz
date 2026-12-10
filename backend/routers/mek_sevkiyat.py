"""
Mekanik Tesisat FAZ 4 — Sevkiyat, Numune ve Laboratuvar router'ı.

Endpointler (prefix: /api/mek):
  Sevkiyat:
    POST   /sevkiyatlar/validate               — kayıttan önce marka onay/belge uyarısı
    POST   /sevkiyatlar                        — yeni sevkiyat (belge_kontrolu otomatik hesaplanır)
    GET    /sevkiyatlar                        — liste (proje_id, onay_kalemi_id, kabul_durumu filtreleri)
    GET    /sevkiyatlar/{id}                   — detay
    PUT    /sevkiyatlar/{id}                   — güncelle
    DELETE /sevkiyatlar/{id}                   — soft-delete
    POST   /sevkiyatlar/{id}/foto              — fotoğraf yükle (irsaliye/etiket)
    GET    /sevkiyatlar/{id}/foto/{fid}        — fotoğraf indir

  Numune:
    POST   /numuneler                          — yeni numune
    GET    /numuneler                          — liste (sevkiyat_id veya proje_id)
    GET    /numuneler/{id}                     — detay
    PUT    /numuneler/{id}                     — güncelle
    DELETE /numuneler/{id}                     — soft-delete
    POST   /numuneler/{id}/rapor               — laboratuvar rapor PDF'i yükle
    GET    /numuneler/{id}/rapor               — rapor PDF indir
    GET    /numuneler/{id}/tutanak             — Numune Alma Tutanağı PDF (reportlab ile üretilir)
    POST   /numuneler/{id}/red-ncr             — sonuc=UygunDegil ise sevkiyatı "Red" yap + NCR aç
"""
import io
import os
import uuid
from datetime import datetime, timezone, date
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, UploadFile, File, Form
from fastapi.responses import Response, StreamingResponse
from motor.motor_asyncio import AsyncIOMotorClient
from pydantic import BaseModel

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas as pdfcanvas
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont

from models.mek_sevkiyat import MekSevkiyat, MekNumune, SevkiyatFoto, SahitNumune
from routers.auth import get_current_user
from services.permissions import require_permission, assert_same_firma
from services.object_storage import build_upload_path, get_object, put_object

MONGO_URL = os.environ["MONGO_URL"]
DB_NAME = os.environ["DB_NAME"]
client = AsyncIOMotorClient(MONGO_URL)
db = client[DB_NAME]

router = APIRouter(prefix="/api/mek", tags=["mek-sevkiyat"])


# --- yardımcılar ---
def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _firma_scope(user: dict) -> Optional[str]:
    from services.permissions import firma_scope
    return firma_scope(user)


async def _project_firma(proje_id: str) -> Optional[str]:
    proje = await db.projeler.find_one({"id": proje_id}, {"_id": 0, "firma_adi": 1})
    return (proje or {}).get("firma_adi")


def _parse_date(s: Optional[str]) -> Optional[date]:
    if not s:
        return None
    try:
        return datetime.fromisoformat(s.split("T")[0]).date()
    except Exception:
        try:
            return datetime.strptime(s[:10], "%Y-%m-%d").date()
        except Exception:
            return None


async def _belge_kontrolu(onay_kalemi_id: str, marka_sira: int, teslim_tarihi: str,
                         scope_firma: Optional[str]) -> dict:
    """Teslim tarihinde marka onaylı mı ve belgesi geçerli mi?
    Döndürür: {status, marka, firma_unvani, kalan_gun, aciklama}
    status: OnaysizMarka | Dolmus | YokBilinmiyor | Gecerli
    """
    flt = {"id": onay_kalemi_id, "is_deleted": {"$ne": True}}
    if scope_firma:
        flt["firma_adi"] = scope_firma
    kalem = await db.mek_onay_kalemleri.find_one(flt)
    if not kalem:
        return {"status": "OnaysizMarka", "marka": None, "firma_unvani": None,
                "kalan_gun": None, "aciklama": "Onay kalemi bulunamadı veya başka firmaya ait"}
    marka = None
    for m in (kalem.get("markalar") or []):
        if int(m.get("sira") or 0) == int(marka_sira):
            marka = m
            break
    if not marka:
        return {"status": "OnaysizMarka", "marka": None, "firma_unvani": None,
                "kalan_gun": None, "aciklama": "Seçilen marka sırası onay kaleminde bulunamadı"}
    if (marka.get("durum") or "Önerildi") != "Onaylandı":
        return {"status": "OnaysizMarka", "marka": marka.get("marka"),
                "firma_unvani": marka.get("firma_unvani"), "kalan_gun": None,
                "aciklama": f"Marka durumu: {marka.get('durum') or 'Önerildi'} (Onaylandı değil)"}
    # Belge tarihi
    teslim = _parse_date(teslim_tarihi) or date.today()
    gec_s = marka.get("belge_gecerlilik_tarihi")
    gec = _parse_date(gec_s) if gec_s else None
    if not gec:
        return {"status": "YokBilinmiyor", "marka": marka.get("marka"),
                "firma_unvani": marka.get("firma_unvani"), "kalan_gun": None,
                "aciklama": "TSE belge geçerlilik tarihi girilmemiş"}
    kalan = (gec - teslim).days
    if kalan < 0:
        return {"status": "Dolmus", "marka": marka.get("marka"),
                "firma_unvani": marka.get("firma_unvani"), "kalan_gun": kalan,
                "aciklama": f"Belge teslim tarihinde {abs(kalan)} gün önce geçersizleşmişti"}
    return {"status": "Gecerli", "marka": marka.get("marka"),
            "firma_unvani": marka.get("firma_unvani"), "kalan_gun": kalan,
            "aciklama": f"Belge teslimde geçerli, {kalan} gün kalmıştı"}


# ============== Validate (pre-kayıt kontrol) ==============
class ValidateReq(BaseModel):
    onay_kalemi_id: str
    marka_sira: int
    teslim_tarihi: Optional[str] = None  # YYYY-MM-DD


@router.post("/sevkiyatlar/validate")
async def validate_sevkiyat(payload: ValidateReq, user: dict = Depends(get_current_user)):
    require_permission(user, "mek_sevkiyat_create")
    scope = _firma_scope(user)
    r = await _belge_kontrolu(payload.onay_kalemi_id, payload.marka_sira,
                              payload.teslim_tarihi or date.today().isoformat(), scope)
    uyarilar = []
    if r["status"] == "OnaysizMarka":
        uyarilar.append({"tip": "red", "mesaj": f"ONAYSIZ MARKA: {r['aciklama']}. Sevkiyat kaydedilmemeli."})
    elif r["status"] == "Dolmus":
        uyarilar.append({"tip": "red", "mesaj": f"BELGE SÜRESİ DOLMUŞ: {r['aciklama']}. Kabul riskli."})
    elif r["status"] == "YokBilinmiyor":
        uyarilar.append({"tip": "sari", "mesaj": "TSE belge geçerlilik tarihi girilmemiş; belge kontrolü yapılamıyor."})
    return {"ok": True, "belge_durumu": r, "uyarilar": uyarilar}


# ============== Sevkiyat CRUD ==============
class SevkiyatCreate(BaseModel):
    proje_id: str
    tarih: str
    irsaliye_no: str
    onay_kalemi_id: str
    marka_sira: int
    miktar: float
    birim: str = "adet"
    parti_lot_no: Optional[str] = None
    teslim_alan: Optional[str] = None
    kabul_durumu: str = "Kabul"
    aciklama: Optional[str] = None


@router.post("/sevkiyatlar")
async def create_sevkiyat(payload: SevkiyatCreate, user: dict = Depends(get_current_user)):
    require_permission(user, "mek_sevkiyat_create")
    firma = await _project_firma(payload.proje_id)
    assert_same_firma(user, firma)
    if payload.kabul_durumu not in {"Kabul", "Sartli", "Red"}:
        raise HTTPException(400, "Geçersiz kabul durumu")
    kontrol = await _belge_kontrolu(payload.onay_kalemi_id, payload.marka_sira,
                                    payload.tarih, firma if user.get("role") != "admin" else None)
    doc = MekSevkiyat(
        id=str(uuid.uuid4()),
        proje_id=payload.proje_id,
        tarih=payload.tarih,
        irsaliye_no=payload.irsaliye_no,
        onay_kalemi_id=payload.onay_kalemi_id,
        marka_sira=payload.marka_sira,
        marka=kontrol.get("marka"),
        firma_unvani=kontrol.get("firma_unvani"),
        miktar=payload.miktar,
        birim=payload.birim,
        parti_lot_no=payload.parti_lot_no,
        belge_kontrolu=kontrol["status"],
        kabul_durumu=payload.kabul_durumu,
        teslim_alan=payload.teslim_alan,
        aciklama=payload.aciklama,
        firma_adi=firma,
        created_by=user.get("email"),
    ).model_dump()
    await db.mek_sevkiyatlar.insert_one(doc)
    return {"ok": True, "id": doc["id"], "belge_kontrolu": kontrol}


@router.get("/sevkiyatlar")
async def list_sevkiyatlar(
    proje_id: Optional[str] = None,
    onay_kalemi_id: Optional[str] = None,
    kabul_durumu: Optional[str] = None,
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_sevkiyat_view")
    flt = {"is_deleted": {"$ne": True}}
    if proje_id: flt["proje_id"] = proje_id
    if onay_kalemi_id: flt["onay_kalemi_id"] = onay_kalemi_id
    if kabul_durumu: flt["kabul_durumu"] = kabul_durumu
    scope = _firma_scope(user)
    if scope:
        flt["firma_adi"] = scope
    items = await db.mek_sevkiyatlar.find(flt, {"_id": 0}).sort("tarih", -1).to_list(2000)
    return items


@router.get("/sevkiyatlar/{sid}")
async def get_sevkiyat(sid: str, user: dict = Depends(get_current_user)):
    require_permission(user, "mek_sevkiyat_view")
    flt = {"id": sid, "is_deleted": {"$ne": True}}
    scope = _firma_scope(user)
    if scope:
        flt["firma_adi"] = scope
    doc = await db.mek_sevkiyatlar.find_one(flt, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Sevkiyat bulunamadı")
    return doc


class SevkiyatUpdate(BaseModel):
    tarih: Optional[str] = None
    irsaliye_no: Optional[str] = None
    miktar: Optional[float] = None
    birim: Optional[str] = None
    parti_lot_no: Optional[str] = None
    teslim_alan: Optional[str] = None
    kabul_durumu: Optional[str] = None
    aciklama: Optional[str] = None


@router.put("/sevkiyatlar/{sid}")
async def update_sevkiyat(sid: str, payload: SevkiyatUpdate, user: dict = Depends(get_current_user)):
    require_permission(user, "mek_sevkiyat_create")
    flt = {"id": sid, "is_deleted": {"$ne": True}}
    scope = _firma_scope(user)
    if scope:
        flt["firma_adi"] = scope
    cur = await db.mek_sevkiyatlar.find_one(flt)
    if not cur:
        raise HTTPException(404, "Sevkiyat bulunamadı")
    set_doc = {k: v for k, v in payload.model_dump(exclude_none=True).items()}
    if "kabul_durumu" in set_doc and set_doc["kabul_durumu"] not in {"Kabul", "Sartli", "Red"}:
        raise HTTPException(400, "Geçersiz kabul durumu")
    # Tarih değişirse belge_kontrolu'nu yeniden hesapla
    if "tarih" in set_doc and cur.get("onay_kalemi_id"):
        kontrol = await _belge_kontrolu(cur["onay_kalemi_id"], cur["marka_sira"],
                                        set_doc["tarih"], cur.get("firma_adi"))
        set_doc["belge_kontrolu"] = kontrol["status"]
    set_doc["updated_at"] = _now_iso()
    await db.mek_sevkiyatlar.update_one({"id": sid}, {"$set": set_doc})
    return {"ok": True}


@router.delete("/sevkiyatlar/{sid}")
async def delete_sevkiyat(sid: str, user: dict = Depends(get_current_user)):
    require_permission(user, "mek_sevkiyat_create")
    flt = {"id": sid, "is_deleted": {"$ne": True}}
    scope = _firma_scope(user)
    if scope:
        flt["firma_adi"] = scope
    r = await db.mek_sevkiyatlar.update_one(flt, {"$set": {"is_deleted": True, "updated_at": _now_iso()}})
    if r.matched_count == 0:
        raise HTTPException(404, "Sevkiyat bulunamadı")
    return {"ok": True}


# ============== Sevkiyat fotoğraf ==============
@router.post("/sevkiyatlar/{sid}/foto")
async def upload_foto(
    sid: str,
    tur: str = Form("diger"),
    file: UploadFile = File(...),
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_sevkiyat_create")
    flt = {"id": sid, "is_deleted": {"$ne": True}}
    scope = _firma_scope(user)
    if scope:
        flt["firma_adi"] = scope
    doc = await db.mek_sevkiyatlar.find_one(flt)
    if not doc:
        raise HTTPException(404, "Sevkiyat bulunamadı")
    content = await file.read()
    if len(content) > 20 * 1024 * 1024:
        raise HTTPException(413, "Fotoğraf 20 MB'dan büyük olamaz")
    ext = (file.filename or "foto.jpg").rsplit(".", 1)[-1].lower()
    if ext not in {"jpg", "jpeg", "png", "webp"}:
        raise HTTPException(400, "JPG/PNG/WEBP kabul edilir")
    file_id = str(uuid.uuid4())
    path = build_upload_path(f"{file_id}.{ext}")
    mime = f"image/{ 'jpeg' if ext == 'jpg' else ext }"
    put = put_object(path, content, mime)
    if not put:
        raise HTTPException(500, "Yükleme başarısız")
    stored = put.get("path") or path
    foto = SevkiyatFoto(file_id=file_id, storage_path=stored,
                        dosya_adi=file.filename, tur=tur).model_dump()
    await db.mek_sevkiyatlar.update_one(
        {"id": sid},
        {"$push": {"fotolar": foto}, "$set": {"updated_at": _now_iso()}},
    )
    return {"ok": True, "foto": foto}


@router.get("/sevkiyatlar/{sid}/foto/{fid}")
async def get_foto(sid: str, fid: str, user: dict = Depends(get_current_user)):
    require_permission(user, "mek_sevkiyat_view")
    flt = {"id": sid, "is_deleted": {"$ne": True}}
    scope = _firma_scope(user)
    if scope:
        flt["firma_adi"] = scope
    doc = await db.mek_sevkiyatlar.find_one(flt, {"_id": 0, "fotolar": 1})
    if not doc:
        raise HTTPException(404, "Sevkiyat bulunamadı")
    foto = next((f for f in (doc.get("fotolar") or []) if f.get("file_id") == fid), None)
    if not foto:
        raise HTTPException(404, "Fotoğraf bulunamadı")
    if str(foto["storage_path"]).startswith("gridfs:"):   # metraj saha girişinden yüklenen irsaliye fotoğrafı
        from services.metraj_saha import foto_oku
        icerik, mime = await foto_oku(foto["storage_path"])
        if icerik is None:
            raise HTTPException(404, "Dosya bulunamadı")
        return Response(content=icerik, media_type=mime)
    got = get_object(foto["storage_path"])
    if not got:
        raise HTTPException(404, "Dosya storage'da bulunamadı")
    return Response(content=got[0], media_type=got[1] or "image/jpeg")


# ============== Numune CRUD ==============
class NumuneCreate(BaseModel):
    sevkiyat_id: str
    numune_tarihi: str
    alinan_miktar: Optional[float] = None
    alinan_birim: Optional[str] = None
    muhur_no: Optional[str] = None
    sahit_var: bool = False
    sahit_saklama: Optional[str] = None
    laboratuvar_adi: Optional[str] = None
    gonderim_tarihi: Optional[str] = None
    istenen_deneyler: List[str] = []


@router.post("/numuneler")
async def create_numune(payload: NumuneCreate, user: dict = Depends(get_current_user)):
    require_permission(user, "mek_sevkiyat_create")
    sev = await db.mek_sevkiyatlar.find_one({"id": payload.sevkiyat_id, "is_deleted": {"$ne": True}})
    if not sev:
        raise HTTPException(404, "Sevkiyat bulunamadı")
    assert_same_firma(user, sev.get("firma_adi"))
    doc = MekNumune(
        id=str(uuid.uuid4()),
        proje_id=sev["proje_id"],
        sevkiyat_id=payload.sevkiyat_id,
        numune_tarihi=payload.numune_tarihi,
        alinan_miktar=payload.alinan_miktar,
        alinan_birim=payload.alinan_birim,
        muhur_no=payload.muhur_no,
        sahit_numune=SahitNumune(var=payload.sahit_var, saklama_yeri=payload.sahit_saklama),
        laboratuvar_adi=payload.laboratuvar_adi,
        gonderim_tarihi=payload.gonderim_tarihi,
        istenen_deneyler=payload.istenen_deneyler,
        firma_adi=sev.get("firma_adi"),
        created_by=user.get("email"),
    ).model_dump()
    await db.mek_numuneler.insert_one(doc)
    return {"ok": True, "id": doc["id"]}


@router.get("/numuneler")
async def list_numuneler(
    sevkiyat_id: Optional[str] = None,
    proje_id: Optional[str] = None,
    sonuc: Optional[str] = None,
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_sevkiyat_view")
    flt = {"is_deleted": {"$ne": True}}
    if sevkiyat_id: flt["sevkiyat_id"] = sevkiyat_id
    if proje_id: flt["proje_id"] = proje_id
    if sonuc: flt["sonuc"] = sonuc
    scope = _firma_scope(user)
    if scope:
        flt["firma_adi"] = scope
    items = await db.mek_numuneler.find(flt, {"_id": 0}).sort("numune_tarihi", -1).to_list(2000)
    return items


@router.get("/numuneler/{nid}")
async def get_numune(nid: str, user: dict = Depends(get_current_user)):
    require_permission(user, "mek_sevkiyat_view")
    flt = {"id": nid, "is_deleted": {"$ne": True}}
    scope = _firma_scope(user)
    if scope:
        flt["firma_adi"] = scope
    doc = await db.mek_numuneler.find_one(flt, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Numune bulunamadı")
    return doc


class NumuneUpdate(BaseModel):
    numune_tarihi: Optional[str] = None
    alinan_miktar: Optional[float] = None
    alinan_birim: Optional[str] = None
    muhur_no: Optional[str] = None
    sahit_var: Optional[bool] = None
    sahit_saklama: Optional[str] = None
    laboratuvar_adi: Optional[str] = None
    gonderim_tarihi: Optional[str] = None
    istenen_deneyler: Optional[List[str]] = None
    rapor_no: Optional[str] = None
    rapor_tarihi: Optional[str] = None
    sonuc: Optional[str] = None


@router.put("/numuneler/{nid}")
async def update_numune(nid: str, payload: NumuneUpdate, user: dict = Depends(get_current_user)):
    require_permission(user, "mek_sevkiyat_create")
    flt = {"id": nid, "is_deleted": {"$ne": True}}
    scope = _firma_scope(user)
    if scope:
        flt["firma_adi"] = scope
    cur = await db.mek_numuneler.find_one(flt)
    if not cur:
        raise HTTPException(404, "Numune bulunamadı")
    data = payload.model_dump(exclude_none=True)
    set_doc = {}
    if "sonuc" in data:
        if data["sonuc"] not in {"Uygun", "UygunDegil", "Bekleniyor"}:
            raise HTTPException(400, "Geçersiz sonuc")
        set_doc["sonuc"] = data.pop("sonuc")
    if "sahit_var" in data or "sahit_saklama" in data:
        sahit = cur.get("sahit_numune") or {"var": False, "saklama_yeri": None}
        if "sahit_var" in data:
            sahit["var"] = data.pop("sahit_var")
        if "sahit_saklama" in data:
            sahit["saklama_yeri"] = data.pop("sahit_saklama")
        set_doc["sahit_numune"] = sahit
    set_doc.update(data)
    set_doc["updated_at"] = _now_iso()
    await db.mek_numuneler.update_one({"id": nid}, {"$set": set_doc})
    return {"ok": True}


@router.delete("/numuneler/{nid}")
async def delete_numune(nid: str, user: dict = Depends(get_current_user)):
    require_permission(user, "mek_sevkiyat_create")
    flt = {"id": nid, "is_deleted": {"$ne": True}}
    scope = _firma_scope(user)
    if scope:
        flt["firma_adi"] = scope
    r = await db.mek_numuneler.update_one(flt, {"$set": {"is_deleted": True, "updated_at": _now_iso()}})
    if r.matched_count == 0:
        raise HTTPException(404, "Numune bulunamadı")
    return {"ok": True}


# ============== Numune rapor PDF ==============
@router.post("/numuneler/{nid}/rapor")
async def upload_rapor(nid: str, file: UploadFile = File(...),
                       user: dict = Depends(get_current_user)):
    require_permission(user, "mek_sevkiyat_create")
    flt = {"id": nid, "is_deleted": {"$ne": True}}
    scope = _firma_scope(user)
    if scope:
        flt["firma_adi"] = scope
    doc = await db.mek_numuneler.find_one(flt)
    if not doc:
        raise HTTPException(404, "Numune bulunamadı")
    content = await file.read()
    if len(content) > 30 * 1024 * 1024:
        raise HTTPException(413, "Rapor 30 MB'dan büyük olamaz")
    ext = (file.filename or "rapor.pdf").rsplit(".", 1)[-1].lower()
    if ext not in {"pdf"}:
        raise HTTPException(400, "Sadece PDF kabul edilir")
    file_id = str(uuid.uuid4())
    path = build_upload_path(f"{file_id}.pdf")
    put = put_object(path, content, "application/pdf")
    if not put:
        raise HTTPException(500, "Yükleme başarısız")
    stored = put.get("path") or path
    await db.mek_numuneler.update_one(
        {"id": nid},
        {"$set": {"rapor_pdf_storage_path": stored, "rapor_pdf_adi": file.filename,
                  "updated_at": _now_iso()}},
    )
    return {"ok": True, "storage_path": stored, "dosya_adi": file.filename}


@router.get("/numuneler/{nid}/rapor")
async def get_rapor(nid: str, user: dict = Depends(get_current_user)):
    require_permission(user, "mek_sevkiyat_view")
    flt = {"id": nid, "is_deleted": {"$ne": True}}
    scope = _firma_scope(user)
    if scope:
        flt["firma_adi"] = scope
    doc = await db.mek_numuneler.find_one(flt, {"_id": 0, "rapor_pdf_storage_path": 1, "rapor_pdf_adi": 1})
    if not doc or not doc.get("rapor_pdf_storage_path"):
        raise HTTPException(404, "Rapor PDF yüklenmemiş")
    got = get_object(doc["rapor_pdf_storage_path"])
    if not got:
        raise HTTPException(404, "Dosya storage'da bulunamadı")
    return Response(content=got, media_type="application/pdf",
                    headers={"Content-Disposition": f'inline; filename="{doc.get("rapor_pdf_adi") or "rapor.pdf"}"'})


# ============== Numune Alma Tutanağı PDF üretimi ==============
_FONT_REGISTERED = False


def _register_turkish_font():
    """Türkçe karakter desteği için LiberationSans'ı kaydeder (varsa)."""
    global _FONT_REGISTERED
    if _FONT_REGISTERED:
        return "LiberationSans"
    candidates = [
        "/app/frontend/public/fonts/LiberationSans.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    ]
    for p in candidates:
        if os.path.exists(p):
            try:
                pdfmetrics.registerFont(TTFont("LiberationSans", p))
                _FONT_REGISTERED = True
                return "LiberationSans"
            except Exception:
                pass
    return "Helvetica"


@router.get("/numuneler/{nid}/tutanak")
async def tutanak_pdf(nid: str, user: dict = Depends(get_current_user)):
    require_permission(user, "mek_sevkiyat_view")
    flt = {"id": nid, "is_deleted": {"$ne": True}}
    scope = _firma_scope(user)
    if scope:
        flt["firma_adi"] = scope
    numune = await db.mek_numuneler.find_one(flt, {"_id": 0})
    if not numune:
        raise HTTPException(404, "Numune bulunamadı")
    sev = await db.mek_sevkiyatlar.find_one({"id": numune["sevkiyat_id"]}, {"_id": 0})
    proje = await db.projeler.find_one({"id": numune["proje_id"]}, {"_id": 0, "adi": 1, "firma_adi": 1})
    kalem = await db.mek_onay_kalemleri.find_one({"id": sev.get("onay_kalemi_id") if sev else ""}, {"_id": 0})

    font = _register_turkish_font()
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, topMargin=18*mm, bottomMargin=18*mm,
                            leftMargin=18*mm, rightMargin=18*mm, title="Numune Alma Tutanağı")

    styles = getSampleStyleSheet()
    H = ParagraphStyle("H", parent=styles["Title"], fontName=font, fontSize=16, leading=20, alignment=1)
    H2 = ParagraphStyle("H2", parent=styles["Heading2"], fontName=font, fontSize=11, leading=14, spaceAfter=4)
    P = ParagraphStyle("P", parent=styles["Normal"], fontName=font, fontSize=10, leading=14)
    Pb = ParagraphStyle("Pb", parent=P, fontName=font)

    elems = []
    elems.append(Paragraph("NUMUNE ALMA TUTANAĞI", H))
    elems.append(Spacer(1, 6*mm))
    elems.append(Paragraph(f"<b>Proje:</b> {(proje or {}).get('adi', '-')}", P))
    elems.append(Paragraph(f"<b>Firma:</b> {(proje or {}).get('firma_adi', '-')}", P))
    elems.append(Paragraph(f"<b>Tutanak Tarihi:</b> {(numune.get('numune_tarihi') or '-')[:10]}", P))
    elems.append(Spacer(1, 4*mm))

    data = [
        ["Malzeme", (kalem.get("malzeme_cinsi") if kalem else "-") or "-"],
        ["Marka", sev.get("marka") if sev else "-"],
        ["Firma Unvanı", sev.get("firma_unvani") if sev else "-"],
        ["İrsaliye No", sev.get("irsaliye_no") if sev else "-"],
        ["Teslim Tarihi", (sev.get("tarih") if sev else "-")[:10] if sev and sev.get("tarih") else "-"],
        ["Parti / Lot No", sev.get("parti_lot_no") if sev else "-"],
        ["Teslim Miktar", f"{sev.get('miktar') if sev else '-'} {sev.get('birim') if sev else ''}"],
        ["Alınan Numune", f"{numune.get('alinan_miktar') or '-'} {numune.get('alinan_birim') or ''}"],
        ["Mühür No", numune.get("muhur_no") or "-"],
        ["Şahit Numune", "Var — " + (numune.get("sahit_numune", {}).get("saklama_yeri") or "-")
                          if (numune.get("sahit_numune") or {}).get("var") else "Yok"],
        ["Laboratuvar", numune.get("laboratuvar_adi") or "-"],
        ["Gönderim Tarihi", (numune.get("gonderim_tarihi") or "-")[:10]],
        ["İstenen Deneyler", ", ".join(numune.get("istenen_deneyler") or []) or "-"],
    ]
    tbl = Table(data, colWidths=[50*mm, 110*mm])
    tbl.setStyle(TableStyle([
        ("FONTNAME", (0, 0), (-1, -1), font),
        ("FONTSIZE", (0, 0), (-1, -1), 9),
        ("BACKGROUND", (0, 0), (0, -1), colors.HexColor("#e5e7eb")),
        ("BOX", (0, 0), (-1, -1), 0.5, colors.grey),
        ("INNERGRID", (0, 0), (-1, -1), 0.3, colors.grey),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 6),
        ("RIGHTPADDING", (0, 0), (-1, -1), 6),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
    ]))
    elems.append(tbl)

    elems.append(Spacer(1, 12*mm))
    elems.append(Paragraph(
        "İşbu tutanak, yukarıda ayrıntıları yazılı malzemeden numune alındığına dair "
        "Yüklenici ve Kontrol Teşkilatı huzurunda düzenlenmiş; iki örneği taraflarca imzalanmıştır.",
        P,
    ))
    elems.append(Spacer(1, 18*mm))

    imza = Table([["Yüklenici", "Kontrol"],
                  ["\n\n\n\nAd Soyad / İmza", "\n\n\n\nAd Soyad / İmza"]],
                 colWidths=[80*mm, 80*mm])
    imza.setStyle(TableStyle([
        ("FONTNAME", (0, 0), (-1, -1), font),
        ("FONTSIZE", (0, 0), (-1, -1), 10),
        ("ALIGN", (0, 0), (-1, -1), "CENTER"),
        ("LINEABOVE", (0, 1), (-1, 1), 0.5, colors.black),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
    ]))
    elems.append(imza)

    doc.build(elems)
    buf.seek(0)
    fname = f"numune-tutanagi-{(numune.get('muhur_no') or nid[:8])}.pdf"
    return StreamingResponse(buf, media_type="application/pdf",
                             headers={"Content-Disposition": f'attachment; filename="{fname}"'})


# ============== Red → NCR (tek tıkla) ==============
@router.post("/numuneler/{nid}/red-ncr")
async def numune_red_to_ncr(nid: str, user: dict = Depends(get_current_user)):
    require_permission(user, "mek_ncr_create")
    flt = {"id": nid, "is_deleted": {"$ne": True}}
    scope = _firma_scope(user)
    if scope:
        flt["firma_adi"] = scope
    numune = await db.mek_numuneler.find_one(flt)
    if not numune:
        raise HTTPException(404, "Numune bulunamadı")
    if numune.get("sonuc") != "UygunDegil":
        raise HTTPException(400, "Numune sonucu 'Uygun değil' olmadan NCR açılamaz")
    if numune.get("ncr_id"):
        return {"ok": True, "ncr_id": numune["ncr_id"], "msg": "Daha önce NCR açılmış"}
    sev = await db.mek_sevkiyatlar.find_one({"id": numune["sevkiyat_id"]})
    if not sev:
        raise HTTPException(404, "Sevkiyat bulunamadı")
    # Sevkiyatı Red yap
    await db.mek_sevkiyatlar.update_one(
        {"id": sev["id"]},
        {"$set": {"kabul_durumu": "Red", "updated_at": _now_iso()}},
    )
    # NCR aç
    ncr_id = str(uuid.uuid4())
    ncr_doc = {
        "id": ncr_id,
        "proje_id": numune["proje_id"],
        "firma_adi": numune.get("firma_adi"),
        "baslik": f"Uygun değil laboratuvar raporu — {sev.get('marka') or ''} ({sev.get('irsaliye_no') or ''})",
        "aciklama": (f"Numune mühür no: {numune.get('muhur_no') or '-'}; "
                     f"Laboratuvar: {numune.get('laboratuvar_adi') or '-'}; "
                     f"Rapor: {numune.get('rapor_no') or '-'} ({(numune.get('rapor_tarihi') or '-')[:10]}). "
                     f"Sonuç UYGUN DEĞİL; sevkiyat Red edildi."),
        "durum": "Acik",
        "onem": "Yuksek",
        "kaynak": "numune",
        "kaynak_id": nid,
        "is_deleted": False,
        "created_at": _now_iso(),
        "updated_at": _now_iso(),
        "created_by": user.get("email"),
    }
    await db.mek_ncr.insert_one(ncr_doc)
    await db.mek_numuneler.update_one({"id": nid}, {"$set": {"ncr_id": ncr_id, "updated_at": _now_iso()}})
    return {"ok": True, "ncr_id": ncr_id}
