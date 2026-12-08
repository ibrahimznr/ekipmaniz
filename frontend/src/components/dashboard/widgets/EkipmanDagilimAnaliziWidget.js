/**
 * EkipmanDagilimAnaliziWidget - Kategori & alt kategori uygunluk analizi
 * - Pasta grafik: kategori bazlı ekipman/rapor dağılımı
 * - Yığılmış çubuk grafik: alt kategori bazlı uygunluk breakdown (Uygun/Uygun Değil/Bakım)
 */
import React, { useEffect, useState } from 'react';
import { Card } from '@/components/ui/card';
import {
  PieChart, Pie, Cell, Tooltip, ResponsiveContainer, Legend,
  BarChart, Bar, XAxis, YAxis, CartesianGrid,
} from 'recharts';
import { PieChart as PieIcon, BarChart3, Loader2, AlertCircle } from 'lucide-react';
import { useDashboardProject } from '@/context/DashboardProjectContext';
import api from '@/utils/api';

const PIE_COLORS = ['#3b82f6', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899', '#06b6d4', '#f97316', '#84cc16'];
const STATUS_COLORS = { uygun: '#10b981', uygun_degil: '#ef4444', bakim: '#f59e0b' };

const renderPieLabel = ({ percent }) => `${Math.round(percent * 100)}%`;

const PieTooltip = ({ active, payload }) => {
  if (!active || !payload || payload.length === 0) return null;
  const p = payload[0];
  return (
    <div className="bg-white border border-gray-200 rounded-lg shadow-md px-3 py-2 text-xs">
      <div className="font-semibold text-gray-800">{p.name}</div>
      <div className="text-gray-600 mt-0.5">
        <span className="font-medium">{p.value}</span> rapor
        <span className="text-gray-400 ml-1">({Math.round((p.payload.percent || 0) * 100)}%)</span>
      </div>
    </div>
  );
};

const BarTooltip = ({ active, payload, label }) => {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="bg-white border border-gray-200 rounded-lg shadow-md px-3 py-2 text-xs">
      <div className="font-semibold text-gray-800 mb-1">{label}</div>
      {payload.map((entry) => (
        <div key={entry.dataKey} className="flex items-center gap-2">
          <span className="inline-block w-2.5 h-2.5 rounded" style={{ background: entry.color }} />
          <span className="text-gray-700 capitalize">
            {entry.dataKey === 'uygun' ? 'Uygun' : entry.dataKey === 'uygun_degil' ? 'Uygun Değil' : 'Bakım/Yaklaşan'}:
          </span>
          <span className="font-medium text-gray-900">{entry.value}</span>
        </div>
      ))}
    </div>
  );
};

export default function EkipmanDagilimAnaliziWidget({ onOzet } = {}) {
  const { projectId } = useDashboardProject();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    (async () => {
      try {
        const params = projectId && projectId !== 'all' ? { project_id: projectId } : {};
        const r = await api.get('/dashboard/stats', { params });
        setData(r.data);
      } catch (e) {
        setData(null);
      } finally {
        setLoading(false);
      }
    })();
  }, [projectId]);

  const kategoriData = (data?.kategori_uygunluk_dagilim || []).map((k) => ({
    name: k.kategori,
    value: k.total,
  }));
  const totalKategoriCount = kategoriData.reduce((s, k) => s + k.value, 0);
  const pieDataWithPercent = kategoriData.map((k) => ({
    ...k,
    percent: totalKategoriCount ? k.value / totalKategoriCount : 0,
  }));

  const barData = (data?.alt_kategori_dagilim || []).map((a) => ({
    name: a.alt_kategori && a.alt_kategori !== '-' ? a.alt_kategori : a.kategori,
    kategori: a.kategori,
    uygun: a.uygun,
    uygun_degil: a.uygun_degil,
    bakim: a.bakim,
  }));

  const hasData = totalKategoriCount > 0;

  // Mobil Ana Sayfa (PanelAkordeon) için tek satırlık özet ve veri var/yok bilgisi
  useEffect(() => {
    if (loading || !onOzet) return;
    onOzet({ veriVar: hasData, ozet: `${kategoriData.length} kategori · ${totalKategoriCount} ekipman` });
  }, [loading, data]);

  return (
    <Card className="p-4 sm:p-5 shadow-sm border-l-4 border-l-emerald-500" data-testid="ekipman-dagilim-analizi-card">
      <div className="flex items-center gap-2 mb-4">
        <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-emerald-500 to-blue-600 flex items-center justify-center text-white">
          <BarChart3 className="h-5 w-5" />
        </div>
        <div>
          <h3 className="font-semibold text-gray-800">Ekipman Dağılım Analizi</h3>
          <p className="text-xs text-gray-500">Kategori ve alt kategori uygunluk durumu</p>
        </div>
      </div>

      {loading ? (
        <div className="py-16 flex items-center justify-center" data-testid="ekipman-dagilim-loading">
          <Loader2 className="h-6 w-6 animate-spin text-gray-400" />
        </div>
      ) : !hasData ? (
        <div className="py-12 flex flex-col items-center justify-center text-gray-500" data-testid="ekipman-dagilim-empty">
          <AlertCircle className="h-8 w-8 mb-2 text-gray-400" />
          <p className="text-sm">Bu projeye ait rapor bulunamadı.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-4" data-testid="ekipman-dagilim-charts">
          {/* Pie chart */}
          <div className="lg:col-span-2 min-w-0" data-testid="ekipman-dagilim-pie">
            <div className="flex items-center gap-2 mb-2">
              <PieIcon className="h-4 w-4 text-blue-600" />
              <h4 className="text-sm font-medium text-gray-700">Kategori Dağılımı</h4>
            </div>
            <div className="w-full h-64">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={pieDataWithPercent}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={45}
                    outerRadius={85}
                    paddingAngle={2}
                    label={renderPieLabel}
                    labelLine={false}
                  >
                    {pieDataWithPercent.map((entry, idx) => (
                      <Cell key={entry.name} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip content={<PieTooltip />} />
                  <Legend
                    verticalAlign="bottom"
                    height={36}
                    iconType="circle"
                    wrapperStyle={{ fontSize: '11px' }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Stacked bar chart */}
          <div className="lg:col-span-3 min-w-0" data-testid="ekipman-dagilim-bar">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <BarChart3 className="h-4 w-4 text-emerald-600" />
                <h4 className="text-sm font-medium text-gray-700">Alt Kategori & Uygunluk</h4>
              </div>
              <div className="flex items-center gap-3 text-[10px] text-gray-600">
                <span className="flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded" style={{ background: STATUS_COLORS.uygun }} />
                  Uygun
                </span>
                <span className="flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded" style={{ background: STATUS_COLORS.uygun_degil }} />
                  Uygun Değil
                </span>
                <span className="flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded" style={{ background: STATUS_COLORS.bakim }} />
                  Bakım/Yaklaşan
                </span>
              </div>
            </div>
            <div className="w-full h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={barData} margin={{ top: 5, right: 8, left: -12, bottom: 40 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                  <XAxis
                    dataKey="name"
                    tick={{ fontSize: 10 }}
                    interval={0}
                    angle={-30}
                    textAnchor="end"
                    height={60}
                  />
                  <YAxis tick={{ fontSize: 10 }} allowDecimals={false} />
                  <Tooltip content={<BarTooltip />} cursor={{ fill: 'rgba(0,0,0,0.03)' }} />
                  <Bar dataKey="uygun" stackId="a" fill={STATUS_COLORS.uygun} radius={[0, 0, 0, 0]} />
                  <Bar dataKey="uygun_degil" stackId="a" fill={STATUS_COLORS.uygun_degil} radius={[0, 0, 0, 0]} />
                  <Bar dataKey="bakim" stackId="a" fill={STATUS_COLORS.bakim} radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}
    </Card>
  );
}
