/**
 * OnlineOnlyButton — çevrimdışıyken gri + ipucu + hata tostu yerine açıklama.
 * Prop: tüm shadcn Button prop'ları artı:
 *   reason?: string — tooltip metni (default "İnternet gerekli")
 */
import React from 'react';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import useOnlineStatus from '@/hooks/useOnlineStatus';

export default function OnlineOnlyButton({ onClick, reason = 'İnternet gerekli', disabled, children, title, ...rest }) {
  const online = useOnlineStatus();
  const disabledEff = disabled || !online;
  const handle = (e) => {
    if (!online) {
      e.preventDefault();
      e.stopPropagation();
      toast.info(reason);
      return;
    }
    if (onClick) onClick(e);
  };
  return (
    <Button
      {...rest}
      disabled={disabledEff && online /* offline'da tıklanabilir kalır, mesaj gösterelim */}
      onClick={handle}
      title={!online ? reason : title}
      className={`${rest.className || ''} ${!online ? 'opacity-50 cursor-not-allowed' : ''}`}
      data-online={online ? '1' : '0'}
    >
      {children}
    </Button>
  );
}
