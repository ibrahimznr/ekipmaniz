/**
 * Seçili proje — mobil üst çubuktaki proje seçici ile Ana Sayfa proje filtresinin ortak durumu.
 * Oturum boyunca (sessionStorage) saklanır; değişince 'ekipmaniz:secili-proje' olayı yayınlanır.
 * 'all' = Tüm Projeler.
 */
const ANAHTAR = 'secili_proje_v1';
export const OLAY = 'ekipmaniz:secili-proje';

export const seciliProjeOku = () => {
  try {
    const v = JSON.parse(sessionStorage.getItem(ANAHTAR) || 'null');
    if (v && v.id) return v;
  } catch { /* yok say */ }
  return { id: 'all', ad: 'Tüm Projeler' };
};

export const seciliProjeYaz = (id, ad) => {
  const v = { id: id || 'all', ad: ad || (id && id !== 'all' ? id : 'Tüm Projeler') };
  try { sessionStorage.setItem(ANAHTAR, JSON.stringify(v)); } catch { /* yok say */ }
  try { window.dispatchEvent(new CustomEvent(OLAY, { detail: v })); } catch { /* yok say */ }
  return v;
};

export const projeAdi = (p) => (p ? (p.proje_adi || p.ad || p.name || p.id) : '');
