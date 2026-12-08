"""
Object Storage Helper — Emergent Object Storage entegrasyonu.

Bu modül `/app/uploads` ephemeral filesystem sorununu çözer:
- Yeni yüklenen dosyalar Emergent Object Storage'a yazılır (persist across redeploys).
- DB'deki `storage_path` alanı canonical adres olarak kullanılır.
- Eski dosyalar için disk fallback korunur (backward compat).
"""

from pathlib import Path
from typing import Optional, Tuple
import mimetypes
import os
import logging
import threading

import requests

logger = logging.getLogger(__name__)

STORAGE_URL = "https://integrations.emergentagent.com/objstore/api/v1/storage"
APP_NAME = "ekipmaniz"

_storage_key: Optional[str] = None
_key_lock = threading.Lock()


def _emergent_key() -> Optional[str]:
    return os.environ.get("EMERGENT_LLM_KEY")


# Yerel geliştirme yedeği: EMERGENT_LLM_KEY yokken nesneler <proje>/uploads/objstore altına yazılır
# (uploads/ git'te değil). LOCAL_OBJECT_STORAGE=0 ile kapatılır; anahtar varsa hiç kullanılmaz.
_YEREL_KOK = Path(__file__).resolve().parent.parent.parent / "uploads" / "objstore"


def _yerel_aktif() -> bool:
    return not _emergent_key() and os.environ.get("LOCAL_OBJECT_STORAGE", "1") != "0"


def _yerel_yol(path: str) -> Optional[Path]:
    hedef = (_YEREL_KOK / path).resolve()
    kok = _YEREL_KOK.resolve()
    if hedef == kok or kok not in hedef.parents:
        return None  # dizin dışına çıkış (..) reddedilir
    return hedef


def _yerel_put(path: str, data: bytes) -> Optional[dict]:
    hedef = _yerel_yol(path)
    if not hedef:
        return None
    try:
        hedef.parent.mkdir(parents=True, exist_ok=True)
        hedef.write_bytes(data)
        return {"path": path, "size": len(data), "local": True}
    except OSError as e:
        logger.error(f"local put_object failed for {path}: {e}")
        return None


def _yerel_get(path: str) -> Optional[Tuple[bytes, str]]:
    hedef = _yerel_yol(path)
    if not hedef or not hedef.is_file():
        return None
    return hedef.read_bytes(), (mimetypes.guess_type(hedef.name)[0] or "application/octet-stream")


def init_storage() -> Optional[str]:
    """Startup sırasında bir kere çağır. storage_key'i cache'ler ve döner."""
    global _storage_key
    with _key_lock:
        if _storage_key:
            return _storage_key
        emergent = _emergent_key()
        if not emergent:
            logger.warning("EMERGENT_LLM_KEY not set — object storage disabled")
            return None
        try:
            resp = requests.post(
                f"{STORAGE_URL}/init",
                json={"emergent_key": emergent},
                timeout=30,
            )
            resp.raise_for_status()
            _storage_key = resp.json().get("storage_key")
            logger.info("Object storage initialized")
            return _storage_key
        except Exception as e:
            logger.error(f"Object storage init failed: {e}")
            return None


def _refresh_key():
    global _storage_key
    with _key_lock:
        _storage_key = None
    return init_storage()


def put_object(path: str, data: bytes, content_type: str) -> Optional[dict]:
    """Dosyayı yükler. Başarısızsa None."""
    if _yerel_aktif():
        return _yerel_put(path, data)
    key = init_storage()
    if not key:
        return None
    try:
        resp = requests.put(
            f"{STORAGE_URL}/objects/{path}",
            headers={"X-Storage-Key": key, "Content-Type": content_type},
            data=data,
            timeout=120,
        )
        if resp.status_code == 403:
            # Session key expired → refresh once
            key = _refresh_key()
            if not key:
                return None
            resp = requests.put(
                f"{STORAGE_URL}/objects/{path}",
                headers={"X-Storage-Key": key, "Content-Type": content_type},
                data=data,
                timeout=120,
            )
        resp.raise_for_status()
        return resp.json()
    except Exception as e:
        logger.error(f"put_object failed for {path}: {e}")
        return None


def get_object(path: str) -> Optional[Tuple[bytes, str]]:
    """Dosyayı indirir. Bulamazsa None."""
    if _yerel_aktif():
        return _yerel_get(path)
    key = init_storage()
    if not key:
        return None
    try:
        resp = requests.get(
            f"{STORAGE_URL}/objects/{path}",
            headers={"X-Storage-Key": key},
            timeout=60,
        )
        if resp.status_code == 403:
            key = _refresh_key()
            if not key:
                return None
            resp = requests.get(
                f"{STORAGE_URL}/objects/{path}",
                headers={"X-Storage-Key": key},
                timeout=60,
            )
        if resp.status_code == 404:
            return None
        resp.raise_for_status()
        content_type = resp.headers.get("Content-Type", "application/octet-stream")
        return resp.content, content_type
    except Exception as e:
        logger.error(f"get_object failed for {path}: {e}")
        return None


def build_upload_path(filename: str) -> str:
    """Storage yolu üretir. `filename` = 'uuid.ext' formatında."""
    return f"{APP_NAME}/uploads/{filename}"
