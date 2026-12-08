/**
 * offlineReadApi — cachedGet: önce ağ (8 sn timeout), düşerse IndexedDB readCache.
 * Anahtar: user_id + firma + url + sıralı params; kayıt yalnızca o anki kullanıcı+firmaya döner
 * (başka kullanıcının/firmanın verisi sızmaz). Giriş yoksa önbellek ne okunur ne yazılır.
 *
 * Döndürür:
 *   { data, fromCache: false }                  — ağ başarısı.
 *   { data: cached.data, fromCache: true, fetched_at }  — ağ hatasında önbellekten.
 *   { data: [], fromCache: true, empty: true }  — önbellek de yoksa (hata fırlatmaz).
 *
 * 4xx/5xx sunucu cevabı: önbelleğe düşmez, normal hata fırlatır.
 * 401 (oturum süresi doldu): önbellekteki eski veri GÖSTERİLMEZ; giriş ekranına yönlendirilir,
 * bekleyen işlemler korunur.
 */
import axios from 'axios';
import { getReadCache, putReadCache } from './offlineDB';
import { aktifSahip } from './oturumSahibi';
import { oturumSuresiDoldu } from './oturumTemizligi';

const BACKEND = process.env.REACT_APP_BACKEND_URL || '';
const TIMEOUT_MS = 8000;

function stableParams(params) {
  if (!params) return '';
  const keys = Object.keys(params).sort();
  const parts = [];
  for (const k of keys) {
    const v = params[k];
    if (v === null || v === undefined || v === '') continue;
    parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
  }
  return parts.join('&');
}

function buildKey(sahip, url, params) {
  return `${sahip.user_id}|${encodeURIComponent(sahip.firma)}|${url}|${stableParams(params)}`;
}

/** Okuma kaynağını yayınla: OnbellekRozeti sayfadaki okumaların önbellekten gelip gelmediğini izler. */
function kaynakBildir(url, fromCache, fetchedAt) {
  try {
    window.dispatchEvent(new CustomEvent('ekipmaniz:okuma-kaynagi', { detail: { url, fromCache, fetchedAt: fetchedAt || null } }));
  } catch { /* noop */ }
}

function authHeaders() {
  const t = localStorage.getItem('token');
  return t ? { Authorization: `Bearer ${t}` } : {};
}

function isApiError(err) {
  const r = err?.response;
  return !!r && r.status >= 400 && r.status < 600;
}

/**
 * tekil: true → tek kayıt dönen uçlar (ör. /mek-ncr/{id}). Çevrimdışıyken önbellekte yoksa boş dizi
 * yerine `code: 'CEVRIMDISI_YOK'` hatası fırlatılır; sayfa "çevrimdışı kullanılamıyor" diyebilir.
 */
export async function cachedGet(url, { params, ttlMinutes, tekil = false } = {}) {
  const sahip = aktifSahip();
  const key = sahip ? buildKey(sahip, url, params) : null;
  const fullUrl = url.startsWith('http') ? url : `${BACKEND}${url}`;

  // Try network first
  try {
    const res = await axios.get(fullUrl, {
      params: params || undefined,
      headers: authHeaders(),
      timeout: TIMEOUT_MS,
    });
    const data = res.data;
    // Save to cache — yanıt geldiğinde oturum hâlâ aynı kullanıcıdaysa
    const simdiki = aktifSahip();
    const ayniOturum = key && simdiki && simdiki.user_id === sahip.user_id && simdiki.firma === sahip.firma;
    if (ayniOturum) {
      try {
        await putReadCache({
          key, user_id: sahip.user_id, firma: sahip.firma,
          url, params: params || null,
          data, fetched_at: new Date().toISOString(),
        });
      } catch { /* storage pressure — ignore */ }
    }
    kaynakBildir(url, false);
    return { data, fromCache: false };
  } catch (err) {
    // 401 → oturum bitti: önbelleğe düşme, girişe yönlendir (kuyruk korunur)
    if (err?.response?.status === 401) {
      oturumSuresiDoldu();
      throw err;
    }
    // 4xx/5xx → propagate; only fall back on network/timeout
    if (isApiError(err)) throw err;
    if (!key) return { data: [], fromCache: true, empty: true };
    // Pull from cache (getReadCache sahibi ayrıca doğrular)
    try {
      const entry = await getReadCache(key);
      if (entry) {
        kaynakBildir(url, true, entry.fetched_at);
        return { data: entry.data, fromCache: true, fetched_at: entry.fetched_at };
      }
    } catch { /* ignore */ }
    // Empty fallback
    kaynakBildir(url, true, null);
    if (tekil) {
      const hata = new Error('Bu kayıt çevrimdışı kullanılamıyor (cihazda önbelleği yok).');
      hata.code = 'CEVRIMDISI_YOK';
      throw hata;
    }
    return { data: [], fromCache: true, empty: true };
  }
}

/** POST/PUT/DELETE geçici-kabul: ağ varsa yolla, yoksa hata fırlat (kuyruk için syncEngine). */
export async function networkOnlyRequest(method, url, body, config = {}) {
  const fullUrl = url.startsWith('http') ? url : `${BACKEND}${url}`;
  const res = await axios({
    url: fullUrl, method,
    data: body,
    headers: { ...authHeaders(), ...(config.headers || {}) },
    params: config.params,
    timeout: config.timeout || 15000,
    responseType: config.responseType,
  });
  return res;
}

/** TTL kontrolü — prefetch'in son X dakikada çalışıp çalışmadığını check. */
export async function isCacheFresh(url, params, ttlMinutes = 30) {
  const sahip = aktifSahip();
  if (!sahip) return false;
  const key = buildKey(sahip, url, params);
  try {
    const e = await getReadCache(key);
    if (!e) return false;
    const age = (Date.now() - new Date(e.fetched_at).getTime()) / 60000;
    return age < ttlMinutes;
  } catch { return false; }
}
