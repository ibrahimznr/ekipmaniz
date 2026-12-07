import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Trash2, Loader2 } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import api from '@/utils/api';
import KullaniciIslemDialog from '@/components/admin/KullaniciIslemDialog';

// Kullanıcıların profilden gönderdiği hesap silme talepleri (Kullanıcı Onayları sayfasında).
const SilmeTalepleriPanel = () => {
  const [talepler, setTalepler] = useState([]);
  const [loading, setLoading] = useState(true);
  const [hedef, setHedef] = useState(null);
  const [busyId, setBusyId] = useState(null);

  const load = async () => {
    try {
      setLoading(true);
      const r = await api.get('/users/silme-talepleri');
      setTalepler(r.data?.talepler || []);
    } catch (e) {
      toast.error(e?.response?.data?.detail || 'Silme talepleri yüklenemedi');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const kapat = async (u) => {
    if (!window.confirm(`${u.email} kullanıcısının silme talebi kapatılsın mı? Hesap silinmez.`)) return;
    try {
      setBusyId(u.id);
      await api.post(`/users/${u.id}/silme-talebi-reddet`, { gerekce: null });
      toast.success('Talep kapatıldı');
      load();
    } catch (e) {
      toast.error(e?.response?.data?.detail || 'İşlem başarısız');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-3" data-testid="silme-talepleri-panel">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-slate-800 flex items-center gap-2">
          <Trash2 className="h-5 w-5 text-red-600" />
          Hesap silme talepleri
        </h2>
        <Badge variant="secondary">{talepler.length} talep</Badge>
      </div>
      <Card>
        <CardContent className="p-0">
          {loading ? (
            <div className="flex justify-center p-6"><Loader2 className="h-5 w-5 animate-spin text-slate-400" /></div>
          ) : talepler.length === 0 ? (
            <p className="p-4 text-sm text-slate-500">Bekleyen silme talebi yok.</p>
          ) : (
            <ul className="divide-y">
              {talepler.map((u) => (
                <li key={u.id} className="p-4 flex flex-col sm:flex-row sm:items-center gap-3" data-testid={`silme-talebi-${u.id}`}>
                  <div className="flex-1 min-w-0">
                    <p className="font-medium text-slate-800 truncate">
                      {u.ad || u.soyad ? `${u.ad || ''} ${u.soyad || ''}`.trim() : `@${u.username}`}
                    </p>
                    <p className="text-xs text-slate-500 break-all">{u.email}{u.firma_adi ? ` · ${u.firma_adi}` : ''}</p>
                    <p className="text-xs text-slate-500 mt-1">
                      {new Date(u.silme_talebi?.tarih).toLocaleDateString('tr-TR')}
                      {u.silme_talebi?.gerekce ? ` — ${u.silme_talebi.gerekce}` : ''}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <Button variant="outline" size="sm" disabled={busyId === u.id} onClick={() => kapat(u)}>
                      Talebi kapat
                    </Button>
                    <Button
                      size="sm"
                      className="bg-red-600 hover:bg-red-700 text-white"
                      onClick={() => setHedef(u)}
                      data-testid={`silme-talebi-sil-${u.id}`}
                    >
                      Sil…
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
      <KullaniciIslemDialog
        open={!!hedef}
        onOpenChange={(o) => { if (!o) setHedef(null); }}
        hedef={hedef}
        islem="sil"
        onDone={load}
      />
    </div>
  );
};

export default SilmeTalepleriPanel;
