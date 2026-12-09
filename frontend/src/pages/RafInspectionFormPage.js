import React, { useEffect, useRef, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import Layout from '@/components/Layout';
import axios from 'axios';
import { toast } from 'sonner';
import RafSketchCanvas from '@/components/RafSketchCanvas';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Save, Plus, Trash2, ArrowLeft, ChevronRight } from 'lucide-react';
import AltSayfa from '@/components/mobil/AltSayfa';
import FormEylemCubugu from '@/components/mobil/FormEylemCubugu';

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
  const [acikSatir, setAcikSatir] = useState(null); // mobil: düzenlenen kontrol satırı
  const [projeler, setProjeler] = useState([]);
  const [existingSketch, setExistingSketch] = useState(''); // Kaydedilmiş PNG (bg olarak)
  const [form, setForm] = useState({
    firma_adi: '',
    project_adi: '',
    inspector_adi: '',
    inspection_date: new Date().toISOString().slice(0, 10),
    status: 'Uygun',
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
  const addRowMobil = () => { setAcikSatir(form.entries.length); addRow(); };
  const removeRow = (idx) => setForm((f) => ({ ...f, entries: f.entries.filter((_, i) => i !== idx) }));

  const captureSketch = async () => {
    if (!sketchRef.current) return existingSketch || null;
    try {
      const objs = (await sketchRef.current.exportPaths?.()) || [];
      const hasContent = Array.isArray(objs) && objs.length > 0;
      // Hiç yeni/mevcut içerik yoksa null
      if (!hasContent && !existingSketch) return null;
      // Fabric canvas backgroundImage'ı export'a dahil ediyor; direkt kullan
      const data = await sketchRef.current.exportImage();
      return data || existingSketch || null;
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
        navigate('/raf-kontrol');
      } else {
        await axios.post(API, payload, { headers });
        toast.success('Oluşturuldu');
        navigate('/raf-kontrol');
      }
    } catch (e) {
      toast.error(e.response?.data?.detail || 'Kaydedilemedi');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Layout>
      <div className="max-w-7xl mx-auto p-4 space-y-4 max-md:px-0 max-md:pt-0">
        <div className="flex items-center gap-3 max-md:gap-1">
          <Button variant="ghost" size="sm" onClick={() => navigate('/raf-kontrol')} className="max-md:shrink-0 max-md:px-2"><ArrowLeft className="h-4 w-4 mr-1" /> Geri</Button>
          <h1 className="text-xl font-bold flex-1 max-md:text-lg max-md:leading-tight">Endüstriyel Raf Periyodik Kontrol — {id && id !== 'yeni' ? 'Düzenle' : 'Yeni'}</h1>
          <Button onClick={handleSave} disabled={saving} className="gap-2 max-md:hidden" data-testid="save-raf-btn">
            <Save className="h-4 w-4" /> {saving ? 'Kaydediliyor…' : 'Kaydet'}
          </Button>
        </div>

        {/* Header meta */}
        <Card>
          <CardContent className="pt-4 grid grid-cols-1 md:grid-cols-5 gap-3">
            <div>
              <Label htmlFor="raf-proje">Proje *</Label>
              <Select value={form.project_id || ''} onValueChange={handleProjeChange}>
                <SelectTrigger id="raf-proje" data-testid="raf-proje-select">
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
              <Label htmlFor="raf-firma-2">Firma</Label>
              <Input id="raf-firma-2"
                value={form.firma_adi || ''}
                onChange={(e) => setForm({ ...form, firma_adi: e.target.value })}
                placeholder={form.project_id ? 'Projeden otomatik' : 'Elle girin'}
                data-testid="raf-firma"
              />
            </div>
            <div><Label htmlFor="raf-kontrolor-2">Kontrolör</Label><Input id="raf-kontrolor-2" value={form.inspector_adi || ''} onChange={(e) => setForm({ ...form, inspector_adi: e.target.value })} data-testid="raf-kontrolor" /></div>
            <div><Label htmlFor="raf-tarih-2">Tarih</Label><Input id="raf-tarih-2" type="date" value={form.inspection_date || ''} onChange={(e) => setForm({ ...form, inspection_date: e.target.value })} data-testid="raf-tarih" /></div>
            <div>
              <Label htmlFor="raf-durum">Durum</Label>
              <Select value={form.status || 'Uygun'} onValueChange={(v) => setForm({ ...form, status: v })}>
                <SelectTrigger id="raf-durum" data-testid="raf-durum-select">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Uygun">Uygun</SelectItem>
                  <SelectItem value="Uygun Değil">Uygun Değil</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </CardContent>
        </Card>

        <Tabs value={tab} onValueChange={setTab}>
          <TabsList className="max-md:grid max-md:w-full max-md:grid-cols-2">
            <TabsTrigger value="tech" data-testid="tab-tech"><span className="max-md:hidden">Teknik Özellikler & Yerleşim Şeması</span><span className="md:hidden">Teknik & Kroki</span></TabsTrigger>
            <TabsTrigger value="checklist" data-testid="tab-checklist"><span className="max-md:hidden">Periyodik Kontrol Listesi</span><span className="md:hidden">Kontrol Listesi</span></TabsTrigger>
          </TabsList>

          {/* ─── Teknik Özellikler + Kroki ─── */}
          <TabsContent value="tech" forceMount className="space-y-4 data-[state=inactive]:hidden">
            <Card>
              <CardHeader><CardTitle className="text-base">Teknik Özellikler</CardTitle></CardHeader>
              <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-3">
                <div className="space-y-3">
                  {TECH_FIELDS_LEFT.map((f) => (
                    <div key={f.k} className="grid grid-cols-[180px_1fr_60px] items-center gap-2 max-md:grid-cols-[minmax(0,1fr)_6.5rem_2.5rem]">
                      <Label htmlFor={`tech-${f.k}`} className="text-sm text-gray-700">{f.l}</Label>
                      <Input id={`tech-${f.k}`} value={form.technical_specs?.[f.k] ?? ''} onChange={(e) => setTech(f.k, e.target.value)} data-testid={`tech-${f.k}`} />
                      <span className="text-xs text-gray-500">{f.u}</span>
                    </div>
                  ))}
                </div>
                <div className="space-y-3">
                  {TECH_FIELDS_RIGHT.map((f) => (
                    <div key={f.k} className="grid grid-cols-[180px_1fr_60px] items-center gap-2 max-md:grid-cols-[minmax(0,1fr)_6.5rem_2.5rem]">
                      <Label htmlFor={`tech-${f.k}`} className="text-sm text-gray-700">{f.l}</Label>
                      <Input id={`tech-${f.k}`} value={form.technical_specs?.[f.k] ?? ''} onChange={(e) => setTech(f.k, e.target.value)} data-testid={`tech-${f.k}`} />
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
                        <Input placeholder="/" aria-label={`${s.l} genişlik (cm)`} value={form.technical_specs?.[s.xk] ?? ''} onChange={(e) => setTech(s.xk, e.target.value)} data-testid={`tech-${s.xk}`} />
                        <Input placeholder="/" aria-label={`${s.l} derinlik (cm)`} value={form.technical_specs?.[s.yk] ?? ''} onChange={(e) => setTech(s.yk, e.target.value)} data-testid={`tech-${s.yk}`} />
                      </div>
                    ))}
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Yerleşim Şeması (Kroki)</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-1 lg:grid-cols-[1fr_240px] gap-3 [&>*]:min-w-0">
                  <RafSketchCanvas
                    ref={sketchRef}
                    width={960}
                    height={460}
                    backgroundImage={existingSketch}
                  />

                  {/* Lejant (Kusur İşaretleri) */}
                  <div className="border rounded p-3 bg-gray-50">
                    <div className="font-semibold text-sm mb-2 text-center">KUSUR İŞARETLERİ</div>
                    <ul className="space-y-2 text-xs">
                      <li className="flex items-center gap-2"><span className="text-red-600 font-bold text-lg">✗</span> Kolon Deformasyon</li>
                      <li className="flex items-center gap-2"><span className="text-blue-600 font-bold text-lg">✗</span> Kuşak Deformasyon</li>
                      <li className="flex items-center gap-2"><span className="text-red-600 text-lg">↗</span> Eğim Yönü ve Miktarı</li>
                      <li className="flex items-center gap-2"><span className="text-red-600 font-mono">— —</span> Kolon Koruma Yoktur</li>
                    </ul>
                    <div className="mt-3 border-t pt-2 text-[11px] text-gray-500 space-y-1">
                      <div>• <b>Kalem</b>: Serbest çizim</div>
                      <div>• <b>Çizgi/Dikdörtgen/Çember</b>: Fare ile sürükleyin</div>
                      <div>• <b>T</b>: Metin ekle (çift tıkla düzenle)</div>
                      <div>• <b>İmleç</b>: Seç, taşı, boyutlandır</div>
                      <div>• <kbd>Delete</kbd>: Seçili nesneyi sil</div>
                    </div>
                    {existingSketch && (
                      <button
                        type="button"
                        onClick={() => { setExistingSketch(''); sketchRef.current?.clearCanvas(); }}
                        className="w-full mt-3 bg-white border rounded px-2 py-1 text-xs hover:bg-gray-100 shadow-sm"
                        data-testid="clear-saved-sketch-btn"
                      >
                        Kaydedilmiş krokiyi temizle
                      </button>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          {/* ─── Kontrol Listesi ─── */}
          <TabsContent value="checklist" forceMount className="data-[state=inactive]:hidden">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between max-md:flex-col max-md:items-stretch max-md:gap-2 max-md:px-3">
                <CardTitle className="text-base">Kontrol Satırları<span className="max-md:hidden"> — İpucu: Kutuyu <b>işaretli</b> bırakmak <b>UYGUN</b> anlamına gelir. Kusur varsa işareti kaldırın.</span></CardTitle>
                <Button size="sm" onClick={addRow} className="gap-1 max-md:hidden" data-testid="add-row-btn"><Plus className="h-4 w-4" /> Satır Ekle</Button>
                <Button size="sm" onClick={addRowMobil} className="gap-1 md:hidden" data-testid="add-row-btn-mobil"><Plus className="h-4 w-4" /> Raf ekle</Button>
              </CardHeader>
              <CardContent className="max-md:px-3">
                {/* Mobil: raf kartları */}
                <ul className="space-y-2 md:hidden" data-testid="raf-satir-kartlari">
                  {form.entries.map((e, idx) => {
                    const risk = RISK_META[e.risk_level] || RISK_META[0];
                    return (
                      <li key={idx}>
                        <button type="button" onClick={() => setAcikSatir(idx)} data-testid={`raf-satir-${idx}`}
                          className="flex w-full min-h-dokunma items-center gap-3 rounded-xl border bg-white p-3 text-left active:bg-gray-50">
                          <span className={`h-8 w-2 shrink-0 rounded-full ${risk.cls.split(' ')[0]}`} aria-hidden="true" />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-govde font-semibold">Raf {e.rack_no || `#${idx + 1}`}</span>
                            <span className="block truncate text-ikincil text-gray-600">{e.description || '—'}</span>
                          </span>
                          <span className={`shrink-0 rounded-full px-2.5 py-1 text-ikincil font-bold ${risk.bg}`}>{risk.label}</span>
                          <ChevronRight className="h-4 w-4 shrink-0 text-gray-400" aria-hidden="true" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
                <div className="overflow-x-auto max-md:hidden">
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
                                    aria-label={`Risk: ${r.label}`}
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
                              <Button size="icon" variant="ghost" aria-label="Satırı sil" onClick={() => removeRow(idx)} data-testid={`row-del-${idx}`}><Trash2 className="h-4 w-4 text-red-500" /></Button>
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

        <FormEylemCubugu className="md:hidden">
          <Button variant="outline" onClick={() => navigate('/raf-kontrol')} className="min-h-dokunma text-govde">İptal</Button>
          <Button onClick={handleSave} disabled={saving} className="min-h-dokunma gap-2 text-govde" data-testid="save-raf-btn-mobil">
            <Save className="h-4 w-4" /> {saving ? 'Kaydediliyor…' : 'Kaydet'}
          </Button>
        </FormEylemCubugu>
      </div>

      {/* Mobil: raf kontrol satırı düzenleme */}
      <AltSayfa
        acik={acikSatir !== null && !!form.entries[acikSatir]}
        kapat={() => setAcikSatir(null)}
        baslik={acikSatir !== null ? `Raf ${form.entries[acikSatir]?.rack_no || `#${acikSatir + 1}`}` : 'Raf'}
        aciklama="Kusur işaretlendikçe risk ve açıklama otomatik güncellenir."
        testId="raf-satir-duzenle"
      >
        {acikSatir !== null && form.entries[acikSatir] ? (() => {
          const idx = acikSatir;
          const e = form.entries[idx];
          const kusurlar = [
            ['has_column_deformation', 'Kolon deformasyonu'],
            ['has_traverse_deflection', 'Travers sehimi'],
            ['has_traverse_deformation', 'Travers deformasyonu'],
            ['has_horizontal_bracing_issue', 'Yatay kuşak'],
            ['has_diagonal_bracing_issue', 'Çapraz kuşak'],
            ['has_safety_pin_issue', 'Güvenlik pimi'],
          ];
          return (
            <div className="space-y-3">
              <div className="space-y-1"><Label htmlFor="raf-no" className="text-govde">Raf no</Label>
                <Input id="raf-no" className="h-12 text-base" value={e.rack_no} onChange={(ev) => updateEntry(idx, { rack_no: ev.target.value })} /></div>
              <fieldset className="divide-y rounded-xl border">
                <legend className="sr-only">Kontrol kriterleri</legend>
                {kusurlar.map(([k, label]) => (
                  <div key={k} className="flex items-center justify-between gap-2 px-3 py-1.5">
                    <span className="text-govde">{label}</span>
                    <div className="flex shrink-0 gap-1" role="group" aria-label={label}>
                      <button type="button" aria-pressed={!e[k]} onClick={() => updateEntry(idx, { [k]: false })}
                        className={`min-h-dokunma min-w-[64px] rounded-lg border px-3 text-govde font-semibold ${!e[k] ? 'border-green-600 bg-green-600 text-white' : 'bg-white text-gray-700'}`}>Uygun</button>
                      <button type="button" aria-pressed={!!e[k]} onClick={() => updateEntry(idx, { [k]: true })}
                        className={`min-h-dokunma min-w-[64px] rounded-lg border px-3 text-govde font-semibold ${e[k] ? 'border-red-600 bg-red-600 text-white' : 'bg-white text-gray-700'}`}>Kusur</button>
                    </div>
                  </div>
                ))}
              </fieldset>
              <div className="space-y-1">
                <span className="text-govde font-medium">Risk</span>
                <div className="grid grid-cols-3 gap-2">
                  {RISK_META.map((r) => (
                    <button key={r.lv} type="button" aria-pressed={e.risk_level === r.lv} onClick={() => updateEntry(idx, { risk_level: r.lv })}
                      className={`min-h-dokunma rounded-lg text-govde font-bold ${r.cls} ${e.risk_level === r.lv ? 'ring-4 ring-gray-900 ring-offset-1' : 'opacity-60'}`}>{r.label}</button>
                  ))}
                </div>
              </div>
              <div className="space-y-1"><Label htmlFor="raf-aciklama" className="text-govde">Açıklama</Label>
                <Textarea id="raf-aciklama" rows={2} className="text-base" value={e.description || ''} onChange={(ev) => updateEntry(idx, { description: ev.target.value })} /></div>
              <div className="grid grid-cols-2 gap-2">
                <Button variant="outline" className="min-h-dokunma text-govde text-red-600" onClick={() => { setAcikSatir(null); removeRow(idx); }}>
                  <Trash2 className="h-4 w-4 mr-2" />Sil
                </Button>
                <Button className="min-h-dokunma text-govde" onClick={() => setAcikSatir(null)} data-testid="raf-satir-tamam">Tamam</Button>
              </div>
            </div>
          );
        })() : null}
      </AltSayfa>
    </Layout>
  );
}
