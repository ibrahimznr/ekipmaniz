/**
 * Metraj proje özeti (/metraj/ozet?proje=…&sistem=…) — seçilen proje ve sistemin bütün blok tiplerini
 * malzeme + çap satırlarında birleştirir: her blok tipi için blok başı / blok adedi / toplam ve GENEL TOPLAM.
 * Çaplar büyükten küçüğe (sunucuda, inç karşılığına göre). İsteğe bağlı boy hesabı; Excel / PDF çıktısı;
 * Excel'den düzeltme yükleme. Özet çevrimdışıyken önbellekten açılır.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import Layout from '@/components/Layout';
import OnbellekRozeti from '@/components/OnbellekRozeti';
import OnlineOnlyButton from '@/components/OnlineOnlyButton';
import BosDurum from '@/components/mobil/BosDurum';
import { Input } from '@/components/ui/input';
import { cachedGet } from '@/services/offlineReadApi';
import api from '@/utils/api';
import { downloadExcel, downloadPdf } from '@/utils/fileDownload';
import { aktifKullanici, izinVar } from '@/utils/izinler';
import { toast } from 'sonner';
import {
  AlertTriangle, ChevronDown, ChevronLeft, FileSpreadsheet, FileText, Loader2, Sigma, Upload,
} from 'lucide-react';
import ExcelIceAktar from '@/components/metraj/ExcelIceAktar';
import { DURUM, SISTEMLER, boyHesapla, hataMetni, sayi } from '@/components/metraj/metrajOrtak';

const SECIM = 'h-12 md:h-10 w-full rounded-md border border-input bg-background px-2 text-base md:text-sm';
const OLCULEMEZ_NOTU = 'Projede sembolik çizim, imalat ölçüsü esas alınmalı';

function OlculemezNotu({ sayisi }) {
  if (!sayisi) return null;
  return (
    <p className="mt-0.5 flex items-start gap-1 text-ikincil text-orange-700">
      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{sayisi} ölçülemez kalem — {OLCULEMEZ_NOTU}</span>
    </p>
  );
}

export default function MetrajOzetPage() {
  const [ara, setAra] = useSearchParams();
  const [projeler, setProjeler] = useState([]);
  const [listeler, setListeler] = useState([]);
  const [oneri, setOneri] = useState(null);
  const [ozet, setOzet] = useState(null);
  const [yukleniyor, setYukleniyor] = useState(false);
  const [hata, setHata] = useState('');
  const [boyAcik, setBoyAcik] = useState(false);
  const [boy, setBoy] = useState('6');
  const [blokBazinda, setBlokBazinda] = useState(false);
  const [iceAktarAcik, setIceAktarAcik] = useState(false);
  const [indiriliyor, setIndiriliyor] = useState('');

  const proje = ara.get('proje') || '';
  const projeSistemleri = useMemo(() => SISTEMLER.filter((s) => listeler.some((l) => l.proje_id === proje && l.sistem === s)),
    [listeler, proje]);
  const sistem = ara.get('sistem') || projeSistemleri[0] || '';
  const yaz = (k, v) => {
    const yeni = new URLSearchParams(ara);
    if (v) yeni.set(k, v); else yeni.delete(k);
    if (k === 'proje') yeni.delete('sistem');
    setAra(yeni, { replace: true });
  };

  useEffect(() => {
    Promise.all([
      cachedGet('/api/projeler').catch(() => ({ data: [] })),
      cachedGet('/api/metraj/listeler').catch(() => ({ data: [] })),
      cachedGet('/api/metraj/oneriler', { tekil: true }).catch(() => ({ data: null })),
    ]).then(([p, l, o]) => {
      const ps = Array.isArray(p.data) ? p.data : [];
      const ls = Array.isArray(l.data) ? l.data : [];
      setProjeler(ps);
      setListeler(ls);
      setOneri(o.data && !Array.isArray(o.data) ? o.data : null);
      // Proje seçili değilse metraj listesi olan ilk projeyi aç
      if (!ara.get('proje')) {
        const ilk = ps.find((x) => ls.some((y) => y.proje_id === x.id));
        if (ilk) yaz('proje', ilk.id);
      }
    });
  }, []); // eslint-disable-line

  const ozetUrl = proje && sistem ? `/metraj/ozet?proje_id=${encodeURIComponent(proje)}&sistem=${encodeURIComponent(sistem)}` : '';
  const yukle = useCallback(async () => {
    if (!ozetUrl) { setOzet(null); return; }
    setYukleniyor(true);
    setHata('');
    try {
      const r = await cachedGet(`/api${ozetUrl}`, { tekil: true });
      setOzet(r.data);
    } catch (e) {
      setOzet(null);
      setHata(e?.code === 'CEVRIMDISI_YOK' ? 'Bu özet çevrimdışı kullanım için kaydedilmemiş. İnternete bağlanınca açılır.'
        : hataMetni(e, 'Özet yüklenemedi'));
    } finally { setYukleniyor(false); }
  }, [ozetUrl]);
  useEffect(() => { yukle(); }, [yukle]);

  const kullanici = aktifKullanici();
  const duzeltmeYetkisi = oneri ? oneri.duzeltme_yetkisi : izinVar(kullanici, 'metraj_onay_create');
  const bloklar = ozet?.bloklar || [];
  const satirlar = ozet?.satirlar || [];
  const boyGoster = boyAcik && Number(boy) > 0;
  const projeAdi = projeler.find((p) => p.id === proje)?.proje_adi || ozet?.proje_adi || '';

  const indir = async (tur) => {
    setIndiriliyor(tur);
    try {
      const r = await api.get(`${ozetUrl.replace('/metraj/ozet?', `/metraj/ozet/${tur}?`)}`, { responseType: 'blob' });
      const ad = `Metraj_${projeAdi || 'proje'}_${sistem}.${tur === 'excel' ? 'xlsx' : 'pdf'}`.replace(/\s+/g, '_');
      if (tur === 'excel') await downloadExcel(r.data, ad); else await downloadPdf(r.data, ad);
    } catch { toast.error(tur === 'excel' ? 'Excel indirilemedi' : 'PDF indirilemedi'); } finally { setIndiriliyor(''); }
  };

  const boySutunlari = (s) => {
    if (s.birim !== 'm') return { toplamdan: null, blokBazinda: null };
    return boyHesapla(s, boy);
  };

  return (
    <Layout>
      <div className="space-y-4 pb-4" data-testid="metraj-ozet">
        <Link to={`/metraj${proje ? `?proje=${proje}` : ''}`} className="inline-flex min-h-dokunma items-center text-govde text-emerald-700 md:min-h-0">
          <ChevronLeft className="h-4 w-4" />Metraj listeleri
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <Sigma className="h-6 w-6 text-emerald-600" aria-hidden="true" />
          <h1 className="text-xl font-bold text-gray-900 md:text-2xl">Metraj Özeti</h1>
          <OnbellekRozeti />
        </div>

        <div className="grid grid-cols-2 gap-2 md:max-w-xl">
          <label className="col-span-2 sm:col-span-1">
            <span className="sr-only">Proje</span>
            <select className={SECIM} value={proje} onChange={(e) => yaz('proje', e.target.value)} data-testid="ozet-proje">
              <option value="">Proje seçin</option>
              {projeler.map((p) => <option key={p.id} value={p.id}>{p.proje_adi}</option>)}
            </select>
          </label>
          <label className="col-span-2 sm:col-span-1">
            <span className="sr-only">Sistem</span>
            <select className={SECIM} value={sistem} onChange={(e) => yaz('sistem', e.target.value)} data-testid="ozet-sistem">
              {!sistem && <option value="">Sistem seçin</option>}
              {SISTEMLER.map((s) => (
                <option key={s} value={s}>{s}{projeSistemleri.includes(s) ? '' : ' (liste yok)'}</option>
              ))}
            </select>
          </label>
        </div>

        {ozetUrl && (
          <div className="flex flex-wrap gap-2">
            <OnlineOnlyButton variant="outline" onClick={() => indir('excel')} disabled={!!indiriliyor || !bloklar.length}
              className="min-h-dokunma flex-1 sm:flex-none md:min-h-0" reason="Excel için internet gerekli" data-testid="ozet-excel">
              {indiriliyor === 'excel' ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <FileSpreadsheet className="mr-1 h-4 w-4" />}Excel
            </OnlineOnlyButton>
            <OnlineOnlyButton variant="outline" onClick={() => indir('pdf')} disabled={!!indiriliyor || !bloklar.length}
              className="min-h-dokunma flex-1 sm:flex-none md:min-h-0" reason="PDF için internet gerekli" data-testid="ozet-pdf">
              {indiriliyor === 'pdf' ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <FileText className="mr-1 h-4 w-4" />}PDF
            </OnlineOnlyButton>
            {duzeltmeYetkisi && (
              <OnlineOnlyButton variant="outline" onClick={() => setIceAktarAcik(true)}
                className="min-h-dokunma w-full sm:w-auto md:min-h-0" reason="Excel yüklemek için internet gerekli" data-testid="ozet-excel-yukle">
                <Upload className="mr-1 h-4 w-4" />Excel'den düzeltme yükle
              </OnlineOnlyButton>
            )}
          </div>
        )}

        {!proje ? (
          <BosDurum metin="Özet için bir proje seçin." simge={Sigma} />
        ) : yukleniyor && !ozet ? (
          <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-gray-400" /></div>
        ) : hata ? (
          <BosDurum metin={hata} />
        ) : !bloklar.length ? (
          <BosDurum metin={`Bu projede ${sistem || 'bu sistem'} için metraj listesi yok.`} simge={Sigma} />
        ) : (
          <>
            {/* Blok tipleri */}
            <ul className="flex flex-wrap gap-2" data-testid="ozet-bloklar">
              {bloklar.map((b) => (
                <li key={b.liste_id}>
                  <Link to={`/metraj/${b.liste_id}`}
                    className="inline-flex min-h-dokunma items-center gap-1.5 rounded-full border bg-white px-3 text-ikincil shadow-sm hover:border-emerald-300 md:min-h-0 md:py-1">
                    <b className="text-gray-900">{b.etiket}</b>
                    <span className="text-gray-600">×{b.blok_adedi}</span>
                    <span className={`rounded px-1.5 text-[11px] ${DURUM[b.durum]?.renk || ''}`}>{DURUM[b.durum]?.etiket || b.durum}</span>
                    {b.revizyon > 0 && <span className="text-gray-500">Rev.{b.revizyon}</span>}
                  </Link>
                </li>
              ))}
            </ul>

            {/* Boy hesabı */}
            <div className="rounded-xl border bg-white shadow-sm">
              <button type="button" onClick={() => setBoyAcik((x) => !x)} aria-expanded={boyAcik}
                className="flex min-h-dokunma w-full items-center justify-between px-4 text-left font-medium md:min-h-0 md:py-3" data-testid="boy-dugmesi">
                Boy hesabı (borular)
                <ChevronDown className={`h-4 w-4 transition ${boyAcik ? 'rotate-180' : ''}`} />
              </button>
              {boyAcik && (
                <div className="grid gap-3 border-t px-4 py-3 sm:grid-cols-[160px_1fr] sm:items-center">
                  <label className="block">
                    <span className="text-ikincil text-gray-600">Boy uzunluğu (m)</span>
                    <Input inputMode="decimal" value={boy} onChange={(e) => setBoy(e.target.value.replace(',', '.'))}
                      className="mt-1 h-12 md:h-10" data-testid="boy-uzunlugu" />
                  </label>
                  <label className="flex min-h-dokunma cursor-pointer items-start gap-3 md:min-h-0">
                    <input type="checkbox" className="mt-1 h-5 w-5" checked={blokBazinda} onChange={(e) => setBlokBazinda(e.target.checked)}
                      data-testid="boy-blok-bazinda" />
                    <span className="text-govde">
                      Her blok için ayrı boy
                      <span className="block text-ikincil text-gray-500">
                        Boy adedi her blok tipinde ayrı yukarı yuvarlanıp blok adediyle çarpılır (kısa parçalar bloklar arasında taşınmaz).
                        İki sonuç yan yana gösterilir; işaretli olan esas alınır.
                      </span>
                    </span>
                  </label>
                </div>
              )}
            </div>

            {/* Masaüstü: tablo */}
            <div className="hidden overflow-x-auto rounded-xl border bg-white shadow-sm md:block">
              <table className="w-full text-sm" data-testid="ozet-tablo">
                <thead className="bg-slate-700 text-white">
                  <tr>
                    <th rowSpan={2} className="sticky left-0 z-10 bg-slate-700 px-3 py-2 text-left">Malzeme</th>
                    <th rowSpan={2} className="px-2 py-2 text-left">Çap</th>
                    <th rowSpan={2} className="px-2 py-2 text-left">Birim</th>
                    {bloklar.map((b) => (
                      <th key={b.liste_id} colSpan={3} className="border-l border-slate-500 px-2 py-1.5 text-center">
                        {b.etiket}{b.revizyon > 0 ? ` · Rev.${b.revizyon}` : ''}
                      </th>
                    ))}
                    <th rowSpan={2} className="border-l border-slate-500 bg-slate-900 px-3 py-2 text-right">GENEL TOPLAM</th>
                    {boyGoster && (
                      <>
                        <th rowSpan={2} className="border-l border-slate-500 px-2 py-2 text-right">Boy<br /><span className="font-normal">toplamdan</span></th>
                        <th rowSpan={2} className="px-2 py-2 text-right">Boy<br /><span className="font-normal">blok bazında</span></th>
                      </>
                    )}
                  </tr>
                  <tr className="bg-slate-600 text-[11px] font-normal">
                    {bloklar.map((b) => (
                      <React.Fragment key={b.liste_id}>
                        <th className="border-l border-slate-500 px-2 py-1 text-right font-normal">Blok başı</th>
                        <th className="px-2 py-1 text-right font-normal">Adet</th>
                        <th className="px-2 py-1 text-right font-normal">Toplam</th>
                      </React.Fragment>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {satirlar.map((s) => {
                    const boyS = boySutunlari(s);
                    return (
                      <tr key={`${s.malzeme}|${s.cap}|${s.birim}`} className={`border-t ${s.olculemez_sayisi ? 'bg-orange-50/60' : ''}`}>
                        <td className="sticky left-0 min-w-[13rem] bg-inherit px-3 py-2 align-top">
                          <span className="font-medium text-gray-900">
                            {s.olculemez_sayisi > 0 && <AlertTriangle className="mr-1 inline h-4 w-4 text-orange-600" aria-label="Ölçülemez kalem var" />}
                            {s.malzeme}
                          </span>
                          <OlculemezNotu sayisi={s.olculemez_sayisi} />
                        </td>
                        <td className="whitespace-nowrap px-2 py-2 align-top">{s.cap || '—'}</td>
                        <td className="px-2 py-2 align-top">{s.birim}</td>
                        {bloklar.map((b) => {
                          const x = s.bloklar[b.liste_id];
                          return (
                            <React.Fragment key={b.liste_id}>
                              <td className="border-l px-2 py-2 text-right align-top tabular-nums text-gray-600">{x ? sayi(x.blok_basi) : ''}</td>
                              <td className="px-2 py-2 text-right align-top tabular-nums text-gray-500">{x ? `×${x.blok_adedi}` : ''}</td>
                              <td className="px-2 py-2 text-right align-top tabular-nums">{x ? sayi(x.toplam) : ''}</td>
                            </React.Fragment>
                          );
                        })}
                        <td className="border-l bg-slate-50 px-3 py-2 text-right align-top font-semibold tabular-nums">{sayi(s.genel_toplam)}</td>
                        {boyGoster && (
                          <>
                            <td className={`border-l px-2 py-2 text-right align-top tabular-nums ${!blokBazinda ? 'font-semibold text-gray-900' : 'text-gray-500'}`}>
                              {boyS.toplamdan ?? '—'}
                            </td>
                            <td className={`px-2 py-2 text-right align-top tabular-nums ${blokBazinda ? 'font-semibold text-gray-900' : 'text-gray-500'}`}>
                              {boyS.blokBazinda ?? '—'}
                            </td>
                          </>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Telefon: kartlar */}
            <ul className="space-y-3 md:hidden" data-testid="ozet-kartlar">
              {satirlar.map((s) => {
                const boyS = boySutunlari(s);
                return (
                  <li key={`${s.malzeme}|${s.cap}|${s.birim}`}
                    className={`rounded-xl border bg-white p-4 shadow-sm ${s.olculemez_sayisi ? 'border-l-4 border-l-orange-400' : ''}`}>
                    <div className="flex items-start gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="text-kart-baslik font-semibold text-gray-900">
                          {s.malzeme} <span className="text-gray-700">{s.cap}</span>
                        </p>
                        <OlculemezNotu sayisi={s.olculemez_sayisi} />
                      </div>
                      <div className="text-right">
                        <p className="text-ikincil text-gray-500">Genel toplam</p>
                        <p className="text-xl font-bold tabular-nums">{sayi(s.genel_toplam)} <span className="text-govde font-normal text-gray-500">{s.birim}</span></p>
                      </div>
                    </div>
                    <ul className="mt-2 divide-y rounded-lg bg-gray-50 px-3 text-govde">
                      {bloklar.filter((b) => s.bloklar[b.liste_id]).map((b) => {
                        const x = s.bloklar[b.liste_id];
                        return (
                          <li key={b.liste_id} className="flex justify-between gap-2 py-1.5 tabular-nums">
                            <span className="text-gray-600">{b.etiket}: {sayi(x.blok_basi)} × {x.blok_adedi}</span>
                            <span className="font-medium">{sayi(x.toplam)}</span>
                          </li>
                        );
                      })}
                    </ul>
                    {boyGoster && boyS.toplamdan !== null && (
                      <div className="mt-2 grid grid-cols-2 gap-2 text-center text-govde">
                        <div className={`rounded-lg border p-2 ${!blokBazinda ? 'border-emerald-400 bg-emerald-50' : ''}`}>
                          <p className="text-ikincil text-gray-500">Boy (toplamdan)</p><b className="tabular-nums">{boyS.toplamdan}</b>
                        </div>
                        <div className={`rounded-lg border p-2 ${blokBazinda ? 'border-emerald-400 bg-emerald-50' : ''}`}>
                          <p className="text-ikincil text-gray-500">Boy (blok bazında)</p><b className="tabular-nums">{boyS.blokBazinda}</b>
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
            <p className="text-ikincil text-gray-500">
              Toplam = geçerli miktar × (1 + fire) × blok adedi. Bu hesaplar plandan / manuel girişten çıkarılmıştır;
              imalat için onaylı pafta esastır.
            </p>
          </>
        )}
      </div>
      <ExcelIceAktar acik={iceAktarAcik} kapat={() => setIceAktarAcik(false)} onBitti={yukle} />
    </Layout>
  );
}
