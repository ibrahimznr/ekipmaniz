"""Dosya erişimi: firma kontrolü ve süreli imzalı bağlantılar.

İki ihtiyaç var:

1) `<img src>` gibi Authorization başlığı gönderemeyen yerler için süreli, imzalı bağlantı.
   İmza yalnızca, çağıran uç nokta kaydın firmasını kontrol ettikten SONRA üretilir; bu yüzden
   imzayı doğrulamak yetkiyi doğrulamak demektir. Bağlantı belirli bir dosyaya ve süreye bağlıdır.

2) Önce dosyanın yüklendiği, kaydın sonra oluşturulduğu iki adımlı akışlar (mek_* fotoğrafları).
   Yükleme anında `dosya_kayitlari` koleksiyonuna dosyanın firması yazılır; okuma uçları bu kaydı
   firma scope'u ile arar. Bu koleksiyon öncesinden kalan dosyalar için, dosyayı referans eden
   iş kaydı (yine firma scope'u ile) aranır.
"""
from __future__ import annotations

import hashlib
import hmac
import time
from datetime import datetime, timezone
from typing import Iterable, Optional, Sequence, Tuple
from urllib.parse import quote

from fastapi import HTTPException

from database import db
from services.permissions import apply_firma_scope, require_write_firma

# Varsayılan bağlantı ömrü (saniye). Uygulama içi önizleme için yeterli, paylaşılırsa kısa sürede düşer.
DEFAULT_TTL = 15 * 60
# Public QR rapor sayfası için bağlantı ömrü.
PUBLIC_TTL = 10 * 60


def _secret() -> bytes:
    # Döngüsel import'u önlemek için geç import; SECRET_KEY auth modülünde doğrulanıyor (≥32 karakter).
    from routers.auth import SECRET_KEY
    return ("file-url:" + SECRET_KEY).encode("utf-8")


def _signature(resource: str, exp: int) -> str:
    msg = f"{resource}|{exp}".encode("utf-8")
    return hmac.new(_secret(), msg, hashlib.sha256).hexdigest()


def sign_resource(resource: str, ttl: int = DEFAULT_TTL) -> Tuple[int, str]:
    exp = int(time.time()) + int(ttl)
    return exp, _signature(resource, exp)


def verify_resource(resource: str, exp: Optional[str], sig: Optional[str]) -> bool:
    if not exp or not sig:
        return False
    try:
        exp_i = int(exp)
    except (TypeError, ValueError):
        return False
    if exp_i < int(time.time()):
        return False
    return hmac.compare_digest(_signature(resource, exp_i), str(sig))


def signed_upload_url(filename: str, ttl: int = DEFAULT_TTL) -> str:
    """`/api/uploads/{filename}` için süreli imzalı göreli URL."""
    exp, sig = sign_resource(f"uploads/{filename}", ttl)
    return f"/api/uploads/{quote(filename)}?exp={exp}&sig={sig}"


# ───────────────────────── Yükleme kayıtları (mek_* iki adımlı akışlar) ─────────────────────────

async def register_upload(user: dict, storage_path: str, kaynak: str,
                          requested_firma_adi: Optional[str] = None) -> str:
    """Yüklenen dosyanın firmasını kaydeder. Firmasız non-admin için 403 (require_write_firma).
    Dönüş: kayda yazılan firma_adi (admin için None olabilir)."""
    firma_adi = require_write_firma(user, requested_firma_adi)
    await db.dosya_kayitlari.insert_one({
        "storage_path": storage_path,
        "firma_adi": firma_adi,
        "kaynak": kaynak,
        "uploaded_by": user.get("id"),
        "created_at": datetime.now(timezone.utc).isoformat(),
    })
    return firma_adi


def require_upload_firma(user: dict) -> None:
    """Yüklemeden ÖNCE çağrılır: firmasız non-admin depoya dosya yazamasın."""
    require_write_firma(user)


async def assert_storage_access(
    user: dict,
    storage_path: str,
    legacy_refs: Sequence[Tuple[str, Iterable[str]]] = (),
) -> None:
    """Kullanıcı bu depolama yoluna erişebilir mi? Değilse 404 (varlığı sızdırmamak için).

    1) `dosya_kayitlari` içinde firma scope'u ile aranır.
    2) Bulunamazsa `legacy_refs` içindeki (koleksiyon, [alan, ...]) çiftlerinde, dosyayı referans eden
       ve kullanıcının firmasına ait bir kayıt aranır (ör. ("mek_imalat_kayitlari", ["fotograflar.storage_path"])).
    """
    if not storage_path:
        raise HTTPException(status_code=404, detail="Dosya bulunamadı")

    reg = await db.dosya_kayitlari.find_one(
        apply_firma_scope({"storage_path": storage_path}, user), {"_id": 1}
    )
    if reg:
        return

    for coll, fields in legacy_refs:
        flt = {"$or": [{f: storage_path} for f in fields]}
        doc = await db[coll].find_one(apply_firma_scope(flt, user), {"_id": 1})
        if doc:
            return

    raise HTTPException(status_code=404, detail="Dosya bulunamadı")


def signed_path(path: str, ttl: int = DEFAULT_TTL) -> str:
    """Herhangi bir göreli API yolu için süreli imzalı URL (ör. `/api/gdraft/{id}/pdf`)."""
    exp, sig = sign_resource(path, ttl)
    return f"{path}?exp={exp}&sig={sig}"
