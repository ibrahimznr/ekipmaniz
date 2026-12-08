/**
 * MekMahalListesiPage — Proje bazlı mahal listesi yönetimi.
 * - .docx yükle → otomatik parse (daire tipi başlıkları + mahal adları + alt satırlar)
 * - Liste: daire_tipi / mahal_adi / aciklama + düzenle/sil
 * - Hızlı bağlantı: "Daire Tipi Malzeme Listesine Git"
 */
import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { cachedGet } from '@/services/offlineReadApi';
import OnbellekRozeti from '@/components/OnbellekRozeti';
import OnlineOnlyButton from '@/components/OnlineOnlyButton';
import useOnlineStatus from '@/hooks/useOnlineStatus';
import Layout from '@/components/Layout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Upload, FileText, Trash2, Pencil, FolderOpen, LayoutGrid, Plus, ChevronDown } from 'lucide-react';
import { toast } from 'sonner';

const API = process.env.REACT_APP_BACKEND_URL;
const authHeader = () => {
  const t = localStorage.getItem('token');
  return t ? { Authorization: `Bearer ${t}` } : {};
};

export default function MekMahalListesiPage() {
  const cevrimici = useOnlineStatus(); // dosya içe aktarma yalnızca çevrimiçi
  const [projeler, setProjeler] = useState([]);
  const [projeId, setProjeId] = useState('');
  const [iceAktarAcik, setIceAktarAcik] = useState(false); // mobilde katlanır içe aktarma bölümü
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [dialog, setDialog] = useState(null); // {mode:'edit'|'new', data}
  const [form, setForm] = useState({ daire_tipi: '', mahal_adi: '', aciklama: '', poz_no: '', bolum: '', projede_var: 'Evet' });
  const [replaceMode, setReplaceMode] = useState(true);

  // Projeleri yükle
  useEffect(() => {
    (async () => {
      try {
        const r = await cachedGet('/api/projeler');
        const list = Array.isArray(r.data) ? r.data : [];
        setProjeler(list);
        if (list.length) setProjeId(list[0].id);
      } catch {}
    })();
  }, []);

  const load = useCallback(async () => {
    if (!projeId) return;
    setLoading(true);
    try {
      const r = await cachedGet(`/api/mek/mahal-maddeleri?proje_id=${projeId}`);
      setRows(r.data || []);
    } catch (e) {
      toast.error(e.response?.data?.detail || 'Liste alınamadı');
    } finally { setLoading(false); }
  }, [projeId]);

  useEffect(() => { load(); }, [load]);

  const handleUpload = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f || !projeId) return;
    if (!f.name.toLowerCase().endsWith('.docx')) {
      toast.error('Sadece .docx dosyası yükleyin');
      return;
    }
    const fd = new FormData();
    fd.append('proje_id', projeId);
    fd.append('replace', replaceMode ? 'true' : 'false');
    fd.append('file', f);
    try {
      const r = await axios.post(`${API}/api/mek/mahal-maddeleri/import-docx`, fd, {
        headers: { ...authHeader(), 'Content-Type': 'multipart/form-data' },
      });
      const tipler = Object.entries(r.data?.tipler || {}).map(([k, v]) => `${k}: ${v}`).join(', ');
      toast.success(`${r.data?.eklenen || 0} madde eklendi. Tipler: ${tipler || '—'}`);
      load();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'İçe aktarma başarısız');
    }
  };

  const openEdit = (row) => {
    setForm({ daire_tipi: row.daire_tipi || '', mahal_adi: row.mahal_adi || '', aciklama: row.aciklama || '', poz_no: row.poz_no || '', bolum: row.bolum || '', projede_var: row.projede_var || 'Evet' });
    setDialog({ mode: 'edit', id: row.id });
  };
  const openNew = () => {
    setForm({ daire_tipi: '', mahal_adi: '', aciklama: '', poz_no: '', bolum: '', projede_var: 'Evet' });
    setDialog({ mode: 'new' });
  };
  const closeDialog = () => setDialog(null);

  const saveDialog = async () => {
    if (!form.mahal_adi.trim()) { toast.error('Mahal adı gerekli'); return; }
    try {
      if (dialog.mode === 'new') {
        await axios.post(`${API}/api/mek/mahal-maddeleri`, {
          proje_id: projeId,
          daire_tipi: form.daire_tipi || null,
          mahal_adi: form.mahal_adi.trim(),
          aciklama: form.aciklama || null,
          poz_no: form.poz_no || null,
          bolum: form.bolum || null,
          projede_var: form.projede_var || 'Evet',
          sira_no: (rows[rows.length - 1]?.sira_no || 0) + 1,
        }, { headers: authHeader() });
        toast.success('Madde eklendi');
      } else {
        await axios.put(`${API}/api/mek/mahal-maddeleri/${dialog.id}`, {
          daire_tipi: form.daire_tipi || null,
          mahal_adi: form.mahal_adi.trim(),
          aciklama: form.aciklama || null,
          poz_no: form.poz_no || null,
          bolum: form.bolum || null,
          projede_var: form.projede_var || 'Evet',
        }, { headers: authHeader() });
        toast.success('Güncellendi');
      }
      closeDialog();
      load();
    } catch (e) {
      toast.error(e.response?.data?.detail || 'Kaydedilemedi');
    }
  };

  const removeRow = async (row) => {
    if (!window.confirm(`"${row.mahal_adi}" maddesi silinsin mi?`)) return;
    try {
      await axios.delete(`${API}/api/mek/mahal-maddeleri/${row.id}`, { headers: authHeader() });
      load();
    } catch (e) { toast.error('Silinemedi'); }
  };

  // Daire tipine göre grupla
  const grouped = rows.reduce((acc, r) => {
    const k = r.daire_tipi || '(tipsiz)';
    (acc[k] = acc[k] || []).push(r);
    return acc;
  }, {});

  return (
    <Layout>
      <div className="max-w-7xl mx-auto p-4 space-y-4" data-testid="mek-mahal-page">
        <div className="flex items-center gap-3 flex-wrap">
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <FolderOpen className="h-6 w-6 text-emerald-700" />
            Mahal Listesi
          </h1>
          <OnbellekRozeti />
          <div className="flex-1" />
          <Select value={projeId} onValueChange={setProjeId}>
            <SelectTrigger className="w-64 max-md:w-full" data-testid="mahal-proje-select"><SelectValue placeholder="Proje seçin" /></SelectTrigger>
            <SelectContent>
              {projeler.map(p => <SelectItem key={p.id} value={p.id}>{p.proje_adi || p.name || p.id}</SelectItem>)}
            </SelectContent>
          </Select>
          <Link to="/mek/daire-tipi-malzeme" className="max-md:w-full">
            <Button variant="outline" size="sm" className="max-md:w-full" data-testid="mahal-goto-daire-tipi">
              <LayoutGrid className="h-4 w-4 mr-1" />Daire Tipi Malzeme Listesi
            </Button>
          </Link>
        </div>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm flex items-center gap-2">
              {/* Mobilde katlanır bölüm: varsayılan kapalı */}
              <button type="button" className="md:hidden flex w-full min-h-dokunma items-center gap-2 text-left" aria-expanded={iceAktarAcik} onClick={() => setIceAktarAcik((v) => !v)} data-testid="mahal-ice-aktar-ac">
                <FileText className="h-4 w-4" /><span className="flex-1">.docx İçe Aktar / Manuel Ekle</span>
                <ChevronDown className={`h-5 w-5 transition-transform ${iceAktarAcik ? 'rotate-180' : ''}`} aria-hidden="true" />
              </button>
              <span className="max-md:hidden contents"><FileText className="h-4 w-4" />.docx İçe Aktar</span>
            </CardTitle>
          </CardHeader>
          <CardContent className={`space-y-2 ${iceAktarAcik ? '' : 'max-md:hidden'}`}>
            <p className="text-xs max-md:text-sm text-slate-600">
              Word belgesinde <b>daire tipi başlıkları</b> ("A Tipi", "B Tipi"...) ve <b>mahal adları</b> (ör. BANYO, MUTFAK, SALON) ALLCAPS olarak yazılırsa otomatik eşleşir. Alt satırlar o mahalin açıklaması olur.
            </p>
            <div className="flex items-center gap-3 flex-wrap">
              <label className="inline-flex items-center gap-2 text-xs">
                <input type="checkbox" checked={replaceMode} onChange={e => setReplaceMode(e.target.checked)} data-testid="mahal-replace" />
                Mevcut maddeleri silip yeniden oluştur
              </label>
              <label className={`inline-flex ${cevrimici ? '' : 'opacity-50 cursor-not-allowed'}`} title={cevrimici ? undefined : 'İnternet gerekli'}>
                <input type="file" accept=".docx" className="hidden" onChange={handleUpload} disabled={!cevrimici} data-testid="mahal-docx-input" id="mahal-docx-input" />
                <Button asChild size="sm" data-testid="mahal-docx-btn">
                  <span><Upload className="h-4 w-4 mr-1" />.docx Yükle</span>
                </Button>
              </label>
              <OnlineOnlyButton variant="outline" size="sm" onClick={openNew} data-testid="mahal-new-btn"><Plus className="h-4 w-4 mr-1" />Manuel Ekle</OnlineOnlyButton>
            </div>
          </CardContent>
        </Card>

        {loading && <p className="text-center text-sm text-slate-500">Yükleniyor…</p>}

        {Object.keys(grouped).length === 0 && !loading && (
          <Card><CardContent className="py-8 text-center text-sm text-slate-500">Henüz madde yok. Önce .docx yükleyin ya da manuel ekleyin.</CardContent></Card>
        )}

        {Object.entries(grouped).map(([tip, items]) => (
          <Card key={tip} data-testid={`mahal-group-${tip}`}>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <Badge className="bg-emerald-600 text-white">{tip}</Badge>
                <span className="text-slate-600 text-sm">({items.length} madde)</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-1">
              {items.map(r => (
                <div key={r.id} className="flex items-start gap-2 py-2 border-b last:border-0" data-testid={`mahal-row-${r.id}`}>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-sm">{r.mahal_adi}</span>
                      {r.poz_no && <Badge variant="outline" className="text-xs">Poz: {r.poz_no}</Badge>}
                      {r.bolum && <Badge variant="outline" className="text-xs">{r.bolum}</Badge>}
                      {r.projede_var === 'Hayir' && <Badge className="bg-slate-500 text-white text-xs">Projede yok</Badge>}
                    </div>
                    {r.aciklama && <div className="text-xs max-md:text-sm text-slate-500 whitespace-pre-wrap mt-0.5">{r.aciklama}</div>}
                  </div>
                  <OnlineOnlyButton size="sm" variant="ghost" aria-label={`${r.mahal_adi} düzenle`} onClick={() => openEdit(r)} data-testid={`mahal-edit-${r.id}`}><Pencil className="h-3.5 w-3.5" /></OnlineOnlyButton>
                  <OnlineOnlyButton size="sm" variant="ghost" className="text-red-600" aria-label={`${r.mahal_adi} sil`} onClick={() => removeRow(r)} data-testid={`mahal-del-${r.id}`}><Trash2 className="h-3.5 w-3.5" /></OnlineOnlyButton>
                </div>
              ))}
            </CardContent>
          </Card>
        ))}

        <Dialog open={!!dialog} onOpenChange={(v) => !v && closeDialog()}>
          <DialogContent data-testid="mahal-dialog">
            <DialogHeader>
              <DialogTitle>{dialog?.mode === 'new' ? 'Yeni Mahal Maddesi' : 'Mahal Maddesi Düzenle'}</DialogTitle>
            </DialogHeader>
            <div className="space-y-3">
              <div>
                <Label>Daire Tipi (opsiyonel)</Label>
                <Input value={form.daire_tipi} onChange={e => setForm(f => ({ ...f, daire_tipi: e.target.value.toUpperCase() }))} placeholder="A, A1, B..." data-testid="mahal-daire-tipi" />
              </div>
              <div>
                <Label>Mahal Adı *</Label>
                <Input value={form.mahal_adi} onChange={e => setForm(f => ({ ...f, mahal_adi: e.target.value }))} placeholder="BANYO, MUTFAK..." data-testid="mahal-adi-input" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label>Poz No</Label>
                  <Input value={form.poz_no} onChange={e => setForm(f => ({ ...f, poz_no: e.target.value }))} placeholder="15.300.1004" data-testid="mahal-poz" />
                </div>
                <div>
                  <Label>Bölüm</Label>
                  <Input value={form.bolum} onChange={e => setForm(f => ({ ...f, bolum: e.target.value }))} placeholder="Sıhhi Tesisat" data-testid="mahal-bolum" />
                </div>
              </div>
              <div className="flex items-center gap-3 p-2 bg-slate-50 rounded">
                <Label className="!m-0 text-sm">Projede var mı?</Label>
                <Select value={form.projede_var} onValueChange={(v) => setForm(f => ({ ...f, projede_var: v }))}>
                  <SelectTrigger className="w-28 h-8" data-testid="mahal-projede-var"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Evet">Evet</SelectItem>
                    <SelectItem value="Hayir">Hayır</SelectItem>
                  </SelectContent>
                </Select>
                {form.projede_var === 'Hayir' && <span className="text-xs text-slate-600">Eksik onay raporuna girmez.</span>}
              </div>
              <div>
                <Label>Açıklama (imalat/malzeme)</Label>
                <Textarea rows={4} value={form.aciklama} onChange={e => setForm(f => ({ ...f, aciklama: e.target.value }))} data-testid="mahal-aciklama" />
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={closeDialog}>İptal</Button>
              <OnlineOnlyButton onClick={saveDialog} data-testid="mahal-save">{dialog?.mode === 'new' ? 'Ekle' : 'Kaydet'}</OnlineOnlyButton>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </Layout>
  );
}
