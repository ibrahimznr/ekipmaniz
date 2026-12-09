"""
Bölge (kat planı) için hesaplar — Faz 5.

Girdi: okuyucu çıktısı, katman→rol eşlemesi, bölge kutusu, çizim birimi, tesisat rolü.
Çıktı: akslar, boru parçaları (çap + sınıf), metraj satırları, noktalar (aks konumlu), uyarılar.

Kurallar (çizim birimi → cm çevrimi `bolge.birim_cm`):
- Akslar: aks katmanlarındaki etiket yazıları + çevrelerindeki balon çemberleri. Balona en yakın
  aks çizgisinin doğrultusu dikey/yatay olduğunu ve koordinatını verir; çizgi yoksa rakamla
  başlayan etiket dikey (x), harfle başlayan yatay (y) sayılır. Aynı etiket birden çok yerde
  çıkarsa ortalama alınır.
- Borular: uç noktaları 2 cm toleransla (uç-uca ya da T bağlantısı) bir ağ oluşturur.
  Çap: parçaya en yakın (≤ 70 cm) çap yazısı; yoksa aynı doğrultudaki bağlı parçadan, sonra
  dirsek düğümlerinden (yalnız iki parçanın birleştiği düğüm) devralınır; yine yoksa "çap yazısız".
  Sınıf: "Döşemeden" / "Tavandan" yazılarına en yakın parçadan ağ boyunca yayılır; mimari
  duvarların dış sınırının dışındaki parçalar "bina dışı" sayılır.
- Noktalar: kolon, rögar, süzgeç, yağmur kolonu, menfez ve hat uçları; her biri için en yakın
  dikey/yatay aksa göre konum, bağlı boru çapı ve (araya duvar girmeyen) en yakın mahal.
"""
from __future__ import annotations

import math
import re
from collections import deque

from .bolge import birim_cm, rol_dizisi
from .geometri import (
    BirlesimKumesi, Izgara, ayni_dogrultu, kesisir, kutu_icinde, nokta_parca_mesafe, uzunluk,
)
from .katman import AKS_ROLLERI, sade

CAP_RE = re.compile(r"(?:%%C|Ø|ø|⌀|∅|\bDN\s*|\bD\s*=\s*)\s*(\d{2,4})(?![\d])", re.I)
AKS_ETIKET_RE = re.compile(r"^(\d{1,3}[A-Z]?'{0,2}|[A-Z]{1,2}\d{0,2}'{0,2})$")
KOLON_RE = re.compile(r"^[A-Z]{1,4}\s*[-.]?\s*\d{1,3}[A-Z]?$")
ROGAR_RE = re.compile(r"^(R|YR|PR|MR|MB)\s*[-.]?\s*\d{0,3}$")

SINIFLAR = {
    "doseme_alti": "Döşeme altı (temel borulaması)",
    "tavan_alti": "Tavan altı",
    "bina_disi": "Bina dışı",
    "belirsiz": "Sınıf yazısız",
}
NOKTA_TIPLERI = {
    "kolon": "Kolon",
    "yagmur_kolon": "Yağmur kolonu",
    "rogar": "Rögar",
    "suzgec": "Süzgeç",
    "menfez": "Menfez",
    "hat_ucu": "Hat ucu",
    "perde_cikisi": "Perde çıkışı",
}
TESISAT_NOKTALARI = {
    "pis_su_boru": ("kolon", "rogar", "suzgec"),
    "yagmur_boru": ("yagmur_kolon", "rogar", "suzgec"),
    "temiz_su_boru": ("kolon",),
    "sicak_su_boru": ("kolon",),
    "isitma_boru": ("kolon",),
    "havalandirma_kanali": ("menfez",),
}


def _temiz_etiket(m: str) -> str:
    return sade(m).replace("’", "'").replace("´", "'").replace(" ", "")


# ----------------------------------------------------------------- akslar
def akslari_bul(veri, roller, kutu, u) -> dict:
    cemberler = [c for c in veri["cir"] if roller[c[0]] in AKS_ROLLERI and kutu_icinde(c[1], c[2], kutu)]
    c_iz = Izgara(200 * u)
    for i, c in enumerate(cemberler):
        c_iz.ekle_nokta(i, c[1], c[2])
    cizgiler = [s for s in veri["seg"] if roller[s[0]] == "aks_cizgisi"
                and (kutu_icinde(s[1], s[2], kutu) or kutu_icinde(s[3], s[4], kutu))
                and uzunluk(s[1:]) > 100 * u]
    l_iz = Izgara(300 * u)
    for i, s in enumerate(cizgiler):
        l_iz.ekle_nokta(i, s[1], s[2])
        l_iz.ekle_nokta(i, s[3], s[4])

    oylar: dict = {}  # ad -> {"dikey": [x...], "yatay": [y...]}
    for t in veri["txt"]:
        if roller[t[0]] not in AKS_ROLLERI or not kutu_icinde(t[1], t[2], kutu):
            continue
        ad = _temiz_etiket(t[5])
        if not AKS_ETIKET_RE.match(ad):
            continue
        px, py, r = t[1], t[2], None
        enm = None
        for i in c_iz.yakin(px, py, max(3 * t[3], 60 * u)):
            c = cemberler[i]
            m = math.hypot(c[1] - px, c[2] - py)
            if m <= max(c[3] * 1.2, t[3]) and c[3] <= max(10 * t[3], 150 * u) and (enm is None or m < enm):
                enm, px, py, r = m, c[1], c[2], c[3]
        ara = (r or 30 * u) * 3
        yon, deger, enm = None, None, None
        for i in l_iz.yakin(px, py, ara):
            s = cizgiler[i]
            for ex, ey in ((s[1], s[2]), (s[3], s[4])):
                m = math.hypot(ex - px, ey - py)
                if m <= ara and (enm is None or m < enm):
                    enm = m
                    if abs(s[3] - s[1]) < abs(s[4] - s[2]):
                        yon, deger = "dikey", (s[1] + s[3]) / 2
                    else:
                        yon, deger = "yatay", (s[2] + s[4]) / 2
        if yon is None:
            yon, deger = ("dikey", px) if ad[0].isdigit() else ("yatay", py)
        oylar.setdefault(ad, {"dikey": [], "yatay": [], "balon": []})
        oylar[ad][yon].append(deger)
        oylar[ad]["balon"].append([round(px, 2), round(py, 2), round(r or 0, 2)])

    dikey, yatay = [], []
    for ad, o in oylar.items():
        if len(o["dikey"]) >= len(o["yatay"]):
            dikey.append({"ad": ad, "x": sum(o["dikey"]) / len(o["dikey"]), "balonlar": o["balon"]})
        else:
            yatay.append({"ad": ad, "y": sum(o["yatay"]) / len(o["yatay"]), "balonlar": o["balon"]})
    dikey.sort(key=lambda a: a["x"])
    yatay.sort(key=lambda a: a["y"])
    return {"dikey": dikey, "yatay": yatay}


def aks_konumu(x, y, akslar, k_cm) -> dict:
    """En yakın dikey ve yatay aksa göre konum (cm) ve okunur metin."""
    sonuc = {"dikey": None, "dx_cm": None, "yatay": None, "dy_cm": None}
    parcalar = []
    if akslar["dikey"]:
        a = min(akslar["dikey"], key=lambda a: abs(x - a["x"]))
        d = round((x - a["x"]) * k_cm)
        sonuc.update(dikey=a["ad"], dx_cm=d)
        parcalar.append(f"{a['ad']} aksı üzerinde" if d == 0 else
                        f"{a['ad']} aksının {abs(d)} cm {'sağı' if d > 0 else 'solu'}")
    if akslar["yatay"]:
        a = min(akslar["yatay"], key=lambda a: abs(y - a["y"]))
        d = round((y - a["y"]) * k_cm)
        sonuc.update(yatay=a["ad"], dy_cm=d)
        parcalar.append(f"{a['ad']} aksı üzerinde" if d == 0 else
                        f"{a['ad']} aksının {abs(d)} cm {'yukarısı' if d > 0 else 'aşağısı'}")
    sonuc["metin"] = ", ".join(parcalar) if parcalar else "Aks bulunamadı"
    return sonuc


# ----------------------------------------------------------------- borular
def _cap_bul(metin: str):
    m = CAP_RE.search(metin.replace("%%c", "Ø").replace("%%C", "Ø"))
    if not m:
        return None
    v = int(m.group(1))
    return v if 10 <= v <= 2000 else None


def borulari_coz(veri, roller, kutu, u, tesisat) -> dict:
    P = []
    for s in veri["seg"]:
        if roller[s[0]] == tesisat and kutu_icinde((s[1] + s[3]) / 2, (s[2] + s[4]) / 2, kutu):
            P.append((s[1], s[2], s[3], s[4]))
    n = len(P)
    tol = 2 * u
    iz = Izgara(max(50 * u, tol * 10))
    for i, s in enumerate(P):
        iz.ekle_kutu(i, min(s[0], s[2]), min(s[1], s[3]), max(s[0], s[2]), max(s[1], s[3]))

    komsu = [set() for _ in range(n)]
    uc_derece = {}  # (i, 0|1) -> kaç parçaya değiyor
    for i, s in enumerate(P):
        for k, (ex, ey) in enumerate(((s[0], s[1]), (s[2], s[3]))):
            d = 0
            for j in iz.yakin(ex, ey, tol):
                if j == i:
                    continue
                q = P[j]
                m, _ = nokta_parca_mesafe(ex, ey, q[0], q[1], q[2], q[3])
                if m <= tol:
                    komsu[i].add(j)
                    komsu[j].add(i)
                    d += 1
            uc_derece[(i, k)] = d

    # --- Çap
    caplar = [None] * n
    kaynak = [None] * n
    cap_yazilari = []
    for t in veri["txt"]:
        rol = roller[t[0]]
        if rol not in ("cap_yazisi", tesisat):
            continue
        if not kutu_icinde(t[1], t[2], kutu):
            continue
        c = _cap_bul(t[5])
        if c:
            cap_yazilari.append((t[1], t[2], c))
    t_iz = Izgara(100 * u)
    for i, t in enumerate(cap_yazilari):
        t_iz.ekle_nokta(i, t[0], t[1])
    esik = 70 * u
    for i, s in enumerate(P):
        enm = None
        for j in t_iz.ara(min(s[0], s[2]) - esik, min(s[1], s[3]) - esik, max(s[0], s[2]) + esik, max(s[1], s[3]) + esik):
            t = cap_yazilari[j]
            m, _ = nokta_parca_mesafe(t[0], t[1], *s)
            if m <= esik and (enm is None or m < enm):
                enm, caplar[i] = m, t[2]
        if caplar[i]:
            kaynak[i] = "yazi"

    def yay(kosul):
        kuyruk = deque(i for i in range(n) if caplar[i])
        while kuyruk:
            i = kuyruk.popleft()
            for j in komsu[i]:
                if caplar[j] is None and kosul(i, j):
                    caplar[j] = caplar[i]
                    kaynak[j] = "devralindi"
                    kuyruk.append(j)

    def dirsek(i, j):
        # i ve j uç uca birleşiyor ve o düğümde yalnız bu iki parça var (dal/T yok)
        for ki, (ax, ay) in enumerate(((P[i][0], P[i][1]), (P[i][2], P[i][3]))):
            for kj, (bx, by) in enumerate(((P[j][0], P[j][1]), (P[j][2], P[j][3]))):
                if math.hypot(ax - bx, ay - by) <= tol and uc_derece[(i, ki)] == 1 and uc_derece[(j, kj)] == 1:
                    return True
        return False

    yay(lambda i, j: ayni_dogrultu(P[i], P[j]))
    yay(dirsek)

    # --- Sınıf
    sinif = [None] * n
    tohumlar = []
    for t in veri["txt"]:
        if roller[t[0]] == "yok_say" or not kutu_icinde(t[1], t[2], kutu):
            continue
        a = sade(t[5])
        etiket = "doseme_alti" if "DOSEMEDEN" in a else ("tavan_alti" if "TAVANDAN" in a else None)
        if not etiket:
            continue
        enm, eni = None, None
        for j in iz.yakin(t[1], t[2], 150 * u):
            m, _ = nokta_parca_mesafe(t[1], t[2], *P[j])
            if m <= 150 * u and (enm is None or m < enm):
                enm, eni = m, j
        if eni is not None:
            tohumlar.append((eni, etiket))
    kuyruk = deque()
    for i, e in tohumlar:
        if sinif[i] is None:
            sinif[i] = e
            kuyruk.append(i)
    while kuyruk:
        i = kuyruk.popleft()
        for j in komsu[i]:
            if sinif[j] is None:
                sinif[j] = sinif[i]
                kuyruk.append(j)

    bina = bina_siniri(veri, roller, kutu)
    if bina:
        pay = 10 * u
        for i, s in enumerate(P):
            mx, my = (s[0] + s[2]) / 2, (s[1] + s[3]) / 2
            if not (bina[0] - pay <= mx <= bina[2] + pay and bina[1] - pay <= my <= bina[3] + pay):
                sinif[i] = "bina_disi"
    sinif = [c or "belirsiz" for c in sinif]

    # Bağlı bileşenler (ağ) — hat uçları için
    bk = BirlesimKumesi(n)
    for i in range(n):
        for j in komsu[i]:
            bk.birlestir(i, j)
    return {
        "parcalar": P, "caplar": caplar, "kaynak": kaynak, "sinif": sinif,
        "komsu": komsu, "uc_derece": uc_derece, "ag": [bk.bul(i) for i in range(n)],
        "izgara": iz, "bina": bina,
    }


def bina_siniri(veri, roller, kutu):
    """Mimari duvar/beton uç noktalarının %2–%98 dilim kutusu (bina dış sınırı yaklaşığı)."""
    xs, ys = [], []
    for s in veri["seg"]:
        if roller[s[0]] in ("mimari_duvar", "mimari_beton") and kutu_icinde(s[1], s[2], kutu) and kutu_icinde(s[3], s[4], kutu):
            xs += (s[1], s[3])
            ys += (s[2], s[4])
    if len(xs) < 8:
        return None
    xs.sort()
    ys.sort()
    a, b = int(len(xs) * 0.02), int(len(xs) * 0.98) - 1
    return (xs[a], ys[a], xs[b], ys[b])


# ----------------------------------------------------------------- noktalar
def _kumeler(veri, roller, kutu, rol_kumesi, u, birlesme_cm=20, max_boyut_cm=400):
    """Sembol katmanlarındaki geometriyi (parça, çember, kapalı çokgen, INSERT) yakınlığa göre kümeler."""
    kutular = []
    for s in veri["seg"]:
        if roller[s[0]] in rol_kumesi and kutu_icinde((s[1] + s[3]) / 2, (s[2] + s[4]) / 2, kutu):
            kutular.append((min(s[1], s[3]), min(s[2], s[4]), max(s[1], s[3]), max(s[2], s[4])))
    for c in veri["cir"]:
        if roller[c[0]] in rol_kumesi and kutu_icinde(c[1], c[2], kutu):
            kutular.append((c[1] - c[3], c[2] - c[3], c[1] + c[3], c[2] + c[3]))
    for p in veri["ins"]:
        if roller[p[0]] in rol_kumesi and kutu_icinde(p[1], p[2], kutu):
            kutular.append((p[1], p[2], p[1], p[2]))
    if not kutular:
        return []
    pad = birlesme_cm * u / 2
    from .bolge import _kumele
    gruplar = _kumele(kutular, pad)
    sonuc = []
    for g in gruplar:
        w, h = (g[2] - g[0]), (g[3] - g[1])
        if max(w, h) > max_boyut_cm * u:
            continue
        sonuc.append(((g[0] + g[2]) / 2, (g[1] + g[3]) / 2, w, h))
    return sonuc


def _olcu(w, h, k_cm):
    def r5(v):
        return int(5 * round(v * k_cm / 5)) or round(v * k_cm)
    return f"{r5(w)}×{r5(h)}" if w > 0 and h > 0 else None


def _yazilar(veri, roller, kutu, rol_kumesi, desen):
    out = []
    for t in veri["txt"]:
        if roller[t[0]] in rol_kumesi and kutu_icinde(t[1], t[2], kutu):
            m = _temiz_etiket(t[5])
            if desen.match(m):
                out.append((t[1], t[2], t[5].strip()))
    return out


def _en_yakin(noktalar, x, y, esik):
    en, enm = None, None
    for p in noktalar:
        m = math.hypot(p[0] - x, p[1] - y)
        if m <= esik and (enm is None or m < enm):
            en, enm = p, m
    return en


def noktalari_bul(veri, roller, kutu, u, k_cm, tesisat, boru, akslar) -> list:
    tipler = TESISAT_NOKTALARI.get(tesisat, ())
    noktalar = []

    def ekle(tip, ad, x, y, olcu=None):
        noktalar.append({"tip": tip, "ad": ad, "x": x, "y": y, "olcu": olcu})

    if "kolon" in tipler:
        semboller = _kumeler(veri, roller, kutu, {"kolon_etiketi"}, u, 10, 80)
        for x, y, ad in _yazilar(veri, roller, kutu, {"kolon_etiketi"}, KOLON_RE):
            s = _en_yakin(semboller, x, y, 120 * u)
            ekle("kolon", ad, *(s[:2] if s else (x, y)))
    if "yagmur_kolon" in tipler:
        altigen = []
        for p in veri["pol"]:
            if roller[p[0]] in ("yagmur_boru", "yagmur_kolon_etiketi") and len(p[1]) == 12:
                xs, ys = p[1][0::2], p[1][1::2]
                cx, cy = sum(xs) / 6, sum(ys) / 6
                if kutu_icinde(cx, cy, kutu):
                    altigen.append((cx, cy, max(xs) - min(xs), max(ys) - min(ys)))
        etiketler = _yazilar(veri, roller, kutu, {"yagmur_kolon_etiketi"}, KOLON_RE)
        kullanilan = set()
        for a in altigen:
            e = _en_yakin(etiketler, a[0], a[1], 150 * u)
            if e:
                kullanilan.add(e)
            ekle("yagmur_kolon", e[2] if e else None, a[0], a[1], _olcu(a[2], a[3], k_cm))
        for e in etiketler:
            if e not in kullanilan:
                ekle("yagmur_kolon", e[2], e[0], e[1])
    if "rogar" in tipler:
        kumeler = _kumeler(veri, roller, kutu, {"rogar"}, u, 30, 400)
        etiketler = _yazilar(veri, roller, kutu, {"rogar"}, ROGAR_RE)
        for k in kumeler:
            e = _en_yakin(etiketler, k[0], k[1], 200 * u)
            ekle("rogar", e[2] if e else None, k[0], k[1], _olcu(k[2], k[3], k_cm))
    if "suzgec" in tipler:
        for k in _kumeler(veri, roller, kutu, {"suzgec"}, u, 20, 100):
            ekle("suzgec", None, k[0], k[1], _olcu(k[2], k[3], k_cm))
    if "menfez" in tipler:
        for k in _kumeler(veri, roller, kutu, {"menfez"}, u, 20, 300):
            ekle("menfez", None, k[0], k[1], _olcu(k[2], k[3], k_cm))

    # Hat uçları / perde çıkışları: ağda başka parçaya değmeyen uçlar (başka bir noktaya yakın olanlar hariç)
    P = boru["parcalar"]
    beton = [s for s in veri["seg"] if roller[s[0]] == "mimari_beton" and kutu_icinde(s[1], s[2], kutu)]
    b_iz = Izgara(100 * u)
    for i, s in enumerate(beton):
        b_iz.ekle_kutu(i, min(s[1], s[3]), min(s[2], s[4]), max(s[1], s[3]), max(s[2], s[4]))
    mevcut = [(p["x"], p["y"]) for p in noktalar]
    uclar = []
    for (i, k), d in boru["uc_derece"].items():
        if d:
            continue
        s = P[i]
        ex, ey = (s[0], s[1]) if k == 0 else (s[2], s[3])
        if _en_yakin(mevcut, ex, ey, 30 * u) or _en_yakin(uclar, ex, ey, 2 * u):
            continue
        uclar.append((ex, ey))
        perde = any(nokta_parca_mesafe(ex, ey, *beton[j][1:])[0] <= 30 * u for j in b_iz.yakin(ex, ey, 30 * u))
        ekle("perde_cikisi" if perde else "hat_ucu", None, ex, ey)

    # Adlandırma (yukarıdan aşağı, soldan sağa), çap, mahal, aks konumu
    on_ek = {"suzgec": "S", "rogar": "R", "menfez": "M", "hat_ucu": "T", "perde_cikisi": "T",
             "kolon": "K", "yagmur_kolon": "YK"}
    noktalar.sort(key=lambda p: (p["tip"] in ("hat_ucu", "perde_cikisi"), p["tip"], -round(p["y"] / (50 * u)), p["x"]))
    sayac: dict = {}
    mahal = MahalBulucu(veri, roller, kutu, u)
    for p in noktalar:
        if not p["ad"]:
            on = on_ek[p["tip"]]
            sayac[on] = sayac.get(on, 0) + 1
            p["ad"] = f"{on}-{sayac[on]:02d}"
        p["cap"] = _bagli_cap(boru, p["x"], p["y"], 100 * u)
        p["mahal"] = mahal.bul(p["x"], p["y"])
        p["aks"] = aks_konumu(p["x"], p["y"], akslar, k_cm)
        p["tip_adi"] = NOKTA_TIPLERI[p["tip"]]
    for i, p in enumerate(noktalar, 1):
        p["id"] = f"n{i}"
    return noktalar


def _bagli_cap(boru, x, y, esik):
    en, enm = None, None
    for j in boru["izgara"].yakin(x, y, esik):
        m, _ = nokta_parca_mesafe(x, y, *boru["parcalar"][j])
        if m <= esik and (enm is None or m < enm):
            enm, en = m, boru["caplar"][j]
    return en


class MahalBulucu:
    """En yakın mahal adı; nokta ile yazı arasında duvar (mimari_duvar/beton) olmayanı seçer."""

    def __init__(self, veri, roller, kutu, u):
        self.yazilar = [(t[1], t[2], t[5].strip()) for t in veri["txt"]
                        if roller[t[0]] == "mahal_adi" and kutu_icinde(t[1], t[2], kutu)]
        self.duvar = [s[1:] for s in veri["seg"] if roller[s[0]] in ("mimari_duvar", "mimari_beton")
                      and kutu_icinde(s[1], s[2], kutu)]
        self.iz = Izgara(100 * u)
        for i, s in enumerate(self.duvar):
            self.iz.ekle_kutu(i, min(s[0], s[2]), min(s[1], s[3]), max(s[0], s[2]), max(s[1], s[3]))

    def bul(self, x, y):
        if not self.yazilar:
            return None
        aday = sorted(self.yazilar, key=lambda t: (t[0] - x) ** 2 + (t[1] - y) ** 2)[:6]
        for t in aday:
            engel = False
            for j in self.iz.ara(min(x, t[0]), min(y, t[1]), max(x, t[0]), max(y, t[1])):
                d = self.duvar[j]
                if kesisir((x, y), (t[0], t[1]), (d[0], d[1]), (d[2], d[3])):
                    engel = True
                    break
            if not engel:
                return t[2]
        return aday[0][2]


# ----------------------------------------------------------------- ana giriş
def hesapla(veri: dict, esleme: dict, kutu: list, birim: str, tesisat: str,
            kat_sayisi: int | None = None, kat_yuksekligi_m: float | None = None) -> dict:
    roller = rol_dizisi(veri, esleme)
    k_cm = birim_cm(birim)
    u = 1.0 / k_cm
    k_m = k_cm / 100.0
    uyarilar = []

    akslar = akslari_bul(veri, roller, kutu, u)
    if not akslar["dikey"] or not akslar["yatay"]:
        uyarilar.append("Dikey ve yatay aksların ikisi de bulunamadı; aks konumları eksik olabilir. "
                        "Aks katmanı eşlemesini kontrol edin.")
    boru = borulari_coz(veri, roller, kutu, u, tesisat)
    if not boru["parcalar"]:
        uyarilar.append("Seçilen tesisat katmanında bu bölgede boru bulunamadı.")

    toplam: dict = {}
    parca_sayisi: dict = {}
    for i, s in enumerate(boru["parcalar"]):
        anahtar = (boru["sinif"][i], boru["caplar"][i])
        toplam[anahtar] = toplam.get(anahtar, 0.0) + uzunluk(s) * k_m
        parca_sayisi[anahtar] = parca_sayisi.get(anahtar, 0) + 1
    satirlar = [{"sinif": s, "sinif_adi": SINIFLAR[s], "cap": c, "uzunluk_m": round(v, 2), "tur": "yatay",
                 "parca_sayisi": parca_sayisi[(s, c)]}
                for (s, c), v in toplam.items()]
    sira = list(SINIFLAR)
    satirlar.sort(key=lambda r: (sira.index(r["sinif"]), r["cap"] is None, r["cap"] or 0))
    yazisiz = sum(r["uzunluk_m"] for r in satirlar if r["cap"] is None)
    if yazisiz > 0:
        uyarilar.append(f"{yazisiz:.2f} m boruya çap yazısı atanamadı (\"çap yazısız\").")

    noktalar = noktalari_bul(veri, roller, kutu, u, k_cm, tesisat, boru, akslar)

    # Düşey kolonlar: kolon sayısı × kat sayısı × kat yüksekliği (çap bazında)
    kolonlar = [p for p in noktalar if p["tip"] in ("kolon", "yagmur_kolon")]
    if kolonlar and kat_sayisi and kat_yuksekligi_m:
        grup: dict = {}
        for p in kolonlar:
            grup[p["cap"]] = grup.get(p["cap"], 0) + 1
        for cap, adet in sorted(grup.items(), key=lambda x: (x[0] is None, x[0] or 0)):
            satirlar.append({
                "sinif": "dusey", "sinif_adi": f"Düşey kolon ({adet} kolon × {kat_sayisi} kat × {kat_yuksekligi_m} m)",
                "cap": cap, "uzunluk_m": round(adet * kat_sayisi * kat_yuksekligi_m, 2), "tur": "dusey",
                "adet": adet,
            })
    elif kolonlar:
        uyarilar.append("Düşey kolon boyu için kat sayısı ve kat yüksekliği girilmedi.")

    return {
        "akslar": akslar,
        "metraj": satirlar,
        "noktalar": noktalar,
        "boru": {
            "parcalar": [[round(v, 2) for v in s] for s in boru["parcalar"]],
            "caplar": boru["caplar"],
            "sinif": boru["sinif"],
        },
        "bina": boru["bina"],
        "uyarilar": uyarilar,
        "ozet": {
            "toplam_yatay_m": round(sum(r["uzunluk_m"] for r in satirlar if r["tur"] == "yatay"), 2),
            "toplam_dusey_m": round(sum(r["uzunluk_m"] for r in satirlar if r["tur"] == "dusey"), 2),
            "nokta_sayisi": {t: sum(1 for p in noktalar if p["tip"] == t) for t in NOKTA_TIPLERI},
        },
    }
