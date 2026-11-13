import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import Layout from '@/components/Layout';
import axios from 'axios';
import { toast } from 'sonner';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Save, Plus, Trash2, ArrowLeft, Wrench } from 'lucide-react';

const API = `${process.env.REACT_APP_BACKEND_URL}/api/mekanik-tesisat`;
const PROJE_API = `${process.env.REACT_APP_BACKEND_URL}/api/projeler`;

const SEVERITIES = ['Düşük', 'Orta', 'Yüksek'];
const RESULT_LABELS = { U: 'Uygun', UD: 'Uygun Değil', NA: 'Uygulanamaz' };

export default function MekanikTesisatFormPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const token = localStorage.getItem('token');
  const headers = { Authorization: `Bearer ${token}` };

  const [saving, setSaving] = useState(false);
  const [sections, setSections] = useState([]);
  const [projeler, setProjeler] = useState([]);
  const [form, setForm] = useState({
    project_adi: '', blok_adi: '', daire_no: '',
    inspector_adi: '', firma_adi: '',
    inspection_date: new Date().toISOString().slice(0, 10),
    status: 'Taslak',
    notes: '',
    items: [],
    defects: [],
  });

  // Load defaults + record (if editing) + projects
  useEffect(() => {
    (async () => {
      try {
        const [defRes, projRes] = await Promise.all([
          axios.get(`${API}/checklist/defaults`, { headers }),
          axios.get(PROJE_API, { headers }).catch(() => ({ data: [] })),
        ]);
        setSections(defRes.data?.sections || []);
        setProjeler(projRes.data || []);
        if (id) {
          const res = await axios.get(`${API}/${id}`, { headers });
          setForm({
            project_adi: res.data.project_adi || '',
            blok_adi: res.data.blok_adi || '',
            daire_no: res.data.daire_no || '',
            inspector_adi: res.data.inspector_adi || '',
            firma_adi: res.data.firma_adi || '',
            inspection_date: res.data.inspection_date || new Date().toISOString().slice(0, 10),
            status: res.data.status || 'Taslak',
            notes: res.data.notes || '',
            items: res.data.items && res.data.items.length ? res.data.items : (defRes.data?.items || []),
            defects: res.data.defects || [],
          });
        } else {
          setForm((p) => ({ ...p, items: defRes.data?.items || [] }));
        }
      } catch (e) {
        toast.error(e.response?.data?.detail || 'Varsayılan kontrol listesi alınamadı');
      }
    })();
    /* eslint-disable-next-line */
  }, [id]);

  const updateItem = (idx, patch) => {
    setForm((p) => ({ ...p, items: p.items.map((it, i) => i === idx ? { ...it, ...patch } : it) }));
  };

  const addDefect = () => {
    setForm((p) => ({
      ...p,
      defects: [...p.defects, { section: sections[0]?.key || null, description: '', severity: 'Orta' }],
    }));
  };
  const updateDefect = (idx, patch) => {
    setForm((p) => ({ ...p, defects: p.defects.map((d, i) => i === idx ? { ...d, ...patch } : d) }));
  };
  const removeDefect = (idx) => {
    setForm((p) => ({ ...p, defects: p.defects.filter((_, i) => i !== idx) }));
  };

  const save = async (nextStatus = null) => {
    if (!form.project_adi || !form.blok_adi || !form.daire_no) {
      toast.error('Proje, Blok ve Daire alanları zorunludur.');
      return;
    }
    setSaving(true);
    const body = { ...form };
    if (nextStatus) body.status = nextStatus;
    try {
      if (id) {
        await axios.put(`${API}/${id}`, body, { headers });
        toast.success('Kayıt güncellendi');
      } else {
        const res = await axios.post(API, body, { headers });
        toast.success('Kayıt oluşturuldu');
        navigate(`/mekanik-tesisat/${res.data.id}`);
      }
    } catch (e) {
      toast.error(e.response?.data?.detail || 'Kayıt kaydedilemedi');
    } finally { setSaving(false); }
  };

  // Group items by section
  const itemsBySection = (sections || []).map((s) => ({
    ...s,
    items: form.items
      .map((it, idx) => ({ it, idx }))
      .filter((x) => x.it.section === s.key),
  }));

  return (
    <Layout>
      <div className="max-w-6xl mx-auto p-4 space-y-4" data-testid="mekanik-tesisat-form">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={() => navigate('/mekanik-tesisat')}>
              <ArrowLeft className="h-4 w-4 mr-1" /> Geri
            </Button>
            <h1 className="text-xl sm:text-2xl font-bold text-gray-900 flex items-center gap-2">
              <Wrench className="h-5 w-5 text-cyan-700" /> {id ? 'Mekanik Tesisat Kontrolü' : 'Yeni Mekanik Tesisat Kontrolü'}
            </h1>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => save('Taslak')} disabled={saving} data-testid="save-draft-btn">
              <Save className="h-4 w-4 mr-1" /> Taslak Kaydet
            </Button>
            <Button className="bg-cyan-700 hover:bg-cyan-800" onClick={() => save('Tamamlandı')} disabled={saving} data-testid="save-complete-btn">
              <Save className="h-4 w-4 mr-1" /> Tamamla ve Kaydet
            </Button>
          </div>
        </div>

        {/* Üst Bilgiler */}
        <Card>
          <CardHeader><CardTitle className="text-base">Genel Bilgiler</CardTitle></CardHeader>
          <CardContent className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div>
              <Label>Proje *</Label>
              {projeler.length > 0 ? (
                <Select value={form.project_adi || undefined} onValueChange={(v) => setForm({ ...form, project_adi: v })}>
                  <SelectTrigger data-testid="mek-project-select"><SelectValue placeholder="Proje seçin" /></SelectTrigger>
                  <SelectContent>
                    {projeler.map((p) => (
                      <SelectItem key={p.id || p._id || p.proje_adi} value={p.proje_adi}>{p.proje_adi}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <Input value={form.project_adi} onChange={(e) => setForm({ ...form, project_adi: e.target.value })} data-testid="mek-project-input" />
              )}
            </div>
            <div>
              <Label>Blok *</Label>
              <Input value={form.blok_adi} onChange={(e) => setForm({ ...form, blok_adi: e.target.value })} data-testid="mek-blok-input" placeholder="örn. A1" />
            </div>
            <div>
              <Label>Daire No *</Label>
              <Input value={form.daire_no} onChange={(e) => setForm({ ...form, daire_no: e.target.value })} data-testid="mek-daire-input" placeholder="örn. 24" />
            </div>
            <div>
              <Label>Kontrolör</Label>
              <Input value={form.inspector_adi} onChange={(e) => setForm({ ...form, inspector_adi: e.target.value })} data-testid="mek-kontrolor-input" />
            </div>
            <div>
              <Label>Firma</Label>
              <Input value={form.firma_adi} onChange={(e) => setForm({ ...form, firma_adi: e.target.value })} data-testid="mek-firma-input" placeholder="(admin dışında firma otomatik atanır)" />
            </div>
            <div>
              <Label>Kontrol Tarihi</Label>
              <Input type="date" value={form.inspection_date} onChange={(e) => setForm({ ...form, inspection_date: e.target.value })} data-testid="mek-date-input" />
            </div>
          </CardContent>
        </Card>

        {/* Bölümler ve checklist tabloları */}
        {itemsBySection.map((sec) => (
          <Card key={sec.key} data-testid={`mek-section-${sec.key}`}>
            <CardHeader>
              <CardTitle className="text-base flex items-center justify-between">
                <span>{sec.label}</span>
                <span className="text-xs font-normal text-gray-500">{sec.items.length} madde</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 border-y text-xs">
                  <tr>
                    <th className="text-left px-3 py-2 w-16">Kod</th>
                    <th className="text-left px-3 py-2">Kontrol Maddesi</th>
                    <th className="text-center px-3 py-2 w-32">Sonuç</th>
                    <th className="text-left px-3 py-2 w-56">Açıklama</th>
                  </tr>
                </thead>
                <tbody>
                  {sec.items.map(({ it, idx }) => (
                    <tr key={it.code} className="border-b align-top" data-testid={`mek-item-${it.code}`}>
                      <td className="px-3 py-2 font-mono text-xs">{it.code}</td>
                      <td className="px-3 py-2">{it.label}</td>
                      <td className="px-3 py-2 text-center">
                        <div className="flex gap-1 justify-center">
                          {['U', 'UD', 'NA'].map((r) => (
                            <button
                              key={r}
                              type="button"
                              onClick={() => updateItem(idx, { result: r })}
                              className={`px-2 py-0.5 rounded text-[11px] border ${
                                it.result === r
                                  ? r === 'U' ? 'bg-green-600 text-white border-green-700'
                                  : r === 'UD' ? 'bg-red-600 text-white border-red-700'
                                  : 'bg-gray-500 text-white border-gray-600'
                                  : 'bg-white text-gray-700 border-gray-300'
                              }`}
                              data-testid={`mek-item-${it.code}-${r}`}
                              title={RESULT_LABELS[r]}
                            >
                              {r}
                            </button>
                          ))}
                        </div>
                      </td>
                      <td className="px-3 py-2">
                        <Input
                          className="h-8 text-xs"
                          value={it.aciklama || ''}
                          onChange={(e) => updateItem(idx, { aciklama: e.target.value })}
                          placeholder="(opsiyonel not)"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
        ))}

        {/* Serbest eksik/kusur listesi */}
        <Card data-testid="mek-defects-card">
          <CardHeader>
            <CardTitle className="text-base flex items-center justify-between">
              <span>Tespit Edilen Eksik / Kusurlar</span>
              <Button size="sm" variant="outline" onClick={addDefect} data-testid="mek-add-defect">
                <Plus className="h-4 w-4 mr-1" /> Eksik Ekle
              </Button>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {form.defects.length === 0 ? (
              <p className="text-sm text-gray-500 py-3 text-center">Serbest formda eksik kaydı yok.</p>
            ) : form.defects.map((d, idx) => (
              <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-start border rounded p-2 bg-gray-50" data-testid={`mek-defect-${idx}`}>
                <div className="sm:col-span-3">
                  <Label className="text-xs">Bölüm</Label>
                  <Select value={d.section || undefined} onValueChange={(v) => updateDefect(idx, { section: v })}>
                    <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Bölüm" /></SelectTrigger>
                    <SelectContent>
                      {sections.map((s) => (<SelectItem key={s.key} value={s.key}>{s.label}</SelectItem>))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="sm:col-span-2">
                  <Label className="text-xs">Önem</Label>
                  <Select value={d.severity} onValueChange={(v) => updateDefect(idx, { severity: v })}>
                    <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {SEVERITIES.map((s) => (<SelectItem key={s} value={s}>{s}</SelectItem>))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="sm:col-span-6">
                  <Label className="text-xs">Açıklama</Label>
                  <Textarea
                    rows={2}
                    className="text-xs"
                    value={d.description}
                    onChange={(e) => updateDefect(idx, { description: e.target.value })}
                    data-testid={`mek-defect-${idx}-desc`}
                    placeholder="örn. Kazan dairesi havalandırma menfezi tıkalı"
                  />
                </div>
                <div className="sm:col-span-1 flex sm:justify-center sm:items-end">
                  <Button size="icon" variant="ghost" onClick={() => removeDefect(idx)} data-testid={`mek-defect-${idx}-del`}>
                    <Trash2 className="h-4 w-4 text-red-500" />
                  </Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>

        {/* Notlar */}
        <Card>
          <CardHeader><CardTitle className="text-base">Genel Notlar</CardTitle></CardHeader>
          <CardContent>
            <Textarea
              rows={3}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              data-testid="mek-notes"
              placeholder="İsteğe bağlı genel değerlendirme / takip notu…"
            />
          </CardContent>
        </Card>
      </div>
    </Layout>
  );
}
