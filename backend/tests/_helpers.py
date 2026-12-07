"""Testler için ortak yardımcılar."""
import uuid
from datetime import datetime, timezone

from passlib.context import CryptContext

_pwd = CryptContext(schemes=["bcrypt"], deprecated="auto")


def insert_legacy_nofirma_user(db, email: str, password: str, username: str = None, role: str = "inspector") -> str:
    """firma_adi boş, admin olmayan bir kullanıcıyı DOĞRUDAN veritabanına ekler.

    Admin API'si artık firmasız kullanıcı oluşturmaya izin vermiyor (400). Bu yardımcı, eskiden
    oluşmuş firmasız kullanıcıları (legacy veri) temsil eder; deny-by-default testleri için kullanılır.
    """
    uid = str(uuid.uuid4())
    db.users.insert_one({
        "id": uid,
        "username": username or email.split("@")[0],
        "email": email,
        "password": _pwd.hash(password),
        "role": role,
        "firma_adi": None,
        "email_verified": True,
        "created_at": datetime.now(timezone.utc).isoformat(),
    })
    return uid
