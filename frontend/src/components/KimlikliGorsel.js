/**
 * KimlikliGorsel — kimlik doğrulaması isteyen /api görsellerini (ör. Mekanik NCR/test fotoğrafları)
 * Bearer başlığıyla indirip gösterir. <img src> başlık gönderemediği için bu uçlar 401 dönüyordu.
 * Yüklenemezse (çevrimdışı, silinmiş) gri bir yer tutucu gösterilir.
 */
import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { ImageOff } from 'lucide-react';

export default function KimlikliGorsel({ yol, alt = '', className, ...rest }) {
  const [kaynak, setKaynak] = useState(null);
  const [hata, setHata] = useState(false);

  useEffect(() => {
    if (!yol) return undefined;
    let iptal = false;
    let nesneUrl = null;
    setHata(false);
    setKaynak(null);
    const url = yol.startsWith('http') ? yol : `${process.env.REACT_APP_BACKEND_URL}${yol}`;
    axios.get(url, {
      responseType: 'blob',
      headers: { Authorization: `Bearer ${localStorage.getItem('token')}` },
      timeout: 30000,
    }).then((r) => {
      if (iptal) return;
      nesneUrl = URL.createObjectURL(r.data);
      setKaynak(nesneUrl);
    }).catch(() => { if (!iptal) setHata(true); });
    return () => { iptal = true; if (nesneUrl) URL.revokeObjectURL(nesneUrl); };
  }, [yol]);

  if (hata) {
    return (
      <span role="img" aria-label={alt || 'Görsel yüklenemedi'} className={`flex items-center justify-center bg-gray-100 text-gray-400 ${className || ''}`}>
        <ImageOff className="h-5 w-5" aria-hidden="true" />
      </span>
    );
  }
  if (!kaynak) return <span aria-hidden="true" className={`block animate-pulse bg-gray-100 ${className || ''}`} />;
  return <img src={kaynak} alt={alt} className={className} {...rest} />;
}
