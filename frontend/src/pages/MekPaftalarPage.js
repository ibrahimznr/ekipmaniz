import React, { useEffect, useMemo, useState, useRef } from 'react';
import Layout from '@/components/Layout';
import axios from 'axios';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import { Plus, Trash2, Upload, FileText, Download, Eye, History, Layers, WifiOff } from 'lucide-react';
import { listCachedKeys } from '@/lib/dxfCache';
import { useNavigate } from 'react-router-dom';
import { cachedGet } from '@/services/offlineReadApi';
import FromCacheNote from '@/components/FromCacheNote';
import OnlineOnlyButton from '@/components/OnlineOnlyButton';

const API = process.env.REACT_APP_BACKEND_URL;

const DISIPLIN_OPTIONS = [
  { key: 'sihhi', label: 'Sıhhi Tesisat' },
  { key: 'isitma', label: 'Isıtma' },
  { key: 'havalandirma', label: 'Havalandırma' },
  { key: 'yangin', label: 'Yangın' },
  { key: 'dogalgaz', label: 'Doğalgaz' },
  { key: 'vaziyet', label: 'Vaziyet/Altyapı' },
  { key: 'detaylar', label: 'Detaylar' },
  { key: 'mahal', label: 'Mahal Listesi/Şartname' },
  { key: 'diger', label: 'Diğer' },
];
const DL = Object.fromEntries(DISIPLIN_OPTIONS.map(d => [d.key, d.label]));

const authHeader = () => {
  const t = localStorage.getItem('token');
  return t ? { Authorization: `Bearer ${t}` } : {};
};

export default function MekPaftalarPage() {
  const nav = useNavigate();
  const [projeler, setProjeler] = useState([]);
  const [bloklar, setBloklar] = useState([]);
  const [projectId, setProjectId] = useState('');
  const [blokFilter, setBlokFilter] = useState('__all__');
  const [disiplinFilter, setDisiplinFilter] = useState('__all__');
  const [q, setQ] = useState('');
  const [tumPaftalar, setTumPaftalar] = useState([]);
  const [loading, setLoading] = useState(false);
  const [onbellek, setOnbellek] = useState(null); // { fetchedAt } çevrimdışı gösterimde
  const [cihazdakiler, setCihazdakiler] = useState(() => new Set()); // "paftaId::revNo" — çevrimdışı açılabilir

  // Dialogs
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({ pafta_adi: '', pafta_no: '', disiplin: 'sihhi', blok_idleri: [] });

  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadTarget, setUploadTarget] = useState(null);
  const [uploadFile, setUploadFile] = useState(null);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadBusy, setUploadBusy] = useState(false);
  const [uploadAciklama, setUploadAciklama] = useState('');
  const fileInputRef = useRef();

  useEffect(() => { loadProjects(); }, []);
  useEffect(() => { listCachedKeys().then((k) => setCihazdakiler(new Set(k))).catch(() => {}); }, [tumPaftalar]);
  useEffect(() => { if (projectId) { loadBloks(); loadPaftalar(); } }, [projectId]);

  // Okumalar çevrimdışı önbellekli (kullanıcı+firma anahtarlı readCache). Pafta listesi proje bazında
  // tek seferde alınır, filtreler istemcide uygulanır: çevrimdışıyken her filtre birleşimi çalışır.
  const loadProjects = async () => {
    try {
      const r = await cachedGet('/api/projeler');
      const liste = Array.isArray(r.data) ? r.data : [];
      setProjeler(liste);
      if (liste.length) setProjectId(liste[0].id);
    } catch (e) { toast.error('Projeler yüklenemedi'); }
  };
  const loadBloks = async () => {
    try {
      const r = await cachedGet('/api/mek/bloklar', { params: { proje_id: projectId } });
      setBloklar(Array.isArray(r.data) ? r.data : []);
    } catch (e) { toast.error('Bloklar yüklenemedi'); }
  };
  const loadPaftalar = async () => {
    setLoading(true);
    try {
      const r = await cachedGet('/api/mek/paftalar', { params: { proje_id: projectId } });
      setTumPaftalar(Array.isArray(r.data) ? r.data : []);
      setOnbellek(r.fromCache ? { fetchedAt: r.fetched_at } : null);
    } catch (e) { toast.error('Paftalar yüklenemedi'); }
    finally { setLoading(false); }
  };

  const paftalar = useMemo(() => {
    const ara = q.trim().toLocaleLowerCase('tr');
    return tumPaftalar.filter((p) =>
      (blokFilter === '__all__' || (p.blok_idleri || []).includes(blokFilter)) &&
      (disiplinFilter === '__all__' || p.disiplin === disiplinFilter) &&
      (!ara || `${p.pafta_adi || ''} ${p.pafta_no || ''}`.toLocaleLowerCase('tr').includes(ara)));
  }, [tumPaftalar, blokFilter, disiplinFilter, q]);

  const createPafta = async () => {
    if (!form.pafta_adi.trim()) return toast.error('Pafta adı zorunlu');
    try {
      await axios.post(`${API}/api/mek/paftalar`, { ...form, proje_id: projectId }, { headers: authHeader() });
      toast.success('Pafta oluşturuldu');
      setCreateOpen(false);
      setForm({ pafta_adi: '', pafta_no: '', disiplin: 'sihhi', blok_idleri: [] });
      loadPaftalar();
    } catch (e) { toast.error(e.response?.data?.detail || 'Oluşturulamadı'); }
  };

  const toggleBlokInForm = (bid) => {
    setForm(f => {
      const exists = f.blok_idleri.includes(bid);
      return { ...f, blok_idleri: exists ? f.blok_idleri.filter(x => x !== bid) : [...f.blok_idleri, bid] };
    });
  };

  const openUpload = (p) => {
    setUploadTarget(p);
    setUploadFile(null);
    setUploadProgress(0);
    setUploadAciklama('');
    setUploadOpen(true);
  };

  const doUpload = async () => {
    if (!uploadFile) return toast.error('Dosya seçin');
    const fd = new FormData();
    fd.append('file', uploadFile);
    if (uploadAciklama) fd.append('aciklama', uploadAciklama);
    setUploadBusy(true);
    setUploadProgress(0);
    try {
      await axios.post(`${API}/api/mek/paftalar/${uploadTarget.id}/rev`, fd, {
        headers: { ...authHeader(), 'Content-Type': 'multipart/form-data' },
        onUploadProgress: (e) => {
          if (e.total) setUploadProgress(Math.round((e.loaded / e.total) * 100));
        },
      });
      toast.success('Revizyon yüklendi');
      setUploadOpen(false);
      loadPaftalar();
    } catch (e) {
      toast.error(e.response?.data?.detail || 'Yükleme hatası');
    } finally {
      setUploadBusy(false);
    }
  };

  const deletePafta = async (p) => {
    if (!window.confirm(`"${p.pafta_adi}" paftasını silmek istediğinize emin misiniz?`)) return;
    try {
      await axios.delete(`${API}/api/mek/paftalar/${p.id}`, { headers: authHeader() });
      toast.success('Silindi');
      loadPaftalar();
    } catch (e) { toast.error('Silinemedi'); }
  };

  const downloadRev = async (p, rev) => {
    const url = `${API}/api/mek/paftalar/${p.id}/rev/${encodeURIComponent(rev.rev_no)}/dosya`;
    const r = await fetch(url, { headers: authHeader() });
    if (!r.ok) return toast.error('İndirilemedi');
    const b = await r.blob();
    const u = URL.createObjectURL(b);
    const a = document.createElement('a');
    a.href = u; a.download = rev.dosya_adi || `${p.pafta_adi}-${rev.rev_no}`;
    document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(u);
  };

  const blokAdlari = (ids) => {
    if (!ids?.length) return <Badge variant="outline">Genel/Vaziyet</Badge>;
    return ids.map(id => {
      const b = bloklar.find(x => x.id === id);
      return b ? <Badge key={id} variant="outline" className="mr-1">{b.blok_adi}</Badge> : null;
    });
  };

  const formatSize = (b) => {
    if (!b) return '';
    const mb = b / (1024 * 1024);
    return mb >= 1 ? `${mb.toFixed(1)} MB` : `${Math.round(b / 1024)} KB`;
  };

  return (
    <Layout>
      <div className="p-4 sm:p-6 space-y-4" data-testid="paftalar-page">
        <div className="flex flex-col sm:flex-row gap-3 sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold flex items-center gap-2"><FileText className="h-6 w-6 text-cyan-700" />Mekanik — Paftalar</h1>
            <p className="text-sm text-muted-foreground">PDF/DWG paftaları blok ve disiplin bazlı yönet, revizyonlu sakla, sahada aç.</p>
          </div>
          <OnlineOnlyButton onClick={() => setCreateOpen(true)} disabled={!projectId} data-testid="new-pafta-btn"><Plus className="h-4 w-4 mr-1" />Yeni Pafta</OnlineOnlyButton>
        </div>

        <Card>
          <CardContent className="pt-4 grid grid-cols-1 sm:grid-cols-4 gap-2">
            <Select value={projectId} onValueChange={setProjectId}>
              <SelectTrigger data-testid="paftalar-project-select"><SelectValue placeholder="Proje" /></SelectTrigger>
              <SelectContent>
                {projeler.map(p => <SelectItem key={p.id} value={p.id}>{p.proje_adi || p.adi || p.ad}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={blokFilter} onValueChange={setBlokFilter}>
              <SelectTrigger data-testid="paftalar-blok-select" className="max-md:hidden"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="__all__">Tüm Bloklar</SelectItem>
                {bloklar.map(b => <SelectItem key={b.id} value={b.id}>{b.blok_adi}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={disiplinFilter} onValueChange={setDisiplinFilter}>
              <SelectTrigger data-testid="paftalar-disiplin-select" className="max-md:hidden"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="__all__">Tüm Disiplinler</SelectItem>
                {DISIPLIN_OPTIONS.map(d => <SelectItem key={d.key} value={d.key}>{d.label}</SelectItem>)}
              </SelectContent>
            </Select>
            <Input placeholder="Pafta adı/no ara…" value={q} onChange={e => setQ(e.target.value)} data-testid="paftalar-search" />
            {/* Mobil: disiplin ve blok filtre çipleri (yatay kayar) */}
            <div className="md:hidden -mx-6 space-y-2" data-testid="paftalar-cipler">
              {[
                { ad: 'Disiplin', deger: disiplinFilter, ayarla: setDisiplinFilter, secenekler: [{ key: '__all__', label: 'Tüm disiplinler' }, ...DISIPLIN_OPTIONS] },
                { ad: 'Blok', deger: blokFilter, ayarla: setBlokFilter, secenekler: [{ key: '__all__', label: 'Tüm bloklar' }, ...bloklar.map((b) => ({ key: b.id, label: b.blok_adi }))] },
              ].map((grup) => (
                <div key={grup.ad} role="group" aria-label={`${grup.ad} filtresi`} className="flex gap-2 overflow-x-auto px-6 pb-1 [scrollbar-width:none]">
                  {grup.secenekler.map((s) => (
                    <button key={s.key} type="button" aria-pressed={grup.deger === s.key} onClick={() => grup.ayarla(s.key)}
                      className={`shrink-0 min-h-dokunma rounded-full border px-4 text-sm font-medium whitespace-nowrap ${grup.deger === s.key ? 'bg-cyan-700 text-white border-cyan-700' : 'bg-white text-slate-700'}`}>
                      {s.label}
                    </button>
                  ))}
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Paftalar ({paftalar.length})</CardTitle>
            {onbellek && <FromCacheNote fetchedAt={onbellek.fetchedAt} />}
          </CardHeader>
          <CardContent>
            {loading ? <p>Yükleniyor...</p> : paftalar.length === 0 ? (
              <p className="text-sm text-muted-foreground">Henüz pafta eklenmedi.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {paftalar.map(p => {
                  const gecerliRev = (p.revizyonlar || []).find(r => r.rev_no === p.gecerli_rev_no);
                  const cihazda = gecerliRev && cihazdakiler.has(`${p.id}::${gecerliRev.rev_no}`);
                  return (
                    <div key={p.id} className="border rounded-lg p-3 bg-white shadow-sm" data-testid={`pafta-card-${p.id}`}>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-bold text-sm max-md:text-kart-baslik truncate">{p.pafta_adi}</div>
                          <div className="text-xs max-md:text-sm text-muted-foreground">{p.pafta_no || '—'}</div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {cihazda && (
                            <span title="Cihazda kayıtlı — çevrimdışı açılabilir" className="text-cyan-700 md:hidden" data-testid={`pafta-cihazda-${p.id}`}>
                              <WifiOff className="h-4 w-4" aria-hidden="true" /><span className="sr-only">Çevrimdışı açılabilir</span>
                            </span>
                          )}
                          {gecerliRev && <Badge className="bg-emerald-100 text-emerald-800 text-xs shrink-0">{gecerliRev.rev_no}</Badge>}
                        </div>
                      </div>
                      <div className="mt-2 text-xs flex flex-wrap gap-1 items-center">
                        <Badge className="bg-cyan-100 text-cyan-900">{DL[p.disiplin] || p.disiplin}</Badge>
                        {blokAdlari(p.blok_idleri)}
                      </div>
                      <div className="mt-2 text-xs max-md:text-sm text-slate-500 flex items-center gap-2 flex-wrap">
                        <History className="h-3 w-3" /> {(p.revizyonlar || []).length} revizyon
                        {gecerliRev?.rev_tarihi && <span className="md:hidden">• Son rev. {gecerliRev.rev_tarihi}</span>}
                        {gecerliRev && <span>• {formatSize(gecerliRev.boyut)} • {gecerliRev.dosya_turu?.toUpperCase()}</span>}
                      </div>
                      <div className="mt-2 flex gap-1 flex-wrap">
                        <Button size="sm" variant="outline" className="max-md:flex-1 max-md:bg-cyan-700 max-md:text-white max-md:border-cyan-700" disabled={!gecerliRev} onClick={() => nav(`/mek/paftalar/${p.id}/viewer`, { state: { pafta: p } })} data-testid={`view-pafta-${p.id}`}><Eye className="h-3 w-3 mr-1" />Aç</Button>
                        <OnlineOnlyButton size="sm" variant="outline" onClick={() => openUpload(p)} data-testid={`upload-rev-${p.id}`}><Upload className="h-3 w-3 mr-1" />Yeni Rev</OnlineOnlyButton>
                        {gecerliRev && <OnlineOnlyButton size="sm" variant="outline" onClick={() => downloadRev(p, gecerliRev)} data-testid={`dl-pafta-${p.id}`}><Download className="h-3 w-3 mr-1" />İndir</OnlineOnlyButton>}
                        <OnlineOnlyButton size="sm" variant="ghost" aria-label={`${p.pafta_adi} paftasını sil`} onClick={() => deletePafta(p)} data-testid={`del-pafta-${p.id}`}><Trash2 className="h-3 w-3 text-red-600" /></OnlineOnlyButton>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Create Pafta Dialog */}
        <Dialog open={createOpen} onOpenChange={setCreateOpen}>
          <DialogContent data-testid="create-pafta-dialog">
            <DialogHeader><DialogTitle>Yeni Pafta</DialogTitle></DialogHeader>
            <div className="space-y-3">
              <div><Label>Pafta Adı *</Label><Input value={form.pafta_adi} onChange={e => setForm(f => ({ ...f, pafta_adi: e.target.value }))} data-testid="pafta-adi-input" /></div>
              <div><Label>Pafta No</Label><Input value={form.pafta_no} onChange={e => setForm(f => ({ ...f, pafta_no: e.target.value }))} data-testid="pafta-no-input" /></div>
              <div>
                <Label>Disiplin</Label>
                <Select value={form.disiplin} onValueChange={v => setForm(f => ({ ...f, disiplin: v }))}>
                  <SelectTrigger data-testid="pafta-disiplin-select"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {DISIPLIN_OPTIONS.map(d => <SelectItem key={d.key} value={d.key}>{d.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Bloklar (çoklu seçim, boş = vaziyet/genel)</Label>
                <div className="flex flex-wrap gap-1 mt-1 border rounded p-2 max-h-32 overflow-y-auto">
                  {bloklar.length === 0 && <span className="text-xs text-muted-foreground">Önce blok tanımlayın</span>}
                  {bloklar.map(b => (
                    <Badge
                      key={b.id}
                      className={`cursor-pointer ${form.blok_idleri.includes(b.id) ? 'bg-cyan-700 text-white' : 'bg-slate-100 text-slate-700'}`}
                      onClick={() => toggleBlokInForm(b.id)}
                      data-testid={`pafta-blok-chip-${b.blok_adi}`}
                    >
                      {b.blok_adi}
                    </Badge>
                  ))}
                </div>
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setCreateOpen(false)}>İptal</Button>
              <Button onClick={createPafta} data-testid="pafta-create-save">Oluştur</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Upload Rev Dialog */}
        <Dialog open={uploadOpen} onOpenChange={(v) => { if (!uploadBusy) setUploadOpen(v); }}>
          <DialogContent data-testid="upload-rev-dialog">
            <DialogHeader><DialogTitle>Yeni Revizyon — {uploadTarget?.pafta_adi}</DialogTitle></DialogHeader>
            <div className="space-y-3">
              <div>
                <Label>Dosya (pdf, dwg, dxf, docx, xlsx, jpg/png) — max 200 MB</Label>
                <Input ref={fileInputRef} type="file" accept=".pdf,.dwg,.dxf,.docx,.xlsx,.jpg,.jpeg,.png,.webp" onChange={e => setUploadFile(e.target.files?.[0] || null)} data-testid="upload-file-input" />
                {uploadFile && <div className="text-xs text-slate-500 mt-1">{uploadFile.name} — {formatSize(uploadFile.size)}</div>}
              </div>
              <div><Label>Açıklama</Label><Input value={uploadAciklama} onChange={e => setUploadAciklama(e.target.value)} placeholder="Rev notu" data-testid="upload-aciklama" /></div>
              {uploadBusy && (
                <div>
                  <div className="h-2 bg-slate-200 rounded overflow-hidden"><div className="h-full bg-cyan-600 transition-all" style={{ width: `${uploadProgress}%` }} /></div>
                  <div className="text-xs text-slate-500 mt-1">{uploadProgress}%</div>
                </div>
              )}
              {uploadTarget && (uploadTarget.revizyonlar || []).length > 0 && (
                <Card className="bg-slate-50">
                  <CardHeader className="pb-1"><CardTitle className="text-xs">Mevcut Revizyonlar</CardTitle></CardHeader>
                  <CardContent className="space-y-1">
                    {(uploadTarget.revizyonlar || []).slice().reverse().map(r => (
                      <div key={r.rev_no} className="text-xs flex items-center justify-between">
                        <span><Badge className="mr-2">{r.rev_no}</Badge>{r.dosya_adi} — {formatSize(r.boyut)}</span>
                        <Button size="sm" variant="ghost" aria-label={`${r.rev_no} indir`} onClick={() => downloadRev(uploadTarget, r)}><Download className="h-3 w-3" /></Button>
                      </div>
                    ))}
                  </CardContent>
                </Card>
              )}
            </div>
            <DialogFooter>
              <Button variant="outline" disabled={uploadBusy} onClick={() => setUploadOpen(false)}>İptal</Button>
              <Button onClick={doUpload} disabled={!uploadFile || uploadBusy} data-testid="upload-rev-save">{uploadBusy ? 'Yükleniyor…' : 'Yükle'}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </Layout>
  );
}
