from .auth import router as auth_router
from .kategoriler import router as kategoriler_router
from .raporlar import router as raporlar_router
from .files import router as files_router
from .excel import router as excel_router
from .dashboard import router as dashboard_router
from .users import router as users_router
from .projeler import router as projeler_router
from .iskele import router as iskele_router
from .static import router as static_router
from .kalibrasyon import router as kalibrasyon_router
from .ayarlar import router as ayarlar_router
from .makineler import router as makineler_router
from .operatorler import router as operatorler_router
from .cephe_iskeleleri import router as cephe_iskeleleri_router
from .draws import router as draws_router
from .vocabulary import router as vocabulary_router
from .notifications import router as notifications_router
from .arsiv import router as arsiv_router
from .metraj import router as metraj_router
from .metraj_liste import router as metraj_liste_router
from .metraj_proje import router as metraj_proje_router
from .metraj_hesap import router as metraj_hesap_router
from .metraj_saha import router as metraj_saha_router
from .ekstralar import router as ekstralar_router
from .periyodik import router as periyodik_router
from .portal import router as portal_router
from .pk_firmalari import router as pk_firmalari_router
from .muayene_kriterleri import router as muayene_kriterleri_router
from .gdraft import router as gdraft_router
from .duyurular import router as duyurular_router
from .qr import router as qr_router
from .ziyaretci_mesajlari import router as ziyaretci_mesajlari_router
from .trash import router as trash_router
from .backup import router as backup_router
from .sync import router as sync_router
from .raf_inspection import router as raf_inspection_router
from .fire_extinguisher import router as fire_extinguisher_router
from .mekanik_tesisat import router as mekanik_tesisat_router
from .mek_pafta import router as mek_pafta_router
from .mek_imalat import router as mek_imalat_router
from .mek_ncr_test import router as mek_ncr_test_router
from .mek_onay import router as mek_onay_router
from .mek_mahal import router as mek_mahal_router
from .mek_sevkiyat import router as mek_sevkiyat_router
from .mek_cihaz import router as mek_cihaz_router
from .mek_dxf import router as mek_dxf_router
from .firmalar import router as firmalar_router

__all__ = [
    'auth_router',
    'kategoriler_router',
    'raporlar_router',
    'files_router',
    'excel_router',
    'dashboard_router',
    'users_router',
    'projeler_router',
    'iskele_router',
    'static_router',
    'kalibrasyon_router',
    'ayarlar_router',
    'makineler_router',
    'operatorler_router',
    'cephe_iskeleleri_router',
    'draws_router',
    'vocabulary_router',
    'notifications_router',
    'arsiv_router',
    'metraj_router',
    'metraj_liste_router',
    'metraj_proje_router',
    'metraj_hesap_router',
    'metraj_saha_router',
    'ekstralar_router',
    'periyodik_router',
    'portal_router',
    'pk_firmalari_router',
    'muayene_kriterleri_router',
    'gdraft_router',
    'duyurular_router',
    'qr_router',
    'ziyaretci_mesajlari_router',
    'trash_router',
    'backup_router',
    'sync_router',
    'raf_inspection_router',
    'fire_extinguisher_router',
    'mekanik_tesisat_router',
    'mek_pafta_router',
    'mek_imalat_router',
    'mek_ncr_test_router',
    'mek_onay_router',
    'mek_mahal_router',
    'mek_sevkiyat_router',
    'mek_cihaz_router',
    'mek_dxf_router',
    'firmalar_router'
]
