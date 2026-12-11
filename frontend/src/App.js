import React, { useEffect, useState } from 'react';
import NewVersionBar from '@/components/NewVersionBar';
import StoragePermissionDialog from '@/components/StoragePermissionDialog';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import '@/App.css';
import '@/i18n';
import Login from '@/pages/Login';
import Register from '@/pages/Register';
import Dashboard from '@/pages/Dashboard';
import Raporlar from '@/pages/Raporlar';
import ProjeRaporlar from '@/pages/ProjeRaporlar';
import IskeleBilesenleri from '@/pages/IskeleBilesenleri';
import AdminPanel from '@/pages/AdminPanel';
import AdminZiyaretciMesajlari from '@/pages/AdminZiyaretciMesajlari';
import Ayarlar from '@/pages/Ayarlar';
import Makineler from '@/pages/Makineler';
import CepheIskeleleri from '@/pages/CepheIskeleleri';
import TrashPage from '@/pages/TrashPage';
import PendingUsersPage from '@/pages/PendingUsersPage';
import UserPermissionsPage from '@/pages/UserPermissionsPage';
import SocialLinksAdminPage from '@/pages/SocialLinksAdminPage';
import SystemLogoAdminPage from '@/pages/SystemLogoAdminPage';
import BackupCenterPage from '@/pages/BackupCenterPage';
import RafInspectionsPage from '@/pages/RafInspectionsPage';
import RafInspectionFormPage from '@/pages/RafInspectionFormPage';
import FireExtinguishersPage from '@/pages/FireExtinguishersPage';
import FireExtinguisherFormPage from '@/pages/FireExtinguisherFormPage';
import MekanikTesisatPage from '@/pages/MekanikTesisatPage';
import MekanikTesisatFormPage from '@/pages/MekanikTesisatFormPage';
import MekBlocksPage from '@/pages/MekBlocksPage';
import MekPaftalarPage from '@/pages/MekPaftalarPage';
import MekPaftaViewerPage from '@/pages/MekPaftaViewerPage';
import MekImalatMatrisPage from '@/pages/MekImalatMatrisPage';
import MekVaziyetPage from '@/pages/MekVaziyetPage';
import MekImalatRaporPage from '@/pages/MekImalatRaporPage';
import MekNcrListPage from '@/pages/MekNcrListPage';
import MekNcrFormPage from '@/pages/MekNcrFormPage';
import MekTestlerPage from '@/pages/MekTestlerPage';
import MekTestFormPage from '@/pages/MekTestFormPage';
import MekMalzemeOnayiPage from '@/pages/MekMalzemeOnayiPage';
import MekOnayDetayPage from '@/pages/MekOnayDetayPage';
import MekBelgeTakibiPage from '@/pages/MekBelgeTakibiPage';
import MekMahalListesiPage from '@/pages/MekMahalListesiPage';
import MekDaireTipiMalzemePage from '@/pages/MekDaireTipiMalzemePage';
import MekSevkiyatPage from '@/pages/MekSevkiyatPage';
import MekCihazListesiPage from '@/pages/MekCihazListesiPage';
import MekDxfMetrajPage from '@/pages/MekDxfMetrajPage';
import BekleyenIslemler from '@/pages/BekleyenIslemler';
import ErrorBoundary from '@/components/ErrorBoundary';
import OfflineBanner from '@/components/OfflineBanner';
import CakismaCozucu from '@/components/CakismaCozucu';
import { Toaster } from '@/components/ui/sonner';
import { startSyncEngine } from '@/services/syncEngine';

// Çekiliş Pages
import DrawsListPage from '@/pages/cekilis/DrawsListPage';
import CreateDrawPage from '@/pages/cekilis/CreateDrawPage';
import DrawDetailPage from '@/pages/cekilis/DrawDetailPage';
import DrawResultsPage from '@/pages/cekilis/DrawResultsPage';
import VocabularyPage from '@/pages/cekilis/VocabularyPage';
import MindReaderGame from '@/pages/cekilis/MindReaderGame';
import BirIslemPage from '@/pages/cekilis/BirIslemPage';
import EkstraPublicPage from '@/pages/ekstra/EkstraPublicPage';
import EkstraPaylasimPage from '@/pages/ekstra/EkstraPaylasimPage';

// Metraj
import MetrajListeleriPage from '@/pages/MetrajListeleriPage';
import MetrajListeDetayPage from '@/pages/MetrajListeDetayPage';
import MetrajOzetPage from '@/pages/MetrajOzetPage';
import MetrajSahaPage from '@/pages/MetrajSahaPage';
import PeriyodikKontrolPage from '@/pages/periyodik/PeriyodikKontrolPage';
import PeriyodikIsEmriPage from '@/pages/periyodik/PeriyodikIsEmriPage';
import PeriyodikPublicPage from '@/pages/periyodik/PeriyodikPublicPage';
import MetrajProjePage from '@/pages/MetrajProjePage';
import MetrajHesapPage from '@/pages/MetrajHesapPage';

// G-Draft
import GDraft from '@/pages/GDraft';
import Duyurular from '@/pages/Duyurular';

// Public Pages
import PublicRaporView from '@/pages/PublicRaporView';
import YasalMetinPage from '@/pages/YasalMetinPage';
import YasalOnayPage from '@/pages/YasalOnayPage';
import YetkiliBilgileriPage from '@/pages/YetkiliBilgileriPage';
import MusteriPortalPage from '@/pages/portal/MusteriPortalPage';
import YasalMetinlerAdminPage from '@/pages/YasalMetinlerAdminPage';
import KvkkBasvuruPage, { KvkkBasvuruDogrulaPage } from '@/pages/KvkkBasvuruPage';
import KvkkBasvurulariAdminPage from '@/pages/KvkkBasvurulariAdminPage';
import SaklamaSureleriAdminPage from '@/pages/SaklamaSureleriAdminPage';
import { yasalKapiKur } from '@/utils/yasalKapi';

yasalKapiKur();

// KVKK: yayımlanmış zorunlu metin onaylanmamışsa önce onay ekranı
const yasalBekliyor = () => {
  try { return !!JSON.parse(localStorage.getItem('user') || '{}').yasal_bekleyen; } catch { return false; }
};
// Periyodik kontrol yetkilisi: rol zorunlu kılıyor ve bilgiler eksikse önce bilgi ekranı
const yetkiliBekliyor = () => {
  try { return !!JSON.parse(localStorage.getItem('user') || '{}').yetkili_bekleyen; } catch { return false; }
};
const YASAL_KISA = ['kvkk', 'gizlilik', 'kullanim-kosullari'];

const ProtectedRoute = ({ children }) => {
  const token = localStorage.getItem('token');
  if (!token) {
    return <Navigate to="/login" replace />;
  }
  if (yasalBekliyor()) {
    return <Navigate to="/onaylar" replace />;
  }
  if (yetkiliBekliyor()) {
    return <Navigate to="/yetkili-bilgileri" replace />;
  }
  return children;
};

// Admin-only route protection
const AdminRoute = ({ children }) => {
  const token = localStorage.getItem('token');
  const user = JSON.parse(localStorage.getItem('user') || '{}');
  
  if (!token) {
    return <Navigate to="/login" replace />;
  }
  
  if (user.role !== 'admin') {
    return <Navigate to="/" replace />;
  }
  if (yasalBekliyor()) {
    return <Navigate to="/onaylar" replace />;
  }
  if (yetkiliBekliyor()) {
    return <Navigate to="/yetkili-bilgileri" replace />;
  }
  
  return children;
};

const DashboardRoute = () => {
  const user = JSON.parse(localStorage.getItem('user') || '{}');

  // Viewer'lar için raporlar sayfasına yönlendir
  if (user.role === 'viewer') {
    return <Navigate to="/raporlar" replace />;
  }

  // Admin ve Inspector için Dashboard
  return (
    <ProtectedRoute>
      <Dashboard />
    </ProtectedRoute>
  );
};

function App() {
  useEffect(() => {
    // Çevrimdışı-first sync motorunu başlat (kullanıcı giriş yaptığında token'ı kendi okur)
    startSyncEngine();
    // Referans verileri arka planda ön yükle
    import('@/services/prefetchRefData').then(({ schedulePrefetchOnOnline }) => {
      const cleanup = schedulePrefetchOnOnline();
      window.__ekipmaniz_prefetch_cleanup = cleanup;
    }).catch(() => {});
  }, []);

  return (
    <ErrorBoundary>
      <div className="App">
        <OfflineBanner />
        <NewVersionBar />
        <StoragePermissionDialog user={JSON.parse(localStorage.getItem('user') || 'null')} />
        <BrowserRouter>
          {/* Çevrimdışı düzenleme çakışması ekranı (senkronda 409 gelince kendiliğinden açılır) */}
          <CakismaCozucu />
          <Routes>
            {/* Public Routes */}
            <Route path="/rapor/:raporId" element={<PublicRaporView />} />
            {YASAL_KISA.map((y) => [
              <Route key={y} path={`/${y}`} element={<YasalMetinPage yol={y} />} />,
              <Route key={`${y}-s`} path={`/${y}/surumler`} element={<YasalMetinPage yol={y} gorunum="surumler" />} />,
              <Route key={`${y}-v`} path={`/${y}/v/:no`} element={<YasalMetinPage yol={y} />} />,
            ])}
            <Route path="/yasal/:yol" element={<YasalMetinPage />} />
            <Route path="/yasal/:yol/surumler" element={<YasalMetinPage gorunum="surumler" />} />
            <Route path="/yasal/:yol/v/:no" element={<YasalMetinPage />} />
            <Route path="/onaylar" element={<YasalOnayPage />} />
            <Route path="/yetkili-bilgileri" element={<YetkiliBilgileriPage />} />
            <Route path="/kvkk-basvuru" element={<KvkkBasvuruPage />} />
            <Route path="/kvkk-basvuru/dogrula" element={<KvkkBasvuruDogrulaPage />} />
            
            {/* Auth Routes */}
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<Register />} />
            {/* Ekstralar — giriş yapmadan: paylaşım linki ya da giriş ekranında açık uygulama */}
            <Route path="/e/:token" element={<EkstraPublicPage />} />
            <Route path="/ekstra/:uygulama" element={<EkstraPublicPage />} />
            {/* Periyodik kontrol: müşteriye gönderilen, giriş gerektirmeyen rapor linki */}
            <Route path="/pk/:token" element={<PeriyodikPublicPage />} />
            {/* Müşteri (firma) portalı: ana uygulamadan ayrı giriş (routers/portal.py) */}
            <Route path="/portal/:token" element={<MusteriPortalPage />} />
            <Route path="/" element={<DashboardRoute />} />
            <Route
              path="/raporlar"
              element={
                <ProtectedRoute>
                  <Raporlar />
                </ProtectedRoute>
              }
            />
            <Route
              path="/projeler/:projeId/raporlar"
              element={
                <ProtectedRoute>
                  <ProjeRaporlar />
                </ProtectedRoute>
              }
            />
            <Route
              path="/iskele-bilesenleri"
              element={
                <ProtectedRoute>
                  <IskeleBilesenleri />
                </ProtectedRoute>
              }
            />
            <Route
              path="/makineler"
              element={
                <ProtectedRoute>
                  <Makineler />
                </ProtectedRoute>
              }
            />
            <Route
              path="/cephe-iskeleleri"
              element={
                <ProtectedRoute>
                  <CepheIskeleleri />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin"
              element={
                <ProtectedRoute>
                  <AdminPanel />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/mesajlar"
              element={
                <ProtectedRoute>
                  <AdminZiyaretciMesajlari />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/trash"
              element={
                <AdminRoute>
                  <TrashPage />
                </AdminRoute>
              }
            />
            <Route
              path="/admin/pending-users"
              element={
                <AdminRoute>
                  <PendingUsersPage />
                </AdminRoute>
              }
            />
            <Route
              path="/admin/user-permissions"
              element={
                <AdminRoute>
                  <UserPermissionsPage />
                </AdminRoute>
              }
            />
            <Route
              path="/admin/yasal"
              element={
                <AdminRoute>
                  <YasalMetinlerAdminPage />
                </AdminRoute>
              }
            />
            <Route
              path="/admin/kvkk-basvurulari"
              element={
                <AdminRoute>
                  <KvkkBasvurulariAdminPage />
                </AdminRoute>
              }
            />
            <Route
              path="/admin/saklama"
              element={
                <AdminRoute>
                  <SaklamaSureleriAdminPage />
                </AdminRoute>
              }
            />
            <Route
              path="/admin/social-links"
              element={
                <AdminRoute>
                  <SocialLinksAdminPage />
                </AdminRoute>
              }
            />
            <Route
              path="/admin/system-logo"
              element={
                <AdminRoute>
                  <SystemLogoAdminPage />
                </AdminRoute>
              }
            />
            <Route
              path="/admin/backup"
              element={
                <AdminRoute>
                  <BackupCenterPage />
                </AdminRoute>
              }
            />
            <Route path="/raf-kontrol" element={<RafInspectionsPage />} />
            <Route path="/raf-kontrol/yeni" element={<RafInspectionFormPage />} />
            <Route path="/raf-kontrol/:id" element={<RafInspectionFormPage />} />
            <Route path="/yangin-tupu" element={<FireExtinguishersPage />} />
            <Route path="/yangin-tupu/yeni" element={<FireExtinguisherFormPage />} />
            <Route path="/yangin-tupu/:id" element={<FireExtinguisherFormPage />} />
            <Route path="/mekanik-tesisat" element={<MekanikTesisatPage />} />
            <Route path="/mekanik-tesisat/yeni" element={<MekanikTesisatFormPage />} />
            <Route path="/mekanik-tesisat/:id" element={<MekanikTesisatFormPage />} />
            <Route path="/mek/bloklar" element={<MekBlocksPage />} />
            <Route path="/mek/paftalar" element={<MekPaftalarPage />} />
            <Route path="/mek/paftalar/:id/viewer" element={<MekPaftaViewerPage />} />
            <Route path="/mek/imalat" element={<MekImalatMatrisPage />} />
            <Route path="/mek/vaziyet" element={<MekVaziyetPage />} />
            <Route path="/mek/raporlar" element={<MekImalatRaporPage />} />
            <Route path="/mek/uygunsuzluk" element={<MekNcrListPage />} />
            <Route path="/mek/uygunsuzluk/yeni" element={<MekNcrFormPage />} />
            <Route path="/mek/uygunsuzluk/:id" element={<MekNcrFormPage />} />
            <Route path="/mek/testler" element={<MekTestlerPage />} />
            <Route path="/mek/test/yeni" element={<MekTestFormPage />} />
            <Route path="/mek/test/:id" element={<MekTestFormPage />} />
            <Route path="/mek/onay" element={<MekMalzemeOnayiPage />} />
            <Route path="/mek/onay/belge-takibi" element={<MekBelgeTakibiPage />} />
            <Route path="/mek/onay/:id" element={<MekOnayDetayPage />} />
            <Route path="/mek/mahal-listesi" element={<MekMahalListesiPage />} />
            <Route path="/mek/daire-tipi-malzeme" element={<MekDaireTipiMalzemePage />} />
            <Route path="/mek/sevkiyat" element={<MekSevkiyatPage />} />
            <Route path="/mek/cihazlar" element={<MekCihazListesiPage />} />
            <Route path="/mek/dxf-metraj" element={<MekDxfMetrajPage />} />
            <Route path="/bekleyen-islemler" element={<BekleyenIslemler />} />
            <Route
              path="/ayarlar"
              element={
                <ProtectedRoute>
                  <Ayarlar />
                </ProtectedRoute>
              }
            />
            {/* Çekiliş Routes - Admin Only */}
            <Route
              path="/cekilis"
              element={
                <AdminRoute>
                  <DrawsListPage />
                </AdminRoute>
              }
            />
            <Route
              path="/cekilis/olustur"
              element={
                <AdminRoute>
                  <CreateDrawPage />
                </AdminRoute>
              }
            />
            <Route
              path="/cekilis/:drawId"
              element={
                <AdminRoute>
                  <DrawDetailPage />
                </AdminRoute>
              }
            />
            <Route
              path="/cekilis/:drawId/sonuclar"
              element={
                <AdminRoute>
                  <DrawResultsPage />
                </AdminRoute>
              }
            />
            <Route
              path="/kelime-havuzu"
              element={
                <AdminRoute>
                  <VocabularyPage />
                </AdminRoute>
              }
            />
            <Route
              path="/zeka-oyunu"
              element={
                <AdminRoute>
                  <MindReaderGame />
                </AdminRoute>
              }
            />
            <Route
              path="/ekstralar/paylasim"
              element={
                <AdminRoute>
                  <EkstraPaylasimPage />
                </AdminRoute>
              }
            />
            <Route
              path="/bir-islem"
              element={
                <AdminRoute>
                  <BirIslemPage />
                </AdminRoute>
              }
            />
            {/* Metraj Route */}
            <Route
              path="/metraj"
              element={
                <ProtectedRoute>
                  <MetrajListeleriPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/periyodik"
              element={
                <ProtectedRoute>
                  <PeriyodikKontrolPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/periyodik/:id"
              element={
                <ProtectedRoute>
                  <PeriyodikIsEmriPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/metraj/saha"
              element={
                <ProtectedRoute>
                  <MetrajSahaPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/metraj/ozet"
              element={
                <ProtectedRoute>
                  <MetrajOzetPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/metraj/:listeId/proje/hesap/:okumaId"
              element={
                <ProtectedRoute>
                  <MetrajHesapPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/metraj/:listeId/proje"
              element={
                <ProtectedRoute>
                  <MetrajProjePage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/metraj/:listeId"
              element={
                <ProtectedRoute>
                  <MetrajListeDetayPage />
                </ProtectedRoute>
              }
            />
            {/* G-Draft Route */}
            <Route
              path="/gdraft"
              element={
                <ProtectedRoute>
                  <GDraft />
                </ProtectedRoute>
              }
            />
            {/* Duyurular Route */}
            <Route
              path="/duyurular"
              element={
                <ProtectedRoute>
                  <Duyurular />
                </ProtectedRoute>
              }
            />
          </Routes>
        </BrowserRouter>
        <Toaster position="top-right" richColors />
      </div>
    </ErrorBoundary>
  );
}

export default App;