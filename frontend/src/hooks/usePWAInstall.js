/**
 * usePWAInstall — beforeinstallprompt yakalayıcı. iOS'ta isSupported=false döner.
 * Kullanım: const { canInstall, promptInstall, isIOS, isStandalone } = usePWAInstall();
 */
import { useEffect, useState, useCallback } from 'react';

// beforeinstallprompt sayfa açılır açılmaz gelebilir; bileşen henüz bağlanmamışsa kaçmasın diye
// modül yüklenirken yakalanıp saklanır.
let erkenIstem = null;
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); erkenIstem = e; });
  window.addEventListener('appinstalled', () => { erkenIstem = null; });
}

export default function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState(() => erkenIstem);
  const [isStandalone, setIsStandalone] = useState(false);
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;

  useEffect(() => {
    const check = () => {
      const standalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
      setIsStandalone(standalone);
    };
    check();

    const onPrompt = (e) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };
    const onInstalled = () => {
      setDeferredPrompt(null);
      setIsStandalone(true);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const promptInstall = useCallback(async () => {
    if (!deferredPrompt) return { outcome: 'unavailable' };
    deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice;
    erkenIstem = null;
    setDeferredPrompt(null);
    return choice; // {outcome: 'accepted'|'dismissed'}
  }, [deferredPrompt]);

  return {
    canInstall: !!deferredPrompt,
    promptInstall,
    isIOS,
    isStandalone,
  };
}
