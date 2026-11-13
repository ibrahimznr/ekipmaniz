/** MekNcrWidget — açık NCR ve termini geçen sayısı. */
import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { AlertCircle, ArrowRight, Loader2, Clock } from 'lucide-react';
import { useDashboardProject } from '@/context/DashboardProjectContext';
import api from '@/utils/api';

export default function MekNcrWidget() {
  const nav = useNavigate();
  const { projectId } = useDashboardProject();
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState({ total: 0, acik: 0, termin_gecen: 0 });

  useEffect(() => {
    setLoading(true);
    const params = projectId && projectId !== 'all' ? { proje_id: projectId } : {};
    api.get('/mek-ncr/stats/summary', { params })
      .then(r => setStats(r.data || {}))
      .catch(() => setStats({ total: 0, acik: 0, termin_gecen: 0 }))
      .finally(() => setLoading(false));
  }, [projectId]);

  return (
    <Card className="p-4" data-testid="mek-ncr-widget">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <div className="p-2 rounded-lg bg-red-100"><AlertCircle className="h-5 w-5 text-red-700" /></div>
          <div><h3 className="font-semibold text-sm">Mekanik Uygunsuzluklar</h3>
          <p className="text-xs text-muted-foreground">Toplam: <b>{stats.total || 0}</b></p></div>
        </div>
        <Button variant="ghost" size="sm" onClick={() => nav('/mek/uygunsuzluk')} data-testid="widget-ncr-open">
          Aç <ArrowRight className="h-3 w-3 ml-1" />
        </Button>
      </div>
      {loading ? <div className="py-4 text-center"><Loader2 className="h-4 w-4 animate-spin mx-auto" /></div> : (
        <div className="grid grid-cols-2 gap-2">
          <div className="p-3 rounded bg-amber-50 border border-amber-200">
            <div className="text-xs text-amber-700">Açık</div>
            <div className="text-2xl font-bold text-amber-900">{stats.acik || 0}</div>
          </div>
          <div className="p-3 rounded bg-red-50 border border-red-200">
            <div className="text-xs text-red-700 flex items-center gap-1"><Clock className="h-3 w-3" />Termini Geçti</div>
            <div className="text-2xl font-bold text-red-900">{stats.termin_gecen || 0}</div>
          </div>
        </div>
      )}
    </Card>
  );
}
