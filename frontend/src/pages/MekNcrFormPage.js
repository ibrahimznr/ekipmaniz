import React, { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import Layout from '@/components/Layout';
import FormEylemCubugu from '@/components/mobil/FormEylemCubugu';
import axios from 'axios';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { ArrowLeft, Save, Upload, Trash2, X, Download, CheckCircle2, Loader2 } from 'lucide-react';
import { toast } from 'sonner';

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;
const auth = () => ({ headers: { Authorization: `Bearer ${localStorage.getItem('token')}` } });

export default function MekNcrFormPage() {
  const nav = useNavigate();
  const { id } = useParams();
  const [sp] = useSearchParams();
  const defProje = sp.get('proje') || '';
  const [projects, setProjects] = useState([]);
  const [bloklar, setBloklar] = useState([]);
  const [isKalemleri, setIsKalemleri] = useState([]);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [doc, setDoc] = useState({
    proje_id: defProje,
    baslik: '',
    aciklama: '',
    konum: { blok_id: '', kat_kod: '', daire_no: '', is_kalemi_id: '' },
    dayanak: { tip: 'mahal_listesi', madde_no: '', alinti: '' },
    onem: 'Orta',
    sorumlu_firma: '',
    sorumlu_kisi: '',
    termin_tarihi: '',
    durum: 'Acik',
    tespit_fotograflari: [],
    kapanis_fotograflari: [],
    kapanis_aciklamasi: '',
  });

  useEffect(() => { (async () => {
    const r = await axios.get(`${API}/projeler`, auth()); setProjects(r.data || []);
  })(); }, []);

  useEffect(() => { if (!id) return; (async () => {
    const r = await axios.get(`${API}/mek-ncr/${id}`, auth());
    setDoc({ ...r.data, dayanak: r.data.dayanak || { tip: 'mahal_listesi', madde_no: '', alinti: '' } });
  })(); }, [id]);

  useEffect(() => { if (!doc.proje_id) return; (async () => {
    const [b, k] = await Promise.all([
      axios.get(`${API}/mek/bloklar`, { params: { proje_id: doc.proje_id }, ...auth() }),
      axios.get(`${API}/mek-imalat/is-kalemleri`, { params: { proje_id: doc.proje_id }, ...auth() }),
    ]);
    setBloklar(b.data || []);
    setIsKalemleri(k.data || []);
  })(); }, [doc.proje_id]);

  const blokKatlar = bloklar.find(b => b.id === doc.konum.blok_id)?.katlar || [];

  const update = (patch) => setDoc(d => ({ ...d, ...patch }));
  const updKonum = (patch) => setDoc(d => ({ ...d, konum: { ...d.konum, ...patch } }));
  const updDayanak = (patch) => setDoc(d => ({ ...d, dayanak: { ...d.dayanak, ...patch } }));

  const uploadFoto = async (e, kind = 'tespit_fotograflari') => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    setUploading(true);
    try {
      const uploaded = [];
      for (const f of files) {
        const fd = new FormData(); fd.append('file', f);
        const r = await axios.post(`${API}/mek-ncr/upload-foto`, fd, auth());
        uploaded.push({ url: r.data.url, storage_path: r.data.storage_path });
      }
      setDoc(d => ({ ...d, [kind]: [...(d[kind] || []), ...uploaded] }));
      toast.success('Yüklendi');
    } catch (err) { toast.error('Yükleme hatası'); } finally { setUploading(false); e.target.value = ''; }
  };

  const removeFoto = (kind, idx) => {
    setDoc(d => ({ ...d, [kind]: d[kind].filter((_, i) => i !== idx) }));
  };

  const save = async () => {
    if (!doc.proje_id || !doc.konum.blok_id || !doc.baslik) return toast.error('Proje, blok ve başlık gerekli');
    setSaving(true);
    try {
      if (id) {
        await axios.put(`${API}/mek-ncr/${id}`, doc, auth());
        toast.success('Güncellendi');
      } else {
        const r = await axios.post(`${API}/mek-ncr`, doc, auth());
        toast.success(`Oluşturuldu: ${r.data.uygunsuzluk_no}`);
        nav(`/mek/uygunsuzluk/${r.data.id}`);
      }
    } catch (e) { toast.error('Kaydetme hatası'); } finally { setSaving(false); }
  };

  const kapat = async () => {
    if (!doc.kapanis_aciklamasi) return toast.error('Kapanış açıklaması gerekli');
    setSaving(true);
    try {
      await axios.put(`${API}/mek-ncr/${id}`, { ...doc, durum: 'Kapandi' }, auth());
      toast.success('Uygunsuzluk kapatıldı'); nav('/mek/uygunsuzluk');
    } catch (e) { toast.error('Kapatma hatası'); } finally { setSaving(false); }
  };

  const downloadPdf = async (closure = false) => {
    const r = await axios.get(`${API}/mek-ncr/${id}/pdf${closure ? '?closure=true' : ''}`, { ...auth(), responseType: 'blob' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([r.data]));
    a.download = `${doc.uygunsuzluk_no || id}${closure ? '-kapanis' : ''}.pdf`; a.click();
  };

  const FotoGrid = ({ kind, label }) => (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <Label>{label}</Label>
        <label className="cursor-pointer inline-flex items-center gap-1 px-2 py-1 text-xs bg-slate-100 rounded hover:bg-slate-200" data-testid={`ncr-${kind}-upload`}>
          <Upload className="h-3 w-3" /> Ekle
          <input type="file" accept="image/*" capture="environment" multiple className="hidden" onChange={(e) => uploadFoto(e, kind)} />
        </label>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {(doc[kind] || []).map((f, i) => (
          <div key={i} className="relative group">
            <img src={`${process.env.REACT_APP_BACKEND_URL}${f.url}`} className="w-full h-24 object-cover rounded border" alt="" />
            <button onClick={() => removeFoto(kind, i)} className="absolute top-0.5 right-0.5 p-0.5 bg-red-600 text-white rounded opacity-0 group-hover:opacity-100 transition">
              <X className="h-3 w-3" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );

  return (
    <Layout>
      <div className="max-w-4xl mx-auto p-4 space-y-4" data-testid="ncr-form-page">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Button size="sm" variant="outline" onClick={() => nav('/mek/uygunsuzluk')}><ArrowLeft className="h-4 w-4" /></Button>
            <h1 className="text-xl font-bold">{id ? (doc.uygunsuzluk_no || 'Uygunsuzluk') : 'Yeni Uygunsuzluk'}</h1>
            {doc.durum && <Badge>{doc.durum}</Badge>}
          </div>
          {id && (
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => downloadPdf(false)} data-testid="ncr-dl-tutanak"><Download className="h-4 w-4 mr-1" />Tutanak PDF</Button>
              {doc.durum === 'Kapandi' && <Button variant="outline" size="sm" onClick={() => downloadPdf(true)} data-testid="ncr-dl-kapanis"><Download className="h-4 w-4 mr-1" />Kapanış PDF</Button>}
            </div>
          )}
        </div>

        <Card>
          <CardHeader><CardTitle>Genel Bilgi</CardTitle></CardHeader>
          <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div><Label>Proje *</Label>
              <Select value={doc.proje_id} onValueChange={(v) => update({ proje_id: v })} disabled={!!id}>
                <SelectTrigger data-testid="ncr-proje-sel"><SelectValue placeholder="Proje seç" /></SelectTrigger>
                <SelectContent>{projects.map(p => <SelectItem key={p.id} value={p.id}>{p.proje_adi}</SelectItem>)}</SelectContent>
              </Select></div>
            <div><Label>Önem</Label>
              <Select value={doc.onem} onValueChange={(v) => update({ onem: v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="Dusuk">Düşük</SelectItem>
                  <SelectItem value="Orta">Orta</SelectItem>
                  <SelectItem value="Yuksek">Yüksek</SelectItem>
                  <SelectItem value="IsGuvenligi">İş Güvenliği</SelectItem>
                </SelectContent>
              </Select></div>
            <div className="md:col-span-2"><Label>Başlık *</Label>
              <Input value={doc.baslik} onChange={(e) => update({ baslik: e.target.value })} data-testid="ncr-baslik" />
            </div>
            <div className="md:col-span-2"><Label>Açıklama *</Label>
              <Textarea rows={4} value={doc.aciklama} onChange={(e) => update({ aciklama: e.target.value })} data-testid="ncr-aciklama" />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Konum</CardTitle></CardHeader>
          <CardContent className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div><Label>Blok *</Label>
              <Select value={doc.konum.blok_id} onValueChange={(v) => updKonum({ blok_id: v })}>
                <SelectTrigger data-testid="ncr-blok"><SelectValue placeholder="Blok" /></SelectTrigger>
                <SelectContent>{bloklar.map(b => <SelectItem key={b.id} value={b.id}>{b.blok_adi}</SelectItem>)}</SelectContent>
              </Select></div>
            <div><Label>Kat</Label>
              <Select value={doc.konum.kat_kod || 'none'} onValueChange={(v) => updKonum({ kat_kod: v === 'none' ? '' : v })}>
                <SelectTrigger><SelectValue placeholder="Kat" /></SelectTrigger>
                <SelectContent><SelectItem value="none">(seçme)</SelectItem>{blokKatlar.map(k => <SelectItem key={k.kod} value={k.kod}>{k.ad || k.kod}</SelectItem>)}</SelectContent>
              </Select></div>
            <div><Label>Daire</Label>
              <Input value={doc.konum.daire_no || ''} onChange={(e) => updKonum({ daire_no: e.target.value })} />
            </div>
            <div><Label>İş Kalemi</Label>
              <Select value={doc.konum.is_kalemi_id || 'none'} onValueChange={(v) => updKonum({ is_kalemi_id: v === 'none' ? '' : v })}>
                <SelectTrigger><SelectValue placeholder="İş kalemi" /></SelectTrigger>
                <SelectContent><SelectItem value="none">(seçme)</SelectItem>{isKalemleri.map(k => <SelectItem key={k.id} value={k.id}>{k.ad}</SelectItem>)}</SelectContent>
              </Select></div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Dayanak</CardTitle></CardHeader>
          <CardContent className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div><Label>Tip</Label>
              <Select value={doc.dayanak.tip} onValueChange={(v) => updDayanak({ tip: v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="mahal_listesi">Mahal Listesi</SelectItem>
                  <SelectItem value="teknik_sartname">Teknik Şartname</SelectItem>
                  <SelectItem value="proje">Proje</SelectItem>
                  <SelectItem value="yonetmelik">Yönetmelik</SelectItem>
                  <SelectItem value="diger">Diğer</SelectItem>
                </SelectContent>
              </Select></div>
            <div className="md:col-span-2"><Label>Madde No / Pafta</Label>
              <Input value={doc.dayanak.madde_no || ''} onChange={(e) => updDayanak({ madde_no: e.target.value })} />
            </div>
            <div className="md:col-span-3"><Label>Alıntı Metni</Label>
              <Textarea rows={2} value={doc.dayanak.alinti || ''} onChange={(e) => updDayanak({ alinti: e.target.value })} />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Sorumlu & Termin</CardTitle></CardHeader>
          <CardContent className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div><Label>Sorumlu Firma</Label><Input value={doc.sorumlu_firma || ''} onChange={(e) => update({ sorumlu_firma: e.target.value })} /></div>
            <div><Label>Sorumlu Kişi</Label><Input value={doc.sorumlu_kisi || ''} onChange={(e) => update({ sorumlu_kisi: e.target.value })} /></div>
            <div><Label>Termin Tarihi</Label><Input type="date" value={doc.termin_tarihi || ''} onChange={(e) => update({ termin_tarihi: e.target.value })} data-testid="ncr-termin" /></div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Tespit Fotoğrafları</CardTitle></CardHeader>
          <CardContent><FotoGrid kind="tespit_fotograflari" label="En fazla 6 foto" /></CardContent>
        </Card>

        {id && (
          <Card>
            <CardHeader><CardTitle>Durum / Kapanış</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              <div><Label>Durum</Label>
                <Select value={doc.durum} onValueChange={(v) => update({ durum: v })}>
                  <SelectTrigger data-testid="ncr-durum-sel"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Acik">Açık</SelectItem>
                    <SelectItem value="Duzeltiliyor">Düzeltiliyor</SelectItem>
                    <SelectItem value="KontrolBekliyor">Kontrol Bekliyor</SelectItem>
                    <SelectItem value="Kapandi">Kapandı</SelectItem>
                  </SelectContent>
                </Select></div>
              <div><Label>Kapanış Açıklaması</Label>
                <Textarea rows={3} value={doc.kapanis_aciklamasi || ''} onChange={(e) => update({ kapanis_aciklamasi: e.target.value })} data-testid="ncr-kapanis-aciklama" />
              </div>
              <FotoGrid kind="kapanis_fotograflari" label="Kapanış Fotoğrafları" />
              <Button onClick={kapat} disabled={doc.durum === 'Kapandi'} className="bg-emerald-600 hover:bg-emerald-700 text-white" data-testid="ncr-kapat-btn">
                <CheckCircle2 className="h-4 w-4 mr-1" />Uygunsuzluğu Kapat
              </Button>
            </CardContent>
          </Card>
        )}

        <FormEylemCubugu masaustuClassName="justify-end md:pb-6">
          <Button variant="outline" onClick={() => nav('/mek/uygunsuzluk')}>İptal</Button>
          <Button onClick={save} disabled={saving} data-testid="ncr-save">
            {saving ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Save className="h-4 w-4 mr-1" />}Kaydet
          </Button>
        </FormEylemCubugu>
      </div>
    </Layout>
  );
}
