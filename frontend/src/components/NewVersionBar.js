/**
 * NewVersionBar — SW 'waiting' durumuna düştüğünde ekranın altında
 * "Yeni sürüm hazır – Yenile" çubuğu gösterir. Bekleyen offline kuyruk
 * varsa otomatik yenileme yapmaz; kullanıcı dokunana kadar bekler.
 */
import React, { useEffect, useState, useCallback } from 'react';
import { RefreshCw, Sparkles } from 'lucide-react';

export default function NewVersionBar() {
  const [visible, setVisible] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);

  useEffect(() => {
    const show = () => setVisible(true);
    window.addEventListener('ekipmaniz:sw-update', show);
    // Check pending offline queue (best-effort; offlineDB api might differ)
    const tick = async () => {
      try {
        const { default: offlineDB } = await import('@/services/offlineDB');
        if (offlineDB && typeof offlineDB.getPendingCount === 'function') {
          setPendingCount(await offlineDB.getPendingCount());
        }
      } catch (_) { /* module may not exist yet */ }
    };
    tick();
    const t = setInterval(tick, 5000);
    return () => {
      window.removeEventListener('ekipmaniz:sw-update', show);
      clearInterval(t);
    };
  }, []);

  const reload = useCallback(() => {
    const waiting = window.__EKIPMANIZ_WAITING_SW;
    if (waiting) {
      try { waiting.postMessage({ type: 'SKIP_WAITING' }); } catch {}
      // Reload once the controller changes (new SW took over)
      navigator.serviceWorker && navigator.serviceWorker.addEventListener('controllerchange', () => window.location.reload(), { once: true });
      // Fallback: give it 800 ms then force reload
      setTimeout(() => window.location.reload(), 1200);
    } else {
      window.location.reload();
    }
  }, []);

  if (!visible) return null;

  return (
    <div
      className="fixed bottom-16 left-0 right-0 z-[70] mx-auto max-w-md px-4"
      data-testid="new-version-bar"
    >
      <div className="rounded-xl shadow-lg border border-blue-200 bg-gradient-to-r from-blue-600 to-indigo-600 text-white px-4 py-3 flex items-center gap-3">
        <Sparkles className="h-5 w-5 flex-shrink-0" />
        <div className="flex-1 text-sm">
          <div className="font-medium">Yeni sürüm hazır</div>
          {pendingCount > 0 && (
            <div className="text-xs text-blue-100">
              {pendingCount} bekleyen kayıt var — yenilemeden önce senkron olmasını bekleyebilirsiniz.
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={reload}
          className="inline-flex items-center gap-1 px-3 py-1.5 bg-white text-blue-700 rounded-lg text-sm font-medium hover:bg-blue-50"
          data-testid="new-version-reload-btn"
        >
          <RefreshCw className="h-4 w-4" /> Yenile
        </button>
      </div>
    </div>
  );
}
