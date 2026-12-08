/**
 * EkstralarKarti — mobil Ana Sayfa'nın en altında tek kart: Çekiliş, Kelime, Hafıza, Bir İşlem
 * (yalnızca platform yöneticisi; masaüstündeki "Kişisel Gelişim & Eğlence" bölümünün mobil karşılığı).
 */
import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Trophy, BookOpen, Brain, Calculator, Trash2 } from 'lucide-react';

const OGELER = [
  { key: 'cekilis', label: 'Çekiliş', icon: Trophy, to: '/cekilis', renk: 'text-purple-700 bg-purple-50' },
  { key: 'kelime', label: 'Kelime', icon: BookOpen, to: '/kelime-havuzu', renk: 'text-rose-700 bg-rose-50' },
  { key: 'hafiza', label: 'Hafıza', icon: Brain, to: '/zeka-oyunu', renk: 'text-fuchsia-700 bg-fuchsia-50' },
  { key: 'birIslem', label: 'Bir İşlem', icon: Calculator, to: '/bir-islem', renk: 'text-amber-700 bg-amber-50' },
];

export default function EkstralarKarti() {
  const navigate = useNavigate();
  return (
    <section aria-labelledby="ekstralar-baslik" className="rounded-xl border bg-white p-2 shadow-sm" data-testid="mobil-ekstralar">
      <h2 id="ekstralar-baslik" className="text-ikincil font-bold uppercase tracking-wider text-gray-500 px-1 pt-1 pb-2">Ekstralar</h2>
      <div className="grid grid-cols-4 gap-2">
        {OGELER.map((o) => {
          const Ico = o.icon;
          return (
            <button key={o.key} type="button" onClick={() => navigate(o.to)}
              className="flex flex-col items-center gap-1 rounded-lg py-2 min-h-[72px] active:bg-gray-50"
              data-testid={`mobil-ekstra-${o.key}`}>
              <span className={`w-7 h-7 rounded-md flex items-center justify-center ${o.renk}`}>
                <Ico className="h-[18px] w-[18px]" aria-hidden="true" />
              </span>
              <span className="text-ikincil font-medium text-gray-800 text-center leading-tight">{o.label}</span>
            </button>
          );
        })}
      </div>
      <button type="button" onClick={() => navigate('/admin/trash')}
        className="mt-1 w-full min-h-dokunma flex items-center justify-center gap-2 rounded-lg text-govde text-gray-600 active:bg-gray-50"
        data-testid="mobil-cop-kutusu">
        <Trash2 className="h-4 w-4" aria-hidden="true" /> Geri Dönüşüm Kutusu
      </button>
    </section>
  );
}
