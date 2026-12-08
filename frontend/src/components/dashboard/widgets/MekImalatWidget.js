/**
 * MekImalatWidget — Mekanik İmalat İlerlemesi: blok bazlı ortalama yüzde + son 7 gün kayıt.
 */
import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Factory, ArrowRight, Loader2, TrendingUp } from 'lucide-react';
import { useDashboardProject } from '@/context/DashboardProjectContext';
import api from '@/utils/api';

export default function MekImalatWidget({ onOzet } = {}) {
  const navigate = useNavigate();
  const { projectId } = useDashboardProject();
  const [loading, setLoading] = useState(true);
  const [bloklar, setBloklar] = useState([]);
  const [ilerleme, setIlerleme] = useState([]);
  const [son7Count, setSon7Count] = useState(0);

  useEffect(() => {
    if (!projectId || projectId === 'all') { setLoading(false); return; }
    setLoading(true);
    (async () => {
      try {
        const [b, i, k] = await Promise.all([
          api.get('/mek/bloklar', { params: { proje_id: projectId } }).catch(() => ({ data: [] })),
          api.get('/mek-imalat/ilerleme', { params: { proje_id: projectId } }).catch(() => ({ data: [] })),
          api.get('/mek-imalat/kayitlar', {
            params: {
              proje_id: projectId,
              tarih_from: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString(),
            },
          }).catch(() => ({ data: [] })),
        ]);
        setBloklar(b.data || []);
        setIlerleme(i.data || []);
        setSon7Count((k.data || []).length);
      } finally { setLoading(false); }
    })();
  }, [projectId]);

  const bloklarCombined = bloklar.map(b => {
    const il = ilerleme.find(x => x.blok_id === b.id);
    return { ...b, pct: il?.ort_yuzde || 0, kayit: il?.toplam_kayit || 0 };
  }).slice(0, 6);

  const colorPct = (p) => p >= 75 ? 'bg-emerald-500' : p >= 25 ? 'bg-amber-400' : p > 0 ? 'bg-orange-400' : 'bg-slate-300';

  // Mobil Ana Sayfa (PanelAkordeon) için tek satırlık özet ve veri var/yok bilgisi
  useEffect(() => {
    if (loading || !onOzet) return;
    onOzet({ veriVar: bloklar.length > 0, ozet: `${bloklar.length} blok · son 7 gün ${son7Count} kayıt` });
  }, [loading, bloklar, son7Count]);

  return (
    <Card className="p-4" data-testid="mek-imalat-widget">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <div className="p-2 rounded-lg bg-cyan-100"><Factory className="h-5 w-5 text-cyan-700" /></div>
          <div>
            <h3 className="font-semibold text-sm">Mekanik İmalat İlerlemesi</h3>
            <p className="text-xs text-muted-foreground">Son 7 gün: <b>{son7Count}</b> kayıt</p>
          </div>
        </div>
        <Button variant="ghost" size="sm" onClick={() => navigate('/mek/imalat')} data-testid="widget-imalat-open">
          Aç <ArrowRight className="h-3 w-3 ml-1" />
        </Button>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-6"><Loader2 className="h-5 w-5 animate-spin" /></div>
      ) : bloklarCombined.length === 0 ? (
        <p className="text-xs text-muted-foreground text-center py-4">Henüz blok yok veya proje seçin.</p>
      ) : (
        <div className="space-y-2">
          {bloklarCombined.map(b => (
            <div key={b.id}>
              <div className="flex items-center justify-between text-xs mb-0.5">
                <span className="font-medium">{b.blok_adi}</span>
                <span className="text-slate-500">%{Math.round(b.pct)} • {b.kayit} kayıt</span>
              </div>
              <div className="h-2 bg-slate-200 rounded overflow-hidden">
                <div className={`h-full ${colorPct(b.pct)} transition-all`} style={{ width: `${Math.max(2, b.pct)}%` }} />
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
