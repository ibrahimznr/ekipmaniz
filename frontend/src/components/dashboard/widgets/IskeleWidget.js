/**
 * IskeleWidget - İskele bileşenleri ve cephe iskeleleri özeti
 */
import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Building2, ArrowRight, CheckCircle2, AlertTriangle, Loader2 } from 'lucide-react';
import { useDashboardProject } from '@/context/DashboardProjectContext';
import api from '@/utils/api';

export default function IskeleWidget({ onOzet } = {}) {
  const navigate = useNavigate();
  const { projectId } = useDashboardProject();
  const [stats, setStats] = useState(null);
  const [cepheList, setCepheList] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    (async () => {
      try {
        const iskeleParams = { proje_id: projectId && projectId !== 'all' ? projectId : 'all' };
        const [s, c] = await Promise.all([
          api.get('/iskele-bilesenleri/stats/filtered', { params: iskeleParams }).catch(() => ({ data: null })),
          api.get('/cephe-iskeleleri').catch(() => ({ data: [] })),
        ]);
        setStats(s.data);
        const cepheAll = Array.isArray(c.data) ? c.data : [];
        const filteredCephe = projectId && projectId !== 'all'
          ? cepheAll.filter((x) => x.proje_id === projectId)
          : cepheAll;
        setCepheList(filteredCephe);
      } finally {
        setLoading(false);
      }
    })();
  }, [projectId]);

  const totalAlan = cepheList.reduce((s, x) => s + (Number(x.alan_m2) || 0), 0);
  const uygunOran = stats && stats.toplam ? Math.round((stats.uygun / stats.toplam) * 100) : 0;

  // Mobil Ana Sayfa (PanelAkordeon) için tek satırlık özet ve veri var/yok bilgisi
  useEffect(() => {
    if (loading || !onOzet) return;
    const t = stats?.toplam ?? 0;
    onOzet({ veriVar: t > 0 || cepheList.length > 0, ozet: `İskele: ${t} bileşen, %${uygunOran} uygun${cepheList.length ? ` · ${cepheList.length} cephe` : ''}` });
  }, [loading, stats, cepheList, uygunOran]);

  return (
    <Card className="p-5 border-l-4 border-l-indigo-500 shadow-sm">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-indigo-500 to-indigo-700 flex items-center justify-center text-white">
            <Building2 className="h-5 w-5" />
          </div>
          <div>
            <h3 className="font-semibold text-gray-800">İskele Modülleri</h3>
            <p className="text-xs text-gray-500">Bileşen stoğu + cephe iskelesi</p>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="py-8 flex items-center justify-center"><Loader2 className="h-5 w-5 animate-spin text-gray-400" /></div>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <Stat label="Toplam Bileşen" value={stats?.toplam ?? 0} accent="indigo" />
          <Stat label="Uygun" value={stats?.uygun ?? 0} accent="emerald" icon={CheckCircle2} />
          <Stat label="Uygun Değil" value={stats?.uygun_degil ?? 0} accent="rose" icon={AlertTriangle} />
          <Stat label="Cephe (m²)" value={Math.round(totalAlan).toLocaleString('tr-TR')} accent="cyan" />
        </div>
      )}

      <div className="mt-3 bg-indigo-50 rounded-lg p-2 text-center">
        <span className="text-xs text-indigo-800">
          Genel Uygunluk Oranı: <b className="text-indigo-900">%{uygunOran}</b>
        </span>
      </div>

      <div className="flex gap-2 mt-3">
        <Button size="sm" variant="outline" className="flex-1" onClick={() => navigate('/iskele-bilesenleri')}>
          Bileşenler <ArrowRight className="h-3 w-3 ml-1" />
        </Button>
        <Button size="sm" variant="outline" className="flex-1" onClick={() => navigate('/cephe-iskeleleri')}>
          Cephe <ArrowRight className="h-3 w-3 ml-1" />
        </Button>
      </div>
    </Card>
  );
}

function Stat({ label, value, accent = 'blue', icon: Icon }) {
  const colorMap = {
    indigo: 'bg-indigo-50 text-indigo-800',
    emerald: 'bg-emerald-50 text-emerald-800',
    rose: 'bg-rose-50 text-rose-800',
    cyan: 'bg-cyan-50 text-cyan-800',
  };
  return (
    <div className={`rounded-lg p-2 ${colorMap[accent] || colorMap.indigo}`}>
      <div className="flex items-center justify-between">
        <span className="text-[10px] uppercase font-medium opacity-75">{label}</span>
        {Icon && <Icon className="h-3.5 w-3.5" />}
      </div>
      <div className="text-lg font-bold">{value}</div>
    </div>
  );
}
