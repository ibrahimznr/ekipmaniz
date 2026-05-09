/**
 * CekilisKombinasyonWidget - Son çekilişler ve kombinasyonlar
 */
import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Trophy, Dices, ArrowRight, Loader2 } from 'lucide-react';
import api from '@/utils/api';

export default function CekilisKombinasyonWidget() {
  const navigate = useNavigate();
  const [draws, setDraws] = useState([]);
  const [comboStats, setComboStats] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const [d, c] = await Promise.all([
          api.get('/draws').catch(() => ({ data: [] })),
          api.get('/kombinasyonlar/stats').catch(() => ({ data: null })),
        ]);
        const list = Array.isArray(d.data) ? d.data : (d.data?.items || []);
        setDraws(list.slice(0, 3));
        setComboStats(c.data);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  return (
    <Card className="p-5 border-l-4 border-l-purple-500 shadow-sm bg-gradient-to-br from-white to-purple-50">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-purple-500 to-fuchsia-600 flex items-center justify-center text-white">
            <Trophy className="h-5 w-5" />
          </div>
          <div>
            <h3 className="font-semibold text-gray-800">Şans Topu & Çekilişler</h3>
            <p className="text-xs text-gray-500">Son kombinasyonlar ve sonuçlar</p>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="py-8 flex items-center justify-center"><Loader2 className="h-5 w-5 animate-spin text-gray-400" /></div>
      ) : (
        <div className="space-y-3">
          <div className="bg-yellow-50 rounded-lg p-3 border border-yellow-200">
            <div className="flex items-center justify-between mb-1">
              <span className="text-xs font-bold text-yellow-800 uppercase flex items-center gap-1">
                <Dices className="h-3.5 w-3.5" /> Kombinasyon İstatistik
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 mt-2">
              <div className="text-center">
                <div className="text-lg font-bold text-yellow-900">
                  {(comboStats?.total_combinations ?? 0).toLocaleString('tr-TR')}
                </div>
                <div className="text-[10px] text-yellow-700 uppercase">Toplam</div>
              </div>
              <div className="text-center">
                <div className="text-lg font-bold text-amber-900">
                  {(comboStats?.unique_five_combos ?? 0).toLocaleString('tr-TR')}
                </div>
                <div className="text-[10px] text-amber-700 uppercase">5'li Tekil</div>
              </div>
            </div>
          </div>

          <div className="bg-purple-50 rounded-lg p-3 border border-purple-200">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-bold text-purple-800 uppercase">Son Çekilişler</span>
              <Badge variant="outline" className="border-purple-300 text-purple-700">{draws.length}</Badge>
            </div>
            {draws.length === 0 ? (
              <p className="text-xs text-gray-500 italic">Henüz çekiliş yok.</p>
            ) : (
              <ul className="space-y-1">
                {draws.map((d) => (
                  <li key={d.id} className="flex items-center justify-between text-sm">
                    <span className="text-gray-700 truncate max-w-[60%]">{d.title || d.draw_name || 'Adsiz'}</span>
                    <Badge variant="outline" className="text-[10px]">{d.status || 'aktif'}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      <div className="flex gap-2 mt-3">
        <Button size="sm" variant="outline" className="flex-1 border-purple-300 text-purple-700 hover:bg-purple-50" onClick={() => navigate('/cekilis')}>
          Çekilişler <ArrowRight className="h-3 w-3 ml-1" />
        </Button>
        <Button size="sm" variant="outline" className="flex-1 border-amber-300 text-amber-700 hover:bg-amber-50" onClick={() => navigate('/sans-topu-tahmin')}>
          Şans Topu <ArrowRight className="h-3 w-3 ml-1" />
        </Button>
      </div>
    </Card>
  );
}
