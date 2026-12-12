/**
 * Müşteri Portalı › seçili firma › Projeler (backend: /api/projeler, yazma yalnız admin).
 * Proje Yönetim Paneli'nden buraya taşındı; firma adı seçili müşteri firmasıdır ve değiştirilemez.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { FolderKanban, Loader2, MapPin, Pencil, Plus, Trash2 } from 'lucide-react';
import api from '@/utils/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';

const DURUMLAR = ['Aktif', 'Tamamlandı', 'Askıda', 'İptal'];
const DURUM_RENK = {
  Aktif: 'bg-emerald-100 text-emerald-800', Tamamlandı: 'bg-blue-100 text-blue-800',
  Askıda: 'bg-amber-100 text-amber-800', İptal: 'bg-gray-100 text-gray-700',
};
const BOS = { proje_adi: '', proje_kodu: '', lokasyon: '', baslangic_tarihi: '', bitis_tarihi: '', durum: 'Aktif', aciklama: '' };
const hata = (e, v) => {
  const d = e?.response?.data?.detail;
  return Array.isArray(d) ? (d[0]?.msg || v) : (typeof d === 'string' ? d : v);
};
const trTarih = (v) => (v ? new Date(`${String(v).slice(0, 10)}T00:00:00`).toLocaleDateString('tr-TR') : '');

function Alan({ etiket, zorunlu, className = '', children }) {
  return (
    <label className={`block space-y-1 ${className}`}>
      <span className="text-sm font-medium text-gray-700">{etiket}{zorunlu && <span className="text-red-600"> *</span>}</span>
      {children}
    </label>
  );
}

export default function FirmaProjeleri({ firma }) {
  const [projeler, setProjeler] = useState(null);
  const [form, setForm] = useState(null); // null kapalı; {..., id?}
  const [kaydediliyor, setKaydediliyor] = useState(false);
  const [sil, setSil] = useState(null);

  const yukle = useCallback(async () => {
    try {
      const { data } = await api.get('/projeler');
      setProjeler((data || []).filter((p) => p.firma_adi === firma)
        .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))));
    } catch (e) {
      toast.error(hata(e, 'Projeler alınamadı'));
      setProjeler([]);
    }
  }, [firma]);
  useEffect(() => { setProjeler(null); yukle(); }, [yukle]);

  const d = (alan, ek = {}) => ({ value: form?.[alan] || '', onChange: (e) => setForm((o) => ({ ...o, [alan]: e.target.value })), className: 'h-11', ...ek });

  const kaydet = async (e) => {
    e.preventDefault();
    if (form.baslangic_tarihi && form.bitis_tarihi && form.bitis_tarihi < form.baslangic_tarihi) {
      toast.error('Bitiş tarihi başlangıçtan önce olamaz');
      return;
    }
    setKaydediliyor(true);
    try {
      const govde = { ...BOS, ...Object.fromEntries(Object.keys(BOS).map((k) => [k, (form[k] || '').trim() || null])), firma_adi: firma };
      govde.durum = govde.durum || 'Aktif';
      if (form.id) await api.put(`/projeler/${form.id}`, govde);
      else await api.post('/projeler', govde);
      toast.success(form.id ? 'Proje güncellendi' : 'Proje oluşturuldu');
      setForm(null);
      yukle();
    } catch (err) {
      toast.error(hata(err, 'Proje kaydedilemedi'));
    } finally {
      setKaydediliyor(false);
    }
  };

  return (
    <Card>
      <CardContent className="space-y-3 p-4 sm:p-6" data-testid="portal-projeler">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 font-semibold text-gray-900"><FolderKanban className="h-4 w-4" /> Projeler</h3>
          <Button type="button" size="sm" onClick={() => setForm({ ...BOS })} data-testid="portal-proje-ekle"><Plus className="mr-1 h-3.5 w-3.5" />Proje ekle</Button>
        </div>
        {projeler === null ? (
          <Loader2 className="mx-auto h-5 w-5 animate-spin text-gray-400" />
        ) : projeler.length === 0 ? (
          <p className="text-sm text-gray-500">Bu firmanın projesi yok. İş emri açabilmek için önce proje ekleyin.</p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {projeler.map((p) => (
              <li key={p.id} className="flex items-start gap-2 p-3">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-gray-900">
                    <span className="[overflow-wrap:anywhere]">{p.proje_adi}</span>
                    <span className={`rounded-full px-2 py-0.5 text-xs ${DURUM_RENK[p.durum] || DURUM_RENK.İptal}`}>{p.durum || 'Aktif'}</span>
                  </p>
                  <p className="text-xs text-gray-500">
                    {[p.proje_kodu, [trTarih(p.baslangic_tarihi), trTarih(p.bitis_tarihi)].filter(Boolean).join(' – ')].filter(Boolean).join(' · ')}
                  </p>
                  {p.lokasyon && <p className="flex items-center gap-1 text-xs text-gray-500"><MapPin className="h-3 w-3 shrink-0" />{p.lokasyon}</p>}
                </div>
                <Button type="button" variant="ghost" size="sm" aria-label={`${p.proje_adi} düzenle`} onClick={() => setForm({ ...BOS, ...p })}><Pencil className="h-4 w-4" /></Button>
                <Button type="button" variant="ghost" size="sm" className="text-red-600" aria-label={`${p.proje_adi} sil`} onClick={() => setSil(p)}><Trash2 className="h-4 w-4" /></Button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>

      <Dialog open={!!form} onOpenChange={(o) => !o && setForm(null)}>
        <DialogContent data-uzun-icerik className="sm:max-w-2xl" data-testid="portal-proje-dialog">
          <DialogHeader>
            <DialogTitle>{form?.id ? 'Projeyi düzenle' : 'Yeni proje'}</DialogTitle>
            <DialogDescription>{firma}</DialogDescription>
          </DialogHeader>
          <form id="portal-proje-formu" onSubmit={kaydet} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Alan etiket="Proje adı" zorunlu className="sm:col-span-2"><Input {...d('proje_adi')} required minLength={2} maxLength={200} placeholder="Örn: Ankara Konut Projesi" /></Alan>
            <Alan etiket="Proje kodu" zorunlu><Input {...d('proje_kodu')} required maxLength={60} placeholder="Örn: PRJ-2026-001" /></Alan>
            <Alan etiket="Durum">
              <select {...d('durum')} className="h-11 w-full rounded-md border border-input bg-background px-3 text-sm">
                {DURUMLAR.map((x) => <option key={x} value={x}>{x}</option>)}
              </select>
            </Alan>
            <Alan etiket="Lokasyon" className="sm:col-span-2"><Input {...d('lokasyon')} maxLength={300} /></Alan>
            <Alan etiket="Başlangıç tarihi"><Input type="date" {...d('baslangic_tarihi')} /></Alan>
            <Alan etiket="Bitiş tarihi"><Input type="date" {...d('bitis_tarihi')} /></Alan>
            <Alan etiket="Açıklama" className="sm:col-span-2">
              <Textarea value={form?.aciklama || ''} onChange={(e) => setForm((o) => ({ ...o, aciklama: e.target.value }))} rows={2} maxLength={2000} />
            </Alan>
          </form>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={() => setForm(null)}>Vazgeç</Button>
            <Button type="submit" form="portal-proje-formu" disabled={kaydediliyor} data-testid="portal-proje-kaydet">
              {kaydediliyor && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}{form?.id ? 'Kaydet' : 'Projeyi oluştur'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!sil} onOpenChange={(o) => !o && setSil(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Proje silinsin mi?</AlertDialogTitle>
            <AlertDialogDescription>{sil?.proje_adi} projesi kalıcı olarak silinir. Projeye bağlı raporlar ve iş emirleri silinmez.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Vazgeç</AlertDialogCancel>
            <AlertDialogAction className="bg-red-600 hover:bg-red-700" onClick={async () => {
              const p = sil; setSil(null);
              try { await api.delete(`/projeler/${p.id}`); toast.success('Proje silindi'); yukle(); } catch (err) { toast.error(hata(err, 'Silinemedi')); }
            }}>Sil</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
