"""
DXF okuma ve düzleştirme (Faz 5 — DXF'ten metraj ve konum).

Çıktı (sıkıştırılmış JSON olarak önbelleğe yazılır; çizim birimindedir):
    {
      "surum": 1,
      "katmanlar": ["0", "RAST-PIS-BORU", ...],      # indeksle başvurulur
      "seg":  [[li, x1, y1, x2, y2], ...],             # LINE / (LW)POLYLINE / ARC / SPLINE parçaları
      "txt":  [[li, x, y, h, rot, metin], ...],         # TEXT / MTEXT / ATTRIB (x, y = yazının tahmini merkezi)
      "cir":  [[li, x, y, r], ...],                     # CIRCLE
      "pol":  [[li, [x, y, x, y, ...]], ...],           # kapalı ve az köşeli çokgenler (sembol tespiti: kare, altıgen)
      "ins":  [[li, x, y, blok_adi], ...],              # INSERT ekleme noktaları (sembol blokları)
      "sayac": {katman: {"seg": n, "txt": n, "cir": n, "ins": n}},
      "bbox": [xmin, ymin, xmax, ymax],
      "birim_kodu": $INSUNITS
    }

Kurallar:
- ezdxf.recover ile okunur (bozuk DXF'lere dayanıklı).
- INSERT blokları virtual_entities ile iç içe açılır (derinlik sınırı 8); blok içindeki "0" katmanı
  ana INSERT'in katmanını alır. INSERT'e bağlı ATTRIB'ler yazı olarak eklenir.
- DIMENSION, HATCH, görüntü vb. alınmaz.
"""
from __future__ import annotations

import io
import math
from typing import Callable, Optional

DWG_MESAJI = (
    "DWG dosyaları sunucuda okunamıyor. Dosyayı AutoCAD'de açıp \"Farklı Kaydet → DXF\" "
    "(ör. AutoCAD 2013 DXF) ile kaydedin ve DXF dosyasını yükleyin."
)

_ARC_TOL = 1.0          # yay düzleştirme sapması (çizim birimi)
_MAX_DERINLIK = 8
_SEMBOL_MAX_KOSE = 12


def dwg_mi(dosya_adi: str, veri: bytes) -> bool:
    if (dosya_adi or "").lower().endswith(".dwg"):
        return True
    return veri[:4] == b"AC10"  # DWG imzası (AC1015, AC1018, ...)


class DxfOkumaHatasi(Exception):
    pass


def _r(v: float) -> float:
    return round(float(v), 3)


def oku(veri: bytes, ilerleme: Optional[Callable[[int], None]] = None) -> dict:
    """DXF baytlarını düzleştirilmiş geometri sözlüğüne çevirir."""
    import ezdxf
    from ezdxf import recover, path as ezpath

    if veri[:4] == b"AC10":
        raise DxfOkumaHatasi(DWG_MESAJI)
    try:
        doc, auditor = recover.read(io.BytesIO(veri))
    except Exception as e:  # ezdxf.DXFStructureError vb.
        raise DxfOkumaHatasi(f"DXF dosyası okunamadı: {e}") from e

    msp = doc.modelspace()
    katmanlar: list[str] = []
    kidx: dict[str, int] = {}
    sayac: dict[str, dict] = {}

    def li(ad: str) -> int:
        i = kidx.get(ad)
        if i is None:
            i = len(katmanlar)
            kidx[ad] = i
            katmanlar.append(ad)
            sayac[ad] = {"seg": 0, "txt": 0, "cir": 0, "ins": 0}
        return i

    seg: list = []
    txt: list = []
    cir: list = []
    pol: list = []
    ins: list = []

    def katman(e, ust: Optional[str]) -> str:
        ad = e.dxf.get("layer", "0") or "0"
        if ad == "0" and ust:
            return ust
        return ad

    def yazi_ekle(e, kat: str, metin: str):
        metin = (metin or "").strip()
        if not metin:
            return
        try:
            h = float(e.dxf.get("char_height" if e.dxftype() == "MTEXT" else "height", 1.0) or 1.0)
        except Exception:
            h = 1.0
        rot = 0.0
        try:
            if e.dxftype() == "MTEXT":
                rot = float(e.get_rotation())
            else:
                rot = float(e.dxf.get("rotation", 0.0) or 0.0)
        except Exception:
            pass
        try:
            p = e.dxf.insert
            if e.dxftype() in ("TEXT", "ATTRIB"):
                halign = e.dxf.get("halign", 0)
                valign = e.dxf.get("valign", 0)
                if (halign or valign) and e.dxf.hasattr("align_point"):
                    p = e.dxf.align_point
                p = e.ocs().to_wcs(p)
                # Sol-alt hizalı yazının merkezini tahmin et
                if not (halign or valign):
                    uzun = 0.6 * h * len(metin)
                    a = math.radians(rot)
                    p = (p[0] + math.cos(a) * uzun / 2 - math.sin(a) * h / 2,
                         p[1] + math.sin(a) * uzun / 2 + math.cos(a) * h / 2)
        except Exception:
            return
        i = li(kat)
        sayac[kat]["txt"] += 1
        txt.append([i, _r(p[0]), _r(p[1]), _r(h), _r(rot), metin[:200]])

    def yol_ekle(e, kat: str):
        try:
            p = ezpath.make_path(e)
            noktalar = list(p.flattening(distance=_ARC_TOL))
        except Exception:
            return
        if len(noktalar) < 2:
            return
        i = li(kat)
        for a, b in zip(noktalar, noktalar[1:]):
            if a.x == b.x and a.y == b.y:
                continue
            seg.append([i, _r(a.x), _r(a.y), _r(b.x), _r(b.y)])
            sayac[kat]["seg"] += 1
        # Kapalı küçük çokgenleri sembol tespiti için ayrıca sakla
        kapali = False
        try:
            kapali = bool(e.closed) if e.dxftype() == "LWPOLYLINE" else bool(e.is_closed)
        except Exception:
            kapali = noktalar[0].isclose(noktalar[-1])
        if not kapali and len(noktalar) > 3 and noktalar[0].isclose(noktalar[-1], abs_tol=1e-6):
            kapali = True
        if kapali and e.dxftype() in ("LWPOLYLINE", "POLYLINE"):
            koseler = noktalar[:-1] if noktalar[0].isclose(noktalar[-1]) else noktalar
            if 3 <= len(koseler) <= _SEMBOL_MAX_KOSE:
                pol.append([i, [_r(v) for q in koseler for v in (q.x, q.y)]])

    def isle(e, ust: Optional[str], derinlik: int):
        t = e.dxftype()
        kat = katman(e, ust)
        if t == "LINE":
            s, b = e.dxf.start, e.dxf.end
            if s.x == b.x and s.y == b.y:
                return
            i = li(kat)
            seg.append([i, _r(s.x), _r(s.y), _r(b.x), _r(b.y)])
            sayac[kat]["seg"] += 1
        elif t in ("LWPOLYLINE", "POLYLINE", "ARC", "ELLIPSE", "SPLINE"):
            if t == "POLYLINE" and (e.is_poly_face_mesh or e.is_polygon_mesh):
                return
            yol_ekle(e, kat)
        elif t == "CIRCLE":
            try:
                c = e.ocs().to_wcs(e.dxf.center)
            except Exception:
                c = e.dxf.center
            i = li(kat)
            cir.append([i, _r(c[0]), _r(c[1]), _r(e.dxf.radius)])
            sayac[kat]["cir"] += 1
        elif t == "TEXT" or t == "ATTRIB":
            yazi_ekle(e, kat, e.plain_text())
        elif t == "MTEXT":
            yazi_ekle(e, kat, e.plain_text(split=False).replace("\n", " "))
        elif t == "INSERT":
            if derinlik >= _MAX_DERINLIK:
                return
            try:
                p = e.dxf.insert
                i = li(kat)
                ins.append([i, _r(p.x), _r(p.y), e.dxf.name])
                sayac[kat]["ins"] += 1
            except Exception:
                pass
            for a in getattr(e, "attribs", []) or []:
                if not a.is_invisible:
                    yazi_ekle(a, katman(a, kat), a.plain_text())
            try:
                for v in e.virtual_entities():
                    isle(v, kat, derinlik + 1)
            except Exception:
                pass

    varliklar = list(msp)
    toplam = max(1, len(varliklar))
    son = -1
    for n, e in enumerate(varliklar):
        try:
            isle(e, None, 0)
        except Exception:
            continue
        if ilerleme:
            yuzde = int(n * 100 / toplam)
            if yuzde != son:
                son = yuzde
                ilerleme(yuzde)

    xs = [v for s in seg for v in (s[1], s[3])] + [t[1] for t in txt] + [c[1] for c in cir]
    ys = [v for s in seg for v in (s[2], s[4])] + [t[2] for t in txt] + [c[2] for c in cir]
    bbox = [min(xs), min(ys), max(xs), max(ys)] if xs else [0, 0, 1, 1]
    return {
        "surum": 1,
        "katmanlar": katmanlar,
        "seg": seg, "txt": txt, "cir": cir, "pol": pol, "ins": ins,
        "sayac": sayac,
        "bbox": [_r(v) for v in bbox],
        "birim_kodu": int(doc.header.get("$INSUNITS", 0) or 0),
    }


def birim_onerisi(birim_kodu: int) -> str:
    """$INSUNITS → cm/mm/m önerisi (4 = mm, 5 = cm, 6 = m); bilinmiyorsa cm."""
    return {4: "mm", 5: "cm", 6: "m"}.get(birim_kodu, "cm")
