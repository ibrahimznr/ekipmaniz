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
from routers.yasal import router as yasal_router
from routers.kvkk_basvuru import router as kvkk_basvuru_router
from routers.saklama import router as saklama_router
from routers.roller import router as roller_router
from constants import ESKI_VARSAYILAN_KATEGORILER, KATEGORI_ALT_KATEGORI
from models import Kategori, Proje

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
    metraj_liste_router,
    metraj_proje_router,
    metraj_hesap_router,
    metraj_saha_router,
    ekstralar_router,
    periyodik_router,
    portal_router,
    pk_firmalari_router,
    muayene_kriterleri_router,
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
    mek_dxf_router,
    firmalar_router,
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
# Yeni metraj listeleri eski cetvel router'ından ÖNCE: /metraj/listeler gibi sabit yollar /metraj/{cetvel_id}'e düşmesin
api_router.include_router(metraj_liste_router)
api_router.include_router(metraj_proje_router)
api_router.include_router(metraj_hesap_router)
api_router.include_router(metraj_saha_router)
api_router.include_router(ekstralar_router)
api_router.include_router(periyodik_router)
api_router.include_router(portal_router)
api_router.include_router(pk_firmalari_router)
api_router.include_router(muayene_kriterleri_router)
api_router.include_router(metraj_router)
api_router.include_router(gdraft_router)
api_router.include_router(duyurular_router)
api_router.include_router(qr_router)
api_router.include_router(ziyaretci_mesajlari_router)
api_router.include_router(trash_router)
api_router.include_router(firmalar_router)
api_router.include_router(yasal_router)
api_router.include_router(kvkk_basvuru_router)
api_router.include_router(saklama_router)
api_router.include_router(roller_router)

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
app.include_router(mek_dxf_router)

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

    # 30 gün bekleyen kullanıcı silmelerini saatlik işle (services/user_lifecycle.py)
    import asyncio
    from services.user_lifecycle import zamanlanmis_silme_dongusu
    app.state.silme_gorevi = asyncio.create_task(zamanlanmis_silme_dongusu(db))

    # KVKK ve yasal metinler: türler + yer tutuculu taslak v1 (yayımlanmaz); eski sözleşme taslağa aktarılır
    try:
        from services.yasal import varsayilanlari_olustur
        await varsayilanlari_olustur(db)
    except Exception as e:
        logger.error(f"Yasal metin başlangıç hatası: {e}")

    # Kullanıcı rolleri: sistem rolleri (Müfettiş, Görüntüleyici) + eski kullanıcıların rol_id eşlemesi
    try:
        from services import roller as _roller
        await _roller.varsayilanlari_olustur(db)
        from services import yetkili as _yetkili
        await _yetkili.gecis(db)   # "Periyodik Kontrol ... Yetkilisi" rollerine yetkili bilgisi zorunluluğu
    except Exception as e:
        logger.error(f"Rol başlangıç hatası: {e}")

    # Saklama süreleri: veri türleri (süreler boş — avukat/KVKK danışmanı belirler) + günlük imha görevi
    try:
        from services import saklama as _saklama
        await _saklama.varsayilanlari_olustur(db)
        app.state.saklama_gorevi = asyncio.create_task(_saklama.gunluk_dongu(db))
    except Exception as e:
        logger.error(f"Saklama başlangıç hatası: {e}")

    # Metraj: eski cetvellerden yeni listelere geçiş (tekrar çalıştırılabilir; eski belgeler silinmez)
    try:
        from services.metraj_liste import gecis_calistir
        rapor = await gecis_calistir(db)
        if rapor["liste_eklenen"] or rapor["kalem_eklenen"]:
            logger.info(f"Metraj geçişi: {rapor}")
    except Exception as e:
        logger.error(f"Metraj geçişi hatası: {e}")

    # Periyodik kontrol iş emirleri
    try:
        await db.periyodik_is_emirleri.create_index("id", unique=True)
        await db.periyodik_is_emirleri.create_index([("firma_adi", 1), ("personel_id", 1), ("durum", 1)])
        await db.periyodik_is_emirleri.create_index("paylasim.token", sparse=True)
        await db.periyodik_muayeneler.create_index("id", unique=True)
        await db.periyodik_muayeneler.create_index("rapor_id", unique=True)
        await db.periyodik_muayeneler.create_index([("firma_adi", 1), ("durum", 1)])
        await db.portal_linkleri.create_index("token", unique=True)
        await db.portal_linkleri.create_index([("firma_adi", 1), ("aktif", 1)])
        await db.portal_hesaplari.create_index("id", unique=True)
        await db.portal_hesaplari.create_index("email", unique=True)
        await db.portal_firmalari.create_index("id", unique=True)
        await db.portal_firmalari.create_index("firma_adi", unique=True)
        await db.pk_firmalari.create_index("id", unique=True)
        await db.muayene_kriter_sablonlari.create_index("id", unique=True)
        await db.muayene_kriter_sablonlari.create_index([("kategori", 1), ("alt_kategori", 1)], unique=True)
        await db.periyodik_muayeneler.create_index("is_emri_id")
    except Exception as e:
        logger.error(f"Periyodik kontrol index hatası: {e}")

    # Metraj "Projeden hesapla": yarım kalmış okuma işlerini yeniden kuyruğa al (işçi ayrı süreçte çalışır)
    try:
        from services.metraj_proje import bekleyenleri_baslat
        await db.metraj_proje_okumalari.create_index("id", unique=True)
        await db.metraj_proje_okumalari.create_index([("liste_id", 1), ("revizyon_no", -1)])
        await db.metraj_proje_hesaplari.create_index([("okuma_id", 1), ("firma_adi", 1)], unique=True)
        await db.ekstra_paylasimlar.create_index("token", unique=True)
        await db.ekstra_paylasimlar.create_index([("uygulama", 1), ("aktif", 1)])
        await db.metraj_proje_hesaplari.create_index([("liste_id", 1), ("revizyon_no", -1)])
        await db.metraj_esleme_sablonlari.create_index([("firma_adi", 1), ("proje_id", 1)], unique=True)
        n = await bekleyenleri_baslat(db)
        if n:
            logger.info(f"Metraj proje okuma: {n} iş yeniden kuyruğa alındı")
    except Exception as e:
        logger.error(f"Metraj proje okuma başlangıç hatası: {e}")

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
    
    # NOT: Sabit kimlik bilgileriyle admin oluşturma kaldırıldı. İlk admin için:
    #   ADMIN_EMAIL / ADMIN_PASSWORD ortam değişkenleriyle `python -m scripts.create_admin`
    if not await db.users.find_one({"role": "admin"}, {"_id": 1}):
        logger.warning("Veritabanında hiç admin yok. `python -m scripts.create_admin` ile oluşturun.")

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
        else:
            # Var olan kategoriye listede olup eksik kalan ekipman türlerini ekle (admin'in eklediklerine dokunmaz)
            await db.kategoriler.update_one({"isim": cat_name}, {"$addToSet": {"alt_kategoriler": {"$each": alt_kats}}})

    # Tek seferlik: Excel listesinden önceki varsayılan kategorileri seçim listesinden kaldır
    # (raporlardaki kategori yazıları değişmez; admin sonradan aynı adla yeniden eklerse bir daha silinmez)
    if not await db.sistem_gecisleri.find_one({"id": "kategori_excel_2026_12"}):
        kaldir = [k for k in ESKI_VARSAYILAN_KATEGORILER if k not in KATEGORI_ALT_KATEGORI]
        silinen = (await db.kategoriler.delete_many({"isim": {"$in": kaldir}})).deleted_count
        await db.sistem_gecisleri.insert_one({"id": "kategori_excel_2026_12", "silinen": silinen,
                                              "tarih": datetime.now(timezone.utc).isoformat()})
        logger.info(f"Kategori geçişi: {silinen} eski varsayılan kategori kaldırıldı")
    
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
