"""
Metraj saha takibi — metrajı sahaya gelen malzemeyle karşılaştırma.

Gelen malzeme ikinci bir yapıda tutulmaz: mevcut Mekanik › Sevkiyat kaydına (`mek_sevkiyatlar`) yazılır; metraj
alanları (`metraj: {malzeme, cap, blok_tipi, ortak_depo}`) eklenir, onay kalemi bu girişte isteğe bağlıdır.
İrsaliye fotoğrafı GridFS `metraj_saha` kovasına yazılır (`storage_path = "gridfs:metraj_saha:<id>"`); sevkiyat
ekranının foto ucu bu öneki tanır.

Karşılaştırma satırı = malzeme + çap + birim:
  metraj = Σ geçerli miktar × (1 + fire) × liste blok adedi   (proje özetiyle aynı hesap)
  gelen  = Σ sevkiyat miktarı (Red olanlar hariç)
  kırmızı: gelen > metraj × 1,15        sarı: gelen < metraj × 0,5 ve iş ilerlemesi ≥ %70
"""
from __future__ import annotations

from collections import defaultdict
from typing import Dict, List, Optional

from services.metraj_cap import cap_sira_anahtari, normalize_cap

KIRMIZI_ORAN = 1.15
SARI_ORAN = 0.5
ILERLEME_ESIK = 70.0
KOVA = "metraj_saha"
KIRMIZI_METIN = "Metraj eksik olabilir. Kalem 'ölçülemez' ise imalat ölçüsünü girin."
SARI_METIN = ("İş ilerlemesi %{ilerleme:.0f} iken gelen malzeme metrajın yarısından az: metraj fazla olabilir "
              "ya da malzeme girişleri eksik.")
SEBEP_ONERISI = "Saha tüketimine göre"
# İmalat iş kalemi grubu → metraj sistemi
GRUP_SISTEM = {"isitma": "Isıtma", "temiz su": "Temiz Su", "pis su": "Pis Su", "yagmur suyu": "Yağmur Suyu",
               "yangin": "Yangın", "dogalgaz": "Doğalgaz", "havalandirma": "Havalandırma"}
_TR = str.maketrans("çğıöşüÇĞİÖŞÜ", "cgiosuCGIOSU")


def _sade(s: str) -> str:
    return (s or "").translate(_TR).casefold().strip()


def anahtar(malzeme, cap, birim) -> tuple:
    return (" ".join((malzeme or "").split()).casefold(), normalize_cap(cap), (birim or "").strip())


def _fire(k: dict) -> float:
    f = k.get("fire_orani")
    return 1 + (float(f) / 100.0 if isinstance(f, (int, float)) and not isinstance(f, bool) else 0.0)


def imalat_ilerlemesi(is_kalemleri: List[dict], kayitlar: List[dict]) -> Dict[str, float]:
    """Sistem başına ortalama ilerleme (%): Tamamlandı/Kontrol edildi 100, Devam/Uygunsuz yüzde (yoksa 50)."""
    grup = {k["id"]: GRUP_SISTEM.get(_sade(k.get("grup"))) for k in is_kalemleri}
    toplam = defaultdict(list)
    for r in kayitlar:
        sistem = grup.get(r.get("is_kalemi_id"))
        if not sistem:
            continue
        d = r.get("durum")
        if d in ("Tamamlandi", "KontrolEdildi"):
            v = 100.0
        elif d in ("Devam", "Uygunsuz"):
            v = float(r["yuzde"]) if isinstance(r.get("yuzde"), (int, float)) else 50.0
        else:
            v = 0.0
        toplam[sistem].append(v)
    return {s: round(sum(v) / len(v), 1) for s, v in toplam.items() if v}


def karsilastir(listeler: List[dict], kalemler: List[dict], gelenler: List[dict],
                ilerleme: Optional[Dict[str, float]] = None) -> List[dict]:
    ilerleme = ilerleme or {}
    liste_map = {l["id"]: l for l in listeler}
    satir: Dict[tuple, dict] = {}

    def al(a, malzeme, cap, birim):
        return satir.setdefault(a, {"malzeme": " ".join((malzeme or "").split()), "cap": normalize_cap(cap),
                                    "birim": birim or "", "metraj": 0.0, "gelen": 0.0, "kalemler": [],
                                    "gelen_kayit": 0, "olculemez": 0, "sistemler": set()})

    for k in kalemler:
        l = liste_map.get(k.get("liste_id"))
        if not l:
            continue
        s = al(anahtar(k.get("malzeme"), k.get("cap"), k.get("birim")), k.get("malzeme"), k.get("cap"), k.get("birim"))
        g = k.get("gecerli_miktar")
        adet = int(l.get("blok_adedi") or 1)
        katki = (g * _fire(k) * adet) if isinstance(g, (int, float)) else 0.0
        s["metraj"] += katki
        s["sistemler"].add(l.get("sistem") or "")
        if k.get("guven") == "ölçülemez":
            s["olculemez"] += 1
        s["kalemler"].append({"id": k["id"], "liste_id": l["id"], "liste_baslik": l.get("baslik") or "",
                              "blok_tipi": l.get("blok_tipi") or "", "blok_adedi": adet, "bolum": k.get("bolum") or "",
                              "gecerli_miktar": g, "proje_miktari": k.get("proje_miktari"),
                              "duzeltilmis_miktar": k.get("duzeltilmis_miktar"), "guven": k.get("guven"),
                              "metraj": round(katki, 3)})
    for gk in gelenler:
        m = gk.get("metraj") or {}
        s = al(anahtar(m.get("malzeme"), m.get("cap"), gk.get("birim")), m.get("malzeme"), m.get("cap"), gk.get("birim"))
        s["gelen"] += float(gk.get("miktar") or 0)
        s["gelen_kayit"] += 1

    out = []
    for s in satir.values():
        metraj, gelen = round(s["metraj"], 3), round(s["gelen"], 3)
        il = max((ilerleme.get(x) for x in s["sistemler"] if ilerleme.get(x) is not None), default=None)
        uyari = None
        if gelen > round(metraj * KIRMIZI_ORAN, 6) and gelen > 0:
            uyari = {"seviye": "kirmizi", "metin": KIRMIZI_METIN}
        elif metraj > 0 and gelen < round(metraj * SARI_ORAN, 6) and il is not None and il >= ILERLEME_ESIK:
            uyari = {"seviye": "sari", "metin": SARI_METIN.format(ilerleme=il)}
        out.append({
            "malzeme": s["malzeme"], "cap": s["cap"], "birim": s["birim"], "metraj": metraj, "gelen": gelen,
            "fark": round(gelen - metraj, 3), "yuzde": round(gelen / metraj * 100, 1) if metraj else None,
            "ilerleme": il, "uyari": uyari, "olculemez": s["olculemez"], "gelen_kayit": s["gelen_kayit"],
            "kalemler": s["kalemler"],
        })
    sira = {"kirmizi": 0, "sari": 1}
    out.sort(key=lambda r: (sira.get((r["uyari"] or {}).get("seviye"), 2), r["malzeme"].casefold(),
                            cap_sira_anahtari(r["cap"])))
    return out


async def foto_oku(storage_path: str):
    """'gridfs:<kova>:<id>' → (bayt, mime) ya da (None, None)."""
    from bson import ObjectId
    from motor.motor_asyncio import AsyncIOMotorGridFSBucket

    from database import db
    try:
        _on, kova, oid = storage_path.split(":", 2)
        akis = await AsyncIOMotorGridFSBucket(db, bucket_name=kova).open_download_stream(ObjectId(oid))
        icerik = await akis.read()
        return icerik, (akis.metadata or {}).get("mime") or "image/jpeg"
    except Exception:
        return None, None
