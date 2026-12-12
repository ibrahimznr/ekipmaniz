import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { toast } from 'sonner';
import { UserPlus, ArrowLeft, Mail, CheckCircle, XCircle, FileText, ScrollText, RefreshCw, ShieldCheck } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import YasalHtml from '@/components/yasal/YasalHtml';
import YasalBaglantilar from '@/components/yasal/YasalBaglantilar';

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const API = `${BACKEND_URL}/api`;
const LOGO_URL = '/ekos-logo.png';

const Register = () => {
  const navigate = useNavigate();
  const [formData, setFormData] = useState({
    username: '',
    email: '',
    password: '',
    password_confirm: '',
    firma_adi: '',
    // New profile fields
    ad: '',
    soyad: '',
    sehir: '',
    dogum_tarihi: '',
    profil_resmi: '',
    telefon: '',
  });
  const [loading, setLoading] = useState(false);
  const [showVerificationDialog, setShowVerificationDialog] = useState(false);
  const [showPendingApprovalDialog, setShowPendingApprovalDialog] = useState(false);
  // KVKK: yayındaki yasal metinler, her biri için ayrı ve işaretsiz başlayan onay kutusu
  const [yasalMetinler, setYasalMetinler] = useState([]);
  const [yasalIsaret, setYasalIsaret] = useState({});
  const [acikMetin, setAcikMetin] = useState(null);
  const [verificationCode, setVerificationCode] = useState('');
  const [verifyingCode, setVerifyingCode] = useState(false);
  const [registeredEmail, setRegisteredEmail] = useState('');

  // ─── Matematik CAPTCHA (robot doğrulama) ───────────────────────────────
  // 4 işlemden birini rastgele seç (+, -, ×, ÷) ve her seferinde farklı sayılar üret.
  const generateCaptcha = () => {
    const ops = ['+', '-', '×', '÷'];
    const op = ops[Math.floor(Math.random() * ops.length)];
    let a, b, answer;
    if (op === '+') {
      a = Math.floor(Math.random() * 40) + 5;
      b = Math.floor(Math.random() * 40) + 5;
      answer = a + b;
    } else if (op === '-') {
      a = Math.floor(Math.random() * 40) + 20;
      b = Math.floor(Math.random() * (a - 5)) + 1;
      answer = a - b;
    } else if (op === '×') {
      a = Math.floor(Math.random() * 9) + 2;
      b = Math.floor(Math.random() * 9) + 2;
      answer = a * b;
    } else {
      // ÷ — sonuç tam sayı olsun
      answer = Math.floor(Math.random() * 9) + 2;
      b = Math.floor(Math.random() * 9) + 2;
      a = answer * b;
    }
    return { a, b, op, answer };
  };
  const [captcha, setCaptcha] = useState(() => generateCaptcha());
  const [captchaInput, setCaptchaInput] = useState('');
  const refreshCaptcha = () => {
    setCaptcha(generateCaptcha());
    setCaptchaInput('');
  };

  // Kayıt formunda gösterilecek yayındaki yasal metinler
  useEffect(() => {
    axios.get(`${API}/yasal/public/metinler`)
      .then((r) => setYasalMetinler((r.data || []).filter((m) => m.onay_tipi !== 'yok')))
      .catch(() => setYasalMetinler([]));
  }, []);
  const zorunluMu = (m) => m.onay_tipi === 'okundu' || m.zorunlu;
  const zorunlularTamam = yasalMetinler.every((m) => !zorunluMu(m) || yasalIsaret[m.id]);
  const metniAc = async (m) => {
    setAcikMetin({ ...m, icerik_html: null });
    try {
      const r = await axios.get(`${API}/yasal/public/${m.public_yol}`);
      setAcikMetin((a) => (a && a.id === m.id ? { ...m, ...r.data } : a));
    } catch {
      toast.error('Metin yüklenemedi');
    }
  };

  const handleChange = (field, value) => {
    setFormData({ ...formData, [field]: value });
  };

  const handleRegister = async (e) => {
    e.preventDefault();

    if (!zorunlularTamam) {
      toast.error('Devam etmek için zorunlu yasal metinleri onaylamalısınız');
      return;
    }

    // Robot doğrulama (matematik CAPTCHA)
    const userAnswer = parseInt(captchaInput, 10);
    if (isNaN(userAnswer) || userAnswer !== captcha.answer) {
      toast.error('Robot doğrulama başarısız. Lütfen işlem sonucunu doğru girin.');
      refreshCaptcha();
      return;
    }

    setLoading(true);

    try {
      const response = await axios.post(`${API}/auth/register`, {
        ...formData,
        role: 'viewer',
        onaylar: yasalMetinler
          .filter((m) => yasalIsaret[m.id])
          .map((m) => ({ surum_id: m.id, islem: m.onay_tipi === 'okundu' ? 'okundu' : 'onay' })),
      });

      setRegisteredEmail(formData.email);
      setShowPendingApprovalDialog(true);
    } catch (error) {
      const detail = error.response?.data?.detail || '';
      toast.error(detail || 'Kayıt başarısız');
      refreshCaptcha();
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyEmail = async () => {
    setVerifyingCode(true);
    try {
      await axios.post(`${API}/auth/verify-email`, {
        email: registeredEmail,
        code: verificationCode,
      });

      toast.success('Email doğrulandı! Giriş yapabilirsiniz.');
      setShowVerificationDialog(false);
      navigate('/login');
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Doğrulama başarısız');
    } finally {
      setVerifyingCode(false);
    }
  };

  const handleResendCode = async () => {
    try {
      await axios.post(`${API}/auth/resend-code`, { email: registeredEmail });
      toast.success('Doğrulama kodu yeniden gönderildi');
    } catch (error) {
      toast.error('Kod gönderilemedi');
    }
  };

  const handleSkipVerification = () => {
    setShowVerificationDialog(false);
    toast.info('Email doğrulamasını daha sonra yapabilirsiniz');
    navigate('/login');
  };

  return (
    <div className="min-h-screen flex" style={{ background: 'linear-gradient(135deg, #e8ecef 0%, #f0f4f8 50%, #e8ecef 100%)' }}>
      {/* Left Side - Logo Section (hidden on mobile) */}
      <div className="hidden lg:flex lg:w-1/2 items-center justify-center p-8" style={{ background: 'linear-gradient(135deg, #e8ecef 0%, #f0f4f8 100%)' }}>
        <div className="text-center">
          <img
            src={LOGO_URL}
            alt="Ekipmanİz Logo"
            className="w-full max-w-lg object-contain mx-auto"
            style={{ maxHeight: '70vh' }}
            onError={(e) => {
              e.target.style.display = 'none';
            }}
          />
        </div>
      </div>

      {/* Right Side - Register Form */}
      <div className="w-full lg:w-1/2 flex items-center justify-center p-4 sm:p-8 overflow-y-auto">
        <div className="w-full max-w-md">
          {/* Desktop Header - Ekipmanİz Title above form */}
          <div className="hidden lg:block text-center mb-6">
            <h1 className="text-3xl font-bold mb-2" style={{ fontFamily: 'IBM Plex Sans, sans-serif', color: '#1e40af' }}>
              Ekipmanİz
            </h1>
            <p className="text-base italic" style={{ color: '#3b82f6' }}>Yeni hesap oluştur</p>
          </div>

          {/* Mobile Logo (shown only on mobile) */}
          <div className="lg:hidden text-center mb-8 animate-fade-in">
            <div className="inline-flex items-center justify-center mb-4">
              <img
                src={LOGO_URL}
                alt="Ekipmanİz Logo"
                className="w-48 h-48 object-contain"
                onError={(e) => {
                  e.target.style.display = 'none';
                }}
              />
            </div>
            <h1 className="text-3xl font-bold mb-2" style={{ fontFamily: 'IBM Plex Sans, sans-serif', color: '#1e40af' }}>
              Ekipmanİz
            </h1>
            <p className="text-base italic" style={{ color: '#3b82f6' }}>Yeni hesap oluştur</p>
          </div>

          {/* Register Card */}
          <Card className="glass-effect border-0 shadow-2xl animate-fade-in" data-testid="register-card">
            <CardHeader className="space-y-1 pb-4">
              <CardTitle className="text-2xl font-bold flex items-center gap-2" style={{ color: '#1e40af' }}>
                <UserPlus className="w-6 h-6 text-blue-700" />
                Kayıt Ol
              </CardTitle>
              <CardDescription className="text-gray-600">
                Yeni bir hesap oluşturmak için bilgilerinizi girin
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleRegister} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="username" className="font-medium" style={{ color: '#1e40af' }}>Kullanıcı Adı</Label>
                  <Input
                    id="username"
                    type="text"
                    placeholder="kullaniciadi"
                    value={formData.username}
                    onChange={(e) => handleChange('username', e.target.value)}
                    required
                    className="h-11 border-gray-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-200"
                    data-testid="username-input"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="email" className="font-medium" style={{ color: '#1e40af' }}>Email</Label>
                  <Input
                    id="email"
                    type="email"
                    placeholder="ornek@email.com"
                    value={formData.email}
                    onChange={(e) => handleChange('email', e.target.value)}
                    required
                    className="h-11 border-gray-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-200"
                    data-testid="email-input"
                  />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="ad" className="font-medium" style={{ color: '#1e40af' }}>Ad</Label>
                    <Input
                      id="ad"
                      type="text"
                      placeholder="Adınız"
                      value={formData.ad}
                      onChange={(e) => handleChange('ad', e.target.value)}
                      className="h-11 border-gray-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-200"
                      data-testid="ad-input"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="soyad" className="font-medium" style={{ color: '#1e40af' }}>Soyad</Label>
                    <Input
                      id="soyad"
                      type="text"
                      placeholder="Soyadınız"
                      value={formData.soyad}
                      onChange={(e) => handleChange('soyad', e.target.value)}
                      className="h-11 border-gray-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-200"
                      data-testid="soyad-input"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="sehir" className="font-medium" style={{ color: '#1e40af' }}>Şehir</Label>
                    <Input
                      id="sehir"
                      type="text"
                      placeholder="Yaşadığınız şehir"
                      value={formData.sehir}
                      onChange={(e) => handleChange('sehir', e.target.value)}
                      className="h-11 border-gray-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-200"
                      data-testid="sehir-input"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="dogum_tarihi" className="font-medium" style={{ color: '#1e40af' }}>Doğum Tarihi</Label>
                    <Input
                      id="dogum_tarihi"
                      type="date"
                      value={formData.dogum_tarihi}
                      onChange={(e) => handleChange('dogum_tarihi', e.target.value)}
                      className="h-11 border-gray-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-200"
                      data-testid="dogum-tarihi-input"
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="telefon" className="font-medium" style={{ color: '#1e40af' }}>Cep Telefonu</Label>
                  <Input
                    id="telefon"
                    type="tel"
                    placeholder="05XX XXX XX XX"
                    value={formData.telefon}
                    onChange={(e) => handleChange('telefon', e.target.value)}
                    className="h-11 border-gray-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-200"
                    data-testid="telefon-input"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="firma_adi" className="font-medium" style={{ color: '#1e40af' }}>Firma Adı *</Label>
                  <Input
                    id="firma_adi"
                    type="text"
                    placeholder="Firmanın kısa adı"
                    value={formData.firma_adi}
                    onChange={(e) => handleChange('firma_adi', e.target.value)}
                    required
                    aria-describedby="firma-ipucu"
                    className="h-11 border-gray-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-200"
                    data-testid="firma-input"
                  />
                  <p id="firma-ipucu" className="text-xs text-gray-500">Sistemde kayıtlı periyodik kontrol firmanızın adını yazın; kısa adı yeterlidir.</p>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="password" className="font-medium" style={{ color: '#1e40af' }}>Şifre</Label>
                  <Input
                    id="password"
                    type="password"
                    placeholder="••••••••"
                    value={formData.password}
                    onChange={(e) => handleChange('password', e.target.value)}
                    required
                    minLength={6}
                    className="h-11 border-gray-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-200"
                    data-testid="password-input"
                  />
                  <p className="text-xs text-gray-500">En az 6 karakter olmalıdır</p>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="password_confirm" className="font-medium" style={{ color: '#1e40af' }}>Şifre Tekrar</Label>
                  <Input
                    id="password_confirm"
                    type="password"
                    placeholder="••••••••"
                    value={formData.password_confirm}
                    onChange={(e) => handleChange('password_confirm', e.target.value)}
                    required
                    className="h-11 border-gray-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-200"
                    data-testid="password-confirm-input"
                  />
                </div>

                {/* Matematik CAPTCHA — robot doğrulama */}
                <div className="space-y-2 pt-1" data-testid="math-captcha-block">
                  <Label htmlFor="captcha_input" className="font-medium flex items-center gap-1.5" style={{ color: '#1e40af' }}>
                    <ShieldCheck className="h-4 w-4" />
                    Robot Doğrulama *
                  </Label>
                  <div className="flex items-center gap-2">
                    <div className="flex items-center gap-2 h-11 px-3 rounded-md border border-blue-200 bg-blue-50 select-none">
                      <span
                        className="font-mono text-lg font-bold text-blue-900 tracking-wide"
                        data-testid="math-captcha-question"
                      >
                        {captcha.a} {captcha.op} {captcha.b} = ?
                      </span>
                      <button
                        type="button"
                        onClick={refreshCaptcha}
                        className="p-1 rounded hover:bg-blue-100 text-blue-700"
                        title="Yeni işlem üret"
                        data-testid="math-captcha-refresh"
                      >
                        <RefreshCw className="h-4 w-4" />
                      </button>
                    </div>
                    <Input
                      id="captcha_input"
                      type="text"
                      inputMode="numeric"
                      placeholder="Sonuç"
                      value={captchaInput}
                      onChange={(e) => setCaptchaInput(e.target.value.replace(/[^\-0-9]/g, ''))}
                      required
                      autoComplete="off"
                      className="h-11 flex-1 border-gray-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-200"
                      data-testid="math-captcha-input"
                    />
                  </div>
                  <p className="text-xs text-gray-500">
                    Yukarıdaki dört işlem sorusunun sonucunu girin. Her yenilemede sorular değişir.
                  </p>
                </div>

                {/* KVKK / yasal metin onayları — her biri ayrı, işaretsiz başlar */}
                {yasalMetinler.length > 0 && (
                  <div className="space-y-2 py-2" data-testid="kayit-yasal-onaylar">
                    {yasalMetinler.map((m) => (
                      <div key={m.id} className="flex items-start gap-2">
                        <Checkbox
                          id={`yasal-${m.id}`}
                          checked={!!yasalIsaret[m.id]}
                          onCheckedChange={(v) => setYasalIsaret((s) => ({ ...s, [m.id]: !!v }))}
                          className="mt-0.5 h-5 w-5"
                          data-testid={`kayit-onay-${m.tur}`}
                        />
                        <label htmlFor={`yasal-${m.id}`} className="text-sm text-gray-600 cursor-pointer">
                          <button type="button" onClick={() => metniAc(m)} className="text-blue-600 hover:text-blue-800 underline font-medium">
                            {m.ad}
                          </button>
                          {m.onay_tipi === 'okundu' ? ' — okudum, bilgilendirildim' : ' — okudum ve onaylıyorum'}
                          {zorunluMu(m) ? <span className="text-red-600"> *</span> : <span className="text-gray-400"> (isteğe bağlı)</span>}
                        </label>
                      </div>
                    ))}
                  </div>
                )}

                <Button
                  type="submit"
                  className="w-full h-11 text-base font-semibold bg-gradient-to-r from-blue-700 to-blue-600 hover:from-blue-800 hover:to-blue-700 text-white shadow-md"
                  disabled={loading || !zorunlularTamam}
                  data-testid="register-button"
                >
                  {loading ? 'Kayıt yapılıyor...' : 'Kayıt Ol'}
                </Button>
              </form>

              {/* Login Link */}
              <div className="mt-6 pt-6 border-t border-gray-200">
                <div className="text-center">
                  <p className="text-sm text-gray-600 mb-3">Zaten hesabınız var mı?</p>
                  <Button
                    variant="outline"
                    className="w-full border-blue-600 text-blue-700 hover:bg-blue-50"
                    onClick={() => navigate('/login')}
                    data-testid="login-link-button"
                  >
                    <ArrowLeft className="w-4 h-4 mr-2" />
                    Giriş Yap
                  </Button>
                </div>
                <YasalBaglantilar className="mt-4" />
              </div>
            </CardContent>
          </Card>

          {/* Footer */}
          <p className="text-center text-gray-500 text-sm mt-6">
            © 2025 Ekipmanİz - Ekipmanın Dijital İzi. Tüm hakları saklıdır.
          </p>
        </div>
      </div>

      {/* Email Verification Dialog */}
      <Dialog open={showVerificationDialog} onOpenChange={setShowVerificationDialog}>
        <DialogContent className="sm:max-w-md" data-testid="verification-dialog">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Mail className="w-6 h-6 text-blue-600" />
              Email Doğrulama
            </DialogTitle>
            <DialogDescription>
              <strong>{registeredEmail}</strong> adresine bir doğrulama kodu gönderdik. Lütfen kodu aşağıya girin.
              <br />
              <span className="text-xs text-amber-600 mt-2 block">
                Not: Demo modda kod backend loglarında görünür (Production'da email gönderilecek)
              </span>
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="verification-code">Doğrulama Kodu</Label>
              <Input
                id="verification-code"
                placeholder="6 haneli kod"
                value={verificationCode}
                onChange={(e) => setVerificationCode(e.target.value)}
                maxLength={6}
                className="text-center text-lg tracking-widest"
                data-testid="verification-code-input"
              />
            </div>
            <Button
              variant="outline"
              className="w-full"
              onClick={handleResendCode}
              data-testid="resend-code-button"
            >
              Kodu Yeniden Gönder
            </Button>
          </div>
          <DialogFooter className="flex-col sm:flex-row gap-2">
            <Button
              variant="outline"
              onClick={handleSkipVerification}
              data-testid="skip-verification-button"
            >
              Daha Sonra
            </Button>
            <Button
              onClick={handleVerifyEmail}
              disabled={verifyingCode || verificationCode.length !== 6}
              className="bg-gradient-to-r from-blue-700 to-blue-600 hover:from-blue-800 hover:to-blue-700"
              data-testid="verify-button"
            >
              {verifyingCode ? 'Doğrulanıyor...' : (
                <>
                  <CheckCircle className="w-4 h-4 mr-2" />
                  Doğrula
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Kayıt Onay Bekliyor Dialog */}
      <Dialog open={showPendingApprovalDialog} onOpenChange={() => {}}>
        <DialogContent className="sm:max-w-md text-center" data-testid="pending-approval-dialog">
          <DialogHeader>
            <DialogTitle className="text-center text-2xl text-blue-700">
              Kaydınız Alındı
            </DialogTitle>
          </DialogHeader>
          <div className="py-4">
            <div className="mx-auto mb-4 w-16 h-16 rounded-full bg-amber-100 flex items-center justify-center">
              <ShieldCheck className="w-9 h-9 text-amber-600" />
            </div>
            <p className="text-slate-800 text-base font-medium mb-3">
              Kullanıcı kaydınız alınmıştır.
            </p>
            <p className="text-slate-600 text-sm leading-relaxed">
              Hesabınız <strong className="text-blue-700">yönetici onayından</strong> sonra
              aktif hale gelecektir. Onaylandığında bilgi vermek üzere sizinle iletişime
              geçilecektir. Bu süreç genellikle birkaç saat içinde tamamlanır.
            </p>
            <div className="mt-4 rounded-lg border border-blue-100 bg-blue-50 p-3 text-left">
              <p className="text-xs text-blue-900">
                <strong>Email:</strong> {registeredEmail}
              </p>
              <p className="text-xs text-blue-900 mt-1">
                <strong>Kullanıcı Adı:</strong> {formData.username}
              </p>
            </div>
          </div>
          <DialogFooter className="flex justify-center">
            <Button
              onClick={() => navigate('/login')}
              className="bg-blue-600 hover:bg-blue-700 text-white px-8"
              data-testid="pending-approval-back-btn"
            >
              <ArrowLeft className="w-4 h-4 mr-2" />
              Giriş Sayfasına Dön
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Yasal metin görüntüleme */}
      <Dialog open={!!acikMetin} onOpenChange={(o) => !o && setAcikMetin(null)}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-hidden flex flex-col" data-testid="agreement-dialog">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ScrollText className="w-6 h-6 text-blue-600" />
              {acikMetin?.ad}
            </DialogTitle>
            <DialogDescription>
              {acikMetin?.surum_no ? `Sürüm v${acikMetin.surum_no}` : ''}
            </DialogDescription>
          </DialogHeader>
          <div className="py-2 overflow-y-auto text-sm">
            {acikMetin?.icerik_html == null ? 'Yükleniyor…' : <YasalHtml html={acikMetin.icerik_html} />}
          </div>
          <DialogFooter className="flex-col sm:flex-row gap-2">
            <Button variant="outline" onClick={() => setAcikMetin(null)}>Kapat</Button>
            <Button
              onClick={() => {
                setYasalIsaret((s) => ({ ...s, [acikMetin.id]: true }));
                setAcikMetin(null);
              }}
              className="bg-blue-600 hover:bg-blue-700 text-white"
            >
              <CheckCircle className="w-4 h-4 mr-2" />
              {acikMetin?.onay_tipi === 'okundu' ? 'Okudum' : 'Okudum, onaylıyorum'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default Register;