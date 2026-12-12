/**
 * Ekipman Excel dışa aktarma: hangi sütunların (ekipman özelliklerinin) yazılacağını sorar.
 * Katalog backend'den (`GET /api/excel/sutunlar`, services/rapor_excel.py) gelir; son seçim cihazda saklanır.
 * `onConfirm(sutunlar)` seçilen anahtarları katalog sırasıyla verir.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { FileDown, Loader2 } from 'lucide-react';
import api from '@/utils/api';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';

const SAKLAMA = 'ekipmaniz.excelSutunlari';
let katalogOnbellek = null;

const kayitliSecim = () => {
  try {
    const v = JSON.parse(localStorage.getItem(SAKLAMA) || 'null');
    return Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
};

export default function ExcelSutunSecimi({ open, onOpenChange, onConfirm, ozet, aktariliyor = false }) {
  const [katalog, setKatalog] = useState(katalogOnbellek);
  const [secili, setSecili] = useState(new Set());
  const [hata, setHata] = useState('');

  useEffect(() => {
    if (!open) return;
    setHata('');
    const uygula = (k) => {
      const gecerli = new Set(k.gruplar.flatMap((g) => g.sutunlar.map((s) => s.anahtar)));
      const kayitli = (kayitliSecim() || []).filter((a) => gecerli.has(a));
      setSecili(new Set(kayitli.length ? kayitli : k.varsayilan));
    };
    if (katalogOnbellek) {
      setKatalog(katalogOnbellek);
      uygula(katalogOnbellek);
      return;
    }
    api.get('/excel/sutunlar')
      .then(({ data }) => { katalogOnbellek = data; setKatalog(data); uygula(data); })
      .catch(() => setHata('Sütun listesi alınamadı. İnternet bağlantınızı kontrol edin.'));
  }, [open]);

  const sirali = useMemo(
    () => (katalog ? katalog.gruplar.flatMap((g) => g.sutunlar.map((s) => s.anahtar)).filter((a) => secili.has(a)) : []),
    [katalog, secili],
  );

  const degistir = (anahtarlar, acik) => setSecili((o) => {
    const y = new Set(o);
    anahtarlar.forEach((a) => (acik ? y.add(a) : y.delete(a)));
    return y;
  });

  const onayla = () => {
    try { localStorage.setItem(SAKLAMA, JSON.stringify(sirali)); } catch { /* depolama kapalı */ }
    onConfirm(sirali);
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !aktariliyor && onOpenChange(o)}>
      <DialogContent className="flex max-h-[92vh] w-[calc(100vw-1rem)] max-w-3xl flex-col gap-3 p-4 sm:p-6" data-testid="excel-sutun-dialog">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><FileDown className="h-5 w-5 text-emerald-700" />Excel'e aktar</DialogTitle>
          <DialogDescription>
            {ozet ? <span className="block text-slate-700">{ozet}</span> : null}
            <span className="mt-1 block">Excel dosyasında yer alacak ekipman özelliklerini (sütun başlıklarını) seçin.</span>
          </DialogDescription>
        </DialogHeader>

        {hata && <p className="rounded-md border border-red-200 bg-red-50 p-2 text-sm text-red-800">{hata}</p>}
        {!katalog && !hata && <p className="flex items-center gap-2 text-sm text-gray-500"><Loader2 className="h-4 w-4 animate-spin" />Sütunlar yükleniyor…</p>}

        {katalog && (
          <>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <Button type="button" variant="outline" size="sm" className="h-9" onClick={() => setSecili(new Set(katalog.varsayilan))} data-testid="excel-sutun-varsayilan">Önerilen</Button>
              <Button type="button" variant="outline" size="sm" className="h-9" onClick={() => setSecili(new Set(katalog.gruplar.flatMap((g) => g.sutunlar.map((s) => s.anahtar))))} data-testid="excel-sutun-tumu">Tümü</Button>
              <Button type="button" variant="outline" size="sm" className="h-9" onClick={() => setSecili(new Set())} data-testid="excel-sutun-hicbiri">Hiçbiri</Button>
              <span className="ml-auto text-gray-600" data-testid="excel-sutun-sayi">{sirali.length} sütun seçili</span>
            </div>
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
              {katalog.gruplar.map((g) => {
                const anahtarlar = g.sutunlar.map((s) => s.anahtar);
                const hepsi = anahtarlar.every((a) => secili.has(a));
                const bazi = !hepsi && anahtarlar.some((a) => secili.has(a));
                return (
                  <fieldset key={g.grup} className="rounded-lg border border-gray-200 p-3">
                    <legend className="px-1">
                      <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-gray-900">
                        <input type="checkbox" className="h-4 w-4 accent-emerald-600" checked={hepsi}
                          ref={(el) => { if (el) el.indeterminate = bazi; }}
                          onChange={(e) => degistir(anahtarlar, e.target.checked)} />
                        {g.grup}
                      </label>
                    </legend>
                    <div className="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-2 lg:grid-cols-3">
                      {g.sutunlar.map((s) => (
                        <label key={s.anahtar} className="flex min-h-[36px] cursor-pointer items-center gap-2 rounded px-1 text-sm text-gray-800 hover:bg-gray-50">
                          <input type="checkbox" className="h-4 w-4 shrink-0 accent-emerald-600" checked={secili.has(s.anahtar)}
                            onChange={(e) => degistir([s.anahtar], e.target.checked)} data-testid={`excel-sutun-${s.anahtar}`} />
                          <span className="[overflow-wrap:anywhere]">{s.baslik}</span>
                        </label>
                      ))}
                    </div>
                  </fieldset>
                );
              })}
            </div>
          </>
        )}

        <DialogFooter className="gap-2 sm:gap-0">
          <Button type="button" variant="outline" className="h-11 md:h-10" disabled={aktariliyor} onClick={() => onOpenChange(false)} data-testid="excel-sutun-iptal">Vazgeç</Button>
          <Button type="button" className="h-11 bg-emerald-600 text-white hover:bg-emerald-700 md:h-10" disabled={aktariliyor || !sirali.length} onClick={onayla} data-testid="excel-sutun-indir">
            {aktariliyor ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Hazırlanıyor…</> : <><FileDown className="mr-2 h-4 w-4" />Excel'i indir</>}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
