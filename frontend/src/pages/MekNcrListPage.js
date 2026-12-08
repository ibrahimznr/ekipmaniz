import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import Layout from '@/components/Layout';
import ResponsiveTable from '@/components/mobil/ResponsiveTable';
import axios from 'axios';
import { cachedGet } from '@/services/offlineReadApi';
import OnbellekRozeti from '@/components/OnbellekRozeti';
import OnlineOnlyButton from '@/components/OnlineOnlyButton';
import { getLocalRecordsFor } from '@/services/offlineDB';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Plus, FileDown, Download, Loader2, AlertCircle, CheckCheck, Table as TableIcon } from 'lucide-react';
import { toast } from 'sonner';

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;
const auth = () => ({ headers: { Authorization: `Bearer ${localStorage.getItem('token')}` } });

const DURUM_RENK = {
  Acik: 'bg-red-100 text-red-800',
  Duzeltiliyor: 'bg-amber-100 text-amber-800',
  KontrolBekliyor: 'bg-blue-100 text-blue-800',
  Kapandi: 'bg-emerald-100 text-emerald-800',
};
const ONEM_RENK = {
  Dusuk: 'bg-slate-100 text-slate-700',
  Orta: 'bg-amber-100 text-amber-700',
  Yuksek: 'bg-orange-100 text-orange-800',
  IsGuvenligi: 'bg-red-200 text-red-900',
};
const ONEM_ETIKET = { Dusuk: 'Düşük', Orta: 'Orta', Yuksek: 'Yüksek', IsGuvenligi: 'İş Güvenliği' };
const DURUM_ETIKET = { Acik: 'Açık', Duzeltiliyor: 'Düzeltiliyor', KontrolBekliyor: 'Kontrol Bekliyor', Kapandi: 'Kapandı' };

export default function MekNcrListPage() {
  const nav = useNavigate();
  const [projects, setProjects] = useState([]);
  // Ana Sayfa "Bugün" kartlarından ?durum=…&proje_id=… ile gelinebilir
  const [aramaParam] = useSearchParams();
  const [proje_id, setProjeId] = useState('');
  const [bloklar, setBloklar] = useState([]);
  const [blok_id, setBlokId] = useState('');
  const [durum, setDurum] = useState(() => aramaParam.get('durum') || '');
  const [onem, setOnem] = useState('');
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [sel, setSel] = useState(new Set());

  useEffect(() => { (async () => {
    const r = await cachedGet('/api/projeler');
    const liste = r.data || [];
    setProjects(liste);
    const istenen = aramaParam.get('proje_id');
    if (istenen && liste.some((p) => p.id === istenen)) setProjeId(istenen);
    else if (liste.length) setProjeId(liste[0].id);
  })(); }, []);

  useEffect(() => { if (!proje_id) return; (async () => {
    const r = await cachedGet('/api/mek/bloklar', { params: { proje_id } });
    setBloklar(r.data || []);
  })(); }, [proje_id]);

  const load = async () => {
    if (!proje_id) return;
    setLoading(true);
    try {
      // Proje bazında tek liste alınır (çevrimdışı önbellek her filtre birleşiminde çalışsın),
      // blok/durum/önem filtresi istemcide uygulanır.
      const r = await cachedGet('/api/mek-ncr', { params: { proje_id } });
      let liste = Array.isArray(r.data) ? [...r.data] : [];
      // Çevrimdışı açılan/güncellenen, henüz gönderilmemiş NCR'ler (yalnızca bu kullanıcı+firma)
      try {
        for (const lr of await getLocalRecordsFor('mek_ncr')) {
          const d = lr.data || {};
          if (d.proje_id && d.proje_id !== proje_id) continue;
          const eski = liste.find((x) => x.id === lr.id);
          if (!eski && !d.proje_id) continue;
          // Gönderilmiş (synced) kayıt yalnızca sunucu listesinde hâlâ varsa üstüne yazılır; silinmişse geri getirilmez
          const gonderildi = lr.status === 'synced';
          if (gonderildi && !eski) continue;
          const yeni = { ...(eski || { durum: 'Acik' }), ...d, id: lr.id,
            ...(gonderildi ? {} : { _localStatus: lr.status || 'pending' }),
            uygunsuzluk_no: eski?.uygunsuzluk_no || d.uygunsuzluk_no || 'Gönderilmedi' };
          liste = [yeni, ...liste.filter((x) => x.id !== lr.id)];
        }
      } catch { /* noop */ }
      setRows(liste.filter((x) =>
        (!blok_id || x.konum?.blok_id === blok_id) && (!durum || x.durum === durum) && (!onem || x.onem === onem)));
    } catch (e) { toast.error('Yükleme hatası'); } finally { setLoading(false); }
  };
  useEffect(() => { load(); }, [proje_id, blok_id, durum, onem]);

  const toggleSel = (id) => {
    const s = new Set(sel); s.has(id) ? s.delete(id) : s.add(id); setSel(s);
  };

  const bulk = async (fmt) => {
    if (sel.size === 0) return toast.error('Seçim yapın');
    const url = fmt === 'xlsx' ? '/mek-ncr/bulk-excel' : '/mek-ncr/bulk-pdf';
    const r = await axios.post(`${API}${url}`, Array.from(sel), { ...auth(), responseType: 'blob' });
    const blob = new Blob([r.data]);
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
    a.download = fmt === 'xlsx' ? 'uygunsuzluklar.xlsx' : 'uygunsuzluklar.pdf'; a.click();
  };

  const downloadPdf = async (nid, closure = false) => {
    const r = await axios.get(`${API}/mek-ncr/${nid}/pdf${closure ? '?closure=true' : ''}`, { ...auth(), responseType: 'blob' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([r.data]));
    a.download = `${nid.slice(0, 8)}${closure ? '-kapanis' : ''}.pdf`; a.click();
  };

  const bugun = new Date().toISOString().slice(0, 10);
  const isOverdue = (r) => r.durum !== 'Kapandi' && r.termin_tarihi && r.termin_tarihi < bugun;

  return (
    <Layout>
      <div className="space-y-4 p-4" data-testid="ncr-list-page">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <h1 className="text-2xl font-bold">Uygunsuzluklar (NCR)</h1>
          <OnbellekRozeti />
          <div className="flex gap-2">
            <OnlineOnlyButton variant="outline" onClick={() => bulk('xlsx')} data-testid="ncr-bulk-excel"><TableIcon className="h-4 w-4 mr-1" />Excel</OnlineOnlyButton>
            <OnlineOnlyButton variant="outline" onClick={() => bulk('pdf')} data-testid="ncr-bulk-pdf"><FileDown className="h-4 w-4 mr-1" />Toplu PDF</OnlineOnlyButton>
            <Button onClick={() => nav('/mek/uygunsuzluk/yeni' + (proje_id ? `?proje=${proje_id}` : ''))} data-testid="new-ncr-btn"><Plus className="h-4 w-4 mr-1" />Yeni</Button>
          </div>
        </div>

        <Card>
          <CardContent className="pt-4 grid grid-cols-2 md:grid-cols-4 gap-2">
            <Select value={proje_id} onValueChange={setProjeId}>
              <SelectTrigger data-testid="ncr-proje-sel"><SelectValue placeholder="Proje" /></SelectTrigger>
              <SelectContent>{projects.map(p => <SelectItem key={p.id} value={p.id}>{p.proje_adi}</SelectItem>)}</SelectContent>
            </Select>
            <Select value={blok_id || 'all'} onValueChange={(v) => setBlokId(v === 'all' ? '' : v)}>
              <SelectTrigger><SelectValue placeholder="Blok" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Tüm Bloklar</SelectItem>
                {bloklar.map(b => <SelectItem key={b.id} value={b.id}>{b.blok_adi}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={durum || 'all'} onValueChange={(v) => setDurum(v === 'all' ? '' : v)}>
              <SelectTrigger><SelectValue placeholder="Durum" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Tüm Durumlar</SelectItem>
                <SelectItem value="Acik">Açık</SelectItem>
                <SelectItem value="Duzeltiliyor">Düzeltiliyor</SelectItem>
                <SelectItem value="KontrolBekliyor">Kontrol Bekliyor</SelectItem>
                <SelectItem value="Kapandi">Kapandı</SelectItem>
              </SelectContent>
            </Select>
            <Select value={onem || 'all'} onValueChange={(v) => setOnem(v === 'all' ? '' : v)}>
              <SelectTrigger><SelectValue placeholder="Önem" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Tüm Önem</SelectItem>
                <SelectItem value="Dusuk">Düşük</SelectItem>
                <SelectItem value="Orta">Orta</SelectItem>
                <SelectItem value="Yuksek">Yüksek</SelectItem>
                <SelectItem value="IsGuvenligi">İş Güvenliği</SelectItem>
              </SelectContent>
            </Select>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-0">
            {loading ? <div className="p-6 text-center"><Loader2 className="h-5 w-5 animate-spin mx-auto" /></div> : (
              <ResponsiveTable
                className="max-md:p-3"
                satirlar={rows}
                bosMetin="Kayıt yok."
                bosSimge={AlertCircle}
                mobilAlanSayisi={4}
                satiraTikla={(r) => nav(`/mek/uygunsuzluk/${r.id}`)}
                kolonlar={[
                  { key: 'baslik', baslik: 'Başlık', mobil: 'baslik', render: (r) => r.baslik || r.uygunsuzluk_no },
                  { key: 'durum', baslik: 'Durum', mobil: 'rozet', render: (r) => <Badge className={DURUM_RENK[r.durum] || ''}>{DURUM_ETIKET[r.durum] || r.durum}</Badge> },
                  { key: 'konum', baslik: 'Konum', mobil: 'alan', render: (r) => [bloklar.find((b) => b.id === r.konum?.blok_id)?.blok_adi, r.konum?.kat_kod && `Kat ${r.konum.kat_kod}`].filter(Boolean).join(' / ') || '-' },
                  { key: 'onem', baslik: 'Önem', mobil: 'alan', render: (r) => <Badge className={ONEM_RENK[r.onem] || ''}>{ONEM_ETIKET[r.onem] || r.onem}</Badge> },
                  { key: 'termin', baslik: 'Termin', mobil: 'alan', render: (r) => <span className={isOverdue(r) ? 'text-red-700 font-semibold' : ''}>{r.termin_tarihi || '-'}{isOverdue(r) ? ' (gecikti)' : ''}</span> },
                  { key: 'no', baslik: 'NCR No', mobil: 'alan', render: (r) => r.uygunsuzluk_no || 'Gönderilmedi' },
                ]}
                kartEylemleri={(r) => (
                  <>
                    <OnlineOnlyButton size="sm" variant="outline" onClick={() => downloadPdf(r.id)} aria-label="NCR PDF indir"><Download className="h-4 w-4 mr-1" />PDF</OnlineOnlyButton>
                    {r.durum === 'Kapandi' && <OnlineOnlyButton size="sm" variant="outline" onClick={() => downloadPdf(r.id, true)} aria-label="Kapanış PDF indir"><CheckCheck className="h-4 w-4 mr-1" />Kapanış</OnlineOnlyButton>}
                  </>
                )}
              >
              {rows.length === 0 ? <p className="p-6 text-center text-muted-foreground">Kayıt yok.</p> : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-slate-100">
                      <tr>
                        <th className="p-2 text-left w-8"></th>
                        <th className="p-2 text-left">NCR No</th>
                        <th className="p-2 text-left">Başlık</th>
                        <th className="p-2 text-left">Durum</th>
                        <th className="p-2 text-left">Önem</th>
                        <th className="p-2 text-left">Termin</th>
                        <th className="p-2 text-left">Sorumlu</th>
                        <th className="p-2 text-left">Aksiyon</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map(r => (
                        <tr key={r.id} className={`border-b hover:bg-slate-50 ${isOverdue(r) ? 'bg-red-50' : ''}`} data-testid={`ncr-row-${r.id}`}>
                          <td className="p-2"><input type="checkbox" checked={sel.has(r.id)} onChange={() => toggleSel(r.id)} data-testid={`ncr-sel-${r.id}`} /></td>
                          <td className="p-2 font-mono text-xs">{r.uygunsuzluk_no}</td>
                          <td className="p-2">{r.baslik}</td>
                          <td className="p-2"><Badge className={DURUM_RENK[r.durum] || ''}>{r.durum}</Badge></td>
                          <td className="p-2"><Badge className={ONEM_RENK[r.onem] || ''}>{r.onem}</Badge></td>
                          <td className={`p-2 ${isOverdue(r) ? 'text-red-700 font-semibold' : ''}`}>{r.termin_tarihi || '-'} {isOverdue(r) && <AlertCircle className="inline h-3 w-3" />}</td>
                          <td className="p-2 text-xs">{r.sorumlu_firma || '-'}</td>
                          <td className="p-2 flex gap-1">
                            <Button size="sm" variant="outline" onClick={() => nav(`/mek/uygunsuzluk/${r.id}`)} data-testid={`ncr-edit-${r.id}`}>Aç</Button>
                            <OnlineOnlyButton size="sm" variant="outline" onClick={() => downloadPdf(r.id)}><Download className="h-3 w-3" /></OnlineOnlyButton>
                            {r.durum === 'Kapandi' && <OnlineOnlyButton size="sm" variant="outline" onClick={() => downloadPdf(r.id, true)}><CheckCheck className="h-3 w-3" /></OnlineOnlyButton>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              </ResponsiveTable>
            )}
          </CardContent>
        </Card>
      </div>
    </Layout>
  );
}
