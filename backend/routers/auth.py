from fastapi import APIRouter, HTTPException, Depends
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from pydantic import EmailStr
import jwt
from datetime import datetime, timezone, timedelta
from passlib.context import CryptContext
import os
import logging
import random
import uuid

from models import User, UserCreate, UserLogin, UserResponse, VerifyEmail, Token
from database import db

router = APIRouter(prefix="/auth", tags=["Auth"])
logger = logging.getLogger(__name__)

# JWT & Password Config
SECRET_KEY = os.environ.get('SECRET_KEY', 'your-secret-key-change-in-production')
ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 1440  # 24 hours
pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
security = HTTPBearer()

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

async def get_current_user(credentials: HTTPAuthorizationCredentials = Depends(security)):
    try:
        token = credentials.credentials
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        user_id: str = payload.get("sub")
        session_token: str = payload.get("session")
        if user_id is None:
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
    
    # Check if session token matches (single session enforcement)
    if session_token and user.get("active_session_token") != session_token:
        raise HTTPException(
            status_code=401, 
            detail="SESSION_EXPIRED_OTHER_DEVICE"
        )
    
    if "username" not in user:
        user["username"] = user["email"].split("@")[0]
    
    return user

@router.post("/register", response_model=UserResponse)
async def register(user_create: UserCreate):
    
    if user_create.password != user_create.password_confirm:
        raise HTTPException(status_code=400, detail="Şifreler eşleşmiyor")
    
    if len(user_create.password) < 6:
        raise HTTPException(status_code=400, detail="Şifre en az 6 karakter olmalıdır")
    
    # Firma adını projeler koleksiyonunda kontrol et (admin panelinden eklenen projelerin firma_adi'lerine göre)
    # Case-insensitive ve baştaki/sondaki boşlukları tolere et
    firma_input = (user_create.firma_adi or "").strip()
    if not firma_input:
        raise HTTPException(status_code=400, detail="Firma adı zorunludur")

    # Tam eşleşme (case-insensitive)
    firma_regex = {"$regex": f"^{__import__('re').escape(firma_input)}$", "$options": "i"}
    firma_exists = await db.projeler.find_one(
        {"firma_adi": firma_regex},
        {"_id": 0, "firma_adi": 1}
    )
    if not firma_exists:
        raise HTTPException(
            status_code=404,
            detail="Ekipmanİz'de böyle bir firma yok"
        )
    
    existing_email = await db.users.find_one({"email": user_create.email})
    if existing_email:
        raise HTTPException(status_code=400, detail="Bu email zaten kayıtlı")
    
    existing_username = await db.users.find_one({"username": user_create.username})
    if existing_username:
        raise HTTPException(status_code=400, detail="Bu kullanıcı adı zaten alınmış")
    
    verification_code = ''.join([str(random.randint(0, 9)) for _ in range(6)])
    
    user = User(
        username=user_create.username,
        email=user_create.email,
        password=get_password_hash(user_create.password),
        role="viewer",
        firma_adi=user_create.firma_adi,
        email_verified=False,
        verification_code=verification_code,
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
    await db.users.insert_one(doc)
    
    # Adminlere yeni kullanıcı bildirimi gönder (lazy import to avoid circular)
    from routers.notifications import notify_admins_new_user
    await notify_admins_new_user(user.username, user.email)
    
    logger.info(f"Verification code for {user.email}: {verification_code}")
    
    return UserResponse(
        id=user.id,
        username=user.username,
        email=user.email,
        role=user.role,
        firma_adi=user.firma_adi,
        email_verified=user.email_verified,
        ad=user.ad,
        soyad=user.soyad,
        sehir=user.sehir,
        dogum_tarihi=user.dogum_tarihi,
        profil_resmi=user.profil_resmi,
        telefon=user.telefon,
        created_at=user.created_at
    )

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
    
    return Token(
        access_token=access_token,
        token_type="bearer",
        user=UserResponse(
            id=user["id"],
            username=user["username"],
            email=user["email"],
            role=user["role"],
            firma_adi=user.get("firma_adi"),
            email_verified=user.get("email_verified", False),
            ad=user.get("ad"),
            soyad=user.get("soyad"),
            sehir=user.get("sehir"),
            dogum_tarihi=user.get("dogum_tarihi"),
            profil_resmi=user.get("profil_resmi"),
            telefon=user.get("telefon"),
            created_at=datetime.fromisoformat(user["created_at"]) if isinstance(user["created_at"], str) else user["created_at"]
        )
    )

@router.get("/me", response_model=UserResponse)
async def get_me(current_user: dict = Depends(get_current_user)):
    return UserResponse(
        id=current_user["id"],
        username=current_user["username"],
        email=current_user["email"],
        role=current_user["role"],
        firma_adi=current_user.get("firma_adi"),
        email_verified=current_user.get("email_verified", False),
        ad=current_user.get("ad"),
        soyad=current_user.get("soyad"),
        sehir=current_user.get("sehir"),
        dogum_tarihi=current_user.get("dogum_tarihi"),
        profil_resmi=current_user.get("profil_resmi"),
        telefon=current_user.get("telefon"),
        created_at=datetime.fromisoformat(current_user["created_at"]) if isinstance(current_user["created_at"], str) else current_user["created_at"]
    )

@router.post("/logout")
async def logout(current_user: dict = Depends(get_current_user)):
    """Logout user and invalidate session token"""
    await db.users.update_one(
        {"id": current_user["id"]},
        {"$set": {"active_session_token": None}}
    )
    return {"message": "Başarıyla çıkış yapıldı"}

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
          -d '{"token":"<ADMIN_BOOTSTRAP_TOKEN>","email":"admin@ekipmaniz.com","password":"<güçlü-şifre>","username":"admin"}'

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
