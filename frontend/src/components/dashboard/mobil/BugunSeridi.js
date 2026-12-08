/**
 * BugunSeridi — mobil Ana Sayfa "Bugün": kullanıcıya iş düşen özet kartlar (2 sütun).
 * Açık NCR · Kontrol bekleyen NCR · Belge süresi dolan · Senkronize edilmemiş kayıt (varsa).
 * Yetkisi olmayan kart gösterilmez; dokununca ilgili listeye gider.
 */
import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, ClipboardCheck, FileWarning, CloudOff } from 'lucide-react';
import api from '@/utils/api';
import { useDashboardProject } from '@/context/DashboardProjectContext';
import { aktifKullanici, izinVar } from '@/utils/izinler';

const sayi = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

function Kart({ etiket, deger, simge: Simge, renk, onClick, testId }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="min-h-[84px] rounded-xl border bg-white p-3 text-left shadow-sm active:bg-gray-50 flex flex-col justify-between"
      data-testid={testId}
    >
      <span className="flex items-center justify-between gap-2">
        <span className={`text-[28px] leading-none font-bold ${deger ? renk.sayi : 'text-gray-400'}`}>
          {deger === null ? '–' : deger}
        </span>
        <span className={`w-8 h-8 rounded-lg flex items-center justify-center ${renk.simge}`}>
          <Simge className="h-[18px] w-[18px]" aria-hidden="true" />
        </span>
      </span>
      <span className="mt-2 text-etiket font-medium text-gray-700 leading-tight">{etiket}</span>
    </button>
  );
}

export default function BugunSeridi() {
  const navigate = useNavigate();
  const { projectId } = useDashboardProject();
  const user = aktifKullanici();
  const ncrGor = izinVar(user, 'mek_ncr_view');
  const onayGor = izinVar(user, 'mek_onay_view');
  const [ncr, setNcr] = useState(null);
  const [belge, setBelge] = useState(null);
  const [bekleyen, setBekleyen] = useState(0);

  useEffect(() => {
    const params = projectId && projectId !== 'all' ? { proje_id: projectId } : {};
    let iptal = false;
    if (ncrGor) {
      api.get('/mek-ncr/stats/summary', { params })
        .then((r) => { if (!iptal) setNcr(r.data || {}); })
        .catch(() => { if (!iptal) setNcr({}); });
    }
    if (onayGor) {
      api.get('/mek/onay/belge-ozet', { params })
        .then((r) => { if (!iptal) setBelge(r.data || {}); })
        .catch(() => { if (!iptal) setBelge({}); });
    }
    return () => { iptal = true; };
  }, [projectId, ncrGor, onayGor]);

  // Çevrimdışı kuyruk: bekleyen (sunucuya gönderilmemiş) işlemler
  useEffect(() => {
    let iptal = false;
    import('@/services/offlineDB')
      .then(({ countPendingOps }) => countPendingOps())
      .then((n) => { if (!iptal) setBekleyen(Number(n) || 0); })
      .catch(() => {});
    const dinle = (e) => setBekleyen(Number(e.detail) || 0);
    window.addEventListener('ekipmaniz:pending-count', dinle);
    return () => { iptal = true; window.removeEventListener('ekipmaniz:pending-count', dinle); };
  }, []);

  const projeParam = projectId && projectId !== 'all' ? `&proje_id=${encodeURIComponent(projectId)}` : '';
  const acik = sayi(ncr?.acik);
  const kontrol = sayi(ncr?.kontrol_bekliyor);
  const acikNet = acik !== null && kontrol !== null ? acik - kontrol : acik;

  const kartlar = [];
  if (ncrGor) {
    kartlar.push(
      <Kart key="acik" testId="bugun-acik-ncr" etiket="Açık NCR" deger={ncr ? acikNet : null}
        simge={AlertCircle} renk={{ sayi: 'text-red-700', simge: 'bg-red-50 text-red-600' }}
        onClick={() => navigate(`/mek/uygunsuzluk?durum=Acik${projeParam}`)} />,
      <Kart key="kontrol" testId="bugun-kontrol-ncr" etiket="Kontrol bekleyen NCR" deger={ncr ? kontrol : null}
        simge={ClipboardCheck} renk={{ sayi: 'text-amber-700', simge: 'bg-amber-50 text-amber-600' }}
        onClick={() => navigate(`/mek/uygunsuzluk?durum=KontrolBekliyor${projeParam}`)} />
    );
  }
  if (onayGor) {
    kartlar.push(
      <Kart key="belge" testId="bugun-belge" etiket="Belge süresi dolan" deger={belge ? sayi(belge.belge_dolmus) : null}
        simge={FileWarning} renk={{ sayi: 'text-orange-700', simge: 'bg-orange-50 text-orange-600' }}
        onClick={() => navigate('/mek/onay/belge-takibi')} />
    );
  }
  if (bekleyen > 0) {
    kartlar.push(
      <Kart key="senkron" testId="bugun-senkron" etiket="Senkronize edilmemiş kayıt" deger={bekleyen}
        simge={CloudOff} renk={{ sayi: 'text-slate-800', simge: 'bg-slate-100 text-slate-600' }}
        onClick={() => navigate('/ayarlar')} />
    );
  }

  if (kartlar.length === 0) return null;
  return (
    <section aria-labelledby="bugun-baslik" data-testid="bugun-seridi">
      <h2 id="bugun-baslik" className="text-ikincil font-bold uppercase tracking-wider text-gray-500 mb-2 px-1">Bugün</h2>
      <div className="grid grid-cols-2 gap-3">{kartlar}</div>
    </section>
  );
}
