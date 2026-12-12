from fastapi import APIRouter, HTTPException, Depends, Request
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from pydantic import EmailStr
from typing import Optional
import jwt
from datetime import datetime, timezone, timedelta
from passlib.context import CryptContext
import os
import logging
import random
import uuid

from models import User, UserCreate, UserLogin, UserResponse, VerifyEmail, Token
from database import db
from services import user_lifecycle as ul
from services import yasal as ys
from services import yetkili as yt

router = APIRouter(prefix="/auth", tags=["Auth"])
logger = logging.getLogger(__name__)

# JWT & Password Config
SECRET_KEY_MIN_LENGTH = 32


def _load_secret_key() -> str:
    """JWT imza anahtarını ortamdan okur. Yoksa veya kısaysa uygulama BAŞLAMAZ (güvenli varsayılan yok)."""
    key = (os.environ.get("SECRET_KEY") or "").strip()
    if len(key) < SECRET_KEY_MIN_LENGTH:
        raise RuntimeError(
            "SECRET_KEY ortam değişkeni tanımlı değil veya "
            f"{SECRET_KEY_MIN_LENGTH} karakterden kısa. backend/.env dosyasına güçlü, rastgele bir değer ekleyin; "
            "örn. üretmek için: python -c \"import secrets; print(secrets.token_urlsafe(48))\""
        )
    return key


SECRET_KEY = _load_secret_key()
ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 1440  # 24 hours
pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
# auto_error=False: başlık yoksa FastAPI 403 yerine biz 401 döndürelim (kimlik doğrulanmamış ≠ yetkisiz).
security = HTTPBearer(auto_error=False)

def verify_password(plain_password, hashed_password):
    return pwd_context.verify(plain_password, hashed_password)

def get_password_hash(password):
    return pwd_context.hash(password)

def create_access_token(data: dict):
    to_encode = data.copy()
    expire = datetime.now(timezone.utc) + timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)
    to_encode.update({"exp": expire})
    encoded_jwt = jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)
    return encoded_jwt

async def get_current_user(request: Request, credentials: Optional[HTTPAuthorizationCredentials] = Depends(security)):
    if credentials is None or not credentials.credentials:
        raise HTTPException(
            status_code=401,
            detail="Kimlik doğrulaması gerekli",
            headers={"WWW-Authenticate": "Bearer"},
        )
    try:
        token = credentials.credentials
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        user_id: str = payload.get("sub")
        session_token: str = payload.get("session")
        # Müşteri portalı token'ı ana uygulamada geçersiz (routers/portal.py)
        if user_id is None or payload.get("typ") == "portal":
            raise HTTPException(status_code=401, detail="Geçersiz kimlik")
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=401, detail="Token süresi dolmuş")
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=401, detail="Geçersiz token")
    except Exception:
        raise HTTPException(status_code=401, detail="Geçersiz token")
    
    user = await db.users.find_one({"id": user_id}, {"_id": 0})
    if user is None:
        raise HTTPException(status_code=401, detail="Kullanıcı bulunamadı")

    # Pasif / silinmek üzere / silinmiş hesapların tüm token'ları geçersiz
    if ul.hesap_durumu(user) in ul.KAPALI_DURUMLAR:
        raise HTTPException(status_code=401, detail="HESAP_PASIF")
    
    # Check if session token matches (single session enforcement)
    if session_token and user.get("active_session_token") != session_token:
        raise HTTPException(
            status_code=401, 
            detail="SESSION_EXPIRED_OTHER_DEVICE"
        )

    # KVKK: yayımlanmış zorunlu metin onaylanmadan yalnızca onay/çıkış/hesap uçları açık (services/yasal.py)
    if user.get("yasal_bekleyen") and not request.url.path.startswith(ys.KAPI_ACIK_YOLLAR):
        raise HTTPException(status_code=403, detail="YASAL_ONAY_GEREKLI")
    # Periyodik kontrol yetkilisi: zorunlu bilgiler girilmeden yalnızca aynı açık uçlar (services/yetkili.py)
    if user.get("yetkili_bekleyen") and not request.url.path.startswith(ys.KAPI_ACIK_YOLLAR):
        raise HTTPException(status_code=403, detail=yt.KOD)
    
    if "username" not in user:
        user["username"] = user["email"].split("@")[0]

    # Firma kapsamı (PK firması → atanmış müşteriler); veritabanındaki aynı adlı alan yok sayılır
    from services.permissions import KAPSAM_ALANI, firma_kapsami_hesapla
    user[KAPSAM_ALANI] = await firma_kapsami_hesapla(user)

    return user


async def get_optional_user(request: Request, credentials: Optional[HTTPAuthorizationCredentials] = Depends(security)) -> Optional[dict]:
    """Authorization başlığı varsa ve geçerliyse kullanıcıyı, yoksa None döndürür.
    Başlık var ama geçersizse 401 (sessizce anonim sayılmaz)."""
    if credentials is None or not credentials.credentials:
        return None
    return await get_current_user(request, credentials)

@router.post("/register")
async def register(user_create: UserCreate, request: Request):
    
    if user_create.password != user_create.password_confirm:
        raise HTTPException(status_code=400, detail="Şifreler eşleşmiyor")
    
    if len(user_create.password) < 6:
        raise HTTPException(status_code=400, detail="Şifre en az 6 karakter olmalıdır")
    
    # Firma adı sistemde kayıtlı bir periyodik kontrol firması olmalı (kısa adı yeterli);
    # kullanıcıya firmanın kanonik adı (kısa ad, yoksa unvan) yazılır.
    firma_input = (user_create.firma_adi or "").strip()
    if not firma_input:
        raise HTTPException(status_code=400, detail="Firma adı zorunludur")
    from routers.pk_firmalari import kayit_firmasi_bul
    firma_kanonik = await kayit_firmasi_bul(firma_input)
    if not firma_kanonik:
        raise HTTPException(status_code=400, detail="Bu firma sistemde kayıtlı değil. Periyodik kontrol firmanızın adını yazın (kısa adı yeterli).")

    email_lc = user_create.email.lower().strip()

    # Kayıt reddi kara listesi — aynı email 3 kez reddedildiyse otomatik ret
    blocked = await db.rejected_registrations.find_one(
        {"$or": [{"email_hash": ul.email_hash(email_lc)}, {"email": email_lc}]})
    if blocked and blocked.get("count", 0) >= 3:
        raise HTTPException(
            status_code=403,
            detail="Bu email adresi için yapılan kayıt istekleri tekrar tekrar reddedildiği için sistem tarafından otomatik engellendi. Lütfen yönetici ile iletişime geçin."
        )
    
    existing_email = await db.users.find_one({"email": user_create.email})
    if existing_email:
        raise HTTPException(status_code=400, detail="Bu email zaten kayıtlı")
    
    existing_username = await db.users.find_one({"username": user_create.username})
    if existing_username:
        raise HTTPException(status_code=400, detail="Bu kullanıcı adı zaten alınmış")

    # KVKK: yayındaki zorunlu metinler (Aydınlatma okundu, zorunlu onaylar) kayıt formunda işaretlenmeli
    gelen = {o.surum_id: o.islem for o in (user_create.onaylar or [])}
    onay_kalemleri = []
    for m, s in await ys.yayindaki_metinler(db):
        if m["onay_tipi"] == "yok":
            continue
        beklenen = "okundu" if m["onay_tipi"] == "okundu" else "onay"
        if gelen.get(s["id"]) == beklenen:
            onay_kalemleri.append({"surum_id": s["id"], "islem": beklenen})
        elif m.get("zorunlu") or m["onay_tipi"] == "okundu":
            raise HTTPException(status_code=400, detail=f"{m['ad']} onaylanmadan kayıt olunamaz")
    
    # Kendi kaydolan kullanıcı varsayılan rolü alır (services/roller.py); rol yoksa eski davranış: viewer
    from services import roller as _rs
    _vrol = await _rs.varsayilan_rol(db)
    _rol_alanlari = _rs.kullanici_rol_alanlari(_vrol) if _vrol else {"role": "viewer"}
    user = User(
        username=user_create.username,
        email=user_create.email,
        password=get_password_hash(user_create.password),
        role=_rol_alanlari["role"],
        rol_id=_rol_alanlari.get("rol_id"),
        permissions=_rol_alanlari.get("permissions"),
        firma_adi=firma_kanonik,
        email_verified=True,  # Admin onayı gate olduğundan email doğrulama adımı atlandı
        verification_code=None,
        # New profile fields
        ad=user_create.ad,
        soyad=user_create.soyad,
        sehir=user_create.sehir,
        dogum_tarihi=user_create.dogum_tarihi,
        profil_resmi=user_create.profil_resmi,
        telefon=user_create.telefon
    )
    
    doc = user.model_dump()
    doc['created_at'] = doc['created_at'].isoformat()
    doc['approval_status'] = 'pending'  # 'pending' | 'approved' | 'rejected'
    doc['approval_requested_at'] = doc['created_at']
    await db.users.insert_one(doc)
    if onay_kalemleri:
        await ys.kaydet(db, doc, onay_kalemleri, "kayit", ys.istemci_bilgisi(request))
    
    # Adminlere yeni kullanıcı onay bildirimi gönder
    from routers.notifications import notify_admins_new_user
    await notify_admins_new_user(user.username, user.email)
    
    logger.info(f"New user registered (pending approval): {user.email}")
    
    return {
        "approval_pending": True,
        "message": "Kullanıcı kaydınız alınmıştır. Yönetici onayından sonra hesabınız aktif hale gelecektir.",
        "email": user.email,
        "username": user.username,
    }

@router.post("/verify-email")
async def verify_email(verify_data: VerifyEmail):
    
    user = await db.users.find_one({"email": verify_data.email}, {"_id": 0})
    if not user:
        raise HTTPException(status_code=404, detail="Kullanıcı bulunamadı")
    
    if user.get("email_verified"):
        raise HTTPException(status_code=400, detail="Email zaten doğrulanmış")
    
    if user.get("verification_code") != verify_data.code:
        raise HTTPException(status_code=400, detail="Doğrulama kodu hatalı")
    
    await db.users.update_one(
        {"email": verify_data.email},
        {"$set": {"email_verified": True, "verification_code": None}}
    )
    
    return {"message": "Email başarıyla doğrulandı"}

@router.post("/resend-code")
async def resend_verification_code(email: EmailStr):
    
    user = await db.users.find_one({"email": email}, {"_id": 0})
    if not user:
        raise HTTPException(status_code=404, detail="Kullanıcı bulunamadı")
    
    if user.get("email_verified"):
        raise HTTPException(status_code=400, detail="Email zaten doğrulanmış")
    
    verification_code = ''.join([str(random.randint(0, 9)) for _ in range(6)])
    
    await db.users.update_one(
        {"email": email},
        {"$set": {"verification_code": verification_code}}
    )
    
    logger.info(f"New verification code for {email}: {verification_code}")
    
    return {"message": "Doğrulama kodu yeniden gönderildi"}

@router.post("/login", response_model=Token)
async def login(user_login: UserLogin):
    
    user = await db.users.find_one({"email": user_login.email}, {"_id": 0})
    if not user:
        raise HTTPException(status_code=401, detail="Email veya şifre hatalı")
    
    if not verify_password(user_login.password, user["password"]):
        raise HTTPException(status_code=401, detail="Email veya şifre hatalı")

    # Admin onayı kontrolü — mevcut kullanıcılar (alan yoksa) approved varsayılır
    approval_status = user.get("approval_status", "approved")
    if approval_status == "pending":
        raise HTTPException(
            status_code=403,
            detail="Hesabınız yönetici onayı bekliyor. Onaylandığında giriş yapabileceksiniz."
        )
    if approval_status == "rejected":
        raise HTTPException(
            status_code=403,
            detail="Hesap kayıt isteğiniz yönetici tarafından reddedilmiştir."
        )
    if ul.hesap_durumu(user) in ul.KAPALI_DURUMLAR:
        raise HTTPException(
            status_code=403,
            detail="Hesabınız pasif durumda. Yöneticinizle iletişime geçin."
        )
    
    yasal_bekleyen = await ys.bayrak_guncelle(db, user["id"])
    yetkili_bekleyen = await yt.bayrak_guncelle(db, user["id"])

    # Generate unique session token for single-device enforcement
    session_token = str(uuid.uuid4())
    
    # Update user's active session token in database
    await db.users.update_one(
        {"id": user["id"]},
        {"$set": {
            "active_session_token": session_token,
            "last_login": datetime.now(timezone.utc).isoformat()
        }}
    )
    
    # Include session token in JWT payload
    access_token = create_access_token(data={
        "sub": user["id"],
        "session": session_token
    })
    
    from services.permissions import default_permissions
    merged_perms = {**default_permissions(), **(user.get("permissions") or {})}
    
    return Token(
        access_token=access_token,
        token_type="bearer",
        user=UserResponse(
            id=user["id"],
            username=user["username"],
            email=user["email"],
            role=user["role"],
            rol_id=user.get("rol_id"),
            rol_adi=await _rol_adi(user),
            firma_adi=user.get("firma_adi"),
            email_verified=user.get("email_verified", False),
            ad=user.get("ad"),
            soyad=user.get("soyad"),
            sehir=user.get("sehir"),
            dogum_tarihi=user.get("dogum_tarihi"),
            profil_resmi=user.get("profil_resmi"),
            telefon=user.get("telefon"),
            permissions=merged_perms,
            created_at=datetime.fromisoformat(user["created_at"]) if isinstance(user["created_at"], str) else user["created_at"],
            yasal_bekleyen=yasal_bekleyen,
            yetkili_bilgileri=user.get("yetkili_bilgileri"),
            pk_firma_id=user.get("pk_firma_id"),
            yetkili_bekleyen=yetkili_bekleyen,
        )
    )

async def _rol_adi(user: dict) -> str:
    from services import roller as _rs
    return _rs.rol_adi(user, await _rs.rol_adlari(db))


@router.get("/me", response_model=UserResponse)
async def get_me(current_user: dict = Depends(get_current_user)):
    from services.permissions import default_permissions
    merged_perms = {**default_permissions(), **(current_user.get("permissions") or {})}
    return UserResponse(
        id=current_user["id"],
        username=current_user["username"],
        email=current_user["email"],
        role=current_user["role"],
        rol_id=current_user.get("rol_id"),
        rol_adi=await _rol_adi(current_user),
        firma_adi=current_user.get("firma_adi"),
        email_verified=current_user.get("email_verified", False),
        ad=current_user.get("ad"),
        soyad=current_user.get("soyad"),
        sehir=current_user.get("sehir"),
        dogum_tarihi=current_user.get("dogum_tarihi"),
        profil_resmi=current_user.get("profil_resmi"),
        telefon=current_user.get("telefon"),
        permissions=merged_perms,
        created_at=datetime.fromisoformat(current_user["created_at"]) if isinstance(current_user["created_at"], str) else current_user["created_at"],
        yasal_bekleyen=bool(current_user.get("yasal_bekleyen")),
        yetkili_bilgileri=current_user.get("yetkili_bilgileri"),
        pk_firma_id=current_user.get("pk_firma_id"),
        yetkili_bekleyen=bool(current_user.get("yetkili_bekleyen")),
    )


@router.put("/me/yetkili-bilgileri")
async def yetkili_bilgilerimi_kaydet(girdi: yt.YetkiliBilgileri, current_user: dict = Depends(get_current_user)):
    """Periyodik kontrol yetkilisinin zorunlu bilgileri (kapı açıkken de çağrılabilir: /api/auth/)."""
    bilgi = girdi.model_dump()
    await db.users.update_one({"id": current_user["id"]}, {"$set": {
        "yetkili_bilgileri": {**bilgi, "guncelleyen": "kendisi", "updated_at": datetime.now(timezone.utc).isoformat()}}})
    bekleyen = await yt.bayrak_guncelle(db, current_user["id"])
    await db.notifications.update_many({"recipient_id": current_user["id"], "type": "yetkili_bilgi"}, {"$set": {"is_read": True}})
    return {"yetkili_bilgileri": bilgi, "yetkili_bekleyen": bekleyen}

@router.post("/logout")
async def logout(current_user: dict = Depends(get_current_user)):
    """Logout user and invalidate session token"""
    await db.users.update_one(
        {"id": current_user["id"]},
        {"$set": {"active_session_token": None}}
    )
    return {"message": "Başarıyla çıkış yapıldı"}


# ─────────────────────────── Kullanıcı Onay Akışı (Admin) ───────────────────────────

def _require_admin(current_user: dict):
    if current_user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Sadece admin bu işlemi yapabilir")


@router.get("/admin/pending-users")
async def list_pending_users(current_user: dict = Depends(get_current_user)):
    """Onay bekleyen kullanıcıları listele"""
    _require_admin(current_user)
    users = await db.users.find(
        {"approval_status": "pending"},
        {"_id": 0, "password": 0, "active_session_token": 0, "verification_code": 0}
    ).sort("approval_requested_at", -1).to_list(500)
    return {"count": len(users), "users": users}


@router.get("/admin/pending-users/count")
async def pending_users_count(current_user: dict = Depends(get_current_user)):
    """Bekleyen kullanıcı sayısı (badge için)"""
    _require_admin(current_user)
    n = await db.users.count_documents({"approval_status": "pending"})
    return {"count": n}


@router.post("/admin/pending-users/{user_id}/approve")
async def approve_user(user_id: str, current_user: dict = Depends(get_current_user)):
    """Bekleyen kullanıcıyı onayla → hesap aktif olur"""
    _require_admin(current_user)
    now_iso = datetime.now(timezone.utc).isoformat()
    result = await db.users.update_one(
        {"id": user_id, "approval_status": "pending"},
        {"$set": {
            "approval_status": "approved",
            "approval_decided_at": now_iso,
            "approval_decided_by": current_user.get("username"),
        }},
    )
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Bekleyen kullanıcı bulunamadı")

    # Kullanıcının email'i geçmişte reddedilmiş olsa bile onaylandığından sayacı sıfırla
    approved_user = await db.users.find_one({"id": user_id}, {"_id": 0, "email": 1})
    if approved_user:
        await db.rejected_registrations.delete_one({"email": approved_user["email"].lower().strip()})

    return {"ok": True, "message": "Kullanıcı onaylandı"}


@router.delete("/admin/pending-users/{user_id}/reject")
async def reject_user(user_id: str, current_user: dict = Depends(get_current_user)):
    """
    Kullanıcı kayıt talebini reddet: kullanıcıyı sistemden sil ve
    email adresinin ret sayacını artır. 3 kez üst üste reddedilen email
    ilerideki register denemelerinde otomatik engellenir.
    """
    _require_admin(current_user)
    user = await db.users.find_one({"id": user_id, "approval_status": "pending"}, {"_id": 0})
    if not user:
        raise HTTPException(status_code=404, detail="Bekleyen kullanıcı bulunamadı")

    email_lc = user["email"].lower().strip()
    now_iso = datetime.now(timezone.utc).isoformat()

    # Ret sayacını artır — e-postanın kendisi değil anahtarlı özeti saklanır (eski düz kayıt taşınır)
    h = ul.email_hash(email_lc)
    legacy = await db.rejected_registrations.find_one_and_delete({"email": email_lc})
    await db.rejected_registrations.update_one(
        {"email_hash": h},
        {
            "$inc": {"count": 1 + int((legacy or {}).get("count", 0))},
            "$setOnInsert": {"email_hash": h, "first_rejected_at": (legacy or {}).get("first_rejected_at") or now_iso},
            "$set": {"last_rejected_at": now_iso, "last_rejected_by": current_user.get("username")},
        },
        upsert=True,
    )

    # Kişisel veriyi hemen sil: kullanıcı kaydı + adminlere giden kayıt bildirimlerindeki kopyalar
    await db.users.delete_one({"id": user_id})
    await ul.kimlik_kopyalarini_temizle(db, user, koleksiyonlar=["notifications"])
    await ul.audit(db, "kayit_basvurusu_reddedildi", current_user, user)

    # Güncel ret sayısını dön
    blocked = await db.rejected_registrations.find_one({"email_hash": h})
    reject_count = blocked.get("count", 1) if blocked else 1

    return {
        "ok": True,
        "message": "Kullanıcı kayıt talebi reddedildi ve hesap silindi.",
        "email": email_lc,
        "reject_count": reject_count,
        "auto_blocked": reject_count >= 3,
    }


# ─────────────────────────── Kullanıcı Yetki Yönetimi (Admin) ───────────────────────────

from pydantic import BaseModel as _PMBase

@router.get("/admin/users")
async def list_users(current_user: dict = Depends(get_current_user)):
    """Onaylı kullanıcıları listele (yetki paneli için)"""
    _require_admin(current_user)
    users = await db.users.find(
        {"approval_status": {"$ne": "pending"}},
        {"_id": 0, "password": 0, "active_session_token": 0, "verification_code": 0},
    ).sort("created_at", -1).to_list(1000)
    from services.permissions import default_permissions
    from services import roller as _rs
    adlar = await _rs.rol_adlari(db)
    for u in users:
        merged = {**default_permissions(), **(u.get("permissions") or {})}
        u["permissions"] = merged
        u["rol_adi"] = _rs.rol_adi(u, adlar)
    return {"count": len(users), "users": users}


class PermissionsUpdate(_PMBase):
    permissions: dict


@router.put("/admin/users/{user_id}/permissions")
async def update_user_permissions(
    user_id: str,
    payload: PermissionsUpdate,
    current_user: dict = Depends(get_current_user),
):
    """Bir kullanıcının yetkilerini toplu günceller. Yalnız verilen anahtarlar boolean olarak set edilir."""
    _require_admin(current_user)
    from services.permissions import PERMISSION_KEYS
    clean = {k: bool(v) for k, v in payload.permissions.items() if k in PERMISSION_KEYS}
    if not clean:
        raise HTTPException(status_code=400, detail="Geçerli yetki alanı gönderilmedi")

    # permissions alanı null olan kullanıcılarda dotted $set Mongo WriteError (code 28) verir → önce {} yap
    await db.users.update_one({"id": user_id, "permissions": None}, {"$set": {"permissions": {}}})
    result = await db.users.update_one(
        {"id": user_id},
        {"$set": {f"permissions.{k}": v for k, v in clean.items()}},
    )
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Kullanıcı bulunamadı")
    return {"ok": True, "permissions": clean}


from pydantic import BaseModel
from typing import Optional

class ProfileUpdate(BaseModel):
    ad: Optional[str] = None
    soyad: Optional[str] = None
    sehir: Optional[str] = None
    dogum_tarihi: Optional[str] = None
    telefon: Optional[str] = None

class PasswordChange(BaseModel):
    current_password: str
    new_password: str
    new_password_confirm: str

@router.put("/profile")
async def update_profile(profile_data: ProfileUpdate, current_user: dict = Depends(get_current_user)):
    """Update user profile information"""
    update_data = {}
    
    if profile_data.ad is not None:
        update_data["ad"] = profile_data.ad
    if profile_data.soyad is not None:
        update_data["soyad"] = profile_data.soyad
    if profile_data.sehir is not None:
        update_data["sehir"] = profile_data.sehir
    if profile_data.dogum_tarihi is not None:
        update_data["dogum_tarihi"] = profile_data.dogum_tarihi
    if profile_data.telefon is not None:
        update_data["telefon"] = profile_data.telefon
    
    if update_data:
        await db.users.update_one(
            {"id": current_user["id"]},
            {"$set": update_data}
        )
    
    return {"message": "Profil bilgileri güncellendi"}

@router.put("/change-password")
async def change_password(password_data: PasswordChange, current_user: dict = Depends(get_current_user)):
    """Change user password"""
    # Verify current password
    user = await db.users.find_one({"id": current_user["id"]}, {"_id": 0})
    if not user:
        raise HTTPException(status_code=404, detail="Kullanıcı bulunamadı")
    
    if not verify_password(password_data.current_password, user["password"]):
        raise HTTPException(status_code=400, detail="Mevcut şifre hatalı")
    
    # Validate new password
    if password_data.new_password != password_data.new_password_confirm:
        raise HTTPException(status_code=400, detail="Yeni şifreler eşleşmiyor")
    
    if len(password_data.new_password) < 6:
        raise HTTPException(status_code=400, detail="Yeni şifre en az 6 karakter olmalıdır")
    
    # Update password
    new_password_hash = get_password_hash(password_data.new_password)
    await db.users.update_one(
        {"id": current_user["id"]},
        {"$set": {"password": new_password_hash}}
    )
    
    return {"message": "Şifre başarıyla değiştirildi"}


@router.post("/admin/bootstrap")
async def bootstrap_admin(payload: dict):
    """
    Production'da ilk admin'i bootstrap etmek için one-time endpoint.
    Güvenlik: ADMIN_BOOTSTRAP_TOKEN env değişkenine sahip olan kişi çağırabilir.

    Kullanım:
        curl -X POST https://ekipmaniz.com/api/auth/admin/bootstrap \
          -H "Content-Type: application/json" \
          -d '{"token":"<ADMIN_BOOTSTRAP_TOKEN>","email":"admin@example.com","password":"<güçlü-şifre>","username":"admin"}'

    Eğer kullanıcı varsa: rolünü 'admin' yapar + email_verified=True + şifresini günceller.
    Yoksa: yeni admin oluşturur.
    Eğer ADMIN_BOOTSTRAP_TOKEN env'i yoksa endpoint 403 döner.
    """
    bootstrap_token = os.environ.get("ADMIN_BOOTSTRAP_TOKEN")
    if not bootstrap_token:
        raise HTTPException(status_code=403, detail="Bootstrap devre dışı (ADMIN_BOOTSTRAP_TOKEN env değişkeni tanımlı değil)")

    provided = payload.get("token")
    if not provided or provided != bootstrap_token:
        raise HTTPException(status_code=403, detail="Geçersiz bootstrap token")

    email = (payload.get("email") or "").strip().lower()
    password = payload.get("password") or ""
    username = payload.get("username") or (email.split("@")[0] if email else "")

    if not email or not password or len(password) < 6:
        raise HTTPException(status_code=400, detail="Email ve en az 6 karakter şifre zorunlu")

    pwd_hash = get_password_hash(password)
    existing = await db.users.find_one({"email": email})

    if existing:
        await db.users.update_one(
            {"email": email},
            {"$set": {
                "password": pwd_hash,
                "role": "admin",
                "email_verified": True,
                "username": username,
            }}
        )
        action = "updated"
    else:
        from models.user import User
        new_user = User(
            username=username,
            email=email,
            password=pwd_hash,
            role="admin",
            email_verified=True,
        )
        doc = new_user.model_dump()
        doc["created_at"] = doc["created_at"].isoformat()
        await db.users.insert_one(doc)
        action = "created"

    logger.info(f"Admin bootstrap: {action} {email}")
    return {
        "action": action,
        "email": email,
        "username": username,
        "role": "admin",
        "message": f"Admin {action}. Artık {email} ile giriş yapabilirsiniz.",
    }
