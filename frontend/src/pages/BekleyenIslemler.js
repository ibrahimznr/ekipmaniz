// BekleyenIslemler.js — kuyruk ekranı + conflict çözücü.
import React, { useEffect, useState, useCallback } from 'react';
import Layout from '@/components/Layout';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogFooter, DialogTitle } from '@/components/ui/dialog';
import { Loader2, RefreshCw, Send, Trash2, AlertTriangle } from 'lucide-react';
import { toast } from 'sonner';
import { triggerSync } from '@/services/syncEngine';
import { CakismaFarklari, KAYIT_TURU } from '@/components/CakismaCozucu';

const STATUS_BADGE = {
  pending: { color: 'bg-amber-100 text-amber-800', label: 'Bekliyor' },
  syncing: { color: 'bg-blue-100 text-blue-800', label: 'Gönderiliyor' },
  failed: { color: 'bg-red-100 text-red-800', label: 'Başarısız' },
  conflict: { color: 'bg-purple-100 text-purple-800', label: 'Çakışma' },
  forbidden: { color: 'bg-rose-100 text-rose-800', label: 'Yetki yok' },
  invalid: { color: 'bg-orange-100 text-orange-800', label: 'Geçersiz' },
};

export default function BekleyenIslemler() {
  const [ops, setOps] = useState([]);
  const [loading, setLoading] = useState(true);
  const [conflict, setConflict] = useState(null); // selected op

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const { getPendingOps } = await import('@/services/offlineDB');
      const all = await getPendingOps();
      setOps(all.sort((a, b) => new Date(b.created_at) - new Date(a.created_at)));
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  const handleRetryAll = async () => {
    const { basarisizlariTekrarDene } = await import('@/services/offlineDB');
    await basarisizlariTekrarDene();
    toast.info('Senkronizasyon başlatıldı…');
    await triggerSync();
    setTimeout(refresh, 1200);
  };

  const handleServerWins = async (op) => {
    if (!window.confirm('Sunucudaki sürüm kullanılacak; bu kayıttaki yerel değişiklikleriniz silinecek. Devam edilsin mi?')) return;
    const { cakismayiCoz } = await import('@/services/offlineDB');
    await cakismayiCoz(op.op_id, 'sunucu');
    setConflict(null);
    toast.success('Sunucudaki sürüm kullanıldı');
    refresh();
  };

  const handleDiscard = async (op) => {
    if (!window.confirm('Bu işlemi atmak istediğinize emin misiniz? Yerel değişiklik kaybolacak.')) return;
    const { removeOp, deleteLocalRecord } = await import('@/services/offlineDB');
    await removeOp(op.op_id);
    try { if (op.data?.id) await deleteLocalRecord(op.entity, op.data.id); } catch {}
    refresh();
  };

  const handleForceSend = async (op) => {
    // Çakışan işlem + aynı kayda sonradan eklenenler birleşir, force=true ile yeniden kuyruğa girer
    const { cakismayiCoz } = await import('@/services/offlineDB');
    await cakismayiCoz(op.op_id, 'benim');
    setConflict(null);
    toast.info('Gönderiliyor — senkron başlatıldı.');
    triggerSync();
    setTimeout(refresh, 1500);
  };

  const empty = !loading && ops.length === 0;

  return (
    <Layout>
      <div className="max-w-5xl mx-auto px-4 py-6" data-testid="bekleyen-islemler-page">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h1 className="text-2xl font-bold">Bekleyen İşlemler</h1>
            <p className="text-sm text-gray-500">Çevrimdışı yapılan ve henüz sunucuya gönderilmemiş kayıtlar.</p>
          </div>
          <Button onClick={handleRetryAll} data-testid="retry-all-btn">
            <Send className="h-4 w-4 mr-1" /> Hepsini Şimdi Gönder
          </Button>
        </div>

        {loading && <Loader2 className="h-6 w-6 animate-spin" />}
        {empty && <Card><CardContent className="p-8 text-center text-gray-500">Bekleyen işlem yok.</CardContent></Card>}

        {ops.map((op) => {
          const b = STATUS_BADGE[op.status] || STATUS_BADGE.pending;
          return (
            <Card key={op.op_id} className="mb-3" data-testid={`op-row-${op.op_id}`}>
              <CardContent className="p-4">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 mb-1">
                      <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${b.color}`}>{b.label}</span>
                      <span className="text-sm font-semibold">{KAYIT_TURU[op.entity] || op.entity}</span>
                      <span className="text-xs text-gray-500">({op.action})</span>
                    </div>
                    <div className="text-sm text-gray-700 truncate">
                      {op.data?.baslik || op.data?.rapor_no || op.data?.ekipman_adi || op.data?.id?.slice(0, 8)}
                    </div>
                    <div className="text-xs text-gray-400">
                      {new Date(op.created_at).toLocaleString('tr-TR')} • {op.attempts || 0} deneme
                    </div>
                    {op.last_error && (
                      <div className="text-xs text-red-600 mt-1 flex items-center gap-1">
                        <AlertTriangle className="h-3 w-3" /> {op.last_error}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    {op.status === 'conflict' && (
                      <Button size="sm" variant="outline" onClick={() => setConflict(op)}>Çöz</Button>
                    )}
                    <Button size="sm" variant="outline" onClick={handleRetryAll}>
                      <RefreshCw className="h-3 w-3" />
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => handleDiscard(op)} className="text-red-600">
                      <Trash2 className="h-3 w-3" />
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          );
        })}

        <Dialog open={!!conflict} onOpenChange={(o) => !o && setConflict(null)}>
          <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
            <DialogHeader><DialogTitle>Çakışma Çözücü</DialogTitle></DialogHeader>
            {conflict && <CakismaFarklari op={conflict} />}
            <DialogFooter>
              <Button variant="outline" onClick={() => handleServerWins(conflict)}>Sunucudakini kullan</Button>
              <Button onClick={() => handleForceSend(conflict)}>Benimkini kullan</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </Layout>
  );
}
