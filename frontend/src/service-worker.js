/* eslint-disable no-restricted-globals */
/**
 * Ekipmanİz Service Worker (Workbox InjectManifest).
 *
 * - Precache: tüm build çıktısı (`self.__WB_MANIFEST`)
 * - SPA Navigasyonu: GET + mode=navigate istekleri çevrimdışıyken `/index.html`'e düşer.
 *   `/api/*` ve dosya uzantısı olan istekler bu kuralın dışındadır.
 * - /api/* GET istekleri: NetworkOnly — SW'de API önbelleği YOK. Uygulama verisinin
 *   çevrimdışı okunması kullanıcı+firma anahtarlı IndexedDB readCache ile yapılır.
 * - /api/files, /api/uploads ve /uploads: CacheFirst, YALNIZCA 200 yanıtları (opaque/401/403/404 asla);
 *   ayrı önbellek adı → çıkışta silinir (API_DOSYA_ONBELLEGI).
 * - Statik görseller (logo, /static/media): CacheFirst (30 gün, 300 kayıt).
 * - Google Fonts ve harici CDN: StaleWhileRevalidate.
 * - SKIP_WAITING mesajı destekli ("Yeni sürüm hazır" barı için).
 */
import { clientsClaim } from 'workbox-core';
import { precacheAndRoute, createHandlerBoundToURL } from 'workbox-precaching';
import { registerRoute, NavigationRoute } from 'workbox-routing';
import { CacheFirst, NetworkOnly, StaleWhileRevalidate } from 'workbox-strategies';
import { ExpirationPlugin } from 'workbox-expiration';
import { CacheableResponsePlugin } from 'workbox-cacheable-response';

clientsClaim();

// 1) Precache tüm build dosyaları
precacheAndRoute(self.__WB_MANIFEST || []);

// 2) SPA navigasyon fallback: istenen rotayı index.html'e yönlendir, /api/* hariç.
const spaHandler = createHandlerBoundToURL('/index.html');
const navigationRoute = new NavigationRoute(spaHandler, {
  denylist: [
    /^\/api\//,         // tüm API istekleri
    /\/[^/?]+\.[^/]+$/, // uzantılı dosyalar (ör. /logo.png, /manifest.json)
  ],
});
registerRoute(navigationRoute);

// Çıkışta silinen kullanıcıya özel dosya önbelleği (src/services/oturumTemizligi.js ile aynı ad).
const API_DOSYA_ONBELLEGI = 'ekipmaniz-api-files-v2';
// Eski sürümlerin karışık önbellekleri (401/403/opaque yanıt içerebilir) — kurulumda silinir.
const ESKI_ONBELLEKLER = ['ekipmaniz-images-v1'];

self.addEventListener('activate', (event) => {
  event.waitUntil(Promise.all(ESKI_ONBELLEKLER.map((ad) => caches.delete(ad))));
});

// /api/files (eski) ve /api/uploads (imzalı bağlantılı rapor görselleri) + kökteki /uploads
const apiDosyasi = (url) =>
  url.pathname.startsWith('/api/files/') ||
  url.pathname.startsWith('/api/uploads/') ||
  url.pathname.startsWith('/uploads/');

// 3a) Kullanıcı dosyaları (/api/files, /uploads): yalnızca 200 önbelleğe girer.
//     Önce kaydedilir: aşağıdaki /api NetworkOnly kuralından önce eşleşmeli.
registerRoute(
  ({ url, request }) => request.method === 'GET' && apiDosyasi(url),
  new CacheFirst({
    cacheName: API_DOSYA_ONBELLEGI,
    plugins: [
      new CacheableResponsePlugin({ statuses: [200] }),
      new ExpirationPlugin({
        maxEntries: 300,
        maxAgeSeconds: 30 * 24 * 60 * 60,
        purgeOnQuotaError: true,
      }),
    ],
  }),
);

// 3b) Diğer tüm /api/* istekleri: ağdan, hiçbir zaman SW önbelleğinden değil.
registerRoute(({ url }) => url.pathname.startsWith('/api/'), new NetworkOnly());

// 3c) Statik görseller (aynı kökten logo/medya; başka kökten API görselleri hariç)
registerRoute(
  ({ url, request }) => {
    if (url.pathname.startsWith('/api/')) return false;
    if (url.pathname.startsWith('/static/media/')) return true;
    return request.destination === 'image' && url.origin === self.location.origin;
  },
  new CacheFirst({
    cacheName: 'ekipmaniz-static-images-v2',
    plugins: [
      new CacheableResponsePlugin({ statuses: [200] }),
      new ExpirationPlugin({
        maxEntries: 300,
        maxAgeSeconds: 30 * 24 * 60 * 60, // 30 gün
        purgeOnQuotaError: true,
      }),
    ],
  }),
);

// 4) Google Fonts stylesheet
registerRoute(
  ({ url }) => url.origin === 'https://fonts.googleapis.com',
  new StaleWhileRevalidate({ cacheName: 'google-fonts-stylesheets-v1' }),
);

// 5) Google Fonts dosyaları (1 yıl)
registerRoute(
  ({ url }) => url.origin === 'https://fonts.gstatic.com',
  new CacheFirst({
    cacheName: 'google-fonts-webfonts-v1',
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({ maxEntries: 30, maxAgeSeconds: 365 * 24 * 60 * 60 }),
    ],
  }),
);

// 6) Harici CDN'ler (unpkg, cloudfront vb.) — SWR
registerRoute(
  ({ url }) => {
    if (url.origin === self.location.origin) return false;
    if (url.origin.startsWith('https://fonts.')) return false;
    return url.protocol === 'https:' && (
      url.hostname === 'unpkg.com' ||
      url.hostname.endsWith('.cloudfront.net') ||
      url.hostname.endsWith('.jsdelivr.net') ||
      url.hostname.endsWith('.cdnjs.com')
    );
  },
  new StaleWhileRevalidate({
    cacheName: 'external-cdn-v1',
    plugins: [new CacheableResponsePlugin({ statuses: [0, 200] })],
  }),
);

// 7) Yeni sürüm aktifleştirme — "Yenile" butonundan tetiklenir.
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});
