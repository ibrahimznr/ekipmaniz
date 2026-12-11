import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import YasalBaglantilar from '@/components/yasal/YasalBaglantilar';
import { useTranslation } from 'react-i18next';
import axios from 'axios';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent } from '@/components/ui/card';
import { toast } from 'sonner';
import { Megaphone, User, Calendar, LogIn, Loader2 } from 'lucide-react';
import LanguageSelector from '@/components/LanguageSelector';
import VisitorContactForm from '@/components/VisitorContactForm';
import GirisEkstralari from '@/components/GirisEkstralari';
import LinkPreview from '@/components/LinkPreview';
import SocialLinksBar from '@/components/SocialLinksBar';

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const API = `${BACKEND_URL}/api`;
const LOGO_URL = '/ekipmaniz-logo.jpeg';

const TEAL = '#0e7490';

const formatDate = (dateStr) => {
  if (!dateStr) return '';
  return new Date(dateStr).toLocaleDateString('tr-TR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
};

const Login = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [latestDuyuru, setLatestDuyuru] = useState(null);
  const [duyuruLoading, setDuyuruLoading] = useState(true);
  const [duyuruExpanded, setDuyuruExpanded] = useState(false);

  useEffect(() => {
    const fetchLatest = async () => {
      try {
        const response = await axios.get(`${API}/duyurular/latest`);
        setLatestDuyuru(response.data || null);
      } catch (error) {
        setLatestDuyuru(null);
      } finally {
        setDuyuruLoading(false);
      }
    };
    fetchLatest();
  }, []);

  // 401 ile yönlendirildiysek (oturum süresi doldu) bilgilendir
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('oturum') === 'doldu') {
      toast.error('Oturum süresi doldu. Lütfen tekrar giriş yapın; gönderilmemiş kayıtlarınız korunuyor.', { id: 'oturum-doldu' });
    }
  }, []);

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoading(true);

    try {
      const response = await axios.post(`${API}/auth/login`, {
        email,
        password,
      });

      localStorage.setItem('token', response.data.access_token);
      localStorage.setItem('user', JSON.stringify(response.data.user));

      // Farklı kullanıcıysa öncekinin okuma/dosya/pafta önbelleğini sil (kuyruğu korunur, bu
      // kullanıcıya ne gösterilir ne gönderilir). Prefetch bundan sonra başlasın.
      try {
        const { girisSonrasiTemizlik } = await import('@/services/oturumTemizligi');
        await girisSonrasiTemizlik();
      } catch { /* noop */ }

      // Prefetch reference data for offline — fire-and-forget
      try { window.dispatchEvent(new CustomEvent('ekipmaniz:post-login')); } catch {}

      toast.success(t('auth.loginSuccess'));
      // KVKK: yeni yayımlanan zorunlu metin varsa önce onay ekranı
      // Periyodik kontrol yetkilisi: zorunlu bilgiler eksikse bilgi ekranı
      navigate(response.data.user?.yasal_bekleyen ? '/onaylar' : response.data.user?.yetkili_bekleyen ? '/yetkili-bilgileri' : '/');
    } catch (error) {
      toast.error(error.response?.data?.detail || t('auth.loginError'));
    } finally {
      setLoading(false);
    }
  };

  const LogoBlock = ({ className = '' }) => (
    <img
      src={LOGO_URL}
      alt="Ekipmanİz - Ekipmanın Dijital İzi"
      className={`object-contain ${className}`}
      onError={(e) => {
        e.target.style.display = 'none';
      }}
    />
  );

  return (
    <div className="min-h-screen flex flex-col bg-gradient-to-br from-slate-50 via-cyan-50/40 to-slate-100">
      {/* ===== Navbar / Header ===== */}
      <header className="w-full bg-white border-b border-slate-200 shadow-sm sticky top-0 z-40" data-testid="login-navbar">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-20 flex items-center justify-between gap-4">
          {/* Sol - Logo + Marka: küçülmez; dar masaüstünde (md–lg) yalnız logo, yazı lg ve üstünde */}
          <div className="flex items-center gap-3 shrink-0">
            <LogoBlock className="h-12 lg:h-14 w-auto shrink-0" />
            <div className="min-w-0 md:hidden lg:block">
              <h1 className="text-xl font-bold leading-tight" style={{ color: TEAL }}>
                Ekipmanİz
              </h1>
              <p className="text-xs text-slate-500 truncate">Ekipmanın Dijital İzi</p>
            </div>
          </div>

          {/* Sağ - Navbar Login Formu (desktop) */}
          <div className="hidden md:flex items-center gap-2 lg:gap-3 min-w-0">
            <form onSubmit={handleLogin} className="flex items-center gap-2 min-w-0">
              <Input
                type="email"
                placeholder={t('auth.email')}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                className="h-10 w-36 lg:w-48 xl:w-60 border-slate-300 focus:border-cyan-600 focus:ring-2 focus:ring-cyan-100"
                data-testid="email-input"
              />
              <Input
                type="password"
                placeholder={t('auth.password')}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                className="h-10 w-28 lg:w-36 xl:w-48 border-slate-300 focus:border-cyan-600 focus:ring-2 focus:ring-cyan-100"
                data-testid="password-input"
              />
              <Button
                type="submit"
                disabled={loading}
                className="h-10 px-3 lg:px-5 shrink-0 font-semibold text-white shadow-md"
                style={{ background: 'linear-gradient(135deg, #0e7490 0%, #06b6d4 100%)' }}
                data-testid="login-button"
              >
                {loading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <>
                    <LogIn className="h-4 w-4 mr-2" />
                    {t('auth.login')}
                  </>
                )}
              </Button>
            </form>
            <Button
              variant="outline"
              onClick={() => navigate('/register')}
              className="h-10 shrink-0 border-cyan-700 text-cyan-800 hover:bg-cyan-50"
              data-testid="register-link-button"
            >
              {t('auth.register')}
            </Button>
            <YasalBaglantilar className="pt-1" />
            <LanguageSelector variant="minimal" />
          </div>

          {/* Mobilde sadece dil seçici */}
          <div className="md:hidden">
            <LanguageSelector variant="minimal" />
          </div>
        </div>
      </header>

      {/* ===== Ana İçerik ===== */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-14">
        {/* Mobil Login Formu (navbar formu mobilde gizli) */}
        <Card className="md:hidden mb-8 shadow-lg border-0" data-testid="mobile-login-card">
          <CardContent className="pt-6">
            <h2 className="text-lg font-bold mb-4 flex items-center gap-2" style={{ color: TEAL }}>
              <LogIn className="h-5 w-5" />
              {t('auth.login')}
            </h2>
            <form onSubmit={handleLogin} className="space-y-3">
              <Input
                type="email"
                placeholder={t('auth.email')}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                className="h-11 border-slate-300"
                data-testid="email-input-mobile"
              />
              <Input
                type="password"
                placeholder={t('auth.password')}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                className="h-11 border-slate-300"
                data-testid="password-input-mobile"
              />
              <Button
                type="submit"
                disabled={loading}
                className="w-full h-11 font-semibold text-white"
                style={{ background: 'linear-gradient(135deg, #0e7490 0%, #06b6d4 100%)' }}
                data-testid="login-button-mobile"
              >
                {loading ? t('common.loading') : t('auth.login')}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => navigate('/register')}
                className="w-full h-11 border-cyan-700 text-cyan-800 hover:bg-cyan-50"
                data-testid="register-link-button-mobile"
              >
                {t('auth.register')}
              </Button>
              <YasalBaglantilar className="pt-1" />
            </form>
          </CardContent>
        </Card>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-10 lg:gap-16 items-center">
          {/* Sol - Logo / Slogan */}
          <div className="flex flex-col items-center text-center animate-fade-in" data-testid="login-hero">
            <LogoBlock className="w-full max-w-md lg:max-w-lg" />
            <p className="mt-4 text-base lg:text-lg text-slate-600 max-w-md">
              Ekipman periyodik kontrolleriniz, saha raporlarınız ve dijital rölöveleriniz tek platformda.
            </p>
          </div>

          {/* Sağ - Duyurular */}
          <div className="w-full" data-testid="login-duyuru-section">
            {duyuruLoading ? (
              <div className="flex items-center justify-center h-64">
                <Loader2 className="h-8 w-8 animate-spin text-cyan-700" />
              </div>
            ) : latestDuyuru ? (
              <div className="space-y-4">
                <h2 className="text-lg font-bold flex items-center gap-2" style={{ color: TEAL }}>
                  <span className="w-9 h-9 rounded-lg flex items-center justify-center" style={{ background: 'linear-gradient(135deg, #0e7490 0%, #06b6d4 100%)' }}>
                    <Megaphone className="h-5 w-5 text-white" />
                  </span>
                  Duyurular
                </h2>
                <Card
                  className="shadow-lg border-0 border-l-4 overflow-hidden"
                  style={{ borderLeft: `4px solid ${TEAL}` }}
                  data-testid="login-duyuru-card"
                >
                  <CardContent className="p-6 space-y-4">
                    <div>
                      <h3 className="text-xl font-bold text-slate-800" data-testid="login-duyuru-baslik">
                        {latestDuyuru.baslik}
                      </h3>
                      <div className="flex flex-wrap items-center gap-4 mt-2 text-xs text-slate-500">
                        <span className="flex items-center gap-1">
                          <User className="h-3.5 w-3.5" />
                          {latestDuyuru.created_by_username || 'Yönetim'}
                        </span>
                        <span className="flex items-center gap-1">
                          <Calendar className="h-3.5 w-3.5" />
                          {formatDate(latestDuyuru.created_at)}
                        </span>
                      </div>
                    </div>

                    {(() => {
                      const CHAR_LIMIT = 260;
                      const isLong = (latestDuyuru.metin || '').length > CHAR_LIMIT;
                      const shown = duyuruExpanded || !isLong
                        ? latestDuyuru.metin
                        : (latestDuyuru.metin || '').slice(0, CHAR_LIMIT).trimEnd() + '…';
                      return (
                        <div>
                          <p className="text-slate-700 whitespace-pre-wrap leading-relaxed" data-testid="login-duyuru-metin">
                            {shown}
                          </p>
                          {isLong && (
                            <button
                              type="button"
                              onClick={() => setDuyuruExpanded((v) => !v)}
                              className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-blue-600 hover:text-blue-700"
                              data-testid="login-duyuru-toggle"
                            >
                              {duyuruExpanded ? 'Daha Az Göster' : 'Devamını Oku'}
                              <span className={`transition-transform ${duyuruExpanded ? 'rotate-180' : ''}`}>▾</span>
                            </button>
                          )}
                        </div>
                      );
                    })()}

                    {latestDuyuru.link && (
                      <LinkPreview url={latestDuyuru.link} />
                    )}

                    {latestDuyuru.medya && latestDuyuru.medya.length > 0 && (
                      <img
                        src={latestDuyuru.medya[0]}
                        alt={latestDuyuru.baslik}
                        className="w-full max-h-72 object-cover rounded-lg border border-slate-200"
                        data-testid="login-duyuru-image"
                      />
                    )}
                  </CardContent>
                </Card>
              </div>
            ) : (
              // Duyuru yoksa logo göster
              <div className="flex items-center justify-center" data-testid="login-duyuru-fallback-logo">
                <LogoBlock className="w-full max-w-md opacity-90" />
              </div>
            )}
          </div>
        </div>
      </main>

      {/* ===== Visitor Contact Form ===== */}
      {/* ===== Giriş yapmadan kullanılabilen ekstralar (admin seçer) ===== */}
      <GirisEkstralari />

      <VisitorContactForm />

      {/* ===== Social Media Links ===== */}
      <SocialLinksBar />

      {/* ===== Footer ===== */}
      <footer className="w-full bg-white border-t border-slate-200 py-4">
        <p className="text-center text-sm text-slate-500">
          © 2025 Ekipmanİz - Ekipmanın Dijital İzi. Tüm hakları saklıdır.
        </p>
      </footer>
    </div>
  );
};

export default Login;
