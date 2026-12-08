import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Layout from '@/components/Layout';
import axios from 'axios';
import { cachedGet } from '@/services/offlineReadApi';
import OnbellekRozeti from '@/components/OnbellekRozeti';
import OnlineOnlyButton from '@/components/OnlineOnlyButton';
import ResponsiveTable from '@/components/mobil/ResponsiveTable';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Plus, Layers, Download, Loader2, AlertCircle } from 'lucide-react';
import { toast } from 'sonner';

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;
const auth = () => ({ headers: { Authorization: `Bearer ${localStorage.getItem('token')}` } });

export default function MekTestlerPage() {
  const nav = useNavigate();
  const [projects, setProjects] = useState([]);
  const [proje_id, setProjeId] = useState('');
  const [bloklar, setBloklar] = useState([]);
  const [blok_id, setBlokId] = useState('');
  const [sablonlar, setSablonlar] = useState([]);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);

  // Bulk dialog
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulk, setBulk] = useState({ sablon_id: '', blok_id: '', kat_kod: '', daire_sayisi: 4, test_basinci: 10, bekleme_sure_dk: 60 });

  useEffect(() => { (async () => {
    const [p, s] = await Promise.all([
      cachedGet('/api/projeler'),
      cachedGet('/api/mek-test/sablonlar'),
    ]);
    setProjects(p.data || []); setSablonlar(s.data || []);
    if ((p.data || []).length) setProjeId(p.data[0].id);
  })(); }, []);

  useEffect(() => { if (!proje_id) return; (async () => {
    const r = await cachedGet('/api/mek/bloklar', { params: { proje_id } });
    setBloklar(r.data || []);
  })(); }, [proje_id]);

  const load = async () => {
    if (!proje_id) return;
    setLoading(true);
    try {
      const params = { proje_id };
      if (blok_id) params.blok_id = blok_id;
      const r = await cachedGet('/api/mek-test/kayitlar', { params: params });
      setRows(r.data || []);
    } finally { setLoading(false); }
  };
  useEffect(() => { load(); }, [proje_id, blok_id]);

  const sablonMap = sablonlar.reduce((m, s) => (m[s.id] = s, m), {});
  const blokMap = bloklar.reduce((m, b) => (m[b.id] = b, m), {});
  const bulkBlokKatlar = bloklar.find(b => b.id === bulk.blok_id)?.katlar || [];

  const createBulk = async () => {
    if (!bulk.sablon_id || !bulk.blok_id || !bulk.kat_kod) return toast.error('Şablon, blok ve kat gerekli');
    try {
      const daire_nolari = Array.from({ length: Math.max(1, parseInt(bulk.daire_sayisi || 1, 10)) }, (_, i) => String(i + 1));
      const r = await axios.post(`${API}/mek-test/kayitlar/bulk-floor`, {
        proje_id, sablon_id: bulk.sablon_id, blok_id: bulk.blok_id, kat_kod: bulk.kat_kod,
        daire_nolari, test_basinci: parseFloat(bulk.test_basinci) || null,
        bekleme_sure_dk: parseInt(bulk.bekleme_sure_dk) || null, akiskan: 'su',
      }, auth());
      toast.success(`${r.data.count} test oluşturuldu`);
      setBulkOpen(false); load();
    } catch (e) { toast.error('Toplu oluşturma hatası'); }
  };

  const downloadTestPdf = async (tid) => {
    const r = await axios.get(`${API}/mek-test/kayitlar/${tid}/pdf`, { ...auth(), responseType: 'blob' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([r.data]));
    a.download = `test_${tid.slice(0, 8)}.pdf`; a.click();
  };

  const downloadBlokPdf = async () => {
    if (!blok_id) return toast.error('Blok seçin');
    try {
      const r = await axios.get(`${API}/mek-test/blok-pdf`, { params: { blok_id }, ...auth(), responseType: 'blob' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([r.data]));
      a.download = `blok_${(blokMap[blok_id] || {}).blok_adi}_testler.pdf`; a.click();
    } catch (e) { toast.error('Testler bulunamadı'); }
  };

  const toNcr = async (tid) => {
    try {
      const r = await axios.post(`${API}/mek-test/kayitlar/${tid}/to-ncr`, { onem: 'Yuksek' }, auth());
      toast.success(`Uygunsuzluk açıldı: ${r.data.uygunsuzluk_no}`);
      nav(`/mek/uygunsuzluk/${r.data.id}`);
    } catch (e) { toast.error(e.response?.data?.detail || 'NCR oluşturma hatası'); }
  };

  const sonucRenk = (s) => s === 'Uygun' ? 'bg-emerald-100 text-emerald-800' : s === 'UygunDegil' ? 'bg-red-100 text-red-800' : 'bg-slate-100 text-slate-700';

  return (
    <Layout>
      <div className="space-y-4 p-4" data-testid="testler-page">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <h1 className="text-2xl font-bold">Testler</h1>
          <OnbellekRozeti />
          <div className="flex gap-2 max-md:w-full max-md:grid max-md:grid-cols-2">
            <OnlineOnlyButton variant="outline" onClick={downloadBlokPdf} disabled={!blok_id} data-testid="blok-test-pdf"><Download className="h-4 w-4 mr-1" /><span className="md:hidden">Blok PDF</span><span className="max-md:hidden">Blok Tutanak PDF</span></OnlineOnlyButton>
            <OnlineOnlyButton variant="outline" onClick={() => setBulkOpen(true)} data-testid="bulk-test-btn"><Layers className="h-4 w-4 mr-1" />Toplu (Kat)</OnlineOnlyButton>
            <Button className="max-md:order-first max-md:col-span-2" onClick={() => nav(`/mek/test/yeni?proje=${proje_id}`)} data-testid="new-test-btn"><Plus className="h-4 w-4 mr-1" />Yeni Test</Button>
          </div>
        </div>

        <Card>
          <CardContent className="pt-4 grid grid-cols-2 md:grid-cols-3 gap-2">
            <Select value={proje_id} onValueChange={setProjeId}>
              <SelectTrigger data-testid="test-proje-sel"><SelectValue placeholder="Proje" /></SelectTrigger>
              <SelectContent>{projects.map(p => <SelectItem key={p.id} value={p.id}>{p.proje_adi}</SelectItem>)}</SelectContent>
            </Select>
            <Select value={blok_id || 'all'} onValueChange={(v) => setBlokId(v === 'all' ? '' : v)}>
              <SelectTrigger><SelectValue placeholder="Blok" /></SelectTrigger>
              <SelectContent><SelectItem value="all">Tüm Bloklar</SelectItem>{bloklar.map(b => <SelectItem key={b.id} value={b.id}>{b.blok_adi}</SelectItem>)}</SelectContent>
            </Select>
          </CardContent>
        </Card>

        <Card className="max-md:border-0 max-md:bg-transparent max-md:shadow-none">
          <CardContent className="p-0">
            {loading ? <div className="p-6 text-center"><Loader2 className="h-5 w-5 animate-spin mx-auto" /></div> : (
              rows.length === 0 ? <p className="p-6 text-center text-muted-foreground">Test kaydı yok.</p> : (
                <ResponsiveTable
                  satirlar={rows}
                  satiraTikla={(r) => nav(`/mek/test/${r.id}`)}
                  kolonlar={[
                    { key: 'sablon', baslik: 'Şablon', mobil: 'baslik', render: (r) => (sablonMap[r.sablon_id] || {}).ad || '-' },
                    { key: 'sonuc', baslik: 'Sonuç', mobil: 'rozet', render: (r) => <Badge className={sonucRenk(r.sonuc)}>{r.sonuc || 'Beklemede'}</Badge> },
                    { key: 'konum', baslik: 'Konum', mobil: 'alan', render: (r) => `${(blokMap[r.konum.blok_id] || {}).blok_adi || '-'} / ${r.konum.kat_kod || '-'} / D${r.konum.daire_no || '-'}` },
                    { key: 'tarih', baslik: 'Tarih', mobil: 'alan', render: (r) => r.tarih || '-' },
                    { key: 'basinc', baslik: 'Basınç', mobil: 'alan', render: (r) => `${r.test_basinci ? `${r.test_basinci} bar` : '-'} / ${r.bitis_basinci ? `${r.bitis_basinci}` : '-'}` },
                  ]}
                  kartEylemleri={(r) => (
                    <>
                      <OnlineOnlyButton variant="outline" onClick={() => downloadTestPdf(r.id)}><Download className="h-4 w-4 mr-1" />PDF</OnlineOnlyButton>
                      {r.sonuc === 'UygunDegil' && (
                        <OnlineOnlyButton variant="destructive" onClick={() => toNcr(r.id)}><AlertCircle className="h-4 w-4 mr-1" />NCR Aç</OnlineOnlyButton>
                      )}
                    </>
                  )}
                >
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-slate-100">
                      <tr><th className="p-2 text-left">Şablon</th><th className="p-2 text-left">Konum</th><th className="p-2 text-left">Tarih</th><th className="p-2 text-left">Basınç</th><th className="p-2 text-left">Sonuç</th><th className="p-2 text-left">Aksiyon</th></tr>
                    </thead>
                    <tbody>
                      {rows.map(r => (
                        <tr key={r.id} className="border-b hover:bg-slate-50" data-testid={`test-row-${r.id}`}>
                          <td className="p-2">{(sablonMap[r.sablon_id] || {}).ad || '-'}</td>
                          <td className="p-2">{(blokMap[r.konum.blok_id] || {}).blok_adi || '-'} / {r.konum.kat_kod || '-'} / D{r.konum.daire_no || '-'}</td>
                          <td className="p-2">{r.tarih || '-'}</td>
                          <td className="p-2">{r.test_basinci ? `${r.test_basinci} bar` : '-'} / {r.bitis_basinci ? `${r.bitis_basinci}` : '-'}</td>
                          <td className="p-2"><Badge className={sonucRenk(r.sonuc)}>{r.sonuc || 'Beklemede'}</Badge></td>
                          <td className="p-2 flex gap-1">
                            <Button size="sm" variant="outline" onClick={() => nav(`/mek/test/${r.id}`)} data-testid={`test-edit-${r.id}`}>Aç</Button>
                            <OnlineOnlyButton size="sm" variant="outline" onClick={() => downloadTestPdf(r.id)}><Download className="h-3 w-3" /></OnlineOnlyButton>
                            {r.sonuc === 'UygunDegil' && (
                              <OnlineOnlyButton size="sm" variant="destructive" onClick={() => toNcr(r.id)} data-testid={`test-to-ncr-${r.id}`}>
                                <AlertCircle className="h-3 w-3 mr-1" />NCR
                              </OnlineOnlyButton>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                </ResponsiveTable>
              )
            )}
          </CardContent>
        </Card>

        <Dialog open={bulkOpen} onOpenChange={setBulkOpen}>
          <DialogContent data-testid="bulk-dialog">
            <DialogHeader><DialogTitle>Toplu Test Oluştur (Kat)</DialogTitle></DialogHeader>
            <div className="space-y-3">
              <div><Label>Şablon *</Label>
                <Select value={bulk.sablon_id} onValueChange={(v) => setBulk(b => ({ ...b, sablon_id: v }))}>
                  <SelectTrigger data-testid="bulk-sablon"><SelectValue placeholder="Şablon seç" /></SelectTrigger>
                  <SelectContent>{sablonlar.map(s => <SelectItem key={s.id} value={s.id}>{s.ad}</SelectItem>)}</SelectContent>
                </Select></div>
              <div className="grid grid-cols-2 gap-2">
                <div><Label>Blok *</Label>
                  <Select value={bulk.blok_id} onValueChange={(v) => setBulk(b => ({ ...b, blok_id: v }))}>
                    <SelectTrigger data-testid="bulk-blok"><SelectValue placeholder="Blok" /></SelectTrigger>
                    <SelectContent>{bloklar.map(b => <SelectItem key={b.id} value={b.id}>{b.blok_adi}</SelectItem>)}</SelectContent>
                  </Select></div>
                <div><Label>Kat *</Label>
                  <Select value={bulk.kat_kod} onValueChange={(v) => setBulk(b => ({ ...b, kat_kod: v }))}>
                    <SelectTrigger data-testid="bulk-kat"><SelectValue placeholder="Kat" /></SelectTrigger>
                    <SelectContent>{bulkBlokKatlar.map(k => <SelectItem key={k.kod} value={k.kod}>{k.ad || k.kod}</SelectItem>)}</SelectContent>
                  </Select></div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div><Label>Daire Sayısı</Label><Input type="number" value={bulk.daire_sayisi} onChange={(e) => setBulk(b => ({ ...b, daire_sayisi: e.target.value }))} data-testid="bulk-daire-sayisi" /></div>
                <div><Label>Test Basıncı (bar)</Label><Input type="number" step="0.1" value={bulk.test_basinci} onChange={(e) => setBulk(b => ({ ...b, test_basinci: e.target.value }))} /></div>
                <div><Label>Süre (dk)</Label><Input type="number" value={bulk.bekleme_sure_dk} onChange={(e) => setBulk(b => ({ ...b, bekleme_sure_dk: e.target.value }))} /></div>
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setBulkOpen(false)}>İptal</Button>
              <OnlineOnlyButton onClick={createBulk} data-testid="bulk-create-btn">Oluştur</OnlineOnlyButton>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </Layout>
  );
}
