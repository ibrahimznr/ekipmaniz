import React, { useRef, useEffect, useImperativeHandle, forwardRef, useState, useCallback } from 'react';
import { fabric } from 'fabric';
import { Button } from '@/components/ui/button';
import { Pencil, Square, Circle as CircleIcon, Minus, Type, MousePointer2, Eraser, Undo2, Redo2, Trash2, Download, Plus } from 'lucide-react';

const PRESET_COLORS = ['#ef4444', '#3b82f6', '#10b981', '#f59e0b', '#000000', '#ffffff'];

/**
 * RafSketchCanvas — Fabric.js tabanlı tam özellikli çizim alanı.
 * Araçlar: Serbest çizim, Düz çizgi, Dikdörtgen, Çember, Metin, Seçim/Sil, Silgi
 * Ayarlar: Çizgi kalınlığı, Renk
 * Dış arayüz: ref ile exportImage() / clearCanvas()
 */
const RafSketchCanvas = forwardRef(({ width = 1000, height = 460, backgroundImage = '' }, ref) => {
  const canvasElRef = useRef(null);
  const canvasRef = useRef(null); // fabric canvas instance
  const [tool, setTool] = useState('free'); // free | line | rect | circle | text | select | eraser
  const [color, setColor] = useState('#ef4444');
  const [strokeWidth, setStrokeWidth] = useState(3);
  const historyRef = useRef({ undo: [], redo: [], suppress: false });

  // History push
  const pushHistory = useCallback(() => {
    const c = canvasRef.current;
    if (!c || historyRef.current.suppress) return;
    historyRef.current.undo.push(JSON.stringify(c.toJSON(['selectable'])));
    historyRef.current.redo = [];
    if (historyRef.current.undo.length > 50) historyRef.current.undo.shift();
  }, []);

  // Init fabric canvas once
  useEffect(() => {
    const c = new fabric.Canvas(canvasElRef.current, {
      isDrawingMode: true,
      backgroundColor: 'transparent',
      preserveObjectStacking: true,
      selection: false,
    });
    c.setWidth(width);
    c.setHeight(height);
    c.freeDrawingBrush.width = strokeWidth;
    c.freeDrawingBrush.color = color;
    canvasRef.current = c;

    c.on('path:created', pushHistory);
    c.on('object:added', (e) => { if (e.target?.type !== 'path') pushHistory(); });

    return () => { c.dispose(); };
    // eslint-disable-next-line
  }, []);

  // Load background image (existing saved sketch) — async callback'leri korumalı
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    let cancelled = false;
    if (!backgroundImage) {
      try { c.setBackgroundImage(null, c.renderAll.bind(c)); } catch (_e) { /* ignore */ }
      return () => { cancelled = true; };
    }
    fabric.Image.fromURL(backgroundImage, (img) => {
      // Component unmount edilmiş veya canvas dispose edilmişse geç callback'i yok say
      if (cancelled || !canvasRef.current || !img || !img.width) return;
      const live = canvasRef.current;
      // Fabric canvas dispose edildiyse contextContainer kaybolur
      if (!live.contextContainer) return;
      try {
        const scale = Math.min(width / img.width, height / img.height) || 1;
        img.set({ scaleX: scale, scaleY: scale, left: 0, top: 0, originX: 'left', originY: 'top' });
        live.setBackgroundImage(img, live.renderAll.bind(live));
      } catch (_e) {
        /* canvas disposed between calls */
      }
    }, { crossOrigin: 'anonymous' });
    return () => { cancelled = true; };
  }, [backgroundImage, width, height]);

  // Switch tools
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    c.off('mouse:down');
    c.off('mouse:move');
    c.off('mouse:up');

    if (tool === 'free') {
      c.isDrawingMode = true;
      c.selection = false;
      c.freeDrawingBrush = new fabric.PencilBrush(c);
      c.freeDrawingBrush.width = strokeWidth;
      c.freeDrawingBrush.color = color;
      return;
    }
    if (tool === 'eraser') {
      c.isDrawingMode = true;
      c.selection = false;
      // Beyaz üstünü boyama ile sil
      c.freeDrawingBrush = new fabric.PencilBrush(c);
      c.freeDrawingBrush.width = Math.max(8, strokeWidth * 3);
      c.freeDrawingBrush.color = '#ffffff';
      return;
    }
    if (tool === 'select') {
      c.isDrawingMode = false;
      c.selection = true;
      c.forEachObject((o) => o.set({ selectable: true }));
      c.requestRenderAll();
      return;
    }

    // Shape tools: free drawing kapat
    c.isDrawingMode = false;
    c.selection = false;
    c.forEachObject((o) => o.set({ selectable: false }));
    let shape = null;
    let startX = 0;
    let startY = 0;

    const onDown = (opt) => {
      const p = c.getPointer(opt.e);
      startX = p.x; startY = p.y;
      if (tool === 'line') {
        shape = new fabric.Line([p.x, p.y, p.x, p.y], { stroke: color, strokeWidth, selectable: false });
      } else if (tool === 'rect') {
        shape = new fabric.Rect({ left: p.x, top: p.y, width: 1, height: 1, fill: 'transparent', stroke: color, strokeWidth, selectable: false });
      } else if (tool === 'circle') {
        shape = new fabric.Ellipse({ left: p.x, top: p.y, rx: 1, ry: 1, fill: 'transparent', stroke: color, strokeWidth, originX: 'left', originY: 'top', selectable: false });
      } else if (tool === 'text') {
        const t = new fabric.IText('Metin', { left: p.x, top: p.y, fill: color, fontSize: Math.max(14, strokeWidth * 6), fontFamily: 'Arial', selectable: true, editable: true });
        c.add(t);
        c.setActiveObject(t);
        t.enterEditing();
        pushHistory();
        return;
      }
      if (shape) {
        historyRef.current.suppress = true;
        c.add(shape);
      }
    };

    const onMove = (opt) => {
      if (!shape) return;
      const p = c.getPointer(opt.e);
      if (tool === 'line') {
        shape.set({ x2: p.x, y2: p.y });
      } else if (tool === 'rect') {
        shape.set({ width: Math.abs(p.x - startX), height: Math.abs(p.y - startY), left: Math.min(p.x, startX), top: Math.min(p.y, startY) });
      } else if (tool === 'circle') {
        shape.set({ rx: Math.abs(p.x - startX) / 2, ry: Math.abs(p.y - startY) / 2, left: Math.min(p.x, startX), top: Math.min(p.y, startY) });
      }
      c.requestRenderAll();
    };

    const onUp = () => {
      if (shape) {
        historyRef.current.suppress = false;
        pushHistory();
      }
      shape = null;
    };

    c.on('mouse:down', onDown);
    c.on('mouse:move', onMove);
    c.on('mouse:up', onUp);
  }, [tool, color, strokeWidth, pushHistory]);

  // Add defect stamp (user can drag/rotate/resize via Fabric handles)
  const addStamp = useCallback((kind) => {
    const c = canvasRef.current;
    if (!c) return;
    const cx = c.getWidth() / 2;
    const cy = c.getHeight() / 2;
    let obj = null;
    const sw = 4; // sabit kalınlık — stamp'ler görsel tutarlılık için
    const sz = 30; // base size

    if (kind === 'xRed' || kind === 'xBlue') {
      const col = kind === 'xRed' ? '#dc2626' : '#2563eb';
      const l1 = new fabric.Line([-sz, -sz, sz, sz], { stroke: col, strokeWidth: sw, strokeLineCap: 'round' });
      const l2 = new fabric.Line([-sz, sz, sz, -sz], { stroke: col, strokeWidth: sw, strokeLineCap: 'round' });
      obj = new fabric.Group([l1, l2], { left: cx, top: cy, originX: 'center', originY: 'center' });
    } else if (kind === 'arrow') {
      const line = new fabric.Line([-sz, sz / 2, sz, -sz / 2], { stroke: '#dc2626', strokeWidth: sw, strokeLineCap: 'round' });
      const head = new fabric.Triangle({ width: 14, height: 18, fill: '#dc2626', left: sz, top: -sz / 2, originX: 'center', originY: 'center', angle: 115 });
      obj = new fabric.Group([line, head], { left: cx, top: cy, originX: 'center', originY: 'center' });
    } else if (kind === 'dashed') {
      obj = new fabric.Line([-sz, 0, sz, 0], {
        stroke: '#dc2626',
        strokeWidth: sw,
        strokeDashArray: [10, 8],
        strokeLineCap: 'round',
        left: cx, top: cy, originX: 'center', originY: 'center',
      });
    }

    if (obj) {
      c.add(obj);
      c.setActiveObject(obj);
      c.requestRenderAll();
      setTool('select');
      pushHistory();
    }
  }, [pushHistory]);

  // Delete key for selected (ama IText düzenleme modundayken karakter silmeye izin ver)
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Delete' || e.key === 'Backspace') {
        const c = canvasRef.current;
        if (!c) return;
        const active = c.getActiveObject();
        // Metin kutusu düzenleniyorsa karakter silmeye izin ver, nesneyi silme
        if (active && active.isEditing) return;
        const actives = c.getActiveObjects();
        if (actives?.length) {
          actives.forEach((o) => c.remove(o));
          c.discardActiveObject();
          c.requestRenderAll();
          pushHistory();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pushHistory]);

  // Metin düzenleme sırasında metnin yanında "✓ Tamam" butonu göster
  const [editingBtnPos, setEditingBtnPos] = useState(null); // { x, y } ya da null

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;

    const updatePos = (textObj) => {
      if (!textObj) { setEditingBtnPos(null); return; }
      const rect = textObj.getBoundingRect(true);
      const canvasEl = c.getElement();
      const parent = canvasEl.parentElement;
      if (!parent) return;
      // Fabric bounding rect zaten canvas-relative pixel koordinatlar
      setEditingBtnPos({ x: rect.left + rect.width + 4, y: rect.top });
    };

    const onEnter = (e) => updatePos(e.target);
    const onModified = (e) => { if (e.target?.isEditing) updatePos(e.target); };
    const onExit = () => setEditingBtnPos(null);

    c.on('text:editing:entered', onEnter);
    c.on('text:changed', onModified);
    c.on('object:moving', onModified);
    c.on('object:scaling', onModified);
    c.on('text:editing:exited', onExit);
    return () => {
      c.off('text:editing:entered', onEnter);
      c.off('text:changed', onModified);
      c.off('object:moving', onModified);
      c.off('object:scaling', onModified);
      c.off('text:editing:exited', onExit);
    };
  }, []);

  const finishTextEditing = () => {
    const c = canvasRef.current;
    if (!c) return;
    const active = c.getActiveObject();
    if (active?.isEditing) {
      active.exitEditing();
    }
    c.discardActiveObject();
    c.requestRenderAll();
    setEditingBtnPos(null);
  };

  // Imperative API
  useImperativeHandle(ref, () => ({
    exportImage: async () => {
      const c = canvasRef.current;
      if (!c) return null;
      return c.toDataURL({ format: 'png', quality: 0.9, multiplier: 1 });
    },
    exportPaths: async () => {
      const c = canvasRef.current;
      if (!c) return [];
      return c.getObjects();
    },
    clearCanvas: () => {
      const c = canvasRef.current;
      if (!c) return;
      c.clear();
      c.setBackgroundColor('transparent', c.renderAll.bind(c));
      historyRef.current.undo = [];
      historyRef.current.redo = [];
    },
    undo: () => {
      const c = canvasRef.current;
      if (!c) return;
      const h = historyRef.current;
      if (h.undo.length === 0) return;
      const current = JSON.stringify(c.toJSON());
      h.redo.push(current);
      const prev = h.undo.pop();
      h.suppress = true;
      c.loadFromJSON(prev, () => { c.renderAll(); h.suppress = false; });
    },
    redo: () => {
      const c = canvasRef.current;
      if (!c) return;
      const h = historyRef.current;
      if (h.redo.length === 0) return;
      const current = JSON.stringify(c.toJSON());
      h.undo.push(current);
      const next = h.redo.pop();
      h.suppress = true;
      c.loadFromJSON(next, () => { c.renderAll(); h.suppress = false; });
    },
    eraseMode: () => setTool('eraser'),
  }));

  const ToolBtn = ({ id, title, icon: Icon, testid }) => (
    <Button
      type="button"
      variant={tool === id ? 'default' : 'outline'}
      size="sm"
      onClick={() => setTool(id)}
      title={title}
      aria-label={title}
      aria-pressed={tool === id}
      data-testid={testid}
      className="h-8 w-8 p-0"
    >
      <Icon className="h-4 w-4" />
    </Button>
  );

  return (
    <div className="w-full">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2 bg-gray-50 border border-b-0 rounded-t px-2 py-2">
        <div className="flex gap-1 max-md:flex-wrap">
          <ToolBtn id="free" title="Serbest Çizim" icon={Pencil} testid="tool-free" />
          <ToolBtn id="line" title="Düz Çizgi" icon={Minus} testid="tool-line" />
          <ToolBtn id="rect" title="Dikdörtgen / Kare" icon={Square} testid="tool-rect" />
          <ToolBtn id="circle" title="Çember / Elips" icon={CircleIcon} testid="tool-circle" />
          <ToolBtn id="text" title="Metin Kutusu" icon={Type} testid="tool-text" />
          <ToolBtn id="eraser" title="Silgi" icon={Eraser} testid="tool-eraser" />
          <ToolBtn id="select" title="Seçim" icon={MousePointer2} testid="tool-select" />
        </div>

        <div className="h-6 w-px bg-gray-300 mx-1" />

        {/* Kusur İşaretleri (Stamp'ler) — tıkla ekle, sonra sürükle/döndür */}
        <div className="flex items-center gap-1 max-md:flex-wrap" title="Kusur İşaretleri — ekle, sürükle, döndür">
          <span className="text-[10px] text-gray-500 hidden md:inline mr-1">Kusur</span>
          <button type="button" onClick={() => addStamp('xRed')} data-testid="stamp-xRed" title="Kolon Deformasyon (Kırmızı X)" aria-label="Kolon Deformasyon (Kırmızı X)" className="max-md:min-w-dokunma h-8 w-8 border rounded flex items-center justify-center bg-white hover:bg-red-50">
            <span className="text-red-600 font-bold text-lg leading-none">✗</span>
          </button>
          <button type="button" onClick={() => addStamp('xBlue')} data-testid="stamp-xBlue" title="Kuşak Deformasyon (Mavi X)" aria-label="Kuşak Deformasyon (Mavi X)" className="max-md:min-w-dokunma h-8 w-8 border rounded flex items-center justify-center bg-white hover:bg-blue-50">
            <span className="text-blue-600 font-bold text-lg leading-none">✗</span>
          </button>
          <button type="button" onClick={() => addStamp('arrow')} data-testid="stamp-arrow" title="Eğim Yönü ve Miktarı (Kırmızı Ok)" aria-label="Eğim Yönü ve Miktarı (Kırmızı Ok)" className="max-md:min-w-dokunma h-8 w-8 border rounded flex items-center justify-center bg-white hover:bg-red-50">
            <span className="text-red-600 text-lg leading-none">↗</span>
          </button>
          <button type="button" onClick={() => addStamp('dashed')} data-testid="stamp-dashed" title="Kolon Koruma Yoktur (Kesik Çizgi)" aria-label="Kolon Koruma Yoktur (Kesik Çizgi)" className="max-md:min-w-dokunma h-8 w-8 border rounded flex items-center justify-center bg-white hover:bg-red-50">
            <span className="text-red-600 font-mono text-sm leading-none">— —</span>
          </button>
        </div>

        <div className="h-6 w-px bg-gray-300 mx-1" />

        {/* Stroke width */}
        <div className="flex items-center gap-1" title="Çizgi Kalınlığı">
          <span className="text-xs text-gray-600 hidden sm:inline">Kalınlık</span>
          <input
            type="range"
            min="1"
            max="16"
            value={strokeWidth}
            onChange={(e) => setStrokeWidth(Number(e.target.value))}
            className="w-20 max-md:h-12"
            aria-label="Çizgi kalınlığı"
            data-testid="stroke-width-slider"
          />
          <span className="text-xs w-5 text-gray-700">{strokeWidth}</span>
        </div>

        <div className="h-6 w-px bg-gray-300 mx-1" />

        {/* Color palette */}
        <div className="flex items-center gap-1 max-md:flex-wrap">
          {PRESET_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setColor(c)}
              className={`w-6 h-6 rounded border-2 max-md:min-w-dokunma ${color === c ? 'border-black ring-2 ring-offset-1 ring-blue-400' : 'border-gray-300'}`}
              style={{ backgroundColor: c }}
              title={c}
              aria-label={`Renk ${c}`}
              aria-pressed={color === c}
              data-testid={`color-${c.slice(1)}`}
            />
          ))}
          <input
            type="color"
            value={color}
            onChange={(e) => setColor(e.target.value)}
            className="w-6 h-6 border border-gray-300 rounded cursor-pointer max-md:min-w-dokunma"
            title="Özel renk"
            aria-label="Özel renk"
            data-testid="color-custom"
          />
        </div>

        <div className="h-6 w-px bg-gray-300 mx-1" />

        {/* History */}
        <div className="flex gap-1 ml-auto max-md:flex-wrap">
          <Button type="button" variant="outline" size="sm" onClick={() => ref.current?.undo()} title="Geri Al" aria-label="Geri al" className="h-8 w-8 p-0"><Undo2 className="h-4 w-4" /></Button>
          <Button type="button" variant="outline" size="sm" onClick={() => ref.current?.redo()} title="İleri Al" aria-label="İleri al" className="h-8 w-8 p-0"><Redo2 className="h-4 w-4" /></Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              const c = canvasRef.current;
              if (!c) return;
              const active = c.getActiveObjects();
              if (active?.length) {
                active.forEach((o) => c.remove(o));
                c.discardActiveObject();
                c.requestRenderAll();
                pushHistory();
              }
            }}
            title="Seçili Sil"
            aria-label="Seçili öğeyi sil"
            className="h-8 w-8 p-0"
          ><Trash2 className="h-4 w-4" /></Button>
        </div>
      </div>

      {/* Canvas — dar alanda tuval (sabit genişlik) kendi kutusunda yatay kayar, sayfa taşmaz */}
      <div className="overflow-x-auto overscroll-x-contain rounded-b" role="region" aria-label="Kroki çizim alanı" tabIndex={0}>
      <div className="border border-gray-300 rounded-b bg-white relative w-max min-w-full" style={{ height }} data-testid="raf-canvas-wrap">
        <canvas ref={canvasElRef} />
        {editingBtnPos && (
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={finishTextEditing}
            style={{ left: Math.max(2, editingBtnPos.x), top: Math.max(2, editingBtnPos.y - 8) }}
            className="absolute z-30 h-8 w-8 rounded-full bg-green-600 hover:bg-green-700 text-white shadow-lg flex items-center justify-center transition-transform hover:scale-110"
            title="Metni kaydet (düzenlemeyi bitir)"
            data-testid="text-finish-btn"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
            </svg>
          </button>
        )}
      </div>
      </div>
    </div>
  );
});

RafSketchCanvas.displayName = 'RafSketchCanvas';
export default RafSketchCanvas;
