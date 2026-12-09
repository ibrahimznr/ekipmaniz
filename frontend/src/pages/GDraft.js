/**
 * GDraft - Doğalgaz Röleve ve Çizim Modülü
 * 1) Abone & Başvuru Formu
 * 2) Teknik Kontrol Listesi
 * 3) Dijital Çizim Alanı (canvas + drag-drop semboller + grid)
 */
import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import { cachedGet } from '@/services/offlineReadApi';
import { toast } from 'sonner';
import {
  Pencil, Eraser, Trash2, Save, FileDown, Undo2, Redo2,
  Gauge, Flame, Wrench, ArrowRight, GitBranch, Wind, RotateCw, Plus,
  ChevronLeft, FileText, Grid3x3
} from 'lucide-react';
import Layout from '@/components/Layout';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue
} from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import GDraftCanvas from '@/components/gdraft/GDraftCanvas';
import ResponsiveTable from '@/components/mobil/ResponsiveTable';

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const API = `${BACKEND_URL}/api`;

const todayISO = () => new Date().toISOString().slice(0, 10);

const initialForm = {
  rapor_id: '',
  rapor_no: '',
  tarih: todayISO(),
  olcuyu_alan: '',
  ek_notlar: '',
  tesisat_sayac_no: '',
  ad_soyad: '',
  mahalle: '',
  cadde: '',
  sokak: '',
  no: '',
  kat_sayisi: '',
  toplam_daire_sayisi: '',
  proje_tipi: 'sifir',
  abonelik_durumu: '',
  gaz_kesim_tarihi: '',
  gaz_acim_tarihi: '',
  mahaller_belirtildi: false,
  pencereler_menfezler_gosterildi: false,
  mevcut_hat_tipi: '',
  hat_degisecek_mi: false,
  mutfak_balkonu: 'kapali',
  cihaz_tipi: 'Kombi',
  baca_cikis_yeri: '',
  baca_tipi: 'Hermetik',
};

export default function GDraft() {
  const navigate = useNavigate();
  const canvasRef = useRef(null);
  const [form, setForm] = useState(initialForm);
  const [raporlar, setRaporlar] = useState([]);
  const [savedList, setSavedList] = useState([]);
  const [saving, setSaving] = useState(false);
  const [activeTab, setActiveTab] = useState('form');

  const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
  const auth = { headers: { Authorization: `Bearer ${token}` } };

  useEffect(() => {
    fetchRaporlar();
    fetchSavedList();
  }, []);

  const fetchRaporlar = async () => {
    try {
      const r = await cachedGet('/api/raporlar');
      setRaporlar(Array.isArray(r.data) ? r.data : (r.data.items || []));
    } catch (e) {
      // ignore
    }
  };

  const fetchSavedList = async () => {
    try {
      const r = await cachedGet('/api/gdraft');
      setSavedList(r.data || []);
    } catch (e) {
      // ignore
    }
  };

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  const handleRaporChange = (raporId) => {
    if (!raporId || raporId === 'none') {
      set('rapor_id', '');
      set('rapor_no', '');
      return;
    }
    const r = raporlar.find((x) => x.id === raporId);
    set('rapor_id', raporId);
    set('rapor_no', r?.rapor_no || '');
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      // Get drawing data from canvas
      const canvasData = canvasRef.current?.exportDataURL();
      const symbols = canvasRef.current?.getSymbols() || [];
      const strokes = canvasRef.current?.getStrokes() || [];

      const payload = {
        ...form,
        kat_sayisi: form.kat_sayisi ? Number(form.kat_sayisi) : null,
        toplam_daire_sayisi: form.toplam_daire_sayisi ? Number(form.toplam_daire_sayisi) : null,
        rapor_id: form.rapor_id || null,
        rapor_no: form.rapor_no || null,
        drawing_data_url: canvasData,
        symbols,
        strokes,
      };

      const res = await axios.post(`${API}/gdraft`, payload, auth);
      toast.success('G-Draft kaydedildi ve PDF üretildi');
      // Open the generated PDF
      const pdfUrl = `${BACKEND_URL}${res.data.pdf_url}`;
      window.open(pdfUrl, '_blank');
      fetchSavedList();
    } catch (e) {
      console.error(e);
      toast.error('Kayıt başarısız: ' + (e?.response?.data?.detail || e.message));
    } finally {
      setSaving(false);
    }
  };

  const handleNewDraft = () => {
    setForm(initialForm);
    canvasRef.current?.clear();
    setActiveTab('form');
    toast.info('Yeni form açıldı');
  };

  const openSavedPdf = (g) => {
    // Liste yanıtındaki pdf_url süreli imzalıdır (yeni sekme Authorization başlığı gönderemez)
    if (g?.pdf_url) window.open(`${BACKEND_URL}${g.pdf_url}`, '_blank');
  };

  const deleteSaved = async (id) => {
    if (!window.confirm('Bu G-Draft kaydını silmek istediğinize emin misiniz?')) return;
    try {
      await axios.delete(`${API}/gdraft/${id}`, auth);
      toast.success('Silindi');
      fetchSavedList();
    } catch (e) {
      toast.error('Silinemedi');
    }
  };

  return (
    <Layout>
      <div className="px-4 py-4 max-w-7xl mx-auto">
        {/* Header */}
        <div className="flex items-center justify-between mb-4 max-md:flex-col max-md:items-stretch max-md:gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-3 max-md:flex-wrap max-md:gap-x-2 max-md:gap-y-1">
              <Button variant="ghost" size="sm" onClick={() => navigate('/')}>
                <ChevronLeft className="h-4 w-4 mr-1" /> Geri
              </Button>
              <h1 className="text-2xl font-bold text-blue-700 flex items-center gap-2">
                <Pencil className="h-6 w-6" /> G-Draft
              </h1>
              <Badge variant="outline" className="border-blue-300 text-blue-700">
                Doğalgaz Röleve & Çizim
              </Badge>
            </div>
            <p className="text-sm text-gray-500 mt-1 ml-1">
              Sahada dijital röleve formu ve çizim modülü. Kaydet → PDF üretilir ve rapora eklenir.
            </p>
          </div>
          <div className="flex gap-2 max-md:[&>button]:min-h-dokunma max-md:[&>button]:flex-1">
            <Button variant="outline" onClick={handleNewDraft}>
              <Plus className="h-4 w-4 mr-1" /> Yeni
            </Button>
            <Button onClick={handleSave} disabled={saving} className="bg-blue-600 hover:bg-blue-700">
              <Save className="h-4 w-4 mr-1" /> {saving ? 'Kaydediliyor…' : 'Kaydet & PDF'}
            </Button>
          </div>
        </div>

        <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
          <TabsList className="grid grid-cols-4 mb-4">
            <TabsTrigger value="form">1. Abone & Başvuru</TabsTrigger>
            <TabsTrigger value="checklist">2. Teknik Kontrol</TabsTrigger>
            <TabsTrigger value="canvas">3. Çizim Alanı</TabsTrigger>
            <TabsTrigger value="kayitlar">Kayıtlar</TabsTrigger>
          </TabsList>

          {/* FORM */}
          <TabsContent value="form">
            <Card className="p-5">
              <h2 className="font-semibold text-lg mb-4 text-gray-800">Genel Bilgiler</h2>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
                <div>
                  <Label htmlFor="gd-tarih">Tarih</Label>
                  <Input id="gd-tarih" type="date" value={form.tarih} onChange={(e) => set('tarih', e.target.value)} />
                </div>
                <div>
                  <Label htmlFor="gd-olcuyu-alan-kisi">Ölçüyü Alan Kişi</Label>
                  <Input id="gd-olcuyu-alan-kisi" value={form.olcuyu_alan} onChange={(e) => set('olcuyu_alan', e.target.value)} placeholder="Ad Soyad" />
                </div>
                <div>
                  <Label htmlFor="gd-bagli-rapor-opsiyonel">Bağlı Rapor (opsiyonel)</Label>
                  <Select value={form.rapor_id || 'none'} onValueChange={handleRaporChange}>
                    <SelectTrigger id="gd-bagli-rapor-opsiyonel"><SelectValue placeholder="Rapor seç" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">— Bağımsız —</SelectItem>
                      {raporlar.slice(0, 200).map((r) => (
                        <SelectItem key={r.id} value={r.id}>
                          {r.rapor_no} • {r.ekipman_adi}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <h2 className="font-semibold text-lg mt-6 mb-4 text-gray-800">Abone Detay</h2>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <Label htmlFor="gd-tesisat-sayac-no">Tesisat / Sayaç No</Label>
                  <Input id="gd-tesisat-sayac-no" value={form.tesisat_sayac_no} onChange={(e) => set('tesisat_sayac_no', e.target.value)} />
                </div>
                <div className="md:col-span-2">
                  <Label htmlFor="gd-ad-soyad">Ad - Soyad</Label>
                  <Input id="gd-ad-soyad" value={form.ad_soyad} onChange={(e) => set('ad_soyad', e.target.value)} />
                </div>
                <div>
                  <Label htmlFor="gd-mahalle">Mahalle</Label>
                  <Input id="gd-mahalle" value={form.mahalle} onChange={(e) => set('mahalle', e.target.value)} />
                </div>
                <div>
                  <Label htmlFor="gd-cadde">Cadde</Label>
                  <Input id="gd-cadde" value={form.cadde} onChange={(e) => set('cadde', e.target.value)} />
                </div>
                <div>
                  <Label htmlFor="gd-sokak">Sokak</Label>
                  <Input id="gd-sokak" value={form.sokak} onChange={(e) => set('sokak', e.target.value)} />
                </div>
                <div>
                  <Label htmlFor="gd-no">No</Label>
                  <Input id="gd-no" value={form.no} onChange={(e) => set('no', e.target.value)} />
                </div>
              </div>

              <h2 className="font-semibold text-lg mt-6 mb-4 text-gray-800">Teknik Detay</h2>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <Label htmlFor="gd-kat-sayisi">Kat Sayısı</Label>
                  <Input id="gd-kat-sayisi" type="number" value={form.kat_sayisi} onChange={(e) => set('kat_sayisi', e.target.value)} />
                </div>
                <div>
                  <Label htmlFor="gd-toplam-daire-sayisi">Toplam Daire Sayısı</Label>
                  <Input id="gd-toplam-daire-sayisi" type="number" value={form.toplam_daire_sayisi} onChange={(e) => set('toplam_daire_sayisi', e.target.value)} />
                </div>
                <div>
                  <Label htmlFor="gd-proje-tipi">Proje Tipi</Label>
                  <Select value={form.proje_tipi} onValueChange={(v) => set('proje_tipi', v)}>
                    <SelectTrigger id="gd-proje-tipi"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="sifir">Sıfır</SelectItem>
                      <SelectItem value="revizyon">Revizyon</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label htmlFor="gd-abonelik-durumu">Abonelik Durumu</Label>
                  <Input id="gd-abonelik-durumu" value={form.abonelik_durumu} onChange={(e) => set('abonelik_durumu', e.target.value)} placeholder="Aktif / Pasif / Yeni" />
                </div>
                <div>
                  <Label htmlFor="gd-gaz-kesim-tarihi">Gaz Kesim Tarihi</Label>
                  <Input id="gd-gaz-kesim-tarihi" type="date" value={form.gaz_kesim_tarihi} onChange={(e) => set('gaz_kesim_tarihi', e.target.value)} />
                </div>
                <div>
                  <Label htmlFor="gd-gaz-acim-tarihi">Gaz Açım Tarihi</Label>
                  <Input id="gd-gaz-acim-tarihi" type="date" value={form.gaz_acim_tarihi} onChange={(e) => set('gaz_acim_tarihi', e.target.value)} />
                </div>
              </div>

              <div className="mt-6">
                <Label htmlFor="gd-ek-notlar">Ek Notlar</Label>
                <Textarea id="gd-ek-notlar" rows={3} value={form.ek_notlar} onChange={(e) => set('ek_notlar', e.target.value)} />
              </div>

              <div className="flex justify-end mt-4">
                <Button variant="outline" onClick={() => setActiveTab('checklist')}>
                  Teknik Kontrol <ArrowRight className="h-4 w-4 ml-1" />
                </Button>
              </div>
            </Card>
          </TabsContent>

          {/* CHECKLIST */}
          <TabsContent value="checklist">
            <Card className="p-5">
              <h2 className="font-semibold text-lg mb-4 text-gray-800">Teknik Uygunluk Kontrol Listesi</h2>
              <div className="space-y-3">
                <YesNoRow
                  label="Mahaller belirtildi mi?"
                  value={form.mahaller_belirtildi}
                  onChange={(v) => set('mahaller_belirtildi', v)}
                />
                <YesNoRow
                  label="Pencereler ve menfezler gösterildi mi?"
                  value={form.pencereler_menfezler_gosterildi}
                  onChange={(v) => set('pencereler_menfezler_gosterildi', v)}
                />
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <Label htmlFor="gd-mevcut-hat-tipi">Mevcut hat tipi</Label>
                    <Input id="gd-mevcut-hat-tipi"
                      value={form.mevcut_hat_tipi}
                      onChange={(e) => set('mevcut_hat_tipi', e.target.value)}
                      placeholder="Çelik / Bakır / PE..."
                    />
                  </div>
                  <YesNoRow
                    label="Hat değişecek mi?"
                    value={form.hat_degisecek_mi}
                    onChange={(v) => set('hat_degisecek_mi', v)}
                    inline
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <Label htmlFor="gd-mutfak-balkonu">Mutfak Balkonu</Label>
                    <Select value={form.mutfak_balkonu} onValueChange={(v) => set('mutfak_balkonu', v)}>
                      <SelectTrigger id="gd-mutfak-balkonu"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="acik">Açık</SelectItem>
                        <SelectItem value="kapali">Kapalı</SelectItem>
                        <SelectItem value="yok">Yok</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label htmlFor="gd-cihaz-tipi">Cihaz Tipi</Label>
                    <Select value={form.cihaz_tipi} onValueChange={(v) => set('cihaz_tipi', v)}>
                      <SelectTrigger id="gd-cihaz-tipi"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Kombi">Kombi</SelectItem>
                        <SelectItem value="Şofben">Şofben</SelectItem>
                        <SelectItem value="Soba">Soba</SelectItem>
                        <SelectItem value="Diğer">Diğer</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label htmlFor="gd-baca-tipi">Baca Tipi</Label>
                    <Select value={form.baca_tipi} onValueChange={(v) => set('baca_tipi', v)}>
                      <SelectTrigger id="gd-baca-tipi"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Hermetik">Hermetik</SelectItem>
                        <SelectItem value="Yarı Hermetik">Yarı Hermetik</SelectItem>
                        <SelectItem value="Bacalı">Bacalı</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div>
                  <Label htmlFor="gd-baca-cikis-yeri">Baca Çıkış Yeri</Label>
                  <Input id="gd-baca-cikis-yeri"
                    value={form.baca_cikis_yeri}
                    onChange={(e) => set('baca_cikis_yeri', e.target.value)}
                    placeholder="Cephe / Çatı / Mutfak..."
                  />
                </div>
              </div>

              <div className="flex justify-between mt-6">
                <Button variant="outline" onClick={() => setActiveTab('form')}>
                  <ChevronLeft className="h-4 w-4 mr-1" /> Geri
                </Button>
                <Button onClick={() => setActiveTab('canvas')} className="bg-blue-600 hover:bg-blue-700">
                  Çizim Alanına Geç <ArrowRight className="h-4 w-4 ml-1" />
                </Button>
              </div>
            </Card>
          </TabsContent>

          {/* CANVAS */}
          <TabsContent value="canvas">
            <Card className="p-5">
              <div className="flex items-center justify-between mb-3">
                <h2 className="font-semibold text-lg text-gray-800 flex items-center gap-2">
                  <Grid3x3 className="h-5 w-5 text-blue-600" /> Dijital Çizim Alanı (G-Draft)
                </h2>
                <p className="text-xs text-gray-500">
                  Parmak / kalem ile çizebilir, sembolleri sürükleyebilirsin.
                </p>
              </div>
              <GDraftCanvas ref={canvasRef} />
              <div className="flex justify-between mt-4">
                <Button variant="outline" onClick={() => setActiveTab('checklist')}>
                  <ChevronLeft className="h-4 w-4 mr-1" /> Geri
                </Button>
                <Button onClick={handleSave} disabled={saving} className="bg-blue-600 hover:bg-blue-700">
                  <Save className="h-4 w-4 mr-1" /> {saving ? 'Kaydediliyor…' : 'Kaydet & PDF Üret'}
                </Button>
              </div>
            </Card>
          </TabsContent>

          {/* SAVED LIST */}
          <TabsContent value="kayitlar">
            <Card className="p-5">
              <h2 className="font-semibold text-lg mb-4 text-gray-800">Kayıtlı G-Draft Formları</h2>
              {savedList.length === 0 ? (
                <p className="text-sm text-gray-500">Henüz kayıt yok.</p>
              ) : (
                <ResponsiveTable
                  satirlar={savedList}
                  kolonlar={[
                    { key: 'abone', baslik: 'Abone', mobil: 'baslik', render: (g) => g.ad_soyad || 'Abone adı yok' },
                    { key: 'rapor', baslik: 'Rapor', mobil: 'rozet', render: (g) => (g.rapor_no ? <Badge variant="outline" className="border-blue-300 text-blue-700">{g.rapor_no}</Badge> : null) },
                    { key: 'tarih', baslik: 'Tarih', mobil: 'alan', render: (g) => g.tarih || '-' },
                    { key: 'adres', baslik: 'Adres', mobil: 'alan', render: (g) => [g.mahalle, g.cadde, g.sokak, g.no].filter(Boolean).join(' / ') || '-' },
                    { key: 'tesisat', baslik: 'Tesisat No', mobil: 'alan', render: (g) => g.tesisat_sayac_no || '-' },
                  ]}
                  kartEylemleri={(g) => (
                    <>
                      <Button variant="outline" onClick={() => openSavedPdf(g)}><FileDown className="h-4 w-4 mr-1" /> PDF</Button>
                      <Button variant="outline" className="text-red-600" onClick={() => deleteSaved(g.id)}><Trash2 className="h-4 w-4 mr-1" /> Sil</Button>
                    </>
                  )}
                >
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left bg-gray-50 border-b">
                        <th className="p-2">Tarih</th>
                        <th className="p-2">Abone</th>
                        <th className="p-2">Adres</th>
                        <th className="p-2">Tesisat No</th>
                        <th className="p-2">Rapor</th>
                        <th className="p-2 text-right">İşlem</th>
                      </tr>
                    </thead>
                    <tbody>
                      {savedList.map((g) => (
                        <tr key={g.id} className="border-b hover:bg-gray-50">
                          <td className="p-2">{g.tarih || '-'}</td>
                          <td className="p-2">{g.ad_soyad || '-'}</td>
                          <td className="p-2 text-gray-600">
                            {[g.mahalle, g.cadde, g.sokak, g.no].filter(Boolean).join(' / ') || '-'}
                          </td>
                          <td className="p-2">{g.tesisat_sayac_no || '-'}</td>
                          <td className="p-2">
                            {g.rapor_no ? (
                              <Badge variant="outline" className="border-blue-300 text-blue-700">{g.rapor_no}</Badge>
                            ) : '-'}
                          </td>
                          <td className="p-2 text-right space-x-2">
                            <Button size="sm" variant="outline" onClick={() => openSavedPdf(g)}>
                              <FileDown className="h-3.5 w-3.5 mr-1" /> PDF
                            </Button>
                            <Button size="sm" variant="ghost" aria-label="Sil" className="text-red-600" onClick={() => deleteSaved(g.id)}>
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                </ResponsiveTable>
              )}
            </Card>
          </TabsContent>
        </Tabs>
      </div>
    </Layout>
  );
}

function YesNoRow({ label, value, onChange, inline }) {
  return (
    <div className={`flex ${inline ? 'flex-col' : 'items-center justify-between'} bg-gray-50 rounded-lg p-3 border border-gray-200`}>
      <span className="text-sm font-medium text-gray-700 mb-2 md:mb-0">{label}</span>
      <div className="flex gap-2">
        <Button
          size="sm"
          type="button"
          variant={value === true ? 'default' : 'outline'}
          className={value === true ? 'bg-emerald-600 hover:bg-emerald-700' : ''}
          onClick={() => onChange(true)}
        >
          Evet
        </Button>
        <Button
          size="sm"
          type="button"
          variant={value === false ? 'default' : 'outline'}
          className={value === false ? 'bg-rose-600 hover:bg-rose-700' : ''}
          onClick={() => onChange(false)}
        >
          Hayır
        </Button>
      </div>
    </div>
  );
}
