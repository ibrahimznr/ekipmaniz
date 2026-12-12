"""
Rapor Toplu PDF Üretici

Seçilen raporları ReportLab kullanarak PDF olarak üretir.
Her rapor için: kurumsal bilgi tablosu + fiziki QR kod (varsa) + alt alta görsel medyalar.
"""

from pathlib import Path
from typing import List, Dict, Any, Tuple, Optional
import io
import os

import qrcode
from qrcode.constants import ERROR_CORRECT_M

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

# Uploads klasörünün olası konumları (ortamlar arası uyum için).
# Bir dosyanın DB'deki dosya_yolu farklı bir absolute path (ör: production'daki eski pod)
# gösteriyorsa, aynı basename ile bu dizinler denenir.
_UPLOAD_DIR_CANDIDATES = [
    Path("/app/uploads"),
    Path(__file__).parent.parent.parent / "uploads",  # /app/uploads (kod yapısına göre)
    Path(__file__).parent.parent / "uploads",         # /app/backend/uploads (fallback)
]


def _resolve_media_path(dosya_yolu: str) -> Path:
    """
    DB'deki dosya_yolu'nu güvenilir şekilde çözer:
    1) Verilen yol mevcutsa doğrudan onu döner
    2) Değilse basename'i çıkarıp bilinen UPLOAD_DIR adaylarında arar
    3) Hiçbiri bulunamazsa orijinal Path'i döner (exists() False olacak)
    """
    normalized = (dosya_yolu or "").replace("\\", "/")
    primary = Path(normalized) if normalized else None
    if primary and primary.exists():
        return primary
    basename = os.path.basename(normalized) if normalized else ""
    if not basename:
        return primary if primary else Path("")
    for base in _UPLOAD_DIR_CANDIDATES:
        candidate = base / basename
        if candidate.exists():
            return candidate
    return primary if primary else Path(basename)


def _fetch_media_bytes(medya: dict) -> Optional[bytes]:
    """
    Medya kayıtlı bir dosyanın bytes'ını okur:
    1) Yerel disk (dosya_yolu veya UPLOAD_DIR + basename)
    2) Object storage (storage_path)
    Hiçbiri çalışmazsa None.
    """
    dosya_yolu = medya.get("dosya_yolu") or ""
    p = _resolve_media_path(dosya_yolu)
    if p and p.exists():
        try:
            return p.read_bytes()
        except Exception:
            pass
    storage_path = medya.get("storage_path")
    if storage_path:
        try:
            from services.object_storage import get_object
            result = get_object(storage_path)
            if result:
                return result[0]
        except Exception:
            pass
    return None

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
        # Windows (yerel geliştirme) ve depodaki font (kalın yoksa normal kullanılır)
        ("Arial", "C:/Windows/Fonts/arial.ttf", "C:/Windows/Fonts/arialbd.ttf"),
        ("LiberationRepo", str(Path(__file__).resolve().parents[2] / "frontend" / "public" / "fonts" / "LiberationSans.ttf"),
                           str(Path(__file__).resolve().parents[2] / "frontend" / "public" / "fonts" / "LiberationSans-Bold.ttf")),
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


def _sized_image(image_source, max_w_cm: float, max_h_cm: float = 20.0) -> Optional[RLImage]:
    """
    Görseli orijinal en/boy oranını koruyarak sayfaya sığdırır.
    image_source: Path veya BytesIO.
    DPI bilgisi varsa kullanır, yoksa 96dpi varsayar.
    Bozuk/desteklenmeyen dosyalar için None döner.
    """
    try:
        from PIL import Image as PILImage
        # Boyutları okumak için source'u kopyalayabilmeliyiz
        if hasattr(image_source, "seek"):
            image_source.seek(0)
        with PILImage.open(image_source) as im:
            iw, ih = im.size
            dpi_info = im.info.get("dpi") if hasattr(im, "info") else None
        if hasattr(image_source, "seek"):
            image_source.seek(0)
    except Exception:
        return None

    if iw <= 0 or ih <= 0:
        return None

    dpi = 96.0
    if isinstance(dpi_info, tuple) and dpi_info and dpi_info[0] and dpi_info[0] > 0:
        dpi = float(dpi_info[0])
    px_per_cm = dpi / 2.54

    ratio = ih / iw
    natural_w_cm = iw / px_per_cm
    w_cm = min(max_w_cm, natural_w_cm) if natural_w_cm > 0 else max_w_cm
    h_cm = w_cm * ratio
    if h_cm > max_h_cm:
        h_cm = max_h_cm
        w_cm = h_cm / ratio if ratio > 0 else max_w_cm

    try:
        # RLImage BytesIO veya str path kabul eder
        source_for_rl = str(image_source) if isinstance(image_source, Path) else image_source
        return RLImage(source_for_rl, width=w_cm * cm, height=h_cm * cm)
    except Exception:
        return None


def _is_image(filename: str) -> bool:
    ext = (filename or "").lower().rsplit(".", 1)[-1]
    return ext in {"jpg", "jpeg", "png", "gif", "webp", "bmp"}


QR_SIZE_MAP_CM = {
    "kucuk": 2.5,
    "orta": 3.5,
    "buyuk": 5.0,
}


def _qr_size_cm(rapor_or_key) -> float:
    """Rapor dict veya string key'ten cm boyutu döner. Bilinmeyen → 3.5."""
    key = rapor_or_key.get("pdf_qr_boyutu") if isinstance(rapor_or_key, dict) else rapor_or_key
    if not key:
        return QR_SIZE_MAP_CM["orta"]
    return QR_SIZE_MAP_CM.get(str(key).lower(), QR_SIZE_MAP_CM["orta"])


def _qr_image_from_url(url: str, size_cm: float = 3.5) -> Optional[RLImage]:
    """Verilen URL için PNG QR kod üretir ve RLImage döner. Hata olursa None."""
    if not url or not url.strip():
        return None
    try:
        qr = qrcode.QRCode(
            version=None,  # auto
            error_correction=ERROR_CORRECT_M,
            box_size=8,
            border=2,
        )
        qr.add_data(url.strip())
        qr.make(fit=True)
        img = qr.make_image(fill_color="black", back_color="white")
        buf = io.BytesIO()
        img.save(buf, format="PNG")
        buf.seek(0)
        return RLImage(buf, width=size_cm * cm, height=size_cm * cm)
    except Exception:
        return None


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
    from xml.sax.saxutils import escape as _baslik_esc
    rapor_no = _baslik_esc(_fmt(rapor.get("rapor_no")))
    ekipman = _baslik_esc(_fmt(rapor.get("ekipman_adi")))
    story.append(Paragraph(f"Rapor No: {rapor_no}", styles["title"]))
    story.append(Paragraph(ekipman, styles["subtitle"]))

    # Uygunluk rozeti
    uygunluk = _baslik_esc(_fmt(rapor.get("uygunluk")))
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

    # ===== Muayene formu: 9 ana başlık =====
    from xml.sax.saxutils import escape as _esc

    def e(v) -> str:
        return _esc(_fmt(v)).replace("\n", "<br/>")

    def kv(k: str, v):
        return [Paragraph(f"<b>{k}</b>", styles["normal"]), Paragraph(e(v), styles["normal"])]

    def baslik(metin: str):
        story.append(Spacer(1, 0.25 * cm))
        story.append(Paragraph(metin, styles["h2"]))

    def bos():
        story.append(Paragraph("<font color='#64748b'>Kayıt yok.</font>", styles["normal"]))

    def kv_tablo(satirlar):
        """[(etiket, değer), ...] → 4 sütunlu (2 çift) tablo."""
        hucreler = [kv(k, v) for k, v in satirlar]
        if len(hucreler) % 2:
            hucreler.append([Paragraph("", styles["normal"]), Paragraph("", styles["normal"])])
        rows = [hucreler[i] + hucreler[i + 1] for i in range(0, len(hucreler), 2)]
        t = Table(rows, colWidths=[3.5 * cm, 5.0 * cm, 3.5 * cm, 5.0 * cm])
        t.setStyle(TableStyle([
            ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#cbd5e1")),
            ("BACKGROUND", (0, 0), (0, -1), colors.HexColor("#f1f5f9")),
            ("BACKGROUND", (2, 0), (2, -1), colors.HexColor("#f1f5f9")),
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("TOPPADDING", (0, 0), (-1, -1), 4), ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
            ("LEFTPADDING", (0, 0), (-1, -1), 6), ("RIGHTPADDING", (0, 0), (-1, -1), 6),
        ]))
        story.append(t)

    def liste_tablo(basliklar, genislikler, satirlar, renk_sutun=None):
        """Başlık satırlı liste tablosu; renk_sutun verilirse o sütun uygunluğa göre renklenir."""
        if not satirlar:
            bos()
            return
        veri = [[Paragraph(f"<b>{h}</b>", styles["normal"]) for h in basliklar]]
        stil = [
            ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#cbd5e1")),
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#e2e8f0")),
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("TOPPADDING", (0, 0), (-1, -1), 3), ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
            ("LEFTPADDING", (0, 0), (-1, -1), 5), ("RIGHTPADDING", (0, 0), (-1, -1), 5),
        ]
        for satir in satirlar:
            hucreler = []
            for j, x in enumerate(satir):
                metin = e(x)
                if j == renk_sutun and x in ("Uygun", "Uygun Değil"):
                    metin = f"<font color='{_uygunluk_color(x).hexval().replace('0x', '#')}'><b>{metin}</b></font>"
                hucreler.append(Paragraph(metin, styles["normal"]))
            veri.append(hucreler)
        t = Table(veri, colWidths=[w * cm for w in genislikler], repeatRows=1)
        t.setStyle(TableStyle(stil))
        story.append(t)

    def liste(alan):
        return [x for x in (rapor.get(alan) or []) if isinstance(x, dict) and any(str(v or "").strip() for v in x.values())]

    def tarih_saat(v):
        """'2026-12-11T09:30' → '11.12.2026 09:30'; '2026-12-11' → '11.12.2026'."""
        v = str(v or "").strip()
        if not v:
            return None
        g, _, s = v.partition("T")
        p = g.split("-")
        gun = f"{p[2]}.{p[1]}.{p[0]}" if len(p) == 3 else g
        return f"{gun} {s[:5]}" if s else gun

    baslik("1. Genel Bilgiler")
    kv_tablo([
        ("Firma", rapor.get("firma")), ("Proje", rapor.get("proje_adi")),
        ("Şehir", rapor.get("sehir")), ("Lokasyon", rapor.get("lokasyon")),
        ("Kontrol Başlangıcı", tarih_saat(rapor.get("kontrol_baslangic") or rapor.get("muayene_tarihi"))),
        ("Kontrol Bitişi", tarih_saat(rapor.get("kontrol_bitis"))),
        ("Rapor Tarihi", tarih_saat(rapor.get("rapor_tarihi"))), ("Rapor No", rapor.get("rapor_no")),
        ("Sonraki Periyodik Kontrol", tarih_saat(rapor.get("sonraki_kontrol_tarihi"))),
        ("Kontrol Türü", rapor.get("kontrol_turu")), ("Oluşturan", rapor.get("created_by_username")),
    ])
    baslik("1.1 Periyodik Kontrol Metodu")
    kv_tablo([("Standart / Mevzuat", rapor.get("kontrol_standardi"))])
    if rapor.get("kontrol_metodu"):
        story.append(Spacer(1, 0.1 * cm))
        story.append(Paragraph(e(rapor.get("kontrol_metodu")), styles["normal"]))

    baslik("2. Ekipman Bilgileri")
    kv_tablo([
        ("Ekipman", rapor.get("ekipman_adi")), ("Kategori", rapor.get("kategori")),
        ("Ekipman Türü", rapor.get("alt_kategori")), ("Periyot", rapor.get("periyot")),
    ])
    baslik("2.1 Ekipman Etiket Bilgileri")
    kv_tablo([
        ("Marka / Model", rapor.get("marka_model")), ("Seri No", rapor.get("seri_no")),
        ("Üretici", rapor.get("uretici")), ("Üretim Yılı", rapor.get("uretim_yili")),
        ("Kapasite", rapor.get("kapasite")),
    ])
    baslik("2.2 Tespit Edilen Bilgiler")
    tespit = [(etiket, rapor.get(alan)) for alan, etiket in (
        ("kaldirma_yuksekligi", "Kaldırma Yüksekliği"), ("en_mm", "En (mm)"), ("boy_mm", "Boy (mm)"),
        ("yukseklik_mm", "Yükseklik (mm)"), ("halat_capi", "Halat Çapı (mm)"),
        ("zincir_bakla_capi", "Zincir Bakla Çapı (mm)"), ("zincir_bakla_ic_genislik", "Zincir Bakla İç Genişliği (mm)"),
        ("zincir_bakla_ic_uzunluk", "Zincir Bakla İç Uzunluğu (mm)"), ("kanca_tipi", "Kanca Tipi"),
        ("kanca_sapi", "Kanca Sapı (mm)"), ("kanca_agiz_acikligi", "Kanca Ağız Açıklığı (mm)"),
        ("kanca_capi", "Kanca Çapı (mm)"), ("kanca_s_kalinligi", "Kanca S Kalınlığı (mm)"),
        ("kanca_et_kalinligi", "Kanca Et Kalınlığı (mm)"), ("zincir_sapan_uzunlugu", "Zincir Sapan Uzunluğu (mm)"),
        ("zincir_sapan_kapasite", "Zincir Sapan Kapasite (kg)"), ("bez_sapan_uzunlugu", "Bez Sapan Uzunluğu (mm)"),
        ("bez_sapan_kapasite", "Bez Sapan Kapasite (kg)"), ("bez_sapan_emniyet_faktoru", "Bez Sapan Emniyet Faktörü"),
    ) if str(rapor.get(alan) or "").strip()]
    if tespit:
        kv_tablo(tespit)
    else:
        bos()

    # Fiziki QR Linki (varsa) → QR kod göm
    fiziki_link = (rapor.get("fiziki_qr_linki") or "").strip()
    if fiziki_link:
        qr_size = _qr_size_cm(rapor)
        qr_img = _qr_image_from_url(fiziki_link, size_cm=qr_size)
        if qr_img is not None:
            story.append(Spacer(1, 0.4 * cm))
            story.append(Paragraph("Ekipman Üzerindeki Fiziki QR Kodu", styles["h2"]))
            # QR görsel genişliği + 0.7cm boşluk kalanı text sütununa
            qr_col_w = qr_size + 0.7  # cm
            text_col_w = _CONTENT_WIDTH_CM - qr_col_w - 0.3
            size_label = {2.5: "Küçük", 3.5: "Orta", 5.0: "Büyük"}.get(qr_size, "Orta")
            qr_row = Table(
                [[qr_img,
                  Paragraph(
                      f"<b>Bağlantı:</b><br/>"
                      f"<font color='#0e7490'>{fiziki_link}</font><br/><br/>"
                      f"<font color='#64748b'>Bu QR kod ekipmanın üzerindeki fiziki karekoda karşılık gelir. "
                      f"Baskı boyutu: {size_label} ({qr_size:g} × {qr_size:g} cm).</font>",
                      styles["normal"],
                  )]],
                colWidths=[qr_col_w * cm, text_col_w * cm],
            )
            qr_row.setStyle(TableStyle([
                ("BOX", (0, 0), (-1, -1), 0.6, colors.HexColor("#0e7490")),
                ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#f0fdfa")),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("LEFTPADDING", (0, 0), (-1, -1), 6),
                ("RIGHTPADDING", (0, 0), (-1, -1), 6),
                ("TOPPADDING", (0, 0), (-1, -1), 6),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
            ]))
            story.append(KeepTogether([qr_row]))


    baslik("3. Test Değerleri")
    liste_tablo(["Test", "Değer", "Birim", "Sonuç"], [6.5, 3.5, 2.5, 4.5],
                [[x.get("ad"), x.get("deger"), x.get("birim"), x.get("sonuc")] for x in liste("test_degerleri")], 3)

    baslik("4. Ölçüm Aletleri Bilgileri")
    liste_tablo(["Ölçüm Aleti", "Marka / Seri No", "Kalibrasyon Tarihi", "Kalibrasyon Geçerliliği"], [5, 5, 3.5, 3.5],
                [[x.get("alet"), x.get("marka_seri"), x.get("kalibrasyon_tarihi"), x.get("gecerlilik_tarihi")]
                 for x in liste("olcum_aletleri")])

    baslik("5. Muayene Kriterleri ve Testler")
    liste_tablo(["No", "Kriter", "Sonuç"], [1.2, 12.3, 3.5],
                [[str(i), (x.get("kriter") or "") + (f" — Kusur nedeni: {x['kusur_nedeni']}" if x.get("kusur_nedeni") else ""),
                  x.get("sonuc")] for i, x in enumerate(liste("muayene_kriterleri"), 1)], 2)

    baslik("6. Kusur Açıklamaları")
    liste_tablo(["No", "Kusur", "Derece", "Öneri"], [1.2, 7.3, 2.5, 6.0],
                [[str(i), x.get("aciklama"), x.get("derece"), x.get("oneri")] for i, x in enumerate(liste("kusurlar"), 1)])

    baslik("7. Notlar")
    if rapor.get("aciklama"):
        story.append(Paragraph(e(rapor.get("aciklama")), styles["normal"]))
    else:
        bos()

    baslik("8. Sonuç ve Kanaat")
    kv_tablo([
        ("Uygunluk", rapor.get("uygunluk")), ("Geçerlilik Tarihi", tarih_saat(rapor.get("gecerlilik_tarihi"))),
        ("Periyot", rapor.get("periyot")),
    ])
    if rapor.get("kanaat"):
        story.append(Spacer(1, 0.1 * cm))
        story.append(Paragraph(e(rapor.get("kanaat")), styles["normal"]))

    baslik("9. Periyodik Kontrolleri Yapmaya Yetkili Kişi Bilgileri ve Onay")
    onay = rapor.get("periyodik_onay") or {}
    onay_tarihi = tarih_saat((onay.get("onay_tarihi") or "")[:10])
    kv_tablo([
        ("Yetkili Kişi", rapor.get("yetkili_adi")), ("Unvan / Meslek", rapor.get("yetkili_unvan")),
        ("Oda Sicil No", rapor.get("yetkili_belge_no")), ("Diploma No", rapor.get("yetkili_diploma_no")),
        ("Bakanlık Kayıt No", rapor.get("yetkili_bakanlik_kayit_no")),
        ("Kontrol Tarihi", tarih_saat((rapor.get("kontrol_baslangic") or rapor.get("muayene_tarihi") or "")[:10])),
        ("Onaylayan", onay.get("onaylayan_adi")), ("Onay Tarihi", onay_tarihi),
        ("E-imza", "Entegrasyon bekleniyor" if onay else None), ("İmza", None),
    ])

    # Medyalar — mümkün olduğunca aynı sayfaya sığdır (grid + ölçekleme)
    if medya_dosyalari:
        images = [d for d in medya_dosyalari if _is_image(d.get("dosya_adi", ""))]
        pdfs = [d for d in medya_dosyalari if (d.get("dosya_adi", "") or "").lower().endswith(".pdf")]

        story.append(Spacer(1, 0.3 * cm))
        story.append(Paragraph(f"Saha Medyaları ({len(images)} görsel, {len(pdfs)} PDF)", styles["h2"]))

        n = len(images)
        if n > 0:
            # Görsel sayısına göre grid + hücre boyutu:
            #   1 görsel   → 1 sütun, max 12cm yükseklik
            #   2 görsel   → 1 sütun, max 8cm
            #   3-4 görsel → 2 sütun, max 6.5cm
            #   5-6 görsel → 2 sütun, max 5.5cm
            #   7+ görsel  → 3 sütun, max 4.5cm
            if n == 1:
                cols, max_h = 1, 12.0
            elif n == 2:
                cols, max_h = 1, 8.0
            elif n <= 4:
                cols, max_h = 2, 6.5
            elif n <= 6:
                cols, max_h = 2, 5.5
            else:
                cols, max_h = 3, 4.5
            cell_w = (_CONTENT_WIDTH_CM - (cols - 1) * 0.4) / cols

            def build_image_cell(d, idx):
                path_str = d.get("dosya_yolu") or ""
                p = _resolve_media_path(path_str)
                img = None
                if p and p.exists():
                    try:
                        img = _sized_image(p, max_w_cm=cell_w, max_h_cm=max_h)
                    except Exception:
                        img = None
                if img is None:
                    data = _fetch_media_bytes(d)
                    if data:
                        try:
                            img = _sized_image(io.BytesIO(data), max_w_cm=cell_w, max_h_cm=max_h)
                        except Exception:
                            img = None
                caption = Paragraph(
                    f"<font color='#64748b'>({idx}) {_fmt(d.get('dosya_adi'))}</font>",
                    styles["small_muted"],
                )
                if img is None:
                    return [Paragraph(
                        f"({idx}) {_fmt(d.get('dosya_adi'))} — dosya bulunamadı",
                        styles["small_muted"]
                    )]
                return [img, caption]

            # Grid satırlarını inşa et
            grid_rows = []
            for row_start in range(0, n, cols):
                row_cells = []
                for c in range(cols):
                    i = row_start + c
                    if i < n:
                        row_cells.append(build_image_cell(images[i], i + 1))
                    else:
                        row_cells.append("")  # boş hücre
                grid_rows.append(row_cells)

            grid_table = Table(
                grid_rows,
                colWidths=[cell_w * cm] * cols,
                hAlign="LEFT",
            )
            grid_table.setStyle(TableStyle([
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("ALIGN", (0, 0), (-1, -1), "CENTER"),
                ("LEFTPADDING", (0, 0), (-1, -1), 2),
                ("RIGHTPADDING", (0, 0), (-1, -1), 2),
                ("TOPPADDING", (0, 0), (-1, -1), 3),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
            ]))
            # KeepTogether yerine akışkan yerleşim — ReportLab kalan sayfa yüksekliğine
            # göre otomatik böler; hücre yükseklikleri küçük tutulduğu için genelde
            # rapor sayfasında kalır.
            story.append(grid_table)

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
