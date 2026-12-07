"""
İlk admin kullanıcısını oluşturur (tek seferlik).

Kullanım (backend/ klasöründen):
    $env:ADMIN_EMAIL = "..."; $env:ADMIN_PASSWORD = "..."   # PowerShell
    python -m scripts.create_admin

- ADMIN_EMAIL, ADMIN_PASSWORD ortam değişkenlerinden (veya backend/.env'den) okunur;
  isteğe bağlı ADMIN_USERNAME (varsayılan: e-postanın @ öncesi).
- Veritabanında zaten bir admin varsa HİÇBİR ŞEY yapmaz ve 1 koduyla çıkar.
- Şifre ekrana veya log'a yazılmaz.
"""
import asyncio
import os
import sys
from pathlib import Path

from dotenv import load_dotenv
from motor.motor_asyncio import AsyncIOMotorClient
from passlib.context import CryptContext

BACKEND_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BACKEND_DIR / ".env")

sys.path.insert(0, str(BACKEND_DIR))
from models import User  # noqa: E402

MIN_PASSWORD_LENGTH = 12


def _fail(msg: str, code: int = 2):
    print(f"HATA: {msg}", file=sys.stderr)
    sys.exit(code)


async def main() -> None:
    email = (os.environ.get("ADMIN_EMAIL") or "").strip().lower()
    password = os.environ.get("ADMIN_PASSWORD") or ""
    username = (os.environ.get("ADMIN_USERNAME") or "").strip() or email.split("@")[0]

    if not email or "@" not in email:
        _fail("ADMIN_EMAIL ortam değişkeni tanımlı değil veya geçersiz.")
    if len(password) < MIN_PASSWORD_LENGTH:
        _fail(f"ADMIN_PASSWORD tanımlı değil veya {MIN_PASSWORD_LENGTH} karakterden kısa.")
    mongo_url, db_name = os.environ.get("MONGO_URL"), os.environ.get("DB_NAME")
    if not mongo_url or not db_name:
        _fail("MONGO_URL ve DB_NAME tanımlı olmalı (backend/.env).")

    client = AsyncIOMotorClient(mongo_url, serverSelectionTimeoutMS=5000)
    try:
        db = client[db_name]
        if await db.users.find_one({"role": "admin"}, {"_id": 1}):
            print("Veritabanında zaten bir admin var; hiçbir değişiklik yapılmadı.")
            sys.exit(1)
        if await db.users.find_one({"email": email}, {"_id": 1}):
            _fail(f"{email} adresiyle bir kullanıcı zaten var; admin yapmak için mevcut yönetim araçlarını kullanın.")

        pwd_hash = CryptContext(schemes=["bcrypt"], deprecated="auto").hash(password)
        doc = User(username=username, email=email, password=pwd_hash, role="admin", email_verified=True).model_dump()
        doc["created_at"] = doc["created_at"].isoformat()
        await db.users.insert_one(doc)
        print(f"İlk admin oluşturuldu: {email} (kullanıcı adı: {username})")
    finally:
        client.close()


if __name__ == "__main__":
    asyncio.run(main())
