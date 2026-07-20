/**
 * DashboardProjectSelector - Global proje filtresi
 * Kullanıcı proje seçtiğinde Context güncellenir; tüm widget'lar bu değeri kullanır.
 */
import React, { useEffect, useState } from 'react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Briefcase, Loader2 } from 'lucide-react';
import { useDashboardProject } from '@/context/DashboardProjectContext';
import api from '@/utils/api';

export default function DashboardProjectSelector() {
  const { projectId, setProjectId } = useDashboardProject();
  const [projeler, setProjeler] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const r = await api.get('/projeler');
        setProjeler(Array.isArray(r.data) ? r.data : []);
      } catch (e) {
        setProjeler([]);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  return (
    <div
      className="w-full bg-gradient-to-r from-blue-600 via-blue-500 to-emerald-500 rounded-xl p-4 shadow-md mb-4"
      data-testid="dashboard-project-selector-wrapper"
    >
      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="flex items-center gap-2 text-white">
          <div className="w-9 h-9 rounded-lg bg-white/20 flex items-center justify-center">
            <Briefcase className="h-5 w-5" />
          </div>
          <div>
            <div className="text-xs uppercase tracking-wider opacity-80">Proje Filtresi</div>
            <div className="text-sm font-semibold">Şantiye / Proje Seçimi</div>
          </div>
        </div>

        <div className="flex-1 sm:max-w-md sm:ml-auto">
          <Select value={projectId} onValueChange={setProjectId} disabled={loading}>
            <SelectTrigger
              className="bg-white h-11 border-0 shadow-sm font-medium text-gray-800"
              data-testid="dashboard-project-select-trigger"
            >
              {loading ? (
                <span className="flex items-center gap-2 text-gray-500">
                  <Loader2 className="h-4 w-4 animate-spin" /> Projeler yükleniyor...
                </span>
              ) : (
                <SelectValue placeholder="Proje seçin" />
              )}
            </SelectTrigger>
            <SelectContent data-testid="dashboard-project-select-content">
              <SelectItem value="all" data-testid="dashboard-project-option-all">
                Tüm Projeler
              </SelectItem>
              {projeler.map((p) => (
                <SelectItem key={p.id} value={p.id} data-testid={`dashboard-project-option-${p.id}`}>
                  {p.proje_adi || p.ad || p.name || p.id}
                  {p.firma_adi ? ` • ${p.firma_adi}` : ''}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
    </div>
  );
}
