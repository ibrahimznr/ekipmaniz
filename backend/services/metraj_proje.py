"""
"Projeden hesapla" — API tarafı yardımcıları: GridFS kovası ve okuma işçisinin (ayrı süreç) başlatılması.

- İşçi `python -m services.metraj_proje_isci <id>` olarak ayrı süreçte, düşük öncelikle çalışır; aynı anda en çok
  METRAJ_PROJE_ISCI (varsayılan 1) iş. API isteği yalnızca dosyayı GridFS'e yazar ve işi kuyruğa alır.
- Sunucu yeniden başlarsa nabzı 90 sn'den eski 'bekliyor/isleniyor' işler yeniden kuyruğa alınır.
"""
from __future__ import annotations

import asyncio
import logging
import os
import subprocess
import sys
import tempfile
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

from motor.motor_asyncio import AsyncIOMotorGridFSBucket

from services.metraj_proje_isci import GRIDFS_KOVA

logger = logging.getLogger(__name__)
BACKEND = Path(__file__).resolve().parents[1]
_gorevler: set = set()
_semafor = None


def kova(db) -> AsyncIOMotorGridFSBucket:
    return AsyncIOMotorGridFSBucket(db, bucket_name=GRIDFS_KOVA)


def _sem():
    global _semafor
    if _semafor is None:
        _semafor = asyncio.Semaphore(max(1, int(os.environ.get("METRAJ_PROJE_ISCI", "1") or 1)))
    return _semafor


def _surec_baslat(okuma_id: str):
    """İşçiyi ayrı süreç olarak başlatır (beklemez). stderr dosyaya yazılır (boru dolup süreci kilitlemesin)."""
    bayrak = 0
    if os.name == "nt":
        bayrak = (getattr(subprocess, "BELOW_NORMAL_PRIORITY_CLASS", 0) | getattr(subprocess, "CREATE_NO_WINDOW", 0)
                  | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0))
    gunluk = tempfile.NamedTemporaryFile(prefix=f"metraj_isci_{okuma_id[:8]}_", suffix=".log", delete=False)
    surec = subprocess.Popen([sys.executable, "-m", "services.metraj_proje_isci", okuma_id], cwd=str(BACKEND),
                             stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=gunluk,
                             creationflags=bayrak)
    gunluk.close()
    return surec, gunluk.name


async def _calistir(db, okuma_id: str):
    """Süreci asyncio ile yoklar: hiçbir iş parçacığı bloklanmaz, sunucu kapanırken/yeniden yüklenirken beklemez
    (işçi süreci bağımsız sürer; yeniden başlayan sunucu taze nabızlı işi tekrar başlatmaz)."""
    async with _sem():
        hata = None
        gunluk = None
        try:
            surec, gunluk = _surec_baslat(okuma_id)
            bas = time.monotonic()
            while surec.poll() is None:
                if time.monotonic() - bas > 3 * 3600:
                    surec.kill()
                    hata = "İşlem 3 saati aştı"
                    break
                await asyncio.sleep(1)
            if not hata and surec.returncode != 0:
                with open(gunluk, encoding="utf-8", errors="replace") as f:
                    hata = f.read()[-400:].strip() or f"çıkış kodu {surec.returncode}"
        except Exception as e:  # pragma: no cover
            hata = str(e)
        finally:
            if gunluk:
                try:
                    os.remove(gunluk)
                except OSError:
                    pass
        if hata:
            logger.error("metraj proje okuma %s: %s", okuma_id, hata)
            await db.metraj_proje_okumalari.update_one(
                {"id": okuma_id, "durum": {"$in": ["bekliyor", "isleniyor"]}},
                {"$set": {"durum": "hata", "asama": "Hata", "hata": "Dosya işlenemedi (okuma işçisi durdu)."}})


def is_baslat(db, okuma_id: str):
    g = asyncio.create_task(_calistir(db, okuma_id))
    _gorevler.add(g)
    g.add_done_callback(_gorevler.discard)


async def bekleyenleri_baslat(db) -> int:
    sinir = (datetime.now(timezone.utc) - timedelta(seconds=90)).isoformat()
    n = 0
    async for d in db.metraj_proje_okumalari.find(
            {"durum": {"$in": ["bekliyor", "isleniyor"]},
             "$or": [{"nabiz": {"$exists": False}}, {"nabiz": None}, {"nabiz": {"$lt": sinir}}]},
            {"_id": 0, "id": 1}):
        await db.metraj_proje_okumalari.update_one({"id": d["id"]}, {"$set": {"durum": "bekliyor", "ilerleme": 0,
                                                                              "asama": "Kuyrukta"}})
        is_baslat(db, d["id"])
        n += 1
    return n
