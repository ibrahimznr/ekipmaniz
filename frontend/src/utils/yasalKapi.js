// KVKK onay kapısı: backend yayımlanmış zorunlu metin onaylanmadan 403 "YASAL_ONAY_GEREKLI" döner.
// Bu modül varsayılan axios örneğine yakalayıcı ekler; api.js ve utils/axios.js de aynı kontrolü kullanır.
import axios from 'axios';

export const YASAL_KOD = 'YASAL_ONAY_GEREKLI';
export const ONAY_YOLU = '/onaylar';

export const isYasalHata = (error) =>
  error?.response?.status === 403 && error?.response?.data?.detail === YASAL_KOD;

// Periyodik kontrol yetkilisi: zorunlu bilgiler (Oda sicil, branş, diploma, Bakanlık kayıt no) girilmeden 403
export const YETKILI_KOD = 'YETKILI_BILGI_GEREKLI';
export const YETKILI_YOLU = '/yetkili-bilgileri';
export const isYetkiliHata = (error) =>
  error?.response?.status === 403 && error?.response?.data?.detail === YETKILI_KOD;

export function yetkiliBekleyenAyarla(deger, bilgiler) {
  try {
    const u = JSON.parse(localStorage.getItem('user') || '{}');
    if (!u || !u.id) return;
    u.yetkili_bekleyen = !!deger;
    if (bilgiler) u.yetkili_bilgileri = bilgiler;
    localStorage.setItem('user', JSON.stringify(u));
  } catch {
    /* yoksay */
  }
}

export function yetkiliKapiyaYonlendir() {
  yetkiliBekleyenAyarla(true);
  if (window.location.pathname !== YETKILI_YOLU) window.location.href = YETKILI_YOLU;
}

/** Kapı hatalarından birini yakalarsa yönlendirir ve true döner. */
export function kapiHatasiniIsle(error) {
  if (isYasalHata(error)) { yasalKapiyaYonlendir(); return true; }
  if (isYetkiliHata(error)) { yetkiliKapiyaYonlendir(); return true; }
  return false;
}

export function yasalBekleyenAyarla(deger) {
  try {
    const u = JSON.parse(localStorage.getItem('user') || '{}');
    if (!u || !u.id) return;
    u.yasal_bekleyen = !!deger;
    localStorage.setItem('user', JSON.stringify(u));
  } catch {
    /* yoksay */
  }
}

export function yasalKapiyaYonlendir() {
  yasalBekleyenAyarla(true);
  if (window.location.pathname !== ONAY_YOLU) {
    window.location.href = ONAY_YOLU;
  }
}

let kuruldu = false;
export function yasalKapiKur() {
  if (kuruldu) return;
  kuruldu = true;
  axios.interceptors.response.use(
    (r) => r,
    (error) => {
      kapiHatasiniIsle(error);
      return Promise.reject(error);
    },
  );
}
