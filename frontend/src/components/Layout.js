import React from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { LayoutDashboard, FileText, Shield, ShieldCheck, LogOut, Menu, X, Building2, User, Plus, ChevronLeft, ChevronRight, Settings, Truck, Trophy, BookOpen, Brain, ChevronDown, Bell, Calendar, Clock, UserCircle, UserCheck, MessageSquare, Send, Check, CheckCheck, Trash2, Loader2, Mail, Calculator, Pencil, Megaphone, Share2, Image as ImageIcon, HardDrive, Package, Layers, Factory, MapPin, AlertCircle, Gauge, ClipboardCheck } from 'lucide-react';
import { toast } from 'sonner';
import api from '@/utils/api';
import axios from 'axios';
import LanguageSelector from '@/components/LanguageSelector';
import ProjeSecici from '@/components/mobil/ProjeSecici';
import HizliEylemMenusu, { izinliHizliEylemler } from '@/components/mobil/HizliEylemMenusu';
import MekModulListesi from '@/components/mobil/MekModulListesi';
import { MEK_MODULLERI } from '@/components/mobil/mekModulleri';
import useKlavyeTakibi from '@/hooks/useKlavyeTakibi';
import { izinVar, panoErisimi } from '@/utils/izinler';

const LOGO_URL = '/ekos-logo.png';

const Layout = ({ children }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const [sidebarOpen, setSidebarOpen] = React.useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);
  const [cekilisOpen, setCekilisOpen] = React.useState(false);
  const [currentTime, setCurrentTime] = React.useState(new Date());
  const user = JSON.parse(localStorage.getItem('user') || '{}');

  // Notification states
  const [notifications, setNotifications] = React.useState([]);
  const [unreadCount, setUnreadCount] = React.useState(0);
  const [ziyaretciUnread, setZiyaretciUnread] = React.useState(0);
  const [pendingUsersCount, setPendingUsersCount] = React.useState(0);
  const [notificationsOpen, setNotificationsOpen] = React.useState(false);
  const [mobilBildirimAcik, setMobilBildirimAcik] = React.useState(false);
  const [eylemMenusuAcik, setEylemMenusuAcik] = React.useState(false);
  const [mekListesiAcik, setMekListesiAcik] = React.useState(false);
  // Çıkışta gönderilmemiş kayıt sayısı (null = uyarı kapalı)
  const [cikisUyarisi, setCikisUyarisi] = React.useState(null);
  const [cikisGonderiliyor, setCikisGonderiliyor] = React.useState(false);
  useKlavyeTakibi();
  const [selectedNotification, setSelectedNotification] = React.useState(null);
  const [showNotificationDetail, setShowNotificationDetail] = React.useState(false);

  // Feedback modal states
  const [showFeedbackModal, setShowFeedbackModal] = React.useState(false);
  const [feedbackMessage, setFeedbackMessage] = React.useState('');
  const [sendingFeedback, setSendingFeedback] = React.useState(false);

  // System logo (admin tarafından yayınlanmış özel logo, yoksa varsayılan)
  const [systemLogo, setSystemLogo] = React.useState(() => localStorage.getItem('cache_system_logo') || '');
  React.useEffect(() => {
    const load = async () => {
      try {
        const res = await axios.get(`${process.env.REACT_APP_BACKEND_URL}/api/ayarlar/system-logo`);
        const url = res.data?.logo_data_url || '';
        setSystemLogo(url);
        try { localStorage.setItem('cache_system_logo', url); } catch {}
      } catch (_e) {
        // çevrimdışı: son başarılı değer localStorage'dan zaten yüklü
      }
    };
    load();
    const onUpdate = () => load();
    window.addEventListener('system-logo-updated', onUpdate);
    return () => window.removeEventListener('system-logo-updated', onUpdate);
  }, []);

  // Fetch notifications (çevrimdışıyken sessiz; son başarılı değerler cache'ten gösterilir)
  const fetchNotifications = React.useCallback(async () => {
    try {
      const [notifResponse, countResponse] = await Promise.all([
        api.get('/notifications'),
        api.get('/notifications/unread-count')
      ]);
      setNotifications(notifResponse.data);
      setUnreadCount(countResponse.data.count);
      try {
        localStorage.setItem('cache_notifications', JSON.stringify(notifResponse.data).slice(0, 50_000));
        localStorage.setItem('cache_unread_count', String(countResponse.data.count || 0));
      } catch {}
    } catch (_error) {
      // Offline veya ağ hatası: cache'ten göster, toast gösterme
      try {
        const cachedN = JSON.parse(localStorage.getItem('cache_notifications') || '[]');
        setNotifications(cachedN);
        setUnreadCount(parseInt(localStorage.getItem('cache_unread_count') || '0', 10));
      } catch {}
    }
    // Ziyaretçi mesajları unread count (admin only)
    if (user?.role === 'admin') {
      try {
        const r = await api.get('/admin/mesajlar/unread-count');
        setZiyaretciUnread(r.data?.count || 0);
        try { localStorage.setItem('cache_visitor_unread', String(r.data?.count || 0)); } catch {}
      } catch {
        setZiyaretciUnread(parseInt(localStorage.getItem('cache_visitor_unread') || '0', 10));
      }
      try {
        const r = await api.get('/auth/admin/pending-users/count');
        setPendingUsersCount(r.data?.count || 0);
        try { localStorage.setItem('cache_pending_users', String(r.data?.count || 0)); } catch {}
      } catch {
        setPendingUsersCount(parseInt(localStorage.getItem('cache_pending_users') || '0', 10));
      }
    }
  }, [user?.role]);

  // Update time every minute and fetch notifications
  React.useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(new Date());
    }, 60000);

    // Fetch notifications on mount and every 30 seconds
    fetchNotifications();
    const notifTimer = setInterval(fetchNotifications, 30000);

    return () => {
      clearInterval(timer);
      clearInterval(notifTimer);
    };
  }, [fetchNotifications]);

  // Mark notification as read
  const handleMarkAsRead = async (notificationId) => {
    try {
      await api.put(`/notifications/${notificationId}/read`);
      fetchNotifications();
    } catch (error) {
      console.error('Failed to mark as read:', error);
    }
  };

  // Mark all as read
  const handleMarkAllAsRead = async () => {
    try {
      await api.put('/notifications/mark-all-read');
      fetchNotifications();
      toast.success('Tüm bildirimler okundu olarak işaretlendi');
    } catch (error) {
      toast.error('İşlem başarısız');
    }
  };

  // Delete notification
  const handleDeleteNotification = async (notificationId) => {
    try {
      await api.delete(`/notifications/${notificationId}`);
      fetchNotifications();
      setShowNotificationDetail(false);
    } catch (error) {
      toast.error('Bildirim silinemedi');
    }
  };

  // View notification detail
  const handleViewNotification = (notification) => {
    // Visitor mesajlarında direkt Ziyaretçi Mesajları sayfasına git + detay için query param
    if (notification.type === 'visitor_message') {
      if (!notification.is_read) {
        handleMarkAsRead(notification.id);
      }
      const mesajId = notification.meta?.mesaj_id;
      setNotificationsOpen(false);
      setMobilBildirimAcik(false);
      navigate(mesajId ? `/admin/mesajlar?mesaj=${mesajId}` : '/admin/mesajlar');
      return;
    }
    setSelectedNotification(notification);
    setMobilBildirimAcik(false);
    setShowNotificationDetail(true);
    if (!notification.is_read) {
      handleMarkAsRead(notification.id);
    }
  };

  // Send feedback
  const handleSendFeedback = async () => {
    if (!feedbackMessage.trim()) {
      toast.error('Lütfen bir mesaj yazın');
      return;
    }

    setSendingFeedback(true);
    try {
      await api.post('/notifications/feedback', { message: feedbackMessage });
      toast.success('Geri bildiriminiz gönderildi');
      setShowFeedbackModal(false);
      setFeedbackMessage('');
    } catch (error) {
      toast.error('Geri bildirim gönderilemedi');
    } finally {
      setSendingFeedback(false);
    }
  };

  // Format date in Turkish
  const formatDate = (date) => {
    const months = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
    const day = date.getDate();
    const month = months[date.getMonth()];
    const year = date.getFullYear();
    const hours = date.getHours().toString().padStart(2, '0');
    const minutes = date.getMinutes().toString().padStart(2, '0');
    return `${day} ${month} ${year}, ${hours}:${minutes}`;
  };

  // Format notification date
  const formatNotificationDate = (dateStr) => {
    const date = new Date(dateStr);
    const now = new Date();
    const diff = now - date;
    const minutes = Math.floor(diff / 60000);
    const hours = Math.floor(diff / 3600000);
    const days = Math.floor(diff / 86400000);

    if (minutes < 1) return 'Az önce';
    if (minutes < 60) return `${minutes} dk önce`;
    if (hours < 24) return `${hours} saat önce`;
    if (days < 7) return `${days} gün önce`;
    return date.toLocaleDateString('tr-TR');
  };

  // Get notification icon based on type
  const getNotificationIcon = (type) => {
    switch (type) {
      case 'new_user': return <User className="h-4 w-4 text-green-600" />;
      case 'feedback': return <MessageSquare className="h-4 w-4 text-blue-600" />;
      case 'message': return <Mail className="h-4 w-4 text-purple-600" />;
      default: return <Bell className="h-4 w-4 text-gray-600" />;
    }
  };

  const gonderilmemisSayisi = async () => {
    try {
      const { countUnsyncedForCurrentUser } = await import('@/services/offlineDB');
      return await countUnsyncedForCurrentUser();
    } catch { return 0; }
  };

  // Çıkış: cihazdaki okuma önbelleği, yerel kayıtlar, dosya (SW) ve pafta önbellekleri silinir.
  // kuyruguSil: kullanıcı gönderilmemiş kayıtlarının da silinmesini onayladı.
  const cikisYap = async ({ kuyruguSil = false } = {}) => {
    setCikisUyarisi(null);
    try {
      await api.post('/auth/logout');
    } catch (error) {
      // Ignore errors during logout
    }
    try {
      const { cikisTemizligi } = await import('@/services/oturumTemizligi');
      await cikisTemizligi({ kuyruguSil }); // localStorage.user silinmeden önce (sahip bilgisi gerekli)
    } catch { /* noop */ }
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    try { window.dispatchEvent(new CustomEvent('ekipmaniz:logout')); } catch { /* noop */ }
    toast.success(t('auth.logoutSuccess'));
    navigate('/login');
  };

  const handleLogout = async () => {
    const n = await gonderilmemisSayisi();
    if (n > 0) {
      setCikisUyarisi(n);
      return;
    }
    await cikisYap();
  };

  const cikisOncesiGonder = async () => {
    setCikisGonderiliyor(true);
    try {
      const { triggerSync } = await import('@/services/syncEngine');
      await triggerSync();
    } catch { /* noop */ }
    const kalan = await gonderilmemisSayisi();
    setCikisGonderiliyor(false);
    if (kalan === 0) {
      setCikisUyarisi(null);
      toast.success('Tüm kayıtlar gönderildi. Şimdi güvenle çıkabilirsiniz.');
    } else {
      setCikisUyarisi(kalan);
      toast.error('Kayıtlar gönderilemedi. İnternet bağlantınızı kontrol edin.');
    }
  };

  const navItems = [];

  // Dashboard only for admin and inspector
  if (user.role === 'admin' || user.role === 'inspector') {
    navItems.push({ path: '/', label: t('nav.dashboard'), shortLabel: 'Ana', icon: LayoutDashboard });
  }

  // Raporlar for everyone (UI: "Ekipmanlar")
  navItems.push({ path: '/raporlar', label: t('nav.reports'), shortLabel: 'Ekipmanlar', icon: FileText });

  // Periyodik kontrol: iş emri → muayene → onay → gönderim (muayene personeli de inspector rolündedir)
  if (panoErisimi(user)) {
    navItems.push({ path: '/periyodik', label: 'Periyodik Kontrol Raporu Oluştur', shortLabel: 'Periyodik', icon: ClipboardCheck });
  }

  // Cephe İskeleleri, İskele Bileşenleri, Makineler → artık Ekipmanlar sayfasının alt-dashboard'ında.
  // Mekanik Tesisat modülleri (Bloklar, Paftalar, İmalat, Vaziyet, Uygunsuzluk, Testler, Raporlar)
  // artık Ana Sayfa'da "Saha & Proje Birarada" yatay barında görünüyor; sidebar sade tutuluyor.

  // Admin modülleri Ayarlar sayfasında toplandı; sidebar sade tutuluyor.
  // Yönetim Paneli üst barda zaten mevcut. Geri Dönüşüm Kutusu Ana Sayfa alt köşesinde ikon olarak.

  const isActive = (path) => location.pathname === path || (path === '/periyodik' && location.pathname.startsWith('/periyodik/'));

  // Close mobile menu when route changes
  React.useEffect(() => {
    setMobileMenuOpen(false);
    setEylemMenusuAcik(false);
    setMekListesiAcik(false);
  }, [location.pathname]);

  // Mobil alt menü: Ana Sayfa | Mekanik | + | İmalat | Profil (yetkiye göre)
  const panoVar = panoErisimi(user);
  const mekModulVar = MEK_MODULLERI.some((m) => izinVar(user, m.izin));
  const imalatVar = izinVar(user, 'mek_imalat_view');
  const hizliEylemVar = izinliHizliEylemler(user).length > 0;
  const mekAktif = location.pathname.startsWith('/mek/') && location.pathname !== '/mek/imalat';
  const altSekme = (aktif) => `relative flex flex-col items-center justify-center flex-1 h-full min-w-0 gap-0.5 transition-colors ${aktif ? 'text-blue-700' : 'text-gray-500 active:text-gray-800'}`;
  const altSimge = (aktif) => `flex items-center justify-center h-7 w-12 rounded-full ${aktif ? 'bg-blue-100' : ''}`;
  const altEtiket = (aktif) => `text-ikincil leading-none truncate max-w-full ${aktif ? 'font-semibold' : 'font-medium'}`;

  // Bildirim listesi (masaüstü ve mobil açılır menüde aynı içerik)
  const bildirimIcerigi = (
    <>
                <div className="px-3 py-2 border-b border-gray-100 flex items-center justify-between">
                  <p className="font-semibold text-gray-800">Bildirimler</p>
                  {unreadCount > 0 && (
                    <button
                      onClick={handleMarkAllAsRead}
                      className="text-xs text-blue-600 hover:text-blue-800"
                    >
                      Tümünü Okundu İşaretle
                    </button>
                  )}
                </div>
                <div className="max-h-72 overflow-y-auto">
                  {notifications.length === 0 ? (
                    <div className="px-3 py-8 text-center text-gray-500">
                      <Bell className="h-8 w-8 mx-auto mb-2 text-gray-300" />
                      <p className="text-sm">Henüz bildirim yok</p>
                    </div>
                  ) : (
                    notifications.map((notif) => (
                      <div
                        key={notif.id}
                        onClick={() => handleViewNotification(notif)}
                        className={`px-3 py-3 hover:bg-gray-50 cursor-pointer border-b border-gray-50 ${
                          !notif.is_read ? 'bg-blue-50/50' : ''
                        }`}
                      >
                        <div className="flex items-start gap-3">
                          <div className="mt-0.5">
                            {getNotificationIcon(notif.type)}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2">
                              <p className={`text-sm ${!notif.is_read ? 'font-semibold' : 'font-medium'} text-gray-800 truncate`}>
                                {notif.title}
                              </p>
                              {!notif.is_read && (
                                <span className="w-2 h-2 bg-blue-500 rounded-full flex-shrink-0"></span>
                              )}
                            </div>
                            <p className="text-xs text-gray-600 truncate mt-0.5">{notif.message}</p>
                            <p className="text-xs text-gray-400 mt-1">{formatNotificationDate(notif.created_at)}</p>
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
    </>
  );

  return (
    <div className="min-h-screen flex" style={{ background: 'linear-gradient(135deg, #f0f4f8 0%, #e2e8f0 100%)' }}>

      {/* Desktop Sidebar */}
      <aside
        className={`hidden md:flex flex-col bg-white shadow-xl border-r border-gray-200 fixed left-0 top-[var(--cevrimdisi-yuk)] bottom-0 z-40 transition-all duration-300 ${sidebarOpen ? 'w-64' : 'w-20'
          }`}
      >
        {/* Logo Section - YouTube style: hamburger + logo + name (stable DOM structure) */}
        <div className="flex items-center gap-2 px-3 border-b border-gray-200 h-16">
          <button
            onClick={() => setSidebarOpen(!sidebarOpen)}
            className="p-2 rounded-full hover:bg-gray-100 transition-colors flex-shrink-0"
            aria-label={sidebarOpen ? 'Menüyü daralt' : 'Menüyü genişlet'}
            data-testid="sidebar-toggle-btn"
          >
            <Menu className="h-5 w-5 text-gray-700" />
          </button>
          <button
            onClick={() => navigate('/')}
            className={`flex items-center gap-2 min-w-0 hover:opacity-80 transition-opacity ${sidebarOpen ? 'flex-1' : 'hidden'}`}
            aria-label="Ana Sayfa"
            data-testid="sidebar-logo-btn"
          >
            {systemLogo ? (
              <img
                src={systemLogo}
                alt="Sistem Logosu"
                className="w-9 h-9 object-contain flex-shrink-0 rounded"
              />
            ) : (
              <img
                src={LOGO_URL}
                alt="Ekipmanİz Logo"
                className="w-9 h-9 object-contain flex-shrink-0"
                onError={(e) => {
                  e.target.onerror = null;
                  e.target.parentElement.innerHTML = '<div class="w-9 h-9 bg-gradient-to-br from-blue-700 to-blue-600 rounded-lg flex items-center justify-center shadow-md"><span class="text-white font-bold text-sm">EK</span></div>';
                }}
              />
            )}
            <span className="text-lg font-bold text-gray-800 truncate">Ekipmanİz</span>
          </button>
        </div>

        {/* Navigation Items */}
        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = isActive(item.path);
            const badgeCount = item.badgeKey === 'ziyaretciUnread' ? ziyaretciUnread : item.badgeKey === 'pendingUsers' ? pendingUsersCount : 0;
            return (
              <button
                key={item.path}
                onClick={() => navigate(item.path)}
                className={`w-full flex items-center gap-3 px-3 py-3 rounded-lg transition-all duration-200 ${active
                  ? 'bg-gradient-to-r from-blue-600 to-blue-700 text-white shadow-md'
                  : 'text-gray-700 hover:bg-gray-100'
                  } ${!sidebarOpen ? 'justify-center' : ''}`}
                title={!sidebarOpen ? item.label : ''}
                data-testid={`nav-${item.label.toLowerCase()}`}
              >
                <div className="relative flex-shrink-0">
                  <Icon className={`h-5 w-5 ${active ? 'text-white' : 'text-gray-500'}`} />
                  {badgeCount > 0 && (
                    <span
                      className="absolute -top-1.5 -right-1.5 min-w-[16px] h-4 px-1 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center shadow"
                      data-testid={`nav-badge-${item.path.replace(/\//g, '-')}`}
                    >
                      {badgeCount > 99 ? '99+' : badgeCount}
                    </span>
                  )}
                </div>
                {sidebarOpen && (
                  <span className={`font-medium flex-1 text-left ${active ? '' : ''}`}>{item.label}</span>
                )}
                {sidebarOpen && badgeCount > 0 && (
                  <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-red-500 text-white text-xs font-bold flex items-center justify-center">
                    {badgeCount > 99 ? '99+' : badgeCount}
                  </span>
                )}
              </button>
            );
          })}

          {/* Metraj Cetveli */}
          <button
            onClick={() => navigate('/metraj')}
            className={`w-full flex items-center gap-3 px-3 py-3 rounded-lg transition-all duration-200 ${
              location.pathname.startsWith('/metraj')
                ? 'bg-gradient-to-r from-emerald-600 to-teal-700 text-white shadow-md'
                : 'text-gray-700 hover:bg-gray-100'
            } ${!sidebarOpen ? 'justify-center' : ''}`}
            title={!sidebarOpen ? 'Metraj' : ''}
            data-testid="nav-metraj"
          >
            <Calculator className={`h-5 w-5 flex-shrink-0 ${
              location.pathname.startsWith('/metraj') ? 'text-white' : 'text-emerald-500'
            }`} />
            {sidebarOpen && (
              <span className="font-medium">Metraj</span>
            )}
          </button>

          {/* G-Draft - Doğalgaz Röleve */}
          <button
            onClick={() => navigate('/gdraft')}
            className={`w-full flex items-center gap-3 px-3 py-3 rounded-lg transition-all duration-200 ${
              location.pathname === '/gdraft'
                ? 'bg-gradient-to-r from-sky-600 to-blue-700 text-white shadow-md'
                : 'text-gray-700 hover:bg-gray-100'
            } ${!sidebarOpen ? 'justify-center' : ''}`}
            title={!sidebarOpen ? 'G-Draft' : ''}
            data-testid="nav-gdraft"
          >
            <Pencil className={`h-5 w-5 flex-shrink-0 ${
              location.pathname === '/gdraft' ? 'text-white' : 'text-sky-500'
            }`} />
            {sidebarOpen && (
              <span className="font-medium">G-Draft Röleve</span>
            )}
          </button>

          {/* Duyurular */}
          <button
            onClick={() => navigate('/duyurular')}
            className={`w-full flex items-center gap-3 px-3 py-3 rounded-lg transition-all duration-200 ${
              location.pathname === '/duyurular'
                ? 'bg-gradient-to-r from-orange-500 to-amber-600 text-white shadow-md'
                : 'text-gray-700 hover:bg-gray-100'
            } ${!sidebarOpen ? 'justify-center' : ''}`}
            title={!sidebarOpen ? 'Duyurular' : ''}
            data-testid="nav-duyurular"
          >
            <Megaphone className={`h-5 w-5 flex-shrink-0 ${
              location.pathname === '/duyurular' ? 'text-white' : 'text-orange-500'
            }`} />
            {sidebarOpen && (
              <span className="font-medium">Duyurular</span>
            )}
          </button>

          {/* Ekstralar Dropdown - Only for admin */}
          {user.role === 'admin' && (
          <div className="pt-2 border-t border-gray-200 mt-2">
            <button
              onClick={() => setCekilisOpen(!cekilisOpen)}
              className={`w-full flex items-center gap-3 px-3 py-3 rounded-lg transition-all duration-200 ${
                location.pathname.startsWith('/cekilis') || location.pathname === '/kelime-havuzu' || location.pathname === '/zeka-oyunu' || location.pathname === '/bir-islem' || location.pathname === '/ekstralar/paylasim'
                  ? 'bg-gradient-to-r from-purple-600 to-purple-700 text-white shadow-md'
                  : 'text-gray-700 hover:bg-gray-100'
              } ${!sidebarOpen ? 'justify-center' : ''}`}
              title={!sidebarOpen ? 'Ekstralar' : ''}
              data-testid="nav-cekilis"
            >
              <Trophy className={`h-5 w-5 flex-shrink-0 ${
                location.pathname.startsWith('/cekilis') || location.pathname === '/kelime-havuzu' || location.pathname === '/zeka-oyunu' || location.pathname === '/bir-islem' || location.pathname === '/ekstralar/paylasim'
                  ? 'text-white' : 'text-purple-500'
              }`} />
              {sidebarOpen && (
                <>
                  <span className="font-medium flex-1 text-left">{t('nav.raffle')}</span>
                  <ChevronDown className={`h-4 w-4 transition-transform ${cekilisOpen ? 'rotate-180' : ''}`} />
                </>
              )}
            </button>

            {/* Submenu */}
            {sidebarOpen && cekilisOpen && (
              <div className="ml-4 mt-1 space-y-1">
                <button
                  onClick={() => navigate('/cekilis')}
                  className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg transition-all duration-200 ${
                    location.pathname === '/cekilis'
                      ? 'bg-purple-100 text-purple-700'
                      : 'text-gray-600 hover:bg-gray-100'
                  }`}
                  data-testid="nav-cekilis-havuzu"
                >
                  <Trophy className="h-4 w-4 flex-shrink-0" />
                  <span className="text-sm">{t('nav.rafflePool')}</span>
                </button>
                <button
                  onClick={() => navigate('/kelime-havuzu')}
                  className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg transition-all duration-200 ${
                    location.pathname === '/kelime-havuzu'
                      ? 'bg-purple-100 text-purple-700'
                      : 'text-gray-600 hover:bg-gray-100'
                  }`}
                  data-testid="nav-kelime-havuzu"
                >
                  <BookOpen className="h-4 w-4 flex-shrink-0" />
                  <span className="text-sm">{t('nav.vocabularyPool')}</span>
                </button>
                <button
                  onClick={() => navigate('/zeka-oyunu')}
                  className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg transition-all duration-200 ${
                    location.pathname === '/zeka-oyunu'
                      ? 'bg-purple-100 text-purple-700'
                      : 'text-gray-600 hover:bg-gray-100'
                  }`}
                  data-testid="nav-zeka-oyunu"
                >
                  <Brain className="h-4 w-4 flex-shrink-0" />
                  <span className="text-sm">{t('nav.mindGames')}</span>
                </button>
                <button
                  onClick={() => navigate('/bir-islem')}
                  className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg transition-all duration-200 ${
                    location.pathname === '/bir-islem'
                      ? 'bg-purple-100 text-purple-700'
                      : 'text-gray-600 hover:bg-gray-100'
                  }`}
                  data-testid="nav-bir-islem"
                >
                  <Calculator className="h-4 w-4 flex-shrink-0" />
                  <span className="text-sm">Bir İşlem</span>
                </button>
                <button
                  onClick={() => navigate('/ekstralar/paylasim')}
                  className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg transition-all duration-200 ${
                    location.pathname === '/ekstralar/paylasim'
                      ? 'bg-purple-100 text-purple-700'
                      : 'text-gray-600 hover:bg-gray-100'
                  }`}
                  data-testid="nav-ekstra-paylasim"
                >
                  <Share2 className="h-4 w-4 flex-shrink-0" />
                  <span className="text-sm">Paylaşım ve giriş ekranı</span>
                </button>
              </div>
            )}
          </div>
          )}

          {/* G-Draft - Doğalgaz Röleve */ /* (Kombinasyonlar removed) */}
        </nav>

        {/* Settings Button */}
        <div className="px-3 pb-1">
          <button
            onClick={() => navigate('/ayarlar')}
            className={`w-full flex items-center gap-3 px-3 py-3 rounded-lg transition-all duration-200 ${isActive('/ayarlar')
              ? 'bg-gradient-to-r from-blue-600 to-blue-700 text-white shadow-md'
              : 'text-gray-700 hover:bg-gray-100'
              } ${!sidebarOpen ? 'justify-center' : ''}`}
            title={!sidebarOpen ? t('nav.settings') : ''}
            data-testid="nav-ayarlar"
          >
            <Settings className={`h-5 w-5 flex-shrink-0 ${isActive('/ayarlar') ? 'text-white' : 'text-gray-500'}`} />
            {sidebarOpen && <span className="font-medium">{t('nav.settings')}</span>}
          </button>
        </div>

        {/* Language Selector */}
        <div className="px-3 pb-1">
          {sidebarOpen ? (
            <div className="flex items-center justify-center">
              <LanguageSelector variant="default" />
            </div>
          ) : (
            <div className="flex justify-center">
              <LanguageSelector variant="minimal" />
            </div>
          )}
        </div>

        {/* User Section */}
        <div className="border-t border-gray-200 p-3">
          {sidebarOpen ? (
            <div className="flex items-center gap-3 p-3 bg-gray-50 rounded-lg mb-3">
              <div className="w-10 h-10 bg-gradient-to-br from-blue-600 to-blue-500 rounded-full flex items-center justify-center flex-shrink-0">
                <User className="h-5 w-5 text-white" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-gray-800 truncate">{user.username || user.email?.split('@')[0]}</p>
                <p className="text-xs text-gray-500">
                  {user.role === 'admin' ? t('auth.manager') : (user.rol_adi || (user.role === 'inspector' ? 'Inspector' : 'Viewer'))}
                </p>
              </div>
            </div>
          ) : (
            <div className="flex justify-center mb-3">
              <div className="w-10 h-10 bg-gradient-to-br from-blue-600 to-blue-500 rounded-full flex items-center justify-center" title={user.username || user.email}>
                <User className="h-5 w-5 text-white" />
              </div>
            </div>
          )}

          <button
            onClick={handleLogout}
            className={`w-full flex items-center gap-3 px-3 py-3 rounded-lg text-red-600 hover:bg-red-50 transition-colors ${!sidebarOpen ? 'justify-center' : ''}`}
            title={!sidebarOpen ? t('auth.logout') : ''}
            data-testid="logout-button"
          >
            <LogOut className="h-5 w-5 flex-shrink-0" />
            {sidebarOpen && <span className="font-medium">{t('auth.logout')}</span>}
          </button>
        </div>
      </aside>

      {/* Mobile Header */}
      <header className="md:hidden bg-white shadow-md border-b border-gray-200 fixed top-[var(--cevrimdisi-yuk)] left-0 right-0 z-50 pt-safe-ust">
        <div className="flex items-center h-14 pl-2 pr-1 gap-1">
          <button
            type="button"
            className="flex items-center justify-center shrink-0 w-12 h-12 rounded-lg active:bg-gray-100"
            onClick={() => navigate(panoErisimi(user) ? '/' : '/raporlar')}
            aria-label="Ekipmanİz ana sayfa"
            data-testid="mobile-header-logo"
          >
            {systemLogo ? (
              <img
                src={systemLogo}
                alt="Sistem Logosu"
                className="w-8 h-8 object-contain rounded"
              />
            ) : (
              <img
                src={LOGO_URL}
                alt="Ekipmanİz Logo"
                className="w-8 h-8 object-contain"
                onError={(e) => {
                  e.target.onerror = null;
                  e.target.parentElement.innerHTML = '<div class="w-8 h-8 bg-gradient-to-br from-blue-700 to-blue-600 rounded-lg flex items-center justify-center"><span class="text-white font-bold text-ikincil">EK</span></div>';
                }}
              />
            )}
          </button>

          <div className="flex-1 min-w-0 flex justify-center">
            <ProjeSecici />
          </div>

          <DropdownMenu open={mobilBildirimAcik} onOpenChange={setMobilBildirimAcik}>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="relative shrink-0 flex items-center justify-center w-12 h-12 rounded-lg active:bg-gray-100"
                aria-label={unreadCount > 0 ? `Bildirimler (${unreadCount} okunmamış)` : 'Bildirimler'}
                data-testid="mobile-header-bildirim"
              >
                <Bell className="h-6 w-6 text-gray-700" />
                {unreadCount > 0 && (
                  <span className="absolute top-1.5 right-1.5 min-w-[18px] h-[18px] bg-red-500 text-white text-ikincil font-bold rounded-full flex items-center justify-center px-1">
                    {unreadCount > 99 ? '99+' : unreadCount}
                  </span>
                )}
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" sideOffset={6} className="w-[calc(100vw-16px)] max-w-sm overflow-hidden">
              {bildirimIcerigi}
            </DropdownMenuContent>
          </DropdownMenu>

          <button
            type="button"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="shrink-0 flex items-center justify-center w-12 h-12 rounded-lg active:bg-gray-100"
            aria-label={mobileMenuOpen ? 'Menüyü kapat' : 'Menüyü aç'}
            aria-expanded={mobileMenuOpen}
            data-testid="mobile-header-menu"
          >
            {mobileMenuOpen ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
          </button>
        </div>

        {/* Mobil yan menü: üst çubuğun altından ekranın dibine kadar, kendi içinde kayar */}
        {mobileMenuOpen && (
          <div className="fixed left-0 right-0 bottom-0 top-[calc(3.5rem+var(--safe-ust)+var(--cevrimdisi-yuk))] overflow-y-auto overscroll-contain bg-white border-t border-gray-100 shadow-lg pb-safe-alt" data-testid="mobile-menu-panel">
            <div className="px-3 py-3 space-y-1">
              {/* User Info */}
              <div className="flex items-center gap-3 px-3 py-2 mb-2 bg-gray-50 rounded-lg">
                <div className="w-10 h-10 bg-gradient-to-br from-blue-600 to-blue-500 rounded-full flex items-center justify-center">
                  <User className="h-5 w-5 text-white" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-gray-800 truncate">{user.username || user.email}</p>
                  <p className="text-xs text-gray-600">
                    {user.rol_adi || (user.role === 'admin' ? 'Platform Yöneticisi' : user.role === 'inspector' ? 'Müfettiş' : 'Görüntüleyici')}
                  </p>
                </div>
              </div>

              {/* Nav Items */}
              {navItems.map((item) => {
                const Icon = item.icon;
                const badgeCount = item.badgeKey === 'ziyaretciUnread' ? ziyaretciUnread : item.badgeKey === 'pendingUsers' ? pendingUsersCount : 0;
                return (
                  <Button
                    key={item.path}
                    variant={isActive(item.path) ? 'default' : 'ghost'}
                    onClick={() => {
                      navigate(item.path);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full justify-start h-12 ${isActive(item.path)
                      ? 'bg-gradient-to-r from-blue-700 to-blue-600 text-white'
                      : 'text-gray-700 hover:bg-gray-100'}`}
                  >
                    <Icon className="h-5 w-5 mr-3" />
                    <span className="flex-1 text-left">{item.label}</span>
                    {badgeCount > 0 && (
                      <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-red-500 text-white text-xs font-bold flex items-center justify-center">
                        {badgeCount > 99 ? '99+' : badgeCount}
                      </span>
                    )}
                  </Button>
                );
              })}

              {/* Ekstralar Section - Only for admin */}
              {user.role === 'admin' && (
              <div className="pt-2 border-t border-gray-200 mt-2">
                <p className="px-3 py-1 text-xs font-semibold text-purple-600 uppercase">Ekstralar</p>
                <Button
                  variant={location.pathname === '/cekilis' ? 'default' : 'ghost'}
                  onClick={() => {
                    navigate('/cekilis');
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full justify-start h-12 ${location.pathname === '/cekilis'
                    ? 'bg-gradient-to-r from-purple-600 to-purple-700 text-white'
                    : 'text-gray-700 hover:bg-gray-100'}`}
                >
                  <Trophy className="h-5 w-5 mr-3" />
                  Çekiliş Havuzu
                </Button>
                <Button
                  variant={location.pathname === '/kelime-havuzu' ? 'default' : 'ghost'}
                  onClick={() => {
                    navigate('/kelime-havuzu');
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full justify-start h-12 ${location.pathname === '/kelime-havuzu'
                    ? 'bg-gradient-to-r from-purple-600 to-purple-700 text-white'
                    : 'text-gray-700 hover:bg-gray-100'}`}
                >
                  <BookOpen className="h-5 w-5 mr-3" />
                  İngilizce Kelime Havuzu
                </Button>
                <Button
                  variant={location.pathname === '/zeka-oyunu' ? 'default' : 'ghost'}
                  onClick={() => {
                    navigate('/zeka-oyunu');
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full justify-start h-12 ${location.pathname === '/zeka-oyunu'
                    ? 'bg-gradient-to-r from-purple-600 to-purple-700 text-white'
                    : 'text-gray-700 hover:bg-gray-100'}`}
                >
                  <Brain className="h-5 w-5 mr-3" />
                  Zeka Oyunları
                </Button>
                <Button
                  variant={location.pathname === '/bir-islem' ? 'default' : 'ghost'}
                  onClick={() => {
                    navigate('/bir-islem');
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full justify-start h-12 ${location.pathname === '/bir-islem'
                    ? 'bg-gradient-to-r from-purple-600 to-purple-700 text-white'
                    : 'text-gray-700 hover:bg-gray-100'}`}
                >
                  <Calculator className="h-5 w-5 mr-3" />
                  Bir İşlem
                </Button>
                <Button
                  variant={location.pathname === '/ekstralar/paylasim' ? 'default' : 'ghost'}
                  onClick={() => {
                    navigate('/ekstralar/paylasim');
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full justify-start h-12 ${location.pathname === '/ekstralar/paylasim'
                    ? 'bg-gradient-to-r from-purple-600 to-purple-700 text-white'
                    : 'text-gray-700 hover:bg-gray-100'}`}
                >
                  <Share2 className="h-5 w-5 mr-3" />
                  Paylaşım ve giriş ekranı
                </Button>
              </div>
              )}

              {/* Metraj Cetveli */}
              <Button
                variant={location.pathname.startsWith('/metraj') ? 'default' : 'ghost'}
                onClick={() => {
                  navigate('/metraj');
                  setMobileMenuOpen(false);
                }}
                className={`w-full justify-start h-12 ${location.pathname.startsWith('/metraj')
                  ? 'bg-gradient-to-r from-emerald-600 to-teal-700 text-white'
                  : 'text-gray-700 hover:bg-gray-100'}`}
              >
                <Calculator className="h-5 w-5 mr-3" />
                Metraj
              </Button>

              {/* G-Draft */}
              <Button
                variant={location.pathname === '/gdraft' ? 'default' : 'ghost'}
                onClick={() => {
                  navigate('/gdraft');
                  setMobileMenuOpen(false);
                }}
                className={`w-full justify-start h-12 ${location.pathname === '/gdraft'
                  ? 'bg-gradient-to-r from-sky-600 to-blue-700 text-white'
                  : 'text-gray-700 hover:bg-gray-100'}`}
              >
                <Pencil className="h-5 w-5 mr-3" />
                G-Draft Röleve
              </Button>

              {/* Duyurular */}
              <Button
                variant={location.pathname === '/duyurular' ? 'default' : 'ghost'}
                onClick={() => {
                  navigate('/duyurular');
                  setMobileMenuOpen(false);
                }}
                className={`w-full justify-start h-12 ${location.pathname === '/duyurular'
                  ? 'bg-gradient-to-r from-orange-500 to-amber-600 text-white'
                  : 'text-gray-700 hover:bg-gray-100'}`}
                data-testid="mobile-nav-duyurular"
              >
                <Megaphone className="h-5 w-5 mr-3" />
                Duyurular
              </Button>

              {/* Settings Button */}
              <Button
                variant={isActive('/ayarlar') ? 'default' : 'ghost'}
                onClick={() => {
                  navigate('/ayarlar');
                  setMobileMenuOpen(false);
                }}
                className={`w-full justify-start h-12 ${isActive('/ayarlar')
                  ? 'bg-gradient-to-r from-blue-700 to-blue-600 text-white'
                  : 'text-gray-700 hover:bg-gray-100'}`}
              >
                <Settings className="h-5 w-5 mr-3" />
                Ayarlar
              </Button>

              <Button
                variant="outline"
                onClick={handleLogout}
                className="w-full justify-start h-12 mt-2 border-red-600 text-red-700 hover:bg-red-50"
              >
                <LogOut className="h-5 w-5 mr-3" />
                Çıkış Yap
              </Button>
            </div>
          </div>
        )}
      </header>

      {/* Main Content */}
      <main className={`flex-1 min-w-0 transition-all duration-300 main-mobile-bottom-safe ${sidebarOpen ? 'md:ml-64' : 'md:ml-20'} mt-[calc(3.5rem+var(--safe-ust))] md:mt-0`}>
        
        {/* Desktop Sticky Header */}
        <header className={`hidden md:flex sticky top-[var(--cevrimdisi-yuk)] z-30 bg-white/95 backdrop-blur-sm border-b border-gray-200 shadow-sm h-14 items-center justify-between px-6`}>
          {/* Left side - Date and Time */}
          <div className="flex items-center gap-3 text-gray-600">
            <Calendar className="h-4 w-4 text-blue-600" />
            <span className="text-sm font-medium">{formatDate(currentTime)}</span>
          </div>

          {/* Right side - Notifications, Feedback, Admin Panel, User */}
          <div className="flex items-center gap-4">
            {/* Feedback Button - For non-admin users */}
            {user.role !== 'admin' && (
              <button
                onClick={() => setShowFeedbackModal(true)}
                className="flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-gray-100 transition-colors text-gray-600"
                title="Geri Bildirim Gönder"
              >
                <MessageSquare className="h-4 w-4" />
                <span className="text-sm font-medium hidden lg:inline">Geri Bildirim</span>
              </button>
            )}

            {/* Notifications Dropdown */}
            <DropdownMenu open={notificationsOpen} onOpenChange={setNotificationsOpen}>
              <DropdownMenuTrigger asChild>
                <button 
                  className="relative p-2 rounded-lg hover:bg-gray-100 transition-colors"
                  title="Bildirimler"
                >
                  <Bell className="h-5 w-5 text-gray-600" />
                  {unreadCount > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] bg-red-500 text-white text-xs font-bold rounded-full flex items-center justify-center px-1">
                      {unreadCount > 99 ? '99+' : unreadCount}
                    </span>
                  )}
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-80 max-h-96 overflow-hidden">
                {bildirimIcerigi}
              </DropdownMenuContent>
            </DropdownMenu>

            {/* Admin Panel Link - Only for admin */}
            {user.role === 'admin' && (
              <button
                onClick={() => navigate('/admin')}
                className={`flex items-center gap-2 px-3 py-2 rounded-lg transition-colors ${
                  location.pathname === '/admin' 
                    ? 'bg-blue-100 text-blue-700' 
                    : 'hover:bg-gray-100 text-gray-600'
                }`}
                title="Yönetim Paneli"
              >
                <Shield className="h-4 w-4" />
                <span className="text-sm font-medium">Yönetim Paneli</span>
              </button>
            )}

            {/* User Dropdown */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-gray-100 transition-colors">
                  <div className="w-8 h-8 bg-gradient-to-br from-blue-600 to-blue-500 rounded-full flex items-center justify-center">
                    <User className="h-4 w-4 text-white" />
                  </div>
                  <span className="text-sm font-medium text-gray-700">{user.username || user.email?.split('@')[0]}</span>
                  <ChevronDown className="h-4 w-4 text-gray-500" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <div className="px-3 py-2 border-b border-gray-100">
                  <p className="text-sm font-medium text-gray-800">{user.username || user.email?.split('@')[0]}</p>
                  <p className="text-xs text-gray-500">{user.email}</p>
                  <p className="text-xs text-blue-600 font-medium mt-1">
                    {user.rol_adi || (user.role === 'admin' ? 'Platform Yöneticisi' : user.role === 'inspector' ? 'Müfettiş' : 'Görüntüleyici')}
                  </p>
                </div>
                <DropdownMenuItem 
                  className="cursor-pointer"
                  onClick={() => navigate('/ayarlar')}
                >
                  <UserCircle className="h-4 w-4 mr-2" />
                  Profil Ayarları
                </DropdownMenuItem>
                <DropdownMenuItem 
                  className="cursor-pointer"
                  onClick={() => navigate('/ayarlar')}
                >
                  <Settings className="h-4 w-4 mr-2" />
                  Hesap Bilgileri
                </DropdownMenuItem>
                {user.role !== 'admin' && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem 
                      className="cursor-pointer"
                      onClick={() => setShowFeedbackModal(true)}
                    >
                      <MessageSquare className="h-4 w-4 mr-2" />
                      Geri Bildirim Gönder
                    </DropdownMenuItem>
                  </>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem 
                  className="cursor-pointer text-red-600 focus:text-red-600 focus:bg-red-50"
                  onClick={handleLogout}
                >
                  <LogOut className="h-4 w-4 mr-2" />
                  Çıkış Yap
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 md:py-6 min-w-0">
          {children}
        </div>

        {/* Footer */}
        <footer className="hidden md:block bg-white border-t border-gray-200 mt-auto">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4">
            <p className="text-center text-sm text-gray-600">
              © 2025 Ekipmanİz - Ekipmanın Dijital İzi. Tüm hakları saklıdır.
            </p>
          </div>
        </footer>
      </main>

      {/* Mobil alt menü: Ana Sayfa | Mekanik | + | İmalat | Profil — gezinme çubuğunun üstünde */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 bg-white border-t border-gray-200 shadow-lg z-50 alt-menu-guvenli" aria-label="Alt menü" data-testid="mobile-bottom-nav">
        <div className="flex justify-around items-stretch h-16 px-1 relative">
          {/* 1. Ana Sayfa (pano yetkisi yoksa Ekipmanlar) */}
          {panoVar ? (
            <button type="button" onClick={() => navigate('/')} className={altSekme(isActive('/'))} aria-current={isActive('/') ? 'page' : undefined} data-testid="mobile-nav-home">
              <span className={altSimge(isActive('/'))}><LayoutDashboard className="h-6 w-6" /></span>
              <span className={altEtiket(isActive('/'))}>Ana Sayfa</span>
            </button>
          ) : (
            <button type="button" onClick={() => navigate('/raporlar')} className={altSekme(isActive('/raporlar'))} aria-current={isActive('/raporlar') ? 'page' : undefined} data-testid="mobile-nav-raporlar">
              <span className={altSimge(isActive('/raporlar'))}><FileText className="h-6 w-6" /></span>
              <span className={altEtiket(isActive('/raporlar'))}>Ekipmanlar</span>
            </button>
          )}

          {/* 2. Mekanik — tüm Mek. modülleri alttan açılan listede */}
          {mekModulVar ? (
            <button type="button" onClick={() => setMekListesiAcik(true)} className={altSekme(mekAktif)} aria-current={mekAktif ? 'page' : undefined} aria-haspopup="dialog" data-testid="mobile-nav-mekanik">
              <span className={altSimge(mekAktif)}><Layers className="h-6 w-6" /></span>
              <span className={altEtiket(mekAktif)}>Mekanik</span>
            </button>
          ) : <div className="flex-1" />}

          {/* 3. Ortadaki + — hızlı eylem menüsü */}
          {hizliEylemVar ? (
            <div className="flex-1 flex items-center justify-center relative">
              <button
                type="button"
                onClick={() => setEylemMenusuAcik(true)}
                className="absolute -top-6 w-14 h-14 bg-gradient-to-br from-blue-600 to-blue-700 rounded-full shadow-lg flex items-center justify-center text-white active:scale-95 transition-all border-4 border-white"
                style={{ boxShadow: '0 4px 15px rgba(37, 99, 235, 0.4)' }}
                data-testid="mobile-nav-new-rapor"
                aria-label="Hızlı eylem"
                aria-haspopup="dialog"
              >
                <Plus className="h-7 w-7" />
              </button>
            </div>
          ) : <div className="flex-1" />}

          {/* 4. İmalat */}
          {imalatVar ? (
            <button type="button" onClick={() => navigate('/mek/imalat')} className={altSekme(isActive('/mek/imalat'))} aria-current={isActive('/mek/imalat') ? 'page' : undefined} data-testid="mobile-nav-mek-imalat">
              <span className={altSimge(isActive('/mek/imalat'))}><Factory className="h-6 w-6" /></span>
              <span className={altEtiket(isActive('/mek/imalat'))}>İmalat</span>
            </button>
          ) : <div className="flex-1" />}

          {/* 5. Profil - Açılır Menü */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" className={altSekme(isActive('/ayarlar'))} data-testid="mobile-nav-profil">
                <span className={altSimge(isActive('/ayarlar'))}><UserCircle className="h-6 w-6" /></span>
                <span className={altEtiket(isActive('/ayarlar'))}>Profil</span>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent side="top" align="end" sideOffset={8} className="w-56 mb-2">
              <div className="px-3 py-2 border-b border-gray-100">
                <p className="text-sm font-medium text-gray-800">{user.username || user.email?.split('@')[0]}</p>
                <p className="text-xs text-gray-500">{user.email}</p>
                <p className="text-xs text-blue-600 font-medium mt-1">
                  {user.rol_adi || (user.role === 'admin' ? 'Platform Yöneticisi' : user.role === 'inspector' ? 'Müfettiş' : 'Görüntüleyici')}
                </p>
              </div>
              <DropdownMenuItem className="cursor-pointer" onClick={() => navigate('/ayarlar')} data-testid="mobile-nav-profil-item">
                <UserCircle className="h-4 w-4 mr-2" />
                Profil
              </DropdownMenuItem>
              <DropdownMenuItem className="cursor-pointer" onClick={() => navigate('/ayarlar')} data-testid="mobile-nav-ayarlar-item">
                <Settings className="h-4 w-4 mr-2" />
                Ayarlar
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                className="cursor-pointer text-red-600 focus:text-red-600 focus:bg-red-50"
                onClick={handleLogout}
                data-testid="mobile-nav-cikis-item"
              >
                <LogOut className="h-4 w-4 mr-2" />
                Çıkış
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </nav>

      <HizliEylemMenusu acik={eylemMenusuAcik} kapat={() => setEylemMenusuAcik(false)} />
      <MekModulListesi acik={mekListesiAcik} kapat={() => setMekListesiAcik(false)} />

      {/* Feedback Modal */}
      <Dialog open={cikisUyarisi !== null} onOpenChange={(acik) => { if (!acik) setCikisUyarisi(null); }}>
        <DialogContent className="sm:max-w-md" data-testid="cikis-uyarisi">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertCircle className="h-5 w-5 text-amber-600" />
              Gönderilmemiş kayıtlar
            </DialogTitle>
            <DialogDescription>
              Senkronize edilmemiş {cikisUyarisi} kaydınız var. İnternete bağlanıp gönderin ya da yine de çıkıp silin.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-2">
            {/* Mobilde ters sıra: üstte Şimdi gönder, en altta Sil */}
            <Button
              variant="destructive"
              onClick={() => cikisYap({ kuyruguSil: true })}
              disabled={cikisGonderiliyor}
              data-testid="cikis-sil"
            >
              <Trash2 className="h-4 w-4 mr-2" />
              Yine de çık ve sil
            </Button>
            <Button variant="outline" onClick={() => setCikisUyarisi(null)} disabled={cikisGonderiliyor}>
              Vazgeç
            </Button>
            <Button onClick={cikisOncesiGonder} disabled={cikisGonderiliyor} data-testid="cikis-gonder">
              {cikisGonderiliyor ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Send className="h-4 w-4 mr-2" />}
              Şimdi gönder
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={showFeedbackModal} onOpenChange={setShowFeedbackModal}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <MessageSquare className="h-5 w-5 text-blue-600" />
              Geri Bildirim Gönder
            </DialogTitle>
            <DialogDescription>
              Görüşlerinizi, önerilerinizi veya karşılaştığınız sorunları yöneticilere iletebilirsiniz.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="feedback-message">Mesajınız</Label>
              <Textarea
                id="feedback-message"
                placeholder="Geri bildiriminizi buraya yazın..."
                value={feedbackMessage}
                onChange={(e) => setFeedbackMessage(e.target.value)}
                rows={5}
                className="resize-none"
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setShowFeedbackModal(false);
                setFeedbackMessage('');
              }}
              disabled={sendingFeedback}
            >
              İptal
            </Button>
            <Button
              onClick={handleSendFeedback}
              disabled={sendingFeedback || !feedbackMessage.trim()}
              className="bg-blue-600 hover:bg-blue-700"
            >
              {sendingFeedback ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Gönderiliyor...
                </>
              ) : (
                <>
                  <Send className="h-4 w-4 mr-2" />
                  Gönder
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Notification Detail Modal */}
      <Dialog open={showNotificationDetail} onOpenChange={setShowNotificationDetail}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              {selectedNotification && getNotificationIcon(selectedNotification.type)}
              {selectedNotification?.title}
            </DialogTitle>
          </DialogHeader>
          {selectedNotification && (
            <div className="space-y-4 py-4">
              <div className="bg-gray-50 rounded-lg p-4">
                <p className="text-gray-800 whitespace-pre-wrap">{selectedNotification.message}</p>
              </div>
              <div className="flex items-center justify-between text-sm text-gray-500">
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <User className="h-4 w-4 flex-shrink-0" />
                  {selectedNotification.type === 'visitor_message' && (selectedNotification.sender_username || selectedNotification.meta?.email) ? (
                    <span className="truncate" data-testid="notif-sender-visitor">
                      Gönderen: <strong>{selectedNotification.sender_username || 'Ziyaretçi'}</strong>
                      {(selectedNotification.sender_email || selectedNotification.meta?.email) && (
                        <>
                          {' '}
                          (
                          <a
                            href={`mailto:${selectedNotification.sender_email || selectedNotification.meta?.email}`}
                            className="text-teal-700 hover:underline"
                          >
                            {selectedNotification.sender_email || selectedNotification.meta?.email}
                          </a>
                          )
                        </>
                      )}
                    </span>
                  ) : (
                    <span>Gönderen: {selectedNotification.sender_username || 'Sistem'}</span>
                  )}
                </div>
                <span className="flex-shrink-0 ml-2">{formatNotificationDate(selectedNotification.created_at)}</span>
              </div>
              {selectedNotification.type === 'visitor_message' && selectedNotification.link && (
                <div>
                  <Button
                    size="sm"
                    onClick={() => {
                      setShowNotificationDetail(false);
                      setNotificationsOpen(false);
                      navigate(selectedNotification.link);
                    }}
                    className="bg-teal-600 hover:bg-teal-700"
                    data-testid="notif-open-message-btn"
                  >
                    <Mail className="h-4 w-4 mr-2" />
                    Mesajları Aç
                  </Button>
                </div>
              )}
              <div className="flex items-center gap-2">
                {selectedNotification.is_read ? (
                  <span className="flex items-center gap-1 text-green-600 text-sm">
                    <CheckCheck className="h-4 w-4" />
                    Okundu
                  </span>
                ) : (
                  <span className="flex items-center gap-1 text-blue-600 text-sm">
                    <Check className="h-4 w-4" />
                    Yeni
                  </span>
                )}
              </div>
            </div>
          )}
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => handleDeleteNotification(selectedNotification?.id)}
              className="text-red-600 hover:text-red-700 hover:bg-red-50"
            >
              <Trash2 className="h-4 w-4 mr-2" />
              Sil
            </Button>
            <Button
              onClick={() => setShowNotificationDetail(false)}
            >
              Kapat
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default Layout;
