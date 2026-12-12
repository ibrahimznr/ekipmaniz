"""Tek seferlik geçiş (2026-12-12): deneme kullanıcılarını "ekipmaniz" firmasına taşır.

Kayıt artık yalnız Periyodik Kontrol Firmaları'ndaki firmaları kabul ettiği için:
1. Periyodik kontrol firmaları listesinde "Ekipmanİz" (kısa ad "ekipmaniz") yoksa eklenir.
2. Platform admini olmayan ve test paketinin `_e0de845a` hesaplarından olmayan kullanıcıların
   firması "ekipmaniz" olur.
3. Bu kullanıcıların eski firmalarına ait kayıtlar (firma_adi / firma alanı) da "ekipmaniz"e taşınır,
   böylece verilerine erişimleri sürer. Denetim kayıtları (`denetim_kayitlari`) geçmiş olduğu için değişmez.

Kullanım (backend klasöründe):
    python -m scripts.firma_ekipmaniz_gecis            # yalnız sayar, değiştirmez
    python -m scripts.firma_ekipmaniz_gecis --uygula   # uygular
"""
from __future__ import annotations

import os
import sys
import uuid
from datetime import datetime, timezone

from dotenv import load_dotenv
from pymongo import MongoClient

HEDEF = "ekipmaniz"
HARIC_KULLANICI = "_e0de845a"
DOKUNMA = {"denetim_kayitlari", "users"}
ALANLAR = ("firma_adi", "firma")


def main(uygula: bool):
    load_dotenv(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), ".env"))
    db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
    simdi = datetime.now(timezone.utc).isoformat()

    import re
    ad_re = re.compile(f"^{HEDEF}$", re.IGNORECASE)   # "Ekipmaniz" kısa adlı kayıt da sayılır
    pk = db.pk_firmalari.find_one({"$or": [{"kisa_ad": ad_re}, {"unvan": ad_re}, {"unvan": "Ekipmanİz"}]})
    print("PK firması:", "var" if pk else "eklenecek (Ekipmanİz / ekipmaniz)")
    if not pk and uygula:
        db.pk_firmalari.insert_one({
            "id": str(uuid.uuid4()), "unvan": "Ekipmanİz", "kisa_ad": HEDEF, "adres": None, "telefon": None,
            "eposta": None, "web": None, "vergi_dairesi": None, "vergi_no": None, "mersis_no": None,
            "sorumlu_mudur": None, "notlar": None, "aktif": True, "logo_dosya_id": None, "akreditasyonlar": [],
            "olcu_aletleri": [], "muayene_belgeleri": [], "dosyalar": [], "created_at": simdi,
            "created_by": "scripts.firma_ekipmaniz_gecis", "updated_at": None})

    kul_filtre = {"role": {"$ne": "admin"}, "username": {"$not": {"$regex": f"{HARIC_KULLANICI}$"}},
                  "firma_adi": {"$nin": [None, "", HEDEF]}}
    kullanicilar = list(db.users.find(kul_filtre, {"_id": 0, "id": 1, "username": 1, "firma_adi": 1}))
    eski = sorted({u["firma_adi"] for u in kullanicilar})
    print(f"Kullanıcılar ({len(kullanicilar)}):", ", ".join(f"{u['username']} [{u['firma_adi']}]" for u in kullanicilar))
    print("Taşınacak firmalar:", eski)
    if not eski:
        return

    for c in sorted(db.list_collection_names()):
        if c in DOKUNMA or c.startswith("system."):
            continue
        for alan in ALANLAR:
            flt = {alan: {"$in": eski}}
            n = db[c].count_documents(flt)
            if not n:
                continue
            if c == "portal_firmalari" and db[c].find_one({alan: HEDEF}):
                print(f"  {c}.{alan}: {n} — hedef firmanın kartı zaten var, atlandı")
                continue
            print(f"  {c}.{alan}: {n}")
            if uygula:
                db[c].update_many(flt, {"$set": {alan: HEDEF}})

    if uygula:
        r = db.users.update_many({**kul_filtre, "id": {"$in": [u["id"] for u in kullanicilar]}},
                                 {"$set": {"firma_adi": HEDEF, "updated_at": simdi}})
        print("Kullanıcı güncellendi:", r.modified_count)
    else:
        print("Kuru çalıştırma — değişiklik yapılmadı (--uygula ile uygulayın).")


if __name__ == "__main__":
    main("--uygula" in sys.argv)
