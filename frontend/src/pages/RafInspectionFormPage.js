import React, { useEffect, useRef, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import Layout from '@/components/Layout';
import axios from 'axios';
import { toast } from 'sonner';
import { ReactSketchCanvas } from 'react-sketch-canvas';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Save, Plus, Trash2, Eraser, Undo2, Redo2, X, ArrowLeft } from 'lucide-react';

const API = `${process.env.REACT_APP_BACKEND_URL}/api/raf-inspections`;
const RISK_META = [
  { lv: 0, label: 'Yeşil', cls: 'bg-green-500 hover:bg-green-600 text-white', bg: 'bg-green-100' },
  { lv: 1, label: 'Turuncu', cls: 'bg-orange-500 hover:bg-orange-600 text-white', bg: 'bg-orange-100' },
  { lv: 2, label: 'Kırmızı', cls: 'bg-red-500 hover:bg-red-600 text-white', bg: 'bg-red-100' },
];

// Teknik özellik alanları (etiket, key, birim)
const TECH_FIELDS_LEFT = [
  { k: 'section', l: 'İlgili Bölüm', u: '' },
  { k: 'rack_class', l: 'Raf Sınıfı', u: '' },
  { k: 'num_levels', l: 'Raf Kat Sayısı', u: 'adet' },
  { k: 'column_height', l: 'Kolon Yüksekliği', u: 'mt' },
  { k: 'traverse_capacity', l: 'Travers Kapasitesi', u: 'kg' },
  { k: 'pallet_depth', l: 'Raf Palet Derinliği', u: 'cm' },
];
const TECH_FIELDS_RIGHT = [
  { k: 'aisle_width', l: 'Koridor Genişliği', u: 'cm' },
  { k: 'main_column_protection_height', l: 'Ana Kolon Koruma Yüks.', u: 'cm' },
  { k: 'traverse_length', l: 'Travers Boyu', u: 'cm' },
];
const TECH_SECTIONS = [
  { k: 'column', l: 'Kolon', xk: 'column_dim_x', yk: 'column_dim_y' },
  { k: 'bracing', l: 'Kuşak', xk: 'bracing_dim_x', yk: 'bracing_dim_y' },
  { k: 'traverse', l: 'Travers', xk: 'traverse_dim_x', yk: 'traverse_dim_y' },
];

const emptyEntry = () => ({
  rack_no: '',
  has_column_deformation: false,
  has_traverse_deflection: false,
  has_traverse_deformation: false,
  has_horizontal_bracing_issue: false,
  has_diagonal_bracing_issue: false,
  has_safety_pin_issue: false,
  risk_level: 0,
  description: 'UYGUN',
});

export default function RafInspectionFormPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const sketchRef = useRef(null);

  const [tab, setTab] = useState('tech');
  const [saving, setSaving] = useState(false);
  const [projeler, setProjeler] = useState([]);
  const [existingSketch, setExistingSketch] = useState(''); // Kaydedilmiş PNG (bg olarak)
  const [form, setForm] = useState({
    firma_adi: '',
    project_adi: '',
    inspector_adi: '',
    inspection_date: new Date().toISOString().slice(0, 10),
    status: 'Taslak',
    technical_specs: {},
    entries: [emptyEntry()],
  });

  const token = localStorage.getItem('token');
  const headers = { Authorization: `Bearer ${token}` };

  // Projeler listesini çek (seçince firma otomatik dolacak)
  useEffect(() => {
    (async () => {
      try {
        const res = await axios.get(`${process.env.REACT_APP_BACKEND_URL}/api/projeler`, { headers });
        setProjeler(res.data || []);
      } catch (_e) { /* sessiz */ }
    })();
    // eslint-disable-next-line
  }, []);

  const handleProjeChange = (projeId) => {
    const p = projeler.find((x) => x.id === projeId);
    setForm((f) => ({
      ...f,
      project_id: projeId,
      project_adi: p?.isim || p?.proje_adi || '',
      // Firma projeyle gelirse otomatik doldur (kullanıcı manuel değiştirmediyse)
      firma_adi: p?.firma_adi || f.firma_adi,
    }));
  };

  // Load existing
  useEffect(() => {
    if (!id || id === 'yeni') return;
    (async () => {
      try {
        const res = await axios.get(`${API}/${id}`, { headers });
        setForm({ ...res.data, entries: res.data.entries?.length ? res.data.entries : [emptyEntry()] });
        const sk = res.data.technical_specs?.layout_sketch_data;
        if (sk && typeof sk === 'string' && sk.startsWith('data:image/')) {
          setExistingSketch(sk);
        }
      } catch (e) {
        toast.error('Kayıt yüklenemedi');
      }
    })();
    // eslint-disable-next-line
  }, [id]);

  const setTech = (k, v) => setForm((f) => ({ ...f, technical_specs: { ...f.technical_specs, [k]: v } }));

  // Entry ops
  const updateEntry = (idx, patch) => {
    setForm((f) => {
      const entries = [...f.entries];
      entries[idx] = { ...entries[idx], ...patch };
      // Auto-escalate risk based on defects
      const defects = ['has_column_deformation', 'has_traverse_deflection', 'has_traverse_deformation', 'has_horizontal_bracing_issue', 'has_diagonal_bracing_issue', 'has_safety_pin_issue']
        .filter((kk) => entries[idx][kk]).length;
      if (!('risk_level' in patch) && !('description' in patch)) {
        if (defects >= 2) entries[idx].risk_level = 2;
        else if (defects === 1) entries[idx].risk_level = 1;
        else entries[idx].risk_level = 0;
        entries[idx].description = defects === 0 ? 'UYGUN' : `${defects} kriterde kusur tespit edildi`;
      }
      return { ...f, entries };
    });
  };
  const addRow = () => setForm((f) => ({ ...f, entries: [...f.entries, emptyEntry()] }));
  const removeRow = (idx) => setForm((f) => ({ ...f, entries: f.entries.filter((_, i) => i !== idx) }));

  const captureSketch = async () => {
    if (!sketchRef.current) return existingSketch || null;
    try {
      let paths = [];
      try { paths = await sketchRef.current.exportPaths(); } catch (_e) { /* ignore */ }
      const hasNewStrokes = Array.isArray(paths) && paths.length > 0;

      // Hiç yeni çizim yok → mevcut krokiyi koru
      if (!hasNewStrokes) return existingSketch || null;

      // Yeni çizim var → export
      const newData = await sketchRef.current.exportImage('png');
      if (!newData) return existingSketch || null;

      // Mevcut kroki yoksa doğrudan dönebiliriz
      if (!existingSketch) return newData;

      // Mevcut + yeni → off-screen canvas'ta birleştir
      try {
        const merged = await new Promise((resolve, reject) => {
          const bg = new Image();
          bg.crossOrigin = 'anonymous';
          bg.onload = () => {
            const fg = new Image();
            fg.onload = () => {
              const w = Math.max(bg.naturalWidth, fg.naturalWidth) || 1000;
              const h = Math.max(bg.naturalHeight, fg.naturalHeight) || 460;
              const c = document.createElement('canvas');
              c.width = w;
              c.height = h;
              const ctx = c.getContext('2d');
              ctx.fillStyle = '#ffffff';
              ctx.fillRect(0, 0, w, h);
              ctx.drawImage(bg, 0, 0, w, h);
              ctx.drawImage(fg, 0, 0, w, h);
              resolve(c.toDataURL('image/png'));
            };
            fg.onerror = reject;
            fg.src = newData;
          };
          bg.onerror = reject;
          bg.src = existingSketch;
        });
        return merged;
      } catch (_mergeErr) {
        // Birleştirme başarısızsa yeni çizimi tek başına döndür
        return newData;
      }
    } catch (_e) {
      return existingSketch || null;
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const sketch = await captureSketch();
      const payload = { ...form, technical_specs: { ...form.technical_specs, layout_sketch_data: sketch } };
      // numeric coercions
      ['num_levels'].forEach((k) => { if (payload.technical_specs[k] !== undefined && payload.technical_specs[k] !== '') payload.technical_specs[k] = Number(payload.technical_specs[k]); });
      ['column_height', 'traverse_capacity', 'pallet_depth', 'aisle_width', 'main_column_protection_height', 'traverse_length', 'traverse_width', 'traverse_depth', 'column_dim_x', 'column_dim_y', 'bracing_dim_x', 'bracing_dim_y', 'traverse_dim_x', 'traverse_dim_y']
        .forEach((k) => { if (payload.technical_specs[k] !== undefined && payload.technical_specs[k] !== '') payload.technical_specs[k] = Number(payload.technical_specs[k]); });

      if (id && id !== 'yeni') {
        await axios.put(`${API}/${id}`, payload, { headers });
        toast.success('Kaydedildi');
      } else {
        const res = await axios.post(API, payload, { headers });
        toast.success('Oluşturuldu');
        navigate(`/raf-kontrol/${res.data.id}`);
      }
    } catch (e) {
      toast.error(e.response?.data?.detail || 'Kaydedilemedi');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Layout>
      <div className="max-w-7xl mx-auto p-4 space-y-4">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" onClick={() => navigate('/raf-kontrol')}><ArrowLeft className="h-4 w-4 mr-1" /> Geri</Button>
          <h1 className="text-xl font-bold flex-1">Endüstriyel Raf Periyodik Kontrol — {id && id !== 'yeni' ? 'Düzenle' : 'Yeni'}</h1>
          <Button onClick={handleSave} disabled={saving} className="gap-2" data-testid="save-raf-btn">
            <Save className="h-4 w-4" /> {saving ? 'Kaydediliyor…' : 'Kaydet'}
          </Button>
        </div>

        {/* Header meta */}
        <Card>
          <CardContent className="pt-4 grid grid-cols-1 md:grid-cols-4 gap-3">
            <div>
              <Label>Proje *</Label>
              <Select value={form.project_id || ''} onValueChange={handleProjeChange}>
                <SelectTrigger data-testid="raf-proje-select">
                  <SelectValue placeholder={projeler.length ? 'Proje seç...' : 'Proje yok'} />
                </SelectTrigger>
                <SelectContent>
                  {projeler.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {(p.isim || p.proje_adi)}{p.firma_adi ? ` — ${p.firma_adi}` : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Firma</Label>
              <Input
                value={form.firma_adi || ''}
                onChange={(e) => setForm({ ...form, firma_adi: e.target.value })}
                placeholder={form.project_id ? 'Projeden otomatik' : 'Elle girin'}
                data-testid="raf-firma"
              />
            </div>
            <div><Label>Kontrolör</Label><Input value={form.inspector_adi || ''} onChange={(e) => setForm({ ...form, inspector_adi: e.target.value })} data-testid="raf-kontrolor" /></div>
            <div><Label>Tarih</Label><Input type="date" value={form.inspection_date || ''} onChange={(e) => setForm({ ...form, inspection_date: e.target.value })} data-testid="raf-tarih" /></div>
          </CardContent>
        </Card>

        <Tabs value={tab} onValueChange={setTab}>
          <TabsList>
            <TabsTrigger value="tech" data-testid="tab-tech">Teknik Özellikler & Yerleşim Şeması</TabsTrigger>
            <TabsTrigger value="checklist" data-testid="tab-checklist">Periyodik Kontrol Listesi</TabsTrigger>
          </TabsList>

          {/* ─── Teknik Özellikler + Kroki ─── */}
          <TabsContent value="tech" className="space-y-4">
            <Card>
              <CardHeader><CardTitle className="text-base">Teknik Özellikler</CardTitle></CardHeader>
              <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-3">
                <div className="space-y-3">
                  {TECH_FIELDS_LEFT.map((f) => (
                    <div key={f.k} className="grid grid-cols-[180px_1fr_60px] items-center gap-2">
                      <Label className="text-sm text-gray-700">{f.l}</Label>
                      <Input value={form.technical_specs?.[f.k] ?? ''} onChange={(e) => setTech(f.k, e.target.value)} data-testid={`tech-${f.k}`} />
                      <span className="text-xs text-gray-500">{f.u}</span>
                    </div>
                  ))}
                </div>
                <div className="space-y-3">
                  {TECH_FIELDS_RIGHT.map((f) => (
                    <div key={f.k} className="grid grid-cols-[180px_1fr_60px] items-center gap-2">
                      <Label className="text-sm text-gray-700">{f.l}</Label>
                      <Input value={form.technical_specs?.[f.k] ?? ''} onChange={(e) => setTech(f.k, e.target.value)} data-testid={`tech-${f.k}`} />
                      <span className="text-xs text-gray-500">{f.u}</span>
                    </div>
                  ))}

                  <div className="border rounded p-3 mt-2">
                    <div className="grid grid-cols-[80px_1fr_1fr] gap-2 text-xs text-gray-500 mb-1">
                      <div></div>
                      <div className="text-center">Genişlik (cm)</div>
                      <div className="text-center">Derinlik (cm)</div>
                    </div>
                    {TECH_SECTIONS.map((s) => (
                      <div key={s.k} className="grid grid-cols-[80px_1fr_1fr] items-center gap-2 py-1">
                        <Label className="text-sm">{s.l}</Label>
                        <Input placeholder="/" value={form.technical_specs?.[s.xk] ?? ''} onChange={(e) => setTech(s.xk, e.target.value)} data-testid={`tech-${s.xk}`} />
                        <Input placeholder="/" value={form.technical_specs?.[s.yk] ?? ''} onChange={(e) => setTech(s.yk, e.target.value)} data-testid={`tech-${s.yk}`} />
                      </div>
                    ))}
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle className="text-base">Yerleşim Şeması (Kroki)</CardTitle>
                <div className="flex gap-1">
                  <Button variant="outline" size="sm" onClick={() => sketchRef.current?.undo()}><Undo2 className="h-4 w-4" /></Button>
                  <Button variant="outline" size="sm" onClick={() => sketchRef.current?.redo()}><Redo2 className="h-4 w-4" /></Button>
                  <Button variant="outline" size="sm" onClick={() => sketchRef.current?.eraseMode(true)}><Eraser className="h-4 w-4" /></Button>
                  <Button variant="outline" size="sm" onClick={() => sketchRef.current?.eraseMode(false)}>Çiz</Button>
                  <Button variant="outline" size="sm" onClick={() => sketchRef.current?.clearCanvas()}><X className="h-4 w-4" /></Button>
                </div>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-1 lg:grid-cols-[1fr_240px] gap-3">
                  <div className="border-2 border-gray-300 rounded relative overflow-hidden" style={{ height: 460 }} data-testid="raf-canvas-wrap">
                    {existingSketch && (
                      <img
                        src={existingSketch}
                        alt="Kaydedilmiş kroki"
                        className="absolute inset-0 w-full h-full object-contain pointer-events-none z-0"
                      />
                    )}
                    <div className="absolute inset-0 z-10">
                      <ReactSketchCanvas
                        ref={sketchRef}
                        strokeWidth={3}
                        strokeColor="#ef4444"
                        canvasColor="transparent"
                        width="100%"
                        height="100%"
                        allowOnlyPointerType="all"
                      />
                    </div>
                    {existingSketch && (
                      <button
                        type="button"
                        onClick={() => { setExistingSketch(''); sketchRef.current?.clearCanvas(); }}
                        className="absolute top-2 right-2 z-20 bg-white/90 border rounded px-2 py-1 text-xs hover:bg-white shadow"
                        data-testid="clear-saved-sketch-btn"
                      >
                        Kaydedilmiş krokiyi temizle
                      </button>
                    )}
                  </div>

                  {/* Lejant (Kusur İşaretleri) */}
                  <div className="border rounded p-3 bg-gray-50">
                    <div className="font-semibold text-sm mb-2 text-center">KUSUR İŞARETLERİ</div>
                    <ul className="space-y-2 text-xs">
                      <li className="flex items-center gap-2"><span className="text-red-600 font-bold text-lg">✗</span> Kolon Deformasyon</li>
                      <li className="flex items-center gap-2"><span className="text-blue-600 font-bold text-lg">✗</span> Kuşak Deformasyon</li>
                      <li className="flex items-center gap-2"><span className="text-red-600 text-lg">↗</span> Eğim Yönü ve Miktarı</li>
                      <li className="flex items-center gap-2"><span className="text-red-600 font-mono">— —</span> Kolon Koruma Yoktur</li>
                    </ul>
                    <div className="mt-3 border-t pt-2 text-[11px] text-gray-500">
                      Kalemle veya parmakla çizin. Üst araç çubuğundan geri al, sil, temizle yapabilirsiniz.
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          {/* ─── Kontrol Listesi ─── */}
          <TabsContent value="checklist">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle className="text-base">Kontrol Satırları — İpucu: Kutuyu <b>işaretli</b> bırakmak <b>UYGUN</b> anlamına gelir. Kusur varsa işareti kaldırın.</CardTitle>
                <Button size="sm" onClick={addRow} className="gap-1" data-testid="add-row-btn"><Plus className="h-4 w-4" /> Satır Ekle</Button>
              </CardHeader>
              <CardContent>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-gray-100">
                        <th className="border p-1">BÖLÜM</th>
                        <th className="border p-1">Raf No</th>
                        {['KOLON\nDEFORM.', 'TRAVERS\nSEHİM', 'TRAVERS\nDEFORM.', 'YATAY\nKUŞAK', 'ÇAPRAZ\nKUŞAK', 'GÜV.\nPİMİ'].map((h) => (
                          <th key={h} className="border p-1 whitespace-pre text-[10px]">{h}</th>
                        ))}
                        <th className="border p-1 bg-gradient-to-r from-red-200 via-orange-200 to-green-200">Risk</th>
                        <th className="border p-1 min-w-[180px]">AÇIKLAMA</th>
                        <th className="border p-1 w-10"></th>
                      </tr>
                    </thead>
                    <tbody>
                      {form.entries.map((e, idx) => {
                        const keys = ['has_column_deformation', 'has_traverse_deflection', 'has_traverse_deformation', 'has_horizontal_bracing_issue', 'has_diagonal_bracing_issue', 'has_safety_pin_issue'];
                        const risk = RISK_META[e.risk_level] || RISK_META[0];
                        return (
                          <tr key={idx} className="border-b">
                            <td className="border p-1 text-gray-500 text-[11px]">{form.technical_specs?.section || '-'}</td>
                            <td className="border p-1">
                              <Input className="h-7 text-xs" value={e.rack_no} onChange={(ev) => updateEntry(idx, { rack_no: ev.target.value })} data-testid={`row-rackno-${idx}`} />
                            </td>
                            {keys.map((k) => (
                              <td key={k} className="border p-1 text-center">
                                <Checkbox
                                  checked={!e[k]} /* checked = UYGUN (no defect) */
                                  onCheckedChange={(v) => updateEntry(idx, { [k]: !v })}
                                  data-testid={`row-${idx}-${k}`}
                                />
                              </td>
                            ))}
                            <td className={`border p-1 ${risk.bg}`}>
                              <div className="flex gap-1 justify-center">
                                {RISK_META.map((r) => (
                                  <button
                                    key={r.lv}
                                    onClick={() => updateEntry(idx, { risk_level: r.lv })}
                                    title={r.label}
                                    data-testid={`row-${idx}-risk-${r.lv}`}
                                    className={`w-5 h-5 rounded ${r.cls} ${e.risk_level === r.lv ? 'ring-2 ring-black' : 'opacity-50'}`}
                                  />
                                ))}
                              </div>
                            </td>
                            <td className="border p-1">
                              <Textarea rows={1} className="min-h-[28px] text-xs resize-none" value={e.description || ''} onChange={(ev) => updateEntry(idx, { description: ev.target.value })} />
                            </td>
                            <td className="border p-1 text-center">
                              <Button size="icon" variant="ghost" onClick={() => removeRow(idx)} data-testid={`row-del-${idx}`}><Trash2 className="h-4 w-4 text-red-500" /></Button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </div>
    </Layout>
  );
}
