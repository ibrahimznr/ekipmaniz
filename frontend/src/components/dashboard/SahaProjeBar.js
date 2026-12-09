/**
 * SahaProjeBar — "Saha & Proje Birarada" yatay şerit; Mekanik Tesisat modüllerini hızlı erişim olarak gösterir.
 * Dashboard'da Hızlı İşlemler ile Teknik İş Panelleri arasına yerleşir.
 */
import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Layers, FileText, Factory, MapPin, AlertCircle, Gauge, FileBarChart, ClipboardCheck, FolderOpen, Truck, Wrench, Calculator } from 'lucide-react';

const ITEMS = [
  { key: 'bloklar',     path: '/mek/bloklar',      label: 'Mek. Bloklar',   icon: Layers,       color: 'text-sky-700',    bg: 'from-sky-50 to-sky-100/50',       hover: 'hover:border-sky-400',    border: 'border-sky-200' },
  { key: 'paftalar',    path: '/mek/paftalar',     label: 'Mek. Paftalar',  icon: FileText,     color: 'text-teal-700',   bg: 'from-teal-50 to-teal-100/50',     hover: 'hover:border-teal-400',   border: 'border-teal-200' },
  { key: 'imalat',      path: '/mek/imalat',       label: 'İmalat Takibi',  icon: Factory,      color: 'text-cyan-700',   bg: 'from-cyan-50 to-cyan-100/50',     hover: 'hover:border-cyan-400',   border: 'border-cyan-200' },
  { key: 'vaziyet',     path: '/mek/vaziyet',      label: 'Vaziyet Planı',  icon: MapPin,       color: 'text-violet-700', bg: 'from-violet-50 to-violet-100/50', hover: 'hover:border-violet-400', border: 'border-violet-200' },
  { key: 'ncr',         path: '/mek/uygunsuzluk',  label: 'Uygunsuzluklar', icon: AlertCircle,  color: 'text-red-700',    bg: 'from-red-50 to-red-100/50',       hover: 'hover:border-red-400',    border: 'border-red-200' },
  { key: 'testler',     path: '/mek/testler',      label: 'Testler',        icon: Gauge,        color: 'text-amber-700',  bg: 'from-amber-50 to-amber-100/50',   hover: 'hover:border-amber-400',  border: 'border-amber-200' },
  { key: 'malzeme-onay',path: '/mek/onay',         label: 'Malzeme Onayı',  icon: ClipboardCheck,color: 'text-emerald-700',bg: 'from-emerald-50 to-emerald-100/50',hover:'hover:border-emerald-400',border:'border-emerald-200' },
  { key: 'mahal',       path: '/mek/mahal-listesi',label: 'Mahal Listesi',  icon: FolderOpen,   color: 'text-lime-700',   bg: 'from-lime-50 to-lime-100/50',     hover: 'hover:border-lime-400',   border: 'border-lime-200' },
  { key: 'sevkiyat',    path: '/mek/sevkiyat',     label: 'Sevkiyat',       icon: Truck,        color: 'text-indigo-700', bg: 'from-indigo-50 to-indigo-100/50', hover: 'hover:border-indigo-400', border: 'border-indigo-200' },
  { key: 'cihazlar',    path: '/mek/cihazlar',     label: 'Cihaz Listesi',  icon: Wrench,       color: 'text-orange-700', bg: 'from-orange-50 to-orange-100/50', hover: 'hover:border-orange-400', border: 'border-orange-200' },
  { key: 'dxf',         path: '/mek/dxf-metraj',   label: 'DXF Metraj ve Konum', icon: Calculator, color: 'text-fuchsia-700', bg: 'from-fuchsia-50 to-fuchsia-100/50', hover: 'hover:border-fuchsia-400', border: 'border-fuchsia-200' },
  { key: 'raporlar',    path: '/mek/raporlar',     label: 'Mek. Raporlar',  icon: FileBarChart, color: 'text-slate-700',  bg: 'from-slate-50 to-slate-100/50',   hover: 'hover:border-slate-400',  border: 'border-slate-200' },
];

export default function SahaProjeBar() {
  const navigate = useNavigate();
  return (
    <section className="mb-6" data-testid="saha-proje-bar">
      <h2 className="text-xs font-bold uppercase tracking-wider text-gray-500 mb-3 px-1">
        Saha &amp; Proje Birarada
      </h2>
      <div className="flex gap-3 overflow-x-auto pb-2 snap-x snap-mandatory sm:grid sm:grid-cols-4 lg:grid-cols-6 xl:grid-cols-12 sm:overflow-visible" data-testid="saha-proje-bar-items">
        {ITEMS.map((it) => {
          const Ico = it.icon;
          return (
            <button
              key={it.key}
              type="button"
              onClick={() => navigate(it.path)}
              className={`shrink-0 sm:shrink snap-start min-w-[150px] sm:min-w-0 text-center p-3 rounded-xl border ${it.border} bg-gradient-to-br ${it.bg} ${it.hover} hover:shadow-md transition-all flex flex-col items-center gap-2`}
              data-testid={`saha-proje-${it.key}`}
              title={it.label}
            >
              <div className="p-2 rounded-lg bg-white/70">
                <Ico className={`h-5 w-5 ${it.color}`} />
              </div>
              <span className="text-xs sm:text-sm font-semibold text-gray-800 leading-tight">{it.label}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
