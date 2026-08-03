"""
Ziyaretçi mesajları — Landing/Login sayfasından gelen genel iletiler.
Public POST endpoint auth gerektirmez; admin CRUD auth ve admin rolü ister.
"""
from fastapi import APIRouter, HTTPException, Depends, Request
from pydantic import BaseModel, EmailStr, Field, field_validator, ConfigDict
from datetime import datetime, timezone, timedelta
from typing import Optional
import uuid

from routers.auth import get_current_user
from database import db

router = APIRouter(tags=["Ziyaretçi Mesajları"])


# ─── Modeller ────────────────────────────────────────────────────────────

class ZiyaretciMesajCreate(BaseModel):
    ad_soyad: str = Field(min_length=2, max_length=100)
    email: EmailStr
    mesaj: str = Field(min_length=1, max_length=250)

    @field_validator("ad_soyad", "mesaj")
    @classmethod
    def _strip(cls, v: str) -> str:
        return v.strip()


class ZiyaretciMesaj(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    ad_soyad: str
    email: str
    mesaj: str
    okundu: bool = False
    ip: Optional[str] = None
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


# ─── Basit in-memory rate limit (IP başına) ─────────────────────────────
_RATE_WINDOW_SECONDS = 60
_RATE_MAX_HITS = 3
_ip_hits: dict[str, list[float]] = {}


def _check_rate_limit(ip: str):
    now = datetime.now(timezone.utc).timestamp()
    window_start = now - _RATE_WINDOW_SECONDS
    hits = [t for t in _ip_hits.get(ip, []) if t >= window_start]
    if len(hits) >= _RATE_MAX_HITS:
        raise HTTPException(
            status_code=429,
            detail=f"Çok sık mesaj gönderdiniz. Lütfen {_RATE_WINDOW_SECONDS} saniye bekleyin."
        )
    hits.append(now)
    _ip_hits[ip] = hits


def _get_client_ip(request: Request) -> str:
    xff = request.headers.get("x-forwarded-for") or ""
    if xff:
        return xff.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


# ─── Public endpoint ─────────────────────────────────────────────────────

@router.post("/public/mesaj", status_code=201)
async def create_public_mesaj(payload: ZiyaretciMesajCreate, request: Request):
    """
    Landing sayfasından gelen ziyaretçi mesajı.
    Auth gerektirmez, IP başına rate-limited (60 sn içinde max 3 mesaj).
    Her yeni mesaj için tüm admin'lere Notification üretilir.
    """
    ip = _get_client_ip(request)
    _check_rate_limit(ip)

    mesaj = ZiyaretciMesaj(
        ad_soyad=payload.ad_soyad,
        email=str(payload.email),
        mesaj=payload.mesaj,
        ip=ip,
    )
    doc = mesaj.model_dump()
    doc["created_at"] = doc["created_at"].isoformat()
    await db.ziyaretci_mesajlari.insert_one(doc)

    # Her admin için bildirim üret
    try:
        admins = await db.users.find({"role": "admin"}, {"_id": 0, "id": 1}).to_list(100)
        now_iso = datetime.now(timezone.utc).isoformat()
        preview = payload.mesaj[:80] + ("…" if len(payload.mesaj) > 80 else "")
        notifs = [
            {
                "id": str(uuid.uuid4()),
                "recipient_id": admin["id"],
                "type": "visitor_message",
                "title": f"Yeni ziyaretçi mesajı — {payload.ad_soyad}",
                "message": preview,
                "is_read": False,
                "link": "/admin/mesajlar",
                "meta": {"mesaj_id": mesaj.id, "email": str(payload.email)},
                "created_at": now_iso,
            }
            for admin in admins
        ]
        if notifs:
            await db.notifications.insert_many(notifs)
    except Exception:
        # Bildirim üretimi başarısız olsa bile mesaj kaydı kaybolmasın
        pass

    return {"ok": True, "message": "İletiniz başarıyla alındı, teşekkür ederiz!"}


# ─── Admin endpoint'leri ─────────────────────────────────────────────────

def _require_admin(current_user: dict):
    if current_user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Bu işlem yalnızca admin yetkisi gerektirir")


@router.get("/admin/mesajlar")
async def list_mesajlar(current_user: dict = Depends(get_current_user)):
    _require_admin(current_user)
    docs = await db.ziyaretci_mesajlari.find({}, {"_id": 0}).sort("created_at", -1).to_list(500)
    return docs


@router.get("/admin/mesajlar/unread-count")
async def unread_count(current_user: dict = Depends(get_current_user)):
    _require_admin(current_user)
    count = await db.ziyaretci_mesajlari.count_documents({"okundu": False})
    return {"count": count}


@router.put("/admin/mesajlar/{mesaj_id}/okundu")
async def mark_read(mesaj_id: str, current_user: dict = Depends(get_current_user)):
    _require_admin(current_user)
    result = await db.ziyaretci_mesajlari.update_one(
        {"id": mesaj_id}, {"$set": {"okundu": True}}
    )
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Mesaj bulunamadı")
    return {"ok": True}


@router.delete("/admin/mesajlar/{mesaj_id}")
async def delete_mesaj(mesaj_id: str, current_user: dict = Depends(get_current_user)):
    _require_admin(current_user)
    result = await db.ziyaretci_mesajlari.delete_one({"id": mesaj_id})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Mesaj bulunamadı")
    return {"ok": True}
