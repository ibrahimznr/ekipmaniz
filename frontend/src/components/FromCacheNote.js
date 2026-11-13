/**
 * FromCacheNote — çevrimdışı gösterim notu.
 * <FromCacheNote fetchedAt={iso} />
 */
import React from 'react';
import { WifiOff } from 'lucide-react';

function fmt(iso) {
  if (!iso) return '-';
  try {
    const d = new Date(iso);
    return d.toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  } catch { return iso; }
}

export default function FromCacheNote({ fetchedAt }) {
  return (
    <div className="text-xs text-gray-500 flex items-center gap-1 mt-1" data-testid="from-cache-note">
      <WifiOff className="h-3 w-3" />
      Çevrimdışı — son güncelleme: {fmt(fetchedAt)}
    </div>
  );
}
