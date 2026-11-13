/**
 * DeviceOfflineSection — Ayarlar > Cihaz ve çevrimdışı bölümü.
 */
import React, { useEffect, useState, useCallback } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import { HardDrive, Smartphone, Download, Trash2, RefreshCw, CheckCircle2, AlertTriangle, Database, DownloadCloud } from 'lucide-react';
import usePWAInstall from '@/hooks/usePWAInstall';
import { getStorageConsent, setStorageConsent } from '@/components/StoragePermissionDialog';
import { prefetchAll, getPrefetchSummary } from '@/services/prefetchRefData';

function fmtMB(bytes) {
  if (!bytes && bytes !== 0) return '—';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
function fmtTime(iso) {
  if (!iso) return 'Hiç';
  try {
    const d = new Date(iso);
    return d.toLocaleString('tr-TR');
  } catch { return iso; }
}

export default function DeviceOfflineSection({ user }) {
  const [persisted, setPersisted] = useState(false);
  const [estimate, setEstimate] = useState({ usage: 0, quota: 0 });
  const [pendingCount, setPendingCount] = useState(0);
  const [lastSync, setLastSync] = useState(null);
  const [consent, setConsent] = useState(null);
  const [prefetchSummary, setPrefetchSummary] = useState(null);
  const [prefetching, setPrefetching] = useState(false);
  const [prefetchLabel, setPrefetchLabel] = useState('');
  const { canInstall, promptInstall, isIOS, isStandalone } = usePWAInstall();

  const refresh = useCallback(async () => {
    try {
      if (navigator.storage?.persisted) {
        setPersisted(await navigator.storage.persisted());
      }
      if (navigator.storage?.estimate) {
        setEstimate(await navigator.storage.estimate());
      }
    } catch { /* noop */ }
    setConsent(getStorageConsent(user?.id));
    setLastSync(localStorage.getItem('ekipmaniz_last_sync') || null);
    try {
      const { default: offlineDB } = await import('@/services/offlineDB');
      if (offlineDB?.getPendingCount) setPendingCount(await offlineDB.getPendingCount());
    } catch { /* module absent */ }
    try { setPrefetchSummary(await getPrefetchSummary()); } catch {}
  }, [user?.id]);

  useEffect(() => { refresh(); }, [refresh]);

  const askPersist = useCallback(async () => {
    let ok = false;
    try { ok = await navigator.storage?.persist(); } catch { ok = false; }
    setStorageConsent(user?.id, { decision: 'granted', persisted: ok });
    setPersisted(!!ok);
    toast[ok ? 'success' : 'info'](ok ? 'Kalıcı depolama izni alındı.' : 'Tarayıcı kalıcı depolamayı onaylamadı.');
    refresh();
  }, [user?.id, refresh]);

  const install = useCallback(async () => {
    if (isIOS) {
      toast.info('iPhone/iPad: Safari paylaş ikonuna → "Ana Ekrana Ekle".');
      return;
    }
    const r = await promptInstall();
    if (r?.outcome === 'accepted') toast.success('Uygulama cihaza yüklendi.');
    else if (r?.outcome === 'dismissed') toast.info('Yükleme iptal edildi.');
    else toast.info('Yükleme şu anda mümkün değil.');
  }, [isIOS, promptInstall]);

  const clearOffline = useCallback(async () => {
    if (pendingCount > 0) {
      if (!window.confirm(`${pendingCount} bekleyen işlem var. Yine de silinsin mi?`)) return;
    } else if (!window.confirm('Çevrimdışı önbellek silinsin mi?')) return;
    try {
      const cacheNames = await caches.keys();
      await Promise.all(cacheNames.map((n) => caches.delete(n)));
      try {
        const { default: offlineDB } = await import('@/services/offlineDB');
        if (offlineDB?.clearAll) await offlineDB.clearAll();
      } catch {}
      toast.success('Çevrimdışı veriler temizlendi.');
      refresh();
    } catch (e) {
      toast.error('Temizleme başarısız: ' + (e.message || e));
    }
  }, [pendingCount, refresh]);

  return (
    <Card data-testid="device-offline-section">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <HardDrive className="h-5 w-5 text-blue-600" />
          Cihaz ve Çevrimdışı
        </CardTitle>
        <CardDescription>Çevrimdışı depolama, PWA yükleme ve senkronizasyon durumu.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Persist status */}
        <div className="flex items-center justify-between p-3 rounded-lg border border-gray-200 bg-white">
          <div className="flex items-center gap-3">
            <div className={`p-2 rounded-lg ${persisted ? 'bg-emerald-100' : 'bg-gray-100'}`}>
              {persisted
                ? <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                : <AlertTriangle className="h-5 w-5 text-gray-500" />}
            </div>
            <div>
              <div className="text-sm font-medium">Kalıcı Depolama</div>
              <div className="text-xs text-gray-500">
                {persisted ? 'Açık — tarayıcı veri silmeyi engelliyor.' : 'Kapalı — yer darlığında kayıtlar silinebilir.'}
              </div>
            </div>
          </div>
          <Button size="sm" variant="outline" onClick={askPersist} data-testid="persist-request-btn">
            Tekrar iste
          </Button>
        </div>

        {/* Storage estimate + Pending + Last sync */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <div className="p-3 rounded-lg border border-gray-200 bg-white">
            <div className="flex items-center gap-2 text-xs text-gray-500 mb-1"><Database className="h-3 w-3" /> Kullanılan</div>
            <div className="text-base font-semibold">{fmtMB(estimate?.usage)}</div>
            <div className="text-xs text-gray-400">/ {fmtMB(estimate?.quota)}</div>
          </div>
          <div className="p-3 rounded-lg border border-gray-200 bg-white">
            <div className="flex items-center gap-2 text-xs text-gray-500 mb-1"><RefreshCw className="h-3 w-3" /> Bekleyen İşlem</div>
            <div className="text-base font-semibold">{pendingCount}</div>
          </div>
          <div className="p-3 rounded-lg border border-gray-200 bg-white col-span-2 sm:col-span-1">
            <div className="flex items-center gap-2 text-xs text-gray-500 mb-1"><CheckCircle2 className="h-3 w-3" /> Son Senkron</div>
            <div className="text-sm font-medium">{fmtTime(lastSync)}</div>
          </div>
        </div>

        {/* Consent record */}
        {consent && (
          <div className="text-xs text-gray-500 px-1">
            Son karar: <Badge variant="outline">{consent.decision === 'granted' ? 'İzin verildi' : 'Reddedildi'}</Badge>{' '}
            ({new Date(consent.at).toLocaleDateString('tr-TR')})
          </div>
        )}

        {/* Install + Clear buttons */}
        <div className="flex flex-col sm:flex-row gap-2">
          {isStandalone ? (
            <Button variant="outline" disabled className="flex-1">
              <Smartphone className="h-4 w-4 mr-1" /> Zaten yüklü
            </Button>
          ) : (
            <Button onClick={install} disabled={!canInstall && !isIOS} className="flex-1" data-testid="pwa-install-btn">
              <Download className="h-4 w-4 mr-1" />
              {isIOS ? 'iOS Kılavuzu' : (canInstall ? 'Uygulamayı Cihaza Yükle' : 'Yükleme Hazır Değil')}
            </Button>
          )}
          <Button variant="outline" onClick={clearOffline} className="flex-1 text-red-700 border-red-300 hover:bg-red-50" data-testid="clear-offline-btn">
            <Trash2 className="h-4 w-4 mr-1" /> Çevrimdışı Verileri Temizle
          </Button>
        </div>

        {isIOS && !isStandalone && (
          <div className="text-xs text-gray-600 bg-blue-50 border border-blue-200 rounded-lg p-3">
            <b>iPhone/iPad:</b> Safari'de bu sayfada <b>Paylaş</b> ikonuna dokunun → <b>Ana Ekrana Ekle</b>.
          </div>
        )}

        {/* Prefetch (Çevrimdışı için şimdi hazırla) */}
        <div className="rounded-lg border border-gray-200 bg-white p-3">
          <div className="flex items-center justify-between mb-2">
            <div>
              <div className="text-sm font-medium flex items-center gap-2"><DownloadCloud className="h-4 w-4 text-blue-600" /> Çevrimdışı Hazırlık</div>
              <div className="text-xs text-gray-500">Proje, kategori, operatör, makine, iskele, cephe ve son raporları indir.</div>
              {prefetchSummary?.lastAt && (
                <div className="text-xs text-gray-400 mt-1">Son yenileme: {new Date(prefetchSummary.lastAt).toLocaleString('tr-TR')}</div>
              )}
            </div>
            <Button
              size="sm"
              onClick={async () => {
                setPrefetching(true); setPrefetchLabel('');
                try {
                  await prefetchAll({ force: true, onProgress: (p, label) => setPrefetchLabel(label) });
                  toast.success('Çevrimdışı hazırlık tamamlandı.');
                  refresh();
                } catch (e) {
                  toast.error('Hazırlık sırasında hata: ' + (e.message || e));
                } finally { setPrefetching(false); }
              }}
              disabled={prefetching || !navigator.onLine}
              data-testid="prefetch-now-btn"
            >
              <DownloadCloud className={`h-4 w-4 mr-1 ${prefetching ? 'animate-pulse' : ''}`} />
              {prefetching ? (prefetchLabel ? `Yükleniyor: ${prefetchLabel}` : 'Hazırlanıyor…') : 'Çevrimdışı İçin Şimdi Hazırla'}
            </Button>
          </div>
          {prefetchSummary?.groups?.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mt-2">
              {prefetchSummary.groups.map((g) => (
                <div key={g.key} className="text-xs rounded border border-gray-100 bg-gray-50 p-2">
                  <div className="font-medium flex items-center justify-between">
                    <span>{g.label}</span>
                    {g.cached ? <CheckCircle2 className="h-3 w-3 text-emerald-500" /> : <AlertTriangle className="h-3 w-3 text-amber-500" />}
                  </div>
                  <div className="text-gray-500">
                    {g.at ? new Date(g.at).toLocaleTimeString('tr-TR') : 'Henüz'}
                    {g.count !== null && <span className="ml-1">• {g.count} kayıt</span>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
