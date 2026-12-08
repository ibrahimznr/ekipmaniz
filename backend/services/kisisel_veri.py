"""Kişisel veri dökümü (KVKK md. 11 — "verilerimi öğrenmek istiyorum").

Kullanıcı belgesi + tüm koleksiyonlarda kullanıcının id'si, e-postası, telefonu ya da (kimlik alanlarında) kullanıcı
adı / ad-soyadı geçen kayıtlar. Eşleştirme kuralları anonimleştirmeyle aynıdır (services/user_lifecycle.py), böylece
dökümde görünen her şey silme talebinde anonimleştirilen kapsamla örtüşür.
"""
from __future__ import annotations

import io
import json
from datetime import datetime, timezone
from pathlib import Path

from services import user_lifecycle as ul

# Dökümde gösterilmeyecek gizli alanlar (kişisel veri değil, güvenlik sırrı)
GIZLI_ALANLAR = {"password", "active_session_token", "verification_code", "token_hash", "dogrulama"}
ATLANAN = {"users", "system.indexes"}
FONT_YOLU = Path(__file__).resolve().parent.parent.parent / "frontend" / "public" / "fonts" / "LiberationSans.ttf"


def _eslesir(value, kimlik: dict, uid: str, key: str = "") -> bool:
    if isinstance(value, str):
        if value == uid:
            return True
        low = value.lower()
        if kimlik["email"] and kimlik["email"] in low:
            return True
        if kimlik["telefon"] and kimlik["telefon"] in value:
            return True
        if key and ul._KIMLIK_ANAHTARI.search(key):
            v = value.strip()
            if kimlik["username"] and v == kimlik["username"]:
                return True
            if kimlik["ad_soyad"] and v.lower() == kimlik["ad_soyad"].lower():
                return True
        return False
    if isinstance(value, dict):
        return any(_eslesir(v, kimlik, uid, k) for k, v in value.items())
    if isinstance(value, list):
        return any(_eslesir(v, kimlik, uid, key) for v in value)
    return False


def _gizle(doc):
    if isinstance(doc, dict):
        return {k: _gizle(v) for k, v in doc.items() if k not in GIZLI_ALANLAR and k != "_id"}
    if isinstance(doc, list):
        return [_gizle(v) for v in doc]
    if isinstance(doc, datetime):
        return doc.isoformat()
    return doc


async def dokum(db, user: dict) -> dict:
    kimlik = ul._kimlik_degerleri(user)
    uid = user["id"]
    koleksiyonlar = {}
    for ad in sorted(await db.list_collection_names()):
        if ad in ATLANAN or ad.startswith("system."):
            continue
        bulunan = []
        async for doc in db[ad].find({}):
            doc.pop("_id", None)
            if _eslesir(doc, kimlik, uid):
                bulunan.append(_gizle(doc))
        if bulunan:
            koleksiyonlar[ad] = bulunan
    return {
        "olusturma_tarihi": datetime.now(timezone.utc).isoformat(),
        "aciklama": "Ekipmanİz sistemindeki kişisel verilerinizin dökümüdür. Şifre ve oturum anahtarları güvenlik "
                    "nedeniyle gösterilmez.",
        "kullanici": _gizle(user),
        "kayitlar": koleksiyonlar,
        "ozet": {ad: len(v) for ad, v in koleksiyonlar.items()},
    }


def dokum_json(veri: dict) -> bytes:
    return json.dumps(veri, ensure_ascii=False, indent=2, default=str).encode("utf-8")


KOLEKSIYON_ADI = {
    "user_consents": "KVKK onay kayıtları", "notifications": "Bildirimler", "raporlar": "Raporlar",
    "kvkk_basvurulari": "KVKK başvuruları", "denetim_kayitlari": "Denetim kayıtları", "draws": "Çekilişler",
    "vocabulary": "Kelime listeleri", "ziyaretci_mesajlari": "Ziyaretçi mesajları",
}


def _kisalt(v, n=400) -> str:
    s = v if isinstance(v, str) else json.dumps(v, ensure_ascii=False, default=str)
    if s.startswith("data:") and len(s) > 80:
        return f"[gömülü dosya, {len(s)} karakter]"
    return s if len(s) <= n else s[:n] + f"… (+{len(s) - n} karakter)"


def dokum_pdf(veri: dict) -> bytes:
    from xml.sax.saxutils import escape
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.lib.units import mm
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont
    from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    font = "Helvetica"
    if FONT_YOLU.exists():
        if "KvkkSans" not in pdfmetrics.getRegisteredFontNames():
            pdfmetrics.registerFont(TTFont("KvkkSans", str(FONT_YOLU)))
        font = "KvkkSans"
    h1 = ParagraphStyle("h1", fontName=font, fontSize=15, leading=19, spaceAfter=4)
    h2 = ParagraphStyle("h2", fontName=font, fontSize=11.5, leading=15, spaceBefore=8, spaceAfter=3)
    p = ParagraphStyle("p", fontName=font, fontSize=8.5, leading=11)
    k = ParagraphStyle("k", fontName=font, fontSize=7.5, leading=9.5)

    def tablo(d: dict):
        satir = [[Paragraph(escape(str(a)), k), Paragraph(escape(_kisalt(b)), k)] for a, b in d.items()]
        if not satir:
            return Spacer(1, 1)
        t = Table(satir, colWidths=[45 * mm, 135 * mm])
        t.setStyle(TableStyle([("GRID", (0, 0), (-1, -1), 0.25, colors.HexColor("#CBD5E1")),
                               ("BACKGROUND", (0, 0), (0, -1), colors.HexColor("#F1F5F9")),
                               ("VALIGN", (0, 0), (-1, -1), "TOP")]))
        return t

    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, leftMargin=14 * mm, rightMargin=14 * mm, topMargin=14 * mm,
                            bottomMargin=14 * mm, title="Kişisel veri dökümü")
    from services.yasal import tr_saat
    parca = [Paragraph("Kişisel Veri Dökümü", h1),
             Paragraph(escape(f"Oluşturulma: {tr_saat(veri['olusturma_tarihi'])}"), p),
             Paragraph(escape(veri["aciklama"]), p), Spacer(1, 4 * mm),
             Paragraph("Hesap bilgileri", h2), tablo(veri["kullanici"])]
    for ad, kayitlar in veri["kayitlar"].items():
        parca.append(Paragraph(escape(f"{KOLEKSIYON_ADI.get(ad, ad)} ({len(kayitlar)} kayıt)"), h2))
        for i, kayit in enumerate(kayitlar, 1):
            parca.append(Paragraph(escape(f"Kayıt {i}"), k))
            parca.append(tablo(kayit))
            parca.append(Spacer(1, 2 * mm))
    doc.build(parca)
    return buf.getvalue()
