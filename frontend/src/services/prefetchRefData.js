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
  // Adres ve parametreler sayfaların cachedGet çağrılarıyla birebir aynı olmalı (önbellek anahtarı url+params):
  // Raporlar sayfası {limit:'500'}, G-Draft / Mek. test formu parametresiz, Metraj sayfası '/api/metraj/listeler' okur.
  { key: 'raporlar_son',            url: '/api/raporlar',                   label: 'Son Raporlar', params: { limit: '500' } },
  { key: 'raporlar_secim',          url: '/api/raporlar',                   label: 'Rapor seçim listesi' },
  { key: 'metraj',                  url: '/api/metraj/listeler',            label: 'Metraj' },
  { key: 'mek_test_sablonlar',      url: '/api/mek-test/sablonlar',         label: 'Test şablonları' },
  { key: 'gdraft',                  url: '/api/gdraft',                     label: 'G-Draft' },
  { key: 'duyurular',               url: '/api/duyurular',                  label: 'Duyurular' },
  { key: 'permissions',             url: '/api/auth/me/permissions',        label: 'Yetkilerim' },
];

// Mekanik Tesisat: proje bazlı listeler. Sayfaların cachedGet çağrılarıyla AYNI adres ve parametreler
// kullanılır (önbellek anahtarı kullanıcı|firma|url|params) ki şantiyede çevrimdışı açılabilsin.
const MEK_PROJE_GRUPLARI = [
  { key: 'mek_bloklar',      url: '/api/mek/bloklar',              label: 'Bloklar ve katlar' },
  { key: 'mek_paftalar',     url: '/api/mek/paftalar',             label: 'Pafta listesi' },
  { key: 'mek_onay',         url: '/api/mek/onay-dosyalari',       label: 'Malzeme onay listesi' },
  { key: 'mek_is_kalemleri', url: '/api/mek-imalat/is-kalemleri',  label: 'İmalat iş kalemleri' },
  { key: 'mek_imalat',       url: '/api/mek-imalat/kayitlar',      label: 'İmalat kayıtları' },
  { key: 'mek_ncr',          url: '/api/mek-ncr',                  label: 'Uygunsuzluklar' },
  { key: 'mek_testler',      url: '/api/mek-test/kayitlar',        label: 'Test kayıtları' },
];
const MEK_EN_FAZLA_PROJE = 10;

/** Mekanik izni olan kullanıcı için projelerin listelerini önbelleğe indir. */
async function mekOnbellekle(results) {
  let projeler = [];
  try {
    const r = await cachedGet('/api/projeler');
    projeler = Array.isArray(r.data) ? r.data.slice(0, MEK_EN_FAZLA_PROJE) : [];
  } catch { return; }
  for (const g of MEK_PROJE_GRUPLARI) {
    let tamam = 0; let hata = null;
    for (const p of projeler) {
      try {
        await cachedGet(g.url, { params: { proje_id: p.id } });
        tamam += 1;
      } catch (e) {
        // 403: bu modüle yetki yok → sessizce geç
        if (e?.response?.status !== 403) hata = String(e).slice(0, 120);
      }
    }
    results.push({ key: g.key, label: g.label, ok: !hata, count: tamam, at: new Date().toISOString(), ...(hata ? { error: hata } : {}) });
  }
}

const TTL_MINUTES = 30;
// Son ön yükleme zamanı kullanıcı+firma bazında tutulur: A çıkıp B girince B'nin ön yüklemesi atlanmasın
const LAST_PREFETCH_KEY_ESKI = 'ekipmaniz_last_prefetch';
function sonOnYuklemeAnahtari() {
  let u = null;
  try { u = JSON.parse(localStorage.getItem('user') || 'null'); } catch { /* noop */ }
  return `${LAST_PREFETCH_KEY_ESKI}:${u?.id || '-'}|${u?.firma_adi || '-'}`;
}

export async function prefetchAll({ force = false, onProgress = null } = {}) {
  // TTL check
  if (!force) {
    const last = localStorage.getItem(sonOnYuklemeAnahtari());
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
  await mekOnbellekle(results);
  localStorage.removeItem(LAST_PREFETCH_KEY_ESKI);
  localStorage.setItem(sonOnYuklemeAnahtari(), String(Date.now()));
  localStorage.setItem('ekipmaniz_prefetch_results', JSON.stringify(results).slice(0, 20_000));
  return { skipped: false, results };
}

export async function getPrefetchSummary() {
  const last = localStorage.getItem(sonOnYuklemeAnahtari());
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
