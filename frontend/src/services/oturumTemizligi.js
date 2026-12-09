/**
 * Oturum sonu temizliği — cihazda bir kullanıcının verisi bir sonrakine görünmesin.
 *
 * - cikisTemizligi:      "Çıkış Yap" → readCache, /api dosya SW önbelleği, dxf (pafta) önbelleği silinir.
 *                        Kuyruk ve kullanıcının localRecords'u yalnızca kullanıcı "yine de çık ve sil"
 *                        dediyse silinir (kuyruk korunuyorsa bekleyen kayıtlar listelerde görünmeye devam
 *                        etsin; localRecords kullanıcı+firmaya bağlı, başka kullanıcıya gösterilmez).
 * - girisSonrasiTemizlik: farklı bir kullanıcı giriş yaptıysa önceki kullanıcıların okuma önbelleği,
 *                        dosya ve pafta önbellekleri silinir (kuyruk ve yerel kayıtları korunur, onlara
 *                        görünmez ve gönderilmez — sahibi yeniden girince gönderilir).
 * - oturumSuresiDoldu:   sunucu 401 → token/kullanıcı silinir, giriş ekranına gidilir; kuyruk korunur.
 */
import {
  clearReadCache,
  deleteReadCacheExceptUser,
  deleteLocalRecordsForUser,
  deleteQueueForUser,
  refreshPendingCount,
} from './offlineDB';
import { clearDxfCache } from '@/lib/dxfCache';
import { aktifSahip } from './oturumSahibi';

/** service-worker.js içindeki API_DOSYA_ONBELLEGI ile aynı ad + eski karışık önbellek. */
export const KULLANICI_SW_ONBELLEKLERI = ['ekipmaniz-api-files-v2', 'ekipmaniz-images-v1'];
const SON_KULLANICI = 'ekipmaniz_son_kullanici';

async function swDosyaOnbelleginiSil() {
  try {
    if (typeof caches === 'undefined') return;
    await Promise.all(KULLANICI_SW_ONBELLEKLERI.map((ad) => caches.delete(ad)));
  } catch { /* noop */ }
}

/** Çıkış Yap. `kuyruguSil`: kullanıcı gönderilmemiş kayıtlarının silinmesini onayladı. */
export async function cikisTemizligi({ kuyruguSil = false } = {}) {
  const sahip = aktifSahip();
  const isler = [clearReadCache(), swDosyaOnbelleginiSil(), clearDxfCache()];
  if (sahip && kuyruguSil) {
    isler.push(deleteLocalRecordsForUser(sahip.user_id));
    isler.push(deleteQueueForUser(sahip.user_id));
  }
  await Promise.allSettled(isler);
  try { localStorage.removeItem(SON_KULLANICI); } catch { /* noop */ }
}

/** Giriş başarılı olduktan (localStorage.user yazıldıktan) sonra çağrılır. */
export async function girisSonrasiTemizlik() {
  const sahip = aktifSahip();
  if (!sahip) return;
  let onceki = null;
  try { onceki = localStorage.getItem(SON_KULLANICI); } catch { /* noop */ }
  const anahtar = `${sahip.user_id}|${sahip.firma}`;
  if (onceki !== anahtar) {
    await Promise.allSettled([
      deleteReadCacheExceptUser(sahip.user_id),
      swDosyaOnbelleginiSil(),
      clearDxfCache(),
    ]);
  }
  try { localStorage.setItem(SON_KULLANICI, anahtar); } catch { /* noop */ }
  try { await refreshPendingCount(); } catch { /* noop */ }
}

let _yonlendiriliyor = false;

/**
 * Sunucu 401 (oturum süresi doldu / geçersiz token): önbellekten veri gösterilmez, giriş ekranına
 * gidilir. pendingOps ve localRecords silinmez; aynı kullanıcı tekrar girince gönderilir.
 */
export function oturumSuresiDoldu() {
  try {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
  } catch { /* noop */ }
  try { window.dispatchEvent(new CustomEvent('ekipmaniz:auth-expired')); } catch { /* noop */ }
  if (_yonlendiriliyor) return;
  if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/login')) {
    _yonlendiriliyor = true;
    window.location.assign('/login?oturum=doldu');
  }
}
