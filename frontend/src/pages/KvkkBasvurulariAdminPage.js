import React, { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { AlertTriangle, FileDown, FileJson, Inbox, Loader2, UserX } from 'lucide-react';
import Layout from '@/components/Layout';
import api from '@/utils/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { BASVURU_DURUM, BASVURU_TUR_ADI } from '@/components/yasal/basvuruYardim';
import { dosyaIndir, tarihTR } from '@/components/yasal/yasalYardim';

const FILTRELER = [
  { deger: 'acik', ad: 'Açık' }, { deger: '', ad: 'Tümü' },
  { deger: 'sonuclandi', ad: 'Sonuçlandı' }, { deger: 'reddedildi', ad: 'Reddedildi' },
];
const hata = (e, v) => e?.response?.data?.detail || v;

function KalanGun({ b }) {
  if (b.kalan_gun == null) return null;
  const renk = b.gecikti ? 'bg-red-600 text-white border-red-600'
    : b.uyari ? 'bg-red-50 text-red-700 border-red-300' : 'bg-slate-50 text-slate-600 border-slate-200';
  return (
    <span className={`inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full border whitespace-nowrap ${renk}`} data-testid="kalan-gun">
      {(b.uyari || b.gecikti) && <AlertTriangle className="h-3 w-3" />}
      {b.gecikti ? `${-b.kalan_gun} gün gecikti` : `${b.kalan_gun} gün kaldı`}
    </span>
  );
}

function DurumRozeti({ durum }) {
  const d = BASVURU_DURUM[durum];
  return <span className={`text-xs px-2 py-0.5 rounded-full border whitespace-nowrap ${d?.renk || ''}`}>{d?.ad || durum}</span>;
}

function BasvuruDetay({ id, onKapat, onDegisti }) {
  const [b, setB] = useState(null);
  const [durum, setDurum] = useState('');
  const [cevap, setCevap] = useState('');
  const [eposta, setEposta] = useState(true);
  const [bekle, setBekle] = useState('');
  const [silOnay, setSilOnay] = useState(false);

  const yukle = useCallback(() => {
    api.get(`/kvkk-basvuru/admin/${id}`).then((r) => { setB(r.data); setDurum(r.data.durum); setCevap(r.data.cevap || ''); })
      .catch((e) => toast.error(hata(e, 'Başvuru yüklenemedi')));
  }, [id]);
  useEffect(() => { if (id) { setB(null); yukle(); } }, [id, yukle]);

  const acik = b && ['yeni', 'islemde'].includes(b.durum);
  const kaydet = async () => {
    setBekle('kaydet');
    try {
      const r = await api.post(`/kvkk-basvuru/admin/${id}/durum`, { durum, cevap, eposta_gonder: eposta });
      toast.success(r.data.eposta_gonderildi ? 'Kaydedildi, başvurana e-posta gönderildi' : 'Kaydedildi');
      yukle(); onDegisti();
    } catch (e) { toast.error(hata(e, 'Kaydedilemedi')); } finally { setBekle(''); }
  };
  const dokum = async (bicim) => {
    setBekle(bicim);
    try { await dosyaIndir(api, `/kvkk-basvuru/admin/${id}/dokum?bicim=${bicim}`, `kisisel-veri.${bicim}`); yukle(); }
    catch { toast.error('Döküm alınamadı'); } finally { setBekle(''); }
  };
  const silmeOnayla = async () => {
    setSilOnay(false);
    setBekle('sil');
    try {
      await api.post(`/kvkk-basvuru/admin/${id}/silme-onayla`, {});
      toast.success('Hesap anonimleştirildi, başvuru sonuçlandı');
      yukle(); onDegisti();
    } catch (e) { toast.error(hata(e, 'İşlem yapılamadı')); } finally { setBekle(''); }
  };

  return (
    <Dialog open={!!id} onOpenChange={(o) => !o && onKapat()}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto" data-testid="kvkk-basvuru-detay">
        <DialogHeader>
          <DialogTitle>{b?.basvuru_no || 'Başvuru'}</DialogTitle>
          <DialogDescription>{b && `${BASVURU_TUR_ADI[b.tur]} · ${tarihTR(b.basvuru_tarihi, true)}`}</DialogDescription>
        </DialogHeader>
        {!b ? <div className="flex justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-slate-400" /></div> : (
          <div className="space-y-4 text-sm">
            <div className="flex flex-wrap items-center gap-2"><DurumRozeti durum={b.durum} /><KalanGun b={b} />
              {b.son_tarih && <span className="text-xs text-slate-500">Yasal son tarih: {tarihTR(b.son_tarih)}</span>}</div>
            <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[120px_1fr]">
              <dt className="text-slate-500">Başvuran</dt><dd>{b.iletisim?.ad_soyad || '—'}</dd>
              <dt className="text-slate-500">E-posta</dt><dd className="break-all">{b.iletisim?.email || '—'}</dd>
              <dt className="text-slate-500">Telefon</dt><dd>{b.iletisim?.telefon || '—'}</dd>
              <dt className="text-slate-500">Kanal</dt><dd>{b.kanal === 'public' ? 'Web formu (e-posta doğrulandı)' : 'Profil > Gizlilik'}</dd>
              <dt className="text-slate-500">Hesap</dt>
              <dd>{b.kullanici ? `${b.kullanici.username} · ${b.kullanici.firma_adi || 'firma yok'}${b.kullanici.hesap_durumu === 'silindi' ? ' (silindi)' : ''}` : 'Eşleşen hesap yok'}</dd>
            </dl>
            <div className="rounded-md bg-slate-50 p-3 whitespace-pre-line text-slate-800">{b.aciklama}</div>

            {b.kullanici && b.kullanici.hesap_durumu !== 'silindi' && (
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" onClick={() => dokum('pdf')} disabled={!!bekle}>
                  {bekle === 'pdf' ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <FileDown className="h-4 w-4 mr-1.5" />}Veri dökümü (PDF)
                </Button>
                <Button variant="outline" size="sm" onClick={() => dokum('json')} disabled={!!bekle}>
                  {bekle === 'json' ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <FileJson className="h-4 w-4 mr-1.5" />}JSON
                </Button>
                {b.tur === 'silme' && acik && (
                  <Button variant="outline" size="sm" className="text-red-700 border-red-300 hover:bg-red-50" onClick={() => setSilOnay(true)} disabled={!!bekle}>
                    <UserX className="h-4 w-4 mr-1.5" />Silmeyi onayla
                  </Button>
                )}
              </div>
            )}

            {acik ? (
              <div className="space-y-3 rounded-md border p-3">
                <div className="space-y-1.5">
                  <Label>Durum</Label>
                  <Select value={durum} onValueChange={setDurum}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {['yeni', 'islemde', 'sonuclandi', 'reddedildi'].map((d) => <SelectItem key={d} value={d}>{BASVURU_DURUM[d].ad}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="cevap">Cevap {['sonuclandi', 'reddedildi'].includes(durum) && <span className="text-red-600">*</span>}</Label>
                  <Textarea id="cevap" rows={4} maxLength={5000} value={cevap} onChange={(e) => setCevap(e.target.value)}
                    placeholder="Başvurana iletilecek yanıt" />
                </div>
                <label className="flex items-center gap-2 text-slate-700"><Switch checked={eposta} onCheckedChange={setEposta} />Cevabı e-postayla gönder</label>
                <Button onClick={kaydet} disabled={bekle === 'kaydet' || (['sonuclandi', 'reddedildi'].includes(durum) && !cevap.trim())}>
                  {bekle === 'kaydet' && <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />}Kaydet
                </Button>
              </div>
            ) : b.cevap && (
              <div className="space-y-1">
                <p className="text-slate-500">Cevap · {tarihTR(b.cevap_tarihi, true)}</p>
                <div className="rounded-md bg-green-50 p-3 whitespace-pre-line text-slate-800">{b.cevap}</div>
              </div>
            )}

            {b.gecmis?.length > 0 && (
              <details className="rounded-md border">
                <summary className="cursor-pointer p-2 text-slate-700">İşlem geçmişi ({b.gecmis.length})</summary>
                <ul className="divide-y border-t">
                  {b.gecmis.slice().reverse().map((g, i) => (
                    <li key={i} className="px-3 py-1.5 text-xs text-slate-600">
                      {tarihTR(g.tarih, true)} · {BASVURU_DURUM[g.durum]?.ad || g.durum} · {g.yapan}{g.not ? ` — ${g.not}` : ''}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}
        <AlertDialog open={silOnay} onOpenChange={setSilOnay}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Silme talebi onaylansın mı?</AlertDialogTitle>
              <AlertDialogDescription>
                {b?.kullanici?.username} hesabı hemen anonimleştirilir: kişisel veriler silinir, iş kayıtlarındaki kimlik bilgileri
                "Silinmiş kullanıcı" olarak değiştirilir. Bu işlem geri alınamaz.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Vazgeç</AlertDialogCancel>
              <AlertDialogAction onClick={silmeOnayla} className="bg-red-600 hover:bg-red-700">Onayla ve anonimleştir</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </DialogContent>
    </Dialog>
  );
}

export default function KvkkBasvurulariAdminPage() {
  const [filtre, setFiltre] = useState('acik');
  const [veri, setVeri] = useState(null);
  const [secili, setSecili] = useState(null);

  const yukle = useCallback(() => {
    api.get(`/kvkk-basvuru/admin${filtre ? `?durum=${filtre}` : ''}`).then((r) => setVeri(r.data))
      .catch((e) => toast.error(hata(e, 'Başvurular yüklenemedi')));
  }, [filtre]);
  useEffect(() => { setVeri(null); yukle(); }, [yukle]);

  return (
    <Layout>
      <div className="max-w-5xl mx-auto space-y-5" data-testid="kvkk-basvurulari-sayfasi">
        <div className="flex items-start gap-3">
          <Inbox className="h-7 w-7 text-indigo-600 shrink-0 mt-1" />
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-800">KVKK Başvuruları</h1>
            <p className="text-sm text-slate-500 mt-1">İlgili kişi başvuruları (md. 11). Yasal yanıt süresi 30 gün; 7 gün kala uyarı verilir.</p>
          </div>
        </div>

        {veri?.ozet && (veri.ozet.uyari > 0 || veri.ozet.gecikti > 0) && (
          <div className="flex items-start gap-2 rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-800" data-testid="basvuru-uyari">
            <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
            <span>{veri.ozet.gecikti > 0 && `${veri.ozet.gecikti} başvurunun yasal süresi geçti. `}
              {veri.ozet.uyari > 0 && `${veri.ozet.uyari} başvurunun yanıt süresine 7 gün ya da daha az kaldı.`}</span>
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          {FILTRELER.map((f) => (
            <button key={f.deger} type="button" onClick={() => setFiltre(f.deger)}
              className={`rounded-full border px-3 py-1.5 text-sm ${filtre === f.deger ? 'bg-slate-800 text-white border-slate-800' : 'bg-white text-slate-700'}`}>
              {f.ad}{f.deger === 'acik' && veri?.ozet ? ` (${veri.ozet.acik})` : ''}
            </button>
          ))}
        </div>

        {!veri && <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-slate-400" /></div>}
        {veri && (
          <Card>
            <CardContent className="p-0">
              <ul className="divide-y divide-slate-100">
                {veri.basvurular.map((b) => (
                  <li key={b.id}>
                    <button type="button" onClick={() => setSecili(b.id)}
                      className="w-full text-left px-4 py-3 hover:bg-slate-50 flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-4">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-slate-800">{b.basvuru_no}</span>
                          <span className="text-sm text-slate-600">{BASVURU_TUR_ADI[b.tur]}</span>
                        </div>
                        <p className="text-xs text-slate-500 truncate">{b.iletisim?.ad_soyad} · {b.iletisim?.email} · {tarihTR(b.basvuru_tarihi, true)}</p>
                        {b.cevap_tarihi && <p className="text-xs text-slate-500">Cevap: {tarihTR(b.cevap_tarihi, true)}</p>}
                      </div>
                      <div className="flex items-center gap-2"><KalanGun b={b} /><DurumRozeti durum={b.durum} /></div>
                    </button>
                  </li>
                ))}
                {!veri.basvurular.length && <li className="px-4 py-8 text-center text-sm text-slate-500">Başvuru yok</li>}
              </ul>
            </CardContent>
          </Card>
        )}
      </div>
      <BasvuruDetay id={secili} onKapat={() => setSecili(null)} onDegisti={yukle} />
    </Layout>
  );
}
