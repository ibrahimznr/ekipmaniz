"""
Metraj — "Projeden hesapla" M4: okunan geometriden (services/metraj_proje_okuyucu.py) metraj kalemleri üretimi.

Hiçbir sonuç kendiliğinden listeye yazılmaz; bu modül yalnızca hesaplar. Listeye yazma: routers/metraj_hesap.py
(`aktar`, kullanıcı "Onayla ve metraja aktar" dediğinde).

Akış
  1) Parça ataması: katman eşlemesi (boru / mimari / sembol / yok) → alan bazlı eşleme ("bu katman şu dikdörtgen
     içinde boru") → tek tek öğe ataması (önizlemede seçilen çizgi). Şema alanları ve (tanımlıysa) plan alanları
     dışındaki parçalar uzunluğa girmez. Kapalı polyline'lar (sembol/cihaz şekli) boru sayılmaz.
  2) Hat zincirleri (boru grubu = malzeme + sistem + ×2 başına):
       - uç noktalar `uc_tol_cm` (1 cm) içinde birleşir;
       - bir ucun başka parçanın ORTASINA değdiği yer T noktasıdır: o parça bölünür;
       - çapraz geçişlerdeki küçük boşluklar (≤ `bosluk_cm`, 3 cm; aynı doğrultudaki iki serbest uç) kapatılır,
         boşluk boyu da sayılır;
       - zincir derecesi 2 olmayan düğümlerde (uç, T) biter; 4 köşeli kapalı döngüler (çizgiyle çizilmiş
         dikdörtgen) sembol sayılır.
  3) Çap: etiket biçimleri 1" 1¼" 1¼'' 1 1/4" 2 1/2 2½'' DN50 Ø26 Ø110 ve "80547 Watt-2''" (yük ayrıca).
       - kılavuz çizgili etiket → ok ucunun değdiği zincir;
       - değilse en yakın ve zincire BAKAN parça (dik izdüşüm parçanın üstünde); arada başka zincir varsa aday
         atlanır; yazı doğrultusu boruya paralelse öncelikli;
       - bir zincirde farklı çaplı etiketler varsa zincir, etiketlere zincir boyunca yakınlığa göre bölünür;
       - etiketsiz zincir aynı doğrultudaki komşu zincirden çap devralır (güven orta); olmazsa ÇAP BELİRSİZ.
  4) Güven: etiket → yüksek, devralma → orta, elle → düşük.
  5) Yük kontrolü (Watt): T noktasında en büyük yük giren sayılır; çıkanların toplamı tutmuyorsa uyarı.
  6) Düşey kolonlar (form), semboller (miktarsız, ölçülemez), fittings tahmini (dirsek / te / redüksiyon).
"""
from __future__ import annotations

import math
import re
from collections import Counter, defaultdict

from services.dxf_metraj.geometri import BirlesimKumesi, Izgara, kesisir, nokta_parca_mesafe
from services.metraj_cap import cap_inc, cap_sira_anahtari, normalize_cap
from services.metraj_proje_okuyucu import _ascii_buyuk, boru_olabilir

ESLEME_TURLERI = ("boru", "mimari", "sembol", "yok")
SEMBOL_TURLERI = {"kollektor": "Kollektör", "denge_kabi": "Denge kabı", "hava_ayirici": "Hava ayırıcı",
                  "esanjor": "Eşanjör", "diger": "Cihaz"}
SEMBOL_BIRIM = {"kollektor": "m"}
VARSAYILAN_AYARLAR = {"uc_tol_cm": 1.0, "bosluk_cm": 3.0, "etiket_mesafe_cm": 75.0, "kat_yuksekligi": 2.91,
                      "yuk_tol_yuzde": 1.0}
SISTEM_MALZEME = {"Isıtma": "Siyah çelik boru", "Temiz Su": "PPRC boru", "Pis Su": "PVC pis su borusu",
                  "Yağmur Suyu": "PVC pis su borusu", "Yangın": "Siyah çelik boru", "Doğalgaz": "Siyah çelik boru",
                  "Havalandırma": "Spiro kanal"}
GUVEN_SIRA = {"düşük": 0, "orta": 1, "yüksek": 2}

_MIMARI = re.compile(r"DUVAR|WALL|MIMARI|MIM[-_ ]|^A[-_]|PERDE|BETON|AKS|KAPI|PENCERE|MERDIVEN|MAHAL|TARAMA|HATCH"
                     r"|MOBILYA|DOSEME|OLCU|DIM|ANTET|CERCEVE")
_SEMBOL = re.compile(r"KOLLEKT|DENGE|ESANJOR|HAVA AYIRICI|TANK|KAZAN|POMPA|RADYATOR|CIHAZ|SEMBOL|BOYLER|GENLESME")


# ------------------------------------------------------------------ etiket çözümleme

_YUK = re.compile(r"(\d[\d.]*(?:,\d+)?)\s*(kW|kcal/h|kcal|Watt|W)\b", re.I)
_TIRNAK = r"(?:\"|''|”|″|´´|’’|“)"
_INC_TIRNAKLI = re.compile(r"(?<![\d/])(\d+\s+\d+/\d+|\d+\s*[½¼¾]|\d+/\d+|[½¼¾]|\d+(?:[.,]\d+)?)\s*" + _TIRNAK)
_INC_YALIN = re.compile(r"(?<![\d/.,])(\d+\s+\d/\d|\d+\s*[½¼¾])(?![\d/])")
_DN = re.compile(r"\bDN\s*(\d{1,4})\b", re.I)
_CAP_MM = re.compile(r"[Øø⌀∅]\s*(\d{1,4}(?:[.,]\d+)?)(?!\s*(?:\d|/|" + _TIRNAK + r"|[½¼¾]))")
_KOLON_ETIKET = re.compile(r"^\s*([A-ZÇĞİÖŞÜ]{1,3}\s*-?\s*\d{1,3}[A-Z]?)\b")


def _yuk_w(sayi: str, birim: str) -> float:
    s = sayi.replace(".", "").replace(",", ".") if ("," in sayi or sayi.count(".") > 1
                                                    or re.fullmatch(r"\d{1,3}\.\d{3}", sayi)) else sayi
    v = float(s)
    b = birim.lower()
    if b == "kw":
        return v * 1000
    if b.startswith("kcal"):
        return v * 1.163
    return v


def etiket_cozumle(metin: str):
    """Yazıdan (çap, yük_W) çıkarır; çap normalize edilmiş biçimde (1¼", DN50, Ø110) ya da None."""
    t = (metin or "").replace("%%c", "Ø").replace("%%C", "Ø")
    yuk = None
    m = _YUK.search(t)
    if m:
        try:
            yuk = round(_yuk_w(m.group(1), m.group(2)), 1)
        except ValueError:
            yuk = None
        t = t[:m.start()] + " " + t[m.end():]
    cap = None
    m = _INC_TIRNAKLI.search(t)
    if m:
        aday = normalize_cap(m.group(1).strip() + '"')
        v = cap_inc(aday)
        if v and 0.12 <= v <= 24:
            cap = aday
    if cap is None:
        m = _INC_YALIN.search(t)
        if m:
            aday = normalize_cap(m.group(1).strip() + '"')
            v = cap_inc(aday)
            if v and 0.12 <= v <= 24:
                cap = aday
    if cap is None:
        m = _DN.search(t)
        if m and 6 <= int(m.group(1)) <= 1200:
            cap = f"DN{int(m.group(1))}"
    if cap is None:
        m = _CAP_MM.search(t)
        if m:
            v = float(m.group(1).replace(",", "."))
            if 6 <= v <= 1600:
                cap = normalize_cap(f"Ø{m.group(1)}")
    return cap, yuk


# ------------------------------------------------------------------ katman önerisi

def katman_onerisi(ad: str, sistem: str) -> dict:
    a = _ascii_buyuk(ad)
    if _SEMBOL.search(a):
        return {"tur": "sembol"}
    if boru_olabilir(ad):
        return {"tur": "boru", "malzeme": SISTEM_MALZEME.get(sistem, "Siyah çelik boru"), "sistem": sistem,
                "cift": False}
    if _MIMARI.search(a):
        return {"tur": "mimari"}
    return {"tur": "yok"}


def esleme_hazirla(katmanlar: list, sablon: dict, sistem: str) -> dict:
    """Her katman için: şablonda varsa o (kaynak 'sablon'), yoksa addan öneri (kaynak 'oneri')."""
    out = {}
    for ad in katmanlar:
        if ad in (sablon or {}):
            out[ad] = {**sablon[ad], "kaynak": "sablon"}
        else:
            out[ad] = {**katman_onerisi(ad, sistem), "kaynak": "oneri"}
    return out


def grup_id(spec: dict) -> str:
    return f"{spec.get('malzeme') or ''}|{spec.get('sistem') or ''}|{'2' if spec.get('cift') else '1'}"


# ------------------------------------------------------------------ yardımcılar

def _icinde(x, y, k):
    return k[0] <= x <= k[2] and k[1] <= y <= k[3]


def _yon(x1, y1, x2, y2):
    L = math.hypot(x2 - x1, y2 - y1) or 1.0
    return (x2 - x1) / L, (y2 - y1) / L


def _aci_farki(a, b):
    """İki birim vektör arasındaki açı (derece)."""
    d = max(-1.0, min(1.0, a[0] * b[0] + a[1] * b[1]))
    return math.degrees(math.acos(d))


def _en_kucuk_alan(alanlar, x, y):
    secili = None
    for a in alanlar:
        k = a["kutu"]
        if _icinde(x, y, k):
            alan = (k[2] - k[0]) * (k[3] - k[1])
            if secili is None or alan < secili[0]:
                secili = (alan, a)
    return secili[1] if secili else None


# ------------------------------------------------------------------ ana hesap

class Parca:
    __slots__ = ("x1", "y1", "x2", "y2", "L", "seg", "oge", "grup", "a", "b", "zincir", "bosluk")

    def __init__(self, x1, y1, x2, y2, L, seg, oge, grup, bosluk=False):
        self.x1, self.y1, self.x2, self.y2, self.L = x1, y1, x2, y2, L
        self.seg, self.oge, self.grup, self.bosluk = seg, oge, grup, bosluk
        self.a = self.b = None
        self.zincir = None


def hesapla(geo: dict, durum: dict, katsayi: float, okuma_alanlari: list | None = None) -> dict:
    """geo: geometri_ac çıktısı; durum: hesap belgesi (esleme, alan_esleme, cizgi_atama, bolumler, ayarlar,
    zincir_duzeltme, semboller, kolonlar); katsayi: 1 çizim birimi kaç metre."""
    import numpy as np

    ayar = {**VARSAYILAN_AYARLAR, **(durum.get("ayarlar") or {})}
    k = katsayi or 0.01
    birim_m = lambda cm: (cm / 100.0) / k  # noqa: E731 — cm → çizim birimi
    tol = max(birim_m(ayar["uc_tol_cm"]), 1e-9)
    bosluk = birim_m(ayar["bosluk_cm"])
    etiket_max = birim_m(ayar["etiket_mesafe_cm"])

    seg = geo["seg"]
    katmanlar = geo["katmanlar"]
    n = len(seg)
    esleme = durum.get("esleme") or {}
    kat_spec = [esleme.get(ad) or {"tur": "yok"} for ad in katmanlar]
    li = seg[:, 0].astype(int) if n else np.zeros(0, dtype=int)
    mx = (seg[:, 1] + seg[:, 3]) / 2 if n else np.zeros(0)
    my = (seg[:, 2] + seg[:, 4]) / 2 if n else np.zeros(0)
    oge = seg[:, 6].astype(int) if n else np.zeros(0, dtype=int)

    # 1) parça ataması ------------------------------------------------------------
    spec_dizi = [kat_spec[i] for i in li.tolist()]
    kidx = {ad: i for i, ad in enumerate(katmanlar)}
    for kural in durum.get("alan_esleme") or []:
        i = kidx.get(kural.get("katman"))
        if i is None:
            continue
        kk = kural["kutu"]
        m = (li == i) & (mx >= kk[0]) & (mx <= kk[2]) & (my >= kk[1]) & (my <= kk[3])
        spec = {key: kural.get(key) for key in ("tur", "malzeme", "sistem", "cift")}
        for j in np.nonzero(m)[0].tolist():
            spec_dizi[j] = spec
    cizgi = {int(o): s for o, s in (durum.get("cizgi_atama") or {}).items()}
    if cizgi:
        for j in np.nonzero(np.isin(oge, list(cizgi)))[0].tolist():
            spec_dizi[j] = cizgi[int(oge[j])]

    alanlar = okuma_alanlari or []
    sema = [a["kutu"] for a in alanlar if a.get("tur") == "sema"]
    plan = [a["kutu"] for a in alanlar if a.get("tur") == "plan"]
    kapali = set(int(o) for o in geo.get("kapali_ogeler") or [])

    def olcekli(x, y):
        if any(_icinde(x, y, kk) for kk in sema):
            return False
        return not plan or any(_icinde(x, y, kk) for kk in plan)

    gruplar: dict = {}
    parcalar: list[Parca] = []
    sembol_parca = defaultdict(list)          # aday anahtarı → [seg indeksleri]
    for j in range(n):
        sp = spec_dizi[j]
        tur = sp.get("tur")
        if tur not in ("boru", "sembol"):
            continue
        if not olcekli(mx[j], my[j]):
            continue
        o = int(oge[j])
        if tur == "sembol" or o in kapali:
            sembol_parca[("o", o) if o in kapali else ("k", int(li[j]))].append(j)
            continue
        g = grup_id(sp)
        gruplar.setdefault(g, {"id": g, "malzeme": sp.get("malzeme") or "Boru", "sistem": sp.get("sistem") or "",
                               "cift": bool(sp.get("cift"))})
        s = seg[j]
        parcalar.append(Parca(float(s[1]), float(s[2]), float(s[3]), float(s[4]), float(s[5]), j, o, g))

    # 2) T bölme ------------------------------------------------------------------
    hucre = max(tol * 50, etiket_max / 4, 1e-6)
    iz = Izgara(hucre)
    for i, p in enumerate(parcalar):
        iz.ekle_kutu(i, min(p.x1, p.x2) - tol, min(p.y1, p.y2) - tol, max(p.x1, p.x2) + tol, max(p.y1, p.y2) + tol)
    bolme = defaultdict(list)
    for i, p in enumerate(parcalar):
        for (ux, uy) in ((p.x1, p.y1), (p.x2, p.y2)):
            for j in iz.yakin(ux, uy, tol):
                if j == i:
                    continue
                q = parcalar[j]
                if q.grup != p.grup:
                    continue
                d, (fx, fy) = nokta_parca_mesafe(ux, uy, q.x1, q.y1, q.x2, q.y2)
                if d > tol:
                    continue
                if math.hypot(fx - q.x1, fy - q.y1) <= tol or math.hypot(fx - q.x2, fy - q.y2) <= tol:
                    continue
                Lq = math.hypot(q.x2 - q.x1, q.y2 - q.y1)
                t = math.hypot(fx - q.x1, fy - q.y1) / Lq
                bolme[j].append((t, fx, fy))
    if bolme:
        yeni = []
        for i, p in enumerate(parcalar):
            if i not in bolme:
                yeni.append(p)
                continue
            noktalar = sorted(set((round(t, 9), fx, fy) for t, fx, fy in bolme[i]))
            onceki = (0.0, p.x1, p.y1)
            for t, fx, fy in noktalar + [(1.0, p.x2, p.y2)]:
                if t - onceki[0] <= 1e-9:
                    continue
                yeni.append(Parca(onceki[1], onceki[2], fx, fy, p.L * (t - onceki[0]), p.seg, p.oge, p.grup))
                onceki = (t, fx, fy)
        parcalar = yeni

    # 3) düğümler ------------------------------------------------------------------
    m = len(parcalar)
    bk = BirlesimKumesi(2 * m)
    uiz = Izgara(max(tol * 4, 1e-6))
    for i, p in enumerate(parcalar):
        uiz.ekle_nokta(2 * i, p.x1, p.y1)
        uiz.ekle_nokta(2 * i + 1, p.x2, p.y2)

    def uc(u):
        p = parcalar[u // 2]
        return (p.x1, p.y1) if u % 2 == 0 else (p.x2, p.y2)

    for u in range(2 * m):
        x, y = uc(u)
        g = parcalar[u // 2].grup
        for v in uiz.yakin(x, y, tol):
            if v > u and parcalar[v // 2].grup == g:
                vx, vy = uc(v)
                if math.hypot(vx - x, vy - y) <= tol:
                    bk.birlestir(u, v)

    def derece_say():
        d = Counter()
        for u in range(2 * m):
            d[bk.bul(u)] += 1
        return d

    # 4) çapraz geçiş boşlukları --------------------------------------------------
    derece = derece_say()
    if bosluk > tol:
        serbest = [u for u in range(2 * m) if derece[bk.bul(u)] == 1]
        siz = Izgara(max(bosluk, 1e-6))
        for u in serbest:
            siz.ekle_nokta(u, *uc(u))
        kullanildi = set()
        adaylar = []
        for u in serbest:
            x, y = uc(u)
            p = parcalar[u // 2]
            ic = (p.x2, p.y2) if u % 2 == 0 else (p.x1, p.y1)
            du = _yon(ic[0], ic[1], x, y)          # dışa bakan yön
            for v in siz.yakin(x, y, bosluk):
                if v <= u or parcalar[v // 2].grup != p.grup or v // 2 == u // 2:
                    continue
                vx, vy = uc(v)
                d = math.hypot(vx - x, vy - y)
                if d <= tol or d > bosluk:
                    continue
                q = parcalar[v // 2]
                icv = (q.x2, q.y2) if v % 2 == 0 else (q.x1, q.y1)
                dv = _yon(icv[0], icv[1], vx, vy)
                if _aci_farki(du, _yon(x, y, vx, vy)) < 15 and _aci_farki(dv, _yon(vx, vy, x, y)) < 15:
                    adaylar.append((d, u, v))
        for d, u, v in sorted(adaylar):
            if u in kullanildi or v in kullanildi:
                continue
            kullanildi.update((u, v))
            (x, y), (vx, vy) = uc(u), uc(v)
            p = parcalar[u // 2]
            yeni = Parca(x, y, vx, vy, d, -1, -1, p.grup, bosluk=True)
            parcalar.append(yeni)
            bk.p.extend([len(bk.p), len(bk.p) + 1])
            bk.birlestir(2 * (len(parcalar) - 1), u)
            bk.birlestir(2 * (len(parcalar) - 1) + 1, v)
        m = len(parcalar)

    dugum_xy = defaultdict(list)
    for u in range(2 * m):
        dugum_xy[bk.bul(u)].append(uc(u))
    for i, p in enumerate(parcalar):
        p.a, p.b = bk.bul(2 * i), bk.bul(2 * i + 1)
    komsu = defaultdict(list)                  # düğüm → [(parça, uç 'a'|'b')]
    for i, p in enumerate(parcalar):
        komsu[p.a].append((i, "a"))
        komsu[p.b].append((i, "b"))
    dxy = {d: (sum(x for x, _ in v) / len(v), sum(y for _, y in v) / len(v)) for d, v in dugum_xy.items()}

    # 5) zincirler ------------------------------------------------------------------
    gorulen = [False] * m
    ham_zincirler = []        # [ [(parça, ileri_mi)], ... ], kapali bayrağı

    def yuru(bas_dugum, parca_i):
        yol = []
        dugum = bas_dugum
        i = parca_i
        while True:
            gorulen[i] = True
            p = parcalar[i]
            ileri = p.a == dugum
            yol.append((i, ileri))
            dugum = p.b if ileri else p.a
            if len(komsu[dugum]) != 2:
                return yol, False
            sonraki = [j for j, _ in komsu[dugum] if j != i]
            if not sonraki or gorulen[sonraki[0]]:
                return yol, (dugum == bas_dugum)
            i = sonraki[0]

    for d, liste in komsu.items():
        if len(liste) != 2:
            for i, _ in liste:
                if not gorulen[i]:
                    ham_zincirler.append(yuru(d, i))
    for i in range(m):
        if not gorulen[i]:
            ham_zincirler.append(yuru(parcalar[i].a, i))

    # kapalı 4 köşeli döngü → sembol şekli
    zincirler = []
    for yol, kapali_mi in ham_zincirler:
        if kapali_mi:
            kose = 0
            for (i1, f1), (i2, f2) in zip(yol, yol[1:] + yol[:1]):
                p1, p2 = parcalar[i1], parcalar[i2]
                d1 = _yon(p1.x1, p1.y1, p1.x2, p1.y2) if f1 else _yon(p1.x2, p1.y2, p1.x1, p1.y1)
                d2 = _yon(p2.x1, p2.y1, p2.x2, p2.y2) if f2 else _yon(p2.x2, p2.y2, p2.x1, p2.y1)
                if _aci_farki(d1, d2) > 30:
                    kose += 1
            if kose == 4:
                for i, _ in yol:
                    if parcalar[i].seg >= 0:
                        sembol_parca[("d", min(parcalar[x].seg for x, _ in yol if parcalar[x].seg >= 0))].append(
                            parcalar[i].seg)
                continue
        zincirler.append(yol)

    # 6) etiketler ------------------------------------------------------------------
    piz = Izgara(max(etiket_max / 2, tol * 10, 1e-6))
    for i, p in enumerate(parcalar):
        piz.ekle_kutu(i, min(p.x1, p.x2), min(p.y1, p.y2), max(p.x1, p.x2), max(p.y1, p.y2))
    zincir_of = {}
    for zi, yol in enumerate(zincirler):
        for i, _ in yol:
            zincir_of[i] = zi
    liderler = geo.get("lider") or []
    etiketler_z = defaultdict(list)   # zincir → [etiket]
    kullanilmayan = 0
    sema_yazilari = []
    for t in geo.get("txt") or []:
        x, y, h, rot, metin = t[1], t[2], t[3], t[4], t[5]
        if any(_icinde(x, y, kk) for kk in sema):
            sema_yazilari.append(t)
            continue
        cap, yuk = etiket_cozumle(metin)
        if not cap and yuk is None:
            continue
        hedef = None
        yontem = "yakinlik"
        # kılavuz çizgisi: yazı kuyruğa yakınsa ok ucundaki parça
        yarim = 0.3 * h * len(metin) + 2 * h
        for ld in liderler:
            if math.hypot(ld[3] - x, ld[4] - y) <= yarim:
                en = None
                for i in piz.yakin(ld[1], ld[2], max(tol * 5, birim_m(5))):
                    d, _f = nokta_parca_mesafe(ld[1], ld[2], parcalar[i].x1, parcalar[i].y1, parcalar[i].x2,
                                               parcalar[i].y2)
                    if d <= max(tol * 5, birim_m(5)) and (en is None or d < en[0]):
                        en = (d, i)
                if en:
                    hedef = (en[1], math.hypot(ld[1] - x, ld[2] - y))
                    yontem = "kilavuz"
                    break
        if hedef is None:
            yaz_yon = (math.cos(math.radians(rot)), math.sin(math.radians(rot)))
            adaylar = []
            for i in piz.yakin(x, y, etiket_max):
                p = parcalar[i]
                dx, dy = p.x2 - p.x1, p.y2 - p.y1
                L2 = dx * dx + dy * dy
                if L2 == 0:
                    continue
                tt = ((x - p.x1) * dx + (y - p.y1) * dy) / L2
                if tt < -0.02 or tt > 1.02:          # zincire bakmıyor
                    continue
                fx, fy = p.x1 + tt * dx, p.y1 + tt * dy
                d = math.hypot(x - fx, y - fy)
                if d > etiket_max:
                    continue
                paralel = _aci_farki(yaz_yon, _yon(p.x1, p.y1, p.x2, p.y2))
                paralel = min(paralel, 180 - paralel)
                adaylar.append((d * (1.0 if paralel < 15 else 1.5), d, i, fx, fy))
            adaylar.sort()
            for _skor, d, i, fx, fy in adaylar:
                zi = zincir_of.get(i)
                engel = False
                for j in piz.ara(min(x, fx), min(y, fy), max(x, fx), max(y, fy)):
                    if zincir_of.get(j) == zi or j == i:
                        continue
                    q = parcalar[j]
                    if kesisir((x, y), (fx, fy), (q.x1, q.y1), (q.x2, q.y2)):
                        engel = True
                        break
                if not engel:
                    hedef = (i, d)
                    break
        if hedef is None or hedef[0] not in zincir_of:
            kullanilmayan += 1
            continue
        zi = zincir_of[hedef[0]]
        etiketler_z[zi].append({"metin": metin, "cap": cap, "yuk": yuk, "x": x, "y": y, "parca": hedef[0],
                                "mesafe_m": round(hedef[1] * k, 3), "yontem": yontem})

    # 7) farklı çaplı etiketlerde zinciri böl ------------------------------------------
    son_zincirler = []          # (yol, etiketler)
    for zi, yol in enumerate(zincirler):
        et = [e for e in etiketler_z.get(zi, []) if e["cap"]]
        caplar = {e["cap"] for e in et}
        if len(caplar) <= 1:
            son_zincirler.append((yol, etiketler_z.get(zi, [])))
            continue
        konum = {}
        s = 0.0
        for i, _ in yol:
            konum[i] = s + parcalar[i].L / 2
            s += parcalar[i].L
        atama = []
        for i, _ in yol:
            en = min(et, key=lambda e: abs(konum[e["parca"]] - konum[i]))
            atama.append(en["cap"])
        bas = 0
        for j in range(1, len(yol) + 1):
            if j == len(yol) or atama[j] != atama[bas]:
                alt = yol[bas:j]
                idx = {i for i, _ in alt}
                son_zincirler.append((alt, [e for e in etiketler_z.get(zi, []) if e["parca"] in idx]))
                bas = j

    # 8) zincir kayıtları ------------------------------------------------------------
    duzeltme = durum.get("zincir_duzeltme") or {}
    bolumler = durum.get("bolumler") or []
    kayitlar = []
    for yol, et in son_zincirler:
        idler = [parcalar[i].seg for i, _ in yol if parcalar[i].seg >= 0]
        anahtar = f"z{min(idler)}" if idler else f"b{yol[0][0]}"
        p0 = parcalar[yol[0][0]]
        bas_d = p0.a if yol[0][1] else p0.b
        pn = parcalar[yol[-1][0]]
        son_d = pn.b if yol[-1][1] else pn.a
        for i, _ in yol:
            parcalar[i].zincir = len(kayitlar)
        uz = sum(parcalar[i].L for i, _ in yol)
        g = gruplar[p0.grup]
        caplar = [e["cap"] for e in et if e["cap"]]
        yukler = [e["yuk"] for e in et if e["yuk"] is not None]
        kayitlar.append({
            "id": anahtar, "grup": p0.grup, "yol": yol, "dugumler": (bas_d, son_d), "uz_birim": uz,
            "cap": caplar[0] if caplar else None, "guven": "yüksek" if caplar else None,
            "kaynak": ({"tur": "etiket", "metin": et[0]["metin"], "mesafe_m": et[0]["mesafe_m"],
                        "yontem": et[0]["yontem"], "x": et[0]["x"], "y": et[0]["y"]}
                       if caplar else None),
            "etiketler": [{key: e[key] for key in ("metin", "cap", "yuk", "mesafe_m", "yontem")} for e in et],
            "yuk": yukler[0] if yukler else None, "cift": g["cift"],
        })


    # uçtaki dışa doğru yön
    def uc_yonu(r, hangi):
        i, ileri = r["yol"][0] if hangi == 0 else r["yol"][-1]
        p = parcalar[i]
        if hangi == 0:
            return _yon(p.x2, p.y2, p.x1, p.y1) if ileri else _yon(p.x1, p.y1, p.x2, p.y2)
        return _yon(p.x1, p.y1, p.x2, p.y2) if ileri else _yon(p.x2, p.y2, p.x1, p.y1)

    dugum_zincir = defaultdict(list)          # düğüm → [(kayıt indeksi, uç 0|1)]
    for ri, r in enumerate(kayitlar):
        dugum_zincir[r["dugumler"][0]].append((ri, 0))
        if r["dugumler"][1] != r["dugumler"][0]:
            dugum_zincir[r["dugumler"][1]].append((ri, 1))

    # elle düzeltmeler önce
    for r in kayitlar:
        dz = duzeltme.get(r["id"]) or {}
        if dz.get("cap"):
            r["cap"] = normalize_cap(dz["cap"])
            r["guven"] = "düşük"
            r["kaynak"] = {"tur": "elle", "kullanici": dz.get("kullanici_adi")}
        r["haric"] = bool(dz.get("haric"))
        r["bolum_elle"] = dz.get("bolum")

    # 9) devralma (aynı doğrultudaki komşu) -------------------------------------------
    degisti = True
    tur = 0
    while degisti and tur < 50:
        degisti = False
        tur += 1
        for ri, r in enumerate(kayitlar):
            if r["cap"]:
                continue
            for hangi in (0, 1):
                dugum = r["dugumler"][hangi]
                dy = uc_yonu(r, hangi)
                aday = []
                for rj, hj in dugum_zincir[dugum]:
                    if rj == ri:
                        continue
                    s = kayitlar[rj]
                    if not s["cap"] or s["grup"] != r["grup"]:
                        continue
                    sy = uc_yonu(s, hj)
                    if _aci_farki(dy, (-sy[0], -sy[1])) < 20:
                        aday.append(s)
                if len({a["cap"] for a in aday}) == 1:
                    s = aday[0]
                    r["cap"] = s["cap"]
                    r["guven"] = "orta"
                    r["kaynak"] = {"tur": "devralma", "zincir": s["id"]}
                    degisti = True
                    break

    # 10) bölüm ve uzunluk --------------------------------------------------------------
    sonuc_zincir = []
    belirsiz = []
    ozet = defaultdict(lambda: {"metre": 0.0, "guven": "yüksek", "zincir": 0})
    cap_toplam = defaultdict(float)
    for r in kayitlar:
        g = gruplar[r["grup"]]
        carpan = 2 if g["cift"] else 1
        bolum_metre = defaultdict(float)
        for i, _ in r["yol"]:
            p = parcalar[i]
            if r["bolum_elle"] is not None:
                b = r["bolum_elle"]
            else:
                a = _en_kucuk_alan(bolumler, (p.x1 + p.x2) / 2, (p.y1 + p.y2) / 2)
                b = a["ad"] if a else ""
            bolum_metre[b] += p.L * k * carpan
        metre = sum(bolum_metre.values())
        cizgi = []
        for i, _ in r["yol"]:
            p = parcalar[i]
            cizgi.extend((round(p.x1, 3), round(p.y1, 3), round(p.x2, 3), round(p.y2, 3)))
        if not r["cap"] and not r["haric"]:
            belirsiz.append(r["id"])
        if r["cap"] and not r["haric"]:
            cap_toplam[r["cap"]] += metre
            for b, mt in bolum_metre.items():
                o = ozet[(b, g["malzeme"], r["cap"])]
                o["metre"] += mt
                o["zincir"] += 1
                if GUVEN_SIRA[r["guven"]] < GUVEN_SIRA[o["guven"]]:
                    o["guven"] = r["guven"]
        en_cok = max(bolum_metre.items(), key=lambda kv: kv[1])[0] if bolum_metre else ""
        sonuc_zincir.append({
            "id": r["id"], "grup": r["grup"], "cap": r["cap"], "guven": r["guven"], "kaynak": r["kaynak"],
            "etiketler": r["etiketler"], "yuk": r["yuk"], "metre": round(metre, 3),
            "ham_metre": round(r["uz_birim"] * k, 3), "cift": g["cift"], "bolum": en_cok,
            "bolum_elle": r["bolum_elle"], "haric": r["haric"], "cizgi": cizgi,
            "bosluk_kapatildi": sum(1 for i, _ in r["yol"] if parcalar[i].bosluk),
        })

    # 11) yük kontrolü -------------------------------------------------------------------
    yuk_uyarilari = []
    for dugum, liste in dugum_zincir.items():
        if len(liste) < 3:
            continue
        zs = [kayitlar[ri] for ri, _ in liste]
        if any(z["yuk"] is None for z in zs):
            continue
        zs = sorted(zs, key=lambda z: -z["yuk"])
        giren = zs[0]["yuk"]
        cikan = sum(z["yuk"] for z in zs[1:])
        if abs(giren - cikan) > max(giren * ayar["yuk_tol_yuzde"] / 100.0, 10):
            x, y = dxy[dugum]
            yuk_uyarilari.append({"x": x, "y": y, "giren_w": giren, "cikan_w": round(cikan, 1),
                                  "fark_w": round(giren - cikan, 1), "giren_zincir": zs[0]["id"],
                                  "cikan_zincirler": [z["id"] for z in zs[1:]]})

    # 12) fittings tahmini ---------------------------------------------------------------
    fit = defaultdict(int)

    def bolum_at(x, y):
        a = _en_kucuk_alan(bolumler, x, y)
        return a["ad"] if a else ""

    for r in kayitlar:
        if r["haric"] or not r["cap"]:
            continue
        g = gruplar[r["grup"]]
        yonler = []
        for i, ileri in r["yol"]:
            p = parcalar[i]
            yonler.append(((_yon(p.x1, p.y1, p.x2, p.y2) if ileri else _yon(p.x2, p.y2, p.x1, p.y1)),
                           (p.x2, p.y2) if ileri else (p.x1, p.y1)))
        birikim = 0.0
        for (d1, nokta), (d2, _n) in zip(yonler, yonler[1:]):
            aci = _aci_farki(d1, d2)
            if aci > 30:
                fit[(bolum_at(*nokta), "Dirsek", g["malzeme"], r["cap"])] += 1 * (2 if g["cift"] else 1)
                birikim = 0.0
            elif aci > 1:
                birikim += aci
                if birikim >= 45:
                    fit[(bolum_at(*nokta), "Dirsek", g["malzeme"], r["cap"])] += 1 * (2 if g["cift"] else 1)
                    birikim = 0.0
            else:
                birikim = 0.0
    for dugum, liste in dugum_zincir.items():
        zs = [kayitlar[ri] for ri, _ in liste if not kayitlar[ri]["haric"] and kayitlar[ri]["cap"]]
        if not zs:
            continue
        g = gruplar[zs[0]["grup"]]
        x, y = dxy[dugum]
        carp = 2 if g["cift"] else 1
        if len(liste) >= 3:
            buyuk = min((z["cap"] for z in zs), key=cap_sira_anahtari)
            fit[(bolum_at(x, y), "Te", g["malzeme"], buyuk)] += carp
        elif len(liste) == 2 and len(zs) == 2:   # zincirin çap değişimiyle bölündüğü köşe
            (ra, ha), (rb, hb) = liste
            ya, yb = uc_yonu(kayitlar[ra], ha), uc_yonu(kayitlar[rb], hb)
            if _aci_farki(ya, (-yb[0], -yb[1])) > 30:
                buyuk = min((z["cap"] for z in zs), key=cap_sira_anahtari)
                fit[(bolum_at(x, y), "Dirsek", g["malzeme"], buyuk)] += carp
        # aynı doğrultudaki farklı çaplar → redüksiyon
        for a_i in range(len(liste)):
            for b_i in range(a_i + 1, len(liste)):
                ra, ha = liste[a_i]
                rb, hb = liste[b_i]
                za, zb = kayitlar[ra], kayitlar[rb]
                if za["haric"] or zb["haric"] or not za["cap"] or not zb["cap"] or za["cap"] == zb["cap"]:
                    continue
                ya, yb = uc_yonu(za, ha), uc_yonu(zb, hb)
                if _aci_farki(ya, (-yb[0], -yb[1])) < 20:
                    b1, b2 = sorted((za["cap"], zb["cap"]), key=cap_sira_anahtari)
                    fit[(bolum_at(x, y), "Redüksiyon", g["malzeme"], f"{b1} × {b2}")] += carp
    fittings = [{"bolum": b, "tur": t, "malzeme": f"{t} ({mz})", "cap": c, "adet": a}
                for (b, t, mz, c), a in sorted(fit.items(), key=lambda kv: (kv[0][0], kv[0][1],
                                                                           cap_sira_anahtari(kv[0][3].split(" × ")[0])))]

    # 13) sembol adayları -----------------------------------------------------------------
    sembol_adaylari = []
    for anahtar, idx in sembol_parca.items():
        if anahtar[0] == "k":         # sembol katmanı: bağlı bileşenlere ayır
            bilesenler = _bilesenler(seg, idx, max(birim_m(20), tol))
        else:
            bilesenler = [idx]
        for b in bilesenler:
            xs = [v for j in b for v in (seg[j, 1], seg[j, 3])]
            ys = [v for j in b for v in (seg[j, 2], seg[j, 4])]
            kutu = [float(min(xs)), float(min(ys)), float(max(xs)), float(max(ys))]
            sembol_adaylari.append({
                "id": f"s{min(b)}", "katman": katmanlar[int(seg[b[0], 0])], "kutu": kutu,
                "en_m": round((kutu[2] - kutu[0]) * k, 3), "boy_m": round((kutu[3] - kutu[1]) * k, 3),
                "tur_onerisi": _sembol_turu(katmanlar[int(seg[b[0], 0])]),
            })
    sembol_adaylari.sort(key=lambda a: -(a["en_m"] * a["boy_m"]))

    # 14) kalemler (önizleme) ----------------------------------------------------------------
    kalemler = []
    for (b, mz, c), o in sorted(ozet.items(), key=lambda kv: (kv[0][0], kv[0][1], cap_sira_anahtari(kv[0][2]))):
        kalemler.append({"bolum": b, "malzeme": mz, "cap": c, "birim": "m", "proje_miktari": round(o["metre"], 3),
                         "guven": o["guven"], "tur": "boru", "zincir_sayisi": o["zincir"]})
    kolon_k = kolon_kalemleri(durum.get("kolonlar") or [], ayar["kat_yuksekligi"])
    sembol_k = sembol_kalemleri(durum.get("semboller") or [], sembol_adaylari, k, bolumler)

    caplar = sorted(cap_toplam.items(), key=lambda kv: cap_sira_anahtari(kv[0]))
    return {
        "ayarlar": ayar,
        "gruplar": list(gruplar.values()),
        "zincirler": sonuc_zincir,
        "belirsiz": belirsiz,
        "cap_toplam": [{"cap": c, "metre": round(v, 3)} for c, v in caplar],
        "kalemler": kalemler,
        "kolon_kalemleri": kolon_k,
        "sembol_kalemleri": sembol_k,
        "sembol_adaylari": sembol_adaylari[:300],
        "fittings": fittings,
        "yuk_uyarilari": yuk_uyarilari,
        "kolon_onerileri": kolon_onerileri(sema_yazilari),
        "istatistik": {"parca": len(parcalar), "zincir": len(sonuc_zincir), "etiket_kullanilmayan": kullanilmayan,
                       "bosluk_kapatilan": sum(1 for p in parcalar if p.bosluk),
                       "t_noktasi": sum(1 for v in dugum_zincir.values() if len(v) >= 3)},
        "onay_hazir": not belirsiz,
    }


def _bilesenler(seg, idx, esik):
    """Sembol katmanındaki parçaları yakınlığa göre gruplar (her grup bir sembol)."""
    bk = BirlesimKumesi(len(idx))
    iz = Izgara(max(esik * 2, 1e-6))
    for a, j in enumerate(idx):
        iz.ekle_kutu(a, min(seg[j, 1], seg[j, 3]) - esik, min(seg[j, 2], seg[j, 4]) - esik,
                     max(seg[j, 1], seg[j, 3]) + esik, max(seg[j, 2], seg[j, 4]) + esik)
    for a, j in enumerate(idx):
        for b in iz.ara(min(seg[j, 1], seg[j, 3]) - esik, min(seg[j, 2], seg[j, 4]) - esik,
                        max(seg[j, 1], seg[j, 3]) + esik, max(seg[j, 2], seg[j, 4]) + esik):
            if b > a:
                jb = idx[b]
                if (min(seg[jb, 1], seg[jb, 3]) <= max(seg[j, 1], seg[j, 3]) + esik
                        and min(seg[j, 1], seg[j, 3]) <= max(seg[jb, 1], seg[jb, 3]) + esik
                        and min(seg[jb, 2], seg[jb, 4]) <= max(seg[j, 2], seg[j, 4]) + esik
                        and min(seg[j, 2], seg[j, 4]) <= max(seg[jb, 2], seg[jb, 4]) + esik):
                    bk.birlestir(a, b)
    gr = defaultdict(list)
    for a, j in enumerate(idx):
        gr[bk.bul(a)].append(j)
    return list(gr.values())


def _sembol_turu(katman: str) -> str:
    a = _ascii_buyuk(katman)
    if "KOLLEKT" in a:
        return "kollektor"
    if "DENGE" in a:
        return "denge_kabi"
    if "AYIRICI" in a:
        return "hava_ayirici"
    if "ESANJOR" in a:
        return "esanjor"
    return "diger"


def sembol_kalemleri(semboller: list, adaylar: list, k: float, bolumler: list) -> list:
    aday = {a["id"]: a for a in adaylar}
    out = []
    for s in semboller:
        a = aday.get(s.get("aday_id")) or {}
        kutu = s.get("kutu") or a.get("kutu")
        bolum = s.get("bolum")
        if bolum is None and kutu:
            al = _en_kucuk_alan(bolumler, (kutu[0] + kutu[2]) / 2, (kutu[1] + kutu[3]) / 2)
            bolum = al["ad"] if al else ""
        tur = s.get("tur") or "diger"
        gorunen = ""
        if kutu:
            gorunen = f"; planda sembolik {round(max(kutu[2] - kutu[0], kutu[3] - kutu[1]) * k, 2)} m görünüyor"
        out.append({"bolum": bolum or "", "malzeme": (s.get("ad") or SEMBOL_TURLERI.get(tur, "Cihaz")).strip(),
                    "cap": "", "birim": SEMBOL_BIRIM.get(tur, "adet"), "proje_miktari": None, "guven": "ölçülemez",
                    "tur": "sembol", "sembol_id": s.get("id"),
                    "not": f"Projede sembolik çizim, imalat ölçüsü girilmeli{gorunen}"})
    return out


def kolon_kalemleri(kolonlar: list, varsayilan_h: float) -> list:
    """Uzunluk = kat arası sayısı × kat yüksekliği × (gidiş+dönüş ise 2); her kat arası kendi çapıyla."""
    ozet = defaultdict(float)
    for kol in kolonlar:
        bas, bit = int(kol.get("baslangic_kat", 0)), int(kol.get("bitis_kat", 0))
        if bit <= bas:
            continue
        h = float(kol.get("kat_yuksekligi") or varsayilan_h)
        carpan = 2 if kol.get("cift") else 1
        caplar = list(kol.get("caplar") or [])
        for j in range(bit - bas):
            cap = normalize_cap(caplar[j] if j < len(caplar) and caplar[j] else (caplar[-1] if caplar else ""))
            if not cap:
                continue
            ozet[((kol.get("bolum") or "Kolonlar").strip(), (kol.get("malzeme") or "Siyah çelik boru").strip(),
                  cap)] += h * carpan
    return [{"bolum": b, "malzeme": mz, "cap": c, "birim": "m", "proje_miktari": round(v, 3), "guven": "yüksek",
             "tur": "kolon"}
            for (b, mz, c), v in sorted(ozet.items(), key=lambda kv: (kv[0][0], kv[0][1], cap_sira_anahtari(kv[0][2])))]


def kolon_onerileri(sema_yazilari: list) -> list:
    """Kolon şemasındaki yazılardan öneri: kolon adı (K1, IK-2…) + yakınındaki çap etiketleri (aşağıdan yukarı)."""
    kolonlar = []
    caplar = []
    for t in sema_yazilari:
        metin = t[5]
        m = _KOLON_ETIKET.match(metin)
        cap, _y = etiket_cozumle(metin)
        if m:
            kolonlar.append({"no": re.sub(r"\s+", "", m.group(1)), "x": t[1], "y": t[2], "h": t[3],
                             "cap": cap, "metin": metin})
        elif cap:
            caplar.append((t[1], t[2], t[3], cap, metin))
    out = []
    for kol in kolonlar:
        komsu = [c for c in caplar if abs(c[0] - kol["x"]) <= max(kol["h"] * 6, c[2] * 6)]
        komsu.sort(key=lambda c: c[1])
        dizi = [c[3] for c in komsu] or ([kol["cap"]] if kol["cap"] else [])
        out.append({"no": kol["no"], "caplar": dizi, "kaynak_metinler": [kol["metin"]] + [c[4] for c in komsu][:12]})
    return out
