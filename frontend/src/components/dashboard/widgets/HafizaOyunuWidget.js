/**
 * HafizaOyunuWidget - En yüksek skor + haftalık liderlik (localStorage)
 */
import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Brain, ArrowRight, Crown, Star } from 'lucide-react';

const HIGH_KEY = 'ekos_mind_high';
const WEEK_KEY = 'ekos_mind_week';

function startOfWeek(d) {
  const x = new Date(d);
  const day = x.getDay() || 7;
  if (day !== 1) x.setHours(-24 * (day - 1));
  x.setHours(0, 0, 0, 0);
  return x.getTime();
}

export default function HafizaOyunuWidget() {
  const navigate = useNavigate();
  const [high, setHigh] = useState(0);
  const [weekScore, setWeekScore] = useState(0);
  const [rank, setRank] = useState('-');

  useEffect(() => {
    const refresh = () => {
      try {
        const h = parseInt(localStorage.getItem(HIGH_KEY) || '0', 10);
        setHigh(isNaN(h) ? 0 : h);
        const wRaw = localStorage.getItem(WEEK_KEY);
        if (wRaw) {
          const w = JSON.parse(wRaw);
          if (w.weekStart === startOfWeek(new Date())) {
            setWeekScore(w.best || 0);
          } else {
            setWeekScore(0);
          }
        }
        // mock leaderboard rank based on high score thresholds
        if (h >= 50) setRank('1.');
        else if (h >= 30) setRank('2.');
        else if (h >= 15) setRank('3.');
        else setRank('-');
      } catch (e) {
        setHigh(0); setWeekScore(0); setRank('-');
      }
    };
    refresh();
    window.addEventListener('storage', refresh);
    return () => window.removeEventListener('storage', refresh);
  }, []);

  return (
    <Card className="p-5 border-l-4 border-l-fuchsia-500 shadow-sm bg-gradient-to-br from-white to-fuchsia-50">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-fuchsia-500 to-pink-500 flex items-center justify-center text-white">
            <Brain className="h-5 w-5" />
          </div>
          <div>
            <h3 className="font-semibold text-gray-800">Hafıza Oyunu</h3>
            <p className="text-xs text-gray-500">En yüksek skor & haftalık</p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2">
        <div className="bg-fuchsia-100 rounded-lg p-2.5 text-center">
          <div className="text-lg font-bold text-fuchsia-800 flex items-center justify-center gap-1">
            <Crown className="h-4 w-4" /> {high}
          </div>
          <div className="text-[10px] uppercase text-fuchsia-700 font-medium">En Yüksek</div>
        </div>
        <div className="bg-pink-100 rounded-lg p-2.5 text-center">
          <div className="text-lg font-bold text-pink-800 flex items-center justify-center gap-1">
            <Star className="h-4 w-4" /> {weekScore}
          </div>
          <div className="text-[10px] uppercase text-pink-700 font-medium">Bu Hafta</div>
        </div>
        <div className="bg-purple-100 rounded-lg p-2.5 text-center">
          <div className="text-lg font-bold text-purple-800">{rank}</div>
          <div className="text-[10px] uppercase text-purple-700 font-medium">Sıralama</div>
        </div>
      </div>

      <Button size="sm" variant="outline" className="w-full mt-3 border-fuchsia-300 text-fuchsia-700 hover:bg-fuchsia-50" onClick={() => navigate('/zeka-oyunu')}>
        Oyna <ArrowRight className="h-3 w-3 ml-1" />
      </Button>
    </Card>
  );
}

export { HIGH_KEY, WEEK_KEY };
