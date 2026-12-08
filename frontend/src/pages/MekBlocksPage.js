import React, { useEffect, useState } from 'react';
import Layout from '@/components/Layout';
import axios from 'axios';
import { cachedGet } from '@/services/offlineReadApi';
import OnbellekRozeti from '@/components/OnbellekRozeti';
import OnlineOnlyButton from '@/components/OnlineOnlyButton';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import { Plus, Trash2, Edit, Copy, Layers, Building2 } from 'lucide-react';

const API = process.env.REACT_APP_BACKEND_URL;

const authHeader = () => {
  const t = localStorage.getItem('token');
  return t ? { Authorization: `Bearer ${t}` } : {};
};

const emptyBlok = () => ({
  proje_id: '',
  blok_adi: '',
  blok_tipi: '',
  aciklama: '',
  referans_blok_id: '',
  katlar: [],
  daireler: [],
  akslar: { dikey: [], yatay: [] },
});

export default function BlocksPage() {
  const [projeler, setProjeler] = useState([]);
  const [projectId, setProjectId] = useState('');
  const [bloklar, setBloklar] = useState([]);
  const [loading, setLoading] = useState(false);

  // Form modal state
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(emptyBlok());
  const [tmpl, setTmpl] = useState({ bodrum: 3, zemin: true, normal: 3, kat_yuksekligi: 2.91 });

  useEffect(() => { loadProjects(); }, []);
  useEffect(() => { if (projectId) loadBloks(); }, [projectId]);

  const loadProjects = async () => {
    try {
      const r = await cachedGet('/api/projeler');
      setProjeler(r.data || []);
      if (r.data?.length) setProjectId(r.data[0].id);
    } catch (e) { toast.error('Projeler yüklenemedi'); }
  };

  const loadBloks = async () => {
    setLoading(true);
    try {
      const r = await cachedGet('/api/mek/bloklar', { params: { proje_id: projectId } });
      setBloklar(r.data || []);
    } catch (e) { toast.error('Bloklar yüklenemedi'); }
    finally { setLoading(false); }
  };

  const openCreate = () => {
    setEditing(null);
    setForm({ ...emptyBlok(), proje_id: projectId });
    setOpen(true);
  };

  const openEdit = (b) => {
    setEditing(b);
    setForm({
      ...emptyBlok(),
      ...b,
      akslar: b.akslar || { dikey: [], yatay: [] },
      daireler: b.daireler || [],
    });
    setOpen(true);
  };

  const generateFloors = async () => {
    try {
      const r = await axios.post(`${API}/api/mek/bloklar/generate-floors`, null, {
        params: tmpl, headers: authHeader(),
      });
      setForm(f => ({ ...f, katlar: r.data.katlar }));
      toast.success(`${r.data.katlar.length} kat üretildi`);
    } catch (e) { toast.error('Kat şablonu üretilemedi'); }
  };

  const saveBlok = async () => {
    if (!form.blok_adi.trim()) return toast.error('Blok adı zorunlu');
    try {
      const payload = { ...form };
      // null referans gönderme
      if (!payload.referans_blok_id) delete payload.referans_blok_id;
      if (editing) {
        await axios.put(`${API}/api/mek/bloklar/${editing.id}`, payload, { headers: authHeader() });
        toast.success('Blok güncellendi');
      } else {
        await axios.post(`${API}/api/mek/bloklar`, payload, { headers: authHeader() });
        toast.success('Blok oluşturuldu');
      }
      setOpen(false);
      loadBloks();
    } catch (e) { toast.error(e.response?.data?.detail || 'Kaydetme hatası'); }
  };

  const deleteBlok = async (b) => {
    if (!window.confirm(`${b.blok_adi} bloğunu silmek istediğinize emin misiniz?`)) return;
    try {
      await axios.delete(`${API}/api/mek/bloklar/${b.id}`, { headers: authHeader() });
      toast.success('Silindi');
      loadBloks();
    } catch (e) { toast.error('Silinemedi'); }
  };

  // Kat satır editörü
  const updateKat = (idx, patch) => {
    setForm(f => {
      const katlar = [...f.katlar];
      katlar[idx] = { ...katlar[idx], ...patch };
      return { ...f, katlar };
    });
  };
  const removeKat = (idx) => setForm(f => ({ ...f, katlar: f.katlar.filter((_, i) => i !== idx) }));
  const addKat = () => setForm(f => ({ ...f, katlar: [...f.katlar, { kod: '', ad: '', kot: 0, sira: f.katlar.length }] }));

  // Daireler
  const updateDaire = (idx, patch) => setForm(f => {
    const daireler = [...(f.daireler || [])];
    daireler[idx] = { ...daireler[idx], ...patch };
    return { ...f, daireler };
  });
  const removeDaire = (idx) => setForm(f => ({ ...f, daireler: (f.daireler || []).filter((_, i) => i !== idx) }));
  const addDaire = () => setForm(f => ({ ...f, daireler: [...(f.daireler || []), { kat_kod: '', daire_no: '', daire_tipi: '' }] }));

  // Akslar
  const addAks = (yon) => setForm(f => ({
    ...f, akslar: { ...f.akslar, [yon]: [...(f.akslar?.[yon] || []), { ad: '' }] },
  }));
  const updAks = (yon, idx, ad) => setForm(f => {
    const list = [...(f.akslar?.[yon] || [])];
    list[idx] = { ad };
    return { ...f, akslar: { ...f.akslar, [yon]: list } };
  });
  const rmAks = (yon, idx) => setForm(f => ({
    ...f, akslar: { ...f.akslar, [yon]: (f.akslar?.[yon] || []).filter((_, i) => i !== idx) },
  }));

  return (
    <Layout>
      <div className="p-4 sm:p-6 space-y-4" data-testid="blocks-page">
        <div className="flex flex-col sm:flex-row gap-3 sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold flex items-center gap-2"><Building2 className="h-6 w-6 text-cyan-700" />Mekanik — Bloklar & Katlar</h1>
            <OnbellekRozeti />
            <p className="text-sm text-muted-foreground">Projenin bloklarını, katlarını ve dairelerini tanımla. Aynı tip blokları hızlıca çoğalt.</p>
          </div>
          <div className="flex items-center gap-2">
            <Select value={projectId} onValueChange={setProjectId}>
              <SelectTrigger className="w-56" data-testid="blocks-project-select"><SelectValue placeholder="Proje seçin" /></SelectTrigger>
              <SelectContent>
                {projeler.map(p => <SelectItem key={p.id} value={p.id}>{p.proje_adi || p.adi || p.ad}</SelectItem>)}
              </SelectContent>
            </Select>
            <OnlineOnlyButton onClick={openCreate} disabled={!projectId} data-testid="new-blok-btn"><Plus className="h-4 w-4 mr-1" />Yeni Blok</OnlineOnlyButton>
          </div>
        </div>

        <Card>
          <CardHeader><CardTitle>Bloklar ({bloklar.length})</CardTitle></CardHeader>
          <CardContent>
            {loading ? <p>Yükleniyor...</p> : bloklar.length === 0 ? (
              <p className="text-sm text-muted-foreground">Henüz blok eklenmedi. "Yeni Blok" ile başlayın.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {bloklar.map(b => (
                  <div key={b.id} className="border rounded-lg p-3 bg-white shadow-sm" data-testid={`blok-card-${b.blok_adi}`}>
                    <div className="flex items-start justify-between">
                      <div>
                        <div className="font-bold text-lg">{b.blok_adi}</div>
                        <div className="text-xs text-muted-foreground">{b.blok_tipi || '-'}</div>
                      </div>
                      <div className="flex gap-1">
                        <OnlineOnlyButton variant="ghost" size="sm" onClick={() => openEdit(b)} data-testid={`edit-blok-${b.blok_adi}`}><Edit className="h-4 w-4" /></OnlineOnlyButton>
                        <OnlineOnlyButton variant="ghost" size="sm" onClick={() => deleteBlok(b)} data-testid={`del-blok-${b.blok_adi}`}><Trash2 className="h-4 w-4 text-red-600" /></OnlineOnlyButton>
                      </div>
                    </div>
                    <div className="mt-2 flex items-center gap-2 text-xs">
                      <Badge variant="outline"><Layers className="h-3 w-3 mr-1" />{(b.katlar || []).length} kat</Badge>
                      <Badge variant="outline">{(b.daireler || []).length} daire</Badge>
                      {b.referans_blok_id && <Badge className="bg-cyan-100 text-cyan-800"><Copy className="h-3 w-3 mr-1" />Referanslı</Badge>}
                    </div>
                    {(b.katlar || []).length > 0 && (
                      <div className="mt-2 text-xs text-slate-600">
                        {(b.katlar || []).slice().sort((a, c) => (a.sira || 0) - (c.sira || 0)).map(k => k.kod).join(' • ')}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Blok Form Modal */}
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto" data-testid="blok-form-dialog">
            <DialogHeader><DialogTitle>{editing ? 'Blok Düzenle' : 'Yeni Blok'}</DialogTitle></DialogHeader>
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <Label>Blok Adı *</Label>
                  <Input value={form.blok_adi} onChange={e => setForm(f => ({ ...f, blok_adi: e.target.value }))} placeholder="A, A1, B, B1, C" data-testid="blok-adi-input" />
                </div>
                <div>
                  <Label>Blok Tipi</Label>
                  <Input value={form.blok_tipi} onChange={e => setForm(f => ({ ...f, blok_tipi: e.target.value }))} placeholder="B tipi 3B+Z+3" data-testid="blok-tipi-input" />
                </div>
                <div>
                  <Label>Referans Blok (aynısı)</Label>
                  <Select value={form.referans_blok_id || '__none__'} onValueChange={v => setForm(f => ({ ...f, referans_blok_id: v === '__none__' ? '' : v }))}>
                    <SelectTrigger data-testid="ref-blok-select"><SelectValue placeholder="Yok" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">Yok</SelectItem>
                      {bloklar.filter(b => b.id !== editing?.id).map(b => (
                        <SelectItem key={b.id} value={b.id}>{b.blok_adi}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div>
                <Label>Açıklama</Label>
                <Input value={form.aciklama || ''} onChange={e => setForm(f => ({ ...f, aciklama: e.target.value }))} data-testid="blok-aciklama-input" />
              </div>

              {/* Kat Şablonu */}
              <Card className="bg-slate-50">
                <CardHeader className="pb-2"><CardTitle className="text-sm">Kat Şablonu (hızlı üretim)</CardTitle></CardHeader>
                <CardContent className="grid grid-cols-2 sm:grid-cols-5 gap-2 items-end">
                  <div><Label className="text-xs">Bodrum</Label><Input type="number" value={tmpl.bodrum} onChange={e => setTmpl(t => ({ ...t, bodrum: parseInt(e.target.value) || 0 }))} data-testid="tmpl-bodrum" /></div>
                  <div><Label className="text-xs">Zemin</Label>
                    <Select value={tmpl.zemin ? 'yes' : 'no'} onValueChange={v => setTmpl(t => ({ ...t, zemin: v === 'yes' }))}>
                      <SelectTrigger data-testid="tmpl-zemin"><SelectValue /></SelectTrigger>
                      <SelectContent><SelectItem value="yes">Var</SelectItem><SelectItem value="no">Yok</SelectItem></SelectContent>
                    </Select>
                  </div>
                  <div><Label className="text-xs">Normal Kat</Label><Input type="number" value={tmpl.normal} onChange={e => setTmpl(t => ({ ...t, normal: parseInt(e.target.value) || 0 }))} data-testid="tmpl-normal" /></div>
                  <div><Label className="text-xs">Kat Yüks. (m)</Label><Input type="number" step="0.01" value={tmpl.kat_yuksekligi} onChange={e => setTmpl(t => ({ ...t, kat_yuksekligi: parseFloat(e.target.value) || 0 }))} data-testid="tmpl-kat-yuk" /></div>
                  <OnlineOnlyButton type="button" onClick={generateFloors} variant="outline" data-testid="tmpl-generate-btn">Katları Üret</OnlineOnlyButton>
                </CardContent>
              </Card>

              {/* Katlar listesi */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <Label>Katlar ({form.katlar.length})</Label>
                  <Button size="sm" variant="outline" onClick={addKat} data-testid="add-kat-btn"><Plus className="h-3 w-3 mr-1" />Kat Ekle</Button>
                </div>
                <div className="space-y-1 max-h-60 overflow-y-auto">
                  {form.katlar.map((k, i) => (
                    <div key={i} className="grid grid-cols-12 gap-1 items-center">
                      <Input className="col-span-2" placeholder="Kod" value={k.kod} onChange={e => updateKat(i, { kod: e.target.value })} data-testid={`kat-${i}-kod`} />
                      <Input className="col-span-5" placeholder="Ad" value={k.ad} onChange={e => updateKat(i, { ad: e.target.value })} data-testid={`kat-${i}-ad`} />
                      <Input className="col-span-2" type="number" step="0.01" placeholder="Kot" value={k.kot ?? ''} onChange={e => updateKat(i, { kot: parseFloat(e.target.value) })} data-testid={`kat-${i}-kot`} />
                      <Input className="col-span-2" type="number" placeholder="Sıra" value={k.sira} onChange={e => updateKat(i, { sira: parseInt(e.target.value) || 0 })} data-testid={`kat-${i}-sira`} />
                      <Button variant="ghost" size="sm" className="col-span-1" onClick={() => removeKat(i)} data-testid={`kat-${i}-del`}><Trash2 className="h-3 w-3 text-red-600" /></Button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Daireler */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <Label>Daireler ({(form.daireler || []).length})</Label>
                  <Button size="sm" variant="outline" onClick={addDaire} data-testid="add-daire-btn"><Plus className="h-3 w-3 mr-1" />Daire Ekle</Button>
                </div>
                <div className="space-y-1 max-h-60 overflow-y-auto">
                  {(form.daireler || []).map((d, i) => (
                    <div key={i} className="grid grid-cols-12 gap-1 items-center">
                      <Input className="col-span-3" placeholder="Kat Kod" value={d.kat_kod} onChange={e => updateDaire(i, { kat_kod: e.target.value })} data-testid={`daire-${i}-kat`} />
                      <Input className="col-span-3" placeholder="Daire No" value={d.daire_no} onChange={e => updateDaire(i, { daire_no: e.target.value })} data-testid={`daire-${i}-no`} />
                      <Input className="col-span-5" placeholder="Tipi (3+1 vb.)" value={d.daire_tipi || ''} onChange={e => updateDaire(i, { daire_tipi: e.target.value })} data-testid={`daire-${i}-tipi`} />
                      <Button variant="ghost" size="sm" className="col-span-1" onClick={() => removeDaire(i)} data-testid={`daire-${i}-del`}><Trash2 className="h-3 w-3 text-red-600" /></Button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Akslar */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {['dikey', 'yatay'].map(yon => (
                  <div key={yon}>
                    <div className="flex items-center justify-between mb-1">
                      <Label className="capitalize">{yon} Akslar</Label>
                      <Button size="sm" variant="outline" onClick={() => addAks(yon)} data-testid={`add-aks-${yon}`}><Plus className="h-3 w-3" /></Button>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {(form.akslar?.[yon] || []).map((a, i) => (
                        <div key={i} className="flex items-center gap-1">
                          <Input className="w-14 h-7 text-xs" value={a.ad} onChange={e => updAks(yon, i, e.target.value)} data-testid={`aks-${yon}-${i}`} />
                          <Button variant="ghost" size="sm" onClick={() => rmAks(yon, i)}><Trash2 className="h-3 w-3 text-red-600" /></Button>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setOpen(false)} data-testid="blok-cancel">İptal</Button>
              <OnlineOnlyButton onClick={saveBlok} data-testid="blok-save">Kaydet</OnlineOnlyButton>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </Layout>
  );
}
