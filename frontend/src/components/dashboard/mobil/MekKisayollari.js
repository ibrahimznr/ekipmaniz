/**
 * MekKisayollari — mobil Ana Sayfa Mekanik Tesisat kısayolları: 4 sütunlu ızgara,
 * en fazla 8 öğe (öncelik sırası mekModulleri.js), "Tümü" ile bütün modüller alttan açılır.
 */
import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { MEK_MODULLERI } from '@/components/mobil/mekModulleri';
import MekModulListesi from '@/components/mobil/MekModulListesi';
import { aktifKullanici, izinVar } from '@/utils/izinler';

export default function MekKisayollari() {
  const navigate = useNavigate();
  const [tumuAcik, setTumuAcik] = useState(false);
  const user = aktifKullanici();
  const moduller = MEK_MODULLERI.filter((m) => izinVar(user, m.izin));
  if (moduller.length === 0) return null;
  const ilk8 = moduller.slice(0, 8);

  return (
    <section aria-labelledby="mek-kisayol-baslik" data-testid="mek-kisayollari">
      <div className="flex items-center justify-between mb-1 px-1">
        <h2 id="mek-kisayol-baslik" className="text-ikincil font-bold uppercase tracking-wider text-gray-500">Mekanik Tesisat</h2>
        <button
          type="button"
          onClick={() => setTumuAcik(true)}
          className="min-h-dokunma px-2 -mr-2 text-govde font-semibold text-blue-700"
          data-testid="mek-kisayol-tumu"
        >
          Tümü
        </button>
      </div>
      <div className="grid grid-cols-4 gap-2 rounded-xl border bg-white p-2 shadow-sm">
        {ilk8.map((m) => {
          const Ico = m.icon;
          return (
            <button
              key={m.key}
              type="button"
              onClick={() => navigate(m.path)}
              className="flex flex-col items-center justify-start gap-1 rounded-lg py-2 min-h-[72px] active:bg-gray-50"
              data-testid={`mek-kisayol-${m.key}`}
            >
              <span className={`w-7 h-7 rounded-md flex items-center justify-center ${m.renk}`}>
                <Ico className="h-[18px] w-[18px]" aria-hidden="true" />
              </span>
              <span className="text-ikincil font-medium text-gray-800 text-center leading-tight tracking-tight line-clamp-2 w-full">
                {m.label}
              </span>
            </button>
          );
        })}
      </div>
      <MekModulListesi acik={tumuAcik} kapat={() => setTumuAcik(false)} />
    </section>
  );
}
