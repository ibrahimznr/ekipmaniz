"""
Rapor Toplu PDF Üretici

Seçilen raporları ReportLab kullanarak PDF olarak üretir.
Her rapor için: kurumsal bilgi tablosu + alt alta görsel medyalar.
"""

from pathlib import Path
from typing import List, Dict, Any, Tuple
import io
import os

from reportlab.lib.pagesizes import A4
from reportlab.lib import colors
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import cm
from reportlab.platypus import (
    SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle,
    Image as RLImage, PageBreak, KeepTogether
)
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfbase.pdfmetrics import registerFontFamily


# A4 kullanılabilir içerik genişliği (kenar boşlukları çıkarıldıktan sonra)
_LEFT_MARGIN = 1.5 * cm
_RIGHT_MARGIN = 1.5 * cm
_TOP_MARGIN = 1.2 * cm
_BOTTOM_MARGIN = 1.2 * cm
_CONTENT_WIDTH_CM = 17.0  # A4 (21cm) - 2 * 1.5cm marj = ~18cm; güvenli 17cm

_FONT_REGISTERED = False
_FONT_NAME = "Helvetica"
_BOLD_FONT = "Helvetica-Bold"


def _register_unicode_font() -> Tuple[str, str]:
    """Türkçe karakter desteği için Unicode font kaydet (bir kez)."""
    global _FONT_REGISTERED, _FONT_NAME, _BOLD_FONT
    if _FONT_REGISTERED:
        return _FONT_NAME, _BOLD_FONT

    candidates = [
        ("DejaVu", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
                   "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"),
        ("DejaVu", "/usr/share/fonts/dejavu/DejaVuSans.ttf",
                   "/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf"),
        ("Liberation", "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
                       "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf"),
        ("FreeSans", "/usr/share/fonts/truetype/freefont/FreeSans.ttf",
                     "/usr/share/fonts/truetype/freefont/FreeSansBold.ttf"),
    ]
    for fam, reg, bold in candidates:
        try:
            if os.path.exists(reg):
                pdfmetrics.registerFont(TTFont(fam, reg))
                _FONT_NAME = fam
                if os.path.exists(bold):
                    bold_name = f"{fam}-Bold"
                    pdfmetrics.registerFont(TTFont(bold_name, bold))
                    _BOLD_FONT = bold_name
                else:
                    _BOLD_FONT = fam
                try:
                    registerFontFamily(fam, normal=fam, bold=_BOLD_FONT,
                                       italic=fam, boldItalic=_BOLD_FONT)
                except Exception:
                    pass
                _FONT_REGISTERED = True
                break
        except Exception:
            continue
    return _FONT_NAME, _BOLD_FONT


def _get_styles():
    font_name, bold_font = _register_unicode_font()
    styles = getSampleStyleSheet()
    return {
        "title": ParagraphStyle(
            "T", parent=styles["Title"], fontName=bold_font, fontSize=16,
            textColor=colors.HexColor("#0e7490"), spaceAfter=6,
        ),
        "subtitle": ParagraphStyle(
            "ST", parent=styles["Normal"], fontName=font_name, fontSize=10,
            textColor=colors.HexColor("#475569"), spaceAfter=8,
        ),
        "h2": ParagraphStyle(
            "H", parent=styles["Heading2"], fontName=bold_font, fontSize=12,
            textColor=colors.HexColor("#1f2937"), spaceBefore=8, spaceAfter=4,
        ),
        "normal": ParagraphStyle(
            "N", parent=styles["Normal"], fontName=font_name, fontSize=9,
            leading=12,
        ),
        "small_muted": ParagraphStyle(
            "SM", parent=styles["Normal"], fontName=font_name, fontSize=8,
            textColor=colors.HexColor("#64748b"),
        ),
        "font_name": font_name,
        "bold_font": bold_font,
    }


def _fmt(val) -> str:
    if val is None or val == "":
        return "-"
    if isinstance(val, str):
        return val
    return str(val)


def _uygunluk_color(uygunluk: str):
    if uygunluk == "Uygun":
        return colors.HexColor("#059669")
    if uygunluk == "Uygun Değil":
        return colors.HexColor("#dc2626")
    return colors.HexColor("#f59e0b")


def _sized_image(image_path: Path, max_w_cm: float, max_h_cm: float = 20.0) -> RLImage:
    """
    Görseli orijinal en/boy oranını koruyarak sayfaya sığdırır.
    Bozuk/desteklenmeyen dosyalar için None döner.
    """
    try:
        from PIL import Image as PILImage
        with PILImage.open(str(image_path)) as im:
            iw, ih = im.size
    except Exception:
        return None

    if iw <= 0 or ih <= 0:
        return None

    ratio = ih / iw
    w_cm = min(max_w_cm, iw / 28.35)  # px→cm yaklaşık (72dpi tahmini üst sınır)
    h_cm = w_cm * ratio
    if h_cm > max_h_cm:
        h_cm = max_h_cm
        w_cm = h_cm / ratio if ratio > 0 else max_w_cm

    try:
        return RLImage(str(image_path), width=w_cm * cm, height=h_cm * cm)
    except Exception:
        return None


def _is_image(filename: str) -> bool:
    ext = (filename or "").lower().rsplit(".", 1)[-1]
    return ext in {"jpg", "jpeg", "png", "gif", "webp", "bmp"}


def build_rapor_story(rapor: Dict[str, Any], medya_dosyalari: List[Dict[str, Any]]) -> List:
    """
    Tek rapor için Flowables listesi üretir (kurumsal tablo + medyalar).
    PageBreak eklemez — arayan tarafın sorumluluğu.
    """
    styles = _get_styles()
    font_name = styles["font_name"]
    bold_font = styles["bold_font"]

    story: List = []

    # Başlık
    rapor_no = _fmt(rapor.get("rapor_no"))
    ekipman = _fmt(rapor.get("ekipman_adi"))
    story.append(Paragraph(f"Rapor No: {rapor_no}", styles["title"]))
    story.append(Paragraph(ekipman, styles["subtitle"]))

    # Uygunluk rozeti
    uygunluk = _fmt(rapor.get("uygunluk"))
    badge_color = _uygunluk_color(rapor.get("uygunluk"))
    badge = Table(
        [[Paragraph(f'<font color="white"><b>{uygunluk}</b></font>', styles["normal"])]],
        colWidths=[4 * cm],
    )
    badge.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), badge_color),
        ("ALIGN", (0, 0), (-1, -1), "CENTER"),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
        ("ROUNDEDCORNERS", [4, 4, 4, 4]),
    ]))
    story.append(badge)
    story.append(Spacer(1, 0.4 * cm))

    # Kurumsal bilgi tablosu (2 sütun key/value)
    story.append(Paragraph("Rapor Bilgileri", styles["h2"]))

    def kv(k: str, v):
        return [
            Paragraph(f"<b>{k}</b>", styles["normal"]),
            Paragraph(_fmt(v), styles["normal"]),
        ]

    rows_left = [
        kv("Firma", rapor.get("firma")),
        kv("Ekipman", rapor.get("ekipman_adi")),
        kv("Kategori", rapor.get("kategori")),
        kv("Alt Kategori", rapor.get("alt_kategori")),
        kv("Marka / Model", rapor.get("marka_model")),
        kv("Seri No", rapor.get("seri_no")),
        kv("Lokasyon", rapor.get("lokasyon")),
    ]
    rows_right = [
        kv("Proje", rapor.get("proje_adi")),
        kv("Şehir", rapor.get("sehir")),
        kv("Periyot", rapor.get("periyot")),
        kv("Geçerlilik Tarihi", rapor.get("gecerlilik_tarihi")),
        kv("Uygunluk", rapor.get("uygunluk")),
        kv("Durum", rapor.get("durum")),
        kv("Oluşturan", rapor.get("created_by_username")),
    ]

    # Yan yana iki tablo yerine tek tabloda 4 sütun
    max_rows = max(len(rows_left), len(rows_right))
    combined_rows = []
    for i in range(max_rows):
        left = rows_left[i] if i < len(rows_left) else [Paragraph("", styles["normal"]),
                                                        Paragraph("", styles["normal"])]
        right = rows_right[i] if i < len(rows_right) else [Paragraph("", styles["normal"]),
                                                            Paragraph("", styles["normal"])]
        combined_rows.append(left + right)

    info_table = Table(
        combined_rows,
        colWidths=[3.5 * cm, 5.0 * cm, 3.5 * cm, 5.0 * cm],
    )
    info_table.setStyle(TableStyle([
        ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#cbd5e1")),
        ("BACKGROUND", (0, 0), (0, -1), colors.HexColor("#f1f5f9")),
        ("BACKGROUND", (2, 0), (2, -1), colors.HexColor("#f1f5f9")),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
        ("LEFTPADDING", (0, 0), (-1, -1), 6),
        ("RIGHTPADDING", (0, 0), (-1, -1), 6),
    ]))
    story.append(info_table)

    # Açıklama
    aciklama = rapor.get("aciklama")
    if aciklama:
        story.append(Spacer(1, 0.3 * cm))
        story.append(Paragraph("Açıklama", styles["h2"]))
        story.append(Paragraph(str(aciklama).replace("\n", "<br/>"), styles["normal"]))

    # Medyalar (alt alta görseller)
    if medya_dosyalari:
        images = [d for d in medya_dosyalari if _is_image(d.get("dosya_adi", ""))]
        pdfs = [d for d in medya_dosyalari if (d.get("dosya_adi", "") or "").lower().endswith(".pdf")]

        story.append(Spacer(1, 0.4 * cm))
        story.append(Paragraph(f"Saha Medyaları ({len(images)} görsel, {len(pdfs)} PDF)", styles["h2"]))

        for idx, d in enumerate(images, 1):
            path_str = (d.get("dosya_yolu") or "").replace("\\", "/")
            p = Path(path_str)
            if not p.exists():
                story.append(Paragraph(
                    f"({idx}) {_fmt(d.get('dosya_adi'))} — dosya bulunamadı",
                    styles["small_muted"]
                ))
                continue
            img = _sized_image(p, max_w_cm=_CONTENT_WIDTH_CM, max_h_cm=20.0)
            if img is None:
                story.append(Paragraph(
                    f"({idx}) {_fmt(d.get('dosya_adi'))} — okunamadı",
                    styles["small_muted"]
                ))
                continue
            caption = Paragraph(
                f"<font color='#64748b'>({idx}) {_fmt(d.get('dosya_adi'))}</font>",
                styles["small_muted"],
            )
            # Görsel + altına küçük başlık; sayfada bölünmesin
            story.append(KeepTogether([img, caption, Spacer(1, 0.4 * cm)]))

        if pdfs:
            story.append(Spacer(1, 0.2 * cm))
            story.append(Paragraph("Ek PDF Dosyaları", styles["h2"]))
            for d in pdfs:
                story.append(Paragraph(
                    f"• {_fmt(d.get('dosya_adi'))} ({round((d.get('dosya_boyutu') or 0) / 1024, 1)} KB)",
                    styles["normal"],
                ))

    return story


def render_single_pdf(rapor: Dict[str, Any], medya_dosyalari: List[Dict[str, Any]]) -> bytes:
    """Tek rapor için PDF baytları üret."""
    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf, pagesize=A4,
        leftMargin=_LEFT_MARGIN, rightMargin=_RIGHT_MARGIN,
        topMargin=_TOP_MARGIN, bottomMargin=_BOTTOM_MARGIN,
    )
    doc.build(build_rapor_story(rapor, medya_dosyalari))
    return buf.getvalue()


def render_merged_pdf(items: List[Tuple[Dict[str, Any], List[Dict[str, Any]]]]) -> bytes:
    """
    Birden fazla rapor için tek birleşik PDF baytları üret.
    Her rapor yeni sayfada başlar.
    """
    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf, pagesize=A4,
        leftMargin=_LEFT_MARGIN, rightMargin=_RIGHT_MARGIN,
        topMargin=_TOP_MARGIN, bottomMargin=_BOTTOM_MARGIN,
    )
    story: List = []
    for idx, (rapor, medyalar) in enumerate(items):
        if idx > 0:
            story.append(PageBreak())
        story.extend(build_rapor_story(rapor, medyalar))
    doc.build(story)
    return buf.getvalue()
