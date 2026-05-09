/**
 * VocabularyWidget - Günün kelimesi + toplam istatistik
 */
import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { BookOpen, ArrowRight, Sparkles, Loader2 } from 'lucide-react';
import api from '@/utils/api';

export default function VocabularyWidget() {
  const navigate = useNavigate();
  const [stats, setStats] = useState(null);
  const [wordOfDay, setWordOfDay] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const [s, l] = await Promise.all([
          api.get('/vocabulary/statistics').catch(() => ({ data: null })),
          api.get('/vocabulary').catch(() => ({ data: [] })),
        ]);
        setStats(s.data);
        const all = Array.isArray(l.data) ? l.data : (l.data?.items || []);
        if (all.length > 0) {
          // Pick a deterministic "word of the day" by date hash
          const dayKey = new Date().toISOString().slice(0, 10);
          const idx = Array.from(dayKey).reduce((a, c) => a + c.charCodeAt(0), 0) % all.length;
          setWordOfDay(all[idx]);
        }
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  return (
    <Card className="p-5 border-l-4 border-l-rose-500 shadow-sm bg-gradient-to-br from-white to-rose-50">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-rose-500 to-pink-600 flex items-center justify-center text-white">
            <BookOpen className="h-5 w-5" />
          </div>
          <div>
            <h3 className="font-semibold text-gray-800">İngilizce Kelime Havuzu</h3>
            <p className="text-xs text-gray-500">Günün kelimesi & istatistik</p>
          </div>
        </div>
        <Badge className="bg-rose-100 text-rose-800 hover:bg-rose-100 border-0">
          {stats?.total_words ?? 0} kelime
        </Badge>
      </div>

      {loading ? (
        <div className="py-8 flex items-center justify-center"><Loader2 className="h-5 w-5 animate-spin text-gray-400" /></div>
      ) : (
        <>
          <div className="bg-white rounded-lg p-3 border border-rose-200 mb-3">
            <div className="flex items-center gap-2 mb-1">
              <Sparkles className="h-3.5 w-3.5 text-rose-500" />
              <span className="text-[10px] uppercase font-bold text-rose-700 tracking-wide">Günün Kelimesi</span>
            </div>
            {wordOfDay ? (
              <>
                <p className="text-xl font-bold text-gray-800">{wordOfDay.word}</p>
                <p className="text-sm text-gray-600">{wordOfDay.meaning}</p>
                {wordOfDay.example && (
                  <p className="text-xs text-gray-500 italic mt-1">“{wordOfDay.example}”</p>
                )}
              </>
            ) : (
              <p className="text-sm text-gray-500">Kelime havuzu boş.</p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="bg-rose-100 rounded-lg p-2 text-center">
              <div className="text-xl font-bold text-rose-800">{stats?.total_words ?? 0}</div>
              <div className="text-[10px] uppercase text-rose-700 font-medium">Toplam Kelime</div>
            </div>
            <div className="bg-pink-100 rounded-lg p-2 text-center">
              <div className="text-xl font-bold text-pink-800">{stats?.total_reviews ?? 0}</div>
              <div className="text-[10px] uppercase text-pink-700 font-medium">Toplam Tekrar</div>
            </div>
          </div>
        </>
      )}

      <Button size="sm" variant="outline" className="w-full mt-3 border-rose-300 text-rose-700 hover:bg-rose-50" onClick={() => navigate('/kelime-havuzu')}>
        Detaya Git <ArrowRight className="h-3 w-3 ml-1" />
      </Button>
    </Card>
  );
}
