/**
 * MobilHizliIslemler — 4 sütunlu kompakt ızgara, en fazla 8 öğe (kullanıcı "Düzenle" ile seçer).
 */
import React from 'react';
import { useNavigate } from 'react-router-dom';
import { MOBIL_HIZLI_ISLEMLER } from '@/components/dashboard/mobil/mobilPanoTercihleri';

export default function MobilHizliIslemler({ secili = [] }) {
  const navigate = useNavigate();
  const ogeler = secili.map((k) => MOBIL_HIZLI_ISLEMLER.find((i) => i.key === k)).filter(Boolean);
  if (ogeler.length === 0) return null;

  return (
    <section aria-labelledby="hizli-islem-baslik" data-testid="mobil-hizli-islemler">
      <h2 id="hizli-islem-baslik" className="text-ikincil font-bold uppercase tracking-wider text-gray-500 mb-2 px-1">Hızlı İşlemler</h2>
      <div className="grid grid-cols-4 gap-2 rounded-xl border bg-white p-2 shadow-sm">
        {ogeler.map((it) => {
          const Ico = it.icon;
          return (
            <button
              key={it.key}
              type="button"
              onClick={() => navigate(it.to)}
              className="flex flex-col items-center justify-start gap-1 rounded-lg py-2 min-h-[72px] active:bg-gray-50"
              data-testid={`mobil-hizli-${it.key}`}
            >
              <span className={`w-7 h-7 rounded-md bg-gradient-to-br ${it.renk} flex items-center justify-center text-white`}>
                <Ico className="h-[18px] w-[18px]" aria-hidden="true" />
              </span>
              <span className="text-ikincil font-medium text-gray-800 text-center leading-tight line-clamp-2 w-full px-0.5">{it.label}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
