/**
 * BirIslemWidget — Dashboard için "Bir İşlem" oyun kartı.
 * Mevcut üç kartla aynı tasarım (border-l-4 + gradient + 9x9 icon + Oyna butonu).
 */
import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Calculator, ArrowRight } from 'lucide-react';

export default function BirIslemWidget() {
  const navigate = useNavigate();
  return (
    <Card className="p-5 border-l-4 border-l-amber-500 shadow-sm bg-gradient-to-br from-white to-amber-50" data-testid="bi-widget">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-amber-500 to-orange-500 flex items-center justify-center text-white">
            <Calculator className="h-5 w-5" />
          </div>
          <div>
            <h3 className="font-semibold text-gray-800">Bir İşlem</h3>
            <p className="text-xs text-gray-500">60 sn'de hedefe ulaş</p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2">
        <div className="bg-amber-100 rounded-lg p-2.5 text-center">
          <div className="text-lg font-bold text-amber-800">6</div>
          <div className="text-[10px] uppercase text-amber-700 font-medium">Sayı</div>
        </div>
        <div className="bg-orange-100 rounded-lg p-2.5 text-center">
          <div className="text-lg font-bold text-orange-800">4</div>
          <div className="text-[10px] uppercase text-orange-700 font-medium">İşlem</div>
        </div>
        <div className="bg-rose-100 rounded-lg p-2.5 text-center">
          <div className="text-lg font-bold text-rose-800">60s</div>
          <div className="text-[10px] uppercase text-rose-700 font-medium">Süre</div>
        </div>
      </div>

      <Button
        size="sm"
        variant="outline"
        className="w-full mt-3 border-amber-300 text-amber-700 hover:bg-amber-50"
        onClick={() => navigate('/bir-islem')}
        data-testid="bi-widget-oyna"
      >
        Oyna <ArrowRight className="h-3 w-3 ml-1" />
      </Button>
    </Card>
  );
}
