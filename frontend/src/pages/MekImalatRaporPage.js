import React, { useEffect, useState } from 'react';
import Layout from '@/components/Layout';
import axios from 'axios';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from 'sonner';
import { Download, FileSpreadsheet, FileText, Share2, ChevronRight, CalendarDays, CalendarRange } from 'lucide-react';
import { useMasaustu } from '@/hooks/useMedya';
import AltSayfa from '@/components/mobil/AltSayfa';

// Mobil rapor seçenekleri (alt formda açılır)
const MOBIL_RAPORLAR = [
  { key: 'gunluk', ad: 'Günlük Saha Raporu', aciklama: 'Seçilen günün imalat girişleri (PDF)', simge: CalendarDays, tarihEtiket: 'Tarih' },
  { key: 'haftalik', ad: 'Haftalık Özet', aciklama: 'A3 PDF — blok × iş kalemi, önceki haftaya göre fark', simge: CalendarRange, tarihEtiket: 'Haftanın son günü' },
];

const API = process.env.REACT_APP_BACKEND_URL;
const authHeader = () => {
  const t = localStorage.getItem('token');
  return t ? { Authorization: `Bearer ${t}` } : {};
};

export default function MekImalatRaporPage() {
  const [projeler, setProjeler] = useState([]);
  const [projectId, setProjectId] = useState('');
  const [tarih, setTarih] = useState(new Date().toISOString().slice(0, 10));
  const [bitis, setBitis] = useState(new Date().toISOString().slice(0, 10));
  const [busy, setBusy] = useState(false);
  const masaustu = useMasaustu();
  const [mobilRapor, setMobilRapor] = useState(null); // açık alt formdaki rapor
  const [sonDosya, setSonDosya] = useState(null); // paylaşılabilir son indirilen dosya (File)

  useEffect(() => {
    (async () => {
      try {
        const r = await axios.get(`${API}/api/projeler`, { headers: authHeader() });
        setProjeler(r.data || []);
        if (r.data?.length) setProjectId(r.data[0].id);
      } catch (e) { toast.error('Projeler yüklenemedi'); }
    })();
  }, []);

  const download = async (url, name) => {
    setBusy(true);
    try {
      const r = await fetch(url, { headers: authHeader() });
      if (!r.ok) throw new Error('err');
      const b = await r.blob(); const u = URL.createObjectURL(b);
      const a = document.createElement('a'); a.href = u; a.download = name;
      document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(u);
      toast.success('İndirildi');
      // Mobil: paylaş menüsü (destekleniyorsa). Tarayıcı kullanıcı etkileşimi isterse "Paylaş" düğmesi kalır.
      if (!masaustu && typeof navigator !== 'undefined' && navigator.share) {
        const dosya = new File([b], name, { type: b.type || 'application/pdf' });
        if (!navigator.canShare || navigator.canShare({ files: [dosya] })) {
          setSonDosya(dosya);
          await paylas(dosya);
        }
      }
    } catch (e) { toast.error('İndirilemedi'); }
    finally { setBusy(false); }
  };

  const paylas = async (dosya) => {
    try { await navigator.share({ files: [dosya], title: dosya.name }); }
    catch (e) { /* kullanıcı vazgeçti ya da etkileşim gerekiyor → düğme görünür kalır */ }
  };

  const mobilIndir = () => {
    if (!mobilRapor) return;
    if (mobilRapor.key === 'gunluk') download(`${API}/api/mek-imalat/rapor/gunluk?proje_id=${projectId}&tarih=${tarih}`, `imalat_gunluk_${tarih}.pdf`);
    else download(`${API}/api/mek-imalat/rapor/haftalik?proje_id=${projectId}&bitis=${bitis}`, `imalat_haftalik_${bitis}.pdf`);
  };

  return (
    <Layout>
      <div className="p-3 sm:p-6 space-y-3" data-testid="imalat-rapor-page">
        <h1 className="text-xl sm:text-2xl font-bold flex items-center gap-2"><FileText className="h-5 w-5 text-cyan-700" />Mekanik İmalat Raporları</h1>

        <Card>
          <CardContent className="pt-3">
            <Label>Proje</Label>
            <Select value={projectId} onValueChange={setProjectId}>
              <SelectTrigger data-testid="rapor-proje"><SelectValue /></SelectTrigger>
              <SelectContent>{projeler.map(p => <SelectItem key={p.id} value={p.id}>{p.proje_adi || p.adi || p.ad}</SelectItem>)}</SelectContent>
            </Select>
          </CardContent>
        </Card>

        {/* Mobil: rapor listesi → seçenekler alt formda */}
        <ul className="md:hidden space-y-2" data-testid="rapor-mobil-liste">
          {MOBIL_RAPORLAR.map((r) => {
            const Simge = r.simge;
            return (
              <li key={r.key}>
                <button type="button" onClick={() => { setSonDosya(null); setMobilRapor(r); }} disabled={!projectId}
                  className="w-full min-h-dokunma rounded-xl border bg-white p-3 text-left shadow-sm flex items-center gap-3 disabled:opacity-50"
                  data-testid={`rapor-mobil-${r.key}`}>
                  <Simge className="h-6 w-6 text-cyan-700 shrink-0" aria-hidden="true" />
                  <span className="flex-1 min-w-0">
                    <span className="block font-semibold">{r.ad}</span>
                    <span className="block text-sm text-slate-500">{r.aciklama}</span>
                  </span>
                  <ChevronRight className="h-5 w-5 text-slate-400 shrink-0" aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>

        <AltSayfa acik={!!mobilRapor} kapat={() => setMobilRapor(null)} baslik={mobilRapor?.ad} aciklama={mobilRapor?.aciklama} testId="rapor-alt-form">
          {mobilRapor && (
            <div className="space-y-3">
              <div>
                <Label htmlFor="rapor-mobil-tarih">{mobilRapor.tarihEtiket}</Label>
                <Input id="rapor-mobil-tarih" type="date" value={mobilRapor.key === 'gunluk' ? tarih : bitis}
                  onChange={(e) => (mobilRapor.key === 'gunluk' ? setTarih(e.target.value) : setBitis(e.target.value))} />
              </div>
              <Button className="w-full" disabled={busy || !projectId} onClick={mobilIndir} data-testid="rapor-mobil-indir">
                <Download className="h-4 w-4 mr-1" />{busy ? 'Hazırlanıyor…' : 'PDF indir'}
              </Button>
              {sonDosya && (
                <Button variant="outline" className="w-full" onClick={() => paylas(sonDosya)} data-testid="rapor-mobil-paylas">
                  <Share2 className="h-4 w-4 mr-1" />Paylaş
                </Button>
              )}
            </div>
          )}
        </AltSayfa>

        <Card className="max-md:hidden">
          <CardHeader><CardTitle className="text-sm">Günlük Saha Raporu</CardTitle></CardHeader>
          <CardContent className="flex flex-col sm:flex-row gap-2 items-end">
            <div className="flex-1 w-full sm:w-auto">
              <Label>Tarih</Label>
              <Input type="date" value={tarih} onChange={e => setTarih(e.target.value)} data-testid="rapor-tarih" />
            </div>
            <Button disabled={busy || !projectId} onClick={() => download(`${API}/api/mek-imalat/rapor/gunluk?proje_id=${projectId}&tarih=${tarih}`, `imalat_gunluk_${tarih}.pdf`)} data-testid="rapor-gunluk-dl">
              <Download className="h-4 w-4 mr-1" />PDF İndir
            </Button>
          </CardContent>
        </Card>

        <Card className="max-md:hidden">
          <CardHeader><CardTitle className="text-sm">Haftalık Özet (A3 PDF — blok × iş kalemi, bir önceki haftaya göre delta)</CardTitle></CardHeader>
          <CardContent className="flex flex-col sm:flex-row gap-2 items-end">
            <div className="flex-1 w-full sm:w-auto">
              <Label>Haftanın son günü</Label>
              <Input type="date" value={bitis} onChange={e => setBitis(e.target.value)} data-testid="rapor-bitis" />
            </div>
            <Button disabled={busy || !projectId} onClick={() => download(`${API}/api/mek-imalat/rapor/haftalik?proje_id=${projectId}&bitis=${bitis}`, `imalat_haftalik_${bitis}.pdf`)} data-testid="rapor-haftalik-dl">
              <Download className="h-4 w-4 mr-1" />Haftalık PDF
            </Button>
          </CardContent>
        </Card>
      </div>
    </Layout>
  );
}
