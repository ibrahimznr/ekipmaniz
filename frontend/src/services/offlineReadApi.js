/**
 * offlineReadApi — cachedGet: önce ağ (8 sn timeout), düşerse IndexedDB readCache.
 * Anahtar: user_id + url + sıralı params (başka kullanıcının verisi sızmaz).
 *
 * Döndürür:
 *   { data, fromCache: false }                  — ağ başarısı.
 *   { data: cached.data, fromCache: true, fetched_at }  — ağ hatasında önbellekten.
 *   { data: [], fromCache: true, empty: true }  — önbellek de yoksa (hata fırlatmaz).
 *
 * 4xx/5xx sunucu cevabı: önbelleğe düşmez, normal hata fırlatır.
 */
import axios from 'axios';
import { getReadCache, putReadCache } from './offlineDB';

const BACKEND = process.env.REACT_APP_BACKEND_URL || '';
const TIMEOUT_MS = 8000;

function currentUserId() {
  try {
    const u = JSON.parse(localStorage.getItem('user') || 'null');
    return u?.id || 'anon';
  } catch { return 'anon'; }
}

function currentFirma() {
  try {
    const u = JSON.parse(localStorage.getItem('user') || 'null');
    return u?.firma_adi || '';
  } catch { return ''; }
}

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

function buildKey(userId, url, params) {
  return `${userId}|${url}|${stableParams(params)}`;
}

function authHeaders() {
  const t = localStorage.getItem('token');
  return t ? { Authorization: `Bearer ${t}` } : {};
}

function isApiError(err) {
  const r = err?.response;
  return !!r && r.status >= 400 && r.status < 600;
}

export async function cachedGet(url, { params, ttlMinutes } = {}) {
  const userId = currentUserId();
  const firma = currentFirma();
  const key = buildKey(userId, url, params);
  const fullUrl = url.startsWith('http') ? url : `${BACKEND}${url}`;

  // Try network first
  try {
    const res = await axios.get(fullUrl, {
      params: params || undefined,
      headers: authHeaders(),
      timeout: TIMEOUT_MS,
    });
    const data = res.data;
    // Save to cache
    try {
      await putReadCache({
        key, user_id: userId, firma,
        url, params: params || null,
        data, fetched_at: new Date().toISOString(),
      });
    } catch { /* storage pressure — ignore */ }
    return { data, fromCache: false };
  } catch (err) {
    // 4xx/5xx → propagate; only fall back on network/timeout
    if (isApiError(err)) throw err;
    // Pull from cache
    try {
      const entry = await getReadCache(key);
      if (entry && entry.user_id === userId) {
        return { data: entry.data, fromCache: true, fetched_at: entry.fetched_at };
      }
    } catch { /* ignore */ }
    // Empty fallback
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
  const key = buildKey(currentUserId(), url, params);
  try {
    const e = await getReadCache(key);
    if (!e) return false;
    const age = (Date.now() - new Date(e.fetched_at).getTime()) / 60000;
    return age < ttlMinutes;
  } catch { return false; }
}
