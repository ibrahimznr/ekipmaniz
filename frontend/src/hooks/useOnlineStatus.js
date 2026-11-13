/**
 * useOnlineStatus — tek yerden online/offline bilgisi. syncEngine.subscribe() dinler.
 */
import { useEffect, useState } from 'react';
import { subscribe } from '@/services/syncEngine';

export default function useOnlineStatus() {
  const [online, setOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  useEffect(() => {
    const unsub = subscribe((s) => setOnline(!!s.online));
    return unsub;
  }, []);
  return online;
}
