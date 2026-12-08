/**
 * ProjeSecici — mobil üst çubuğun ortasındaki proje adı; dokununca proje listesi alttan açılır.
 * Seçim Ana Sayfa proje filtresiyle ortaktır (utils/seciliProje.js).
 */
import React, { useEffect, useState } from 'react';
import { ChevronDown, Check, Briefcase } from 'lucide-react';
import AltSayfa from '@/components/mobil/AltSayfa';
import api from '@/utils/api';
import { seciliProjeOku, seciliProjeYaz, projeAdi, OLAY } from '@/utils/seciliProje';

export default function ProjeSecici() {
  const [secili, setSecili] = useState(seciliProjeOku);
  const [acik, setAcik] = useState(false);
  const [projeler, setProjeler] = useState(null);

  useEffect(() => {
    const dinle = (e) => setSecili(e.detail || seciliProjeOku());
    window.addEventListener(OLAY, dinle);
    return () => window.removeEventListener(OLAY, dinle);
  }, []);

  useEffect(() => {
    let iptal = false;
    api.get('/projeler')
      .then((r) => { if (!iptal) setProjeler(Array.isArray(r.data) ? r.data : []); })
      .catch(() => { if (!iptal) setProjeler([]); });
    return () => { iptal = true; };
  }, []);

  // Yalnızca kimliği bilinen seçimin adını listeden tamamla
  const gorunenAd = secili.id === 'all'
    ? 'Tüm Projeler'
    : projeAdi((projeler || []).find((p) => p.id === secili.id)) || secili.ad;

  const sec = (p) => {
    const v = p ? seciliProjeYaz(p.id, projeAdi(p)) : seciliProjeYaz('all', 'Tüm Projeler');
    setSecili(v);
    setAcik(false);
  };

  const Satir = ({ id, ad, alt, onClick }) => (
    <li>
      <button
        type="button"
        onClick={onClick}
        className={`w-full min-h-dokunma flex items-center gap-3 py-2 text-left ${secili.id === id ? 'text-blue-700' : 'text-gray-800'}`}
        data-testid={`proje-secici-${id}`}
      >
        <span className="flex-1 min-w-0">
          <span className="block text-govde font-medium truncate">{ad}</span>
          {alt && <span className="block text-ikincil text-gray-500 truncate">{alt}</span>}
        </span>
        {secili.id === id && <Check className="h-5 w-5" aria-hidden="true" />}
      </button>
    </li>
  );

  return (
    <>
      <button
        type="button"
        onClick={() => setAcik(true)}
        className="min-w-0 max-w-full flex items-center justify-center gap-1 rounded-lg px-2 min-h-dokunma text-gray-800 active:bg-gray-100"
        aria-label={`Proje: ${gorunenAd}. Değiştirmek için dokunun`}
        data-testid="ust-cubuk-proje"
      >
        <Briefcase className="h-4 w-4 shrink-0 text-blue-600" aria-hidden="true" />
        <span className="truncate text-govde font-semibold">{gorunenAd}</span>
        <ChevronDown className="h-4 w-4 shrink-0 text-gray-500" aria-hidden="true" />
      </button>
      <AltSayfa acik={acik} kapat={() => setAcik(false)} baslik="Proje seçin" aciklama="Ana Sayfa özetleri bu projeye göre süzülür" testId="proje-secici-sayfa">
        <ul className="divide-y">
          <Satir id="all" ad="Tüm Projeler" onClick={() => sec(null)} />
          {projeler === null && <li className="py-3 text-govde text-gray-500">Projeler yükleniyor…</li>}
          {(projeler || []).map((p) => (
            <Satir key={p.id} id={p.id} ad={projeAdi(p)} alt={p.firma_adi} onClick={() => sec(p)} />
          ))}
        </ul>
      </AltSayfa>
    </>
  );
}
