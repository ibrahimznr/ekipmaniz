/**
 * QuickActionsBar - Dashboard üst kısayol şeridi
 * Tüm modüller için ikonik hızlı erişim butonları.
 */
import React from 'react';
import { useNavigate } from 'react-router-dom';
import {
  FileText, FolderKanban, Building2, Truck, Calculator, Pencil,
  Trophy, BookOpen, Brain, Dices, Settings, Plus
} from 'lucide-react';
import { Card } from '@/components/ui/card';

const ITEMS = [
  { key: 'rapor', label: 'Yeni Rapor', icon: Plus, to: '/raporlar?new=1', color: 'from-blue-500 to-blue-600' },
  { key: 'raporlar', label: 'Raporlar', icon: FileText, to: '/raporlar', color: 'from-blue-400 to-blue-500' },
  { key: 'iskele', label: 'İskele Bil.', icon: Building2, to: '/iskele-bilesenleri', color: 'from-indigo-500 to-indigo-600' },
  { key: 'cephe', label: 'Cephe İsk.', icon: FolderKanban, to: '/cephe-iskeleleri', color: 'from-cyan-500 to-cyan-600' },
  { key: 'makineler', label: 'Makineler', icon: Truck, to: '/makineler', color: 'from-amber-500 to-orange-500' },
  { key: 'metraj', label: 'Metraj', icon: Calculator, to: '/metraj', color: 'from-emerald-500 to-teal-600' },
  { key: 'gdraft', label: 'G-Draft', icon: Pencil, to: '/gdraft', color: 'from-sky-500 to-blue-600' },
  { key: 'cekilis', label: 'Çekiliş', icon: Trophy, to: '/cekilis', color: 'from-purple-500 to-purple-600', adminOnly: true },
  { key: 'kelime', label: 'Kelime', icon: BookOpen, to: '/kelime-havuzu', color: 'from-rose-500 to-pink-600', adminOnly: true },
  { key: 'oyun', label: 'Hafıza', icon: Brain, to: '/zeka-oyunu', color: 'from-fuchsia-500 to-pink-500', adminOnly: true },
  { key: 'sans', label: 'Şans Topu', icon: Dices, to: '/sans-topu-tahmin', color: 'from-yellow-500 to-amber-500', adminOnly: true },
];

export default function QuickActionsBar() {
  const navigate = useNavigate();
  const user = JSON.parse(localStorage.getItem('user') || '{}');
  const items = ITEMS.filter((i) => !i.adminOnly || user.role === 'admin');

  return (
    <Card className="p-4 mb-4 border-0 shadow-sm bg-gradient-to-r from-slate-50 to-blue-50">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-semibold text-gray-700 uppercase tracking-wide">Hızlı İşlemler</h3>
      </div>
      <div className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-11 gap-2">
        {items.map((it) => {
          const Icon = it.icon;
          return (
            <button
              key={it.key}
              onClick={() => navigate(it.to)}
              className="group flex flex-col items-center gap-1.5 p-2 rounded-xl bg-white hover:shadow-md border border-gray-100 hover:border-blue-300 transition-all"
              title={it.label}
            >
              <div className={`w-10 h-10 rounded-lg bg-gradient-to-br ${it.color} flex items-center justify-center text-white shadow-sm group-hover:scale-105 transition-transform`}>
                <Icon className="h-5 w-5" />
              </div>
              <span className="text-[11px] font-medium text-gray-700 text-center leading-tight">{it.label}</span>
            </button>
          );
        })}
      </div>
    </Card>
  );
}
