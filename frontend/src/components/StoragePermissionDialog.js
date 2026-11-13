/**
 * StoragePermissionDialog — kullanıcı giriş yaptıktan sonra ilk kez açılır.
 * Kararı localStorage'da storage_consent_<user_id> anahtarıyla saklar.
 * "Şimdi değil" dense bile 7 gün sonra yeniden sorulur.
 */
import React, { useEffect, useState, useCallback } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { HardDrive, Smartphone, Download, Check, X } from 'lucide-react';
import { toast } from 'sonner';
import usePWAInstall from '@/hooks/usePWAInstall';

const RE_ASK_AFTER_DAYS = 7;
const DEFAULT_ESTIMATE_MB = 250;

function consentKey(userId) {
  return `storage_consent_${userId || 'anon'}`;
}

export function getStorageConsent(userId) {
  try {
    const raw = localStorage.getItem(consentKey(userId));
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function setStorageConsent(userId, state) {
  const payload = {
    decision: state.decision, // 'granted' | 'declined'
    persisted: !!state.persisted,
    at: new Date().toISOString(),
  };
  localStorage.setItem(consentKey(userId), JSON.stringify(payload));
  return payload;
}

export default function StoragePermissionDialog({ user }) {
  const [open, setOpen] = useState(false);
  const [estimateMB, setEstimateMB] = useState(DEFAULT_ESTIMATE_MB);
  const [persistFailed, setPersistFailed] = useState(false);
  const { canInstall, promptInstall, isIOS } = usePWAInstall();

  useEffect(() => {
    if (!user?.id) return;
    const prev = getStorageConsent(user.id);
    if (!prev) {
      setOpen(true);
    } else if (prev.decision === 'declined') {
      const ts = new Date(prev.at).getTime();
      const days = (Date.now() - ts) / (1000 * 60 * 60 * 24);
      if (days >= RE_ASK_AFTER_DAYS) setOpen(true);
    }
    // Estimate (used/quota)
    if (navigator.storage && navigator.storage.estimate) {
      navigator.storage.estimate().then((q) => {
        if (q?.quota) {
          const quotaMB = Math.round(q.quota / (1024 * 1024));
          // 10% of quota'yı uygulama kota hedefi say (ör. 5000 MB → 500 MB)
          setEstimateMB(Math.max(100, Math.min(500, Math.round(quotaMB * 0.1))));
        }
      }).catch(() => {});
    }
  }, [user?.id]);

  const handleAllow = useCallback(async () => {
    let persisted = false;
    try {
      if (navigator.storage && navigator.storage.persist) {
        persisted = await navigator.storage.persist();
      }
    } catch (_) { /* noop */ }
    setStorageConsent(user?.id, { decision: 'granted', persisted });
    if (!persisted) {
      setPersistFailed(true);
      toast.info('Tarayıcınız kalıcı depolamayı onaylamadı. Uygulamayı ana ekrana yüklerseniz onay alınma ihtimali artar.');
      // Dialog açık tutulur ki kullanıcı "Uygulamayı yükle" seçsin
    } else {
      toast.success('Kalıcı depolama izni alındı.');
      setOpen(false);
    }
  }, [user?.id]);

  const handleDecline = useCallback(() => {
    setStorageConsent(user?.id, { decision: 'declined', persisted: false });
    toast.info('Kalıcı depolama kapalı. İstediğiniz zaman Ayarlar → Cihaz ve çevrimdışı bölümünden açabilirsiniz.');
    setOpen(false);
  }, [user?.id]);

  const handleInstall = useCallback(async () => {
    if (isIOS) return; // iOS: manual instructions; already shown below
    const r = await promptInstall();
    if (r && r.outcome === 'accepted') {
      toast.success('Uygulama ana ekrana yüklendi. Lütfen oradan açın.');
    }
  }, [isIOS, promptInstall]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="sm:max-w-[520px]" data-testid="storage-permission-dialog">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <HardDrive className="h-5 w-5 text-blue-600" />
            Çevrimdışı Kullanım İçin Depolama İzni
          </DialogTitle>
          <DialogDescription className="pt-2 text-sm leading-relaxed text-gray-700">
            Ekipmanİz, internet olmayan sahada da çalışabilmek için proje, kategori ve rapor bilgilerini ve çektiğiniz fotoğrafları bu cihazda saklar. Bilgiler internet gelince sunucuya gönderilir ve cihazdan silinir.
            <span className="block mt-2 text-xs text-gray-600">
              Tahmini kullanım: en fazla <b>{estimateMB} MB</b>.
            </span>
          </DialogDescription>
        </DialogHeader>

        {persistFailed && (
          <div className="rounded-lg border border-amber-300 bg-amber-50 text-amber-900 p-3 text-sm">
            <p className="font-medium mb-1 flex items-center gap-2">
              <Smartphone className="h-4 w-4" /> Kalıcı depolama onaylanmadı
            </p>
            <p>
              Tarayıcınız bu izni vermedi. Uygulamayı cihaza yüklerseniz saha koşullarında kayıtların korunma ihtimali artar.
            </p>
            {isIOS ? (
              <p className="mt-2 text-xs">
                iPhone/iPad: Safari'de bu sayfada <b>Paylaş</b> ikonuna → <b>Ana Ekrana Ekle</b> seçin.
              </p>
            ) : (
              <Button size="sm" className="mt-2" onClick={handleInstall} disabled={!canInstall} data-testid="dlg-install-btn">
                <Download className="h-4 w-4 mr-1" />
                {canInstall ? 'Uygulamayı Cihaza Yükle' : 'Yükleme Şu An Mümkün Değil'}
              </Button>
            )}
          </div>
        )}

        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="outline" onClick={handleDecline} data-testid="dlg-decline-btn">
            <X className="h-4 w-4 mr-1" /> Şimdi değil
          </Button>
          <Button onClick={handleAllow} data-testid="dlg-allow-btn">
            <Check className="h-4 w-4 mr-1" /> İzin ver
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
