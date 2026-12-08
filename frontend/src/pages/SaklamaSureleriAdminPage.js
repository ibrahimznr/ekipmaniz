import React, { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Archive, Loader2, Play, Save } from 'lucide-react';
import Layout from '@/components/Layout';
import api from '@/utils/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { tarihTR } from '@/components/yasal/yasalYardim';

const ISLEM_ADI = { silme: 'Silme', anonimlestirme: 'Anonimleştirme' };
const TETIK_ADI = { sistem: 'Günlük görev', yonetici: 'Yönetici' };
const hata = (e, v) => e?.response?.data?.detail || v;

function PolitikaSatiri({ p, yerTutucu, onKaydedildi }) {
  const [deger, setDeger] = useState(p.sure_gun ?? '');
  const [bekle, setBekle] = useState(false);
  useEffect(() => { setDeger(p.sure_gun ?? ''); }, [p.sure_gun]);
  const kirli = String(deger) !== String(p.sure_gun ?? '');
  const kaydet = async () => {
    const n = deger === '' ? null : Number(deger);
    if (n !== null && (!Number.isInteger(n) || n < 1)) { toast.error('Süre 1 ya da daha büyük bir tam sayı olmalı'); return; }
    setBekle(true);
    try {
      await api.put(`/saklama/politikalar/${p.tur}`, { sure_gun: n });
      toast.success(`${p.ad}: ${n ? `${n} gün` : 'süre kaldırıldı'}`);
      onKaydedildi();
    } catch (e) { toast.error(hata(e, 'Kaydedilemedi')); } finally { setBekle(false); }
  };
  return (
    <li className={`p-4 space-y-2 ${p.uygulanabilir ? '' : 'opacity-60'}`} data-testid={`saklama-${p.tur}`}>
      <div className="flex flex-wrap items-baseline gap-2">
        <h3 className="font-medium text-slate-800">{p.ad}</h3>
        <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">{ISLEM_ADI[p.islem]}</span>
        {!p.uygulanabilir && <span className="text-xs text-slate-500">modül henüz yok</span>}
      </div>
      <p className="text-sm text-slate-500">{p.aciklama}</p>
      <div className="flex flex-col sm:flex-row sm:items-center gap-2">
        <div className="flex items-center gap-2">
          <Input type="number" min={1} inputMode="numeric" value={deger} onChange={(e) => setDeger(e.target.value)}
            placeholder="—" className="w-28" disabled={!p.uygulanabilir} aria-label={`${p.ad} saklama süresi (gün)`} />
          <span className="text-sm text-slate-600">gün</span>
          {kirli && (
            <Button size="sm" onClick={kaydet} disabled={bekle}>
              {bekle ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <Save className="h-4 w-4 mr-1.5" />}Kaydet
            </Button>
          )}
        </div>
        <span className="text-xs text-slate-500 sm:ml-2">
          {p.sure_gun ? `Son değişiklik: ${p.updated_by || '—'} · ${tarihTR(p.updated_at, true)}` : yerTutucu}
        </span>
      </div>
    </li>
  );
}

export default function SaklamaSureleriAdminPage() {
  const [veri, setVeri] = useState(null);
  const [kayitlar, setKayitlar] = useState([]);
  const [onay, setOnay] = useState(false);
  const [calisiyor, setCalisiyor] = useState(false);

  const yukle = useCallback(() => {
    api.get('/saklama/politikalar').then((r) => setVeri(r.data)).catch((e) => toast.error(hata(e, 'Yüklenemedi')));
    api.get('/saklama/imha-kayitlari?limit=30').then((r) => setKayitlar(r.data)).catch(() => {});
  }, []);
  useEffect(() => { yukle(); }, [yukle]);

  const calistir = async () => {
    setOnay(false);
    setCalisiyor(true);
    try {
      const r = await api.post('/saklama/calistir');
      toast.success(`İmha görevi çalıştı: ${r.data.toplam} kayıt işlendi`);
      yukle();
    } catch (e) { toast.error(hata(e, 'Çalıştırılamadı')); } finally { setCalisiyor(false); }
  };

  const tanimli = veri?.politikalar.filter((p) => p.sure_gun && p.uygulanabilir) || [];

  return (
    <Layout>
      <div className="max-w-4xl mx-auto space-y-5" data-testid="saklama-sayfasi">
        <div className="flex items-start gap-3">
          <Archive className="h-7 w-7 text-indigo-600 shrink-0 mt-1" />
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-800">Saklama Süreleri</h1>
            <p className="text-sm text-slate-500 mt-1">
              Süresi dolan kişisel veriler her gün otomatik silinir ya da anonimleştirilir. Süresi boş bırakılan veri türüne dokunulmaz.
            </p>
          </div>
        </div>

        <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          Gerçek süreler firma avukatı / KVKK danışmanı tarafından belirlenmelidir. {veri?.yer_tutucu}
        </div>

        {!veri && <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-slate-400" /></div>}
        {veri && (
          <Card>
            <CardContent className="p-0">
              <ul className="divide-y divide-slate-100">
                {veri.politikalar.map((p) => <PolitikaSatiri key={p.tur} p={p} yerTutucu={veri.yer_tutucu} onKaydedildi={yukle} />)}
              </ul>
            </CardContent>
          </Card>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
          <h2 className="font-semibold text-slate-800 sm:flex-1">İmha kayıtları</h2>
          <Button variant="outline" onClick={() => setOnay(true)} disabled={calisiyor}>
            {calisiyor ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <Play className="h-4 w-4 mr-1.5" />}Şimdi çalıştır
          </Button>
        </div>
        <Card>
          <CardContent className="p-0">
            <ul className="divide-y divide-slate-100" data-testid="imha-kayitlari">
              {kayitlar.map((k) => (
                <li key={k.id} className="px-4 py-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-slate-800">{tarihTR(k.tarih, true)}</span>
                    <span className="text-slate-500">{TETIK_ADI[k.tetikleyen] || k.tetikleyen}{k.yapan_username ? ` · ${k.yapan_username}` : ''}</span>
                    <span className="ml-auto text-xs px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">{k.toplam} kayıt</span>
                  </div>
                  <ul className="mt-1 text-xs text-slate-600 space-y-0.5">
                    {k.kalemler.map((x) => (
                      <li key={x.tur}>
                        {x.ad}: {x.atlandi ? <span className="text-slate-400">atlandı ({x.atlandi})</span>
                          : <>{x.adet} kayıt · {ISLEM_ADI[x.islem]?.toLowerCase()} · {x.sure_gun} gün{x.hata && <span className="text-red-600"> · hata</span>}</>}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
              {!kayitlar.length && <li className="px-4 py-6 text-center text-sm text-slate-500">Henüz imha kaydı yok</li>}
            </ul>
          </CardContent>
        </Card>
      </div>

      <AlertDialog open={onay} onOpenChange={setOnay}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>İmha görevi şimdi çalıştırılsın mı?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm text-slate-600">
                {tanimli.length ? (
                  <>
                    <p>Süresi dolan kayıtlar kalıcı olarak silinir ya da anonimleştirilir; geri alınamaz:</p>
                    <ul className="list-disc pl-5">{tanimli.map((p) => <li key={p.tur}>{p.ad} — {p.sure_gun} gün</li>)}</ul>
                  </>
                ) : <p>Hiçbir veri türü için süre belirlenmedi; yalnızca imha kaydı oluşturulur.</p>}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Vazgeç</AlertDialogCancel>
            <AlertDialogAction onClick={calistir}>Çalıştır</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Layout>
  );
}
