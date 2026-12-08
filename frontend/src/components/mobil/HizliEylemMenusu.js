/**
 * HizliEylemMenusu — alt menüdeki "+" düğmesinin açtığı eylem listesi.
 * Kullanıcının oluşturma (*_create) yetkisi olmayan eylemler listelenmez.
 */
import React from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, Factory, Plus, ChevronRight } from 'lucide-react';
import AltSayfa from '@/components/mobil/AltSayfa';
import { aktifKullanici, izinVar } from '@/utils/izinler';

// Not: "Fotoğraflı rapor" ve "Yeni talep" için uygulamada ayrı bir modül yok; modül eklendiğinde
// buraya { key, label, aciklama, icon, izin, git } satırı eklemek yeterli.
export const HIZLI_EYLEMLER = [
  { key: 'ncr', label: 'Yeni NCR', aciklama: 'Uygunsuzluk kaydı aç', icon: AlertCircle, renk: 'bg-red-50 text-red-700', izin: 'mek_ncr_create', git: (nav) => nav('/mek/uygunsuzluk/yeni') },
  { key: 'imalat', label: 'İmalat ilerlemesi gir', aciklama: 'İmalat matrisinde iş kalemi işaretle', icon: Factory, renk: 'bg-cyan-50 text-cyan-700', izin: 'mek_imalat_create', git: (nav) => nav('/mek/imalat') },
  { key: 'ekipman', label: 'Yeni ekipman', aciklama: 'Ekipman muayene raporu (fotoğraflı)', icon: Plus, renk: 'bg-blue-50 text-blue-700', izin: 'rapor_create', git: (nav) => nav('/raporlar', { state: { openNewRaporModal: true } }) },
];

export const izinliHizliEylemler = (user = aktifKullanici()) => HIZLI_EYLEMLER.filter((e) => izinVar(user, e.izin));

export default function HizliEylemMenusu({ acik, kapat }) {
  const navigate = useNavigate();
  const eylemler = izinliHizliEylemler();

  return (
    <AltSayfa acik={acik} kapat={kapat} baslik="Hızlı Eylem" testId="hizli-eylem-menusu">
      <ul className="space-y-2">
        {eylemler.map((e) => {
          const Ico = e.icon;
          return (
            <li key={e.key}>
              <button
                type="button"
                onClick={() => { kapat(); e.git(navigate); }}
                className="w-full min-h-[56px] flex items-center gap-3 rounded-xl border bg-white px-3 py-2 text-left active:bg-gray-50"
                data-testid={`hizli-eylem-${e.key}`}
              >
                <span className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${e.renk}`}>
                  <Ico className="h-5 w-5" aria-hidden="true" />
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block text-govde font-semibold text-gray-900">{e.label}</span>
                  <span className="block text-ikincil text-gray-500">{e.aciklama}</span>
                </span>
                <ChevronRight className="h-5 w-5 text-gray-400" aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ul>
    </AltSayfa>
  );
}
