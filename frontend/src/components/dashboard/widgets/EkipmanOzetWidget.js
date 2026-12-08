/**
 * EkipmanOzetWidget - Kompakt ekipman kontrol özeti
 */
import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { FileText, ArrowRight, CheckCircle2, XCircle, Calendar, Loader2 } from 'lucide-react';
import { useDashboardProject } from '@/context/DashboardProjectContext';
import api from '@/utils/api';

export default function EkipmanOzetWidget({ onOzet } = {}) {
  const navigate = useNavigate();
  const { projectId } = useDashboardProject();
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    (async () => {
      try {
        const params = projectId && projectId !== 'all' ? { project_id: projectId } : {};
        const r = await api.get('/dashboard/stats', { params });
        setStats(r.data);
      } catch (e) {
        // ignore
      } finally {
        setLoading(false);
      }
    })();
  }, [projectId]);

  // Mobil Ana Sayfa (PanelAkordeon) için tek satırlık özet ve veri var/yok bilgisi
  useEffect(() => {
    if (loading || !onOzet) return;
    const t = stats?.total_raporlar ?? 0;
    onOzet({ veriVar: t > 0, ozet: `${t} rapor · ${stats?.uygun_count ?? 0} uygun · ${stats?.uygun_degil_count ?? 0} uygun değil` });
  }, [loading, stats]);

  return (
    <Card className="p-5 border-l-4 border-l-blue-500 shadow-sm">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-blue-500 to-blue-700 flex items-center justify-center text-white">
            <FileText className="h-5 w-5" />
          </div>
          <div>
            <h3 className="font-semibold text-gray-800">Ekipman Kontrol Özeti</h3>
            <p className="text-xs text-gray-500">Rapor durumu ve uyarılar</p>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="py-8 flex items-center justify-center"><Loader2 className="h-5 w-5 animate-spin text-gray-400" /></div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2">
            <div className="bg-blue-50 rounded-lg p-2.5">
              <div className="text-xs uppercase text-blue-700 font-medium">Toplam</div>
              <div className="text-2xl font-bold text-blue-900">{stats?.total_raporlar ?? 0}</div>
            </div>
            <div className="bg-purple-50 rounded-lg p-2.5">
              <div className="text-xs uppercase text-purple-700 font-medium">Bu Ay</div>
              <div className="text-2xl font-bold text-purple-900">{stats?.monthly_raporlar ?? 0}</div>
            </div>
            <div className="bg-emerald-50 rounded-lg p-2.5 flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 text-emerald-600" />
              <div>
                <div className="text-[11px] text-emerald-700 uppercase">Uygun</div>
                <div className="text-lg font-bold text-emerald-900">{stats?.uygun_count ?? 0}</div>
              </div>
            </div>
            <div className="bg-rose-50 rounded-lg p-2.5 flex items-center gap-2">
              <XCircle className="h-5 w-5 text-rose-600" />
              <div>
                <div className="text-[11px] text-rose-700 uppercase">Uygun Değil</div>
                <div className="text-lg font-bold text-rose-900">{stats?.uygun_degil_count ?? 0}</div>
              </div>
            </div>
          </div>
          {(stats?.expiring_30_days > 0 || stats?.expired_count > 0) && (
            <div className="mt-3 bg-amber-50 rounded-lg p-2 flex items-center gap-2">
              <Calendar className="h-4 w-4 text-amber-700" />
              <span className="text-xs text-amber-800">
                30 gün içinde: <b>{stats?.expiring_30_days ?? 0}</b> • Süresi geçen: <b>{stats?.expired_count ?? 0}</b>
              </span>
            </div>
          )}
        </>
      )}

      <Button size="sm" variant="outline" className="w-full mt-3" onClick={() => navigate('/raporlar')}>
        Raporlara Git <ArrowRight className="h-3 w-3 ml-1" />
      </Button>
    </Card>
  );
}
