/**
 * prefetchRefData — referans verileri çek ve önbelleğe doldur.
 * Giriş yapıldığında ve her online olma event'inde en fazla 30 dakikada bir çalışır.
 */
import { cachedGet, isCacheFresh } from '@/services/offlineReadApi';

const GROUPS = [
  { key: 'projeler',                url: '/api/projeler',                   label: 'Projeler' },
  { key: 'sehirler',                url: '/api/sehirler',                   label: 'Şehirler' },
  { key: 'kategoriler',             url: '/api/kategoriler',                label: 'Kategoriler' },
  { key: 'kategori_alt_kategoriler',url: '/api/kategori-alt-kategoriler',  label: 'Alt Kategoriler' },
  { key: 'operatorler',             url: '/api/operatorler',                label: 'Operatörler' },
  { key: 'makineler',               url: '/api/makineler',                  label: 'Makineler' },
  { key: 'iskele_bilesenleri',      url: '/api/iskele-bilesenleri',         label: 'İskele Bileşenleri' },
  { key: 'cephe_iskeleleri',        url: '/api/cephe-iskeleleri',           label: 'Cephe İskeleleri' },
  { key: 'raporlar_son',            url: '/api/raporlar',                   label: 'Son Raporlar', params: { skip: 0, limit: 200 } },
  { key: 'metraj',                  url: '/api/metraj',                     label: 'Metraj' },
  { key: 'gdraft',                  url: '/api/gdraft',                     label: 'G-Draft' },
  { key: 'duyurular',               url: '/api/duyurular',                  label: 'Duyurular' },
  { key: 'permissions',             url: '/api/auth/me/permissions',        label: 'Yetkilerim' },
];

const LAST_PREFETCH_KEY = 'ekipmaniz_last_prefetch';
const TTL_MINUTES = 30;

export async function prefetchAll({ force = false, onProgress = null } = {}) {
  // TTL check
  if (!force) {
    const last = localStorage.getItem(LAST_PREFETCH_KEY);
    if (last) {
      const age = (Date.now() - parseInt(last, 10)) / 60000;
      if (age < TTL_MINUTES) return { skipped: true, reason: 'fresh' };
    }
  }
  if (!navigator.onLine) return { skipped: true, reason: 'offline' };

  const results = [];
  for (const g of GROUPS) {
    try {
      const r = await cachedGet(g.url, { params: g.params });
      results.push({ key: g.key, label: g.label, ok: !r.empty || !r.fromCache, count: Array.isArray(r.data) ? r.data.length : (r.data ? 1 : 0), at: new Date().toISOString() });
    } catch (e) {
      results.push({ key: g.key, label: g.label, ok: false, error: String(e).slice(0, 120) });
    }
    if (onProgress) {
      try { onProgress(results.length / GROUPS.length, g.label); } catch {}
    }
  }
  localStorage.setItem(LAST_PREFETCH_KEY, String(Date.now()));
  localStorage.setItem('ekipmaniz_prefetch_results', JSON.stringify(results).slice(0, 20_000));
  return { skipped: false, results };
}

export async function getPrefetchSummary() {
  const last = localStorage.getItem(LAST_PREFETCH_KEY);
  const results = (() => { try { return JSON.parse(localStorage.getItem('ekipmaniz_prefetch_results') || '[]'); } catch { return []; } })();
  const groupStatuses = [];
  for (const g of GROUPS) {
    const fresh = await isCacheFresh(g.url, g.params || null, 24 * 60);
    const found = results.find((r) => r.key === g.key);
    groupStatuses.push({
      key: g.key, label: g.label,
      cached: fresh,
      at: found?.at || null, count: found?.count ?? null, ok: found?.ok ?? null,
    });
  }
  return {
    lastAt: last ? new Date(parseInt(last, 10)).toISOString() : null,
    groups: groupStatuses,
  };
}

/** Giriş sonrası + online olduğunda otomatik tetikle (en fazla 30 dk'da bir). */
export function schedulePrefetchOnOnline() {
  const run = () => {
    if (!localStorage.getItem('token')) return;
    prefetchAll().catch(() => {});
  };
  run();
  window.addEventListener('online', run);
  window.addEventListener('ekipmaniz:post-login', run);
  return () => {
    window.removeEventListener('online', run);
    window.removeEventListener('ekipmaniz:post-login', run);
  };
}
