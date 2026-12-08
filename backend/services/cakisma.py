"""Çevrimdışı düzenleme çakışma kontrolü (O4).

İstemci bir kaydı düzenlerken, kaydı okuduğu andaki `updated_at` değerini `base_updated_at`
olarak gönderir. Sunucudaki kayıt o andan sonra değişmişse güncelleme yapılmaz; 409 Conflict ile
güncel kayıt döner ve kullanıcı "Benimkini kullan / Sunucudakini kullan" seçimini yapar.

- `base_updated_at` hiç gönderilmezse (None) kontrol yapılmaz (eski istemciler, zorla gönderim).
- Boş dize "" → istemci kaydı hiç görmedi demektir (ör. imalat hücresi boştu); sunucuda kayıt
  varsa bu da çakışmadır.
"""
from datetime import datetime, timezone
from typing import Any, Dict, Optional

from fastapi import HTTPException


def _zaman(deger: Any) -> Optional[datetime]:
    """updated_at karşılaştırması biçimden bağımsız olsun ("...Z", "+00:00", datetime)."""
    if deger is None or deger == "":
        return None
    if isinstance(deger, datetime):
        dt = deger
    else:
        try:
            dt = datetime.fromisoformat(str(deger).replace("Z", "+00:00"))
        except ValueError:
            return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def cakisma_var(mevcut: Optional[Dict[str, Any]], base_updated_at: Optional[str]) -> bool:
    if base_updated_at is None or not mevcut:
        return False
    sunucu = mevcut.get("updated_at")
    if base_updated_at == "":
        return True
    if not sunucu:
        return False
    a, b = _zaman(sunucu), _zaman(base_updated_at)
    if a is not None and b is not None:
        return a != b
    return str(sunucu) != str(base_updated_at)


def cakisma_hatasi(mevcut: Dict[str, Any]) -> HTTPException:
    doc = {k: v for k, v in mevcut.items() if k != "_id"}
    return HTTPException(
        status_code=409,
        detail={
            "code": "CONFLICT",
            "message": "Kayıt siz çevrimdışıyken başka biri tarafından değiştirildi.",
            "server_doc": doc,
        },
    )


def cakisma_kontrol(mevcut: Optional[Dict[str, Any]], base_updated_at: Optional[str]) -> None:
    if cakisma_var(mevcut, base_updated_at):
        raise cakisma_hatasi(mevcut)
