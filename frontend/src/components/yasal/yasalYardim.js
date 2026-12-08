// Yasal metin modülü için ortak sabitler ve biçimlendiriciler
export const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;

export const ONAY_TIPI_ADI = { okundu: 'Okundu bildirimi', onay: 'Onay kutusu', yok: 'Yalnızca bilgilendirme' };
export const DURUM_ADI = { taslak: 'Taslak', yayinda: 'Yayında', arsiv: 'Arşiv' };
export const DURUM_RENK = {
  taslak: 'bg-amber-100 text-amber-800 border-amber-300',
  yayinda: 'bg-green-100 text-green-800 border-green-300',
  arsiv: 'bg-slate-100 text-slate-600 border-slate-300',
};
export const ISLEM_ADI = { onay: 'Onay', okundu: 'Okundu', geri_cekme: 'Geri çekme' };
export const KANAL_ADI = { kayit: 'Kayıt formu', yeniden_onay: 'Yeniden onay', profil: 'Profil' };
export const YER_TUTUCU = '[Avukat tarafından hazırlanacak metin]';

// Bilinen metinlerin kısa adresleri; diğerleri /yasal/:yol altında
const KISA = { kvkk: '/kvkk', gizlilik: '/gizlilik', 'kullanim-kosullari': '/kullanim-kosullari' };
export const metinYolu = (yol) => KISA[yol] || `/yasal/${yol}`;

const TR = { timeZone: 'Europe/Istanbul' };
export function tarihTR(iso, saatli = false) {
  if (!iso) return '—';
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
  if (Number.isNaN(d.getTime())) return iso;
  return saatli
    ? `${d.toLocaleString('tr-TR', { ...TR, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })} (TSİ)`
    : d.toLocaleDateString('tr-TR', { ...TR, day: '2-digit', month: 'long', year: 'numeric' });
}
export const utcMetni = (iso) => (iso ? `${iso.replace('T', ' ').slice(0, 19)} UTC` : '');

export async function dosyaIndir(api, url, varsayilanAd) {
  const r = await api.get(url, { responseType: 'blob' });
  const cd = r.headers?.['content-disposition'] || '';
  const ad = (cd.match(/filename="?([^";]+)"?/) || [])[1] || varsayilanAd;
  const href = URL.createObjectURL(r.data);
  const a = document.createElement('a');
  a.href = href;
  a.download = ad;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}
