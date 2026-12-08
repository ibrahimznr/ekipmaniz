import React, { useEffect, useState, useRef } from 'react';
import Layout from '@/components/Layout';
import axios from 'axios';
import { cachedGet } from '@/services/offlineReadApi';
import OnbellekRozeti from '@/components/OnbellekRozeti';
import OnlineOnlyButton from '@/components/OnlineOnlyButton';
import useOnlineStatus from '@/hooks/useOnlineStatus';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from 'sonner';
import { Upload, Map, Download, Pencil, Save, Trash2 } from 'lucide-react';

const API = process.env.REACT_APP_BACKEND_URL;

const authHeader = () => {
  const t = localStorage.getItem('token');
  return t ? { Authorization: `Bearer ${t}` } : {};
};

const colorFor = (pct) => {
  if (pct >= 100) return '#15803d';
  if (pct >= 75)  return '#16a34a';
  if (pct >= 25)  return '#ca8a04';
  if (pct > 0)    return '#ea580c';
  return '#9ca3af';
};

export default function MekVaziyetPage() {
  const cevrimici = useOnlineStatus(); // dosya içe aktarma yalnızca çevrimiçi
  const [projeler, setProjeler] = useState([]);
  const [projectId, setProjectId] = useState('');
  const [plan, setPlan] = useState(null);
  const [imgBlobUrl, setImgBlobUrl] = useState(null);
  const [bloklar, setBloklar] = useState([]);
  const [kalemler, setKalemler] = useState([]);
  const [kalemId, setKalemId] = useState('');
  const [ilerleme, setIlerleme] = useState([]);
  const [editMode, setEditMode] = useState(false);
  const [editingBlokId, setEditingBlokId] = useState('');
  const [currentPolygon, setCurrentPolygon] = useState([]); // [[x,y],...]
  const [konumlar, setKonumlar] = useState([]); // localcopy
  const imgRef = useRef(null);

  useEffect(() => { loadProjects(); }, []);
  useEffect(() => { if (projectId) { loadAll(); } }, [projectId]);
  useEffect(() => { if (projectId && kalemId) loadIlerleme(); }, [projectId, kalemId]);

  const loadProjects = async () => {
    try {
      const r = await cachedGet('/api/projeler');
      setProjeler(r.data || []);
      if (r.data?.length) setProjectId(r.data[0].id);
    } catch (e) { toast.error('Projeler yüklenemedi'); }
  };

  const loadAll = async () => {
    try {
      const [p, b, k] = await Promise.all([
        cachedGet('/api/mek-imalat/vaziyet', { params: { proje_id: projectId } }),
        cachedGet('/api/mek/bloklar', { params: { proje_id: projectId } }),
        cachedGet('/api/mek-imalat/is-kalemleri', { params: { proje_id: projectId } }),
      ]);
      setPlan(Array.isArray(p.data) ? null : p.data); // çevrimdışı + önbellek yok → plan yok
      setBloklar(b.data || []);
      setKalemler(k.data || []);
      if (k.data?.length) setKalemId(k.data[0].id);
      setKonumlar(p.data?.blok_konumlari || []);

      // Fetch image with auth → blob
      if (p.data?.storage_path) {
        const url = `${API}/api/mek-imalat/vaziyet/image?p=${encodeURIComponent(p.data.storage_path)}`;
        const resp = await fetch(url, { headers: authHeader() });
        if (resp.ok) {
          const blob = await resp.blob();
          setImgBlobUrl(prev => { if (prev) URL.revokeObjectURL(prev); return URL.createObjectURL(blob); });
        }
      } else {
        setImgBlobUrl(null);
      }
    } catch (e) { /* silent — projeye özgü vaziyet yok */ }
  };

  const loadIlerleme = async () => {
    try {
      const r = await cachedGet('/api/mek-imalat/ilerleme', { params: { proje_id: projectId, is_kalemi_id: kalemId } });
      setIlerleme(r.data || []);
    } catch (e) { /* ignore */ }
  };

  const uploadPlan = async (file) => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('proje_id', projectId);
    try {
      await axios.post(`${API}/api/mek-imalat/vaziyet/upload`, fd, {
        headers: { ...authHeader(), 'Content-Type': 'multipart/form-data' },
      });
      toast.success('Vaziyet planı yüklendi');
      loadAll();
    } catch (e) { toast.error(e.response?.data?.detail || 'Yüklenemedi'); }
  };

  const handleImageClick = (e) => {
    if (!editMode || !editingBlokId || !imgRef.current) return;
    const rect = imgRef.current.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width;
    const y = (e.clientY - rect.top) / rect.height;
    setCurrentPolygon(prev => [...prev, [x, y]]);
  };

  const finishPolygon = () => {
    if (currentPolygon.length < 3) {
      toast.error('En az 3 nokta tıklayın');
      return;
    }
    const existing = konumlar.find(k => k.blok_id === editingBlokId);
    const next = existing
      ? konumlar.map(k => k.blok_id === editingBlokId ? { ...k, polygon: currentPolygon } : k)
      : [...konumlar, { blok_id: editingBlokId, polygon: currentPolygon }];
    setKonumlar(next);
    setCurrentPolygon([]);
    setEditingBlokId('');
    toast.success('Poligon hazır — Kaydet ile saklayın');
  };

  const deleteBlokKonum = (blok_id) => {
    setKonumlar(konumlar.filter(k => k.blok_id !== blok_id));
  };

  const saveKonumlar = async () => {
    try {
      await axios.put(`${API}/api/mek-imalat/vaziyet?proje_id=${projectId}`, { blok_konumlari: konumlar }, { headers: authHeader() });
      toast.success('Blok konumları kaydedildi');
      setEditMode(false);
      loadAll();
    } catch (e) { toast.error('Kaydedilemedi'); }
  };

  const downloadA3 = async () => {
    if (!kalemId) return;
    const r = await fetch(`${API}/api/mek-imalat/rapor/vaziyet-a3?proje_id=${projectId}&is_kalemi_id=${kalemId}`, { headers: authHeader() });
    if (!r.ok) return toast.error('PDF alınamadı');
    const b = await r.blob(); const u = URL.createObjectURL(b);
    const a = document.createElement('a'); a.href = u; a.download = `vaziyet_${kalemId}.pdf`;
    document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(u);
  };

  const pctOf = (blok_id) => ilerleme.find(x => x.blok_id === blok_id)?.ort_yuzde || 0;
  const activeKalem = kalemler.find(k => k.id === kalemId);

  return (
    <Layout>
      <div className="p-3 sm:p-6 space-y-3" data-testid="vaziyet-page">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold flex items-center gap-2"><Map className="h-5 w-5 text-cyan-700" />Vaziyet Planı</h1>
            <OnbellekRozeti />
            <p className="text-xs text-muted-foreground">Bir kere blokları işaretle, her iş kalemi için renkli ilerleme görünümü ve A3 çıktı hazır.</p>
          </div>
          <div className="flex gap-2">
            <OnlineOnlyButton variant="outline" size="sm" onClick={downloadA3} disabled={!plan || !kalemId} data-testid="vaziyet-a3-btn"><Download className="h-4 w-4 mr-1" />A3 PDF</OnlineOnlyButton>
          </div>
        </div>

        <Card>
          <CardContent className="pt-3 grid grid-cols-1 sm:grid-cols-3 gap-2 items-end">
            <div>
              <Label>Proje</Label>
              <Select value={projectId} onValueChange={setProjectId}>
                <SelectTrigger data-testid="vaziyet-proje"><SelectValue /></SelectTrigger>
                <SelectContent>{projeler.map(p => <SelectItem key={p.id} value={p.id}>{p.proje_adi || p.adi || p.ad}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div>
              <Label>İş Kalemi (renklendirme)</Label>
              <Select value={kalemId} onValueChange={setKalemId}>
                <SelectTrigger data-testid="vaziyet-kalem"><SelectValue placeholder="Seçin" /></SelectTrigger>
                <SelectContent>{kalemler.filter(k => k.aktif).map(k => <SelectItem key={k.id} value={k.id}>{k.grup} — {k.ad}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="flex gap-1">
              <Label className="sr-only">Plan</Label>
              <Input type="file" accept="image/*,.pdf" disabled={!cevrimici} title={cevrimici ? undefined : 'İnternet gerekli'} onChange={e => { if (e.target.files?.[0]) uploadPlan(e.target.files[0]); e.target.value = ''; }} data-testid="vaziyet-upload" />
            </div>
          </CardContent>
        </Card>

        {!plan && (
          <Card><CardContent className="py-8 text-center text-sm text-muted-foreground">
            Bu projenin vaziyet planı henüz yüklenmedi. Yukarıdan bir görsel (PNG/JPG) yükleyin.
          </CardContent></Card>
        )}

        {plan && imgBlobUrl && (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm flex items-center justify-between">
                <span>{activeKalem ? `${activeKalem.grup} — ${activeKalem.ad}` : 'Vaziyet'}</span>
                <div className="flex gap-1">
                  <OnlineOnlyButton variant={editMode ? 'default' : 'outline'} size="sm" onClick={() => { setEditMode(v => !v); setCurrentPolygon([]); setEditingBlokId(''); }} data-testid="edit-blok-konum-btn">
                    <Pencil className="h-3 w-3 mr-1" />{editMode ? 'Düzenlemeyi Bitir' : 'Blok Çiz'}
                  </OnlineOnlyButton>
                  {editMode && <OnlineOnlyButton size="sm" onClick={saveKonumlar} data-testid="save-konumlar-btn"><Save className="h-3 w-3 mr-1" />Kaydet</OnlineOnlyButton>}
                </div>
              </CardTitle>
            </CardHeader>
            <CardContent>
              {editMode && (
                <div className="mb-2 p-2 bg-amber-50 border border-amber-300 rounded text-xs space-y-2">
                  <div>
                    {!editingBlokId ? (
                      <>Blok seç ve görselden 3+ noktaya tıklayarak sınırını çiz:
                        <div className="flex flex-wrap gap-1 mt-1">
                          {bloklar.map(b => {
                            const has = konumlar.find(k => k.blok_id === b.id);
                            return (
                              <Badge key={b.id} className={`cursor-pointer ${has ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-800'}`} onClick={() => { setEditingBlokId(b.id); setCurrentPolygon(has?.polygon || []); }} data-testid={`edit-blok-${b.blok_adi}`}>
                                {b.blok_adi}{has ? ' ✓' : ''}
                              </Badge>
                            );
                          })}
                        </div>
                      </>
                    ) : (
                      <div className="flex items-center gap-2">
                        <b>{bloklar.find(b => b.id === editingBlokId)?.blok_adi}</b> için çiziyor… {currentPolygon.length} nokta
                        <Button size="sm" onClick={finishPolygon} disabled={currentPolygon.length < 3} data-testid="finish-poly-btn">Çizimi Bitir</Button>
                        <Button size="sm" variant="ghost" onClick={() => { setCurrentPolygon([]); }}>Temizle</Button>
                        <Button size="sm" variant="ghost" onClick={() => deleteBlokKonum(editingBlokId)} className="text-red-600" data-testid="del-poly-btn"><Trash2 className="h-3 w-3" /></Button>
                      </div>
                    )}
                  </div>
                </div>
              )}

              <div className="relative inline-block max-w-full" onClick={handleImageClick}>
                <img ref={imgRef} src={imgBlobUrl} alt="Vaziyet" className="max-w-full h-auto rounded" style={{ cursor: editMode && editingBlokId ? 'crosshair' : 'default' }} data-testid="vaziyet-image" />
                <svg className="absolute top-0 left-0 w-full h-full pointer-events-none" viewBox="0 0 1 1" preserveAspectRatio="none">
                  {konumlar.map(k => {
                    const pct = pctOf(k.blok_id);
                    const name = bloklar.find(b => b.id === k.blok_id)?.blok_adi || '?';
                    const points = k.polygon.map(([x, y]) => `${x},${y}`).join(' ');
                    const cx = k.polygon.reduce((s, p) => s + p[0], 0) / k.polygon.length;
                    const cy = k.polygon.reduce((s, p) => s + p[1], 0) / k.polygon.length;
                    return (
                      <g key={k.blok_id}>
                        <polygon points={points} fill={colorFor(pct)} fillOpacity="0.55" stroke="#1e293b" strokeWidth="0.003" />
                        <text x={cx} y={cy} textAnchor="middle" dominantBaseline="central" fill="#fff" stroke="#000" strokeWidth="0.0015" fontSize="0.028" fontWeight="bold">{name} %{Math.round(pct)}</text>
                      </g>
                    );
                  })}
                  {/* Current polygon preview */}
                  {editMode && editingBlokId && currentPolygon.length > 0 && (
                    <>
                      {currentPolygon.length >= 3 && (
                        <polygon points={currentPolygon.map(([x, y]) => `${x},${y}`).join(' ')} fill="#06b6d4" fillOpacity="0.4" stroke="#0e7490" strokeWidth="0.004" />
                      )}
                      {currentPolygon.map(([x, y], i) => (
                        <circle key={i} cx={x} cy={y} r="0.008" fill="#06b6d4" stroke="#fff" strokeWidth="0.002" />
                      ))}
                    </>
                  )}
                </svg>
              </div>

              {/* Legend */}
              <div className="mt-2 flex flex-wrap gap-2 text-xs">
                {[['Başlanmadı', '#9ca3af'], ['0-25%', '#ea580c'], ['25-75%', '#ca8a04'], ['75-100%', '#16a34a'], ['Tamam', '#15803d']].map(([l, c]) => (
                  <span key={l} className="flex items-center gap-1"><span className="w-3 h-3 rounded" style={{ background: c }} />{l}</span>
                ))}
              </div>
            </CardContent>
          </Card>
        )}
      </div>
    </Layout>
  );
}
