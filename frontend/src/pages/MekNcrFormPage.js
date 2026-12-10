import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import Layout from '@/components/Layout';
import FormEylemCubugu from '@/components/mobil/FormEylemCubugu';
import KimlikliGorsel from '@/components/KimlikliGorsel';
import axios from 'axios';
import { cachedGet } from '@/services/offlineReadApi';
import OnbellekRozeti from '@/components/OnbellekRozeti';
import OnlineOnlyButton from '@/components/OnlineOnlyButton';
import { offlineAwareRequest } from '@/services/offlineAwareApi';
import { fotoYukleVeyaBekle, fotolariAyir } from '@/services/bekleyenFoto';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import FotoSec from '@/components/FotoSec';
import { ArrowLeft, Save, Trash2, X, Download, CheckCircle2, Loader2, Camera, ImagePlus } from 'lucide-react';
import useTamEkranGorunum from '@/hooks/useTamEkranGorunum';

// Mobil önem seçimi: renkli düğmeler
const ONEM_SECENEKLERI = [
  { v: 'Dusuk', ad: 'Düşük', renk: 'border-slate-400 bg-slate-100 text-slate-800', secili: 'bg-slate-600 text-white border-slate-600' },
  { v: 'Orta', ad: 'Orta', renk: 'border-amber-400 bg-amber-50 text-amber-900', secili: 'bg-amber-500 text-white border-amber-500' },
  { v: 'Yuksek', ad: 'Yüksek', renk: 'border-orange-400 bg-orange-50 text-orange-900', secili: 'bg-orange-600 text-white border-orange-600' },
  { v: 'IsGuvenligi', ad: 'İş Güvenliği', renk: 'border-red-400 bg-red-50 text-red-900', secili: 'bg-red-700 text-white border-red-700' },
];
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
  // Yeni NCR için istemci kimliği: çevrimdışı kuyruktan tekrar gönderimde çift kayıt oluşmaz
  const yeniKimlik = useRef(null);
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
    const r = await cachedGet('/api/projeler'); setProjects(r.data || []);
  })(); }, []);

  useEffect(() => { if (!id) return; (async () => {
    let r;
    try { r = await cachedGet(`/api/mek-ncr/${id}`, { tekil: true }); }
    catch (e) { toast.error(e.code === 'CEVRIMDISI_YOK' ? e.message : 'Uygunsuzluk yüklenemedi'); return; }
    const { yerelDegisikligiUygula } = await import('@/services/offlineDB');
    const veri = await yerelDegisikligiUygula('mek_ncr', id, r.data);
    setDoc({ ...veri, dayanak: veri.dayanak || { tip: 'mahal_listesi', madde_no: '', alinti: '' } });
  })(); }, [id]);

  useEffect(() => { if (!doc.proje_id) return; (async () => {
    const [b, k] = await Promise.all([
      cachedGet('/api/mek/bloklar', { params: { proje_id: doc.proje_id } }),
      cachedGet('/api/mek-imalat/is-kalemleri', { params: { proje_id: doc.proje_id } }),
    ]);
    setBloklar(b.data || []);
    setIsKalemleri(k.data || []);
  })(); }, [doc.proje_id]);

  const blokKatlar = bloklar.find(b => b.id === doc.konum.blok_id)?.katlar || [];

  const update = (patch) => setDoc(d => ({ ...d, ...patch }));
  const updKonum = (patch) => setDoc(d => ({ ...d, konum: { ...d.konum, ...patch } }));
  const updDayanak = (patch) => setDoc(d => ({ ...d, dayanak: { ...d.dayanak, ...patch } }));

  useTamEkranGorunum(); // mobilde alt menü gizlenir: form tam ekran, Kaydet altta sabit
  const uploadFoto = async (e, kind = 'tespit_fotograflari') => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    setUploading(true);
    try {
      const uploaded = [];
      for (const f of files) {
        // Çevrimdışıysa fotoğraf cihazda bekler; NCR ile birlikte kuyruğa girer
        uploaded.push(await fotoYukleVeyaBekle('/mek-ncr/upload-foto', f));
      }
      setDoc(d => ({ ...d, [kind]: [...(d[kind] || []), ...uploaded] }));
      toast.success(uploaded.some((u) => u._bekleyen) ? 'Çevrimdışı: fotoğraf internet gelince yüklenecek' : 'Yüklendi');
    } catch (err) { toast.error('Yükleme hatası'); } finally { setUploading(false); e.target.value = ''; }
  };

  const removeFoto = (kind, idx) => {
    setDoc(d => ({ ...d, [kind]: d[kind].filter((_, i) => i !== idx) }));
  };

  const save = async () => {
    if (!doc.proje_id || !doc.konum.blok_id || !doc.baslik) return toast.error('Proje, blok ve başlık gerekli');
    setSaving(true);
    try {
      const sonuc = await gonder(id ? 'update' : 'create', doc);
      if (sonuc.conflict) {
        toast.warning('Bu NCR başka yerde değiştirilmiş — hangi sürümün geçerli olacağını seçin');
      } else if (sonuc.queued) {
        toast.success('Çevrimdışı kaydedildi — internet gelince gönderilecek');
        nav('/mek/uygunsuzluk');
      } else if (id) {
        // Yeni updated_at: aynı oturumdaki sonraki kayıt kendi değişikliğiyle çakışmasın
        if (sonuc.data?.updated_at) setDoc((d) => ({ ...d, updated_at: sonuc.data.updated_at }));
        toast.success('Güncellendi');
      } else {
        toast.success(`Oluşturuldu: ${sonuc.data.uygunsuzluk_no}`);
        nav(`/mek/uygunsuzluk/${sonuc.data.id}`);
      }
    } catch (e) { toast.error(e.response?.data?.detail || 'Kaydetme hatası'); } finally { setSaving(false); }
  };

  // NCR yazma: çevrimiçiyse doğrudan, değilse kuyruk (sync 'mek_ncr'). Bekleyen fotoğraflar
  // ilgili alana (tespit / kapanış) eklenmek üzere işlemle birlikte bekletilir.
  const gonder = async (action, veri) => {
    const tespit = fotolariAyir(veri.tespit_fotograflari, { uploadUrl: '/mek-ncr/upload-foto', field: 'tespit_fotograflari' });
    const kapanis = fotolariAyir(veri.kapanis_fotograflari, { uploadUrl: '/mek-ncr/upload-foto', field: 'kapanis_fotograflari' });
    if (action === 'create' && !yeniKimlik.current) yeniKimlik.current = crypto.randomUUID();
    const kayitId = action === 'create' ? yeniKimlik.current : id;
    return offlineAwareRequest({
      method: action === 'create' ? 'POST' : 'PUT',
      url: action === 'create' ? '/mek-ncr' : `/mek-ncr/${id}`,
      entity: 'mek_ncr',
      action,
      base_updated_at: action === 'update' ? veri.updated_at : undefined,
      files: [...tespit.files, ...kapanis.files],
      data: { ...veri, id: kayitId, tespit_fotograflari: tespit.yuklenmis, kapanis_fotograflari: kapanis.yuklenmis },
    });
  };

  const kapat = async () => {
    if (!doc.kapanis_aciklamasi) return toast.error('Kapanış açıklaması gerekli');
    setSaving(true);
    try {
      const sonuc = await gonder('update', { ...doc, durum: 'Kapandi' });
      if (sonuc.conflict) { toast.warning('Bu NCR başka yerde değiştirilmiş — hangi sürümün geçerli olacağını seçin'); return; }
      toast.success(sonuc.queued ? 'Çevrimdışı kapatıldı — internet gelince gönderilecek' : 'Uygunsuzluk kapatıldı');
      nav('/mek/uygunsuzluk');
    } catch (e) { toast.error(e.response?.data?.detail || 'Kapatma hatası'); } finally { setSaving(false); }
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
        <FotoSec kucuk multiple disabled={uploading} testId={`ncr-${kind}-upload`} onFiles={(d) => uploadFoto({ target: { files: d } }, kind)} />
      </div>
      <div className="grid grid-cols-3 gap-2">
        {(doc[kind] || []).map((f, i) => (
          <div key={i} className="relative group">
            {f._bekleyen
              ? <img src={f.onizleme} className="w-full h-24 object-cover rounded border" alt="" />
              : <KimlikliGorsel yol={f.url} className="w-full h-24 object-cover rounded border" alt="" />}
            {f._bekleyen && <span className="absolute bottom-1 left-1 text-xs bg-amber-100 text-amber-900 rounded px-1">Bekliyor</span>}
            <button onClick={() => removeFoto(kind, i)} aria-label={`Fotoğraf ${i + 1} kaldır`} className="absolute top-0.5 right-0.5 p-0.5 bg-red-600 text-white rounded opacity-0 group-hover:opacity-100 transition max-md:opacity-100 max-md:p-2 max-md:rounded-full">
              <X className="h-3 w-3 max-md:h-4 max-md:w-4" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );

  return (
    <Layout>
      <div className="max-w-4xl mx-auto p-4 space-y-4" data-testid="ncr-form-page">
        <div className="flex items-center justify-between max-md:flex-wrap max-md:gap-2">
          <div className="flex items-center gap-2 max-md:flex-wrap">
            <Button size="sm" variant="outline" aria-label="Listeye dön" onClick={() => nav('/mek/uygunsuzluk')}><ArrowLeft className="h-4 w-4" /></Button>
            <h1 className="text-xl font-bold">{id ? (doc.uygunsuzluk_no || 'Uygunsuzluk') : 'Yeni Uygunsuzluk'}</h1>
            <OnbellekRozeti />
            {doc.durum && <Badge>{doc.durum}</Badge>}
          </div>
          {id && (
            <div className="flex gap-2">
              <OnlineOnlyButton variant="outline" size="sm" onClick={() => downloadPdf(false)} data-testid="ncr-dl-tutanak"><Download className="h-4 w-4 mr-1" />Tutanak PDF</OnlineOnlyButton>
              {doc.durum === 'Kapandi' && <OnlineOnlyButton variant="outline" size="sm" onClick={() => downloadPdf(true)} data-testid="ncr-dl-kapanis"><Download className="h-4 w-4 mr-1" />Kapanış PDF</OnlineOnlyButton>}
            </div>
          )}
        </div>

        {/* Mobil: en üstte büyük kamera düğmesi */}
        <div className="md:hidden space-y-2" data-testid="ncr-kamera-mobil">
          <label className={`flex h-16 w-full cursor-pointer items-center justify-center gap-3 rounded-xl bg-cyan-700 text-lg font-semibold text-white shadow active:bg-cyan-800 ${uploading || (doc.tespit_fotograflari || []).length >= 6 ? 'opacity-60 pointer-events-none' : ''}`}>
            {uploading ? <Loader2 className="h-7 w-7 animate-spin" /> : <Camera className="h-7 w-7" />}
            Fotoğraf çek ({(doc.tespit_fotograflari || []).length}/6)
            <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => uploadFoto(e, 'tespit_fotograflari')} data-testid="ncr-kamera-input" />
          </label>
          <label className={`flex min-h-dokunma w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-cyan-700 text-base font-medium text-cyan-800 ${uploading || (doc.tespit_fotograflari || []).length >= 6 ? 'opacity-60 pointer-events-none' : ''}`}>
            <ImagePlus className="h-5 w-5" />Galeriden seç
            <input type="file" accept="image/*" multiple className="sr-only" onChange={(e) => uploadFoto(e, 'tespit_fotograflari')} data-testid="ncr-galeri-input" />
          </label>
          {(doc.tespit_fotograflari || []).length > 0 && (
            <div className="flex gap-2 overflow-x-auto pb-1">
              {(doc.tespit_fotograflari || []).map((f, i) => (
                f._bekleyen
                  ? <img key={i} src={f.onizleme} alt={`Tespit fotoğrafı ${i + 1}`} className="h-16 w-16 shrink-0 rounded border object-cover" />
                  : <KimlikliGorsel key={i} yol={f.url} alt={`Tespit fotoğrafı ${i + 1}`} className="h-16 w-16 shrink-0 rounded border object-cover" />
              ))}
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
            <div className="md:hidden" role="radiogroup" aria-label="Önem">
              <Label>Önem</Label>
              <div className="mt-1 grid grid-cols-2 gap-2">
                {ONEM_SECENEKLERI.map((o) => (
                  <button key={o.v} type="button" role="radio" aria-checked={doc.onem === o.v} onClick={() => update({ onem: o.v })}
                    className={`min-h-dokunma rounded-lg border-2 px-3 text-base font-semibold ${doc.onem === o.v ? o.secili : o.renk}`}
                    data-testid={`ncr-onem-${o.v}`}>{o.ad}</button>
                ))}
              </div>
            </div>
            <div className="max-md:hidden"><Label>Önem</Label>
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
