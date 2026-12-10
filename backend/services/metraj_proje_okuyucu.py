"""
Metraj listesi — "Projeden hesapla" okuma adımı (M3): DXF/DWG dosyasını okur, model alanındaki geometriyi ve
yazıları düzleştirir. Çap atama ve metraj üretimi bir sonraki adımdadır (M4); burada yalnızca okunur ve gösterilir.

Kurallar (gerçek TOKİ mekanik projelerinden):
- Yalnızca MODEL alanı okunur (paper space / layout değil).
- LINE, LWPOLYLINE, POLYLINE, ARC (+ blok dönüşümünden doğan ELLIPSE), TEXT, MTEXT ve INSERT'lerin ATTRIB'leri alınır.
- INSERT'ler özyinelemeli açılır (en çok 8 seviye): ekleme noktası, ölçek, dönme ve blok baz noktası ezdxf
  virtual_entities ile uygulanır; MINSERT dizileri tek tek açılır. Blok içi öğe "0" katmanındaysa INSERT'in
  katmanını devralır.
- Uzunluklar tam hesaplanır: doğru = uç noktalar arası, yay = r·θ, polyline yayları (bulge) = r·θ. Önizleme için
  yaylar parçalara bölünür; her parça yayın kendi payını (r·Δθ) taşır, yani parça uzunlukları toplamı yay boyudur.
- Yazı kodlaması: ezdxf'in okuyamadığı baytlar (surrogateescape) geri alınıp önce UTF-8, olmazsa cp1254 ile çözülür;
  cp1252 sanılmış Türkçe harfler (þ ð ý Þ Ð Ý) düzeltilir; "1?''" gibi bozuk kesirli çaplar çevredeki yazılara
  göre ½/¼/¾ yapılır ve "belirsiz" bayrağı konur.
- DWG yalnızca LibreDWG dwg2dxf kuruluysa çevrilir. Çeviri bazen yarım kalır: dosya EOF ile bitmiyorsa ya da model
  alanında hiç çizgi yoksa "dosya tam çevrilemedi" hatası verilir; yarım sonuçla devam edilmez.

Çıktı: (geometri, ozet). geometri → numpy dizileri + JSON (GridFS'e .npz olarak yazılır), ozet → Mongo belgesine.
"""
from __future__ import annotations

import io
import json
import math
import os
import re
import shutil
import subprocess
import tempfile
import unicodedata
from collections import Counter, defaultdict
from typing import Callable, Optional

MAX_DERINLIK = 8
YAY_ADIM = math.radians(10)          # önizleme parçası başına en çok 10°
ORNEK_YAZI = 6
DWG_ELLE_MESAJI = ("DWG dosyaları bu sunucuda okunamıyor. Dosyayı AutoCAD'de 'Farklı kaydet > DXF' ile kaydedip "
                   "yükleyin.")
EKSIK_CEVIRI_MESAJI = ("Dosya tam çevrilemedi: DWG → DXF çevirisi yarım kaldı ({neden}). Eksik çizimle metraj "
                       "üretilmez; dosyayı AutoCAD'de 'Farklı kaydet > DXF' ile kaydedip yükleyin.")


class OkumaHatasi(Exception):
    pass


# ------------------------------------------------------------------ DWG / DXF doğrulama

def dwg_mi(dosya_adi: str, veri: bytes) -> bool:
    return (dosya_adi or "").lower().endswith(".dwg") or veri[:4] == b"AC10"


def dwg2dxf_yolu() -> Optional[str]:
    """LibreDWG dwg2dxf aracı: DWG2DXF_PATH ortam değişkeni ya da PATH. Yoksa None."""
    yol = (os.environ.get("DWG2DXF_PATH") or "").strip()
    if yol and os.path.isfile(yol):
        return yol
    return shutil.which("dwg2dxf")


def _ikili_dxf(veri: bytes) -> bool:
    return veri[:22] == b"AutoCAD Binary DXF\r\n\x1a\x00"


def eof_ile_bitiyor(veri: bytes) -> bool:
    """Metin DXF'in son grubu '0 / EOF' mu? (İkili DXF için kontrol edilmez.)"""
    if _ikili_dxf(veri):
        return True
    son = veri[-256:].decode("latin-1", errors="replace").replace("\r", "").strip().split("\n")
    son = [s.strip() for s in son if s.strip()]
    return len(son) >= 2 and son[-1] == "EOF" and son[-2] == "0"


def dwg_cevir(veri: bytes, arac: Optional[str] = None, zaman_asimi: int = 900) -> bytes:
    """DWG baytlarını dwg2dxf ile DXF'e çevirir ve çıktının tam olduğunu (EOF) kontrol eder."""
    arac = arac or dwg2dxf_yolu()
    if not arac:
        raise OkumaHatasi(DWG_ELLE_MESAJI)
    with tempfile.TemporaryDirectory(prefix="metraj_dwg_") as d:
        giris = os.path.join(d, "girdi.dwg")
        cikis = os.path.join(d, "cikti.dxf")
        with open(giris, "wb") as f:
            f.write(veri)
        komut = [arac, "-y", "-o", cikis, giris]
        if arac.lower().endswith(".py"):  # testlerde sahte çevirici
            import sys
            komut = [sys.executable, arac, "-y", "-o", cikis, giris]
        try:
            subprocess.run(komut, capture_output=True, timeout=zaman_asimi, check=False)
        except subprocess.TimeoutExpired as e:
            raise OkumaHatasi(EKSIK_CEVIRI_MESAJI.format(neden="çeviri zaman aşımına uğradı")) from e
        if not os.path.isfile(cikis) or os.path.getsize(cikis) == 0:
            raise OkumaHatasi(EKSIK_CEVIRI_MESAJI.format(neden="çıktı dosyası oluşmadı"))
        with open(cikis, "rb") as f:
            dxf = f.read()
    if not eof_ile_bitiyor(dxf):
        raise OkumaHatasi(EKSIK_CEVIRI_MESAJI.format(neden="dosya EOF ile bitmiyor, ENTITIES bölümü yarım"))
    return dxf


# ------------------------------------------------------------------ yazı onarımı

_TR_1252 = str.maketrans({"þ": "ş", "ð": "ğ", "ý": "ı", "Þ": "Ş", "Ð": "Ğ", "Ý": "İ"})
_UNICODE_KACIS = re.compile(r"\\U\+([0-9A-Fa-f]{4})")
_BOZUK_KESIR = re.compile(r"(\d+)\s*[?\ufffd]\s*(\"|''|”|″)")
_KESIR = re.compile(r"(\d+)\s*([½¼¾])")
_TURKCE = set("çğıöşüÇĞİÖŞÜ")


def metin_onar(metin: str, kodlama: str) -> str:
    """ezdxf'in çözdüğü metni özgün baytlarından yeniden çözer (önce UTF-8, sonra cp1254)."""
    if not metin:
        return ""
    t = _UNICODE_KACIS.sub(lambda m: chr(int(m.group(1), 16)), metin)
    if any(0xDC80 <= ord(c) <= 0xDCFF for c in t) or any(ord(c) > 127 for c in t):
        try:
            ham = t.encode(kodlama or "cp1252", errors="surrogateescape")
        except (UnicodeEncodeError, LookupError):
            ham = None
        if ham is not None:
            for enc in ("utf-8", "cp1254"):
                try:
                    aday = ham.decode(enc)
                    break
                except UnicodeDecodeError:
                    continue
            else:
                aday = ham.decode("cp1254", errors="replace")
            t = aday
    # cp1252 ile okunmuş Türkçe (ş → þ): yalnızca Türkçe harf yoksa ve bu işaretler varsa düzelt
    if any(c in t for c in "þðýÞÐÝ") and not any(c in _TURKCE for c in t):
        t = t.translate(_TR_1252)
    return t.replace("\ufffd", "?")


def kesirleri_coz(yazilar: list) -> int:
    """Bozuk kesirli çapları ("1?''") aynı katmandaki en yakın sağlam kesirli yazıya göre düzeltir.

    yazilar: [li, x, y, h, rot, metin, belirsiz, ham] (yerinde değiştirilir). Belirsiz sayısını döndürür.
    """
    saglam = defaultdict(list)           # (li, tam sayı) → [(x, y, kesir)]
    genel = defaultdict(Counter)         # tam sayı → Counter(kesir)
    for t in yazilar:
        for m in _KESIR.finditer(t[5]):
            saglam[(t[0], m.group(1))].append((t[1], t[2], m.group(2)))
            genel[m.group(1)][m.group(2)] += 1
    say = 0
    for t in yazilar:
        if not _BOZUK_KESIR.search(t[5]):
            continue

        def degistir(m):
            tam = m.group(1)
            adaylar = saglam.get((t[0], tam))
            if adaylar:
                kesir = min(adaylar, key=lambda a: (a[0] - t[1]) ** 2 + (a[1] - t[2]) ** 2)[2]
            elif genel.get(tam):
                kesir = genel[tam].most_common(1)[0][0]
            else:
                kesir = "½"
            return f"{tam}{kesir}{m.group(2)}"

        t[7] = t[5]
        t[5] = _BOZUK_KESIR.sub(degistir, t[5])
        t[6] = 1
        say += 1
    return say


# ------------------------------------------------------------------ katman önerisi

def _ascii_buyuk(s: str) -> str:
    s = (s or "").replace("ı", "i").replace("İ", "I")
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode()
    return s.upper()


_BORU_DESEN = re.compile(r"GIDIS|DONUS|BORU|HAT(?!CH)|CAP")


def boru_olabilir(katman_adi: str) -> bool:
    return bool(_BORU_DESEN.search(_ascii_buyuk(katman_adi)))


_DUVAR_DESEN = re.compile(r"DUVAR|WALL|MIMARI|MIM[-_ ]|A-WALL|PERDE|KOLON|BETON")
_CAP_GIBI = re.compile(r"[\"”″Ø⌀]|DN\s*\d|\d\s*[½¼¾]|''|ø", re.IGNORECASE)


# ------------------------------------------------------------------ geometri

def _bulge_parcalari(x1, y1, x2, y2, b):
    """Bulge'lı polyline parçası → [(x1,y1,x2,y2,L)]; L parçanın gerçek (yay) uzunluğu."""
    c = math.hypot(x2 - x1, y2 - y1)
    if c == 0:
        return []
    if abs(b) < 1e-9:
        return [(x1, y1, x2, y2, c)]
    teta = 4 * math.atan(b)                       # işaretli; b > 0 saat yönünün tersi
    mx, my = (x1 + x2) / 2, (y1 + y2) / 2
    ux, uy = (x2 - x1) / c, (y2 - y1) / c
    k = (c / 2) * (1 - b * b) / (2 * b)           # kiriş ortasından sol normal boyunca merkez uzaklığı
    cx, cy = mx - uy * k, my + ux * k
    r = math.hypot(x1 - cx, y1 - cy)
    a0 = math.atan2(y1 - cy, x1 - cx)
    n = max(1, math.ceil(abs(teta) / YAY_ADIM))
    adim = teta / n
    pay = r * abs(teta) / n
    out = []
    px, py = x1, y1
    for i in range(1, n + 1):
        if i == n:
            qx, qy = x2, y2
        else:
            a = a0 + adim * i
            qx, qy = cx + r * math.cos(a), cy + r * math.sin(a)
        out.append((px, py, qx, qy, pay))
        px, py = qx, qy
    return out


def _yay_parcalari(cx, cy, r, a0, a1):
    """ARC (derece, saat yönü tersine) → parçalar; L = r·Δθ (tam)."""
    span = (a1 - a0) % 360.0
    if span == 0:
        span = 360.0
    teta = math.radians(span)
    n = max(1, math.ceil(teta / YAY_ADIM))
    pay = r * teta / n
    b = math.radians(a0)
    noktalar = [(cx + r * math.cos(b + teta * i / n), cy + r * math.sin(b + teta * i / n)) for i in range(n + 1)]
    return [(p[0], p[1], q[0], q[1], pay) for p, q in zip(noktalar, noktalar[1:])]


def _yol_parcalari(e, tol: float):
    """Genel yedek: ezdxf path düzleştirme (ince tolerans); L = kiriş."""
    from ezdxf import path as ezpath
    p = ezpath.make_path(e)
    nok = list(p.flattening(distance=tol))
    return [(a.x, a.y, b.x, b.y, math.hypot(b.x - a.x, b.y - a.y)) for a, b in zip(nok, nok[1:])
            if a.x != b.x or a.y != b.y]


def oku(veri: bytes, ilerleme: Optional[Callable[[int, str], None]] = None, dwg_kaynakli: bool = False):
    """DXF baytlarını okur. (geometri, ozet) döndürür; geometri: {seg: [[li,x1,y1,x2,y2,L]], txt, katmanlar, ...}."""
    from ezdxf import recover

    if veri[:4] == b"AC10":
        raise OkumaHatasi(DWG_ELLE_MESAJI)
    if not eof_ile_bitiyor(veri):
        if dwg_kaynakli:
            raise OkumaHatasi(EKSIK_CEVIRI_MESAJI.format(neden="dosya EOF ile bitmiyor"))
        raise OkumaHatasi("DXF dosyası eksik görünüyor: dosya EOF ile bitmiyor (yükleme ya da kayıt yarım kalmış "
                          "olabilir). Dosyayı yeniden kaydedip yükleyin.")
    try:
        doc, _aud = recover.read(io.BytesIO(veri))
    except Exception as e:
        raise OkumaHatasi(f"DXF dosyası okunamadı: {e}") from e
    kodlama = getattr(doc, "encoding", None) or "cp1252"

    katmanlar: list[str] = []
    kidx: dict[str, int] = {}

    def li(ad: str) -> int:
        i = kidx.get(ad)
        if i is None:
            i = kidx[ad] = len(katmanlar)
            katmanlar.append(ad)
        return i

    seg: list = []
    txt: list = []
    oge = Counter()          # katman → öğe sayısı (çizgi/yay/polyline/yazı)
    uzunluk = defaultdict(float)
    blok_icinden = Counter()
    hatali = Counter()       # okunamayan öğe türleri (sessizce atlanmaz, özette bildirilir)
    sayac_oge = [0]          # her çizim öğesine (LINE, polyline, yay…) bir numara: seg[6]
    kapali_ogeler: list = []  # kapalı polyline öğeleri (sembol / cihaz şekli adayı)
    lider: list = []         # kılavuz çizgileri: [li, ok_x, ok_y, kuyruk_x, kuyruk_y]

    def katman(e, ust):
        ad = e.dxf.get("layer", "0") or "0"
        return ust if (ad == "0" and ust) else ad

    def parcalar_ekle(kat, parcalar, derinlik, kapali=False):
        if not parcalar:
            return
        i = li(kat)
        oid = sayac_oge[0]
        sayac_oge[0] += 1
        if kapali:
            kapali_ogeler.append(oid)
        for x1, y1, x2, y2, L in parcalar:
            seg.append([i, x1, y1, x2, y2, L, oid])
            uzunluk[kat] += L
        oge[kat] += 1
        if derinlik:
            blok_icinden[kat] += 1

    def yazi_ekle(e, kat, metin):
        metin = metin_onar((metin or "").strip(), kodlama).strip()
        if not metin:
            return
        t = e.dxftype()
        try:
            if t == "MTEXT":
                p = e.dxf.insert
                h = float(e.dxf.get("char_height", 1.0) or 1.0)
                rot = float(e.get_rotation())
            else:
                h = float(e.dxf.get("height", 1.0) or 1.0)
                rot = float(e.dxf.get("rotation", 0.0) or 0.0)
                p = e.dxf.insert
                if (e.dxf.get("halign", 0) or e.dxf.get("valign", 0)) and e.dxf.hasattr("align_point"):
                    p = e.dxf.align_point
                p = e.ocs().to_wcs(p)
        except Exception:
            return
        i = li(kat)
        txt.append([i, float(p[0]), float(p[1]), h, rot, metin[:200], 0, ""])
        oge[kat] += 1

    def isle(e, ust, derinlik):
        t = e.dxftype()
        kat = katman(e, ust)
        if t == "LINE":
            s, b = e.dxf.start, e.dxf.end
            L = math.hypot(b.x - s.x, b.y - s.y)
            if L > 0:
                parcalar_ekle(kat, [(s.x, s.y, b.x, b.y, L)], derinlik)
        elif t == "ARC":
            ocs = e.ocs()
            if ocs.uz.isclose((0, 0, 1)):
                c = e.dxf.center
                parcalar_ekle(kat, _yay_parcalari(c.x, c.y, e.dxf.radius, e.dxf.start_angle, e.dxf.end_angle), derinlik)
            else:  # ters çevrilmiş (aynalanmış) yay: WCS'e çevirip tam uzunluk
                r = e.dxf.radius
                span = math.radians((e.dxf.end_angle - e.dxf.start_angle) % 360.0 or 360.0)
                p = _yol_parcalari(e, max(r * 1e-4, 1e-6))
                kiris = sum(q[4] for q in p) or 1
                parcalar_ekle(kat, [(a, b, c, d, L * r * span / kiris) for a, b, c, d, L in p], derinlik)
        elif t == "LWPOLYLINE":
            ocs = e.ocs()
            elev = e.dxf.get("elevation", 0.0)
            nok = []
            for x, y, b in e.get_points("xyb"):
                w = ocs.to_wcs((x, y, elev))
                nok.append((w.x, w.y, float(b)))
            kapali = bool(e.closed) or (len(nok) > 3 and math.isclose(nok[0][0], nok[-1][0], abs_tol=1e-9)
                                        and math.isclose(nok[0][1], nok[-1][1], abs_tol=1e-9))
            if e.closed and len(nok) > 1:
                nok.append(nok[0])
            ayna = not ocs.uz.isclose((0, 0, 1))
            p = []
            for (x1, y1, b), (x2, y2, _b) in zip(nok, nok[1:]):
                p.extend(_bulge_parcalari(x1, y1, x2, y2, -b if ayna else b))
            parcalar_ekle(kat, p, derinlik, kapali)
        elif t == "POLYLINE":
            if e.is_poly_face_mesh or e.is_polygon_mesh:
                return
            if e.is_2d_polyline:
                ocs = e.ocs()
                ayna = not ocs.uz.isclose((0, 0, 1))
                nok = []
                for v in e.vertices:
                    w = ocs.to_wcs(v.dxf.location)
                    nok.append((w.x, w.y, -(v.dxf.get("bulge", 0) or 0) if ayna else (v.dxf.get("bulge", 0) or 0)))
            else:
                nok = [(v.dxf.location.x, v.dxf.location.y, 0) for v in e.vertices]
            kapali = bool(e.is_closed)
            if e.is_closed and len(nok) > 1:
                nok.append(nok[0])
            p = []
            for (x1, y1, b), (x2, y2, _b) in zip(nok, nok[1:]):
                p.extend(_bulge_parcalari(x1, y1, x2, y2, b))
            parcalar_ekle(kat, p, derinlik, kapali)
        elif t == "ELLIPSE" and derinlik:   # eşit olmayan ölçekli blok içindeki yay
            try:
                tol = max(float(e.dxf.major_axis.magnitude) * 1e-5, 1e-6)
                parcalar_ekle(kat, _yol_parcalari(e, tol), derinlik)
            except Exception:
                pass
        elif t in ("TEXT", "ATTRIB"):
            yazi_ekle(e, kat, e.plain_text())
        elif t == "MTEXT":
            yazi_ekle(e, kat, e.plain_text(split=False).replace("\n", " "))
        elif t == "LEADER":
            v = list(e.vertices)
            if len(v) >= 2:
                lider.append([li(kat), v[0][0], v[0][1], v[-1][0], v[-1][1]])
        elif t in ("MULTILEADER", "MLEADER"):
            for ld in e.context.leaders:
                uc = ld.last_leader_point
                for ln in ld.lines:
                    if ln.vertices:
                        lider.append([li(kat), ln.vertices[0][0], ln.vertices[0][1], uc[0], uc[1]])
            for v in e.virtual_entities():
                if v.dxftype() == "MTEXT":
                    yazi_ekle(v, katman(v, kat), v.plain_text(split=False).replace("\n", " "))
        elif t == "INSERT":
            if derinlik >= MAX_DERINLIK:
                return
            if e.mcount > 1:
                for tek in e.multi_insert():
                    isle(tek, ust, derinlik)
                return
            for a in getattr(e, "attribs", []) or []:
                if not a.is_invisible:
                    yazi_ekle(a, katman(a, kat), a.plain_text())
            try:
                alt = list(e.virtual_entities())
            except Exception:
                hatali["INSERT"] += 1
                return
            for v in alt:
                try:
                    isle(v, kat, derinlik + 1)
                except Exception:
                    hatali[v.dxftype()] += 1

    varliklar = list(doc.modelspace())
    toplam = max(1, len(varliklar))
    son = -1
    for n, e in enumerate(varliklar):
        try:
            isle(e, None, 0)
        except Exception:
            hatali[e.dxftype()] += 1
        if ilerleme:
            y = n * 100 // toplam
            if y != son:
                son = y
                ilerleme(y, "isleniyor")

    if not seg:
        if dwg_kaynakli:
            raise OkumaHatasi(EKSIK_CEVIRI_MESAJI.format(neden="model alanında hiç çizgi yok"))
        raise OkumaHatasi("Model alanında okunabilir çizgi bulunamadı. Çizim yalnızca kağıt alanında (layout) "
                          "olabilir; model alanına taşıyıp yeniden kaydedin.")

    belirsiz = kesirleri_coz(txt)
    xs = [v for s in seg for v in (s[1], s[3])] + [t[1] for t in txt]
    ys = [v for s in seg for v in (s[2], s[4])] + [t[2] for t in txt]
    bbox = [min(xs), min(ys), max(xs), max(ys)]

    # katman özeti
    yazilar = defaultdict(list)
    for t in txt:
        yazilar[t[0]].append(t[5])
    ozet_katman = []
    for i, ad in enumerate(katmanlar):
        ys_ = yazilar.get(i, [])
        benzersiz = list(dict.fromkeys(ys_))
        once = [y for y in benzersiz if _CAP_GIBI.search(y)] + [y for y in benzersiz if not _CAP_GIBI.search(y)]
        ozet_katman.append({
            "ad": ad,
            "oge": oge[ad],
            "cizgi_parca": 0,
            "yazi": len(ys_),
            "uzunluk": round(uzunluk[ad], 4),
            "blok_icinden": blok_icinden[ad],
            "ornek_yazilar": once[:ORNEK_YAZI],
            "boru_olabilir": boru_olabilir(ad),
        })
    for s in seg:
        ozet_katman[s[0]]["cizgi_parca"] += 1

    ozet = {
        "katmanlar": ozet_katman,
        "bbox": bbox,
        "birim_kodu": int(doc.header.get("$INSUNITS", 0) or 0),
        "kodlama": kodlama,
        "dxf_surumu": doc.dxfversion,
        "eleman": {"parca": len(seg), "yazi": len(txt), "katman": len(katmanlar)},
        "belirsiz_yazi": belirsiz,
        "okunamayan": dict(hatali),
        "belirsiz_ornekler": [{"metin": t[5], "ham": t[7], "katman": katmanlar[t[0]]} for t in txt if t[6]][:20],
        "olcu_onerisi": olcu_onerisi(seg, katmanlar, bbox),
    }
    ozet["lider_sayisi"] = len(lider)
    ozet["kapali_oge_sayisi"] = len(kapali_ogeler)
    geometri = {"katmanlar": katmanlar, "seg": seg, "txt": txt, "bbox": bbox, "kapali_ogeler": kapali_ogeler,
                "lider": lider}
    return geometri, ozet


# ------------------------------------------------------------------ birim doğrulama ölçüsü

INSUNITS_KATSAYI = {1: 0.0254, 2: 0.3048, 4: 0.001, 5: 0.01, 6: 1.0, 14: 0.1}


def tahmini_katsayi(birim_kodu: int) -> float:
    """$INSUNITS'ten tahmin (güvenilmez); bilinmiyorsa TOKİ alışkanlığı: 1 birim = 1 cm."""
    return INSUNITS_KATSAYI.get(int(birim_kodu or 0), 0.01)


def olcu_onerisi(seg, katmanlar, bbox) -> Optional[dict]:
    """Kullanıcıya 'sahada kaç metre?' diye sorulacak bir çizgi: duvar benzeri katmanlarda, eksene paralel,
    uzunlukları arasında üst çeyrekte bir LINE parçası (tek parçalı öğe)."""
    diag = math.hypot(bbox[2] - bbox[0], bbox[3] - bbox[1]) or 1
    duvar = {i for i, ad in enumerate(katmanlar) if _DUVAR_DESEN.search(_ascii_buyuk(ad))}

    def aday(katman_kumesi):
        out = []
        for s in seg:
            if katman_kumesi is not None and s[0] not in katman_kumesi:
                continue
            dx, dy = abs(s[3] - s[1]), abs(s[4] - s[2])
            L = math.hypot(dx, dy)
            if L < diag / 400 or L > diag / 2:
                continue
            if min(dx, dy) > L * 0.002:     # eksene paralel değil
                continue
            if abs(L - s[5]) > 1e-6 * max(L, 1):  # yay parçası
                continue
            out.append((L, s))
        return out

    adaylar = aday(duvar) if duvar else []
    if len(adaylar) < 3:
        adaylar = aday(None)
    if not adaylar:
        return None
    adaylar.sort(key=lambda a: a[0])
    L, s = adaylar[int(len(adaylar) * 0.75)]
    return {"katman": katmanlar[s[0]], "x1": s[1], "y1": s[2], "x2": s[3], "y2": s[4], "uzunluk": round(L, 4)}


# ------------------------------------------------------------------ önizleme (sadeleştirilmiş)

ONIZLEME_PARCA_SINIRI = 150_000
ONIZLEME_YAZI_SINIRI = 40_000


def onizleme_olustur(geometri: dict) -> dict:
    """İstemci tuvali için sadeleştirilmiş çizim: koordinatlar bbox'a göre tamsayıya indirgenir. Parça sayısı sınırı
    aşılırsa en uzun parçalar tutulur (telefonda akıcı çizim için); atlanan sayısı bildirilir, uzunluk hesabına
    dahildir."""
    import numpy as np
    x0, y0, x1, y1 = geometri["bbox"]
    diag = math.hypot(x1 - x0, y1 - y0) or 1
    q = diag / 1_000_000                     # tamsayı birimi
    seg = geometri["seg"]
    if len(seg) > ONIZLEME_PARCA_SINIRI:
        dizi = np.asarray([[s[1], s[2], s[3], s[4]] for s in seg])
        boy = np.hypot(dizi[:, 2] - dizi[:, 0], dizi[:, 3] - dizi[:, 1])
        tut = np.argpartition(-boy, ONIZLEME_PARCA_SINIRI)[:ONIZLEME_PARCA_SINIRI]
        secili = [seg[i] for i in sorted(tut.tolist())]
    else:
        secili = seg
    katman_seg = defaultdict(list)
    for s in secili:
        katman_seg[s[0]].extend((round((s[1] - x0) / q), round((s[2] - y0) / q),
                                 round((s[3] - x0) / q), round((s[4] - y0) / q)))
    yazilar = sorted(geometri["txt"], key=lambda t: -t[3])[:ONIZLEME_YAZI_SINIRI]
    return {
        "bbox": [x0, y0, x1, y1],
        "q": q,
        "katmanlar": geometri["katmanlar"],
        "seg": {str(k): v for k, v in katman_seg.items()},
        "txt": [[t[0], round((t[1] - x0) / q), round((t[2] - y0) / q), round(t[3] / q), round(t[4], 1), t[5], t[6]]
                for t in yazilar],
        "atlanan_parca": len(seg) - len(secili),
    }


# ------------------------------------------------------------------ saklama (npz) ve alan özeti

def geometri_paketle(geometri: dict) -> bytes:
    import numpy as np
    seg = np.asarray(geometri["seg"], dtype=np.float64).reshape(-1, 7)
    meta = json.dumps({"katmanlar": geometri["katmanlar"], "txt": geometri["txt"], "bbox": geometri["bbox"],
                       "kapali_ogeler": geometri.get("kapali_ogeler", []), "lider": geometri.get("lider", [])},
                      ensure_ascii=False).encode("utf-8")
    buf = io.BytesIO()
    np.savez_compressed(buf, seg=seg, meta=np.frombuffer(meta, dtype=np.uint8))
    return buf.getvalue()


def geometri_ac(paket: bytes) -> dict:
    import numpy as np
    z = np.load(io.BytesIO(paket), allow_pickle=False)
    meta = json.loads(z["meta"].tobytes().decode("utf-8"))
    seg = z["seg"]
    if seg.shape[1] == 6:  # öğe numarası olmayan eski okuma: her parça kendi öğesi
        seg = np.hstack([seg, np.arange(len(seg), dtype=np.float64).reshape(-1, 1)])
    meta.setdefault("kapali_ogeler", [])
    meta.setdefault("lider", [])
    return {"seg": seg, **meta}


def alan_ozeti(geometri: dict, alanlar: list) -> dict:
    """Katman başına plan alanlarındaki uzunluk (şema alanları hariç) ve şema alanlarındaki yazı sayısı.
    Bir parça orta noktası hangi alandaysa oraya sayılır; şema alanı plan alanına göre önceliklidir."""
    import numpy as np
    seg = geometri["seg"]
    katmanlar = geometri["katmanlar"]
    n = len(katmanlar)
    if not len(seg):
        return {}
    mx = (seg[:, 1] + seg[:, 3]) / 2
    my = (seg[:, 2] + seg[:, 4]) / 2

    def icinde(x, y, tur):
        m = np.zeros(len(x), dtype=bool)
        for a in alanlar:
            if a["tur"] == tur:
                k = a["kutu"]
                m |= (x >= k[0]) & (x <= k[2]) & (y >= k[1]) & (y <= k[3])
        return m

    sema = icinde(mx, my, "sema")
    plan = icinde(mx, my, "plan") & ~sema
    li = seg[:, 0].astype(int)
    plan_uz = np.bincount(li[plan], weights=seg[plan, 5], minlength=n)
    sema_uz = np.bincount(li[sema], weights=seg[sema, 5], minlength=n)
    txt = geometri["txt"]
    if txt:
        tx = np.array([t[1] for t in txt])
        ty = np.array([t[2] for t in txt])
        tli = np.array([t[0] for t in txt], dtype=int)
        tsema = icinde(tx, ty, "sema")
        sema_yazi = np.bincount(tli[tsema], minlength=n)
    else:
        sema_yazi = np.zeros(n, dtype=int)
    return {
        ad: {"plan_uzunluk": round(float(plan_uz[i]), 4),       # çizim birimi (× birim katsayısı = m)
             "sema_uzunluk": round(float(sema_uz[i]), 4),
             "sema_yazi": int(sema_yazi[i])}
        for i, ad in enumerate(katmanlar)
    }
