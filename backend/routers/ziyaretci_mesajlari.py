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
                "sender_username": payload.ad_soyad,
                "sender_email": str(payload.email),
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
    docs = await db.ziyaretci_mesajlari.find(
        {"is_deleted": {"$ne": True}}, {"_id": 0}
    ).sort("created_at", -1).to_list(500)
    return docs


@router.get("/admin/mesajlar/unread-count")
async def unread_count(current_user: dict = Depends(get_current_user)):
    _require_admin(current_user)
    count = await db.ziyaretci_mesajlari.count_documents({"okundu": False, "is_deleted": {"$ne": True}})
    return {"count": count}


@router.put("/admin/mesajlar/{mesaj_id}/okundu")
async def mark_read(mesaj_id: str, current_user: dict = Depends(get_current_user)):
    _require_admin(current_user)
    result = await db.ziyaretci_mesajlari.update_one(
        {"id": mesaj_id, "is_deleted": {"$ne": True}}, {"$set": {"okundu": True}}
    )
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Mesaj bulunamadı")
    # Sync: bu mesaja ait tüm bildirimleri de okundu yap
    await db.notifications.update_many(
        {"type": "visitor_message", "meta.mesaj_id": mesaj_id, "is_read": False},
        {"$set": {"is_read": True}},
    )
    return {"ok": True}


@router.delete("/admin/mesajlar/{mesaj_id}")
async def delete_mesaj(mesaj_id: str, current_user: dict = Depends(get_current_user)):
    _require_admin(current_user)
    # Soft delete — mesaj geri dönüşüm kutusuna taşınır
    now_iso = datetime.now(timezone.utc).isoformat()
    result = await db.ziyaretci_mesajlari.update_one(
        {"id": mesaj_id, "is_deleted": {"$ne": True}},
        {"$set": {
            "is_deleted": True,
            "deleted_at": now_iso,
            "deleted_by": current_user.get("id"),
            "deleted_by_username": current_user.get("username") or "Bilinmiyor",
        }},
    )
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Mesaj bulunamadı")
    # Cascade: bu mesaja ait tüm notifications kayıtlarını da sil (görünmesin)
    await db.notifications.delete_many({"type": "visitor_message", "meta.mesaj_id": mesaj_id})
    return {"ok": True, "soft_deleted": True}


class YanitPayload(BaseModel):
    yanit: str = Field(min_length=1, max_length=4000)


@router.get("/admin/mesajlar/mail-config")
async def mail_config_status(current_user: dict = Depends(get_current_user)):
    """Frontend UI'nin 'Yanıtla' butonunu aktif/deaktif etmesi için."""
    _require_admin(current_user)
    from services.mail import is_configured
    return {"configured": is_configured()}


class TestEmailPayload(BaseModel):
    to: EmailStr


@router.post("/admin/mesajlar/test-email")
async def test_email(
    payload: TestEmailPayload,
    current_user: dict = Depends(get_current_user),
):
    """SMTP bağlantısını doğrulamak için verilen adrese test e-postası gönderir."""
    _require_admin(current_user)
    from services.mail import send_test_email, MailNotConfiguredError
    try:
        await send_test_email(str(payload.to), current_user.get("username") or "")
    except MailNotConfiguredError as e:
        raise HTTPException(status_code=503, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"SMTP bağlantı hatası: {e}")
    return {"ok": True, "to": str(payload.to), "sent_at": datetime.now(timezone.utc).isoformat()}


@router.post("/admin/mesajlar/{mesaj_id}/yanitla")
async def yanitla(
    mesaj_id: str,
    payload: YanitPayload,
    current_user: dict = Depends(get_current_user),
):
    _require_admin(current_user)

    mesaj = await db.ziyaretci_mesajlari.find_one({"id": mesaj_id}, {"_id": 0})
    if not mesaj:
        raise HTTPException(status_code=404, detail="Mesaj bulunamadı")

    from services.mail import send_reply_email, MailNotConfiguredError
    try:
        await send_reply_email(
            to_email=mesaj["email"],
            to_name=mesaj.get("ad_soyad") or "",
            reply_text=payload.yanit.strip(),
            original_message=mesaj.get("mesaj") or "",
        )
    except MailNotConfiguredError as e:
        raise HTTPException(status_code=503, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"E-posta gönderilemedi: {e}")

    now_iso = datetime.now(timezone.utc).isoformat()
    yanit_entry = {
        "yanit_metni": payload.yanit.strip(),
        "gonderen_user_id": current_user.get("id"),
        "gonderen_username": current_user.get("username"),
        "sent_at": now_iso,
    }
    await db.ziyaretci_mesajlari.update_one(
        {"id": mesaj_id},
        {
            "$set": {"yanitlandi": True, "okundu": True, "last_replied_at": now_iso},
            "$push": {"yanitlar": yanit_entry},
        },
    )
    return {"ok": True, "sent_at": now_iso}
