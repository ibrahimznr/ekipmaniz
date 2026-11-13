/* eslint-disable no-restricted-globals */
/**
 * Ekipmanİz Service Worker (Workbox InjectManifest).
 *
 * - Precache: tüm build çıktısı (`self.__WB_MANIFEST`)
 * - SPA Navigasyonu: GET + mode=navigate istekleri çevrimdışıyken `/index.html`'e düşer.
 *   `/api/*` ve dosya uzantısı olan istekler bu kuralın dışındadır.
 * - Görseller (/api/files, logo, foto) CacheFirst (30 gün, 300 kayıt).
 * - Google Fonts ve harici CDN: StaleWhileRevalidate.
 * - SKIP_WAITING mesajı destekli ("Yeni sürüm hazır" barı için).
 */
import { clientsClaim } from 'workbox-core';
import { precacheAndRoute, createHandlerBoundToURL } from 'workbox-precaching';
import { registerRoute, NavigationRoute } from 'workbox-routing';
import { CacheFirst, StaleWhileRevalidate } from 'workbox-strategies';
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

// 3) Görseller: /api/files/*, /uploads/*, emergent/static ve .png/.jpg/.webp
registerRoute(
  ({ url, request }) => {
    if (request.destination === 'image') return true;
    return (
      url.pathname.startsWith('/api/files/') ||
      url.pathname.startsWith('/uploads/') ||
      url.pathname.startsWith('/static/media/')
    );
  },
  new CacheFirst({
    cacheName: 'ekipmaniz-images-v1',
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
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

// 6) Harici CDN'ler (assets.emergent.sh, unpkg, cloudfront vb.) — SWR
registerRoute(
  ({ url }) => {
    if (url.origin === self.location.origin) return false;
    if (url.origin.startsWith('https://fonts.')) return false;
    return url.protocol === 'https:' && (
      url.hostname.endsWith('.emergent.sh') ||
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
