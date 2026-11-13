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
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Save, Plus, Trash2, ArrowLeft, CheckCheck } from 'lucide-react';

const API = `${process.env.REACT_APP_BACKEND_URL}/api/fire-extinguishers`;

const YSC_TYPES = ['KKT', 'CO2', 'Köpüklü', 'Sulu', 'Toz', 'Diğer'];
const CHECK_KEYS = [
  ['muhur_basinc_durumu', 'Mühür/Basınç'],
  ['hortum_lans', 'Hortum/Lans'],
  ['hasar_korozayon_sizdirmazlik', 'Hasar/Korozyon'],
  ['tipine_uygun_bulundurulma', 'Uygun Tip'],
  ['bulundugu_yer', 'Bulunduğu Yer'],
  ['tupe_ulasma_mesafesi', 'Mesafe ≤25m'],
  ['duvara_baglanti_montaj', 'Duvar Montajı'],
  ['kalite_belgesi', 'Kalite Belg.'],
];

const emptyItem = () => ({
  sira_no: null, seri_no: '', ilgili_bolum: '', ysc_tipi: 'KKT', imalatci: '', agirlik_kg: '',
  muhur_basinc_durumu: true, hortum_lans: true, hasar_korozayon_sizdirmazlik: true, tipine_uygun_bulundurulma: true,
  bulundugu_yer: true, tupe_ulasma_mesafesi: true, duvara_baglanti_montaj: true, kalite_belgesi: true,
  genel_sonuc: 'U', aciklama: '',
});

export default function FireExtinguisherFormPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [saving, setSaving] = useState(false);
  const [projeler, setProjeler] = useState([]);
  const [form, setForm] = useState({
    firma_adi: '', project_adi: '', inspector_adi: '',
    inspection_date: new Date().toISOString().slice(0, 10),
    status: 'Uygun',
    items: [{ ...emptyItem(), sira_no: 1 }],
  });
  const token = localStorage.getItem('token');
  const headers = { Authorization: `Bearer ${token}` };

  useEffect(() => {
    (async () => {
      try { const res = await axios.get(`${process.env.REACT_APP_BACKEND_URL}/api/projeler`, { headers }); setProjeler(res.data || []); } catch {}
    })();
    // eslint-disable-next-line
  }, []);

  useEffect(() => {
    if (!id || id === 'yeni') return;
    (async () => {
      try {
        const res = await axios.get(`${API}/${id}`, { headers });
        setForm({ ...res.data, items: res.data.items?.length ? res.data.items : [{ ...emptyItem(), sira_no: 1 }] });
      } catch { toast.error('Kayıt yüklenemedi'); }
    })();
    // eslint-disable-next-line
  }, [id]);

  const handleProje = (projeId) => {
    const p = projeler.find((x) => x.id === projeId);
    setForm((f) => ({ ...f, project_id: projeId, project_adi: p?.isim || p?.proje_adi || '', firma_adi: p?.firma_adi || f.firma_adi }));
  };

  const updateItem = (idx, patch) => {
    setForm((f) => {
      const items = [...f.items];
      items[idx] = { ...items[idx], ...patch };
      // Otomatik sonuç: herhangi bir check false ise UD, hepsi true ise U
      if (!('genel_sonuc' in patch) && !('aciklama' in patch)) {
        const anyFail = CHECK_KEYS.some(([k]) => items[idx][k] === false);
        items[idx].genel_sonuc = anyFail ? 'UD' : 'U';
      }
      return { ...f, items };
    });
  };
  const addItem = () => setForm((f) => ({ ...f, items: [...f.items, { ...emptyItem(), sira_no: f.items.length + 1 }] }));
  const removeItem = (idx) => setForm((f) => ({ ...f, items: f.items.filter((_, i) => i !== idx) }));
  const markAllOk = () => setForm((f) => ({
    ...f,
    items: f.items.map((it) => {
      const next = { ...it };
      CHECK_KEYS.forEach(([k]) => { next[k] = true; });
      next.genel_sonuc = 'U';
      return next;
    }),
  }));

  const handleSave = async () => {
    setSaving(true);
    try {
      const payload = { ...form };
      payload.items = payload.items.map((it, i) => ({
        ...it,
        sira_no: Number(it.sira_no) || i + 1,
        agirlik_kg: it.agirlik_kg === '' || it.agirlik_kg == null ? null : Number(it.agirlik_kg),
      }));
      if (id && id !== 'yeni') await axios.put(`${API}/${id}`, payload, { headers });
      else await axios.post(API, payload, { headers });
      toast.success('Kaydedildi');
      navigate('/yangin-tupu');
    } catch (e) {
      toast.error(e.response?.data?.detail || 'Kaydedilemedi');
    } finally { setSaving(false); }
  };

  return (
    <Layout>
      <div className="max-w-[1400px] mx-auto p-4 space-y-4">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" onClick={() => navigate('/yangin-tupu')}><ArrowLeft className="h-4 w-4 mr-1" /> Geri</Button>
          <h1 className="text-xl font-bold flex-1">Yangın Söndürme Cihazı Kontrol — {id && id !== 'yeni' ? 'Düzenle' : 'Yeni'}</h1>
          <Button onClick={handleSave} disabled={saving} className="gap-2 bg-red-600 hover:bg-red-700" data-testid="save-fe-btn">
            <Save className="h-4 w-4" /> {saving ? 'Kaydediliyor…' : 'Kaydet'}
          </Button>
        </div>

        <Card>
          <CardContent className="pt-4 grid grid-cols-1 md:grid-cols-5 gap-3">
            <div>
              <Label>Proje</Label>
              <Select value={form.project_id || ''} onValueChange={handleProje}>
                <SelectTrigger data-testid="fe-proje-select"><SelectValue placeholder={projeler.length ? 'Proje seç...' : 'Proje yok'} /></SelectTrigger>
                <SelectContent>
                  {projeler.map((p) => (<SelectItem key={p.id} value={p.id}>{(p.isim || p.proje_adi)}{p.firma_adi ? ` — ${p.firma_adi}` : ''}</SelectItem>))}
                </SelectContent>
              </Select>
            </div>
            <div><Label>Firma</Label><Input value={form.firma_adi || ''} onChange={(e) => setForm({ ...form, firma_adi: e.target.value })} data-testid="fe-firma" /></div>
            <div><Label>Kontrolör</Label><Input value={form.inspector_adi || ''} onChange={(e) => setForm({ ...form, inspector_adi: e.target.value })} /></div>
            <div><Label>Tarih</Label><Input type="date" value={form.inspection_date || ''} onChange={(e) => setForm({ ...form, inspection_date: e.target.value })} /></div>
            <div>
              <Label>Durum</Label>
              <Select value={form.status || 'Uygun'} onValueChange={(v) => setForm({ ...form, status: v })}>
                <SelectTrigger data-testid="fe-durum-select"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="Uygun">Uygun</SelectItem>
                  <SelectItem value="Uygun Değil">Uygun Değil</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between flex-wrap gap-2">
            <CardTitle className="text-base">YSC Kontrol Listesi</CardTitle>
            <div className="flex gap-2">
              <Button type="button" variant="outline" size="sm" onClick={markAllOk} className="gap-1" data-testid="all-ok-btn"><CheckCheck className="h-4 w-4" /> Tümünü Uygun İşaretle</Button>
              <Button type="button" size="sm" onClick={addItem} className="gap-1 bg-red-600 hover:bg-red-700" data-testid="add-item-btn"><Plus className="h-4 w-4" /> Yeni Tüp Ekle</Button>
            </div>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-gray-100">
                    <th className="border p-1 w-10">Sıra</th>
                    <th className="border p-1 min-w-[90px]">Seri No</th>
                    <th className="border p-1 min-w-[100px]">Bölüm</th>
                    <th className="border p-1 w-[90px]">YSC Tipi</th>
                    <th className="border p-1 min-w-[90px]">İmalatçı</th>
                    <th className="border p-1 min-w-[80px]">Ağırlık (kg)</th>
                    {CHECK_KEYS.map(([k, label]) => (
                      <th key={k} className="border p-1 whitespace-pre text-[10px]">{label}</th>
                    ))}
                    <th className="border p-1 w-20">Sonuç</th>
                    <th className="border p-1 min-w-[140px]">Açıklama</th>
                    <th className="border p-1 w-8"></th>
                  </tr>
                </thead>
                <tbody>
                  {form.items.map((it, idx) => (
                    <tr key={idx} className="border-b">
                      <td className="border p-1 text-center">{it.sira_no || idx + 1}</td>
                      <td className="border p-1"><Input className="h-7 text-xs" value={it.seri_no || ''} onChange={(e) => updateItem(idx, { seri_no: e.target.value })} data-testid={`item-${idx}-seri`} /></td>
                      <td className="border p-1"><Input className="h-7 text-xs" value={it.ilgili_bolum || ''} onChange={(e) => updateItem(idx, { ilgili_bolum: e.target.value })} /></td>
                      <td className="border p-1">
                        <Select value={it.ysc_tipi || 'KKT'} onValueChange={(v) => updateItem(idx, { ysc_tipi: v })}>
                          <SelectTrigger className="h-7 text-xs"><SelectValue /></SelectTrigger>
                          <SelectContent>{YSC_TYPES.map((t) => (<SelectItem key={t} value={t}>{t}</SelectItem>))}</SelectContent>
                        </Select>
                      </td>
                      <td className="border p-1"><Input className="h-7 text-xs" value={it.imalatci || ''} onChange={(e) => updateItem(idx, { imalatci: e.target.value })} /></td>
                      <td className="border p-1"><Input className="h-7 text-xs min-w-[72px]" type="number" step="0.1" value={it.agirlik_kg ?? ''} onChange={(e) => updateItem(idx, { agirlik_kg: e.target.value })} data-testid={`item-${idx}-agirlik`} /></td>
                      {CHECK_KEYS.map(([k]) => (
                        <td key={k} className="border p-1 text-center">
                          <Checkbox checked={!!it[k]} onCheckedChange={(v) => updateItem(idx, { [k]: !!v })} data-testid={`item-${idx}-${k}`} />
                        </td>
                      ))}
                      <td className={`border p-1 text-center font-bold ${it.genel_sonuc === 'UD' ? 'bg-red-100 text-red-800' : 'bg-green-100 text-green-800'}`}>
                        <div className="flex gap-1 justify-center">
                          <button type="button" onClick={() => updateItem(idx, { genel_sonuc: 'U' })} className={`px-2 py-0.5 rounded text-[11px] ${it.genel_sonuc === 'U' ? 'bg-green-600 text-white' : 'bg-white border'}`} data-testid={`item-${idx}-U`}>U</button>
                          <button type="button" onClick={() => updateItem(idx, { genel_sonuc: 'UD' })} className={`px-2 py-0.5 rounded text-[11px] ${it.genel_sonuc === 'UD' ? 'bg-red-600 text-white' : 'bg-white border'}`} data-testid={`item-${idx}-UD`}>UD</button>
                        </div>
                      </td>
                      <td className="border p-1"><Textarea rows={1} className="min-h-[28px] text-xs resize-none" value={it.aciklama || ''} onChange={(e) => updateItem(idx, { aciklama: e.target.value })} /></td>
                      <td className="border p-1 text-center"><Button size="icon" variant="ghost" onClick={() => removeItem(idx)}><Trash2 className="h-4 w-4 text-red-500" /></Button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      </div>
    </Layout>
  );
}
