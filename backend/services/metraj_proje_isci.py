"""
"Projeden hesapla" okuma işçisi — API sürecinden AYRI bir süreçte çalışır:

    python -m services.metraj_proje_isci <okuma_id>

Kaynak dosyayı GridFS'ten alır, okur (services/metraj_proje_okuyucu.py), sonuçları GridFS'e yazar
(geometri .npz, önizleme .json.gz) ve `metraj_proje_okumalari` belgesine yalnızca özet + dosya referanslarını yazar.
İlerleme ve nabız (heartbeat) Mongo'ya ~0,7 sn'de bir yazılır; API yalnızca bu belgeyi okur.
Büyük dosyalar (400.000+ çizgi, 50 MB+) API sürecini ve telefon arayüzünü kilitlemez.
"""
from __future__ import annotations

import gzip
import json
import os
import sys
import threading
import time
from datetime import datetime, timezone
from pathlib import Path

GRIDFS_KOVA = "metraj_proje"


def _simdi() -> str:
    return datetime.now(timezone.utc).isoformat()


def _db():
    from dotenv import load_dotenv
    from pymongo import MongoClient
    load_dotenv(Path(__file__).resolve().parents[1] / ".env")
    istemci = MongoClient(os.environ["MONGO_URL"])
    return istemci[os.environ["DB_NAME"]]


def calistir(okuma_id: str) -> int:
    from bson import ObjectId
    from gridfs import GridFSBucket

    from services import metraj_proje_okuyucu as okuyucu

    db = _db()
    kol = db.metraj_proje_okumalari
    belge = kol.find_one({"id": okuma_id})
    if not belge or belge.get("durum") not in ("bekliyor", "isleniyor"):
        return 0
    kova = GridFSBucket(db, bucket_name=GRIDFS_KOVA)

    durum = {"ilerleme": 1, "asama": "Dosya alınıyor", "son": 0.0}
    kilit = threading.Lock()

    def yaz(zorla=False):
        with kilit:
            if not zorla and time.monotonic() - durum["son"] < 0.7:
                return
            durum["son"] = time.monotonic()
            kol.update_one({"id": okuma_id}, {"$set": {
                "ilerleme": int(durum["ilerleme"]), "asama": durum["asama"], "nabiz": _simdi()}})

    def ayarla(ilerleme, asama=None, zorla=False):
        durum["ilerleme"] = max(durum["ilerleme"], min(99, ilerleme))
        if asama:
            durum["asama"] = asama
        yaz(zorla)

    kol.update_one({"id": okuma_id}, {"$set": {"durum": "isleniyor", "isci_pid": os.getpid(), "nabiz": _simdi(),
                                              "baslama": _simdi(), "hata": None}})
    ayarla(1, "Dosya alınıyor", True)
    try:
        veri = kova.open_download_stream(ObjectId(belge["kaynak_dosya_id"])).read()
        dwg = belge.get("tur") == "dwg"
        if dwg:
            ayarla(3, "DWG → DXF çevriliyor", True)
            veri = okuyucu.dwg_cevir(veri)

        # 1) ezdxf yükleme: süresi dosya boyuyla orantılı; tahmini ilerleme (5 → 45) ayrı iş parçacığında
        bitti = threading.Event()
        mb = max(len(veri) / 1_048_576, 0.1)
        beklenen = 2.0 + mb * 1.2  # sn (yaklaşık; ölçüme göre)
        bas = time.monotonic()

        def tahmin():
            while not bitti.wait(0.7):
                oran = (time.monotonic() - bas) / beklenen
                ayarla(5 + 40 * (1 - 1 / (1 + 1.5 * oran)), "Dosya okunuyor")

        ayarla(5, "Dosya okunuyor", True)
        t = threading.Thread(target=tahmin, daemon=True)
        t.start()
        ilk = {"yuklendi": False}

        def okuma_ilerleme(yuzde, _asama):
            if not ilk["yuklendi"]:
                ilk["yuklendi"] = True
                bitti.set()
            ayarla(45 + yuzde * 0.4, "Çizim öğeleri ayrıştırılıyor")

        try:
            geometri, ozet = okuyucu.oku(veri, okuma_ilerleme, dwg_kaynakli=dwg)
        finally:
            bitti.set()
        del veri

        ayarla(86, "Önizleme hazırlanıyor", True)
        onizleme = okuyucu.onizleme_olustur(geometri)
        onizleme_gz = gzip.compress(json.dumps(onizleme, ensure_ascii=False, separators=(",", ":")).encode("utf-8"), 6)
        ayarla(92, "Sonuç kaydediliyor", True)
        paket = okuyucu.geometri_paketle(geometri)
        meta = {"okuma_id": okuma_id, "firma_adi": belge.get("firma_adi")}
        geo_id = kova.upload_from_stream(f"{okuma_id}.geometri.npz", paket, metadata={**meta, "tur": "geometri"})
        oniz_id = kova.upload_from_stream(f"{okuma_id}.onizleme.json.gz", onizleme_gz,
                                          metadata={**meta, "tur": "onizleme"})
        ozet["onizleme_atlanan_parca"] = onizleme["atlanan_parca"]
        tahmini = okuyucu.tahmini_katsayi(ozet["birim_kodu"])
        sonuc = kol.update_one({"id": okuma_id}, {"$set": {
            "durum": "hazir", "ilerleme": 100, "asama": "Hazır", "ozet": ozet,
            "geometri_dosya_id": str(geo_id), "onizleme_dosya_id": str(oniz_id),
            "geometri_boyut": len(paket), "onizleme_boyut": len(onizleme_gz),
            "tahmini_katsayi": tahmini, "bitis": _simdi(), "nabiz": _simdi(),
        }})
        if sonuc.matched_count == 0:   # işlem sürerken liste/okuma silindi → sahipsiz dosya bırakma
            for dosya_id in (geo_id, oniz_id):
                try:
                    kova.delete(dosya_id)
                except Exception:
                    pass
            return 0
        # Liste bu revizyonu kullanır (daha yeni bir revizyon zaten hazırsa ona dokunma)
        liste = db.metraj_listeleri.find_one({"id": belge["liste_id"]}, {"_id": 0, "proje_okuma_id": 1})
        aktif = liste and liste.get("proje_okuma_id")
        aktif_rev = -1
        if aktif:
            a = kol.find_one({"id": aktif}, {"_id": 0, "revizyon_no": 1, "durum": 1})
            if a and a.get("durum") == "hazir":
                aktif_rev = a.get("revizyon_no", 0)
        if belge.get("revizyon_no", 0) >= aktif_rev:
            set_ = {"proje_okuma_id": okuma_id}
            if belge.get("birim_katsayisi"):
                set_["birim_katsayisi"] = belge["birim_katsayisi"]
            db.metraj_listeleri.update_one({"id": belge["liste_id"]}, {"$set": set_})
        return 0
    except okuyucu.OkumaHatasi as e:
        kol.update_one({"id": okuma_id}, {"$set": {"durum": "hata", "hata": str(e), "asama": "Hata", "nabiz": _simdi()}})
        return 0
    except MemoryError:
        kol.update_one({"id": okuma_id}, {"$set": {"durum": "hata", "asama": "Hata", "nabiz": _simdi(),
                                                  "hata": "Dosya bu sunucunun belleği için çok büyük."}})
        return 1
    except Exception as e:  # pragma: no cover - beklenmeyen
        kol.update_one({"id": okuma_id}, {"$set": {"durum": "hata", "asama": "Hata", "nabiz": _simdi(),
                                                  "hata": f"Dosya işlenemedi: {type(e).__name__}: {e}"[:500]}})
        return 1


if __name__ == "__main__":
    if os.name != "nt":
        try:
            os.nice(5)
        except Exception:
            pass
    sys.exit(calistir(sys.argv[1]))
