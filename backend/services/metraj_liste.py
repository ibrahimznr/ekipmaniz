"""Metraj listeleri / kalemleri / düzeltme geçmişi — ortak sabitler, hesaplar ve eski cetvellerden geçiş.

Koleksiyonlar
  metraj_listeleri      proje + blok tipi + sistem başına bir liste (durum, revizyon)
  metraj_kalemleri      listenin kalemleri; proje_miktari (otomatik/ilk giriş, değiştirilemez) +
                        duzeltilmis_miktar (kullanıcı düzeltmesi) → gecerli_miktar
  metraj_duzeltmeleri   değiştirilemez düzeltme geçmişi (yalnızca eklenir; güncelleme/silme ucu yoktur)

Eski `metraj_cetvelleri` belgeleri `gecis_calistir` ile taşınır. Geçiş tekrar çalıştırılabilir:
liste `eski_cetvel_id`, kalem `eski_satir_anahtari` ile tekilleşir ve yalnızca `$setOnInsert` yazılır,
böylece taşınan kayıtlar üzerindeki düzeltmeler ikinci çalıştırmada ezilmez. Eski belgeler silinmez.
"""
import logging
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from services.metraj_cap import normalize_cap

logger = logging.getLogger(__name__)

SISTEMLER = ["Isıtma", "Temiz Su", "Pis Su", "Yağmur Suyu", "Yangın", "Doğalgaz", "Havalandırma", "Diğer"]
DURUMLAR = ["taslak", "kontrolde", "onaylı"]
BIRIMLER = ["m", "adet", "kg", "takım"]
KAYNAKLAR = ["manuel", "otomatik", "otomatik+düzeltilmiş", "otomatik-tahmin"]
GUVENLER = ["yüksek", "orta", "düşük", "ölçülemez"]
BOLUM_ONERILERI = ["Kazan dairesi", "Bodrum dağıtım", "Kolonlar", "Kat holü", "Daire içi", "Şaft", "Çatı",
                   "Otopark", "Bahçe / çevre"]
MALZEME_ONERILERI = ["Siyah çelik boru", "Galvaniz boru", "PPRC boru", "Cam elyaf takviyeli PPRC", "PE-X",
                     "PVC pis su borusu", "Kollektör", "Vana", "Fittings", "Denge kabı", "Bakır boru",
                     "Çelik kanal", "Spiro kanal"]
VARSAYILAN_FIRE = 10.0
# Düzeltme geçmişine yazılan (ve düzeltme ucuyla değiştirilebilen) kalem alanları
DUZELTILEBILIR = ["duzeltilmis_miktar", "cap", "malzeme", "bolum", "birim", "fire_orani", "guven", "not"]
SEBEP_EN_AZ = 5
# Eski cetvel birimlerinin yeni karşılığı; karşılığı olmayanlar (m², m³, ton, lt…) olduğu gibi korunur
_ESKI_BIRIM = {"adet": "adet", "m": "m", "metre": "m", "kg": "kg", "takım": "takım", "takim": "takım"}
# DXF tesisat rolü → liste sistemi
DXF_SISTEM = {"pis_su_boru": "Pis Su", "yagmur_boru": "Yağmur Suyu", "temiz_su_boru": "Temiz Su",
              "sicak_su_boru": "Temiz Su", "isitma_boru": "Isıtma", "havalandirma_kanali": "Havalandırma"}


def simdi() -> str:
    return datetime.now(timezone.utc).isoformat()


def kullanici_adi(user: dict) -> str:
    return user.get("ad_soyad") or user.get("username") or user.get("email") or ""


def sayi_mi(v) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def gecerli_miktar(kalem: dict) -> Optional[float]:
    d = kalem.get("duzeltilmis_miktar")
    return d if sayi_mi(d) else (kalem.get("proje_miktari") if sayi_mi(kalem.get("proje_miktari")) else None)


def kalem_hesapla(kalem: dict) -> dict:
    """Türetilmiş alanlar: gecerli_miktar, fire_dahil, cap_anahtar, kaynak (otomatik → otomatik+düzeltilmiş)."""
    kalem["cap"] = normalize_cap(kalem.get("cap"))
    g = gecerli_miktar(kalem)
    kalem["gecerli_miktar"] = g
    fire = kalem.get("fire_orani") if sayi_mi(kalem.get("fire_orani")) else 0.0
    kalem["fire_dahil"] = round(g * (1 + fire / 100.0), 3) if g is not None else None
    if kalem.get("kaynak") in ("otomatik", "otomatik+düzeltilmiş"):
        kalem["kaynak"] = "otomatik+düzeltilmiş" if sayi_mi(kalem.get("duzeltilmis_miktar")) else "otomatik"
    return kalem


def cakisma_belgesi(kalem: dict) -> dict:
    """services.cakisma `updated_at` bekler; kalemde alan adı `guncelleme_tarihi`."""
    return {**{k: v for k, v in kalem.items() if k != "_id"}, "updated_at": kalem.get("guncelleme_tarihi")}


def geri_alinacak(gecmis: List[dict]) -> Optional[dict]:
    """duzeltilmis_miktar için geri alınacak düzeltme: henüz geri alınmamış en son normal düzeltme.

    Geri alma kayıtları `geri_alinan_id` ile hangi düzeltmeyi geri aldığını tutar; art arda geri alma
    zinciri böylece bir önceki değerlere sırayla döner (null'a kadar).
    """
    kayitlar = sorted((g for g in gecmis if g.get("alan") == "duzeltilmis_miktar"), key=lambda g: g.get("tarih") or "")
    geri_alinanlar = {g.get("geri_alinan_id") for g in kayitlar if g.get("geri_alinan_id")}
    for g in reversed(kayitlar):
        if g.get("geri_alinan_id"):
            continue
        if g["id"] in geri_alinanlar:
            continue
        return g
    return None


async def revizyon_uygula(db, liste: dict, user: dict) -> dict:
    """Onaylı listede değişiklik: durum → kontrolde, revizyon +1, revizyon bilgisi. Diğer durumlarda yalnız tarih."""
    now = simdi()
    set_ = {"guncelleyen": user.get("id"), "guncelleyen_adi": kullanici_adi(user), "guncelleme_tarihi": now}
    inc = {}
    if liste.get("durum") == "onaylı":
        set_["durum"] = "kontrolde"
        set_["revizyon_bilgisi"] = {"tarih": now, "kullanici": user.get("id"), "kullanici_adi": kullanici_adi(user),
                                    "onceki_durum": "onaylı"}
        inc = {"revizyon": 1}
    guncelleme = {"$set": set_}
    if inc:
        guncelleme["$inc"] = inc
    await db.metraj_listeleri.update_one({"id": liste["id"]}, guncelleme)
    return set_


# ---------------------------------------------------------------- eski cetvellerden geçiş

async def _cetvel_firmasi(db, c: dict) -> Optional[str]:
    if c.get("firma_adi"):
        return c["firma_adi"]
    if c.get("proje_id"):
        p = await db.projeler.find_one({"id": c["proje_id"]}, {"_id": 0, "firma_adi": 1})
        if p and p.get("firma_adi"):
            return p["firma_adi"]
    if c.get("rapor_id"):
        r = await db.raporlar.find_one({"id": c["rapor_id"]}, {"_id": 0, "firma": 1})
        if r and r.get("firma"):
            return r["firma"]
    if c.get("created_by"):
        u = await db.users.find_one({"id": c["created_by"]}, {"_id": 0, "firma_adi": 1})
        if u and u.get("firma_adi"):
            return u["firma_adi"]
    return None


async def gecis_indeksleri(db) -> None:
    await db.metraj_listeleri.create_index("id", unique=True)
    await db.metraj_listeleri.create_index([("firma_adi", 1), ("proje_id", 1)])
    await db.metraj_listeleri.create_index("eski_cetvel_id", unique=True,
                                           partialFilterExpression={"eski_cetvel_id": {"$type": "string"}})
    await db.metraj_kalemleri.create_index("id", unique=True)
    await db.metraj_kalemleri.create_index([("liste_id", 1), ("sira", 1)])
    await db.metraj_kalemleri.create_index("eski_satir_anahtari", unique=True,
                                           partialFilterExpression={"eski_satir_anahtari": {"$type": "string"}})
    await db.metraj_duzeltmeleri.create_index("id", unique=True)
    await db.metraj_duzeltmeleri.create_index([("kalem_id", 1), ("tarih", 1)])


async def gecis_calistir(db, kuru: bool = False) -> Dict[str, Any]:
    """metraj_cetvelleri → metraj_listeleri + metraj_kalemleri. Tekrar çalıştırılabilir; eski belgeler silinmez."""
    rapor = {"cetvel": 0, "liste_eklenen": 0, "kalem_eklenen": 0, "kalem_mevcut": 0, "firmasiz_atlanan": [],
             "birimi_korunan": 0}
    if not kuru:
        await gecis_indeksleri(db)
    async for c in db.metraj_cetvelleri.find({}, {"_id": 0}):
        rapor["cetvel"] += 1
        firma = await _cetvel_firmasi(db, c)
        if not firma:
            rapor["firmasiz_atlanan"].append(c.get("id"))
            continue
        proje_id = c.get("proje_id")
        if not proje_id and c.get("rapor_id"):
            r = await db.raporlar.find_one({"id": c["rapor_id"]}, {"_id": 0, "proje_id": 1})
            proje_id = (r or {}).get("proje_id")
        mevcut = await db.metraj_listeleri.find_one({"eski_cetvel_id": c["id"]}, {"_id": 0, "id": 1})
        liste_id = mevcut["id"] if mevcut else str(uuid.uuid4())
        tarih = c.get("created_at") or simdi()
        liste = {
            "id": liste_id, "firma_adi": firma, "proje_id": proje_id, "blok_tipi": "", "blok_adedi": 1,
            "sistem": "Diğer", "baslik": c.get("baslik") or "Metraj Cetveli", "aciklama": c.get("aciklama") or "",
            "durum": "taslak", "revizyon": 0, "varsayilan_fire_orani": 0.0,
            "olusturan": c.get("created_by"), "olusturan_adi": "", "olusturma_tarihi": tarih,
            "guncelleyen": c.get("created_by"), "guncelleyen_adi": "", "guncelleme_tarihi": c.get("updated_at") or tarih,
            "eski_cetvel_id": c["id"], "eski": {"rapor_id": c.get("rapor_id"), "genel_toplam": c.get("genel_toplam")},
        }
        if not mevcut:
            rapor["liste_eklenen"] += 1
            if not kuru:
                await db.metraj_listeleri.update_one({"eski_cetvel_id": c["id"]}, {"$setOnInsert": liste}, upsert=True)
        for i, s in enumerate(c.get("satirlar") or []):
            anahtar = f"{c['id']}:{s.get('id') or i}"
            if await db.metraj_kalemleri.find_one({"eski_satir_anahtari": anahtar}, {"_id": 1}):
                rapor["kalem_mevcut"] += 1
                continue
            eski_birim = str(s.get("birim") or "").strip()
            birim = _ESKI_BIRIM.get(eski_birim.lower(), eski_birim or "adet")
            if birim not in BIRIMLER:
                rapor["birimi_korunan"] += 1
            miktar = s.get("miktar")
            otomatik = "DXF metraj" in (s.get("aciklama") or "")
            kalem = kalem_hesapla({
                "id": str(uuid.uuid4()), "liste_id": liste_id, "firma_adi": firma, "sira": s.get("sira_no") or i + 1,
                "bolum": "", "malzeme": s.get("malzeme_adi") or "", "cap": "", "birim": birim,
                "proje_miktari": float(miktar) if sayi_mi(miktar) else None, "duzeltilmis_miktar": None,
                "fire_orani": 0.0, "kaynak": "otomatik" if otomatik else "manuel",
                "guven": "orta" if otomatik else "yüksek", "kaynak_referansi": None, "not": s.get("aciklama") or "",
                "olusturan": c.get("created_by"), "olusturma_tarihi": tarih, "guncelleme_tarihi": tarih,
                "eski_satir_anahtari": anahtar,
                "eski": {k: s.get(k) for k in ("poz_no", "birim", "birim_fiyat", "birim_agirlik", "toplam",
                                                "toplam_agirlik") if s.get(k) not in (None, "")},
            })
            rapor["kalem_eklenen"] += 1
            if not kuru:
                await db.metraj_kalemleri.update_one({"eski_satir_anahtari": anahtar}, {"$setOnInsert": kalem}, upsert=True)
    if rapor["firmasiz_atlanan"]:
        logger.warning("Metraj geçişi: firması bulunamayan %d cetvel taşınmadı: %s",
                       len(rapor["firmasiz_atlanan"]), rapor["firmasiz_atlanan"])
    return rapor
