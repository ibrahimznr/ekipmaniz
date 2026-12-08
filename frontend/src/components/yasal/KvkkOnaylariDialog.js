import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { FileDown, FileSpreadsheet, Loader2 } from 'lucide-react';
import api from '@/utils/api';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ISLEM_ADI, KANAL_ADI, dosyaIndir, utcMetni } from '@/components/yasal/yasalYardim';

const ISLEM_RENK = { onay: 'text-green-700', okundu: 'text-blue-700', geri_cekme: 'text-red-700' };

/** Yönetici: kullanıcının KVKK onay kayıtları (hangi metin, sürüm, ne zaman, hangi IP) + PDF/Excel. */
export default function KvkkOnaylariDialog({ kullanici, onKapat }) {
  const [kayitlar, setKayitlar] = useState(null);
  useEffect(() => {
    if (!kullanici) return;
    setKayitlar(null);
    api.get(`/yasal/admin/kullanici/${kullanici.id}`).then((r) => setKayitlar(r.data))
      .catch((e) => { toast.error(e?.response?.data?.detail || 'Kayıtlar yüklenemedi'); setKayitlar([]); });
  }, [kullanici]);

  const indir = (bicim) => dosyaIndir(api, `/yasal/admin/disari-aktar?bicim=${bicim}&user_id=${kullanici.id}`, `kvkk-onaylari.${bicim}`)
    .catch(() => toast.error('Dışa aktarılamadı'));

  return (
    <Dialog open={!!kullanici} onOpenChange={(o) => !o && onKapat()}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto" data-testid="kvkk-onaylari-dialog">
        <DialogHeader>
          <DialogTitle>KVKK Onayları</DialogTitle>
          <DialogDescription>{kullanici?.username} · {kullanici?.firma_adi || 'Firma yok'}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => indir('pdf')}><FileDown className="h-4 w-4 mr-1.5" />PDF</Button>
          <Button variant="outline" size="sm" onClick={() => indir('xlsx')}><FileSpreadsheet className="h-4 w-4 mr-1.5" />Excel</Button>
        </div>
        {!kayitlar && <div className="flex justify-center py-8 text-slate-400"><Loader2 className="h-5 w-5 animate-spin" /></div>}
        {kayitlar && !kayitlar.length && <p className="text-sm text-slate-500 py-4">Bu kullanıcının onay kaydı yok.</p>}
        {kayitlar && kayitlar.length > 0 && (
          <ul className="divide-y divide-slate-100 rounded-md border">
            {kayitlar.map((c) => (
              <li key={c.id} className="p-3 text-sm space-y-0.5">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <span className="font-medium text-slate-800">{c.metin_adi}</span>
                  <span className="text-slate-500">v{c.surum_no}</span>
                  <span className={`font-medium ${ISLEM_RENK[c.islem] || ''}`}>{ISLEM_ADI[c.islem] || c.islem}</span>
                  <span className="ml-auto text-xs text-slate-500">{KANAL_ADI[c.kanal] || c.kanal}</span>
                </div>
                <div className="text-slate-600">{c.tarih_tr} <span className="text-xs text-slate-400">({utcMetni(c.tarih)})</span></div>
                <div className="text-xs text-slate-500 break-all">IP {c.ip || '—'}{c.user_agent ? ` · ${c.user_agent}` : ''}</div>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
