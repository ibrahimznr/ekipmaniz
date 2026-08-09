/**
 * StorageUsageIndicator - Dashboard header'da kompakt depolama göstergesi.
 * Dosya (medya) + Veritabanı boyutlarını ayrı gösterir, toplam ve kalanı barla verir.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { HardDrive, Database, ImageIcon, Loader2, AlertTriangle, Pencil, Check, X } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { toast } from 'sonner';
import api from '@/utils/api';

const formatBytes = (bytes) => {
  if (bytes === null || bytes === undefined) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
};

const barColor = (percent) => {
  if (percent === null || percent === undefined) return 'bg-gray-400';
  if (percent >= 85) return 'bg-red-500';
  if (percent >= 60) return 'bg-amber-500';
  return 'bg-emerald-500';
};

const textColor = (percent) => {
  if (percent === null || percent === undefined) return 'text-gray-600';
  if (percent >= 85) return 'text-red-700';
  if (percent >= 60) return 'text-amber-700';
  return 'text-emerald-700';
};

export default function StorageUsageIndicator() {
  const user = useMemo(() => {
    try { return JSON.parse(localStorage.getItem('user') || '{}'); } catch { return {}; }
  }, []);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState(false);
  const [editing, setEditing] = useState(false);
  const [quotaGb, setQuotaGb] = useState('');
  const [saving, setSaving] = useState(false);

  const load = async () => {
    try {
      const r = await api.get('/dashboard/storage-usage');
      setData(r.data);
    } catch (e) {
      setErr(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const handleSaveQuota = async () => {
    const gb = parseFloat(quotaGb);
    if (isNaN(gb) || gb < 0.1 || gb > 1024) {
      toast.error('Geçerli bir kota girin (0.1 GB - 1024 GB)');
      return;
    }
    try {
      setSaving(true);
      const mb = Math.round(gb * 1024);
      await api.put('/dashboard/storage-quota', { quota_mb: mb });
      toast.success(`Depolama kotası ${gb} GB olarak güncellendi`);
      setEditing(false);
      await load();
    } catch (e) {
      toast.error(e?.response?.data?.detail || 'Kota güncellenemedi');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-xs text-gray-500" data-testid="storage-usage-loading">
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
        <span>Depolama yükleniyor…</span>
      </div>
    );
  }
  if (err || !data) return null;

  const {
    media_bytes, media_count, db_bytes, rapor_count,
    quota_bytes, total_used_bytes, free_bytes, usage_percent
  } = data;

  const percent = usage_percent ?? 0;
  const hasQuota = !!quota_bytes;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="group flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 hover:border-gray-300 transition-all shadow-sm"
          data-testid="storage-usage-indicator"
          title="Depolama kullanımını görüntüle"
        >
          <HardDrive className={`h-4 w-4 ${textColor(percent)}`} />
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-gray-700">
              {formatBytes(total_used_bytes)}
              {hasQuota && (
                <span className="text-gray-400"> / {formatBytes(quota_bytes)}</span>
              )}
            </span>
            {hasQuota && (
              <div className="w-16 h-1.5 rounded-full bg-gray-200 overflow-hidden">
                <div
                  className={`h-full transition-all ${barColor(percent)}`}
                  style={{ width: `${Math.min(percent, 100)}%` }}
                  data-testid="storage-usage-bar-mini"
                />
              </div>
            )}
            {hasQuota && (
              <span className={`text-xs font-semibold ${textColor(percent)}`} data-testid="storage-usage-percent">
                %{percent.toFixed(1)}
              </span>
            )}
          </div>
          {percent >= 85 && <AlertTriangle className="h-3.5 w-3.5 text-red-600" />}
        </button>
      </PopoverTrigger>

      <PopoverContent align="end" className="w-80 p-4" data-testid="storage-usage-popover">
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2">
            <HardDrive className={`h-5 w-5 ${textColor(percent)}`} />
            <div>
              <h4 className="font-semibold text-gray-800 text-sm">Depolama Kullanımı</h4>
              <p className="text-xs text-gray-500">Bulut belleği durumu</p>
            </div>
          </div>
          {user?.role === 'admin' && !editing && (
            <button
              type="button"
              onClick={() => { setQuotaGb(((quota_bytes || 0) / (1024 ** 3)).toFixed(1)); setEditing(true); }}
              className="p-1.5 rounded-md hover:bg-gray-100 text-gray-500 hover:text-gray-700"
              title="Kotayı düzenle"
              data-testid="storage-quota-edit-btn"
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {editing && user?.role === 'admin' && (
          <div className="mb-3 p-3 border border-blue-200 bg-blue-50 rounded-lg" data-testid="storage-quota-edit-panel">
            <label className="block text-xs font-medium text-blue-900 mb-1.5">
              Yeni Kota (GB) — Emergent bulut planınızla eşleştirin
            </label>
            <div className="flex items-center gap-2">
              <input
                type="number"
                step="0.1"
                min="0.1"
                max="1024"
                value={quotaGb}
                onChange={(e) => setQuotaGb(e.target.value)}
                className="flex-1 h-8 px-2 text-sm border border-blue-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-400"
                data-testid="storage-quota-input"
                autoFocus
              />
              <button
                onClick={handleSaveQuota}
                disabled={saving}
                className="h-8 w-8 flex items-center justify-center rounded bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50"
                title="Kaydet"
                data-testid="storage-quota-save-btn"
              >
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
              </button>
              <button
                onClick={() => setEditing(false)}
                disabled={saving}
                className="h-8 w-8 flex items-center justify-center rounded bg-gray-200 text-gray-700 hover:bg-gray-300"
                title="İptal"
                data-testid="storage-quota-cancel-btn"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-[11px] text-blue-800 mt-1.5">
              Emergent panelinden bulutu genişlettiğinizde bu değeri de güncelleyin.
            </p>
          </div>
        )}

        {hasQuota ? (
          <div className="mb-4">
            <div className="flex items-baseline justify-between mb-1.5">
              <span className="text-xs text-gray-600">Toplam Kullanım</span>
              <span className={`text-sm font-bold ${textColor(percent)}`}>%{percent.toFixed(1)}</span>
            </div>
            <div className="h-2.5 rounded-full bg-gray-200 overflow-hidden">
              <div
                className={`h-full transition-all ${barColor(percent)}`}
                style={{ width: `${Math.min(percent, 100)}%` }}
                data-testid="storage-usage-bar-full"
              />
            </div>
            <div className="flex items-center justify-between mt-1.5 text-xs">
              <span className="text-gray-600">
                <span className="font-medium text-gray-800">{formatBytes(total_used_bytes)}</span> kullanıldı
              </span>
              <span className="text-gray-600">
                <span className="font-medium text-emerald-700" data-testid="storage-usage-free">{formatBytes(free_bytes)}</span> boş
              </span>
            </div>
          </div>
        ) : (
          <div className="mb-4 p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-800">
            Kota belirtilmemiş. Yönetici <code className="px-1 bg-amber-100 rounded">STORAGE_QUOTA_MB</code> ayarını .env'den ekleyebilir.
          </div>
        )}

        <div className="space-y-2 border-t border-gray-100 pt-3">
          <div className="flex items-center justify-between text-xs" data-testid="storage-media-row">
            <div className="flex items-center gap-2 text-gray-700">
              <ImageIcon className="h-3.5 w-3.5 text-blue-600" />
              <span>Medya dosyaları</span>
            </div>
            <div className="text-right">
              <div className="font-medium text-gray-900">{formatBytes(media_bytes)}</div>
              <div className="text-[10px] text-gray-500">{media_count} dosya</div>
            </div>
          </div>
          <div className="flex items-center justify-between text-xs" data-testid="storage-db-row">
            <div className="flex items-center gap-2 text-gray-700">
              <Database className="h-3.5 w-3.5 text-purple-600" />
              <span>Veritabanı (ekipman metadata)</span>
            </div>
            <div className="text-right">
              <div className="font-medium text-gray-900">{formatBytes(db_bytes)}</div>
              <div className="text-[10px] text-gray-500">{rapor_count} ekipman</div>
            </div>
          </div>
        </div>

        {percent >= 85 && (
          <div className="mt-3 p-2.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800 flex items-start gap-2">
            <AlertTriangle className="h-4 w-4 mt-0.5 flex-shrink-0" />
            <span>Kotanın %85'ini aştınız. Eski medyaları silin veya kotanızı yükseltin.</span>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
