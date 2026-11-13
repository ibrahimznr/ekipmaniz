/**
 * OfflineBanner — Global banner. Online/Offline/Syncing durumunu gösterir.
 * SyncEngine subscribe() ile canlı takip eder.
 */

import React, { useEffect, useState } from 'react';
import { WifiOff, RefreshCw, CheckCircle2, AlertTriangle } from 'lucide-react';
import { subscribe, triggerSync } from '@/services/syncEngine';

const OfflineBanner = () => {
  const [state, setState] = useState({ online: true, syncing: false, pendingCount: 0, lastError: null });
  const [justSynced, setJustSynced] = useState(false);

  useEffect(() => {
    let prevSyncing = false;
    const unsub = subscribe((s) => {
      setState(s);
      // Sync'ten çıkıldığında ve pendingCount=0 ise 3sn "başarılı" flash göster
      if (prevSyncing && !s.syncing && s.pendingCount === 0 && !s.lastError) {
        setJustSynced(true);
        setTimeout(() => setJustSynced(false), 3000);
      }
      prevSyncing = s.syncing;
    });
    return unsub;
  }, []);

  // Hiçbir şey gösterme durumları: online + pending 0 + sync değil + justSynced değil
  if (state.online && !state.syncing && state.pendingCount === 0 && !justSynced && !state.lastError) {
    return null;
  }

  // Login/register sayfalarında banner'ı gizle — kullanıcı henüz yok
  if (typeof window !== 'undefined' && !localStorage.getItem('token')) {
    return null;
  }

  let bg, icon, message, action;
  if (!state.online) {
    bg = 'bg-amber-500';
    icon = <WifiOff className="h-4 w-4" />;
    // Consent kapalıysa ek uyarı göster
    let consentWarn = null;
    try {
      const user = JSON.parse(localStorage.getItem('user') || 'null');
      const raw = user?.id && localStorage.getItem(`storage_consent_${user.id}`);
      if (raw) {
        const c = JSON.parse(raw);
        if (c?.decision === 'declined' || c?.persisted === false) {
          consentWarn = ' • Kalıcı depolama kapalı — tarayıcı yer darlığında kayıtları silebilir.';
        }
      }
    } catch { /* noop */ }
    message = (
      <>
        <strong>Çevrimdışı Mod</strong> — Veriler cihazda saklanıyor.
        {state.pendingCount > 0 && ` ${state.pendingCount} işlem bekliyor.`}
        {consentWarn}
      </>
    );
  } else if (state.syncing) {
    bg = 'bg-blue-600';
    icon = <RefreshCw className="h-4 w-4 animate-spin" />;
    message = <>Bağlantı sağlandı, veriler senkronize ediliyor... ({state.pendingCount})</>;
  } else if (justSynced) {
    bg = 'bg-green-600';
    icon = <CheckCircle2 className="h-4 w-4" />;
    message = <>Senkronizasyon tamamlandı. Tüm veriler sunucuya aktarıldı.</>;
  } else if (state.lastError) {
    bg = 'bg-red-600';
    icon = <AlertTriangle className="h-4 w-4" />;
    message = <>Senkronizasyon hatası: {state.lastError}. {state.pendingCount} işlem bekliyor.</>;
    action = (
      <button
        onClick={triggerSync}
        className="ml-2 px-2 py-0.5 rounded bg-white/20 hover:bg-white/30 text-xs font-medium"
        data-testid="offline-retry-sync-btn"
      >
        Tekrar Dene
      </button>
    );
  } else if (state.pendingCount > 0) {
    bg = 'bg-blue-500';
    icon = <RefreshCw className="h-4 w-4" />;
    message = (
      <>
        <a href="/bekleyen-islemler" className="underline hover:text-blue-100" data-testid="pending-count-link">
          {state.pendingCount} işlem
        </a>{' '}senkronizasyon bekliyor.
      </>
    );
    action = (
      <button
        onClick={triggerSync}
        className="ml-2 px-2 py-0.5 rounded bg-white/20 hover:bg-white/30 text-xs font-medium"
        data-testid="offline-sync-now-btn"
      >
        Şimdi Senkronize Et
      </button>
    );
  }

  return (
    <div
      className={`fixed top-0 left-0 right-0 z-[60] ${bg} text-white text-sm shadow-md`}
      data-testid="offline-banner"
    >
      <div className="max-w-7xl mx-auto px-3 py-2 flex items-center justify-center gap-2">
        {icon}
        <span>{message}</span>
        {action}
      </div>
    </div>
  );
};

export default OfflineBanner;
