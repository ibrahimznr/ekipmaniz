/**
 * GecmisListesi — bir kalemin bütün düzeltmeleri: kim, ne zaman, eski → yeni, sebep.
 * "Düzeltmeyi geri al" duzeltilmis_miktar'ı bir önceki değere döndürür; bu da geçmişe yeni kayıt olarak
 * yazılır (eski kayıtlar silinmez). Kuyrukta bekleyen işlemler en üstte "gönderilmeyi bekliyor" diye görünür.
 */
import React, { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cachedGet } from '@/services/offlineReadApi';
import { CloudOff, Loader2, RotateCcw, Undo2 } from 'lucide-react';
import { ALAN_ETIKET, degerGoster, sayi, tarihSaat } from './metrajOrtak';

export default function GecmisListesi({ kalem, bekleyenOps = [], duzeltmeYetkisi, onGeriAl, isleniyor }) {
  const [veri, setVeri] = useState(null);
  const [hata, setHata] = useState('');
  const [sebep, setSebep] = useState('');

  useEffect(() => {
    let iptal = false;
    if (kalem._yeni) { setVeri({ kayitlar: [], geri_alinabilir: false }); return undefined; }
    cachedGet(`/api/metraj/kalemler/${kalem.id}/gecmis`, { tekil: true })
      .then((r) => { if (!iptal) setVeri(r.data && !Array.isArray(r.data) ? r.data : { kayitlar: [] }); })
      .catch((e) => {
        if (iptal) return;
        setHata(e?.code === 'CEVRIMDISI_YOK' ? 'Çevrimdışı: bu kalemin geçmişi cihazda yok.' : 'Geçmiş yüklenemedi');
        setVeri({ kayitlar: [] });
      });
    return () => { iptal = true; };
  }, [kalem.id, kalem._yeni]);

  if (!veri) return <div className="flex justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-gray-400" /></div>;
  const kayitlar = veri.kayitlar || [];
  // Kuyrukta bu kalem için işlem varken geri alma hedefi eski olabilir: önce bekleyenler gönderilmeli
  const geriAlinabilir = veri.geri_alinabilir && bekleyenOps.length === 0;

  return (
    <div className="space-y-3" data-testid="gecmis-listesi">
      <div className="rounded-lg bg-slate-50 p-3 text-govde">
        Proje miktarı <b>{sayi(kalem.proje_miktari)} {kalem.birim}</b>
        {kalem.duzeltilmis_miktar !== null && kalem.duzeltilmis_miktar !== undefined && (
          <> · düzeltilmiş <b className="text-amber-700">{sayi(kalem.duzeltilmis_miktar)} {kalem.birim}</b></>
        )}
      </div>

      {bekleyenOps.length > 0 && (
        <ul className="space-y-2">
          {bekleyenOps.map((o) => (
            <li key={o.op_id} className="rounded-lg border border-dashed border-sky-300 bg-sky-50 p-3 text-govde" data-testid="gecmis-bekleyen">
              <div className="flex items-center gap-1 font-medium text-sky-800">
                <CloudOff className="h-4 w-4" aria-hidden="true" />
                {o.status === 'conflict' ? 'Çakışma — hangi değerin geçerli olacağını seçin' : 'Gönderilmeyi bekliyor'}
              </div>
              <div className="mt-1 text-slate-700">
                {o.entity === 'metraj_geri_al' ? 'Düzeltmeyi geri al'
                  : o.entity === 'metraj_kalemler' ? 'Kalem eklendi'
                    : Object.keys(ALAN_ETIKET).filter((a) => a in (o.data || {}))
                      .map((a) => `${ALAN_ETIKET[a]} → ${degerGoster(a, o.data[a])}`).join(' · ')}
              </div>
              {o.data?.sebep && <div className="mt-0.5 text-slate-600">Sebep: {o.data.sebep}</div>}
            </li>
          ))}
        </ul>
      )}

      {hata && <p className="text-govde text-amber-700">{hata}</p>}
      {kayitlar.length === 0 && !bekleyenOps.length && !hata && (
        <p className="text-govde text-gray-500">Bu kalemde düzeltme yok.</p>
      )}
      <ol className="space-y-2">
        {kayitlar.map((k) => (
          <li key={k.id} className={`rounded-lg border p-3 text-govde ${k.geri_alinan_id ? 'border-slate-300 bg-slate-50' : 'bg-white'}`}
            data-testid="gecmis-kayit">
            <div className="flex flex-wrap items-center gap-x-2 text-ikincil text-gray-500">
              <span>{tarihSaat(k.tarih)}</span><span>·</span><span className="font-medium text-gray-700">{k.kullanici_adi || '—'}</span>
              {k.geri_alinan_id && (
                <span className="inline-flex items-center gap-0.5 rounded bg-slate-200 px-1.5 text-slate-700">
                  <Undo2 className="h-3 w-3" aria-hidden="true" />geri alma
                </span>
              )}
            </div>
            <div className="mt-1">
              <span className="font-medium">{ALAN_ETIKET[k.alan] || k.alan}:</span>{' '}
              <span className="text-gray-500 line-through">{degerGoster(k.alan, k.eski_deger)}</span>{' → '}
              <span className="font-semibold">{degerGoster(k.alan, k.yeni_deger)}</span>
            </div>
            <div className="mt-0.5 text-gray-700">Sebep: {k.sebep}</div>
          </li>
        ))}
      </ol>

      {duzeltmeYetkisi && veri.geri_alinabilir && bekleyenOps.length > 0 && (
        <p className="text-ikincil text-gray-500">Bekleyen işlemler gönderildikten sonra geri alabilirsiniz.</p>
      )}
      {duzeltmeYetkisi && geriAlinabilir && (
        <div className="space-y-2 border-t pt-3" data-testid="geri-al-alani">
          <Label htmlFor="ga-sebep">Geri alma notu <span className="text-gray-500">(isteğe bağlı)</span></Label>
          <Input id="ga-sebep" value={sebep} onChange={(e) => setSebep(e.target.value)} maxLength={500}
            placeholder="Düzeltme geri alındı" className="h-12 md:h-10" />
          <Button type="button" variant="outline" disabled={isleniyor} className="min-h-dokunma w-full md:min-h-0 md:w-auto"
            onClick={() => onGeriAl(sebep.trim())} data-testid="geri-al">
            {isleniyor ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RotateCcw className="mr-2 h-4 w-4" />}
            Düzeltmeyi geri al → {veri.geri_alinacak_deger === null || veri.geri_alinacak_deger === undefined
              ? 'proje miktarı' : `${sayi(veri.geri_alinacak_deger)} ${kalem.birim}`}
          </Button>
        </div>
      )}
    </div>
  );
}
