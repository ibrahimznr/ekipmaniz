/**
 * useMedya — CSS medya sorgusunu izler.
 * useMasaustu() → md (≥ 768 px) ve üstü mü? Mobil/masaüstü için ayrı ağaç çizip
 * çift veri çekmeyi önlemek için kullanılır.
 */
import { useEffect, useState } from 'react';

export default function useMedya(sorgu) {
  const [eslesir, setEslesir] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(sorgu).matches : true
  );
  useEffect(() => {
    if (!window.matchMedia) return undefined;
    const mq = window.matchMedia(sorgu);
    const degisti = () => setEslesir(mq.matches);
    degisti();
    mq.addEventListener('change', degisti);
    return () => mq.removeEventListener('change', degisti);
  }, [sorgu]);
  return eslesir;
}

export const useMasaustu = () => useMedya('(min-width: 768px)');

/** Pafta/vaziyet görüntüleyicisi tam ekran mı? Dar ekran ya da yatay çevrilmiş telefon (kısa yükseklik). */
export const useTamEkranGoruntuleyici = () => useMedya('(max-width: 767px), (max-height: 500px) and (orientation: landscape)');
