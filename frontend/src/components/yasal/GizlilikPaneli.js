import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { AlertTriangle, ExternalLink, Loader2, ShieldCheck } from 'lucide-react';
import api from '@/utils/api';
import { Button } from '@/components/ui/button';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { ISLEM_ADI, KANAL_ADI, metinYolu } from '@/components/yasal/yasalYardim';
import { yasalBekleyenAyarla } from '@/utils/yasalKapi';
import BasvuruFormu from '@/components/yasal/BasvuruFormu';
import { BASVURU_DURUM, BASVURU_TUR_ADI } from '@/components/yasal/basvuruYardim';
import { tarihTR } from '@/components/yasal/yasalYardim';

const DURUM = {
  onaylandi: { yazi: 'Onaylandı', renk: 'text-green-700 bg-green-50 border-green-200' },
  okundu: { yazi: 'Okundu', renk: 'text-blue-700 bg-blue-50 border-blue-200' },
  eski_surum: { yazi: 'Eski sürüm onaylı', renk: 'text-amber-800 bg-amber-50 border-amber-200' },
  geri_cekildi: { yazi: 'Rıza geri çekildi', renk: 'text-red-700 bg-red-50 border-red-200' },
  onaylanmadi: { yazi: 'Onaylanmadı', renk: 'text-slate-600 bg-slate-50 border-slate-200' },
  bekliyor: { yazi: 'Okunmadı', renk: 'text-slate-600 bg-slate-50 border-slate-200' },
  bilgi: { yazi: 'Bilgilendirme', renk: 'text-slate-600 bg-slate-50 border-slate-200' },
};

/** Profil > Gizlilik: onaylanan metinler, yeniden okuma, açık rızayı geri çekme. */
export default function GizlilikPaneli({ onSilmeTalebi }) {
  const [veri, setVeri] = useState(null);
  const [geriCek, setGeriCek] = useState(null);
  const [bekle, setBekle] = useState('');
  const [basvurular, setBasvurular] = useState([]);
  const [formAcik, setFormAcik] = useState(false);

  const yukle = useCallback(() => {
    api.get('/yasal/benim').then((r) => setVeri(r.data)).catch(() => setVeri({ metinler: [], gecmis: [] }));
    api.get('/kvkk-basvuru/benim').then((r) => setBasvurular(r.data || [])).catch(() => {});
  }, []);
  useEffect(() => { yukle(); }, [yukle]);

  const onayla = async (m) => {
    setBekle(m.metin_id);
    try {
      await api.post('/yasal/onay', { kanal: 'profil', kalemler: [{ surum_id: m.surum_id, islem: 'onay' }] });
      toast.success(`${m.ad} onaylandı`);
      yukle();
    } catch (e) { toast.error(e?.response?.data?.detail || 'Kaydedilemedi'); } finally { setBekle(''); }
  };

  const geriCekOnayla = async () => {
    const m = geriCek;
    setGeriCek(null);
    setBekle(m.metin_id);
    try {
      const r = await api.post('/yasal/geri-cek', { metin_id: m.metin_id });
      toast.success('Rızanız geri çekildi');
      if (r.data.hesap_kilitli) {
        yasalBekleyenAyarla(true);
        window.location.href = '/onaylar';
        return;
      }
      yukle();
    } catch (e) { toast.error(e?.response?.data?.detail || 'İşlem yapılamadı'); } finally { setBekle(''); }
  };

  if (!veri) return <div className="flex justify-center py-8 text-slate-400"><Loader2 className="h-5 w-5 animate-spin" /></div>;

  return (
    <div className="space-y-5" data-testid="gizlilik-paneli">
      <div className="flex items-start gap-2">
        <ShieldCheck className="h-5 w-5 text-blue-600 mt-0.5" />
        <p className="text-sm text-slate-600">Onayladığınız yasal metinler ve rızalarınız. Metinleri istediğiniz zaman yeniden okuyabilirsiniz.</p>
      </div>

      {!veri.metinler.length && <p className="text-sm text-slate-500">Henüz yayımlanmış bir yasal metin yok.</p>}
      <ul className="space-y-3">
        {veri.metinler.map((m) => {
          const d = DURUM[m.durum] || DURUM.bilgi;
          return (
            <li key={m.metin_id} className="rounded-lg border bg-white p-4 space-y-2" data-testid={`gizlilik-metin-${m.tur}`}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-slate-800">{m.ad}</span>
                <span className="text-xs text-slate-500">v{m.surum_no}</span>
                {m.zorunlu && <span className="text-xs text-slate-500">· zorunlu</span>}
                <span className={`ml-auto text-xs px-2 py-0.5 rounded-full border ${d.renk}`}>{d.yazi}</span>
              </div>
              {m.son_kayit && (
                <p className="text-xs text-slate-500">
                  {ISLEM_ADI[m.son_kayit.islem]} · v{m.son_kayit.surum_no} · {m.son_kayit_tr}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <Link to={metinYolu(m.public_yol)} target="_blank" className="inline-flex items-center gap-1 text-sm text-blue-600 hover:underline">
                  Metni oku <ExternalLink className="h-3.5 w-3.5" />
                </Link>
                {m.onay_tipi === 'onay' && m.durum === 'onaylandi' && (
                  <Button variant="ghost" size="sm" className="ml-auto text-red-600 h-8" disabled={bekle === m.metin_id}
                    onClick={() => setGeriCek(m)} data-testid={`geri-cek-${m.tur}`}>Rızayı geri çek</Button>
                )}
                {m.onay_tipi === 'onay' && !m.zorunlu && m.durum !== 'onaylandi' && (
                  <Button variant="outline" size="sm" className="ml-auto h-8" disabled={bekle === m.metin_id} onClick={() => onayla(m)}>Onay ver</Button>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      {veri.gecmis.length > 0 && (
        <details className="rounded-lg border bg-white">
          <summary className="cursor-pointer select-none p-3 text-sm font-medium text-slate-700">İşlem geçmişi ({veri.gecmis.length})</summary>
          <ul className="divide-y divide-slate-100 border-t text-sm">
            {veri.gecmis.map((c) => (
              <li key={c.id} className="px-3 py-2 flex flex-col sm:flex-row sm:gap-3">
                <span className="text-slate-800 sm:flex-1">{c.metin_adi} v{c.surum_no} — {ISLEM_ADI[c.islem]}</span>
                <span className="text-xs text-slate-500">{c.tarih_tr} · {KANAL_ADI[c.kanal]}</span>
              </li>
            ))}
          </ul>
        </details>
      )}

      <section className="rounded-lg border bg-white p-4 space-y-3" data-testid="kvkk-basvuru-bolumu">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex-1 min-w-0">
            <h3 className="font-medium text-slate-800">KVKK başvurusu</h3>
            <p className="text-xs text-slate-500">Verilerinizi öğrenme, düzeltme, silme ya da onayınızı geri çekme talebi. En geç 30 gün içinde yanıtlanır.</p>
          </div>
          {!formAcik && <Button variant="outline" size="sm" onClick={() => setFormAcik(true)}>Başvuru yap</Button>}
        </div>
        {formAcik && (
          <BasvuruFormu gonder={async (g) => {
            const r = await api.post('/kvkk-basvuru', g);
            toast.success(`Başvurunuz alındı (${r.data.basvuru_no})`);
            setFormAcik(false);
            yukle();
          }} />
        )}
        {basvurular.length > 0 && (
          <ul className="divide-y divide-slate-100 border-t pt-1">
            {basvurular.map((b) => (
              <li key={b.id} className="py-2 text-sm space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-slate-800">{b.basvuru_no}</span>
                  <span className="text-slate-600">{BASVURU_TUR_ADI[b.tur]}</span>
                  <span className={`ml-auto text-xs px-2 py-0.5 rounded-full border ${BASVURU_DURUM[b.durum]?.renk || ''}`}>{BASVURU_DURUM[b.durum]?.ad || b.durum}</span>
                </div>
                <p className="text-xs text-slate-500">
                  {tarihTR(b.basvuru_tarihi, true)}{b.kalan_gun != null && ` · yanıt için en geç ${tarihTR(b.son_tarih)}`}
                </p>
                {b.cevap && <p className="text-slate-700 bg-slate-50 rounded p-2 whitespace-pre-line">{b.cevap}</p>}
              </li>
            ))}
          </ul>
        )}
      </section>

      <AlertDialog open={!!geriCek} onOpenChange={(o) => !o && setGeriCek(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              {geriCek?.zorunlu && <AlertTriangle className="h-5 w-5 text-red-600" />}
              {geriCek?.ad} için rızanız geri çekilsin mi?
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm text-slate-600">
                {geriCek?.zorunlu ? (
                  <>
                    <p className="font-medium text-red-700">Bu metin hizmetin kullanımı için zorunludur. Rızanızı geri çekerseniz
                      yeniden onaylayana kadar hesabınızı kullanamazsınız.</p>
                    <p>Hesabınızın ve kişisel verilerinizin silinmesini istiyorsanız
                      {' '}<button type="button" className="underline text-blue-600" onClick={() => { setGeriCek(null); onSilmeTalebi?.(); }}>hesap silme talebi</button>{' '}
                      oluşturabilirsiniz.</p>
                  </>
                ) : (
                  <p>Geri çekme işlemi kaydedilir; dilediğiniz zaman yeniden onay verebilirsiniz.</p>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Vazgeç</AlertDialogCancel>
            <AlertDialogAction onClick={geriCekOnayla} className="bg-red-600 hover:bg-red-700">Geri çek</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
