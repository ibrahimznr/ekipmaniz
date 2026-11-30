"""
Mekanik Tesisat FAZ 4 — Mahal Listesi + Daire Tipi Malzeme Listesi.

Endpointler (prefix: /api/mek):
  Mahal maddeleri:
    GET    /mahal-maddeleri?proje_id=&daire_tipi=&blok_id=   — liste
    POST   /mahal-maddeleri                                   — tek madde oluştur
    PUT    /mahal-maddeleri/{id}                              — güncelle
    DELETE /mahal-maddeleri/{id}                              — soft delete
    POST   /mahal-maddeleri/import-docx                       — .docx import (proje_id form)
    DELETE /mahal-maddeleri/tumu?proje_id=                    — projenin tüm maddelerini sil (temizle)

  Daire tipi malzeme listesi:
    GET    /daire-tipi-malzeme?proje_id=                      — tüm daire tiplerinin matrix'i
    GET    /daire-tipi-malzeme/excel?proje_id=                — tipler Excel sheet olarak dışa aktarım
"""
import io
import re
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

import openpyxl
from docx import Document
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import StreamingResponse
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side

from database import db
from models.mek_mahal import MekMahalMaddesiCreate, MekMahalMaddesiUpdate
from routers.auth import get_current_user
from services.permissions import require_permission

router = APIRouter(prefix="/api/mek", tags=["Mekanik Tesisat — Faz 4 (Mahal Listesi & Daire Tipi)"])


# ============== Yardımcılar ==============
def _firma_scope(user: dict) -> Optional[str]:
    if user.get("role") == "admin":
        return None
    fa = user.get("firma_adi")
    return fa if fa else "__NO_FIRMA_DENY__"


def _clean(doc: dict) -> dict:
    doc.pop("_id", None)
    return doc


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


async def _project_firma(proje_id: str) -> Optional[str]:
    p = await db.projeler.find_one({"id": proje_id})
    if not p:
        raise HTTPException(404, "Proje bulunamadı")
    return p.get("firma_adi")


# ============== Mahal Maddeleri CRUD ==============
@router.get("/mahal-maddeleri")
async def list_mahal(
    proje_id: str = Query(...),
    daire_tipi: Optional[str] = Query(None),
    blok_id: Optional[str] = Query(None),
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_mahal_view")
    flt = {"proje_id": proje_id, "is_deleted": {"$ne": True}}
    scope = _firma_scope(user)
    if scope:
        flt["firma_adi"] = scope
    if daire_tipi:
        flt["daire_tipi"] = daire_tipi
    if blok_id:
        flt["blok_id"] = blok_id
    rows = await db.mek_mahal_maddeleri.find(flt).sort([("daire_tipi", 1), ("sira_no", 1)]).to_list(length=5000)
    for r in rows:
        r.pop("_id", None)
    return rows


@router.post("/mahal-maddeleri")
async def create_mahal(payload: MekMahalMaddesiCreate, user: dict = Depends(get_current_user)):
    require_permission(user, "mek_mahal_create")
    firma = await _project_firma(payload.proje_id)
    now = _now_iso()
    doc = {
        "id": str(uuid.uuid4()),
        **payload.model_dump(),
        "firma_adi": firma,
        "is_deleted": False,
        "created_at": now,
        "updated_at": now,
        "created_by": user.get("email"),
    }
    await db.mek_mahal_maddeleri.insert_one(doc)
    return _clean(doc)


@router.put("/mahal-maddeleri/{mid}")
async def update_mahal(mid: str, payload: MekMahalMaddesiUpdate, user: dict = Depends(get_current_user)):
    require_permission(user, "mek_mahal_create")
    flt = {"id": mid, "is_deleted": {"$ne": True}}
    scope = _firma_scope(user)
    if scope:
        flt["firma_adi"] = scope
    existing = await db.mek_mahal_maddeleri.find_one(flt)
    if not existing:
        raise HTTPException(404, "Madde bulunamadı")
    upd = {k: v for k, v in payload.model_dump(exclude_unset=True).items() if v is not None}
    upd["updated_at"] = _now_iso()
    await db.mek_mahal_maddeleri.update_one({"id": mid}, {"$set": upd})
    doc = await db.mek_mahal_maddeleri.find_one({"id": mid})
    return _clean(doc)


@router.delete("/mahal-maddeleri/tumu")
async def delete_all_mahal(proje_id: str = Query(...), user: dict = Depends(get_current_user)):
    require_permission(user, "mek_mahal_create")
    firma = await _project_firma(proje_id)
    if user.get("role") != "admin" and firma != user.get("firma_adi"):
        raise HTTPException(403, "Kendi firmanızın projesi olmalı")
    flt = {"proje_id": proje_id, "is_deleted": {"$ne": True}}
    if firma:
        flt["firma_adi"] = firma
    r = await db.mek_mahal_maddeleri.update_many(
        flt, {"$set": {"is_deleted": True, "updated_at": _now_iso()}}
    )
    return {"ok": True, "silinen": r.modified_count}


@router.delete("/mahal-maddeleri/{mid}")
async def delete_mahal(mid: str, user: dict = Depends(get_current_user)):
    require_permission(user, "mek_mahal_create")
    flt = {"id": mid, "is_deleted": {"$ne": True}}
    scope = _firma_scope(user)
    if scope:
        flt["firma_adi"] = scope
    r = await db.mek_mahal_maddeleri.update_one(
        flt, {"$set": {"is_deleted": True, "updated_at": _now_iso()}}
    )
    if r.matched_count == 0:
        raise HTTPException(404, "Madde bulunamadı")
    return {"ok": True}


# ============== .docx Import ==============
# Parse kuralları:
# - Tip başlığı: "A Tipi", "A1 Tipi", "Tip A", "Tip-A", "DAİRE A" vb. satırlar → daire_tipi
# - Mahal başlığı: Kısa (<= 40 karakter), ALLCAPS veya Title Case ve tanınan listede olanlar
#   (BANYO, MUTFAK, SALON, YATAK ODASI, HOL, KORIDOR, BALKON, WC, LAVABO, ... vb.)
# - Altındaki satırlar/listeler → o mahalin aciklama'sına eklenir
_TIP_RE = re.compile(r"^\s*(?:T[İI]P\s*[-–:]?\s*|DA[İI]RE\s+)?([A-ZĞÜŞİÖÇ]{1,3}\d?)\s*T[İI]P[İI]?\s*(?:DA[İI]RE)?\s*(?:[-:—].*)?$", re.IGNORECASE)
_TIP_SIMPLE_RE = re.compile(r"^\s*T[İI]P\s*[-:]?\s*([A-ZĞÜŞİÖÇ]{1,3}\d?)\s*$", re.IGNORECASE)
_MAHAL_WORDS = {
    "BANYO", "MUTFAK", "SALON", "HOL", "HOLÜ", "ANTRE", "BALKON", "TERAS",
    "YATAK ODASI", "EBEVEYN YATAK ODASI", "ÇOCUK ODASI", "ÇALIŞMA ODASI",
    "KORIDOR", "KORİDOR", "WC", "LAVABO", "BANYO/WC", "DUŞ",
    "ÇAMAŞIR ODASI", "GİYİNME ODASI", "DEPO", "KİLER", "YEMEK ODASI",
    "SIĞINAK", "MERDİVEN", "ASANSÖR", "KAZAN DAİRESİ", "ORTAK HOL",
    "ZEMİN", "DUVAR", "TAVAN",  # alt-başlıklar bazen mahal gibi
}


def _is_tip_header(s: str) -> Optional[str]:
    t = s.strip()
    if not t or len(t) > 80:
        return None
    m = _TIP_SIMPLE_RE.match(t)
    if m:
        return m.group(1).upper()
    # "A TİPİ" / "A1 TİPİ DAİRE"
    m2 = re.match(r"^\s*([A-ZĞÜŞİÖÇ]{1,3}\d?)\s+T[İI]P[İI]?", t, re.IGNORECASE)
    if m2:
        return m2.group(1).upper()
    return None


def _is_mahal_header(s: str) -> Optional[str]:
    t = s.strip()
    if not t or len(t) > 60:
        return None
    # ALLCAPS kısa (küçük harf yok, en az 1 harf)
    bare = re.sub(r"[^A-ZĞÜŞİÖÇa-zğüşıöç ]", "", t).strip()
    if not bare:
        return None
    # tanınan kelimelerden biri içinde geçiyor mu?
    up = bare.upper()
    for w in _MAHAL_WORDS:
        if up == w or up.startswith(w + " ") or up.endswith(" " + w):
            return up[: 60]
    # ALLCAPS kısa (<=30 karakter) ve 1-3 kelime ise mahal kabul et
    if up == bare.upper() and bare.upper() == bare and len(bare.split()) <= 3 and len(up) <= 30:
        if up not in {"A", "B", "C", "D", "E"}:
            return up
    return None


def _parse_docx(data: bytes) -> List[Dict[str, Any]]:
    """
    .docx içeriğinden (paragraflar + tablolar) mahal maddelerini çıkarır.
    Dönüş: [{daire_tipi, mahal_adi, sira_no, aciklama}, ...]
    """
    doc = Document(io.BytesIO(data))
    current_tip: Optional[str] = None
    current_mahal: Optional[str] = None
    buf: List[str] = []
    results: List[Dict[str, Any]] = []
    sira = 0

    def flush():
        nonlocal buf, sira
        if current_mahal is not None:
            sira += 1
            results.append({
                "daire_tipi": current_tip,
                "mahal_adi": current_mahal,
                "sira_no": sira,
                "aciklama": "\n".join([b for b in buf if b]).strip() or None,
            })
            buf = []

    def process_line(txt: str):
        nonlocal current_tip, current_mahal
        if not txt:
            return
        tip = _is_tip_header(txt)
        if tip:
            flush()
            current_tip = tip
            current_mahal = None
            return
        mahal = _is_mahal_header(txt)
        if mahal:
            flush()
            current_mahal = mahal
            return
        if current_mahal is None:
            # Henüz bir mahal yok; muhtemelen başlık/giriş yazısı — atla
            return
        buf.append(txt.strip())

    # Paragraflar
    for p in doc.paragraphs:
        process_line((p.text or "").strip())

    # Tablolar — her hücreyi satırca işle
    for tbl in doc.tables:
        for row in tbl.rows:
            for cell in row.cells:
                for pcell in cell.paragraphs:
                    process_line((pcell.text or "").strip())

    flush()
    return results


@router.post("/mahal-maddeleri/import-docx")
async def import_mahal_docx(
    proje_id: str = Form(...),
    replace: bool = Form(False),              # true ise projenin mevcut maddeleri önce silinir
    file: UploadFile = File(...),
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_mahal_create")
    firma = await _project_firma(proje_id)
    if user.get("role") != "admin" and firma != user.get("firma_adi"):
        raise HTTPException(403, "Kendi firmanızın projesi olmalı")

    # Format kontrolü
    name = (file.filename or "").lower()
    if not name.endswith(".docx"):
        raise HTTPException(400, "Sadece .docx dosyası yükleyin (DOC/PDF/Excel kabul edilmiyor).")

    data = await file.read()
    try:
        parsed = _parse_docx(data)
    except Exception as e:
        raise HTTPException(400, f".docx ayrıştırılamadı: {e}")

    if not parsed:
        raise HTTPException(
            400,
            "Dosyada mahal başlığı tespit edilemedi. Mahal adları ALLCAPS satır olarak yazılmalı "
            "(ör. BANYO, MUTFAK, SALON) ya da 'A Tipi' gibi daire tipi başlıkları içermelidir."
        )

    if replace:
        await db.mek_mahal_maddeleri.update_many(
            {"proje_id": proje_id, "is_deleted": {"$ne": True}},
            {"$set": {"is_deleted": True, "updated_at": _now_iso()}},
        )

    now = _now_iso()
    docs = []
    for row in parsed:
        docs.append({
            "id": str(uuid.uuid4()),
            "proje_id": proje_id,
            "blok_id": None,
            "daire_tipi": row.get("daire_tipi"),
            "mahal_adi": row["mahal_adi"],
            "sira_no": row["sira_no"],
            "aciklama": row.get("aciklama"),
            "firma_adi": firma,
            "is_deleted": False,
            "created_at": now,
            "updated_at": now,
            "created_by": user.get("email"),
        })
    if docs:
        await db.mek_mahal_maddeleri.insert_many(docs)

    # Daire tipi özeti
    tipler: Dict[str, int] = {}
    for d in docs:
        key = d.get("daire_tipi") or "(tipsiz)"
        tipler[key] = tipler.get(key, 0) + 1

    return {
        "ok": True,
        "eklenen": len(docs),
        "tipler": tipler,
        "uyarilar": [] if docs else ["Hiç madde bulunamadı"],
    }


# ============== Daire Tipi Malzeme Listesi ==============
def _parse_tip_adet(raw: Optional[str], tipler: List[str]) -> Dict[str, int]:
    """'A:20,B:10' → {'A':20,'B':10}. Geçersiz değerler 0'a düşer."""
    out: Dict[str, int] = {t: 0 for t in tipler}
    if not raw:
        return out
    for pair in str(raw).split(","):
        if ":" not in pair:
            continue
        k, v = pair.split(":", 1)
        k = k.strip()
        try:
            out[k] = max(0, int(float(v.strip())))
        except (ValueError, TypeError):
            continue
    return out


async def _compute_daire_tipi_matrix(proje_id: str, firma_scope: Optional[str]) -> Dict[str, Any]:
    """
    Daire tipi × malzeme matrisini üretir. Her hücre: kullanılacak marka (onaylı, sırası en küçük).
    Yapı:
      {
        "tipler": ["A", "A1", "B", ...],
        "satirlar": [
           { "malzeme_cinsi": "PVC Pis Su Borusu",
             "mahaller": ["BANYO", "MUTFAK"],
             "tipler": {"A": {"marka":"Firat", "firma":"XYZ", "durum":"Onaylandı"}, "B": None} },
           ...
        ],
        "eksik_onay_mahaller": [...]     # onay kalemi olmayan mahaller
      }
    """
    flt: Dict[str, Any] = {"proje_id": proje_id, "is_deleted": {"$ne": True}}
    if firma_scope:
        flt["firma_adi"] = firma_scope

    # 1) Mahal maddeleri → tip grupları
    mahaller = await db.mek_mahal_maddeleri.find(flt).to_list(length=10000)
    tip_sira = []
    tip_set = set()
    tip_to_mahal_ids: Dict[str, set] = {}
    for m in mahaller:
        t = m.get("daire_tipi") or "(tipsiz)"
        if t not in tip_set:
            tip_set.add(t)
            tip_sira.append(t)
        tip_to_mahal_ids.setdefault(t, set()).add(m["id"])
    tip_sira.sort()

    # 2) Onay dosyaları → kalemler
    dosyalar = await db.mek_onay_dosyalari.find(flt).to_list(length=1000)
    dosya_ids = [d["id"] for d in dosyalar]
    kalem_flt: Dict[str, Any] = {"dosya_id": {"$in": dosya_ids}, "is_deleted": {"$ne": True}}
    if firma_scope:
        kalem_flt["firma_adi"] = firma_scope
    kalemler = await db.mek_onay_kalemleri.find(kalem_flt).to_list(length=10000)

    # 3) Her kalem için: hangi daire tiplerine denk geliyor?
    satirlar = []
    for k in kalemler:
        mahal_ids = set(k.get("mahal_maddesi_idleri") or [])
        if not mahal_ids:
            continue
        # Bu kalemin bağlandığı mahallerin adlarını topla
        mahal_isimleri = sorted({
            m["mahal_adi"] for m in mahaller
            if m["id"] in mahal_ids
        })
        # Kullanılacak marka (en küçük sıralı "Onaylandı"; yoksa en küçük sıralı)
        markalar = sorted(k.get("markalar") or [], key=lambda x: x.get("sira", 999))
        kullan = None
        for m in markalar:
            if m.get("durum") == "Onaylandı":
                kullan = {"marka": m.get("marka"), "firma": m.get("firma_unvani"), "durum": "Onaylandı"}
                break
        if not kullan and markalar:
            kullan = {"marka": markalar[0].get("marka"), "firma": markalar[0].get("firma_unvani"),
                      "durum": markalar[0].get("durum") or "Önerildi"}
        # Her daire tipi için: bu kalemin bağlı olduğu mahaller o tipte var mı?
        tipler_cell: Dict[str, Any] = {}
        for t in tip_sira:
            if mahal_ids & tip_to_mahal_ids.get(t, set()):
                tipler_cell[t] = kullan
            else:
                tipler_cell[t] = None
        satirlar.append({
            "malzeme_cinsi": k.get("malzeme_cinsi"),
            "mahaller": mahal_isimleri,
            "tipler": tipler_cell,
        })

    # 4) Hangi mahaller hiç onay kalemine bağlanmamış?
    bagli_mahal_ids = set()
    for k in kalemler:
        for mid in (k.get("mahal_maddesi_idleri") or []):
            bagli_mahal_ids.add(mid)
    eksik = [{"id": m["id"], "mahal_adi": m["mahal_adi"], "daire_tipi": m.get("daire_tipi")}
             for m in mahaller if m["id"] not in bagli_mahal_ids]

    return {
        "tipler": tip_sira,
        "satirlar": satirlar,
        "eksik_onay_mahaller": eksik,
        "toplam_mahal": len(mahaller),
        "toplam_kalem_bagli": sum(1 for k in kalemler if k.get("mahal_maddesi_idleri")),
    }


@router.get("/daire-tipi-malzeme")
async def daire_tipi_malzeme(
    proje_id: str = Query(...),
    daire_adedi: Optional[str] = Query(None, description="Tip başına adet, ör: A:20,B:10"),
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_mahal_view")
    data = await _compute_daire_tipi_matrix(proje_id, _firma_scope(user))
    data["tip_adet"] = _parse_tip_adet(daire_adedi, data["tipler"])
    return data


@router.get("/daire-tipi-malzeme/excel")
async def daire_tipi_malzeme_excel(
    proje_id: str = Query(...),
    daire_adedi: Optional[str] = Query(None),
    user: dict = Depends(get_current_user),
):
    require_permission(user, "mek_mahal_view")
    data = await _compute_daire_tipi_matrix(proje_id, _firma_scope(user))
    tip_adet = _parse_tip_adet(daire_adedi, data["tipler"])
    wb = openpyxl.Workbook()
    wb.remove(wb.active)

    header_font = Font(bold=True, color="FFFFFF", size=11)
    header_fill = PatternFill("solid", fgColor="1F4E78")
    thin = Side(style="thin", color="BFBFBF")
    border = Border(left=thin, right=thin, top=thin, bottom=thin)

    # 1) Özet sheet — tipler x malzeme matrisi + Blok Toplamı
    ws = wb.create_sheet("Özet")
    has_adet = any(v for v in tip_adet.values())
    cols = ["Malzeme Cinsi", "Mahaller"] + data["tipler"]
    if has_adet:
        cols.append("Blok Toplamı")
    for ci, c in enumerate(cols, 1):
        cell = ws.cell(row=1, column=ci, value=c)
        cell.font = header_font
        cell.fill = header_fill
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        cell.border = border
    # Adet satırı (opsiyonel)
    if has_adet:
        ws.cell(row=2, column=1, value="Daire Adedi").font = Font(bold=True, italic=True)
        for ti, t in enumerate(data["tipler"], 3):
            ws.cell(row=2, column=ti, value=tip_adet.get(t) or 0).alignment = Alignment(horizontal="center")
        data_row_start = 3
    else:
        data_row_start = 2
    for ri, row in enumerate(data["satirlar"], data_row_start):
        ws.cell(row=ri, column=1, value=row["malzeme_cinsi"]).border = border
        ws.cell(row=ri, column=2, value=", ".join(row["mahaller"])).border = border
        satir_toplam = 0
        for ti, t in enumerate(data["tipler"], 3):
            c = row["tipler"].get(t)
            val = ""
            if c:
                val = f"{c.get('marka') or '-'} ({c.get('firma') or '-'})"
                satir_toplam += int(tip_adet.get(t) or 0)
            cell = ws.cell(row=ri, column=ti, value=val)
            cell.border = border
            cell.alignment = Alignment(wrap_text=True, vertical="center")
            if c and c.get("durum") == "Onaylandı":
                cell.fill = PatternFill("solid", fgColor="E2EFDA")
            elif c and c.get("durum") == "Önerildi":
                cell.fill = PatternFill("solid", fgColor="FFF2CC")
        if has_adet:
            tot_col = 3 + len(data["tipler"])
            tot_cell = ws.cell(row=ri, column=tot_col, value=satir_toplam)
            tot_cell.border = border
            tot_cell.font = Font(bold=True)
            tot_cell.alignment = Alignment(horizontal="center")
    ws.column_dimensions["A"].width = 42
    ws.column_dimensions["B"].width = 36
    for i, _ in enumerate(data["tipler"], 3):
        ws.column_dimensions[openpyxl.utils.get_column_letter(i)].width = 28
    ws.freeze_panes = "C2"

    # 2) Her daire tipi için ayrı sheet
    for t in data["tipler"]:
        s = wb.create_sheet(f"Tip {t}"[:31])
        head = ["Sıra", "Malzeme Cinsi", "Mahaller", "Marka", "Firma", "Durum"]
        for ci, c in enumerate(head, 1):
            cell = s.cell(row=1, column=ci, value=c)
            cell.font = header_font
            cell.fill = header_fill
            cell.alignment = Alignment(horizontal="center")
            cell.border = border
        r = 2
        for row in data["satirlar"]:
            cell = row["tipler"].get(t)
            if not cell:
                continue
            s.cell(row=r, column=1, value=r - 1).border = border
            s.cell(row=r, column=2, value=row["malzeme_cinsi"]).border = border
            s.cell(row=r, column=3, value=", ".join(row["mahaller"])).border = border
            s.cell(row=r, column=4, value=cell.get("marka") or "-").border = border
            s.cell(row=r, column=5, value=cell.get("firma") or "-").border = border
            s.cell(row=r, column=6, value=cell.get("durum") or "-").border = border
            r += 1
        s.column_dimensions["A"].width = 6
        s.column_dimensions["B"].width = 40
        s.column_dimensions["C"].width = 30
        s.column_dimensions["D"].width = 22
        s.column_dimensions["E"].width = 22
        s.column_dimensions["F"].width = 14
        s.freeze_panes = "A2"

    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    fname = f"daire-tipi-malzeme-{proje_id[:8]}.xlsx"
    return StreamingResponse(
        buf,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{fname}"'},
    )
