/**
 * Dashboard - Modüler widget tabanlı yeni dashboard
 * - Hızlı işlemler şeridi
 * - Teknik & İş paneli (sol grid)
 * - Kişisel & Eğlence paneli (sağ grid)
 * - Widget customization (localStorage)
 */
import React, { useEffect, useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import Layout from '@/components/Layout';
import QuickActionsBar from '@/components/dashboard/QuickActionsBar';
import SahaProjeBar from '@/components/dashboard/SahaProjeBar';
import WidgetCustomizer from '@/components/dashboard/WidgetCustomizer';
import DashboardProjectSelector from '@/components/dashboard/DashboardProjectSelector';
import StorageUsageIndicator from '@/components/dashboard/StorageUsageIndicator';
import EkipmanDagilimAnaliziWidget from '@/components/dashboard/widgets/EkipmanDagilimAnaliziWidget';
import EkipmanOzetWidget from '@/components/dashboard/widgets/EkipmanOzetWidget';
import MetrajGDraftWidget from '@/components/dashboard/widgets/MetrajGDraftWidget';
import IskeleWidget from '@/components/dashboard/widgets/IskeleWidget';
import MakineWidget from '@/components/dashboard/widgets/MakineWidget';
import MekImalatWidget from '@/components/dashboard/widgets/MekImalatWidget';
import MekNcrWidget from '@/components/dashboard/widgets/MekNcrWidget';
import VocabularyWidget from '@/components/dashboard/widgets/VocabularyWidget';
import CekilisKombinasyonWidget from '@/components/dashboard/widgets/CekilisKombinasyonWidget';
import HafizaOyunuWidget from '@/components/dashboard/widgets/HafizaOyunuWidget';
import BirIslemWidget from '@/components/dashboard/widgets/BirIslemWidget';
import StokDetayWidget from '@/components/dashboard/widgets/StokDetayWidget';
import { DashboardProjectProvider } from '@/context/DashboardProjectContext';
import { Trash2, SlidersHorizontal } from 'lucide-react';
import { useMasaustu } from '@/hooks/useMedya';
import AnaEkranaEkleCubugu from '@/components/mobil/AnaEkranaEkleCubugu';
import BugunSeridi from '@/components/dashboard/mobil/BugunSeridi';
import MekKisayollari from '@/components/dashboard/mobil/MekKisayollari';
import MobilHizliIslemler from '@/components/dashboard/mobil/MobilHizliIslemler';
import PanelAkordeon from '@/components/dashboard/mobil/PanelAkordeon';
import EkstralarKarti from '@/components/dashboard/mobil/EkstralarKarti';
import MobilPanoDuzenle from '@/components/dashboard/mobil/MobilPanoDuzenle';
import { MOBIL_PANELLER, tercihOku, tercihYaz } from '@/components/dashboard/mobil/mobilPanoTercihleri';

const STORAGE_KEY = 'ekos_dashboard_widgets_v1';

const TECHNICAL_WIDGETS = [
  { key: 'ekipmanDagilim', label: 'Ekipman Dağılım Analizi', color: 'bg-emerald-500' },
  { key: 'ekipman', label: 'Ekipman Kontrol Özeti', color: 'bg-blue-500' },
  { key: 'metrajGDraft', label: 'Metraj & G-Draft', color: 'bg-emerald-500' },
  { key: 'iskele', label: 'İskele Modülleri', color: 'bg-indigo-500' },
  { key: 'makine', label: 'Makine Takip', color: 'bg-amber-500' },
  { key: 'mekImalat', label: 'Mekanik İmalat İlerlemesi', color: 'bg-cyan-600' },
  { key: 'mekNcr', label: 'Mekanik Uygunsuzluklar', color: 'bg-red-500' },
  { key: 'stokDetay', label: 'Bileşen Stok Detay Tablosu', color: 'bg-cyan-600' },
];

const UTILITY_WIDGETS = [
  { key: 'vocabulary', label: 'İngilizce Kelime', color: 'bg-rose-500', adminOnly: true },
  { key: 'cekilis', label: 'Çekilişler', color: 'bg-purple-500', adminOnly: true },
  { key: 'hafiza', label: 'Hafıza Oyunu', color: 'bg-fuchsia-500', adminOnly: true },
  { key: 'birIslem', label: 'Bir İşlem', color: 'bg-amber-500', adminOnly: true },
];

// Mobil panel anahtarı → bileşen
const MOBIL_PANEL_BILESEN = {
  ekipman: EkipmanOzetWidget,
  metrajGDraft: MetrajGDraftWidget,
  iskele: IskeleWidget,
  makine: MakineWidget,
  mekImalat: MekImalatWidget,
  ekipmanDagilim: EkipmanDagilimAnaliziWidget,
  stokDetay: StokDetayWidget,
};

/**
 * Mobil Ana Sayfa (< md): selamlama · Bugün · Mekanik kısayolları · Hızlı İşlemler ·
 * açılır-kapanır paneller · Ekstralar. Proje filtresi üst çubuktaki proje seçicidedir.
 */
function MobilAnaSayfa({ user, greeting, today }) {
  const [tercih, setTercih] = useState(() => tercihOku(user));
  const [duzenleAcik, setDuzenleAcik] = useState(false);
  const ad = user.ad || user.username || 'Kullanıcı';

  const kaydet = (t) => {
    setTercih(t);
    tercihYaz(t);
    toast.success('Mobil Ana Sayfa tercihleri kaydedildi');
  };

  return (
    <div className="space-y-3" data-testid="mobil-ana-sayfa">
      <AnaEkranaEkleCubugu />

      <div className="flex items-center gap-2">
        <h1 className="flex-1 min-w-0 truncate text-sayfa-baslik font-bold text-gray-800">
          {greeting}, <span className="text-blue-700">{ad}</span>
        </h1>
        <span className="shrink-0 text-ikincil text-gray-500">
          {today.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' })}
        </span>
        <button
          type="button"
          onClick={() => setDuzenleAcik(true)}
          className="shrink-0 w-12 h-12 -mr-2 flex items-center justify-center rounded-lg text-gray-600 active:bg-gray-100"
          aria-label="Ana Sayfayı düzenle"
          data-testid="mobil-pano-duzenle-ac"
        >
          <SlidersHorizontal className="h-5 w-5" />
        </button>
      </div>

      <BugunSeridi />
      <MekKisayollari />
      <MobilHizliIslemler secili={tercih.hizli} />

      <section aria-label="Paneller" className="space-y-3">
        {tercih.paneller.filter((p) => p.gorunur && MOBIL_PANEL_BILESEN[p.key]).map((p) => {
          const Bilesen = MOBIL_PANEL_BILESEN[p.key];
          const baslik = MOBIL_PANELLER.find((x) => x.key === p.key)?.label || p.key;
          return (
            <PanelAkordeon key={p.key} panelKey={p.key} baslik={baslik} render={(onOzet) => <Bilesen onOzet={onOzet} />} />
          );
        })}
      </section>

      {user.role === 'admin' && <EkstralarKarti />}

      <MobilPanoDuzenle
        acik={duzenleAcik}
        kapat={() => setDuzenleAcik(false)}
        user={user}
        tercih={tercih}
        kaydet={kaydet}
      />
    </div>
  );
}

const Dashboard = () => {
  const navigate = useNavigate();
  const user = useMemo(() => JSON.parse(localStorage.getItem('user') || '{}'), []);
  const [visible, setVisible] = useState({});
  // Mobil ve masaüstü ayrı ağaç: yalnızca biri bağlanır (widget'lar veriyi iki kez çekmez)
  const masaustu = useMasaustu();

  // Load visibility from localStorage
  useEffect(() => {
    if (user.role !== 'admin' && user.role !== 'inspector') {
      toast.error("Dashboard'a erişim yetkiniz yok");
      navigate('/raporlar');
      return;
    }
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) {
      try {
        setVisible(JSON.parse(stored));
        return;
      } catch (e) {
        // ignore
      }
    }
    // default all on
    const all = {};
    [...TECHNICAL_WIDGETS, ...UTILITY_WIDGETS].forEach((w) => { all[w.key] = true; });
    setVisible(all);
  }, [navigate, user.role]);

  const handleVisibilityChange = (next) => {
    setVisible(next);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    toast.success('Widget tercihleri kaydedildi');
  };

  const allWidgetsForCustomizer = useMemo(() => {
    return [...TECHNICAL_WIDGETS, ...UTILITY_WIDGETS]
      .filter((w) => !w.adminOnly || user.role === 'admin');
  }, [user.role]);

  const today = new Date();
  const greeting =
    today.getHours() < 12 ? 'Günaydın' :
    today.getHours() < 18 ? 'İyi günler' : 'İyi akşamlar';

  if (!masaustu) {
    return (
      <Layout>
        <DashboardProjectProvider>
          <MobilAnaSayfa user={user} greeting={greeting} today={today} />
        </DashboardProjectProvider>
      </Layout>
    );
  }

  return (
    <Layout>
      <DashboardProjectProvider>
        <div className="px-4 py-4 max-w-7xl mx-auto">
          {/* Header */}
          <div className="flex items-start sm:items-center justify-between mb-4 gap-3 flex-wrap">
            <div className="min-w-0">
              <h1 className="text-2xl font-bold text-gray-800">
                {greeting}, <span className="text-blue-700">{user.username || 'Kullanıcı'}</span>
              </h1>
              <div className="flex items-center gap-3 flex-wrap mt-1">
                <p className="text-sm text-gray-500">
                  Ekipmanİz Dashboard • {today.toLocaleDateString('tr-TR', { day: '2-digit', month: 'long', year: 'numeric' })}
                </p>
                <StorageUsageIndicator />
              </div>
            </div>
            <WidgetCustomizer
              widgets={allWidgetsForCustomizer}
              visible={visible}
              onChange={handleVisibilityChange}
            />
          </div>

          {/* Global proje filtresi */}
          <DashboardProjectSelector />

          {/* Ekipman Dağılım Analizi (yeni analytics kartı) */}
          {visible.ekipmanDagilim !== false && (
            <section className="mb-6">
              <EkipmanDagilimAnaliziWidget />
            </section>
          )}

          {/* Quick actions */}
          <QuickActionsBar />

          {/* Saha & Proje Birarada — Mekanik Tesisat modülleri hızlı erişim şeridi */}
          <SahaProjeBar />

          {/* Technical & business panels */}
          <section className="mb-6">
            <h2 className="text-xs font-bold uppercase tracking-wider text-gray-500 mb-3 px-1">
              Teknik & İş Panelleri
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-2 gap-4">
              {visible.ekipman !== false && <EkipmanOzetWidget />}
              {visible.metrajGDraft !== false && <MetrajGDraftWidget />}
              {visible.iskele !== false && <IskeleWidget />}
              {visible.makine !== false && <MakineWidget />}
              {visible.mekImalat !== false && <MekImalatWidget />}
              {visible.mekNcr !== false && <MekNcrWidget />}
            </div>
            {/* Bileşen Stok Detay Tablosu - tam genişlik */}
            {visible.stokDetay !== false && (
              <div className="mt-4">
                <StokDetayWidget />
              </div>
            )}
            {!Object.entries(visible).some(([k, v]) => TECHNICAL_WIDGETS.find(w => w.key === k) && v) && (
              <p className="text-sm text-gray-500 italic px-2 py-4 bg-gray-50 rounded">
                Teknik panel kapalı. &quot;Düzenle&quot; butonundan açabilirsiniz.
              </p>
            )}
          </section>

          {/* Utility / personal panels — admin only */}
          {user.role === 'admin' && (
            <section>
              <h2 className="text-xs font-bold uppercase tracking-wider text-gray-500 mb-3 px-1">
                Kişisel Gelişim & Eğlence
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {visible.vocabulary !== false && <VocabularyWidget />}
                {visible.cekilis !== false && <CekilisKombinasyonWidget />}
                {visible.hafiza !== false && <HafizaOyunuWidget />}
                {visible.birIslem !== false && <BirIslemWidget />}
              </div>
            </section>
          )}

          {/* Footer hint + Geri Dönüşüm Kutusu ikonu (sadece admin) */}
          <div className="mt-8 flex items-center justify-between gap-4">
            {user.role === 'admin' ? (
              <button
                type="button"
                onClick={() => navigate('/admin/trash')}
                title="Geri Dönüşüm Kutusu"
                aria-label="Geri Dönüşüm Kutusu"
                className="group inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-gray-200 bg-white hover:border-gray-400 hover:bg-gray-50 text-gray-500 hover:text-gray-700 transition-colors shadow-sm"
                data-testid="dashboard-trash-btn"
              >
                <Trash2 className="h-5 w-5" />
                <span className="text-xs font-medium hidden sm:inline">Geri Dönüşüm</span>
              </button>
            ) : <div />}
            <p className="text-xs text-gray-400 flex-1 text-right">
              Tüm modüller için &quot;Hızlı İşlemler&quot; şeridini ya da sol menüyü kullanabilirsiniz.
            </p>
          </div>
        </div>
      </DashboardProjectProvider>
    </Layout>
  );
};

export default Dashboard;
