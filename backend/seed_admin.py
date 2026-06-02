"""
seed_admin.py — Ekipmanİz Production Admin Seed/Reset Script

Kullanım:
    python3 seed_admin.py                          # Varsayılan: admin@ekipmaniz.com / ***KALDIRILDI***
    python3 seed_admin.py <email> <password>       # Özel email + şifre
    python3 seed_admin.py <email> <password> <username>
    python3 seed_admin.py --list                   # Mevcut tüm admin kullanıcılarını listele
    python3 seed_admin.py --reset <email> <new_password>   # Mevcut kullanıcının şifresini sıfırla

Özellikler:
- bcrypt ile şifreyi hash'ler (UserCreate ile aynı algoritma)
- Aynı email varsa: rolü 'admin' yapar + email_verified=True + yeni şifre verir
- Yoksa: yeni admin oluşturur
- Production'da güvenli (idempotent — birden çok çalıştırılabilir)
- Bağlandığı DB için backend/.env içindeki MONGO_URL ve DB_NAME kullanılır
"""
import asyncio
import os
import sys
import uuid
from datetime import datetime, timezone
from pathlib import Path
from dotenv import load_dotenv
from motor.motor_asyncio import AsyncIOMotorClient
from passlib.context import CryptContext


ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")

MONGO_URL = os.environ.get("MONGO_URL", "mongodb://localhost:27017")
DB_NAME = os.environ.get("DB_NAME", "test_database")

pwd_ctx = CryptContext(schemes=["bcrypt"], deprecated="auto")


def hash_password(pw: str) -> str:
    return pwd_ctx.hash(pw)


async def list_admins(db):
    cursor = db.users.find({"role": "admin"}, {"_id": 0, "username": 1, "email": 1, "email_verified": 1, "created_at": 1})
    admins = await cursor.to_list(100)
    print(f"\n=== {DB_NAME} veritabanındaki admin kullanıcıları ({len(admins)} adet) ===\n")
    if not admins:
        print("⚠ Hiç admin kullanıcı YOK!")
    else:
        for a in admins:
            verified = "✓" if a.get("email_verified") else "✗"
            print(f"  • {a.get('username', '-'):20} {a.get('email', '-'):35} verified={verified}  created={a.get('created_at', '-')}")
    print()


async def reset_password(db, email: str, new_password: str):
    user = await db.users.find_one({"email": email})
    if not user:
        print(f"✗ Hata: '{email}' email'ine sahip kullanıcı bulunamadı")
        sys.exit(2)
    await db.users.update_one(
        {"email": email},
        {"$set": {
            "password": hash_password(new_password),
            "role": "admin",
            "email_verified": True,
        }}
    )
    print(f"✓ '{email}' için şifre sıfırlandı, rol admin yapıldı, email doğrulandı")


async def create_or_update_admin(db, email: str, password: str, username: str = None):
    email = email.strip().lower()
    if not username:
        username = email.split("@")[0]

    existing = await db.users.find_one({"email": email})
    pwd_hash = hash_password(password)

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
        print(f"✓ Mevcut kullanıcı GÜNCELLENDİ: {email} → admin rolü + yeni şifre")
    else:
        doc = {
            "id": str(uuid.uuid4()),
            "username": username,
            "email": email,
            "password": pwd_hash,
            "role": "admin",
            "email_verified": True,
            "firma_adi": None,
            "ad": None,
            "soyad": None,
            "sehir": None,
            "dogum_tarihi": None,
            "profil_resmi": None,
            "telefon": None,
            "verification_code": None,
            "created_at": datetime.now(timezone.utc).isoformat(),
        }
        await db.users.insert_one(doc)
        print(f"✓ Yeni admin OLUŞTURULDU: {email} (username: {username})")

    print(f"\n  Email   : {email}")
    print(f"  Şifre   : {password}")
    print(f"  Username: {username}")
    print(f"  Rol     : admin\n")


async def main():
    print(f"\n🔧 Ekipmanİz Admin Seed Script")
    print(f"   MongoDB: {MONGO_URL}")
    print(f"   DB Name: {DB_NAME}")

    client = AsyncIOMotorClient(MONGO_URL, serverSelectionTimeoutMS=5000)
    try:
        await client.admin.command("ping")
    except Exception as e:
        print(f"\n✗ MongoDB'ye bağlanılamadı: {e}")
        sys.exit(1)

    db = client[DB_NAME]

    args = sys.argv[1:]

    if not args:
        # Varsayılan admin oluştur
        await create_or_update_admin(db, "admin@ekipmaniz.com", "***KALDIRILDI***", "admin")
        await create_or_update_admin(db, "admin@ekos.com", "***KALDIRILDI***", "admin_ekos")
        await list_admins(db)
    elif args[0] == "--list":
        await list_admins(db)
    elif args[0] == "--reset" and len(args) >= 3:
        await reset_password(db, args[1], args[2])
        await list_admins(db)
    elif len(args) >= 2:
        username = args[2] if len(args) >= 3 else None
        await create_or_update_admin(db, args[0], args[1], username)
        await list_admins(db)
    else:
        print("\nKullanım:")
        print("  python3 seed_admin.py                                 # varsayılan adminler")
        print("  python3 seed_admin.py <email> <password> [username]   # özel admin oluştur/güncelle")
        print("  python3 seed_admin.py --list                          # adminleri listele")
        print("  python3 seed_admin.py --reset <email> <new_password>  # şifre sıfırla")
        sys.exit(1)

    client.close()


if __name__ == "__main__":
    asyncio.run(main())
