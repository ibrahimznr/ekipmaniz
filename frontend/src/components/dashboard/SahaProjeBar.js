/**
 * SahaProjeBar — "Saha & Proje Birarada": Mekanik Tesisat modüllerine hızlı erişim (masaüstü Ana Sayfa).
 * Dashboard'da Hızlı İşlemler ile Teknik İş Panelleri arasına yerleşir.
 *
 * Sıra ve izinler mobil kısayollarla aynıdır (components/mobil/mekModulleri.js). İlk ILK_SAYI modül
 * görünür; kalanlar "Daha fazla göster" ile açılır. Açık/kapalı tercihi tarayıcıda hatırlanır.
 */
import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { MEK_MODULLERI } from '@/components/mobil/mekModulleri';
import { aktifKullanici, izinVar } from '@/utils/izinler';

const ILK_SAYI = 5;
const TERCIH_ANAHTARI = 'sahaProjeBar.tumuAcik';

// Masaüstü etiketleri ve renkleri (yol → görünüm); test kimlikleri eski anahtarlarla korunur
const GORUNUM = {
  '/mek/bloklar':       { key: 'bloklar',      label: 'Mek. Bloklar',        color: 'text-sky-700',     bg: 'from-sky-50 to-sky-100/50',         hover: 'hover:border-sky-400',     border: 'border-sky-200' },
  '/mek/paftalar':      { key: 'paftalar',     label: 'Mek. Paftalar',       color: 'text-teal-700',    bg: 'from-teal-50 to-teal-100/50',       hover: 'hover:border-teal-400',    border: 'border-teal-200' },
  '/mek/imalat':        { key: 'imalat',       label: 'İmalat Takibi',       color: 'text-cyan-700',    bg: 'from-cyan-50 to-cyan-100/50',       hover: 'hover:border-cyan-400',    border: 'border-cyan-200' },
  '/mek/vaziyet':       { key: 'vaziyet',      label: 'Vaziyet Planı',       color: 'text-violet-700',  bg: 'from-violet-50 to-violet-100/50',   hover: 'hover:border-violet-400',  border: 'border-violet-200' },
  '/mek/uygunsuzluk':   { key: 'ncr',          label: 'Uygunsuzluklar',      color: 'text-red-700',     bg: 'from-red-50 to-red-100/50',         hover: 'hover:border-red-400',     border: 'border-red-200' },
  '/mek/testler':       { key: 'testler',      label: 'Testler',             color: 'text-amber-700',   bg: 'from-amber-50 to-amber-100/50',     hover: 'hover:border-amber-400',   border: 'border-amber-200' },
  '/mek/onay':          { key: 'malzeme-onay', label: 'Malzeme Onayı',       color: 'text-emerald-700', bg: 'from-emerald-50 to-emerald-100/50', hover: 'hover:border-emerald-400', border: 'border-emerald-200' },
  '/mek/mahal-listesi': { key: 'mahal',        label: 'Mahal Listesi',       color: 'text-lime-700',    bg: 'from-lime-50 to-lime-100/50',       hover: 'hover:border-lime-400',    border: 'border-lime-200' },
  '/mek/sevkiyat':      { key: 'sevkiyat',     label: 'Sevkiyat',            color: 'text-indigo-700',  bg: 'from-indigo-50 to-indigo-100/50',   hover: 'hover:border-indigo-400',  border: 'border-indigo-200' },
  '/mek/cihazlar':      { key: 'cihazlar',     label: 'Cihaz Listesi',       color: 'text-orange-700',  bg: 'from-orange-50 to-orange-100/50',   hover: 'hover:border-orange-400',  border: 'border-orange-200' },
  '/mek/dxf-metraj':    { key: 'dxf',          label: 'DXF Metraj ve Konum', color: 'text-fuchsia-700', bg: 'from-fuchsia-50 to-fuchsia-100/50', hover: 'hover:border-fuchsia-400', border: 'border-fuchsia-200' },
  '/mek/raporlar':      { key: 'raporlar',     label: 'Mek. Raporlar',       color: 'text-slate-700',   bg: 'from-slate-50 to-slate-100/50',     hover: 'hover:border-slate-400',   border: 'border-slate-200' },
};
const VARSAYILAN_GORUNUM = { color: 'text-gray-700', bg: 'from-gray-50 to-gray-100/50', hover: 'hover:border-gray-400', border: 'border-gray-200' };

const tercihOku = () => {
  try { return localStorage.getItem(TERCIH_ANAHTARI) === '1'; } catch { return false; }
};

export default function SahaProjeBar() {
  const navigate = useNavigate();
  const [tumuAcik, setTumuAcik] = useState(tercihOku);
  const user = aktifKullanici();
  const moduller = MEK_MODULLERI.filter((m) => izinVar(user, m.izin)).map((m) => ({
    ...VARSAYILAN_GORUNUM, key: m.key, label: m.uzun, ...GORUNUM[m.path], path: m.path, icon: m.icon,
  }));
  if (moduller.length === 0) return null;

  const gizliSayisi = Math.max(0, moduller.length - ILK_SAYI);
  const gorunen = tumuAcik ? moduller : moduller.slice(0, ILK_SAYI);

  const degistir = () => {
    const yeni = !tumuAcik;
    setTumuAcik(yeni);
    try { localStorage.setItem(TERCIH_ANAHTARI, yeni ? '1' : '0'); } catch { /* özel mod */ }
  };

  return (
    <section className="mb-6" aria-labelledby="saha-proje-baslik" data-testid="saha-proje-bar">
      <div className="flex items-center justify-between mb-3 px-1">
        <h2 id="saha-proje-baslik" className="text-xs font-bold uppercase tracking-wider text-gray-500">
          Saha &amp; Proje Birarada
        </h2>
        {gizliSayisi > 0 && (
          <button
            type="button"
            onClick={degistir}
            aria-expanded={tumuAcik}
            aria-controls="saha-proje-bar-items"
            className="inline-flex items-center gap-1 rounded-lg px-3 min-h-dokunma md:min-h-0 md:py-1.5 text-sm font-semibold text-blue-700 hover:bg-blue-50"
            data-testid="saha-proje-daha-fazla"
          >
            {tumuAcik ? (
              <>Daha az göster <ChevronUp className="h-4 w-4" aria-hidden="true" /></>
            ) : (
              <>Daha fazla göster ({gizliSayisi}) <ChevronDown className="h-4 w-4" aria-hidden="true" /></>
            )}
          </button>
        )}
      </div>
      <div id="saha-proje-bar-items" className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3" data-testid="saha-proje-bar-items">
        {gorunen.map((it) => {
          const Ico = it.icon;
          return (
            <button
              key={it.key}
              type="button"
              onClick={() => navigate(it.path)}
              className={`min-h-[96px] text-center p-3 rounded-xl border ${it.border} bg-gradient-to-br ${it.bg} ${it.hover} hover:shadow-md transition-all flex flex-col items-center justify-center gap-2`}
              data-testid={`saha-proje-${it.key}`}
              title={it.label}
            >
              <div className="p-2 rounded-lg bg-white/70">
                <Ico className={`h-5 w-5 ${it.color}`} aria-hidden="true" />
              </div>
              <span className="text-sm font-semibold text-gray-800 leading-tight">{it.label}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
