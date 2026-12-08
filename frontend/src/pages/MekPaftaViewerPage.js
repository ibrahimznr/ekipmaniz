import React, { useEffect, useState, useRef, useCallback } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { cachedGet } from '@/services/offlineReadApi';
import OnlineOnlyButton from '@/components/OnlineOnlyButton';
import Layout from '@/components/Layout';
import axios from 'axios';
import { Document, Page, pdfjs } from 'react-pdf';
import 'react-pdf/dist/Page/TextLayer.css';
import 'react-pdf/dist/Page/AnnotationLayer.css';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from 'sonner';
import { ArrowLeft, ChevronLeft, ChevronRight, Pin, Trash2, Camera, ZoomIn, ZoomOut, Maximize2, Download, WifiOff } from 'lucide-react';
import DxfViewerComponent from '@/components/mek/DxfViewerComponent';
import { getCachedDxf, putCachedDxf } from '@/lib/dxfCache';
import useTamEkranGorunum from '@/hooks/useTamEkranGorunum';
import { useTamEkranGoruntuleyici } from '@/hooks/useMedya';

// Configure pdf.js worker — use CDN matching the version bundled
pdfjs.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjs.version}/pdf.worker.min.mjs`;

const API = process.env.REACT_APP_BACKEND_URL;

const authHeader = () => {
  const t = localStorage.getItem('token');
  return t ? { Authorization: `Bearer ${t}` } : {};
};

const DURUM_COLORS = {
  Acik: 'bg-amber-500',
  Cozuldu: 'bg-emerald-600',
  Bilgi: 'bg-sky-600',
};

export default function MekPaftaViewerPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const konum = useLocation();
  const [pafta, setPafta] = useState(null);
  const [selectedRev, setSelectedRev] = useState('');
  const [pdfBlobUrl, setPdfBlobUrl] = useState(null);
  const [dxfBlob, setDxfBlob] = useState(null);
  const [dxfOffline, setDxfOffline] = useState(false);
  const [dxfCameraByRev, setDxfCameraByRev] = useState({}); // rev_no → {x,y,zoom}
  const [numPages, setNumPages] = useState(0);
  const [pageNum, setPageNum] = useState(1);
  const [scale, setScale] = useState(1.0);
  const [notes, setNotes] = useState([]);
  const [pinMode, setPinMode] = useState(false);
  const [pageSize, setPageSize] = useState({ w: 0, h: 0 });

  // New / edit note dialog
  const [noteDialog, setNoteDialog] = useState(null); // {x,y,sayfa, _existingId}
  const [noteForm, setNoteForm] = useState({ baslik: '', aciklama: '', durum: 'Acik', fotograflar: [] });

  const pageRef = useRef(null);
  const tamEkran = useTamEkranGoruntuleyici();
  const sigdirildiRef = useRef(false); // mobilde ilk sayfa ekran genişliğine sığdırılır
  useTamEkranGorunum(tamEkran);
  const containerRef = useRef(null);

  // Load pafta
  useEffect(() => {
    (async () => {
      try {
        // Çevrimdışı: önbellekteki pafta; o da yoksa listeden gelen pafta (navigate state)
        const r = await cachedGet(`/api/mek/paftalar/${id}`);
        const veri = (r.data && !Array.isArray(r.data)) ? r.data : (konum.state?.pafta || null);
        if (!veri) throw new Error('pafta yok');
        setPafta(veri);
        const rev = veri?.gecerli_rev_no || veri?.revizyonlar?.[0]?.rev_no || '';
        setSelectedRev(rev);
      } catch (e) {
        toast.error('Pafta yüklenemedi');
        nav(-1);
      }
    })();
  }, [id, nav]);

  // Load file as blob when rev changes
  useEffect(() => {
    if (!pafta || !selectedRev) return;
    const rev = pafta.revizyonlar.find(r => r.rev_no === selectedRev);
    if (!rev) return;
    // Yeni rev → önceki blob'ları temizle
    setDxfBlob(null);
    setDxfOffline(false);
    if (pdfBlobUrl) { URL.revokeObjectURL(pdfBlobUrl); setPdfBlobUrl(null); }

    if (rev.dosya_turu !== 'pdf' && rev.dosya_turu !== 'dxf') {
      // DWG vb.: önizleme desteklenmiyor, listede gösterilecek mesaj var
      return;
    }
    let cancelled = false;
    (async () => {
      // DXF/PDF için önce cihazdaki kopyaya bak (çevrimdışı destek)
      const onbelleklenir = rev.dosya_turu === 'dxf' || rev.dosya_turu === 'pdf';
      const onbellektenAc = (blob) => {
        if (rev.dosya_turu === 'dxf') { setDxfBlob(blob); setDxfOffline(true); }
        else setPdfBlobUrl(URL.createObjectURL(blob));
      };
      if (onbelleklenir) {
        const cached = await getCachedDxf(pafta.id, selectedRev);
        if (cached?.blob && !navigator.onLine) {
          if (!cancelled) onbellektenAc(cached.blob);
          return;
        }
      }
      try {
        const r = await fetch(`${API}/api/mek/paftalar/${id}/rev/${encodeURIComponent(selectedRev)}/dosya`, { headers: authHeader() });
        if (!r.ok) throw new Error('indirilemedi');
        const b = await r.blob();
        if (cancelled) return;

        if (rev.dosya_turu === 'dxf') {
          // Büyük dosya uyarısı (50 MB)
          if (b.size > 50 * 1024 * 1024) {
            const mb = (b.size / (1024 * 1024)).toFixed(1);
            if (!window.confirm(`Büyük dosya (${mb} MB), telefonda yavaş açılabilir. Devam?`)) return;
          }
          setDxfBlob(b);
          // Önbelleğe kaydet
          putCachedDxf(pafta.id, selectedRev, { dosya_adi: rev.dosya_adi, dosya_turu: rev.dosya_turu }, b);
        } else {
          setPdfBlobUrl(URL.createObjectURL(b));
          if (rev.dosya_turu === 'pdf') putCachedDxf(pafta.id, selectedRev, { dosya_adi: rev.dosya_adi, dosya_turu: rev.dosya_turu }, b);
        }
      } catch (e) {
        // Online fetch başarısız → önbellek dene
        if (onbelleklenir) {
          const cached = await getCachedDxf(pafta.id, selectedRev);
          if (cached?.blob && !cancelled) {
            onbellektenAc(cached.blob);
            toast.info('Çevrimdışı önbellekten açıldı');
            return;
          }
        }
        if (!cancelled) toast.error(`${rev.dosya_turu?.toUpperCase() || 'Dosya'} indirilemedi`);
      }
    })();
    return () => { cancelled = true; };
  }, [pafta?.id, selectedRev]);

  // Load notes for selected rev
  const loadNotes = useCallback(async () => {
    if (!pafta || !selectedRev) return;
    try {
      const r = await cachedGet('/api/mek/pafta-notlari', { params: { pafta_id: pafta.id } });
      setNotes(Array.isArray(r.data) ? r.data : []);
    } catch (e) { /* silent */ }
  }, [pafta, selectedRev]);
  useEffect(() => { loadNotes(); }, [loadNotes]);

  const onDocLoad = ({ numPages }) => {
    setNumPages(numPages);
    setPageNum(1);
  };

  const onPageLoad = (p) => {
    // store page CSS size for pin positioning
    const vp = p.view ? { w: p.view[2] - p.view[0], h: p.view[3] - p.view[1] } : null;
    if (vp) setPageSize(vp);
    if (vp && tamEkran && !sigdirildiRef.current && containerRef.current) {
      sigdirildiRef.current = true;
      const w = containerRef.current.clientWidth;
      if (vp.w > w) setScale(Math.max(0.3, Math.floor((w / vp.w) * 100) / 100));
    }
  };

  const handlePageClick = (e) => {
    if (!pinMode || !pageRef.current) return;
    const rect = pageRef.current.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width;
    const y = (e.clientY - rect.top) / rect.height;
    if (x < 0 || x > 1 || y < 0 || y > 1) return;
    setNoteDialog({ x, y, sayfa: pageNum });
    setNoteForm({ baslik: '', aciklama: '', durum: 'Acik', fotograflar: [] });
  };

  const openExistingNote = (n) => {
    setNoteDialog({ x: n.x, y: n.y, sayfa: n.sayfa, _existingId: n.id });
    setNoteForm({
      baslik: n.baslik || '',
      aciklama: n.aciklama || '',
      durum: n.durum || 'Acik',
      fotograflar: n.fotograflar || [],
    });
  };

  const saveNote = async () => {
    if (!noteDialog) return;
    const payload = {
      pafta_id: pafta.id,
      rev_no: selectedRev,
      sayfa: noteDialog.sayfa,
      x: noteDialog.x,
      y: noteDialog.y,
      baslik: noteForm.baslik,
      aciklama: noteForm.aciklama,
      durum: noteForm.durum,
      fotograflar: noteForm.fotograflar,
    };
    try {
      if (noteDialog._existingId) {
        await axios.put(`${API}/api/mek/pafta-notlari/${noteDialog._existingId}`, {
          baslik: payload.baslik, aciklama: payload.aciklama, durum: payload.durum,
          fotograflar: payload.fotograflar,
        }, { headers: authHeader() });
      } else {
        await axios.post(`${API}/api/mek/pafta-notlari`, payload, { headers: authHeader() });
      }
      toast.success('Not kaydedildi');
      setNoteDialog(null);
      setPinMode(false);
      loadNotes();
    } catch (e) { toast.error(e.response?.data?.detail || 'Kaydedilemedi'); }
  };

  const deleteNote = async () => {
    if (!noteDialog?._existingId) return;
    if (!window.confirm('Not silinsin mi?')) return;
    try {
      await axios.delete(`${API}/api/mek/pafta-notlari/${noteDialog._existingId}`, { headers: authHeader() });
      toast.success('Silindi');
      setNoteDialog(null);
      loadNotes();
    } catch (e) { toast.error('Silinemedi'); }
  };

  const uploadPhoto = async (file) => {
    const fd = new FormData();
    fd.append('file', file);
    try {
      const r = await axios.post(`${API}/api/mek/pafta-notlari/upload-foto`, fd, {
        headers: { ...authHeader(), 'Content-Type': 'multipart/form-data' },
      });
      setNoteForm(f => ({ ...f, fotograflar: [...(f.fotograflar || []), r.data] }));
    } catch (e) { toast.error('Fotoğraf yüklenemedi'); }
  };

  const currentRev = pafta?.revizyonlar?.find(r => r.rev_no === selectedRev);
  const pageNotes = notes.filter(n => n.sayfa === pageNum);
  const isCurrentRev = currentRev && pafta?.gecerli_rev_no === selectedRev;

  if (!pafta) return <Layout><div className="p-6">Yükleniyor…</div></Layout>;

  const isPdf = currentRev?.dosya_turu === 'pdf';
  const isDxf = currentRev?.dosya_turu === 'dxf';
  const isDwg = currentRev?.dosya_turu === 'dwg';

  const handleDownload = async () => {
    if (!currentRev) return;
    try {
      const r = await fetch(`${API}/api/mek/paftalar/${id}/rev/${encodeURIComponent(selectedRev)}/dosya`, { headers: authHeader() });
      if (!r.ok) throw new Error();
      const b = await r.blob();
      const url = URL.createObjectURL(b);
      const a = document.createElement('a');
      a.href = url; a.download = currentRev.dosya_adi || `pafta-${selectedRev}.${currentRev.dosya_turu}`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch { toast.error('Dosya indirilemedi'); }
  };

  return (
    <Layout>
      {/* Mobilde tam ekran: üst çubuk ve alt menünün üstüne çıkar (yatay ekranda da 100dvh) */}
      <div className={`flex flex-col ${tamEkran ? 'fixed inset-0 z-50 h-[100dvh] bg-white pt-[var(--safe-ust)] pb-[var(--safe-alt)]' : 'h-[calc(100vh-64px)]'}`} data-testid="pafta-viewer-page">
        {/* Toolbar — mobilde ince: geri, pafta adı, Rev seçimi */}
        <div className="border-b bg-white px-3 py-2 flex flex-wrap items-center gap-2 text-sm max-md:flex-nowrap max-md:px-1 max-md:py-0">
          <Button variant="ghost" size="sm" onClick={() => nav(-1)} aria-label="Geri" className="max-md:w-12 max-md:px-0 shrink-0" data-testid="viewer-back"><ArrowLeft className="h-4 w-4 mr-1 max-md:mr-0 max-md:h-5 max-md:w-5" /><span className="max-md:sr-only">Geri</span></Button>
          <div className="font-semibold truncate max-w-xs max-md:flex-1 max-md:min-w-0 max-md:text-base">{pafta.pafta_adi}</div>
          <Badge variant="outline" className="max-md:hidden">{pafta.pafta_no || '—'}</Badge>
          <Select value={selectedRev} onValueChange={setSelectedRev}>
            <SelectTrigger className="w-32 h-8 max-md:w-28 max-md:shrink-0" aria-label="Revizyon" data-testid="viewer-rev-select"><SelectValue /></SelectTrigger>
            <SelectContent>
              {(pafta.revizyonlar || []).map(r => (
                <SelectItem key={r.rev_no} value={r.rev_no}>
                  {r.rev_no}{r.rev_no === pafta.gecerli_rev_no ? ' (geçerli)' : ''}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {!isCurrentRev && <Badge className="bg-amber-100 text-amber-900 text-xs max-md:hidden">önceki revizyon</Badge>}

          <div className="flex-1 max-md:hidden" />

          {isPdf && numPages > 0 && (
            <div className="contents max-md:hidden">
              <Button variant="ghost" size="sm" onClick={() => setPageNum(p => Math.max(1, p - 1))} data-testid="viewer-prev-page"><ChevronLeft className="h-4 w-4" /></Button>
              <span className="text-xs min-w-[64px] text-center">{pageNum} / {numPages}</span>
              <Button variant="ghost" size="sm" onClick={() => setPageNum(p => Math.min(numPages, p + 1))} data-testid="viewer-next-page"><ChevronRight className="h-4 w-4" /></Button>
              <Button variant="ghost" size="sm" onClick={() => setScale(s => Math.max(0.3, s - 0.2))} data-testid="viewer-zoom-out"><ZoomOut className="h-4 w-4" /></Button>
              <span className="text-xs">{Math.round(scale * 100)}%</span>
              <Button variant="ghost" size="sm" onClick={() => setScale(s => Math.min(3, s + 0.2))} data-testid="viewer-zoom-in"><ZoomIn className="h-4 w-4" /></Button>
              <Button variant={pinMode ? 'default' : 'outline'} size="sm" onClick={() => setPinMode(v => !v)} data-testid="viewer-pin-mode">
                <Pin className="h-4 w-4 mr-1" />{pinMode ? 'Pin Modu AÇIK' : 'Not Ekle'}
              </Button>
            </div>
          )}
        </div>
        {!isCurrentRev && (
          <div className="md:hidden bg-amber-100 text-amber-900 text-sm px-3 py-1" data-testid="viewer-onceki-rev">Önceki revizyon görüntüleniyor</div>
        )}

        <div ref={containerRef} className="flex-1 min-h-0 overflow-auto bg-slate-200 flex items-start justify-center p-2 relative max-md:p-0" data-testid="viewer-canvas-container">
          {isDxf && dxfBlob && (
            <div className="absolute inset-0" data-testid="viewer-dxf-wrapper">
              {dxfOffline && (
                <div className="absolute top-2 left-1/2 -translate-x-1/2 z-30 bg-amber-100 text-amber-900 text-xs rounded-full px-3 py-1 shadow flex items-center gap-1" data-testid="viewer-offline-badge">
                  <WifiOff className="h-3 w-3" />Çevrimdışı önbellekten
                </div>
              )}
              <DxfViewerComponent
                paftaId={pafta.id}
                revNo={selectedRev}
                blob={dxfBlob}
                onDownload={handleDownload}
                initialCamera={dxfCameraByRev[selectedRev]}
                onCameraChange={(cam) => setDxfCameraByRev(m => ({ ...m, [selectedRev]: cam }))}
              />
            </div>
          )}
          {isDxf && !dxfBlob && (
            <div className="bg-white rounded p-6 mt-10 max-w-md shadow text-center text-sm text-slate-600">DXF indiriliyor…</div>
          )}
          {isDwg && (
            <div className="bg-white rounded p-6 mt-10 max-w-md shadow" data-testid="viewer-dwg-notice">
              <p className="text-sm">
                DWG önizlemesi yakında. Şimdilik dosyayı AutoCAD'de <b>"Farklı kaydet &gt; DXF"</b> ile kaydedip yükleyebilirsiniz.
              </p>
              <p className="text-xs text-slate-500 mt-2">{currentRev?.dosya_adi}</p>
              <Button onClick={handleDownload} className="mt-3" size="sm" data-testid="dwg-download">
                <Download className="h-4 w-4 mr-1" />Dosyayı indir
              </Button>
            </div>
          )}
          {!isPdf && !isDxf && !isDwg && (
            <div className="bg-white rounded p-6 mt-10 max-w-md shadow">
              <p className="text-sm">
                Bu revizyon {currentRev?.dosya_turu?.toUpperCase()} formatındadır. Tarayıcı içinde önizleme desteklenmiyor;
                dosyayı Paftalar listesinden indirerek açabilirsiniz.
              </p>
              <p className="text-xs text-slate-500 mt-2">{currentRev?.dosya_adi}</p>
            </div>
          )}
          {isPdf && pdfBlobUrl && (
            <div className="relative inline-block" ref={pageRef} onClick={handlePageClick} style={{ cursor: pinMode ? 'crosshair' : 'default' }}>
              <Document file={pdfBlobUrl} onLoadSuccess={onDocLoad} loading={<div className="p-10">PDF yükleniyor…</div>} error={<div className="p-10 text-red-600">PDF açılamadı</div>}>
                <Page pageNumber={pageNum} scale={scale} onLoadSuccess={onPageLoad} renderTextLayer={false} renderAnnotationLayer={false} />
              </Document>
              {/* Pin overlay */}
              {pageNotes.map(n => (
                <button
                  key={n.id}
                  onClick={(e) => { e.stopPropagation(); openExistingNote(n); }}
                  style={{ left: `${n.x * 100}%`, top: `${n.y * 100}%` }}
                  className={`absolute -translate-x-1/2 -translate-y-full ${DURUM_COLORS[n.durum] || 'bg-slate-600'} hover:scale-110 transition text-white rounded-full p-1.5 shadow-lg ring-2 ring-white`}
                  title={n.baslik || n.aciklama || ''}
                  data-testid={`pin-${n.id}`}
                >
                  <Pin className="h-3 w-3" />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Mobil PDF araçları: sayfa, yakınlaştırma ve büyük yuvarlak "Not ekle" düğmesi */}
        {isPdf && numPages > 0 && (
          <div className="md:hidden border-t bg-white px-2 py-1 flex items-center gap-1" data-testid="viewer-mobil-araclar">
            <Button variant="ghost" size="icon" aria-label="Önceki sayfa" onClick={() => setPageNum(p => Math.max(1, p - 1))}><ChevronLeft className="h-5 w-5" /></Button>
            <span className="text-sm tabular-nums min-w-[48px] text-center">{pageNum}/{numPages}</span>
            <Button variant="ghost" size="icon" aria-label="Sonraki sayfa" onClick={() => setPageNum(p => Math.min(numPages, p + 1))}><ChevronRight className="h-5 w-5" /></Button>
            <Button variant="ghost" size="icon" aria-label="Uzaklaştır" onClick={() => setScale(s => Math.max(0.3, s - 0.2))}><ZoomOut className="h-5 w-5" /></Button>
            <Button variant="ghost" size="icon" aria-label="Yakınlaştır" onClick={() => setScale(s => Math.min(3, s + 0.2))}><ZoomIn className="h-5 w-5" /></Button>
            <div className="flex-1" />
            <button type="button" onClick={() => setPinMode(v => !v)} aria-pressed={pinMode}
              className={`h-14 w-14 rounded-full shadow-lg flex items-center justify-center ${pinMode ? 'bg-cyan-700 text-white' : 'bg-white text-cyan-800 border-2 border-cyan-700'}`}
              aria-label={pinMode ? 'Not ekleme açık — paftaya dokunun' : 'Not ekle'} data-testid="viewer-pin-mobil">
              <Pin className="h-6 w-6" />
            </button>
          </div>
        )}

        {/* Notes side list (below on mobile) */}
        {notes.length > 0 && (
          <div className="border-t bg-white px-3 py-2 overflow-x-auto flex gap-2">
            {notes.map(n => (
              <button key={n.id} onClick={() => { setPageNum(n.sayfa); openExistingNote(n); }} className="text-xs max-md:text-sm max-md:min-h-dokunma border rounded px-2 py-1 shrink-0 bg-slate-50 hover:bg-slate-100">
                <span className={`inline-block w-2 h-2 rounded-full mr-1 align-middle ${DURUM_COLORS[n.durum] || 'bg-slate-500'}`} />
                s.{n.sayfa} — {n.baslik || n.aciklama?.slice(0, 40) || '(notsuz)'}
                {n.rev_no !== pafta.gecerli_rev_no && <span className="ml-1 text-amber-700">(önceki rev.)</span>}
              </button>
            ))}
          </div>
        )}

        {/* Note dialog */}
        <Dialog open={!!noteDialog} onOpenChange={(v) => { if (!v) setNoteDialog(null); }}>
          <DialogContent data-testid="note-dialog">
            <DialogHeader><DialogTitle>{noteDialog?._existingId ? 'Not Düzenle' : 'Yeni Saha Notu'}</DialogTitle></DialogHeader>
            <div className="space-y-3">
              <div className="text-xs text-slate-500">Konum: sayfa {noteDialog?.sayfa} • ({noteDialog?.x?.toFixed(3)}, {noteDialog?.y?.toFixed(3)})</div>
              <div><Label>Başlık</Label><Input value={noteForm.baslik} onChange={e => setNoteForm(f => ({ ...f, baslik: e.target.value }))} data-testid="note-baslik" /></div>
              <div>
                <Label>Açıklama</Label>
                <Textarea rows={3} value={noteForm.aciklama} onChange={e => setNoteForm(f => ({ ...f, aciklama: e.target.value }))} placeholder="Ör: B ve B1 Blok mutfak gider inişleri kat holü yerine balkon tarafına alındı." data-testid="note-aciklama" />
              </div>
              <div>
                <Label>Durum</Label>
                <Select value={noteForm.durum} onValueChange={v => setNoteForm(f => ({ ...f, durum: v }))}>
                  <SelectTrigger data-testid="note-durum"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Acik">Açık</SelectItem>
                    <SelectItem value="Cozuldu">Çözüldü</SelectItem>
                    <SelectItem value="Bilgi">Bilgi</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="flex items-center gap-2"><Camera className="h-4 w-4" />Fotoğraflar</Label>
                <Input type="file" accept="image/*" capture="environment" onChange={e => { if (e.target.files?.[0]) uploadPhoto(e.target.files[0]); e.target.value = ''; }} data-testid="note-foto-input" />
                <div className="mt-2 flex flex-wrap gap-2">
                  {(noteForm.fotograflar || []).map((f, i) => {
                    const src = `${API}${f.url}`;
                    const T = localStorage.getItem('token');
                    return (
                      <div key={i} className="relative">
                        {/* Blob fetch for auth header: use <img> with cookie-less endpoint — endpoint requires token so we show placeholder tile */}
                        <div className="w-16 h-16 rounded border bg-slate-100 text-[10px] flex items-center justify-center text-slate-500">foto {i + 1}</div>
                        <Button variant="ghost" size="sm" className="absolute -top-2 -right-2" onClick={() => setNoteForm(nf => ({ ...nf, fotograflar: nf.fotograflar.filter((_, idx) => idx !== i) }))}><Trash2 className="h-3 w-3 text-red-600" /></Button>
                      </div>
                    );
                  })}
                </div>
                <p className="text-[11px] text-slate-500 mt-1">{(noteForm.fotograflar || []).length} fotoğraf eklendi (depolandı).</p>
              </div>
            </div>
            <DialogFooter>
              {noteDialog?._existingId && <OnlineOnlyButton variant="outline" onClick={deleteNote} className="mr-auto text-red-600" data-testid="note-delete"><Trash2 className="h-4 w-4 mr-1" />Sil</OnlineOnlyButton>}
              <Button variant="outline" onClick={() => setNoteDialog(null)}>İptal</Button>
              <OnlineOnlyButton onClick={saveNote} data-testid="note-save">Kaydet</OnlineOnlyButton>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </Layout>
  );
}
