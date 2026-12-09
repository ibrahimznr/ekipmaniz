"""
Faz 5 çıktıları: önizleme verisi, A3 yatay vektörel PDF pafta, Excel ve DXF.

PDF etiket yerleşimi: her nokta etiketi için önce noktanın hemen yanındaki 8 konum, sonra artan
yarıçaplarda konumlar denenir; başka etiket, nokta işareti, aks balonu, antet veya sayfa
kenarıyla çakışmayan ilk kutu seçilir. Nokta yanından uzaklaşan etiket kısa bir kılavuz çizgi ve
okla noktaya bağlanır.
"""
from __future__ import annotations

import io
import math
import os
from datetime import datetime
from pathlib import Path

from .bolge import birim_cm, rol_dizisi
from .geometri import kutu_icinde, uzunluk
from .hesap import NOKTA_TIPLERI, SINIFLAR

NOT_METNI = "Bu hesaplar plandan otomatik çıkarılmıştır, imalat için onaylı pafta esastır."

# Çap renkleri (sırayla); çap yazısız → mor
CAP_RENKLERI = ["#d62728", "#1f77b4", "#2ca02c", "#ff7f0e", "#9467bd", "#8c564b", "#e377c2", "#17becf", "#bcbd22", "#7f7f7f"]
YAZISIZ_RENK = "#c026d3"
SINIF_CIZGI = {"doseme_alti": None, "tavan_alti": (6, 3), "bina_disi": (8, 2, 2, 2), "belirsiz": (1.5, 2)}


def cap_renkleri(caplar) -> dict:
    sirali = sorted({c for c in caplar if c})
    d = {c: CAP_RENKLERI[i % len(CAP_RENKLERI)] for i, c in enumerate(sirali)}
    d[None] = YAZISIZ_RENK
    return d


# ------------------------------------------------------------------ önizleme
def _duz(segler, sinir=None):
    if sinir and len(segler) > sinir:
        segler = sorted(segler, key=lambda s: -uzunluk(s))[:sinir]
    return [round(v, 1) for s in segler for v in s]


def onizleme(veri, esleme, kutu, tesisat, sonuc) -> dict:
    roller = rol_dizisi(veri, esleme)
    gruplar = {"duvar": [], "beton": [], "ince": [], "aks": [], "diger": []}
    hedef = {"mimari_duvar": "duvar", "mimari_beton": "beton", "mimari_ince": "ince", None: "ince",
             "aks_cizgisi": "aks", "aks_etiketi": "aks"}
    for s in veri["seg"]:
        r = roller[s[0]]
        if r == "yok_say" or r == tesisat:
            continue
        if not (kutu_icinde(s[1], s[2], kutu) or kutu_icinde(s[3], s[4], kutu)):
            continue
        g = hedef.get(r)
        if g is None:
            g = "diger" if r in ("pis_su_boru", "yagmur_boru", "temiz_su_boru", "sicak_su_boru",
                                 "isitma_boru", "havalandirma_kanali") else "ince"
        gruplar[g].append(s[1:])
    mahal = [[round(t[1], 1), round(t[2], 1), t[5]] for t in veri["txt"]
             if roller[t[0]] == "mahal_adi" and kutu_icinde(t[1], t[2], kutu)]
    renkler = cap_renkleri(sonuc["boru"]["caplar"])
    return {
        "kutu": kutu,
        "altlik": {k: _duz(v, 120000 if k == "ince" else None) for k, v in gruplar.items()},
        "boru": [[*s, c, sf] for s, c, sf in zip(sonuc["boru"]["parcalar"], sonuc["boru"]["caplar"], sonuc["boru"]["sinif"])],
        "cap_renkleri": [{"cap": c, "renk": r} for c, r in renkler.items()],
        "mahal": mahal,
        "akslar": sonuc["akslar"],
        "noktalar": sonuc["noktalar"],
    }


def genel_onizleme(veri, esleme) -> dict:
    """Bölge seçimi için bütün çizim: aks, duvar/beton, tesisat ve kat başlıkları (seyreltilmiş)."""
    roller = rol_dizisi(veri, esleme)
    aks, mimari, tesisat = [], [], []
    for s in veri["seg"]:
        r = roller[s[0]]
        if r in ("aks_cizgisi",):
            aks.append(s[1:])
        elif r in ("mimari_duvar", "mimari_beton"):
            mimari.append(s[1:])
        elif r in ("pis_su_boru", "yagmur_boru", "temiz_su_boru", "sicak_su_boru", "isitma_boru", "havalandirma_kanali"):
            tesisat.append(s[1:])
    if not mimari:
        mimari = [s[1:] for s in veri["seg"] if roller[s[0]] in (None, "mimari_ince")]
    basliklar = [[t[1], t[2], t[5]] for t in veri["txt"] if roller[t[0]] == "kat_basligi"]
    return {"bbox": veri["bbox"], "aks": _duz(aks, 20000), "mimari": _duz(mimari, 60000),
            "tesisat": _duz(tesisat, 40000), "basliklar": basliklar}


# ------------------------------------------------------------------ PDF
_FONT = None


def _font():
    global _FONT
    if _FONT:
        return _FONT
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont
    kok = Path(__file__).resolve().parents[3]
    adaylar = [kok / "frontend" / "public" / "fonts" / "LiberationSans.ttf",
               Path("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"),
               Path("C:/Windows/Fonts/arial.ttf")]
    for p in adaylar:
        if p.exists():
            try:
                pdfmetrics.registerFont(TTFont("EkzSans", str(p)))
                _FONT = "EkzSans"
                return _FONT
            except Exception:
                continue
    _FONT = "Helvetica"
    return _FONT


OLCEKLER = [10, 20, 25, 50, 75, 100, 125, 150, 200, 250, 300, 400, 500, 750, 1000, 1250, 1500, 2000, 2500, 5000]


def _cakisir(a, b):
    return not (a[2] <= b[0] or b[2] <= a[0] or a[3] <= b[1] or b[3] <= a[1])


def _ok(c, x1, y1, x2, y2, boy=5):
    """(x1,y1)'den (x2,y2)'ye çizgi ve (x2,y2)'de ok ucu."""
    c.line(x1, y1, x2, y2)
    a = math.atan2(y2 - y1, x2 - x1)
    p = c.beginPath()
    p.moveTo(x2, y2)
    p.lineTo(x2 - boy * math.cos(a - 0.4), y2 - boy * math.sin(a - 0.4))
    p.lineTo(x2 - boy * math.cos(a + 0.4), y2 - boy * math.sin(a + 0.4))
    p.close()
    c.drawPath(p, stroke=0, fill=1)


def _isaret(c, tip, x, y, r=4.5):
    c.setLineWidth(0.8)
    if tip in ("suzgec",):
        c.rect(x - r, y - r, 2 * r, 2 * r, stroke=1, fill=0)
        c.circle(x, y, r * 0.45, stroke=1, fill=0)
    elif tip == "rogar":
        c.rect(x - r * 1.3, y - r * 1.3, 2.6 * r, 2.6 * r, stroke=1, fill=0)
        c.line(x - r * 1.3, y - r * 1.3, x + r * 1.3, y + r * 1.3)
    elif tip == "kolon":
        c.circle(x, y, r, stroke=1, fill=1)
    elif tip == "yagmur_kolon":
        p = c.beginPath()
        for i in range(6):
            a = math.radians(60 * i)
            (p.moveTo if i == 0 else p.lineTo)(x + r * math.cos(a), y + r * math.sin(a))
        p.close()
        c.drawPath(p, stroke=1, fill=0)
    elif tip == "menfez":
        p = c.beginPath()
        p.moveTo(x, y + r); p.lineTo(x + r, y); p.lineTo(x, y - r); p.lineTo(x - r, y); p.close()
        c.drawPath(p, stroke=1, fill=0)
    else:  # hat_ucu, perde_cikisi
        p = c.beginPath()
        p.moveTo(x, y + r); p.lineTo(x + r * 0.9, y - r * 0.6); p.lineTo(x - r * 0.9, y - r * 0.6); p.close()
        c.drawPath(p, stroke=1, fill=1 if tip == "perde_cikisi" else 0)


def _aks_kisa(a) -> str:
    p = []
    if a.get("dikey") is not None:
        d = a["dx_cm"]
        p.append(f"{a['dikey']}: {abs(d)} {'sağ' if d > 0 else 'sol'}" if d else f"{a['dikey']}: 0")
    if a.get("yatay") is not None:
        d = a["dy_cm"]
        p.append(f"{a['yatay']}: {abs(d)} {'yukarı' if d > 0 else 'aşağı'}" if d else f"{a['yatay']}: 0")
    return " · ".join(p)


def pdf_pafta(veri, esleme, kutu, birim, tesisat_adi, sonuc, bilgi: dict, yazi_boyu: float = 12.0) -> bytes:
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A3, landscape
    from reportlab.lib.units import mm
    from reportlab.platypus import (BaseDocTemplate, Frame, NextPageTemplate, PageBreak, PageTemplate,
                                    Paragraph, Spacer, Table, TableStyle)
    from reportlab.lib.styles import ParagraphStyle

    font = _font()
    yazi_boyu = max(12.0, float(yazi_boyu or 12))
    W, H = landscape(A3)
    M = 14 * mm
    PANEL = 98 * mm
    roller = rol_dizisi(veri, esleme)
    k_cm = birim_cm(birim)
    renkler = cap_renkleri(sonuc["boru"]["caplar"])

    # Çizilecek içerik kutusu: borular + duvarlar + aks çizgileri
    xs, ys = [], []
    for s in sonuc["boru"]["parcalar"]:
        xs += (s[0], s[2]); ys += (s[1], s[3])
    for a in sonuc["akslar"]["dikey"]:
        xs.append(a["x"])
    for a in sonuc["akslar"]["yatay"]:
        ys.append(a["y"])
    for p in sonuc["noktalar"]:
        xs.append(p["x"]); ys.append(p["y"])
    if sonuc.get("bina"):
        b = sonuc["bina"]
        xs += (b[0], b[2]); ys += (b[1], b[3])
    if not xs or not ys:
        xs, ys = [kutu[0], kutu[2]], [kutu[1], kutu[3]]
    ix0, ix1, iy0, iy1 = min(xs), max(xs), min(ys), max(ys)
    ww, wh = max(ix1 - ix0, 1e-6), max(iy1 - iy0, 1e-6)

    BAL_R = 0.42 * yazi_boyu + 3
    ax0, ay0 = M + 2 * BAL_R + 6, M + 2 * BAL_R + 6
    ax1, ay1 = W - M - PANEL - 6 * mm - 2 * BAL_R - 6, H - M - 2 * BAL_R - 6
    gercek_mm_birim = k_cm * 10.0  # 1 çizim birimi kaç mm
    s_fit = min((ax1 - ax0) / ww, (ay1 - ay0) / wh)
    n_fit = gercek_mm_birim / (s_fit / mm)
    N = next((o for o in OLCEKLER if o >= n_fit), int(math.ceil(n_fit / 100.0) * 100))
    s = gercek_mm_birim / N * mm
    ox = ax0 + ((ax1 - ax0) - ww * s) / 2 - ix0 * s
    oy = ay0 + ((ay1 - ay0) - wh * s) / 2 - iy0 * s

    def T(x, y):
        return ox + x * s, oy + y * s

    gorunur = (ix0 - 200 / k_cm, iy0 - 200 / k_cm, ix1 + 200 / k_cm, iy1 + 200 / k_cm)

    def ciz_plan(c, doc):
        c.saveState()
        c.setFont(font, 8)
        # Çerçeve
        c.setStrokeColor(colors.black); c.setLineWidth(0.8)
        c.rect(M, M, W - 2 * M, H - 2 * M)
        c.line(W - M - PANEL, M, W - M - PANEL, H - M)
        # Kırpma: çizim alanı
        c.saveState()
        p = c.beginPath(); p.rect(M, M, W - 2 * M - PANEL, H - 2 * M); c.clipPath(p, stroke=0, fill=0)
        stil = {"mimari_ince": (0.82, 0.25), None: (0.82, 0.25), "mimari_duvar": (0.5, 0.5), "mimari_beton": (0.35, 0.7)}
        for rol, (gri, lw) in stil.items():
            c.setStrokeColor(colors.Color(gri, gri, gri)); c.setLineWidth(lw)
            yol = c.beginPath()
            for sg in veri["seg"]:
                if roller[sg[0]] != rol:
                    continue
                if not (kutu_icinde(sg[1], sg[2], gorunur) or kutu_icinde(sg[3], sg[4], gorunur)):
                    continue
                yol.moveTo(*T(sg[1], sg[2])); yol.lineTo(*T(sg[3], sg[4]))
            c.drawPath(yol, stroke=1, fill=0)
        # Aks çizgileri
        c.setStrokeColor(colors.Color(0.55, 0.55, 0.75)); c.setLineWidth(0.3); c.setDash([10, 3, 2, 3])
        for a in sonuc["akslar"]["dikey"]:
            x, _ = T(a["x"], 0); c.line(x, ay0 - BAL_R, x, ay1 + BAL_R)
        for a in sonuc["akslar"]["yatay"]:
            _, y = T(0, a["y"]); c.line(ax0 - BAL_R, y, ax1 + BAL_R, y)
        c.setDash()
        # Borular
        for sg, cap, sf in zip(sonuc["boru"]["parcalar"], sonuc["boru"]["caplar"], sonuc["boru"]["sinif"]):
            c.setStrokeColor(colors.HexColor(renkler[cap])); c.setLineWidth(1.4)
            d = SINIF_CIZGI.get(sf)
            c.setDash(list(d)) if d else c.setDash()
            c.line(*T(sg[0], sg[1]), *T(sg[2], sg[3]))
        c.setDash()
        c.restoreState()

        # Aks balonları (çizim alanının dört kenarında)
        engeller = []
        c.setFont(font, yazi_boyu)
        for a in sonuc["akslar"]["dikey"]:
            x, _ = T(a["x"], 0)
            for y in (ay0 - BAL_R - 2, ay1 + BAL_R + 2):
                c.setStrokeColor(colors.black); c.setFillColor(colors.white); c.setLineWidth(0.7)
                c.circle(x, y, BAL_R, stroke=1, fill=1)
                c.setFillColor(colors.black)
                c.drawCentredString(x, y - yazi_boyu * 0.35, a["ad"])
                engeller.append((x - BAL_R, y - BAL_R, x + BAL_R, y + BAL_R))
        for a in sonuc["akslar"]["yatay"]:
            _, y = T(0, a["y"])
            for x in (ax0 - BAL_R - 2, ax1 + BAL_R + 2):
                c.setStrokeColor(colors.black); c.setFillColor(colors.white); c.setLineWidth(0.7)
                c.circle(x, y, BAL_R, stroke=1, fill=1)
                c.setFillColor(colors.black)
                c.drawCentredString(x, y - yazi_boyu * 0.35, a["ad"])
                engeller.append((x - BAL_R, y - BAL_R, x + BAL_R, y + BAL_R))

        # Nokta işaretleri
        konumlar = []
        for p in sonuc["noktalar"]:
            x, y = T(p["x"], p["y"])
            konumlar.append((x, y))
            c.setStrokeColor(colors.black); c.setFillColor(colors.black)
            _isaret(c, p["tip"], x, y)
            engeller.append((x - 6, y - 6, x + 6, y + 6))

        # Borular yumuşak engel: etiket önce boruların üstüne binmeyen yere konur
        boru_engel = []
        for sg in sonuc["boru"]["parcalar"]:
            (x1, y1), (x2, y2) = T(sg[0], sg[1]), T(sg[2], sg[3])
            adim = max(1, int(math.hypot(x2 - x1, y2 - y1) / 8))
            for i in range(adim + 1):
                qx, qy = x1 + (x2 - x1) * i / adim, y1 + (y2 - y1) * i / adim
                boru_engel.append((qx - 1.5, qy - 1.5, qx + 1.5, qy + 1.5))

        # Etiketler (çarpışma kutulu yerleştirme)
        fs = yazi_boyu
        fs2 = max(12.0, fs - 1)
        sinir = (M + 2, M + 2, W - M - PANEL - 2, H - M - 2)
        yerlesik = []
        for p, (x, y) in zip(sonuc["noktalar"], konumlar):
            s1 = p["ad"] + (f" {p['olcu']}" if p.get("olcu") else "") + (f" Ø{p['cap']}" if p.get("cap") else "")
            s2 = _aks_kisa(p["aks"])
            gw = max(c.stringWidth(s1, font, fs), c.stringWidth(s2, font, fs2)) + 6
            gh = fs + fs2 + 6
            secilen, kilavuz = None, False
            for sert, r in [(True, r) for r in (10, 24, 44, 70, 104, 146)] + [(False, r) for r in (10, 24, 44, 70, 104, 146, 196, 256, 330)]:
                for k in range(16 if r > 24 else 8):
                    a = 2 * math.pi * k / (16 if r > 24 else 8)
                    cx, cy = x + r * math.cos(a), y + r * math.sin(a)
                    bx = cx if math.cos(a) > 0.3 else (cx - gw if math.cos(a) < -0.3 else cx - gw / 2)
                    by = cy if math.sin(a) > 0.3 else (cy - gh if math.sin(a) < -0.3 else cy - gh / 2)
                    kt = (bx, by, bx + gw, by + gh)
                    if kt[0] < sinir[0] or kt[1] < sinir[1] or kt[2] > sinir[2] or kt[3] > sinir[3]:
                        continue
                    if any(_cakisir(kt, e) for e in engeller) or any(_cakisir(kt, e) for e in yerlesik):
                        continue
                    if sert and any(_cakisir(kt, e) for e in boru_engel):
                        continue
                    secilen, kilavuz = kt, r > 24
                    break
                if secilen:
                    break
            if not secilen:  # sığmadı: noktanın sağ üstüne koy (nadir)
                secilen, kilavuz = (x + 8, y + 8, x + 8 + gw, y + 8 + gh), False
            yerlesik.append(secilen)
            bx, by, ex, ey = secilen
            if kilavuz:
                hx = min(max(x, bx), ex)
                hy = min(max(y, by), ey)
                c.setStrokeColor(colors.Color(0.25, 0.25, 0.25)); c.setFillColor(colors.Color(0.25, 0.25, 0.25))
                c.setLineWidth(0.5)
                aci_ = math.atan2(y - hy, x - hx)
                _ok(c, hx, hy, x - 5 * math.cos(aci_), y - 5 * math.sin(aci_), 4)
            c.setFillColor(colors.Color(1, 1, 1, alpha=0.88)); c.setStrokeColor(colors.Color(0.6, 0.6, 0.6))
            c.setLineWidth(0.3)
            c.rect(bx, by, ex - bx, ey - by, stroke=1, fill=1)
            c.setFillColor(colors.black)
            c.setFont(font, fs); c.drawString(bx + 3, ey - fs - 1, s1)
            c.setFont(font, fs2); c.setFillColor(colors.Color(0.2, 0.2, 0.45)); c.drawString(bx + 3, by + 3, s2)

        # Sağ panel: antet + efsane + not
        px = W - M - PANEL + 5 * mm
        py = H - M - 8 * mm
        c.setFillColor(colors.black)
        c.setFont(font, 13); c.drawString(px, py, "DXF METRAJ VE KONUM PAFTASI"); py -= 8 * mm
        c.setFont(font, 10)
        for etiket, deger in (("Proje", bilgi.get("proje")), ("Blok", bilgi.get("blok")), ("Kat", bilgi.get("kat")),
                              ("Kot", bilgi.get("kot")), ("Tesisat", tesisat_adi), ("Ölçek", f"1/{N}"),
                              ("Çizim birimi", birim), ("Kaynak", bilgi.get("kaynak")),
                              ("Tarih", datetime.now().strftime("%d.%m.%Y"))):
            if deger in (None, ""):
                continue
            c.setFillColor(colors.Color(0.35, 0.35, 0.35)); c.drawString(px, py, f"{etiket}:")
            c.setFillColor(colors.black)
            metin = str(deger)
            while c.stringWidth(metin, font, 10) > PANEL - 34 * mm and len(metin) > 4:
                metin = metin[:-2]
            c.drawString(px + 24 * mm, py, metin)
            py -= 5.5 * mm
        py -= 3 * mm
        c.setFont(font, 11); c.drawString(px, py, "Çaplar"); py -= 6 * mm
        c.setFont(font, 10)
        for cap, renk in sorted(renkler.items(), key=lambda x: (x[0] is None, x[0] or 0)):
            if cap is None and None not in sonuc["boru"]["caplar"]:
                continue
            c.setStrokeColor(colors.HexColor(renk)); c.setLineWidth(2); c.line(px, py + 3, px + 14 * mm, py + 3)
            c.setFillColor(colors.black); c.drawString(px + 17 * mm, py, f"Ø{cap}" if cap else "Çap yazısız")
            py -= 5.5 * mm
        py -= 2 * mm
        c.setFont(font, 11); c.drawString(px, py, "Sınıflar"); py -= 6 * mm
        c.setFont(font, 10)
        for sf in sorted(set(sonuc["boru"]["sinif"]), key=lambda k: list(SINIFLAR).index(k)):
            c.setStrokeColor(colors.black); c.setLineWidth(1.4)
            d = SINIF_CIZGI.get(sf)
            c.setDash(list(d)) if d else c.setDash()
            c.line(px, py + 3, px + 14 * mm, py + 3); c.setDash()
            c.drawString(px + 17 * mm, py, SINIFLAR[sf]); py -= 5.5 * mm
        py -= 2 * mm
        c.setFont(font, 11); c.drawString(px, py, "Noktalar"); py -= 6 * mm
        c.setFont(font, 10)
        for tip in sorted({p["tip"] for p in sonuc["noktalar"]}):
            c.setStrokeColor(colors.black); c.setFillColor(colors.black)
            _isaret(c, tip, px + 4 * mm, py + 3)
            c.drawString(px + 17 * mm, py, NOKTA_TIPLERI[tip]); py -= 6 * mm
        py -= 2 * mm
        c.setFont(font, 9); c.setFillColor(colors.Color(0.3, 0.3, 0.3))
        c.drawString(px, py, "Etiket: ad, ölçü (cm), çap; alt satır: aks mesafeleri (cm)"); py -= 8 * mm
        # Ölçek çubuğu (5 m)
        L = 500 / k_cm * s
        c.setStrokeColor(colors.black); c.setLineWidth(1)
        for i in range(5):
            c.setFillColor(colors.black if i % 2 == 0 else colors.white)
            c.rect(px + i * L / 5, py, L / 5, 2.2 * mm, stroke=1, fill=1)
        c.setFillColor(colors.black); c.setFont(font, 9)
        c.drawString(px, py - 4 * mm, "0"); c.drawRightString(px + L, py - 4 * mm, "5 m")
        # Not
        c.setFillColor(colors.Color(0.55, 0.1, 0.1)); c.setFont(font, 9)
        satir, parca = "", []
        for kelime in NOT_METNI.split():
            if c.stringWidth(satir + " " + kelime, font, 9) > PANEL - 10 * mm:
                parca.append(satir); satir = kelime
            else:
                satir = (satir + " " + kelime).strip()
        parca.append(satir)
        ny = M + 6 * mm + 4.5 * mm * (len(parca) - 1)
        for p_ in parca:
            c.drawString(px, ny, p_); ny -= 4.5 * mm
        c.restoreState()

    def tablo_sayfasi(c, doc):
        c.saveState()
        c.setFont(font, 8); c.setFillColor(colors.Color(0.4, 0.4, 0.4))
        c.drawString(M, M / 2, NOT_METNI)
        c.drawRightString(W - M, M / 2, f"Sayfa {doc.page}")
        c.restoreState()

    buf = io.BytesIO()
    doc = BaseDocTemplate(buf, pagesize=(W, H), leftMargin=M, rightMargin=M, topMargin=M, bottomMargin=M,
                          title=f"DXF Metraj ve Konum — {bilgi.get('kat') or ''}")
    plan = PageTemplate(id="plan", frames=[Frame(M, M, 20, 20, id="bos", leftPadding=0, rightPadding=0, topPadding=0, bottomPadding=0)], onPage=ciz_plan)
    tablo = PageTemplate(id="tablo", frames=[Frame(M, M, W - 2 * M, H - 2 * M, id="tf")], onPage=tablo_sayfasi)
    doc.addPageTemplates([plan, tablo])

    st_b = ParagraphStyle("b", fontName=font, fontSize=14, leading=18, spaceAfter=6)
    st_h = ParagraphStyle("h", fontName=font, fontSize=9, leading=11)
    hucre_stili = TableStyle([
        ("FONT", (0, 0), (-1, -1), font, 9),
        ("BACKGROUND", (0, 0), (-1, 0), colors.Color(0.9, 0.92, 0.96)),
        ("GRID", (0, 0), (-1, -1), 0.3, colors.Color(0.7, 0.7, 0.7)),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("REPEATROWS", (0, 0), (-1, 0)),
    ])
    hikaye = [NextPageTemplate("tablo"), Spacer(1, 1), PageBreak()]
    hikaye.append(Paragraph(f"Metraj — {tesisat_adi} — {bilgi.get('blok') or ''} {bilgi.get('kat') or ''}", st_b))
    satirlar = [["Sınıf", "Çap", "Uzunluk (m)"]]
    for r in sonuc["metraj"]:
        satirlar.append([Paragraph(r["sinif_adi"], st_h), f"Ø{r['cap']}" if r["cap"] else "Çap yazısız", f"{r['uzunluk_m']:.2f}"])
    t = Table(satirlar, colWidths=[160 * mm, 30 * mm, 35 * mm], repeatRows=1)
    t.setStyle(hucre_stili); t.setStyle(TableStyle([("ALIGN", (2, 1), (2, -1), "RIGHT")]))
    hikaye += [t, Spacer(1, 10 * mm)]
    hikaye.append(Paragraph("Nokta listesi", st_b))
    satirlar = [["Ad", "Tip", "Ölçü (cm)", "Çap", "Mahal", "Aks konumu"]]
    for p in sonuc["noktalar"]:
        satirlar.append([p["ad"], p["tip_adi"], p.get("olcu") or "", f"Ø{p['cap']}" if p.get("cap") else "",
                         Paragraph(p.get("mahal") or "", st_h), Paragraph(p["aks"]["metin"], st_h)])
    t = Table(satirlar, colWidths=[28 * mm, 32 * mm, 24 * mm, 18 * mm, 60 * mm, 200 * mm], repeatRows=1)
    t.setStyle(hucre_stili)
    hikaye.append(t)
    if sonuc.get("uyarilar"):
        hikaye += [Spacer(1, 8 * mm), Paragraph("Uyarılar", st_b)]
        hikaye += [Paragraph("• " + u_, st_h) for u_ in sonuc["uyarilar"]]
    doc.build(hikaye)
    return buf.getvalue()


# ------------------------------------------------------------------ Excel
def excel(sonuc, bilgi: dict, tesisat_adi: str) -> bytes:
    from openpyxl import Workbook
    from openpyxl.styles import Font, PatternFill, Alignment

    wb = Workbook()
    kalin = Font(bold=True)
    dolgu = PatternFill("solid", fgColor="E5EAF5")

    def baslik(ws, satir):
        ws.append(satir)
        for h in ws[ws.max_row]:
            h.font = kalin
            h.fill = dolgu

    ws = wb.active
    ws.title = "Metraj"
    ws.append([f"{tesisat_adi} — {bilgi.get('blok') or ''} {bilgi.get('kat') or ''}"])
    ws["A1"].font = Font(bold=True, size=13)
    ws.append([NOT_METNI])
    ws.append([])
    baslik(ws, ["Sınıf", "Çap (mm)", "Uzunluk (m)", "Tür"])
    for r in sonuc["metraj"]:
        ws.append([r["sinif_adi"], r["cap"] if r["cap"] else "Çap yazısız", r["uzunluk_m"], "Düşey" if r["tur"] == "dusey" else "Yatay"])
    ws.column_dimensions["A"].width = 52
    ws.column_dimensions["B"].width = 14
    ws.column_dimensions["C"].width = 14

    ws = wb.create_sheet("Noktalar")
    baslik(ws, ["Ad", "Tip", "Ölçü (cm)", "Bağlı çap (mm)", "Mahal", "Dikey aks", "Dikey mesafe (cm)",
                "Yatay aks", "Yatay mesafe (cm)", "Aks konumu", "X", "Y"])
    for p in sonuc["noktalar"]:
        a = p["aks"]
        ws.append([p["ad"], p["tip_adi"], p.get("olcu"), p.get("cap"), p.get("mahal"), a.get("dikey"), a.get("dx_cm"),
                   a.get("yatay"), a.get("dy_cm"), a["metin"], round(p["x"], 2), round(p["y"], 2)])
    for col, w in zip("ABCDEFGHIJ", (10, 16, 11, 14, 24, 10, 16, 10, 16, 60)):
        ws.column_dimensions[col].width = w
    for row in ws.iter_rows(min_row=2):
        row[9].alignment = Alignment(wrap_text=True)

    ws = wb.create_sheet("Bilgi")
    for k, v in bilgi.items():
        ws.append([k, v])
    for u_ in sonuc.get("uyarilar") or []:
        ws.append(["Uyarı", u_])
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


# ------------------------------------------------------------------ DXF
def dxf(veri, esleme, kutu, birim, sonuc) -> bytes:
    import ezdxf

    roller = rol_dizisi(veri, esleme)
    k_cm = birim_cm(birim)
    doc = ezdxf.new("R2013")
    doc.header["$INSUNITS"] = {"mm": 4, "cm": 5, "m": 6}.get(birim, 5)
    msp = doc.modelspace()
    katmanlar = {"EKZ-ALTLIK-DUVAR": 8, "EKZ-ALTLIK-BETON": 8, "EKZ-ALTLIK-INCE": 9, "EKZ-AKS": 5,
                 "EKZ-NOKTA": 7, "EKZ-NOKTA-ETIKET": 7, "EKZ-AKS-OLCU": 3}
    for ad, renk in katmanlar.items():
        doc.layers.add(ad, color=renk)
    hedef = {"mimari_duvar": "EKZ-ALTLIK-DUVAR", "mimari_beton": "EKZ-ALTLIK-BETON", "mimari_ince": "EKZ-ALTLIK-INCE",
             None: "EKZ-ALTLIK-INCE", "aks_cizgisi": "EKZ-AKS"}
    for s in veri["seg"]:
        kat = hedef.get(roller[s[0]])
        if kat and (kutu_icinde(s[1], s[2], kutu) or kutu_icinde(s[3], s[4], kutu)):
            msp.add_line((s[1], s[2]), (s[3], s[4]), dxfattribs={"layer": kat})
    h = 15 / k_cm  # 15 cm yazı
    for a in sonuc["akslar"]["dikey"] + sonuc["akslar"]["yatay"]:
        for bx, by, br in a.get("balonlar", []):
            msp.add_circle((bx, by), br or 3 * h, dxfattribs={"layer": "EKZ-AKS"})
            msp.add_text(a["ad"], height=2 * h, dxfattribs={"layer": "EKZ-AKS"}).set_placement(
                (bx, by), align=ezdxf.enums.TextEntityAlignment.MIDDLE_CENTER)
    for sg, cap in zip(sonuc["boru"]["parcalar"], sonuc["boru"]["caplar"]):
        kat = f"EKZ-BORU-D{cap}" if cap else "EKZ-BORU-CAPSIZ"
        if kat not in doc.layers:
            doc.layers.add(kat, color=1 + (len(doc.layers) % 6))
        msp.add_line((sg[0], sg[1]), (sg[2], sg[3]), dxfattribs={"layer": kat})
    for p in sonuc["noktalar"]:
        msp.add_circle((p["x"], p["y"]), 8 / k_cm, dxfattribs={"layer": "EKZ-NOKTA"})
        msp.add_text(f"{p['ad']} {p['aks']['metin']}", height=h, dxfattribs={"layer": "EKZ-NOKTA-ETIKET"}).set_placement(
            (p["x"] + 12 / k_cm, p["y"] + 12 / k_cm))
        a = p["aks"]
        if a.get("dikey") is not None:
            ax = next(x["x"] for x in sonuc["akslar"]["dikey"] if x["ad"] == a["dikey"])
            msp.add_line((ax, p["y"]), (p["x"], p["y"]), dxfattribs={"layer": "EKZ-AKS-OLCU"})
        if a.get("yatay") is not None:
            ay = next(x["y"] for x in sonuc["akslar"]["yatay"] if x["ad"] == a["yatay"])
            msp.add_line((p["x"], ay), (p["x"], p["y"]), dxfattribs={"layer": "EKZ-AKS-OLCU"})
    akim = io.StringIO()
    doc.write(akim)
    return akim.getvalue().encode("utf-8")
