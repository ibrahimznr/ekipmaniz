/**
 * MetrajGDraftWidget - Son hazırlanan metrajlar ve G-Draft kayıtları
 */
import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Calculator, Pencil, ArrowRight, FileText, Loader2 } from 'lucide-react';
import api from '@/utils/api';

export default function MetrajGDraftWidget({ onOzet } = {}) {
  const navigate = useNavigate();
  const [metrajList, setMetrajList] = useState([]);
  const [gdraftList, setGdraftList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [toplam, setToplam] = useState({ metraj: 0, gdraft: 0 });

  useEffect(() => {
    (async () => {
      try {
        const [m, g] = await Promise.all([
          api.get('/metraj/listeler').catch(() => ({ data: [] })),
          api.get('/gdraft').catch(() => ({ data: [] })),
        ]);
        setMetrajList((Array.isArray(m.data) ? m.data : []).slice(0, 3));
        setGdraftList((Array.isArray(g.data) ? g.data : []).slice(0, 3));
        setToplam({ metraj: Array.isArray(m.data) ? m.data.length : 0, gdraft: Array.isArray(g.data) ? g.data.length : 0 });
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const totalMetrajItems = metrajList.reduce((s, m) => s + (m.kalem_sayisi || 0), 0);

  // Mobil Ana Sayfa (PanelAkordeon) için tek satırlık özet ve veri var/yok bilgisi
  useEffect(() => {
    if (loading || !onOzet) return;
    onOzet({ veriVar: toplam.metraj + toplam.gdraft > 0, ozet: `${toplam.metraj} metraj · ${toplam.gdraft} röleve` });
  }, [loading, toplam]);

  return (
    <Card className="p-5 border-l-4 border-l-emerald-500 shadow-sm">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-emerald-500 to-teal-600 flex items-center justify-center text-white">
            <Calculator className="h-5 w-5" />
          </div>
          <div>
            <h3 className="font-semibold text-gray-800">Metraj & G-Draft</h3>
            <p className="text-xs text-gray-500">Son projeler ve röleve özetleri</p>
          </div>
        </div>
        <Badge variant="outline" className="border-emerald-300 text-emerald-700">
          {metrajList.length + gdraftList.length} kayıt
        </Badge>
      </div>

      {loading ? (
        <div className="py-8 flex items-center justify-center"><Loader2 className="h-5 w-5 animate-spin text-gray-400" /></div>
      ) : (
        <div className="space-y-3">
          {/* Metraj */}
          <div className="bg-emerald-50 rounded-lg p-3">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-emerald-800 uppercase">Son Metrajlar</span>
              <span className="text-xs text-emerald-700 font-mono">{totalMetrajItems} kalem</span>
            </div>
            {metrajList.length === 0 ? (
              <p className="text-xs text-gray-500 italic">Henüz metraj yok.</p>
            ) : (
              <ul className="space-y-1">
                {metrajList.map((m) => (
                  <li key={m.id}>
                    <button type="button" onClick={() => navigate(`/metraj/${m.id}`)}
                      className="flex w-full items-center justify-between text-sm text-left hover:underline">
                      <span className="text-gray-700 truncate max-w-[60%]">{m.baslik || m.proje_adi || 'Metraj'}</span>
                      <span className="text-xs text-gray-500">{m.kalem_sayisi || 0} kalem</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* G-Draft */}
          <div className="bg-sky-50 rounded-lg p-3">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-sky-800 uppercase">Son G-Draft Çizimleri</span>
              <Pencil className="h-3.5 w-3.5 text-sky-600" />
            </div>
            {gdraftList.length === 0 ? (
              <p className="text-xs text-gray-500 italic">Henüz röleve yok.</p>
            ) : (
              <ul className="space-y-1">
                {gdraftList.map((g) => (
                  <li key={g.id} className="flex items-center justify-between text-sm">
                    <span className="text-gray-700 truncate max-w-[60%]">
                      {g.ad_soyad || 'İsimsiz'} · {g.mahalle || '-'}
                    </span>
                    <span className="text-xs text-gray-500">{g.tarih || ''}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      <div className="flex gap-2 mt-3">
        <Button size="sm" variant="outline" className="flex-1" onClick={() => navigate('/metraj')}>
          Metraj <ArrowRight className="h-3 w-3 ml-1" />
        </Button>
        <Button size="sm" variant="outline" className="flex-1" onClick={() => navigate('/gdraft')}>
          G-Draft <ArrowRight className="h-3 w-3 ml-1" />
        </Button>
      </div>
    </Card>
  );
}
