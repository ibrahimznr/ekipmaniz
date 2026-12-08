/**
 * useKlavyeTakibi — mobilde ekran klavyesi açık mı?
 * - <html>'e .klavye-acik sınıfı ekler (alt menü gizlenir; bkz. index.css)
 * - --klavye-yuk değişkenine klavyenin kapladığı yüksekliği yazar (iOS: düzen görünümü küçülmez,
 *   yapışkan Kaydet çubuğu ve alt sayfalar bu kadar yukarı kalkar). Android'de viewport meta
 *   `interactive-widget=resizes-content` ile görünüm zaten küçüldüğünden değer ~0 olur.
 */
import { useEffect } from 'react';

const YAZI_ALANI = 'input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]):not([type=file]), textarea, [contenteditable="true"], select';

export default function useKlavyeTakibi() {
  useEffect(() => {
    const vv = window.visualViewport;
    const kok = document.documentElement;
    let tabanYukseklik = window.innerHeight;

    const guncelle = () => {
      const odakta = document.activeElement && document.activeElement.matches && document.activeElement.matches(YAZI_ALANI);
      const gorunur = vv ? vv.height : window.innerHeight;
      if (!odakta) tabanYukseklik = Math.max(window.innerHeight, gorunur);
      const kapanan = Math.max(0, Math.round(window.innerHeight - gorunur - (vv ? vv.offsetTop : 0)));
      // Klavye: bir yazı alanı odakta VE görünür alan belirgin biçimde küçüldü
      const acik = !!odakta && (kapanan > 120 || tabanYukseklik - gorunur > 120);
      kok.classList.toggle('klavye-acik', acik && window.innerWidth < 768);
      kok.style.setProperty('--klavye-yuk', acik ? `${kapanan}px` : '0px');
    };

    const gecikmeli = () => setTimeout(guncelle, 60);
    vv && vv.addEventListener('resize', guncelle);
    vv && vv.addEventListener('scroll', guncelle);
    window.addEventListener('resize', guncelle);
    document.addEventListener('focusin', gecikmeli);
    document.addEventListener('focusout', gecikmeli);
    guncelle();
    return () => {
      vv && vv.removeEventListener('resize', guncelle);
      vv && vv.removeEventListener('scroll', guncelle);
      window.removeEventListener('resize', guncelle);
      document.removeEventListener('focusin', gecikmeli);
      document.removeEventListener('focusout', gecikmeli);
      kok.classList.remove('klavye-acik');
      kok.style.removeProperty('--klavye-yuk');
    };
  }, []);
}
