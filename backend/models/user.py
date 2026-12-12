from pydantic import BaseModel, Field, ConfigDict, EmailStr
from typing import List, Optional
from datetime import datetime, timezone, date
import uuid

class User(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    username: str
    email: EmailStr
    password: str
    role: str = "viewer"  # iç kod: admin, inspector, viewer (rolden türetilir: services/roller.py)
    rol_id: Optional[str] = None  # db.roller kaydı (admin için None)
    firma_adi: Optional[str] = None  # Firma-based access control
    email_verified: bool = False
    verification_code: Optional[str] = None
    # New profile fields
    ad: Optional[str] = None
    soyad: Optional[str] = None
    sehir: Optional[str] = None
    dogum_tarihi: Optional[str] = None
    profil_resmi: Optional[str] = None
    telefon: Optional[str] = None  # Phone number
    permissions: Optional[dict] = None
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

class OnayKalemiIn(BaseModel):
    surum_id: str
    islem: str

class UserCreate(BaseModel):
    username: str
    email: EmailStr
    password: str
    password_confirm: str
    firma_adi: str  # Required for registration
    role: str = "viewer"
    # New profile fields (optional during registration)
    ad: Optional[str] = None
    soyad: Optional[str] = None
    sehir: Optional[str] = None
    dogum_tarihi: Optional[str] = None  # ISO date string YYYY-MM-DD
    profil_resmi: Optional[str] = None
    telefon: Optional[str] = None
    # KVKK: [{surum_id, islem: onay|okundu}] — yayındaki zorunlu metinler için gerekli (routers/auth.register)
    onaylar: Optional[List[OnayKalemiIn]] = None

class UserLogin(BaseModel):
    email: EmailStr
    password: str

class UserResponse(BaseModel):
    id: str
    username: str
    email: str
    role: str
    rol_id: Optional[str] = None
    rol_adi: Optional[str] = None
    firma_adi: Optional[str] = None
    email_verified: bool
    # New profile fields
    ad: Optional[str] = None
    soyad: Optional[str] = None
    sehir: Optional[str] = None
    dogum_tarihi: Optional[str] = None
    profil_resmi: Optional[str] = None
    telefon: Optional[str] = None
    permissions: Optional[dict] = None
    created_at: datetime
    # Hesap yaşam döngüsü (services/user_lifecycle.py)
    hesap_durumu: str = "aktif"
    silme_tarihi: Optional[str] = None
    silme_talebi: Optional[dict] = None
    yasal_bekleyen: bool = False
    # Periyodik kontrol yetkilisi (services/yetkili.py)
    yetkili_bilgileri: Optional[dict] = None
    yetkili_bekleyen: bool = False
    # Platform admin'in periyodik kontrol yetkilisi olarak çalıştığı PK firması (pk_firmalari.id);
    # diğer kullanıcılarda PK firması firma_adi'dan çıkar (services/permissions.kullanicinin_pk_firmasi)
    pk_firma_id: Optional[str] = None

class VerifyEmail(BaseModel):
    email: EmailStr
    code: str

class Token(BaseModel):
    access_token: str
    token_type: str
    user: UserResponse
