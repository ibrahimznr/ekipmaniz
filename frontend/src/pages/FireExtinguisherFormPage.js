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
import { Save, Plus, Trash2, ArrowLeft, CheckCheck, ChevronRight } from 'lucide-react';
import AltSayfa from '@/components/mobil/AltSayfa';
import FormEylemCubugu from '@/components/mobil/FormEylemCubugu';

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
  const [acikTup, setAcikTup] = useState(null); // mobil: düzenlenen tüpün sırası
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
  const addItemMobil = () => { setAcikTup(form.items.length); addItem(); };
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
      <div className="max-w-[1400px] mx-auto p-4 space-y-4 max-md:px-0 max-md:pt-0">
        <div className="flex items-center gap-3 max-md:gap-1">
          <Button variant="ghost" size="sm" onClick={() => navigate('/yangin-tupu')} className="max-md:shrink-0 max-md:px-2"><ArrowLeft className="h-4 w-4 mr-1" /> Geri</Button>
          <h1 className="text-xl font-bold flex-1 max-md:text-lg max-md:leading-tight">Yangın Söndürme Cihazı Kontrol — {id && id !== 'yeni' ? 'Düzenle' : 'Yeni'}</h1>
          <Button onClick={handleSave} disabled={saving} className="gap-2 bg-red-600 hover:bg-red-700 max-md:hidden" data-testid="save-fe-btn">
            <Save className="h-4 w-4" /> {saving ? 'Kaydediliyor…' : 'Kaydet'}
          </Button>
        </div>

        <Card>
          <CardContent className="pt-4 grid grid-cols-1 md:grid-cols-5 gap-3">
            <div>
              <Label htmlFor="fe-proje">Proje</Label>
              <Select value={form.project_id || ''} onValueChange={handleProje}>
                <SelectTrigger id="fe-proje" data-testid="fe-proje-select"><SelectValue placeholder={projeler.length ? 'Proje seç...' : 'Proje yok'} /></SelectTrigger>
                <SelectContent>
                  {projeler.map((p) => (<SelectItem key={p.id} value={p.id}>{(p.isim || p.proje_adi)}{p.firma_adi ? ` — ${p.firma_adi}` : ''}</SelectItem>))}
                </SelectContent>
              </Select>
            </div>
            <div><Label htmlFor="fe-firma-2">Firma</Label><Input id="fe-firma-2" value={form.firma_adi || ''} onChange={(e) => setForm({ ...form, firma_adi: e.target.value })} data-testid="fe-firma" /></div>
            <div><Label htmlFor="fe-kontrolor">Kontrolör</Label><Input id="fe-kontrolor" value={form.inspector_adi || ''} onChange={(e) => setForm({ ...form, inspector_adi: e.target.value })} /></div>
            <div><Label htmlFor="fe-tarih">Tarih</Label><Input id="fe-tarih" type="date" value={form.inspection_date || ''} onChange={(e) => setForm({ ...form, inspection_date: e.target.value })} /></div>
            <div>
              <Label htmlFor="fe-durum">Durum</Label>
              <Select value={form.status || 'Uygun'} onValueChange={(v) => setForm({ ...form, status: v })}>
                <SelectTrigger id="fe-durum" data-testid="fe-durum-select"><SelectValue /></SelectTrigger>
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
            <div className="flex gap-2 max-md:w-full max-md:[&>button]:flex-1">
              <Button type="button" variant="outline" size="sm" onClick={markAllOk} className="gap-1" data-testid="all-ok-btn"><CheckCheck className="h-4 w-4" /> <span className="max-md:hidden">Tümünü Uygun İşaretle</span><span className="md:hidden">Tümü uygun</span></Button>
              <Button type="button" size="sm" onClick={addItem} className="gap-1 bg-red-600 hover:bg-red-700 max-md:hidden" data-testid="add-item-btn"><Plus className="h-4 w-4" /> Yeni Tüp Ekle</Button>
              <Button type="button" size="sm" onClick={addItemMobil} className="gap-1 bg-red-600 hover:bg-red-700 md:hidden" data-testid="add-item-btn-mobil"><Plus className="h-4 w-4" /> Tüp ekle</Button>
            </div>
          </CardHeader>
          <CardContent className="max-md:px-3">
            {/* Mobil: tüp kartları */}
            <ul className="space-y-2 md:hidden" data-testid="fe-tup-kartlari">
              {form.items.map((it, idx) => {
                const eksik = CHECK_KEYS.filter(([k]) => it[k] === false).length;
                return (
                  <li key={idx}>
                    <button type="button" onClick={() => setAcikTup(idx)} data-testid={`fe-tup-${idx}`}
                      className="flex w-full min-h-dokunma items-center gap-3 rounded-xl border bg-white p-3 text-left active:bg-gray-50">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gray-100 text-ikincil font-semibold">{it.sira_no || idx + 1}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-govde font-semibold">{it.seri_no || 'Seri no yok'}{it.ilgili_bolum ? ` · ${it.ilgili_bolum}` : ''}</span>
                        <span className="block text-ikincil text-gray-600">
                          {it.ysc_tipi || 'KKT'}{it.agirlik_kg ? ` · ${it.agirlik_kg} kg` : ''}{eksik ? ` · ${eksik} madde uygun değil` : ' · tüm maddeler uygun'}
                        </span>
                      </span>
                      <span className={`shrink-0 rounded-full px-2.5 py-1 text-ikincil font-bold ${it.genel_sonuc === 'UD' ? 'bg-red-100 text-red-800' : 'bg-green-100 text-green-800'}`}>
                        {it.genel_sonuc === 'UD' ? 'Uygun değil' : 'Uygun'}
                      </span>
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
                          <SelectTrigger className="h-7 text-xs" aria-label="YSC tipi"><SelectValue /></SelectTrigger>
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
                      <td className="border p-1 text-center"><Button size="icon" variant="ghost" aria-label="Tüpü sil" onClick={() => removeItem(idx)}><Trash2 className="h-4 w-4 text-red-500" /></Button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>

        <FormEylemCubugu className="md:hidden">
          <Button variant="outline" onClick={() => navigate('/yangin-tupu')} className="min-h-dokunma text-govde">İptal</Button>
          <Button onClick={handleSave} disabled={saving} className="min-h-dokunma gap-2 bg-red-700 text-govde hover:bg-red-800" data-testid="save-fe-btn-mobil">
            <Save className="h-4 w-4" /> {saving ? 'Kaydediliyor…' : 'Kaydet'}
          </Button>
        </FormEylemCubugu>
      </div>

      {/* Mobil: tüp düzenleme */}
      <AltSayfa
        acik={acikTup !== null && !!form.items[acikTup]}
        kapat={() => setAcikTup(null)}
        baslik={acikTup !== null ? `Tüp ${form.items[acikTup]?.sira_no || acikTup + 1}` : 'Tüp'}
        aciklama="Bir madde 'Değil' işaretlenirse sonuç otomatik 'Uygun değil' olur."
        testId="fe-tup-duzenle"
      >
        {acikTup !== null && form.items[acikTup] ? (() => {
          const idx = acikTup;
          const it = form.items[idx];
          return (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1"><Label htmlFor="tup-seri" className="text-govde">Seri no</Label>
                  <Input id="tup-seri" className="h-12 text-base" value={it.seri_no || ''} onChange={(e) => updateItem(idx, { seri_no: e.target.value })} /></div>
                <div className="space-y-1"><Label htmlFor="tup-bolum" className="text-govde">Bölüm</Label>
                  <Input id="tup-bolum" className="h-12 text-base" value={it.ilgili_bolum || ''} onChange={(e) => updateItem(idx, { ilgili_bolum: e.target.value })} /></div>
                <div className="space-y-1"><Label htmlFor="tup-tip" className="text-govde">YSC tipi</Label>
                  <Select value={it.ysc_tipi || 'KKT'} onValueChange={(v) => updateItem(idx, { ysc_tipi: v })}>
                    <SelectTrigger id="tup-tip" className="h-12 text-base"><SelectValue /></SelectTrigger>
                    <SelectContent>{YSC_TYPES.map((t) => (<SelectItem key={t} value={t}>{t}</SelectItem>))}</SelectContent>
                  </Select></div>
                <div className="space-y-1"><Label htmlFor="tup-agirlik" className="text-govde">Ağırlık (kg)</Label>
                  <Input id="tup-agirlik" type="number" inputMode="decimal" step="0.1" className="h-12 text-base" value={it.agirlik_kg ?? ''} onChange={(e) => updateItem(idx, { agirlik_kg: e.target.value })} /></div>
                <div className="col-span-2 space-y-1"><Label htmlFor="tup-imalatci" className="text-govde">İmalatçı</Label>
                  <Input id="tup-imalatci" className="h-12 text-base" value={it.imalatci || ''} onChange={(e) => updateItem(idx, { imalatci: e.target.value })} /></div>
              </div>
              <fieldset className="divide-y rounded-xl border">
                <legend className="sr-only">Kontrol maddeleri</legend>
                {CHECK_KEYS.map(([k, label]) => (
                  <div key={k} className="flex items-center justify-between gap-2 px-3 py-1.5">
                    <span className="text-govde">{label}</span>
                    <div className="flex shrink-0 gap-1" role="group" aria-label={label}>
                      <button type="button" aria-pressed={it[k] !== false} onClick={() => updateItem(idx, { [k]: true })}
                        className={`min-h-dokunma min-w-[64px] rounded-lg border px-3 text-govde font-semibold ${it[k] !== false ? 'border-green-600 bg-green-600 text-white' : 'bg-white text-gray-700'}`}>Uygun</button>
                      <button type="button" aria-pressed={it[k] === false} onClick={() => updateItem(idx, { [k]: false })}
                        className={`min-h-dokunma min-w-[64px] rounded-lg border px-3 text-govde font-semibold ${it[k] === false ? 'border-red-600 bg-red-600 text-white' : 'bg-white text-gray-700'}`}>Değil</button>
                    </div>
                  </div>
                ))}
              </fieldset>
              <div className="space-y-1">
                <span className="text-govde font-medium">Genel sonuç</span>
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" aria-pressed={it.genel_sonuc !== 'UD'} onClick={() => updateItem(idx, { genel_sonuc: 'U' })}
                    className={`min-h-dokunma rounded-lg border text-govde font-bold ${it.genel_sonuc !== 'UD' ? 'border-green-600 bg-green-600 text-white' : 'bg-white'}`}>Uygun</button>
                  <button type="button" aria-pressed={it.genel_sonuc === 'UD'} onClick={() => updateItem(idx, { genel_sonuc: 'UD' })}
                    className={`min-h-dokunma rounded-lg border text-govde font-bold ${it.genel_sonuc === 'UD' ? 'border-red-600 bg-red-600 text-white' : 'bg-white'}`}>Uygun değil</button>
                </div>
              </div>
              <div className="space-y-1"><Label htmlFor="tup-aciklama" className="text-govde">Açıklama</Label>
                <Textarea id="tup-aciklama" rows={2} className="text-base" value={it.aciklama || ''} onChange={(e) => updateItem(idx, { aciklama: e.target.value })} /></div>
              <div className="grid grid-cols-2 gap-2">
                <Button variant="outline" className="min-h-dokunma text-govde text-red-600" onClick={() => { setAcikTup(null); removeItem(idx); }}>
                  <Trash2 className="h-4 w-4 mr-2" />Sil
                </Button>
                <Button className="min-h-dokunma bg-red-600 text-govde hover:bg-red-700" onClick={() => setAcikTup(null)} data-testid="fe-tup-tamam">Tamam</Button>
              </div>
            </div>
          );
        })() : null}
      </AltSayfa>
    </Layout>
  );
}
