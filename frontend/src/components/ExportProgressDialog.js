/**
 * ExportProgressDialog - Arka plan ZIP export ilerleme paneli
 * Backend 202 ile task_id döndüğünde polling yapar, tamamlandığında otomatik indirir.
 */
import React, { useEffect, useRef, useState } from 'react';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription
} from '@/components/ui/dialog';
import { Progress } from '@/components/ui/progress';
import { Button } from '@/components/ui/button';
import { FileArchive, Download, AlertCircle, CheckCircle2, Loader2 } from 'lucide-react';
import axios from 'axios';
import { toast } from 'sonner';

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const API = `${BACKEND_URL}/api`;

export default function ExportProgressDialog({ open, onOpenChange, taskId, initialInfo }) {
  const [task, setTask] = useState(null);
  const [downloading, setDownloading] = useState(false);
  const timerRef = useRef(null);

  useEffect(() => {
    if (!open || !taskId) return;
    const token = localStorage.getItem('token');
    const auth = { headers: { Authorization: `Bearer ${token}` } };

    const poll = async () => {
      try {
        const res = await axios.get(`${API}/iskele-bilesenleri/export/status/${taskId}`, auth);
        setTask(res.data);
        if (res.data.status === 'completed' || res.data.status === 'failed') {
          clearInterval(timerRef.current);
        }
      } catch (e) {
        clearInterval(timerRef.current);
        setTask({ status: 'failed', error: e?.response?.data?.detail || e.message });
      }
    };

    poll();
    timerRef.current = setInterval(poll, 1500);
    return () => clearInterval(timerRef.current);
  }, [open, taskId]);

  const handleDownload = async () => {
    setDownloading(true);
    try {
      const token = localStorage.getItem('token');
      const res = await axios.get(`${API}/iskele-bilesenleri/export/download/${taskId}`, {
        headers: { Authorization: `Bearer ${token}` },
        responseType: 'blob',
      });
      const blob = new Blob([res.data], { type: 'application/zip' });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      link.download = `iskele_bilesenleri_${ts}.zip`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      toast.success('ZIP indirildi');
    } catch (e) {
      toast.error(e?.response?.data?.detail || 'İndirme başarısız');
    } finally {
      setDownloading(false);
    }
  };

  const status = task?.status || 'pending';
  const progress = task?.progress ?? 0;
  const processed = task?.processed_items ?? 0;
  const total = task?.total_items ?? initialInfo?.total_items ?? 0;
  const sizeMb = task?.file_size_bytes
    ? (task.file_size_bytes / (1024 * 1024)).toFixed(2)
    : initialInfo?.estimated_size_mb;

  const statusInfo = {
    pending: { label: 'Sıraya alındı', color: 'text-gray-600', icon: Loader2 },
    processing: { label: 'Hazırlanıyor', color: 'text-blue-600', icon: Loader2 },
    completed: { label: 'Tamamlandı', color: 'text-emerald-600', icon: CheckCircle2 },
    failed: { label: 'Başarısız', color: 'text-rose-600', icon: AlertCircle },
  }[status] || { label: status, color: 'text-gray-600', icon: Loader2 };

  const Icon = statusInfo.icon;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileArchive className="h-5 w-5 text-amber-600" />
            Toplu Dışa Aktarım
          </DialogTitle>
          <DialogDescription>
            Büyük veri seti olduğu için işlem arka planda yürütülüyor. Pencereyi kapatabilirsin —
            işlem tamamlandığında "İndir" butonuyla ulaşabilirsin.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="flex items-center gap-2">
            <Icon className={`h-5 w-5 ${statusInfo.color} ${(status === 'pending' || status === 'processing') ? 'animate-spin' : ''}`} />
            <span className={`font-semibold ${statusInfo.color}`}>{statusInfo.label}</span>
            <span className="ml-auto text-sm text-gray-500 font-mono">{progress}%</span>
          </div>

          <Progress value={progress} className="h-3" />

          <div className="grid grid-cols-3 gap-2 text-center text-xs">
            <div className="bg-blue-50 rounded-lg p-2">
              <div className="text-lg font-bold text-blue-800">{processed}/{total}</div>
              <div className="text-blue-700">Bileşen</div>
            </div>
            <div className="bg-amber-50 rounded-lg p-2">
              <div className="text-lg font-bold text-amber-800">{task?.media_count ?? 0}</div>
              <div className="text-amber-700">Medya</div>
            </div>
            <div className="bg-emerald-50 rounded-lg p-2">
              <div className="text-lg font-bold text-emerald-800">{sizeMb || '-'}</div>
              <div className="text-emerald-700">MB</div>
            </div>
          </div>

          {status === 'failed' && (
            <div className="bg-rose-50 border border-rose-200 rounded-lg p-3 text-sm text-rose-900">
              <p className="font-semibold mb-1">Hata oluştu:</p>
              <p className="text-xs">{task?.error || 'Bilinmeyen hata'}</p>
            </div>
          )}

          {task?.errors && task.errors.length > 0 && (
            <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-xs text-amber-900">
              <b>{task.errors.length}</b> bileşen işlenirken hata oluştu (ayrıntılar ZIP içindeki errors.json'da).
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Kapat
            </Button>
            {status === 'completed' && (
              <Button
                onClick={handleDownload}
                disabled={downloading}
                className="bg-emerald-600 hover:bg-emerald-700"
              >
                {downloading ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : <Download className="h-4 w-4 mr-1" />}
                İndir
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
