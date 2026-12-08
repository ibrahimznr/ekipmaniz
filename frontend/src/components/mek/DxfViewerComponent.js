/* Mek. Paftalar için etkileşimli DXF görüntüleyici.
 * - dxf-viewer (WebGL, three.js) + Web Worker ile ayrıştırma
 * - Türkçe karakterler için Liberation Sans TTF
 * - $DWGCODEPAGE = ANSI_1254 ise windows-1254 çözümleme
 * - Katman paneli (göster/gizle + arama), açık/koyu tema, ölçü aracı (snap),
 *   koordinat göstergesi, tam ekran, indirme.
 */
import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  Download, Maximize2, Minimize2, Layers as LayersIcon, Sun, Moon,
  Ruler, Search, X, Crosshair, Eye, EyeOff,
} from 'lucide-react';
import { DxfViewer } from 'dxf-viewer';

const FONT_URL = '/fonts/LiberationSans.ttf';

/** DXF header'ından $ACADVER + $DWGCODEPAGE değerini oku ve TextDecoder etiketi döndür.
 * Not: DXF R2007 (AC1021) ve sonrası her zaman UTF-8'dir. Bazı eski araçlar
 * $DWGCODEPAGE'ı hâlâ 'ANSI_1254' olarak yazsa da dosya içeriği UTF-8 olabilir.
 * Bu yüzden önce ACADVER'e bakılır; eski sürümlerde $DWGCODEPAGE'a düşülür.
 */
async function detectEncoding(blob) {
  try {
    const head = await blob.slice(0, 8192).text(); // çoğu DXF'de header ilk ~4-8 KB içindedir
    // AutoCAD sürüm kodu
    const vm = head.match(/\$ACADVER\s*\r?\n\s*\d+\s*\r?\n(AC\d+)/);
    if (vm) {
      const ver = vm[1].toUpperCase();
      // AC1021 (R2007) ve üstü → UTF-8
      // AC1012 (R13), AC1014 (R14), AC1015 (R2000), AC1018 (R2004)
      const n = parseInt(ver.replace('AC', ''), 10);
      if (!Number.isNaN(n) && n >= 1021) return 'utf-8';
    }
    const m = head.match(/\$DWGCODEPAGE\s*\r?\n\s*\d+\s*\r?\n([A-Za-z0-9_\-]+)/);
    if (!m) return 'utf-8';
    const cp = m[1].toUpperCase();
    if (cp === 'ANSI_1254' || cp === 'CP1254' || cp === 'WINDOWS-1254') return 'windows-1254';
    if (cp === 'ANSI_1252' || cp === 'CP1252') return 'windows-1252';
    if (cp === 'ANSI_1250') return 'windows-1250';
    if (cp === 'UTF8' || cp === 'UTF-8') return 'utf-8';
    return 'utf-8';
  } catch {
    return 'utf-8';
  }
}

/** Ölçü birimine göre worldDelta → metin. DXF çizim birimi UI'den seçiliyor. */
function formatMeasurement(worldDist, unit) {
  let meters;
  if (unit === 'mm') meters = worldDist / 1000;
  else if (unit === 'm') meters = worldDist;
  else meters = worldDist / 100; // cm varsayılan
  return `${meters.toFixed(2).replace('.', ',')} m`;
}

export default function DxfViewerComponent({
  paftaId,
  revNo,
  blob,
  onDownload,
  initialCamera, // {x, y, zoom} — rev değişince önceki konum
  onCameraChange, // (camera) => void
}) {
  const containerRef = useRef(null);
  const viewerRef = useRef(null);
  const [status, setStatus] = useState({ phase: 'init', pct: 0, err: null });
  const [layers, setLayers] = useState([]); // [{name, displayName, color, visible}]
  const [layerSearch, setLayerSearch] = useState('');
  const [showLayers, setShowLayers] = useState(false);
  const [dark, setDark] = useState(true);
  const [unit, setUnit] = useState(() => {
    try { return localStorage.getItem(`mek_pafta_birim_${paftaId}`) || 'cm'; }
    catch { return 'cm'; }
  });
  const [measureMode, setMeasureMode] = useState(false);
  const [measurePoints, setMeasurePoints] = useState([]); // world [{x,y}, ...]
  const [coord, setCoord] = useState({ x: 0, y: 0 });
  const [fullscreen, setFullscreen] = useState(false);
  const endpointsRef = useRef([]); // snap için world [{x,y}]

  // Birim tercihini pafta bazlı kaydet
  useEffect(() => {
    try { localStorage.setItem(`mek_pafta_birim_${paftaId}`, unit); } catch {}
  }, [paftaId, unit]);

  // Ana yükleme
  useEffect(() => {
    if (!blob || !containerRef.current) return;
    let cancelled = false;
    let blobUrl = null;

    (async () => {
      // 1) Kodlama tespit
      const encoding = await detectEncoding(blob);
      console.log('[DxfViewer] Kodlama tespit edildi:', encoding);
      if (cancelled) return;

      // 2) Blob URL oluştur (worker fetch edebilsin)
      blobUrl = URL.createObjectURL(blob);

      // 3) Viewer oluştur
      const bg = dark ? '#111827' : '#ffffff';
      const viewer = new DxfViewer(containerRef.current, {
        autoResize: true,
        clearColor: new (await import('three')).Color(bg),
        fileEncoding: encoding,
        colorCorrection: true, // açık/koyu arka planda okunurluk
        blackWhiteInversion: true,
        retainParsedDxf: true, // snap için gerekli
        pointerMoveEvent: true,
      });
      viewerRef.current = viewer;

      const workerFactory = () => new Worker(new URL('../../workers/dxfWorker.js', import.meta.url));

      try {
        await viewer.Load({
          url: blobUrl,
          fonts: [FONT_URL],
          workerFactory,
          progressCbk: (phase, done, total) => {
            if (cancelled) return;
            const pct = total ? Math.round((done / total) * 100) : 0;
            setStatus({ phase, pct, err: null });
          },
        });
        if (cancelled) { viewer.Destroy?.(); return; }

        // Katmanları doldur
        const ls = viewer.GetLayers(false).map(l => ({
          name: l.name, displayName: l.displayName, color: l.color, visible: l.visible,
        }));
        setLayers(ls);

        // Uç nokta havuzunu çıkart (snap için)
        try { endpointsRef.current = extractEndpoints(viewer.parsedDxf); } catch { endpointsRef.current = []; }

        // Pointer move → koordinat
        viewer.Subscribe('pointermove', (ev) => {
          if (!ev || !ev.position) return;
          const o = viewer.GetOrigin() || { x: 0, y: 0 };
          setCoord({ x: ev.position.x + o.x, y: ev.position.y + o.y });
        });

        // Kamera değişimini dışa raporla
        viewer.Subscribe('viewChanged', () => {
          if (!onCameraChange) return;
          try {
            const c = viewer.GetCamera();
            if (!c || !c.position) return;
            onCameraChange({ x: c.position.x, y: c.position.y, zoom: c.zoom });
          } catch {}
        });

        // Önceki konum varsa geri yükle
        if (initialCamera) {
          const c = viewer.GetCamera();
          c.position.x = initialCamera.x;
          c.position.y = initialCamera.y;
          c.zoom = initialCamera.zoom || 1;
          c.updateProjectionMatrix();
          viewer.Render();
        }

        setStatus({ phase: 'done', pct: 100, err: null });
      } catch (e) {
        if (!cancelled) setStatus({ phase: 'error', pct: 0, err: (e && e.message) || 'DXF açılamadı' });
      }
    })();

    return () => {
      cancelled = true;
      if (blobUrl) URL.revokeObjectURL(blobUrl);
      try { viewerRef.current?.Destroy?.(); } catch {}
      viewerRef.current = null;
    };
    // react-hooks lint kuralı kapalı — bilinçli olarak sadece paftaId/revNo/blob değişince yeniden yükleniyor
  }, [blob, paftaId, revNo]);

  // Arka plan değiştir (yeniden yüklemeden canvas clearColor'ı değiştir)
  useEffect(() => {
    const v = viewerRef.current;
    if (!v) return;
    try {
      const three = require('three');
      const c = new three.Color(dark ? '#111827' : '#ffffff');
      v.renderer.setClearColor(c, 1);
      v.clearColor = c.getHex();
      v.Render();
    } catch {}
  }, [dark]);

  // Katman aç/kapat
  const toggleLayer = useCallback((name, show) => {
    try {
      viewerRef.current?.ShowLayer(name, show);
      setLayers(ls => ls.map(l => l.name === name ? { ...l, visible: show } : l));
    } catch {}
  }, []);
  const toggleAllLayers = useCallback((show) => {
    const v = viewerRef.current;
    if (!v) return;
    layers.forEach(l => v.ShowLayer(l.name, show));
    setLayers(ls => ls.map(l => ({ ...l, visible: show })));
  }, [layers]);

  const filteredLayers = useMemo(() => {
    const q = layerSearch.trim().toLocaleUpperCase('tr');
    if (!q) return layers;
    return layers.filter(l => (l.displayName || l.name).toLocaleUpperCase('tr').includes(q));
  }, [layerSearch, layers]);

  // "Tümünü göster" — görünüme sığdır
  const fitView = useCallback(() => {
    const v = viewerRef.current;
    if (!v || !v.bounds) return;
    const o = v.GetOrigin();
    v.FitView(v.bounds.minX - o.x, v.bounds.maxX - o.x, v.bounds.minY - o.y, v.bounds.maxY - o.y);
  }, []);

  // Ölçü ekleme: canvas tıklamalarını yakala
  const handleCanvasClick = useCallback((e) => {
    if (!measureMode) return;
    const v = viewerRef.current;
    if (!v) return;
    const rect = containerRef.current.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    // Ekran → dünya (viewer'ın unprojection'ı pointermove'da yapılıyor; biz kendi hesabımızı yapalım)
    const w = unprojectToWorld(v, sx, sy, rect.width, rect.height);
    if (!w) return;
    // Snap: 10 px yarıçapında en yakın uç nokta
    const pxToWorld = screenToWorldScale(v, rect.width, rect.height);
    const snapR = 10 * pxToWorld;
    const snapped = findNearest(endpointsRef.current, w, snapR) || w;
    setMeasurePoints((pts) => {
      if (pts.length === 0) return [snapped];
      if (pts.length === 1) return [...pts, snapped];
      return [snapped]; // üçüncü tıklama → yeni ölçü başlat
    });
  }, [measureMode]);

  const measureDist = useMemo(() => {
    if (measurePoints.length < 2) return null;
    const [a, b] = measurePoints;
    return Math.hypot(b.x - a.x, b.y - a.y);
  }, [measurePoints]);

  // Fullscreen
  const toggleFullscreen = useCallback(() => {
    const el = containerRef.current?.parentElement;
    if (!el) return;
    if (!document.fullscreenElement) { el.requestFullscreen?.(); setFullscreen(true); }
    else { document.exitFullscreen?.(); setFullscreen(false); }
  }, []);

  const loading = status.phase !== 'done' && status.phase !== 'error';
  const err = status.phase === 'error';

  return (
    <div className="relative w-full h-full bg-slate-900" data-testid="dxf-viewer">
      {/* Üst araç çubuğu */}
      <div className="absolute top-2 left-2 right-2 z-10 flex flex-wrap gap-1.5 items-center">
        <Button size="sm" variant="secondary" onClick={fitView} title="Tümünü göster" data-testid="dxf-fit">
          <Crosshair className="h-4 w-4 mr-1" />Sığdır
        </Button>
        <Button size="sm" variant="secondary" onClick={() => setDark(d => !d)} title="Arka plan" data-testid="dxf-theme">
          {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </Button>
        <Button size="sm" variant={measureMode ? 'default' : 'secondary'} className="max-md:hidden" onClick={() => { setMeasureMode(m => !m); setMeasurePoints([]); }} title="Ölçü" data-testid="dxf-measure-toggle">
          <Ruler className="h-4 w-4 mr-1" />{measureMode ? 'Ölçü AÇIK' : 'Ölçü'}
        </Button>
        {measureMode && (
          <Select value={unit} onValueChange={setUnit}>
            <SelectTrigger className="h-8 w-20 bg-white" data-testid="dxf-measure-unit"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="cm">cm</SelectItem>
              <SelectItem value="mm">mm</SelectItem>
              <SelectItem value="m">m</SelectItem>
            </SelectContent>
          </Select>
        )}
        <Button size="sm" variant="secondary" onClick={() => setShowLayers(v => !v)} title="Katmanlar" data-testid="dxf-layers-toggle">
          <LayersIcon className="h-4 w-4 mr-1" />Katman ({layers.length})
        </Button>
        <div className="flex-1" />
        {onDownload && (
          <Button size="sm" variant="secondary" onClick={onDownload} title="İndir" data-testid="dxf-download">
            <Download className="h-4 w-4" />
          </Button>
        )}
        <Button size="sm" variant="secondary" className="max-md:hidden" onClick={toggleFullscreen} title="Tam ekran" data-testid="dxf-fullscreen">
          {fullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
        </Button>
      </div>

      {/* Canvas konteyner */}
      <div
        ref={containerRef}
        onClick={handleCanvasClick}
        className="w-full h-full"
        style={{ touchAction: 'none', cursor: measureMode ? 'crosshair' : 'grab' }}
        data-testid="dxf-canvas-container"
      />

      {/* Mobil: ölçü aracı için büyük yuvarlak düğme */}
      <button
        type="button"
        onClick={() => { setMeasureMode(m => !m); setMeasurePoints([]); }}
        aria-pressed={measureMode}
        aria-label={measureMode ? 'Ölçüyü kapat' : 'Ölçü aracı'}
        className={`md:hidden absolute bottom-4 right-4 z-10 h-16 w-16 rounded-full shadow-xl flex items-center justify-center ${measureMode ? 'bg-emerald-600 text-white ring-4 ring-emerald-200' : 'bg-white text-slate-800'}`}
        data-testid="dxf-measure-fab"
      >
        <Ruler className="h-7 w-7" />
      </button>

      {/* Alt bilgi: koordinat + ölçü */}
      <div className="absolute bottom-2 left-2 z-10 flex flex-col gap-1 text-[11px] max-md:text-sm max-md:bottom-4 max-md:right-24">
        <div className="bg-black/60 text-white px-2 py-1 rounded font-mono" data-testid="dxf-coord">
          X: {coord.x.toFixed(1)} &nbsp; Y: {coord.y.toFixed(1)}
        </div>
        {measureDist != null && (
          <div className="bg-emerald-600 text-white px-2 py-1 rounded font-mono" data-testid="dxf-measure-result">
            Mesafe: {formatMeasurement(measureDist, unit)} ({unit})
          </div>
        )}
      </div>

      {/* Yükleniyor/hata overlay */}
      {loading && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/60 text-white">
          <div className="bg-white/10 rounded-lg px-5 py-4 min-w-[260px] text-center backdrop-blur">
            <div className="text-sm mb-2">Pafta yükleniyor…</div>
            <div className="w-full h-1.5 bg-white/20 rounded overflow-hidden">
              <div className="h-full bg-emerald-400 transition-all" style={{ width: `${status.pct}%` }} />
            </div>
            <div className="text-[11px] mt-1 opacity-70">{status.pct}% • {status.phase}</div>
          </div>
        </div>
      )}
      {err && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/70 text-white p-6">
          <div className="bg-red-900/80 rounded-lg px-5 py-4 max-w-md text-center">
            <div className="font-semibold mb-1">DXF açılamadı</div>
            <div className="text-xs opacity-90 mb-3">{status.err}</div>
            {onDownload && <Button size="sm" variant="secondary" onClick={onDownload}>Dosyayı indir</Button>}
          </div>
        </div>
      )}

      {/* Katman paneli (masaüstü: sağ sabit; mobil: alt çekmece) */}
      {showLayers && (
        <>
          <div className="hidden md:flex absolute top-14 right-2 bottom-12 z-10 w-72 bg-white rounded-lg shadow-xl flex-col" data-testid="dxf-layers-panel">
            <LayerPanelBody
              layers={filteredLayers}
              totalCount={layers.length}
              search={layerSearch}
              setSearch={setLayerSearch}
              onToggle={toggleLayer}
              onAll={toggleAllLayers}
              onClose={() => setShowLayers(false)}
            />
          </div>
          <div className="md:hidden absolute left-0 right-0 bottom-0 z-20 h-[70%] bg-white rounded-t-xl shadow-2xl flex flex-col" data-testid="dxf-layers-panel-mobile">
            <LayerPanelBody
              layers={filteredLayers}
              totalCount={layers.length}
              search={layerSearch}
              setSearch={setLayerSearch}
              onToggle={toggleLayer}
              onAll={toggleAllLayers}
              onClose={() => setShowLayers(false)}
            />
          </div>
        </>
      )}
    </div>
  );
}

function LayerPanelBody({ layers, totalCount, search, setSearch, onToggle, onAll, onClose }) {
  return (
    <>
      <div className="px-3 py-2 border-b flex items-center gap-2">
        <LayersIcon className="h-4 w-4" />
        <span className="font-semibold text-sm">Katmanlar</span>
        <span className="text-xs text-slate-500">({layers.length}/{totalCount})</span>
        <div className="flex-1" />
        <Button size="sm" variant="ghost" aria-label="Katman panelini kapat" onClick={onClose}><X className="h-4 w-4" /></Button>
      </div>
      <div className="px-3 py-2 border-b space-y-2">
        <div className="relative">
          <Search className="h-4 w-4 absolute left-2 top-2.5 text-slate-400" />
          <Input placeholder="Katmanda ara (ör. PİS)" value={search} onChange={e => setSearch(e.target.value)} className="pl-8 h-9" data-testid="dxf-layer-search" />
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" className="flex-1" onClick={() => onAll(true)} data-testid="dxf-layers-all-on">
            <Eye className="h-3 w-3 mr-1" />Tümünü aç
          </Button>
          <Button size="sm" variant="outline" className="flex-1" onClick={() => onAll(false)} data-testid="dxf-layers-all-off">
            <EyeOff className="h-3 w-3 mr-1" />Tümünü kapat
          </Button>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto">
        {layers.map(l => (
          <button
            key={l.name}
            onClick={() => onToggle(l.name, !l.visible)}
            className={`w-full flex items-center gap-2 px-3 py-2 text-sm border-b hover:bg-slate-50 max-md:min-h-dokunma ${l.visible ? '' : 'opacity-50'}`}
            data-testid={`dxf-layer-${l.name}`}
          >
            {l.visible ? <Eye className="h-4 w-4 text-emerald-600" /> : <EyeOff className="h-4 w-4 text-slate-400" />}
            <span className="w-3 h-3 rounded border" style={{ background: `#${(l.color >>> 0).toString(16).padStart(6, '0')}` }} />
            <span className="truncate text-left flex-1">{l.displayName || l.name}</span>
          </button>
        ))}
        {layers.length === 0 && <div className="p-4 text-center text-xs text-slate-500">Katman bulunamadı</div>}
      </div>
    </>
  );
}

/* ================= Yardımcılar ================= */

/** three.js kamera + canvas boyutu üzerinden ekran koordinatını dünyaya dönüştür. */
function unprojectToWorld(viewer, sx, sy, w, h) {
  try {
    const three = require('three');
    const ndc = new three.Vector3((sx / w) * 2 - 1, -(sy / h) * 2 + 1, 0);
    const cam = viewer.GetCamera();
    ndc.unproject(cam);
    const origin = viewer.GetOrigin();
    return { x: ndc.x + origin.x, y: ndc.y + origin.y };
  } catch {
    return null;
  }
}

/** 1 piksel kaç dünya birimidir — snap eşiği için. */
function screenToWorldScale(viewer, w, h) {
  try {
    const cam = viewer.GetCamera();
    // Ortografik kamera için: dünya genişliği = (right - left) / zoom
    const worldW = (cam.right - cam.left) / cam.zoom;
    return worldW / w;
  } catch { return 1; }
}

/** DXF entity'lerinden uç nokta/keşişim adaylarını topla. */
function extractEndpoints(dxf) {
  const out = [];
  if (!dxf || !Array.isArray(dxf.entities)) return out;
  for (const e of dxf.entities) {
    if (!e) continue;
    const t = e.type;
    if (t === 'LINE' && e.start && e.end) {
      out.push({ x: e.start.x, y: e.start.y });
      out.push({ x: e.end.x, y: e.end.y });
    } else if ((t === 'LWPOLYLINE' || t === 'POLYLINE') && Array.isArray(e.vertices)) {
      for (const v of e.vertices) if (v) out.push({ x: v.x, y: v.y });
    } else if (t === 'CIRCLE' && e.center) {
      out.push({ x: e.center.x, y: e.center.y });
    } else if (t === 'ARC' && e.center) {
      out.push({ x: e.center.x, y: e.center.y });
    } else if (t === 'POINT' && e.position) {
      out.push({ x: e.position.x, y: e.position.y });
    } else if (t === 'INSERT' && e.position) {
      out.push({ x: e.position.x, y: e.position.y });
    }
  }
  return out;
}

function findNearest(points, p, r) {
  if (!points || points.length === 0 || !r) return null;
  let best = null, bestD = r;
  for (const q of points) {
    const d = Math.hypot(q.x - p.x, q.y - p.y);
    if (d <= bestD) { bestD = d; best = q; }
  }
  return best;
}
