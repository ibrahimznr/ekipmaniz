import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import Layout from '@/components/Layout';
import axios from 'axios';
import { cachedGet } from '@/services/offlineReadApi';
import OnbellekRozeti from '@/components/OnbellekRozeti';
import OnlineOnlyButton from '@/components/OnlineOnlyButton';
import { offlineAwareRequest } from '@/services/offlineAwareApi';
import KimlikliGorsel from '@/components/KimlikliGorsel';
import { fotoYukleVeyaBekle, fotolariAyir } from '@/services/bekleyenFoto';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ArrowLeft, Save, Upload, X, AlertCircle, Download, Loader2 } from 'lucide-react';
import { toast } from 'sonner';

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;
const auth = () => ({ headers: { Authorization: `Bearer ${localStorage.getItem('token')}` } });

export default function MekTestFormPage() {
  const nav = useNavigate();
  const { id } = useParams();
  const [sp] = useSearchParams();
  const [projects, setProjects] = useState([]);
  const [sablonlar, setSablonlar] = useState([]);
  const [bloklar, setBloklar] = useState([]);
  const [ekipmanlar, setEkipmanlar] = useState([]);
  const [saving, setSaving] = useState(false);
  const yeniKimlik = useRef(null); // yeni test için istemci kimliği (çevrimdışı tekrar gönderimde tekil)
  const [doc, setDoc] = useState({
    proje_id: sp.get('proje') || '',
    sablon_id: '',
    konum: { blok_id: '', kat_kod: '', daire_no: '', kolon_adi: '' },
    tarih: new Date().toISOString().slice(0, 10),
    test_basinci: '',
    bekleme_sure_dk: '',
    baslangic_basinci: '',
    bitis_basinci: '',
    manometre_ekipman_id: '',
    manometre_seri_no: '',
    kalibrasyon_tarihi: '',
    akiskan: 'su',
    cevaplar: [],
    sonuc: '',
    aciklama: '',
    fotograflar: [],
  });

  useEffect(() => { (async () => {
    const [p, s, e] = await Promise.all([
      cachedGet('/api/projeler'),
      cachedGet('/api/mek-test/sablonlar'),
      cachedGet('/api/raporlar').catch(() => ({ data: [] })),
    ]);
    setProjects(p.data || []); setSablonlar(s.data || []);
    const ek = Array.isArray(e.data) ? e.data : (e.data?.raporlar || []);
    setEkipmanlar(ek);
  })(); }, []);

  useEffect(() => { if (id) { (async () => {
    let r;
    try { r = await cachedGet(`/api/mek-test/kayitlar/${id}`, { tekil: true }); }
    catch (e) { toast.error(e.code === 'CEVRIMDISI_YOK' ? e.message : 'Test yüklenemedi'); return; }
    const { yerelDegisikligiUygula } = await import('@/services/offlineDB');
    const veri = await yerelDegisikligiUygula('mek_test_kayit', id, r.data);
    setDoc({ ...veri,
      test_basinci: veri.test_basinci ?? '', bekleme_sure_dk: veri.bekleme_sure_dk ?? '',
      baslangic_basinci: veri.baslangic_basinci ?? '', bitis_basinci: veri.bitis_basinci ?? '',
    });
  })(); } }, [id]);

  useEffect(() => { if (!doc.proje_id) return; (async () => {
    const r = await cachedGet('/api/mek/bloklar', { params: { proje_id: doc.proje_id } });
    setBloklar(r.data || []);
  })(); }, [doc.proje_id]);

  const sablon = sablonlar.find(s => s.id === doc.sablon_id);
  const blokKatlar = bloklar.find(b => b.id === doc.konum.blok_id)?.katlar || [];

  // Şablon seçildikçe boş cevap listesi oluştur
  useEffect(() => {
    if (!sablon || id) return;
    setDoc(d => ({ ...d, cevaplar: (sablon.kontrol_maddeleri || []).map(m => ({ kod: m.kod, cevap: '', aciklama: '' })) }));
  }, [doc.sablon_id]);

  const update = (patch) => setDoc(d => ({ ...d, ...patch }));
  const updKonum = (patch) => setDoc(d => ({ ...d, konum: { ...d.konum, ...patch } }));

  // Ekipman seçildiğinde manometre bilgisi doldur ve kalibrasyon geçmişse uyar
  const chooseEkipman = (eid) => {
    const e = ekipmanlar.find(x => x.id === eid);
    if (!e) return update({ manometre_ekipman_id: '' });
    const bugun = new Date().toISOString().slice(0, 10);
    const k_tar = e.kalibrasyon_tarihi || e.gelecek_kalibrasyon || null;
    update({
      manometre_ekipman_id: eid,
      manometre_seri_no: e.seri_no || e.serial_no || '',
      kalibrasyon_tarihi: k_tar || '',
    });
    if (k_tar && k_tar < bugun) {
      toast.error(`⚠ Bu ekipmanın kalibrasyon tarihi (${k_tar}) geçmiş! Dikkat.`);
    }
  };

  const uploadFoto = async (e) => {
    const files = Array.from(e.target.files || []);
    let bekleyen = false;
    try {
      for (const f of files) {
        // Çevrimdışıysa fotoğraf cihazda bekler; test kaydıyla birlikte kuyruğa girer
        const foto = await fotoYukleVeyaBekle('/mek-ncr/upload-foto', f);
        bekleyen = bekleyen || !!foto._bekleyen;
        setDoc(d => ({ ...d, fotograflar: [...(d.fotograflar || []), foto] }));
      }
      toast.success(bekleyen ? 'Çevrimdışı: fotoğraf internet gelince yüklenecek' : 'Yüklendi');
    } catch (err) { toast.error('Yükleme hatası'); }
    e.target.value = '';
  };

  const removeFoto = (idx) => setDoc(d => ({ ...d, fotograflar: d.fotograflar.filter((_, i) => i !== idx) }));

  const save = async () => {
    if (!doc.proje_id || !doc.sablon_id || !doc.konum.blok_id) return toast.error('Proje, şablon ve blok gerekli');
    setSaving(true);
    try {
      const payload = { ...doc,
        test_basinci: doc.test_basinci === '' ? null : parseFloat(doc.test_basinci),
        bekleme_sure_dk: doc.bekleme_sure_dk === '' ? null : parseInt(doc.bekleme_sure_dk),
        baslangic_basinci: doc.baslangic_basinci === '' ? null : parseFloat(doc.baslangic_basinci),
        bitis_basinci: doc.bitis_basinci === '' ? null : parseFloat(doc.bitis_basinci),
      };
      const { yuklenmis, files } = fotolariAyir(payload.fotograflar, { uploadUrl: '/mek-ncr/upload-foto', field: 'fotograflar' });
      if (!id && !yeniKimlik.current) yeniKimlik.current = crypto.randomUUID();
      const sonuc = await offlineAwareRequest({
        method: id ? 'PUT' : 'POST',
        url: id ? `/mek-test/kayitlar/${id}` : '/mek-test/kayitlar',
        entity: 'mek_test_kayit',
        action: id ? 'update' : 'create',
        // Okunduğu andaki updated_at: arada başka yerde değiştiyse çakışma ekranı açılır (O4)
        base_updated_at: id ? (doc.updated_at ?? null) : undefined,
        files,
        data: { ...payload, id: id || yeniKimlik.current, fotograflar: yuklenmis },
      });
      if (sonuc.conflict) { toast.warning('Bu test başka yerde değiştirilmiş — hangi sürümün geçerli olacağını seçin'); }
      else if (sonuc.queued) { toast.success('Çevrimdışı kaydedildi — internet gelince gönderilecek'); nav('/mek/testler'); }
      else if (id) {
        if (sonuc.data?.updated_at) setDoc((d) => ({ ...d, updated_at: sonuc.data.updated_at }));
        toast.success('Güncellendi');
      }
      else { toast.success('Oluşturuldu'); nav(`/mek/test/${sonuc.data.id}`); }
    } catch (e) { toast.error(e.response?.data?.detail || 'Hata'); } finally { setSaving(false); }
  };

  const toNcr = async () => {
    try {
      const r = await axios.post(`${API}/mek-test/kayitlar/${id}/to-ncr`, { onem: 'Yuksek' }, auth());
      toast.success(`Uygunsuzluk açıldı: ${r.data.uygunsuzluk_no}`);
      nav(`/mek/uygunsuzluk/${r.data.id}`);
    } catch (e) { toast.error('NCR oluşturma hatası'); }
  };

  const downloadPdf = async () => {
    const r = await axios.get(`${API}/mek-test/kayitlar/${id}/pdf`, { ...auth(), responseType: 'blob' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([r.data]));
    a.download = `test_${id.slice(0, 8)}.pdf`; a.click();
  };

  return (
    <Layout>
      <div className="max-w-4xl mx-auto p-4 space-y-4" data-testid="test-form-page">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Button size="sm" variant="outline" onClick={() => nav('/mek/testler')}><ArrowLeft className="h-4 w-4" /></Button>
            <h1 className="text-xl font-bold">{id ? 'Test Kaydı' : 'Yeni Test'}</h1>
            <OnbellekRozeti />
            {doc.sonuc && <Badge className={doc.sonuc === 'Uygun' ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'}>{doc.sonuc}</Badge>}
          </div>
          {id && (
            <div className="flex gap-2">
              <OnlineOnlyButton variant="outline" size="sm" onClick={downloadPdf}><Download className="h-4 w-4 mr-1" />PDF</OnlineOnlyButton>
              {doc.sonuc === 'UygunDegil' && <OnlineOnlyButton variant="destructive" size="sm" onClick={toNcr} data-testid="test-to-ncr-btn"><AlertCircle className="h-4 w-4 mr-1" />Uygunsuzluk Aç</OnlineOnlyButton>}
            </div>
          )}
        </div>

        <Card>
          <CardHeader><CardTitle>Temel Bilgi</CardTitle></CardHeader>
          <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div><Label>Proje *</Label>
              <Select value={doc.proje_id} onValueChange={(v) => update({ proje_id: v })} disabled={!!id}>
                <SelectTrigger><SelectValue placeholder="Proje" /></SelectTrigger>
                <SelectContent>{projects.map(p => <SelectItem key={p.id} value={p.id}>{p.proje_adi}</SelectItem>)}</SelectContent>
              </Select></div>
            <div><Label>Şablon *</Label>
              <Select value={doc.sablon_id} onValueChange={(v) => update({ sablon_id: v })} disabled={!!id}>
                <SelectTrigger data-testid="test-sablon"><SelectValue placeholder="Şablon" /></SelectTrigger>
                <SelectContent>{sablonlar.map(s => <SelectItem key={s.id} value={s.id}>{s.ad}</SelectItem>)}</SelectContent>
              </Select></div>
            <div><Label>Tarih</Label><Input type="date" value={doc.tarih} onChange={(e) => update({ tarih: e.target.value })} /></div>
            <div><Label>Sonuç</Label>
              <Select value={doc.sonuc || 'none'} onValueChange={(v) => update({ sonuc: v === 'none' ? '' : v })}>
                <SelectTrigger data-testid="test-sonuc"><SelectValue placeholder="Sonuç" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">(henüz)</SelectItem>
                  <SelectItem value="Uygun">Uygun</SelectItem>
                  <SelectItem value="UygunDegil">Uygun Değil</SelectItem>
                </SelectContent>
              </Select></div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Konum</CardTitle></CardHeader>
          <CardContent className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div><Label>Blok *</Label>
              <Select value={doc.konum.blok_id} onValueChange={(v) => updKonum({ blok_id: v })}>
                <SelectTrigger data-testid="test-blok"><SelectValue placeholder="Blok" /></SelectTrigger>
                <SelectContent>{bloklar.map(b => <SelectItem key={b.id} value={b.id}>{b.blok_adi}</SelectItem>)}</SelectContent>
              </Select></div>
            <div><Label>Kat</Label>
              <Select value={doc.konum.kat_kod || 'none'} onValueChange={(v) => updKonum({ kat_kod: v === 'none' ? '' : v })}>
                <SelectTrigger><SelectValue placeholder="Kat" /></SelectTrigger>
                <SelectContent><SelectItem value="none">(seçme)</SelectItem>{blokKatlar.map(k => <SelectItem key={k.kod} value={k.kod}>{k.ad || k.kod}</SelectItem>)}</SelectContent>
              </Select></div>
            <div><Label>Daire</Label><Input value={doc.konum.daire_no || ''} onChange={(e) => updKonum({ daire_no: e.target.value })} /></div>
            <div><Label>Kolon</Label><Input value={doc.konum.kolon_adi || ''} onChange={(e) => updKonum({ kolon_adi: e.target.value })} /></div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Test Değerleri</CardTitle></CardHeader>
          <CardContent className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div><Label>Test Basıncı (bar)</Label><Input type="number" step="0.1" value={doc.test_basinci} onChange={(e) => update({ test_basinci: e.target.value })} data-testid="test-basinc" /></div>
            <div><Label>Bekleme (dk)</Label><Input type="number" value={doc.bekleme_sure_dk} onChange={(e) => update({ bekleme_sure_dk: e.target.value })} /></div>
            <div><Label>Başlangıç (bar)</Label><Input type="number" step="0.1" value={doc.baslangic_basinci} onChange={(e) => update({ baslangic_basinci: e.target.value })} /></div>
            <div><Label>Bitiş (bar)</Label><Input type="number" step="0.1" value={doc.bitis_basinci} onChange={(e) => update({ bitis_basinci: e.target.value })} data-testid="test-bitis-basinc" /></div>
            <div><Label>Akışkan</Label>
              <Select value={doc.akiskan} onValueChange={(v) => update({ akiskan: v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="su">Su</SelectItem><SelectItem value="hava">Hava</SelectItem></SelectContent>
              </Select></div>
            <div className="md:col-span-3"><Label>Manometre (Ekipman)</Label>
              <Select value={doc.manometre_ekipman_id || 'none'} onValueChange={(v) => chooseEkipman(v === 'none' ? '' : v)}>
                <SelectTrigger data-testid="test-manometre"><SelectValue placeholder="Ekipman seç veya boş bırak" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">(seçme)</SelectItem>
                  {ekipmanlar.slice(0, 50).map(e => <SelectItem key={e.id} value={e.id}>{e.ekipman_adi || e.rapor_no || e.id.slice(0, 8)} {e.kalibrasyon_tarihi ? `(${e.kalibrasyon_tarihi})` : ''}</SelectItem>)}
                </SelectContent>
              </Select></div>
            <div><Label>Seri No</Label><Input value={doc.manometre_seri_no || ''} onChange={(e) => update({ manometre_seri_no: e.target.value })} /></div>
            <div><Label>Kalibrasyon Tarihi</Label><Input type="date" value={doc.kalibrasyon_tarihi || ''} onChange={(e) => update({ kalibrasyon_tarihi: e.target.value })} /></div>
          </CardContent>
        </Card>

        {sablon && sablon.kontrol_maddeleri?.length > 0 && (
          <Card>
            <CardHeader><CardTitle>Kontrol Listesi</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              {sablon.kontrol_maddeleri.map((m, idx) => {
                const c = (doc.cevaplar || []).find(x => x.kod === m.kod) || { cevap: '', aciklama: '' };
                const setC = (patch) => setDoc(d => ({
                  ...d, cevaplar: (d.cevaplar || []).some(x => x.kod === m.kod)
                    ? d.cevaplar.map(x => x.kod === m.kod ? { ...x, ...patch } : x)
                    : [...(d.cevaplar || []), { kod: m.kod, ...patch }],
                }));
                return (
                  <div key={m.kod} className="flex items-center gap-2 border p-2 rounded">
                    <span className="font-mono text-xs w-10">{m.kod}</span>
                    <span className="flex-1 text-sm">{m.metin}</span>
                    <div className="flex gap-1">
                      <Button size="sm" variant={c.cevap === 'evet' ? 'default' : 'outline'} onClick={() => setC({ cevap: 'evet' })} data-testid={`cl-${m.kod}-evet`}>Evet</Button>
                      <Button size="sm" variant={c.cevap === 'hayir' ? 'destructive' : 'outline'} onClick={() => setC({ cevap: 'hayir' })} data-testid={`cl-${m.kod}-hayir`}>Hayır</Button>
                    </div>
                  </div>
                );
              })}
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader><CardTitle>Fotoğraflar & Açıklama</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <div className="flex items-center justify-between">
              <Label>Fotoğraflar</Label>
              <label className="cursor-pointer inline-flex items-center gap-1 px-2 py-1 text-xs bg-slate-100 rounded hover:bg-slate-200">
                <Upload className="h-3 w-3" /> Yükle
                <input type="file" accept="image/*" capture="environment" multiple className="hidden" onChange={uploadFoto} />
              </label>
            </div>
            <div className="grid grid-cols-3 md:grid-cols-6 gap-2">
              {(doc.fotograflar || []).map((f, i) => (
                <div key={i} className="relative group">
                  {f._bekleyen
                    ? <img src={f.onizleme} className="w-full h-20 object-cover rounded border" alt="" />
                    : <KimlikliGorsel yol={f.url} className="w-full h-20 object-cover rounded border" alt="" />}
                  <button onClick={() => removeFoto(i)} className="absolute top-0.5 right-0.5 p-0.5 bg-red-600 text-white rounded"><X className="h-3 w-3" /></button>
                </div>
              ))}
            </div>
            <div><Label>Açıklama</Label><Textarea rows={2} value={doc.aciklama || ''} onChange={(e) => update({ aciklama: e.target.value })} /></div>
          </CardContent>
        </Card>

        <div className="flex justify-end gap-2 pb-6">
          <Button variant="outline" onClick={() => nav('/mek/testler')}>İptal</Button>
          <Button onClick={save} disabled={saving} data-testid="test-save">
            {saving ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Save className="h-4 w-4 mr-1" />}Kaydet
          </Button>
        </div>
      </div>
    </Layout>
  );
}
