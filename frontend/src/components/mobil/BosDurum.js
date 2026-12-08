/**
 * BosDurum — boş liste / veri yok durumu.
 * Mobilde (< md) tek satır + küçük simge; masaüstünde ortalanmış, daha ferah blok.
 */
import React from 'react';
import { Inbox } from 'lucide-react';
import { cn } from '@/lib/utils';

export default function BosDurum({ metin = 'Kayıt yok.', simge: Simge = Inbox, eylem, className }) {
  return (
    <div
      className={cn(
        'flex items-center gap-2 rounded-lg border border-dashed bg-white/60 px-3 py-3 text-govde text-gray-500',
        'md:flex-col md:justify-center md:gap-2 md:py-8 md:text-center',
        className
      )}
      data-testid="bos-durum"
    >
      <Simge className="h-4 w-4 shrink-0 text-gray-400 md:h-8 md:w-8" aria-hidden="true" />
      <span className="flex-1 min-w-0 truncate md:flex-none md:whitespace-normal">{metin}</span>
      {eylem && <div className="shrink-0">{eylem}</div>}
    </div>
  );
}
