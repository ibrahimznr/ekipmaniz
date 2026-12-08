/**
 * AnaEkranaEkleCubugu — uygulama tarayıcıda (standalone değil) açıldığında Ana Sayfa'nın üstünde
 * küçük, kapatılabilir "Ana ekrana ekle" çubuğu. Yalnızca mobilde (< md) görünür.
 * Android/Chrome: sistemin yükleme penceresini açar; iOS: Paylaş → Ana Ekrana Ekle yönergesi.
 */
import React, { useState } from 'react';
import { Smartphone, X } from 'lucide-react';
import { toast } from 'sonner';
import usePWAInstall from '@/hooks/usePWAInstall';

const KAPATILDI = 'pwa_ana_ekran_cubugu_kapatildi';

export default function AnaEkranaEkleCubugu() {
  const { canInstall, promptInstall, isIOS, isStandalone } = usePWAInstall();
  const [kapali, setKapali] = useState(() => {
    try { return localStorage.getItem(KAPATILDI) === '1'; } catch { return false; }
  });
  const standalone = isStandalone
    || (typeof window !== 'undefined' && (window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true));
  if (standalone || kapali) return null;

  const kapat = () => {
    setKapali(true);
    try { localStorage.setItem(KAPATILDI, '1'); } catch { /* yok say */ }
  };

  const ekle = async () => {
    if (canInstall) {
      const sonuc = await promptInstall();
      if (sonuc?.outcome === 'accepted') kapat();
      return;
    }
    if (isIOS) {
      toast.info('Safari’de Paylaş simgesine, ardından “Ana Ekrana Ekle”ye dokunun.', { duration: 8000 });
    } else {
      toast.info('Tarayıcı menüsünden (⋮) “Ana ekrana ekle” ya da “Uygulamayı yükle”yi seçin.', { duration: 8000 });
    }
  };

  return (
    <div className="md:hidden flex items-center gap-1 rounded-xl border border-blue-200 bg-blue-50 pl-3 pr-1 text-blue-900" role="region" aria-label="Ana ekrana ekle" data-testid="ana-ekrana-ekle">
      <Smartphone className="h-5 w-5 shrink-0" aria-hidden="true" />
      <button type="button" onClick={ekle} className="flex-1 min-w-0 min-h-dokunma text-left text-govde font-medium leading-tight py-1">
        Ana ekrana ekle – tam ekran ve çevrimdışı kullan
      </button>
      <button type="button" onClick={kapat} className="shrink-0 w-12 h-12 flex items-center justify-center text-blue-700" aria-label="Çubuğu kapat">
        <X className="h-5 w-5" />
      </button>
    </div>
  );
}
