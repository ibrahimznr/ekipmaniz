/**
 * Mobil Ana Sayfa tercihleri — masaüstünden AYRI saklanır (masaüstü: ekos_dashboard_widgets_v1).
 * { paneller: [{ key, gorunur }], hizli: [anahtar, ...] }
 */
import { Plus, FileText, Building2, FolderKanban, Truck, Calculator, Pencil, Megaphone, Wrench } from 'lucide-react';
import { izinVar } from '@/utils/izinler';

export const MOBIL_TERCIH_ANAHTARI = 'ekos_dashboard_mobil_v1';
export const HIZLI_EN_FAZLA = 8;

export const MOBIL_PANELLER = [
  { key: 'ekipman', label: 'Ekipman Kontrol Özeti' },
  { key: 'metrajGDraft', label: 'Metraj & G-Draft' },
  { key: 'iskele', label: 'İskele Modülleri' },
  { key: 'makine', label: 'Makine Takip' },
  { key: 'mekImalat', label: 'Mekanik İmalat İlerlemesi' },
  { key: 'ekipmanDagilim', label: 'Ekipman Dağılım Analizi' },
  { key: 'stokDetay', label: 'Bileşen Stok Detayı' },
];

// Hızlı İşlemler havuzu (Çekiliş/Kelime/Hafıza/Bir İşlem mobilde "Ekstralar" kartında)
export const MOBIL_HIZLI_ISLEMLER = [
  { key: 'rapor', label: 'Yeni Ekipman', icon: Plus, to: '/raporlar?new=1', renk: 'from-blue-500 to-blue-600', izin: 'rapor_create' },
  { key: 'raporlar', label: 'Raporlar', icon: FileText, to: '/raporlar', renk: 'from-blue-400 to-blue-500', izin: 'rapor_view' },
  { key: 'iskele', label: 'İskele Bil.', icon: Building2, to: '/iskele-bilesenleri', renk: 'from-indigo-500 to-indigo-600', izin: 'iskele_view' },
  { key: 'cephe', label: 'Cephe İsk.', icon: FolderKanban, to: '/cephe-iskeleleri', renk: 'from-cyan-500 to-cyan-600', izin: 'cephe_view' },
  { key: 'makineler', label: 'Makineler', icon: Truck, to: '/makineler', renk: 'from-amber-500 to-orange-500', izin: null },
  { key: 'metraj', label: 'Metraj', icon: Calculator, to: '/metraj', renk: 'from-emerald-500 to-teal-600', izin: 'metraj_view' },
  { key: 'gdraft', label: 'G-Draft', icon: Pencil, to: '/gdraft', renk: 'from-sky-500 to-blue-600', izin: 'gdraft_view' },
  { key: 'mekanikKontrol', label: 'Tesisat Kontrol', icon: Wrench, to: '/mekanik-tesisat', renk: 'from-slate-500 to-slate-700', izin: 'mekanik_view' },
  { key: 'duyurular', label: 'Duyurular', icon: Megaphone, to: '/duyurular', renk: 'from-orange-500 to-amber-600', izin: 'duyuru_view' },
];

export const izinliHizliIslemler = (user) => MOBIL_HIZLI_ISLEMLER.filter((i) => izinVar(user, i.izin));

const varsayilan = (user) => ({
  paneller: MOBIL_PANELLER.map((p) => ({ key: p.key, gorunur: true })),
  hizli: izinliHizliIslemler(user).slice(0, HIZLI_EN_FAZLA).map((i) => i.key),
});

export function tercihOku(user) {
  const v = varsayilan(user);
  try {
    const kayit = JSON.parse(localStorage.getItem(MOBIL_TERCIH_ANAHTARI) || 'null');
    if (!kayit) return v;
    // Kayıtlı sırayı koru, yeni eklenen panelleri sona ekle, kaldırılanları at
    const bilinen = new Set(MOBIL_PANELLER.map((p) => p.key));
    const paneller = (kayit.paneller || []).filter((p) => bilinen.has(p.key));
    MOBIL_PANELLER.forEach((p) => { if (!paneller.some((x) => x.key === p.key)) paneller.push({ key: p.key, gorunur: true }); });
    const izinli = new Set(izinliHizliIslemler(user).map((i) => i.key));
    const hizli = Array.isArray(kayit.hizli) ? kayit.hizli.filter((k) => izinli.has(k)).slice(0, HIZLI_EN_FAZLA) : v.hizli;
    return { paneller, hizli };
  } catch {
    return v;
  }
}

export function tercihYaz(t) {
  try { localStorage.setItem(MOBIL_TERCIH_ANAHTARI, JSON.stringify(t)); } catch { /* yok say */ }
}

export const tercihVarsayilan = varsayilan;
