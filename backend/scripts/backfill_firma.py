"""Firma alanı eklenen koleksiyonlarda eski kayıtlara firma_adi doldurur.

2026-12-07 izolasyon turunda metraj_cetvelleri ve gdrafts koleksiyonlarına `firma_adi` eklendi.
Bu alanı olmayan eski kayıtlar yalnızca platform admin'e görünür. Bu betik, kaydın bağlı olduğu
proje (projeler.firma_adi) ya da raporun (raporlar.firma) firmasını yazar.

Varsayılan olarak yalnızca rapor verir (kuru çalıştırma); yazmak için --apply:

    cd backend
    .\\venv\\Scripts\\python.exe -m scripts.backfill_firma            # rapor
    .\\venv\\Scripts\\python.exe -m scripts.backfill_firma --apply    # yaz
"""
from __future__ import annotations

import argparse
import asyncio
import os
from pathlib import Path

from dotenv import load_dotenv
from motor.motor_asyncio import AsyncIOMotorClient

load_dotenv(Path(__file__).resolve().parent.parent / ".env")

_MISSING = {"$or": [{"firma_adi": None}, {"firma_adi": {"$exists": False}}, {"firma_adi": ""}]}


async def _firma_for(db, proje_id, rapor_id):
    if proje_id:
        p = await db.projeler.find_one({"id": proje_id}, {"_id": 0, "firma_adi": 1})
        if p and p.get("firma_adi"):
            return p["firma_adi"]
    if rapor_id:
        r = await db.raporlar.find_one({"id": rapor_id}, {"_id": 0, "firma": 1})
        if r and r.get("firma"):
            return r["firma"]
    return None


async def main(apply: bool) -> None:
    client = AsyncIOMotorClient(os.environ["MONGO_URL"])
    db = client[os.environ["DB_NAME"]]
    for coll in ("metraj_cetvelleri", "gdrafts"):
        total = doldurulan = cozulemeyen = 0
        async for doc in db[coll].find(_MISSING, {"_id": 0, "id": 1, "proje_id": 1, "rapor_id": 1}):
            total += 1
            firma = await _firma_for(db, doc.get("proje_id"), doc.get("rapor_id"))
            if not firma:
                cozulemeyen += 1
                print(f"  [{coll}] {doc.get('id')}: proje/rapor firması bulunamadı (yalnızca admin görür)")
                continue
            doldurulan += 1
            if apply:
                await db[coll].update_one({"id": doc["id"]}, {"$set": {"firma_adi": firma}})
        mod = "yazıldı" if apply else "yazılacak"
        print(f"{coll}: firmasız {total}, {mod} {doldurulan}, çözülemeyen {cozulemeyen}")
    client.close()


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--apply", action="store_true", help="Değişiklikleri yaz (varsayılan: yalnızca rapor)")
    asyncio.run(main(ap.parse_args().apply))
