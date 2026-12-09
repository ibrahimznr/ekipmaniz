"""Eski metraj cetvellerini (metraj_cetvelleri) yeni listelere/kalemlere taşır.

Backend her başlangıçta bu geçişi kendiliğinden çalıştırır; betik elle rapor almak ya da yeniden
çalıştırmak içindir. Tekrar çalıştırmak veriyi çoğaltmaz (liste `eski_cetvel_id`, kalem
`eski_satir_anahtari` ile tekildir; mevcut kayıtlara dokunulmaz). Eski belgeler silinmez.

    cd backend
    .\\venv\\Scripts\\python.exe -m scripts.metraj_gecis            # kuru çalıştırma: yalnızca rapor
    .\\venv\\Scripts\\python.exe -m scripts.metraj_gecis --apply    # taşı
"""
from __future__ import annotations

import argparse
import asyncio
import json
import os
from pathlib import Path

from dotenv import load_dotenv
from motor.motor_asyncio import AsyncIOMotorClient

load_dotenv(Path(__file__).resolve().parent.parent / ".env")


async def main(apply: bool) -> None:
    from services.metraj_liste import gecis_calistir
    db = AsyncIOMotorClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
    rapor = await gecis_calistir(db, kuru=not apply)
    print(("UYGULANDI" if apply else "KURU ÇALIŞTIRMA (yazmak için --apply)"))
    print(json.dumps(rapor, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--apply", action="store_true")
    asyncio.run(main(ap.parse_args().apply))
