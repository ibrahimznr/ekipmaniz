/**
 * OnbellekRozeti — sayfadaki okumalardan biri çevrimdışı önbellekten (cachedGet) geldiyse
 * FromCacheNote gösterir. Sayfanın kendi state'ine dokunmadan, cachedGet'in yayınladığı
 * 'ekipmaniz:okuma-kaynagi' olayını dinler: önbellekten gelen adres listeye girer, aynı adres
 * sonra ağdan gelirse çıkar. Gösterilen tarih, önbellekteki en eski kaydınkidir.
 */
import React, { useEffect, useState } from 'react';
import FromCacheNote from '@/components/FromCacheNote';

export default function OnbellekRozeti({ className = '' }) {
  const [kayitlar, setKayitlar] = useState({});

  useEffect(() => {
    const dinle = (e) => {
      const { url, fromCache, fetchedAt } = e.detail || {};
      if (!url) return;
      setKayitlar((k) => {
        if (fromCache) return { ...k, [url]: fetchedAt };
        if (!(url in k)) return k;
        const { [url]: _sil, ...kalan } = k;
        return kalan;
      });
    };
    window.addEventListener('ekipmaniz:okuma-kaynagi', dinle);
    return () => window.removeEventListener('ekipmaniz:okuma-kaynagi', dinle);
  }, []);

  const tarihler = Object.values(kayitlar);
  if (!tarihler.length) return null;
  const enEski = tarihler.filter(Boolean).sort()[0] || null;
  return (
    <div className={className}>
      <FromCacheNote fetchedAt={enEski} />
    </div>
  );
}
