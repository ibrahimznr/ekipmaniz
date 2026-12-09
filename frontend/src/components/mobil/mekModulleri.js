/**
 * Mekanik Tesisat modülleri — mobil kısayollar, "Tümü" listesi ve alt menüdeki "Mekanik" girişi
 * için tek liste. Sıra = Ana Sayfa'daki öncelik sırası (ilk 8 ızgarada görünür).
 * `izin`: görünürlük için gereken *_view izni (backend'deki require_permission ile aynı).
 */
import { Layers, FileText, Factory, MapPin, AlertCircle, Gauge, ClipboardCheck, FolderOpen, Truck, Wrench, FileBarChart, Calculator } from 'lucide-react';

export const MEK_MODULLERI = [
  { key: 'paftalar', path: '/mek/paftalar', label: 'Paftalar', uzun: 'Mek. Paftalar', icon: FileText, renk: 'text-teal-700 bg-teal-50', izin: 'mek_pafta_view' },
  { key: 'imalat', path: '/mek/imalat', label: 'İmalat', uzun: 'İmalat Takibi', icon: Factory, renk: 'text-cyan-700 bg-cyan-50', izin: 'mek_imalat_view' },
  { key: 'ncr', path: '/mek/uygunsuzluk', label: 'Uygunsuzluk', uzun: 'Uygunsuzluklar (NCR)', icon: AlertCircle, renk: 'text-red-700 bg-red-50', izin: 'mek_ncr_view' },
  { key: 'vaziyet', path: '/mek/vaziyet', label: 'Vaziyet', uzun: 'Vaziyet Planı', icon: MapPin, renk: 'text-violet-700 bg-violet-50', izin: 'mek_imalat_view' },
  { key: 'testler', path: '/mek/testler', label: 'Testler', uzun: 'Testler', icon: Gauge, renk: 'text-amber-700 bg-amber-50', izin: 'mek_test_view' },
  { key: 'onay', path: '/mek/onay', label: 'Malzeme Onayı', uzun: 'Malzeme Onayı', icon: ClipboardCheck, renk: 'text-emerald-700 bg-emerald-50', izin: 'mek_onay_view' },
  { key: 'sevkiyat', path: '/mek/sevkiyat', label: 'Sevkiyat', uzun: 'Sevkiyat & Numune', icon: Truck, renk: 'text-indigo-700 bg-indigo-50', izin: 'mek_sevkiyat_view' },
  { key: 'bloklar', path: '/mek/bloklar', label: 'Bloklar', uzun: 'Bloklar & Katlar', icon: Layers, renk: 'text-sky-700 bg-sky-50', izin: 'mek_blok_view' },
  { key: 'mahal', path: '/mek/mahal-listesi', label: 'Mahal Listesi', uzun: 'Mahal Listesi', icon: FolderOpen, renk: 'text-lime-700 bg-lime-50', izin: 'mek_mahal_view' },
  { key: 'cihazlar', path: '/mek/cihazlar', label: 'Cihazlar', uzun: 'Cihaz Listesi', icon: Wrench, renk: 'text-orange-700 bg-orange-50', izin: 'mek_sevkiyat_view' },
  { key: 'dxf', path: '/mek/dxf-metraj', label: 'DXF Metraj', uzun: 'DXF Metraj ve Konum', icon: Calculator, renk: 'text-fuchsia-700 bg-fuchsia-50', izin: 'mek_dxf_view' },
  { key: 'raporlar', path: '/mek/raporlar', label: 'Mek. Raporlar', uzun: 'Mek. Raporlar', icon: FileBarChart, renk: 'text-slate-700 bg-slate-100', izin: 'mek_imalat_view' },
];
