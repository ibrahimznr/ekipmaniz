/**
 * MekModulListesi — kullanıcının görebildiği tüm Mekanik modülleri (alttan açılan listede).
 */
import React from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import AltSayfa from '@/components/mobil/AltSayfa';
import { MEK_MODULLERI } from '@/components/mobil/mekModulleri';
import { aktifKullanici, izinVar } from '@/utils/izinler';

export default function MekModulListesi({ acik, kapat }) {
  const navigate = useNavigate();
  const location = useLocation();
  const user = aktifKullanici();
  const moduller = MEK_MODULLERI.filter((m) => izinVar(user, m.izin));

  return (
    <AltSayfa acik={acik} kapat={kapat} baslik="Mekanik Tesisat" aciklama="Tüm modüller" testId="mek-modul-listesi">
      {moduller.length === 0 ? (
        <p className="text-govde text-gray-500 py-2">Mekanik modüllerine erişim yetkiniz yok.</p>
      ) : (
        <ul className="divide-y">
          {moduller.map((m) => {
            const Ico = m.icon;
            const aktif = location.pathname.startsWith(m.path);
            return (
              <li key={m.key}>
                <button
                  type="button"
                  onClick={() => { kapat(); navigate(m.path); }}
                  className={`w-full min-h-dokunma flex items-center gap-3 py-2 text-left ${aktif ? 'text-blue-700 font-semibold' : 'text-gray-800'}`}
                  data-testid={`mek-modul-${m.key}`}
                >
                  <span className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${m.renk}`}>
                    <Ico className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <span className="flex-1 text-govde">{m.uzun}</span>
                  <ChevronRight className="h-5 w-5 text-gray-400" aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </AltSayfa>
  );
}
