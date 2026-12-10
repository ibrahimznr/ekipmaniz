/**
 * Metraj saha takibi (/metraj/saha?proje=…&blok=…) — metrajı sahaya gelen malzemeyle karşılaştırır.
 *
 *  - Karşılaştırma: malzeme + çap satırları; Metraj (fire dahil, blok adediyle) | Gelen | Fark | %.
 *    Kırmızı: gelen > metraj × 1,15 ("Metraj eksik olabilir…"); sarı: gelen < metraj × 0,5 ve iş ilerlemesi yüksek.
 *    Uyarıdan tek dokunuşla kaleme gidilir; düzeltme penceresi "Saha tüketimine göre" sebebiyle açılır (M1 akışı).
 *  - Gelen malzeme: mevcut Sevkiyat kaydına yazılır (irsaliye no, tarih, miktar, birim, foto) + malzeme, çap, blok.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import Layout from '@/components/Layout';
import OnlineOnlyButton from '@/components/OnlineOnlyButton';
import BosDurum from '@/components/mobil/BosDurum';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cachedGet } from '@/services/offlineReadApi';
import api from '@/utils/api';
import { aktifKullanici, izinVar } from '@/utils/izinler';
import { toast } from 'sonner';
import {
  AlertTriangle, Camera, CheckCircle2, ChevronLeft, ChevronRight, Image as ImageIcon, Loader2, Plus, Trash2, Truck,
} from 'lucide-react';
import { hataMetni, sayi, tarih } from '@/components/metraj/metrajOrtak';

const SECIM = 'h-12 md:h-10 w-full rounded-md border border-input bg-background px-2 text-base md:text-sm';
const GIRDI = 'h-12 text-base md:h-10 md:text-sm';
const BUGUN = () => new Date().toISOString().slice(0, 10);
const RENK = {
  kirmizi: { kart: 'border-red-300 bg-red-50', metin: 'text-red-800', rozet: 'bg-red-600' },
  sari: { kart: 'border-amber-300 bg-amber-50', metin: 'text-amber-900', rozet: 'bg-amber-500' },
};
const bos = () => ({ blok_tipi: '', malzeme: '', cap: '', miktar: '', birim: 'm', irsaliye_no: '', tarih: BUGUN(), aciklama: '' });
const say = (v) => Number(String(v ?? '').replace(/\s/g, '').replace(',', '.'));

function FotoGoster({ gelenId, foto }) {
  const [url, setUrl] = useState(null);
  const [yukleniyor, setYukleniyor] = useState(false);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  const ac = async () => {
    if (url) { window.open(url, '_blank', 'noopener'); return; }
    setYukleniyor(true);
    try {
      const r = await api.get(`/metraj/gelen-malzeme/${gelenId}/foto/${foto.file_id}`, { responseType: 'blob' });
      setUrl(URL.createObjectURL(r.data));
    } catch (e) {
      toast.error(hataMetni(e, 'Fotoğraf açılamadı'));
    } finally { setYukleniyor(false); }
  };
  if (url) {
    return (
      <a href={url} target="_blank" rel="noopener noreferrer" className="block">
        <img src={url} alt="İrsaliye fotoğrafı" className="h-16 w-16 rounded border object-cover" />
      </a>
    );
  }
  return (
    <button type="button" onClick={ac} className="flex h-12 items-center gap-1 rounded border px-2 text-ikincil text-gray-700 md:h-9">
      {yukleniyor ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImageIcon className="h-4 w-4" />}İrsaliye
    </button>
  );
}

export default function MetrajSahaPage() {
  const nav = useNavigate();
  const [ara, setAra] = useSearchParams();
  const kullanici = aktifKullanici();
  const yazabilir = izinVar(kullanici, 'metraj_create');
  const [projeler, setProjeler] = useState([]);
  const [veri, setVeri] = useState(null);
  const [gelenler, setGelenler] = useState([]);
  const [secenek, setSecenek] = useState({ blok_tipleri: [], kalemler: [], birimler: ['m', 'adet', 'kg', 'takım'] });
  const [yukleniyor, setYukleniyor] = useState(false);
  const [sekme, setSekme] = useState('karsilastirma');
  const [form, setForm] = useState(bos);
  const [foto, setFoto] = useState(null);
  const [kaydediliyor, setKaydediliyor] = useState(false);
  const [acikSatir, setAcikSatir] = useState(null);
  const fotoRef = useRef(null);

  const proje = ara.get('proje') || '';
  const blok = ara.get('blok');           // null = tümü, '' yok (ortak depo filtre olarak kullanılmaz)
  const yaz = (k, v) => {
    const y = new URLSearchParams(ara);
    if (v === null || v === undefined || v === '') y.delete(k); else y.set(k, v);
    if (k === 'proje') y.delete('blok');
    setAra(y, { replace: true });
  };

  useEffect(() => {
    Promise.all([cachedGet('/api/projeler').catch(() => ({ data: [] })), cachedGet('/api/metraj/listeler').catch(() => ({ data: [] }))])
      .then(([p, l]) => {
        const ps = Array.isArray(p.data) ? p.data : [];
        const ls = Array.isArray(l.data) ? l.data : [];
        const metrajli = ps.filter((x) => ls.some((y) => y.proje_id === x.id));
        setProjeler(metrajli.length ? metrajli : ps);
        if (!ara.get('proje') && metrajli[0]) yaz('proje', metrajli[0].id);
      });
  }, []); // eslint-disable-line

  const getir = useCallback(async () => {
    if (!proje) return;
    setYukleniyor(true);
    try {
      const prm = { proje_id: proje, ...(blok ? { blok_tipi: blok } : {}) };
      const [k, g, s] = await Promise.all([
        api.get('/metraj/saha-karsilastirma', { params: prm }),
        api.get('/metraj/gelen-malzeme', { params: prm }),
        api.get('/metraj/saha/secenekler', { params: { proje_id: proje } }),
      ]);
      setVeri(k.data);
      setGelenler(g.data || []);
      setSecenek(s.data);
    } catch (e) {
      setVeri(null);
      toast.error(hataMetni(e, 'Saha karşılaştırması yüklenemedi'));
    } finally { setYukleniyor(false); }
  }, [proje, blok]);
  useEffect(() => { getir(); }, [getir]);

  const malzemeler = useMemo(() => [...new Set((secenek.kalemler || []).map((k) => k.malzeme))], [secenek]);
  const caplar = useMemo(() => [...new Set((secenek.kalemler || [])
    .filter((k) => !form.malzeme || k.malzeme.toLocaleLowerCase('tr') === form.malzeme.trim().toLocaleLowerCase('tr'))
    .map((k) => k.cap).filter(Boolean))], [secenek, form.malzeme]);
  const f = (k) => (e) => setForm((x) => ({ ...x, [k]: e.target.value }));
  const malzemeSec = (e) => {
    const m = e.target.value;
    const es = (secenek.kalemler || []).find((k) => k.malzeme.toLocaleLowerCase('tr') === m.trim().toLocaleLowerCase('tr'));
    setForm((x) => ({ ...x, malzeme: m, birim: es?.birim || x.birim }));
  };

  const kaydet = async (e) => {
    e.preventDefault();
    const miktar = say(form.miktar);
    if (!form.malzeme.trim()) { toast.error('Malzeme yazın'); return; }
    if (!(miktar > 0)) { toast.error('Miktar 0’dan büyük olmalı'); return; }
    if (!form.irsaliye_no.trim()) { toast.error('İrsaliye no yazın'); return; }
    setKaydediliyor(true);
    try {
      const r = await api.post('/metraj/gelen-malzeme', { ...form, proje_id: proje, miktar });
      if (foto) {
        const fd = new FormData();
        fd.append('dosya', foto);
        fd.append('tur', 'irsaliye');
        try {
          await api.post(`/metraj/gelen-malzeme/${r.data.id}/foto`, fd, { timeout: 0 });
        } catch (err) {
          toast.error(hataMetni(err, 'Kayıt yapıldı ama fotoğraf yüklenemedi'));
        }
      }
      toast.success('Gelen malzeme kaydedildi');
      setForm((x) => ({ ...bos(), blok_tipi: x.blok_tipi, tarih: x.tarih }));
      setFoto(null);
      await getir();
    } catch (err) {
      toast.error(hataMetni(err, 'Kaydedilemedi'));
    } finally { setKaydediliyor(false); }
  };

  const sil = async (g) => {
    if (!window.confirm(`${g.irsaliye_no} irsaliyeli ${sayi(g.miktar)} ${g.birim} ${g.metraj?.malzeme || ''} kaydı silinsin mi?`)) return;
    try {
      await api.delete(`/metraj/gelen-malzeme/${g.id}`);
      toast.success('Kayıt silindi');
      await getir();
    } catch (e) { toast.error(hataMetni(e, 'Silinemedi')); }
  };

  const kalemeGit = (s, k) => {
    const sebep = `${veri?.sebep_onerisi || 'Saha tüketimine göre'}: sahaya ${sayi(s.gelen)} ${s.birim} geldi`;
    nav(`/metraj/${k.liste_id}?${new URLSearchParams({ duzelt: k.id, sebep })}`);
  };

  const satirlar = veri?.satirlar || [];
  const bloklar = veri?.blok_tipleri || secenek.blok_tipleri || [];

  return (
    <Layout>
      <div className="space-y-4 pb-4" data-testid="metraj-saha">
        <Link to={`/metraj${proje ? `?proje=${proje}` : ''}`} className="inline-flex min-h-dokunma items-center text-govde text-emerald-700 md:min-h-0">
          <ChevronLeft className="h-4 w-4" />Metraj listeleri
        </Link>
        <div className="rounded-xl border bg-white p-4 shadow-sm">
          <h1 className="flex items-center gap-2 text-lg font-bold text-gray-900 md:text-2xl">
            <Truck className="h-5 w-5 text-emerald-700" />Saha takibi
          </h1>
          <p className="text-govde text-gray-600">Metrajı sahaya gelen malzemeyle karşılaştırın; hatalı metrajı erken yakalayın.</p>
          <div className="mt-3 grid gap-2 md:grid-cols-2">
            <label className="block">
              <span className="text-ikincil text-gray-600">Proje</span>
              <select className={SECIM} value={proje} onChange={(e) => yaz('proje', e.target.value)} data-testid="saha-proje">
                <option value="">Proje seçin</option>
                {projeler.map((p) => <option key={p.id} value={p.id}>{p.proje_adi}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="text-ikincil text-gray-600">Blok</span>
              <select className={SECIM} value={blok ?? ''} onChange={(e) => yaz('blok', e.target.value)} data-testid="saha-blok">
                <option value="">Tümü (ortak depo dahil)</option>
                {bloklar.map((b) => <option key={b} value={b}>{b} Blok</option>)}
              </select>
            </label>
          </div>
        </div>

        {!proje ? <BosDurum metin="Saha takibi için bir proje seçin." simge={Truck} /> : (
          <>
            <div className="flex gap-1 rounded-lg bg-gray-100 p-1" role="tablist">
              {[['karsilastirma', 'Karşılaştırma'], ['gelen', `Gelen malzeme (${gelenler.length})`]].map(([k, ad]) => (
                <button key={k} type="button" role="tab" aria-selected={sekme === k} onClick={() => setSekme(k)} data-testid={`saha-sekme-${k}`}
                  className={`flex min-h-dokunma flex-1 items-center justify-center gap-1 rounded-md px-2 text-govde md:min-h-0 md:py-1.5 ${sekme === k ? 'bg-white font-semibold shadow' : 'text-gray-600'}`}>
                  {ad}
                  {k === 'karsilastirma' && veri?.ozet?.kirmizi > 0 && <Badge className="bg-red-600 px-1.5">{veri.ozet.kirmizi}</Badge>}
                  {k === 'karsilastirma' && veri?.ozet?.sari > 0 && <Badge className="bg-amber-500 px-1.5">{veri.ozet.sari}</Badge>}
                </button>
              ))}
            </div>

            {yukleniyor && !veri && <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-emerald-600" /></div>}

            {sekme === 'karsilastirma' && veri && (
              <div className="space-y-3" data-testid="saha-karsilastirma">
                {Object.keys(veri.ilerleme || {}).length > 0 && (
                  <p className="text-ikincil text-gray-600">
                    İş ilerlemesi (imalat kayıtlarından): {Object.entries(veri.ilerleme).map(([s, v]) => `${s} %${sayi(v)}`).join(' · ')}
                  </p>
                )}
                {!satirlar.length && <BosDurum metin="Bu projede metraj kalemi ya da gelen malzeme yok." simge={Truck} />}

                {/* Masaüstü tablo */}
                {satirlar.length > 0 && (
                  <div className="hidden overflow-x-auto rounded-xl border bg-white shadow-sm md:block">
                    <table className="w-full text-sm">
                      <thead className="bg-gray-50 text-left text-xs uppercase text-gray-500">
                        <tr>
                          <th className="px-3 py-2">Malzeme</th><th className="px-3 py-2">Çap</th>
                          <th className="px-3 py-2 text-right">Metraj</th><th className="px-3 py-2 text-right">Gelen</th>
                          <th className="px-3 py-2 text-right">Fark</th><th className="px-3 py-2 text-right">%</th><th className="px-3 py-2" />
                        </tr>
                      </thead>
                      <tbody>
                        {satirlar.map((s, i) => (
                          <React.Fragment key={i}>
                            <tr className={`border-t ${s.uyari ? RENK[s.uyari.seviye].kart : ''}`} data-testid="saha-satir" data-uyari={s.uyari?.seviye || ''}>
                              <td className="px-3 py-2 font-medium">{s.malzeme}{s.olculemez > 0 && <Badge variant="outline" className="ml-2 border-orange-300 text-orange-800">ölçülemez</Badge>}</td>
                              <td className="whitespace-nowrap px-3 py-2">{s.cap || '—'}</td>
                              <td className="px-3 py-2 text-right tabular-nums">{sayi(s.metraj)} {s.birim}</td>
                              <td className="px-3 py-2 text-right tabular-nums">{sayi(s.gelen)} {s.birim}</td>
                              <td className={`px-3 py-2 text-right tabular-nums ${s.fark > 0 ? 'text-red-700' : ''}`}>{s.fark > 0 ? '+' : ''}{sayi(s.fark)}</td>
                              <td className="px-3 py-2 text-right tabular-nums">{s.yuzde == null ? '—' : `%${sayi(s.yuzde)}`}</td>
                              <td className="px-3 py-2 text-right">
                                {s.kalemler.length > 0 && (
                                  <Button variant={s.uyari ? 'default' : 'ghost'} size="sm" className={s.uyari ? 'bg-emerald-600 hover:bg-emerald-700' : ''}
                                    onClick={() => (s.kalemler.length === 1 ? kalemeGit(s, s.kalemler[0]) : setAcikSatir(acikSatir === i ? null : i))}
                                    data-testid="saha-kaleme-git">
                                    {s.kalemler.length === 1 ? 'Kaleme git' : `${s.kalemler.length} kalem`}<ChevronRight className="ml-1 h-4 w-4" />
                                  </Button>
                                )}
                              </td>
                            </tr>
                            {s.uyari && (
                              <tr className={RENK[s.uyari.seviye].kart}>
                                <td colSpan={7} className={`px-3 pb-2 text-govde ${RENK[s.uyari.seviye].metin}`}>
                                  <span className="flex items-center gap-1"><AlertTriangle className="h-4 w-4" />{s.uyari.metin}</span>
                                </td>
                              </tr>
                            )}
                            {acikSatir === i && s.kalemler.length > 1 && (
                              <tr><td colSpan={7} className="bg-gray-50 px-3 py-2">
                                <ul className="space-y-1">{s.kalemler.map((k) => (
                                  <li key={k.id} className="flex items-center gap-2 text-govde">
                                    <span className="flex-1">{k.liste_baslik} · {k.blok_tipi} Blok ×{k.blok_adedi}{k.bolum ? ` · ${k.bolum}` : ''} — {sayi(k.metraj)} {s.birim}</span>
                                    <Button size="sm" variant="outline" onClick={() => kalemeGit(s, k)}>Düzelt</Button>
                                  </li>
                                ))}</ul>
                              </td></tr>
                            )}
                          </React.Fragment>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Telefon kartları */}
                <ul className="space-y-2 md:hidden">
                  {satirlar.map((s, i) => (
                    <li key={i} className={`rounded-xl border p-3 shadow-sm ${s.uyari ? RENK[s.uyari.seviye].kart : 'bg-white'}`} data-testid="saha-kart" data-uyari={s.uyari?.seviye || ''}>
                      <div className="font-semibold text-gray-900">{s.malzeme}{s.cap ? <span className="ml-1">{s.cap}</span> : null}
                        {s.olculemez > 0 && <Badge variant="outline" className="ml-2 border-orange-300 text-orange-800">ölçülemez</Badge>}</div>
                      <dl className="mt-2 grid grid-cols-4 gap-1 text-center text-govde">
                        <div><dt className="text-ikincil text-gray-500">Metraj</dt><dd className="font-semibold tabular-nums">{sayi(s.metraj)}</dd></div>
                        <div><dt className="text-ikincil text-gray-500">Gelen</dt><dd className="font-semibold tabular-nums">{sayi(s.gelen)}</dd></div>
                        <div><dt className="text-ikincil text-gray-500">Fark</dt><dd className={`font-semibold tabular-nums ${s.fark > 0 ? 'text-red-700' : ''}`}>{s.fark > 0 ? '+' : ''}{sayi(s.fark)}</dd></div>
                        <div><dt className="text-ikincil text-gray-500">%</dt><dd className="font-semibold tabular-nums">{s.yuzde == null ? '—' : sayi(s.yuzde)}</dd></div>
                      </dl>
                      <p className="mt-1 text-ikincil text-gray-500">{s.birim}{s.gelen_kayit ? ` · ${s.gelen_kayit} giriş` : ''}</p>
                      {s.uyari && (
                        <p className={`mt-2 flex gap-1 text-govde ${RENK[s.uyari.seviye].metin}`}><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{s.uyari.metin}</p>
                      )}
                      {s.kalemler.length > 0 && (
                        <div className="mt-2 space-y-1">
                          {(s.kalemler.length === 1 || acikSatir === i ? s.kalemler : []).map((k) => (
                            <Button key={k.id} variant={s.uyari ? 'default' : 'outline'} onClick={() => kalemeGit(s, k)}
                              className={`h-12 w-full justify-between ${s.uyari ? 'bg-emerald-600 hover:bg-emerald-700' : ''}`} data-testid="saha-kaleme-git-m">
                              <span className="truncate">Kaleme git ve düzelt{s.kalemler.length > 1 ? ` · ${k.liste_baslik}` : ''}</span><ChevronRight className="h-4 w-4" />
                            </Button>
                          ))}
                          {s.kalemler.length > 1 && acikSatir !== i && (
                            <Button variant="outline" className="h-12 w-full" onClick={() => setAcikSatir(i)}>{s.kalemler.length} kalem — seçin</Button>
                          )}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
                {veri.ozet?.kirmizi === 0 && veri.ozet?.sari === 0 && satirlar.length > 0 && (
                  <p className="flex items-center gap-1 text-govde text-emerald-700"><CheckCircle2 className="h-4 w-4" />Uyarı yok: gelen malzeme metrajla uyumlu.</p>
                )}
              </div>
            )}

            {sekme === 'gelen' && (
              <div className="space-y-3">
                {yazabilir && (
                  <form onSubmit={kaydet} className="rounded-xl border bg-white p-4 shadow-sm" data-testid="gelen-form" noValidate>
                    <p className="mb-2 font-semibold text-gray-900">Gelen malzeme girişi</p>
                    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                      <label className="col-span-2 block md:col-span-1"><span className="text-ikincil text-gray-600">Blok</span>
                        <select className={SECIM} value={form.blok_tipi} onChange={f('blok_tipi')} data-testid="gelen-blok">
                          <option value="">Ortak depo</option>
                          {bloklar.map((b) => <option key={b} value={b}>{b} Blok</option>)}
                        </select></label>
                      <label className="col-span-2 block md:col-span-2"><span className="text-ikincil text-gray-600">Malzeme</span>
                        <Input list="saha-malzemeler" value={form.malzeme} onChange={malzemeSec} maxLength={200} className={GIRDI} data-testid="gelen-malzeme" />
                        <datalist id="saha-malzemeler">{malzemeler.map((m) => <option key={m} value={m} />)}</datalist></label>
                      <label className="block"><span className="text-ikincil text-gray-600">Çap</span>
                        <Input list="saha-caplar" value={form.cap} onChange={f('cap')} maxLength={40} className={GIRDI} data-testid="gelen-cap" />
                        <datalist id="saha-caplar">{caplar.map((c) => <option key={c} value={c} />)}</datalist></label>
                      <label className="block"><span className="text-ikincil text-gray-600">Miktar</span>
                        <Input inputMode="decimal" value={form.miktar} onChange={f('miktar')} className={GIRDI} data-testid="gelen-miktar" /></label>
                      <label className="block"><span className="text-ikincil text-gray-600">Birim</span>
                        <select className={SECIM} value={form.birim} onChange={f('birim')}>{(secenek.birimler || []).map((b) => <option key={b} value={b}>{b}</option>)}</select></label>
                      <label className="block"><span className="text-ikincil text-gray-600">İrsaliye no</span>
                        <Input value={form.irsaliye_no} onChange={f('irsaliye_no')} maxLength={80} className={GIRDI} data-testid="gelen-irsaliye" /></label>
                      <label className="block"><span className="text-ikincil text-gray-600">Tarih</span>
                        <Input type="date" value={form.tarih} onChange={f('tarih')} className={GIRDI} /></label>
                      <div className="col-span-2 flex flex-wrap items-end gap-2 md:col-span-4">
                        <input ref={fotoRef} type="file" accept="image/jpeg,image/png,image/webp" capture="environment" className="hidden"
                          onChange={(e) => setFoto(e.target.files?.[0] || null)} data-testid="gelen-foto" />
                        <Button type="button" variant="outline" className="h-12 md:h-10" onClick={() => fotoRef.current?.click()}>
                          <Camera className="mr-1 h-4 w-4" />{foto ? 'Fotoğrafı değiştir' : 'İrsaliye fotoğrafı'}
                        </Button>
                        {foto && <span className="min-w-0 flex-1 truncate text-ikincil text-gray-600">{foto.name}</span>}
                        <OnlineOnlyButton type="submit" disabled={kaydediliyor} className="ml-auto h-12 w-full bg-emerald-600 hover:bg-emerald-700 md:h-10 md:w-auto" data-testid="gelen-kaydet">
                          {kaydediliyor ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Plus className="mr-1 h-4 w-4" />}Kaydet
                        </OnlineOnlyButton>
                      </div>
                    </div>
                    <p className="mt-2 text-ikincil text-gray-500">Kayıt Mekanik › Sevkiyat listesinde de görünür.</p>
                  </form>
                )}
                {!gelenler.length && <BosDurum metin="Henüz gelen malzeme girişi yok." simge={Truck} />}
                <ul className="divide-y rounded-xl border bg-white shadow-sm" data-testid="gelen-liste">
                  {gelenler.map((g) => (
                    <li key={g.id} className="flex flex-wrap items-center gap-2 p-3">
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold text-gray-900">{g.metraj?.malzeme}{g.metraj?.cap ? ` ${g.metraj.cap}` : ''} · {sayi(g.miktar)} {g.birim}</p>
                        <p className="text-ikincil text-gray-500">
                          {g.metraj?.ortak_depo ? 'Ortak depo' : `${g.metraj?.blok_tipi} Blok`} · İrsaliye {g.irsaliye_no} · {tarih(g.tarih)}
                          {g.teslim_alan ? ` · ${g.teslim_alan}` : ''}{g.kabul_durumu === 'Red' ? ' · RED (sayılmaz)' : ''}
                        </p>
                      </div>
                      {(g.fotolar || []).filter((x) => String(x.storage_path || '').startsWith('gridfs:')).map((x) => <FotoGoster key={x.file_id} gelenId={g.id} foto={x} />)}
                      {yazabilir && (
                        <Button variant="ghost" size="icon" className="h-12 w-12 md:h-9 md:w-9" aria-label="Kaydı sil" onClick={() => sil(g)}>
                          <Trash2 className="h-4 w-4 text-red-600" />
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </div>
    </Layout>
  );
}
