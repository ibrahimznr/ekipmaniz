// KVKK onay kapısı: backend yayımlanmış zorunlu metin onaylanmadan 403 "YASAL_ONAY_GEREKLI" döner.
// Bu modül varsayılan axios örneğine yakalayıcı ekler; api.js ve utils/axios.js de aynı kontrolü kullanır.
import axios from 'axios';

export const YASAL_KOD = 'YASAL_ONAY_GEREKLI';
export const ONAY_YOLU = '/onaylar';

export const isYasalHata = (error) =>
  error?.response?.status === 403 && error?.response?.data?.detail === YASAL_KOD;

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
      if (isYasalHata(error)) yasalKapiyaYonlendir();
      return Promise.reject(error);
    },
  );
}
