/**
 * useTamEkranGorunum — sayfa açıkken <html>'e `tam-ekran-gorunum` sınıfını ekler.
 * Mobilde alt menü gizlenir (bkz. index.css); pafta/vaziyet görüntüleyicileri tüm ekranı kullanır.
 * Masaüstünde alt menü zaten yok, görünüm değişmez.
 */
import { useEffect } from 'react';

export default function useTamEkranGorunum(aktif = true) {
  useEffect(() => {
    if (!aktif) return undefined;
    const kok = document.documentElement;
    kok.classList.add('tam-ekran-gorunum');
    return () => kok.classList.remove('tam-ekran-gorunum');
  }, [aktif]);
}
