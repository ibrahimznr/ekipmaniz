/**
 * CekilisWidget - Son çekilişler özeti
 */
import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Trophy, ArrowRight, Loader2 } from 'lucide-react';
import api from '@/utils/api';

export default function CekilisWidget() {
  const navigate = useNavigate();
  const [draws, setDraws] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const d = await api.get('/draws').catch(() => ({ data: [] }));
        const list = Array.isArray(d.data) ? d.data : (d.data?.items || []);
        setDraws(list.slice(0, 5));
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
            <h3 className="font-semibold text-gray-800">Çekilişler</h3>
            <p className="text-xs text-gray-500">Son çekiliş sonuçları</p>
          </div>
        </div>
        <Badge variant="outline" className="border-purple-300 text-purple-700">{draws.length}</Badge>
      </div>

      {loading ? (
        <div className="py-8 flex items-center justify-center"><Loader2 className="h-5 w-5 animate-spin text-gray-400" /></div>
      ) : (
        <div className="bg-purple-50 rounded-lg p-3 border border-purple-200">
          {draws.length === 0 ? (
            <p className="text-xs text-gray-500 italic">Henüz çekiliş yok.</p>
          ) : (
            <ul className="space-y-1.5">
              {draws.map((d) => (
                <li key={d.id} className="flex items-center justify-between text-sm">
                  <span className="text-gray-700 truncate max-w-[65%]">{d.title || d.draw_name || 'Adsiz'}</span>
                  <Badge variant="outline" className="text-[10px]">{d.status || 'aktif'}</Badge>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <Button size="sm" variant="outline" className="w-full mt-3 border-purple-300 text-purple-700 hover:bg-purple-50" onClick={() => navigate('/cekilis')}>
        Detaya Git <ArrowRight className="h-3 w-3 ml-1" />
      </Button>
    </Card>
  );
}
