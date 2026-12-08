/**
 * MakineWidget - Makine takip KPI kartı
 */
import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Truck, ArrowRight, Wrench, AlertCircle, Loader2 } from 'lucide-react';
import api from '@/utils/api';

export default function MakineWidget({ onOzet } = {}) {
  const navigate = useNavigate();
  const [list, setList] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const r = await api.get('/makineler');
        setList(Array.isArray(r.data) ? r.data : []);
      } catch (e) {
        // ignore
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const aktifMakine = list.filter((m) => (m.durum || '').toLowerCase() === 'aktif').length;
  const today = new Date();
  const in30 = new Date();
  in30.setDate(today.getDate() + 30);

  const upcomingMaintenance = list.filter((m) => {
    if (!m.bakim_tarihi) return false;
    const d = new Date(m.bakim_tarihi);
    return d >= today && d <= in30;
  });

  const arizali = list.filter((m) => {
    const d = (m.durum || '').toLowerCase();
    return d === 'arızalı' || d === 'arizali' || d === 'pasif';
  }).length;

  // Mobil Ana Sayfa (PanelAkordeon) için tek satırlık özet ve veri var/yok bilgisi
  useEffect(() => {
    if (loading || !onOzet) return;
    onOzet({ veriVar: list.length > 0, ozet: `${list.length} makine · ${aktifMakine} aktif · ${arizali} arıza/pasif` });
  }, [loading, list, aktifMakine, arizali]);

  return (
    <Card className="p-5 border-l-4 border-l-amber-500 shadow-sm">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-amber-500 to-orange-600 flex items-center justify-center text-white">
            <Truck className="h-5 w-5" />
          </div>
          <div>
            <h3 className="font-semibold text-gray-800">Makine Takip</h3>
            <p className="text-xs text-gray-500">Aktif, bakım ve arıza KPI</p>
          </div>
        </div>
        <Badge variant="outline" className="border-amber-400 text-amber-700">
          Toplam {list.length}
        </Badge>
      </div>

      {loading ? (
        <div className="py-8 flex items-center justify-center"><Loader2 className="h-5 w-5 animate-spin text-gray-400" /></div>
      ) : (
        <div className="grid grid-cols-3 gap-2">
          <div className="bg-emerald-50 rounded-lg p-2.5 text-center">
            <div className="text-2xl font-bold text-emerald-700">{aktifMakine}</div>
            <div className="text-[10px] uppercase text-emerald-700 font-medium">Aktif</div>
          </div>
          <div className="bg-amber-50 rounded-lg p-2.5 text-center">
            <div className="text-2xl font-bold text-amber-700 flex items-center justify-center gap-1">
              <Wrench className="h-4 w-4" /> {upcomingMaintenance.length}
            </div>
            <div className="text-[10px] uppercase text-amber-700 font-medium">Yaklaşan Bakım</div>
          </div>
          <div className="bg-rose-50 rounded-lg p-2.5 text-center">
            <div className="text-2xl font-bold text-rose-700 flex items-center justify-center gap-1">
              <AlertCircle className="h-4 w-4" /> {arizali}
            </div>
            <div className="text-[10px] uppercase text-rose-700 font-medium">Arıza/Pasif</div>
          </div>
        </div>
      )}

      {upcomingMaintenance.length > 0 && (
        <div className="mt-3 bg-amber-50 rounded-lg p-2">
          <p className="text-xs font-semibold text-amber-900 mb-1">Yaklaşan Bakım Tarihleri</p>
          <ul className="text-xs text-amber-800 space-y-0.5">
            {upcomingMaintenance.slice(0, 3).map((m) => (
              <li key={m.id} className="flex justify-between">
                <span className="truncate max-w-[60%]">{m.makine_adi || m.marka_model}</span>
                <span>{m.bakim_tarihi}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <Button size="sm" variant="outline" className="w-full mt-3" onClick={() => navigate('/makineler')}>
        Detaya Git <ArrowRight className="h-3 w-3 ml-1" />
      </Button>
    </Card>
  );
}
