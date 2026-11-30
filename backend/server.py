"""
Ekipmanİz - Ekipmanın Dijital İzi
Backend Server - Refactored Version

Bu dosya sadece:
- FastAPI uygulaması kurulumu
- CORS middleware
- Startup events (DB indexes, default data)
- Router registrations

içerir. Tüm endpoint'ler /routers/ klasöründeki modüllere taşınmıştır.
"""

from fastapi import FastAPI, APIRouter, Request
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
import os
import logging
from pathlib import Path
from datetime import datetime, timezone

from services.object_storage import init_storage

from database import db
from constants import KATEGORI_ALT_KATEGORI
from models import User, Kategori, Proje
from routers.auth import get_password_hash

# Routers
from routers import (
    auth_router,
    kategoriler_router,
    raporlar_router,
    files_router,
    excel_router,
    dashboard_router,
    users_router,
    projeler_router,
    iskele_router,
    static_router,
    kalibrasyon_router,
    ayarlar_router,
    makineler_router,
    operatorler_router,
    cephe_iskeleleri_router,
    draws_router,
    vocabulary_router,
    notifications_router,
    arsiv_router,
    metraj_router,
    gdraft_router,
    duyurular_router,
    qr_router,
    ziyaretci_mesajlari_router,
    trash_router,
    backup_router,
    sync_router,
    raf_inspection_router,
    fire_extinguisher_router,
    mekanik_tesisat_router,
    mek_pafta_router,
    mek_imalat_router,
    mek_ncr_test_router,
    mek_onay_router,
    mek_mahal_router,
    mek_sevkiyat_router,
    mek_cihaz_router,
)

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# Logging setup
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

# Upload directory
UPLOAD_DIR = ROOT_DIR.parent / "uploads"
UPLOAD_DIR.mkdir(exist_ok=True)

# Create the main app with increased limits for large file uploads (5GB)
app = FastAPI(
    title="Ekipmanİz - Ekipmanın Dijital İzi",
    description="Ekipman kontrol ve rapor yönetim sistemi API'si",
    version="2.0.0",
    # No default body limit - handled per-endpoint
)

# API Router with /api prefix
api_router = APIRouter(prefix="/api")

# Register all routers
api_router.include_router(auth_router)
api_router.include_router(kategoriler_router)
api_router.include_router(raporlar_router)
api_router.include_router(files_router)
api_router.include_router(excel_router)
api_router.include_router(dashboard_router)
api_router.include_router(users_router)
api_router.include_router(projeler_router)
api_router.include_router(kalibrasyon_router)
api_router.include_router(iskele_router)
api_router.include_router(static_router)
api_router.include_router(makineler_router)
api_router.include_router(operatorler_router)
api_router.include_router(cephe_iskeleleri_router)
api_router.include_router(draws_router)
api_router.include_router(vocabulary_router)
api_router.include_router(notifications_router)
api_router.include_router(arsiv_router)
api_router.include_router(metraj_router)
api_router.include_router(gdraft_router)
api_router.include_router(duyurular_router)
api_router.include_router(qr_router)
api_router.include_router(ziyaretci_mesajlari_router)
api_router.include_router(trash_router)

# Include the main API router
app.include_router(api_router)
app.include_router(ayarlar_router)
app.include_router(backup_router)
app.include_router(sync_router)
app.include_router(raf_inspection_router)
app.include_router(fire_extinguisher_router)
app.include_router(mekanik_tesisat_router)
app.include_router(mek_pafta_router)
app.include_router(mek_imalat_router)
app.include_router(mek_ncr_test_router)
app.include_router(mek_onay_router)
app.include_router(mek_mahal_router)
app.include_router(mek_sevkiyat_router)
app.include_router(mek_cihaz_router)

# CORS Middleware
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# NOTE: /api/uploads/{filename} artık files_router içindeki dinamik endpoint tarafından servis ediliyor.
# Sıralama: önce yerel disk (backward compat), sonra Emergent Object Storage.
# Bu, production'da ephemeral filesystem sorununu (redeploy'da dosya kaybı) çözer.


@app.on_event("startup")
async def startup_db():
    """Initialize database indexes and default data on startup"""

    # Init object storage session (persistent uploads across redeploys)
    try:
        key = init_storage()
        if key:
            logger.info("Emergent Object Storage session initialized")
        else:
            logger.warning("Object storage disabled (no EMERGENT_LLM_KEY or init failed)")
    except Exception as e:
        logger.error(f"Object storage init error: {e}")

    # Create indexes for better performance
    try:
        # Users collection indexes
        await db.users.create_index("email", unique=True)
        await db.users.create_index("username")
        
        # Raporlar collection indexes
        await db.raporlar.create_index("rapor_no", unique=True)
        await db.raporlar.create_index("kategori")
        await db.raporlar.create_index("created_at")
        await db.raporlar.create_index("gecerlilik_tarihi")
        await db.raporlar.create_index("uygunluk")
        await db.raporlar.create_index([("created_at", -1)])  # Descending for latest first
        
        # Kategoriler collection indexes
        await db.kategoriler.create_index("isim", unique=True)

        # QR yönlendirmeleri indexes
        await db.qr_yonlendirmeleri.create_index("qr_id", unique=True)
        await db.qr_yonlendirmeleri.create_index([("hedef_tipi", 1), ("hedef_id", 1)])
        
        logger.info("Database indexes created successfully")
    except Exception as e:
        logger.warning(f"Index creation error (may already exist): {e}")
    
    # Create default admin if not exists
    admin_exists = await db.users.find_one({"email": "admin@example.com"})
    if not admin_exists:
        admin = User(
            username="miharbirnz",
            email="admin@example.com",
            password=get_password_hash("***KALDIRILDI***"),
            role="admin",
            email_verified=True
        )
        doc = admin.model_dump()
        doc['created_at'] = doc['created_at'].isoformat()
        await db.users.insert_one(doc)
        logger.info("Default admin created")

    # Create simple 'admin' user with password ***KALDIRILDI*** for easy access
    simple_admin_exists = await db.users.find_one({"username": "admin"})
    if not simple_admin_exists:
        simple_admin = User(
            username="admin",
            email="admin@ekos.com",
            password=get_password_hash("***KALDIRILDI***"),
            role="admin",
            email_verified=True
        )
        doc = simple_admin.model_dump()
        doc['created_at'] = doc['created_at'].isoformat()
        await db.users.insert_one(doc)
        logger.info("Simple admin user created (admin@ekos.com / ***KALDIRILDI***)")
    
    # Create default categories with subcategories
    for cat_name, alt_kats in KATEGORI_ALT_KATEGORI.items():
        exists = await db.kategoriler.find_one({"isim": cat_name})
        if not exists:
            kategori = Kategori(
                isim=cat_name,
                alt_kategoriler=alt_kats,
                aciklama=f"{cat_name} ekipmanları"
            )
            doc = kategori.model_dump()
            doc['created_at'] = doc['created_at'].isoformat()
            await db.kategoriler.insert_one(doc)
    
    # Create default project
    default_proje_exists = await db.projeler.find_one({"proje_adi": "Çukurova Deprem Konutları Projesi"})
    if not default_proje_exists:
        default_proje = Proje(
            proje_adi="Çukurova Deprem Konutları Projesi",
            aciklama="Varsayılan proje"
        )
        doc = default_proje.model_dump()
        doc['created_at'] = doc['created_at'].isoformat()
        await db.projeler.insert_one(doc)
        logger.info("Default project created")
        
        # Assign all existing reports to this project
        default_proje_id = doc["id"]
        await db.raporlar.update_many(
            {"proje_id": {"$exists": False}},
            {"$set": {
                "proje_id": default_proje_id,
                "proje_adi": "Çukurova Deprem Konutları Projesi",
                "sehir": "Adana",
                "sehir_kodu": "ADA"
            }}
        )
        logger.info("Existing reports assigned to default project")


# Health check endpoint
@app.get("/health")
async def health_check():
    return {"status": "healthy", "version": "2.0.0"}
