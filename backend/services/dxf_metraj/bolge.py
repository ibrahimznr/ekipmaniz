"""Kat paftası bölgelerini otomatik bulma (Faz 5).

Bir DXF'te birden çok kat planı yan yana durur. Aks çizgileri birbirini kestiği için her planın
aksları bir küme oluşturur; kümeler birleşim-kümesiyle bulunur, kat başlığı yazıları
("3. BODRUM KAT PLANI" …) en yakın kümeye atanır. Aks yoksa mimari duvarlar kümelenir.
"""
from __future__ import annotations

import re

from .geometri import BirlesimKumesi, Izgara
from .katman import sade

BASLIK_RE = re.compile(r"(BODRUM|ZEMIN|ASMA|CATI|NORMAL|\bKAT\b).*\bPLAN|\bPLAN.*\bKAT\b")


def birim_cm(birim: str) -> float:
    """1 çizim birimi kaç cm."""
    return {"mm": 0.1, "cm": 1.0, "m": 100.0}.get(birim, 1.0)


def kat_kodu_tahmin(metin: str) -> str | None:
    a = sade(metin)
    m = re.search(r"(\d+)\s*\.?\s*BODRUM", a)
    if m:
        return f"{int(m.group(1))}B"
    if "BODRUM" in a:
        return "1B"
    if "ZEMIN" in a:
        return "Z"
    m = re.search(r"(\d+)\s*\.?\s*(NORMAL\s*)?KAT", a)
    if m:
        return f"{int(m.group(1))}K"
    return None


def rol_dizisi(veri: dict, esleme: dict) -> list:
    return [esleme.get(k) for k in veri["katmanlar"]]


def _kumele(kutular: list, pad: float) -> list:
    """Genişletilmiş kutuları kesişenler birleşecek şekilde kümeler; küme kutularını döner."""
    if not kutular:
        return []
    diag = max(max(k[2] - k[0], k[3] - k[1]) for k in kutular)
    iz = Izgara(max(diag, pad * 4, 1.0))
    for i, k in enumerate(kutular):
        iz.ekle_kutu(i, k[0] - pad, k[1] - pad, k[2] + pad, k[3] + pad)
    bk = BirlesimKumesi(len(kutular))
    for i, k in enumerate(kutular):
        for j in iz.ara(k[0] - pad, k[1] - pad, k[2] + pad, k[3] + pad):
            if j <= i:
                continue
            m = kutular[j]
            if not (m[0] - pad > k[2] + pad or m[2] + pad < k[0] - pad or
                    m[1] - pad > k[3] + pad or m[3] + pad < k[1] - pad):
                bk.birlestir(i, j)
    gruplar: dict = {}
    for i, k in enumerate(kutular):
        r = bk.bul(i)
        g = gruplar.get(r)
        if g is None:
            gruplar[r] = [k[0], k[1], k[2], k[3], 1]
        else:
            g[0] = min(g[0], k[0]); g[1] = min(g[1], k[1])
            g[2] = max(g[2], k[2]); g[3] = max(g[3], k[3]); g[4] += 1
    return list(gruplar.values())


def bolgeleri_bul(veri: dict, esleme: dict, birim: str = "cm") -> list:
    roller = rol_dizisi(veri, esleme)
    u = 1.0 / birim_cm(birim)  # 1 cm kaç birim

    basliklar = [t for t in veri["txt"] if roller[t[0]] == "kat_basligi" and BASLIK_RE.search(sade(t[5]))]
    if not basliklar:
        basliklar = [t for t in veri["txt"] if roller[t[0]] != "yok_say" and BASLIK_RE.search(sade(t[5]))]

    aks = [s for s in veri["seg"] if roller[s[0]] == "aks_cizgisi"]
    kutular = [(min(s[1], s[3]), min(s[2], s[4]), max(s[1], s[3]), max(s[2], s[4])) for s in aks]
    gruplar = [g for g in _kumele(kutular, 100 * u) if g[4] >= 2]
    if not gruplar:
        duvar = [s for s in veri["seg"] if roller[s[0]] in ("mimari_duvar", "mimari_beton")]
        kutular = [(min(s[1], s[3]), min(s[2], s[4]), max(s[1], s[3]), max(s[2], s[4])) for s in duvar]
        gruplar = [g for g in _kumele(kutular, 300 * u) if g[4] >= 8]
    if not gruplar:
        b = veri["bbox"]
        gruplar = [[b[0], b[1], b[2], b[3], 1]]

    # Her başlığı en yakın kümeye ata (kutu mesafesi)
    atanan: dict = {}
    for t in basliklar:
        x, y = t[1], t[2]
        en, enm = None, None
        for gi, g in enumerate(gruplar):
            dx = max(g[0] - x, 0, x - g[2])
            dy = max(g[1] - y, 0, y - g[3])
            m = (dx * dx + dy * dy) ** 0.5
            if enm is None or m < enm:
                en, enm = gi, m
        g = gruplar[en]
        if enm <= 0.6 * max(g[2] - g[0], g[3] - g[1]):
            onceki = atanan.get(en)
            if onceki is None or enm < onceki[1]:
                atanan[en] = (t, enm)

    # Kutu = aks kümesi (+ başlık), bina dışındaki rögar vb. için %15 pay; komşu planlarla
    # çakışan pay iki plan arasındaki boşluğun ortasından kesilir.
    cekirdek = []
    for gi, g in enumerate(gruplar):
        kutu = [g[0], g[1], g[2], g[3]]
        baslik = atanan.get(gi, (None,))[0]
        if baslik:
            kutu = [min(kutu[0], baslik[1]), min(kutu[1], baslik[2]), max(kutu[2], baslik[1]), max(kutu[3], baslik[2])]
        cekirdek.append((kutu, baslik))
    bolgeler = []
    for gi, (k, baslik) in enumerate(cekirdek):
        pad = 0.15 * max(k[2] - k[0], k[3] - k[1])
        kutu = [k[0] - pad, k[1] - pad, k[2] + pad, k[3] + pad]
        for gj, (m, _) in enumerate(cekirdek):
            if gj == gi:
                continue
            dikey_ortusur = m[1] < k[3] and m[3] > k[1]
            yatay_ortusur = m[0] < k[2] and m[2] > k[0]
            if dikey_ortusur and m[0] >= k[2]:
                kutu[2] = min(kutu[2], (k[2] + m[0]) / 2)
            if dikey_ortusur and m[2] <= k[0]:
                kutu[0] = max(kutu[0], (k[0] + m[2]) / 2)
            if yatay_ortusur and m[1] >= k[3]:
                kutu[3] = min(kutu[3], (k[3] + m[1]) / 2)
            if yatay_ortusur and m[3] <= k[1]:
                kutu[1] = max(kutu[1], (k[1] + m[3]) / 2)
        bolgeler.append({
            "ad": baslik[5] if baslik else None,
            "kutu": [round(v, 2) for v in kutu],
            "kat_kodu_tahmini": kat_kodu_tahmin(baslik[5]) if baslik else None,
            "oto": True,
        })
    bolgeler.sort(key=lambda b: (round(-b["kutu"][3] / max(1.0, 1000 * u)), b["kutu"][0]))
    for i, b in enumerate(bolgeler, 1):
        b["id"] = f"b{i}"
        b["ad"] = b["ad"] or f"Bölge {i}"
    return bolgeler
