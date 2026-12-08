/**
 * Çevrimdışı fotoğraf yardımcıları (Mekanik formları).
 *
 * Fotoğraf seçilince çevrimiçiyse hemen yüklenir (eski davranış). Ağ yoksa dosya formda
 * `{ _bekleyen: true, file, onizleme }` olarak tutulur; kaydederken `fotolariAyir` ile ayrılıp
 * offlineAwareRequest'in `files` parametresine verilir → kuyruğa (pendingFiles) yazılır ve
 * internet gelince işlemden önce yüklenir.
 */
import axios from 'axios';

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;

function agHatasi(err) {
  return !!err && (err.code === 'ECONNABORTED' || !err.response);
}

export function bekleyenFoto(file, meta = {}) {
  let onizleme = null;
  try { onizleme = URL.createObjectURL(file); } catch { /* noop */ }
  return { ...meta, _bekleyen: true, file, ad: file?.name || 'foto', onizleme };
}

/**
 * Yüklemeyi dene; ağ yoksa bekleyen fotoğraf döndür. Sunucu reddederse (4xx/5xx) hata fırlatır.
 * uploadUrl: '/mek-ncr/upload-foto' gibi /api'ye göreli yol.
 */
export async function fotoYukleVeyaBekle(uploadUrl, file, meta = {}) {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return bekleyenFoto(file, meta);
  const fd = new FormData();
  fd.append('file', file);
  const token = localStorage.getItem('token');
  try {
    const r = await axios.post(`${API}${uploadUrl}`, fd, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      timeout: 60000,
    });
    return { ...meta, ...(r.data || {}) };
  } catch (err) {
    if (agHatasi(err)) return bekleyenFoto(file, meta);
    throw err;
  }
}

/** Formdaki foto listesini yüklenmiş / bekleyen diye ayır. */
export function fotolariAyir(liste, { uploadUrl, field }) {
  const yuklenmis = [];
  const files = [];
  for (const f of liste || []) {
    if (f && f._bekleyen) {
      const { _bekleyen, file, ad, onizleme, ...meta } = f;
      files.push({ file, name: ad, upload_url: uploadUrl, field, meta });
    } else if (f) {
      yuklenmis.push(f);
    }
  }
  return { yuklenmis, files };
}
