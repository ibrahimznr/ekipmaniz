import React, { useEffect, useState } from 'react';
import Layout from '@/components/Layout';
import axios from 'axios';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from 'sonner';
import { Download, FileSpreadsheet, FileText } from 'lucide-react';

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
    } catch (e) { toast.error('İndirilemedi'); }
    finally { setBusy(false); }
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

        <Card>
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

        <Card>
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
