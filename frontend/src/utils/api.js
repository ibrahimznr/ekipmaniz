import axios from 'axios';
import { toast } from 'sonner';
import { kapiHatasiniIsle } from '@/utils/yasalKapi';

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;

// Create axios instance
const api = axios.create({
  baseURL: `${BACKEND_URL}/api`,
});

// Request interceptor - add auth token
api.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

// Response interceptor - handle session expiry
api.interceptors.response.use(
  (response) => response,
  (error) => {
    const errorDetail = error.response?.data?.detail;

    // KVKK: zorunlu yasal metin onayı bekleniyor → onay ekranı
    // Periyodik kontrol yetkilisi bilgileri eksik → bilgi ekranı
    if (kapiHatasiniIsle(error)) {
      return Promise.reject(error);
    }
    
    // Check if session expired due to login from another device
    if (errorDetail === 'SESSION_EXPIRED_OTHER_DEVICE') {
      // Clear local storage
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      
      // Show warning message
      toast.error('Başka bir cihazda oturum açıldı. Bu oturum sonlandırıldı.', {
        duration: 5000,
      });
      
      // Redirect to login page
      setTimeout(() => {
        window.location.href = '/login';
      }, 1000);
      
      return Promise.reject(error);
    }
    
    // Hesap yönetici tarafından pasifleştirildi / silindi → oturumu kapat
    if (errorDetail === 'HESAP_PASIF') {
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      toast.error('Hesabınız pasif durumda. Yöneticinizle iletişime geçin.', { duration: 6000 });
      setTimeout(() => {
        window.location.href = '/login';
      }, 1000);
      return Promise.reject(error);
    }

    // Handle other 401 errors (token expired, invalid token)
    if (error.response?.status === 401) {
      const detail = errorDetail || '';
      
      const oturumHatasi = ['Token süresi dolmuş', 'Geçersiz token', 'Geçersiz kimlik', 'Kullanıcı bulunamadı'];
      if (oturumHatasi.includes(detail)) {
        // Önbellekten eski veri gösterilmez; giriş ekranına gidilir. Bekleyen işlemler (IndexedDB)
        // korunur ve aynı kullanıcı yeniden girince gönderilir.
        import('@/services/oturumTemizligi')
          .then(({ oturumSuresiDoldu }) => oturumSuresiDoldu())
          .catch(() => {
            localStorage.removeItem('token');
            localStorage.removeItem('user');
            window.location.href = '/login';
          });
      }
    }
    
    return Promise.reject(error);
  }
);

export default api;
