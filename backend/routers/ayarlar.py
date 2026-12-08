"""
Ayarlar (Settings) Router - sistem logosu, sosyal bağlantılar
"""
from fastapi import APIRouter, HTTPException, Depends
from pydantic import BaseModel
from typing import Optional
from database import db
from routers.auth import get_current_user

router = APIRouter(prefix="/api/ayarlar", tags=["Ayarlar"])

# Kullanıcı sözleşmesi → KVKK ve Yasal Metinler modülüne taşındı (routers/yasal.py, Kullanım Koşulları).


# ─────────────────────────── Sistem Logosu ───────────────────────────

class SystemLogo(BaseModel):
    logo_data_url: str  # base64 data URL: data:image/png;base64,....


@router.get("/system-logo")
async def get_system_logo():
    """Sistem logosunu getir (public — login sayfası + tüm layout için)."""
    doc = await db.ayarlar.find_one({"key": "system_logo"}, {"_id": 0})
    return {"logo_data_url": (doc or {}).get("value") or ""}


@router.put("/system-logo")
async def update_system_logo(payload: SystemLogo, current_user: dict = Depends(get_current_user)):
    """Sistem logosunu güncelle (yalnızca admin). Kırpılmış PNG/JPG base64 data URL beklenir."""
    if current_user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Sadece admin sistem logosunu güncelleyebilir")

    from datetime import datetime, timezone
    data_url = (payload.logo_data_url or "").strip()

    # Basit doğrulama: boş -> logoyu kaldır
    if data_url and not data_url.startswith("data:image/"):
        raise HTTPException(status_code=400, detail="Geçersiz görsel formatı (data:image/* bekleniyor)")

    # ~2MB base64 sınırı (yaklaşık 1.5MB gerçek görsel)
    if len(data_url) > 2_800_000:
        raise HTTPException(status_code=400, detail="Görsel çok büyük, lütfen daha küçük bir logo yükleyin")

    await db.ayarlar.update_one(
        {"key": "system_logo"},
        {"$set": {
            "key": "system_logo",
            "value": data_url,
            "updated_at": datetime.now(timezone.utc).isoformat(),
            "updated_by": current_user.get("username"),
        }},
        upsert=True,
    )
    return {"ok": True}


@router.delete("/system-logo")
async def delete_system_logo(current_user: dict = Depends(get_current_user)):
    """Sistem logosunu sıfırla (varsayılan EK logosuna dön)."""
    if current_user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Sadece admin işlem yapabilir")
    await db.ayarlar.update_one(
        {"key": "system_logo"},
        {"$set": {"key": "system_logo", "value": ""}},
        upsert=True,
    )
    return {"ok": True}

class SocialLinks(BaseModel):
    facebook: Optional[str] = None
    instagram: Optional[str] = None
    x: Optional[str] = None


@router.get("/social-links")
async def get_social_links():
    """Sosyal medya bağlantılarını getir (public — login sayfası için)."""
    doc = await db.ayarlar.find_one({"key": "social_links"}, {"_id": 0})
    return (doc or {}).get("value") or {"facebook": "", "instagram": "", "x": ""}


@router.put("/social-links")
async def update_social_links(payload: SocialLinks, current_user: dict = Depends(get_current_user)):
    """Sosyal medya bağlantılarını güncelle (yalnızca admin)."""
    if current_user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Sadece admin sosyal bağlantıları güncelleyebilir")

    from datetime import datetime, timezone
    # http/https ile başlamıyorsa https:// ekle
    def norm(u):
        if not u: return ""
        u = u.strip()
        if not u:
            return ""
        if not (u.startswith("http://") or u.startswith("https://")):
            u = "https://" + u
        return u

    value = {
        "facebook": norm(payload.facebook),
        "instagram": norm(payload.instagram),
        "x": norm(payload.x),
    }
    await db.ayarlar.update_one(
        {"key": "social_links"},
        {"$set": {
            "key": "social_links",
            "value": value,
            "updated_at": datetime.now(timezone.utc).isoformat(),
            "updated_by": current_user.get("username"),
        }},
        upsert=True,
    )
    return {"ok": True, "value": value}
