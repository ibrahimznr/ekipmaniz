/**
 * GDraftCanvas - Dijital çizim bileşeni
 * - Izgara (grid) arka plan
 * - Parmak/Kalem/Mouse ile serbest çizim
 * - Sürükle-bırak doğalgaz sembolleri (Sayaç, Kombi, Vana, Boru, Şofben...)
 * - Undo, Redo, Sil, Kaydet
 * - exportDataURL() & getSymbols() / getStrokes() public API
 */
import React, {
  forwardRef, useImperativeHandle, useRef, useState, useEffect, useCallback
} from 'react';
import {
  Pencil, Eraser, Trash2, Undo2, Redo2,
  MousePointer2, Move, RotateCw
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';

// Symbol palette (label, emoji-ish vector via inline SVG)
// We render SVG icons on canvas using a small SVG-to-image cache.
const SYMBOLS = [
  { id: 'sayac', label: 'Sayaç', color: '#1e40af' },
  { id: 'kombi', label: 'Kombi', color: '#dc2626' },
  { id: 'sofben', label: 'Şofben', color: '#ea580c' },
  { id: 'vana', label: 'Vana', color: '#059669' },
  { id: 'kuresel-vana', label: 'Küresel V.', color: '#0d9488' },
  { id: 'regulator', label: 'Regülatör', color: '#7c3aed' },
  { id: 'tee', label: 'T Bağlantı', color: '#374151' },
  { id: 'dirsek', label: 'Dirsek', color: '#374151' },
  { id: 'baca', label: 'Baca', color: '#525252' },
  { id: 'menfez', label: 'Menfez', color: '#0891b2' },
];

// Build SVG markup per symbol type
const symbolSVG = (type, color, size = 56) => {
  const s = size;
  const stroke = `stroke="${color}" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round"`;
  switch (type) {
    case 'sayac':
      return `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 56 56">
        <rect x="8" y="14" width="40" height="28" rx="4" ${stroke}/>
        <circle cx="20" cy="28" r="6" ${stroke}/>
        <line x1="20" y1="22" x2="20" y2="28" ${stroke}/>
        <text x="32" y="32" font-family="Arial" font-size="9" fill="${color}">m³</text>
      </svg>`;
    case 'kombi':
      return `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 56 56">
        <rect x="10" y="8" width="36" height="40" rx="3" ${stroke}/>
        <circle cx="20" cy="20" r="3" ${stroke}/>
        <circle cx="36" cy="20" r="3" ${stroke}/>
        <rect x="16" y="32" width="24" height="10" rx="2" ${stroke}/>
        <text x="22" y="40" font-family="Arial" font-size="7" fill="${color}">KOMBİ</text>
      </svg>`;
    case 'sofben':
      return `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 56 56">
        <rect x="14" y="10" width="28" height="36" rx="3" ${stroke}/>
        <circle cx="28" cy="22" r="4" ${stroke}/>
        <line x1="20" y1="36" x2="36" y2="36" ${stroke}/>
        <text x="18" y="44" font-family="Arial" font-size="7" fill="${color}">ŞOFBEN</text>
      </svg>`;
    case 'vana':
      return `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 56 56">
        <line x1="6" y1="28" x2="20" y2="28" ${stroke}/>
        <line x1="36" y1="28" x2="50" y2="28" ${stroke}/>
        <polygon points="20,18 36,38 36,18 20,38" ${stroke}/>
        <line x1="28" y1="14" x2="28" y2="8" ${stroke}/>
        <rect x="22" y="4" width="12" height="4" ${stroke}/>
      </svg>`;
    case 'kuresel-vana':
      return `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 56 56">
        <line x1="6" y1="28" x2="20" y2="28" ${stroke}/>
        <line x1="36" y1="28" x2="50" y2="28" ${stroke}/>
        <circle cx="28" cy="28" r="9" ${stroke}/>
        <line x1="28" y1="19" x2="28" y2="9" ${stroke}/>
        <rect x="22" y="5" width="12" height="4" ${stroke}/>
      </svg>`;
    case 'regulator':
      return `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 56 56">
        <line x1="6" y1="32" x2="50" y2="32" ${stroke}/>
        <circle cx="28" cy="22" r="10" ${stroke}/>
        <line x1="28" y1="22" x2="28" y2="32" ${stroke}/>
        <line x1="22" y1="22" x2="34" y2="22" ${stroke}/>
      </svg>`;
    case 'tee':
      return `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 56 56">
        <line x1="6" y1="28" x2="50" y2="28" ${stroke}/>
        <line x1="28" y1="28" x2="28" y2="50" ${stroke}/>
        <circle cx="28" cy="28" r="3" fill="${color}" stroke="${color}"/>
      </svg>`;
    case 'dirsek':
      return `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 56 56">
        <path d="M 8 28 L 28 28 Q 32 28 32 32 L 32 50" ${stroke}/>
      </svg>`;
    case 'baca':
      return `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 56 56">
        <rect x="20" y="8" width="16" height="40" ${stroke}/>
        <line x1="22" y1="14" x2="34" y2="14" ${stroke}/>
        <line x1="22" y1="22" x2="34" y2="22" ${stroke}/>
        <line x1="22" y1="30" x2="34" y2="30" ${stroke}/>
        <line x1="22" y1="38" x2="34" y2="38" ${stroke}/>
      </svg>`;
    case 'menfez':
      return `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 56 56">
        <rect x="8" y="14" width="40" height="28" rx="2" ${stroke}/>
        <line x1="14" y1="22" x2="42" y2="22" ${stroke}/>
        <line x1="14" y1="28" x2="42" y2="28" ${stroke}/>
        <line x1="14" y1="34" x2="42" y2="34" ${stroke}/>
      </svg>`;
    default:
      return `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}"><circle cx="${s/2}" cy="${s/2}" r="${s/2-4}" ${stroke}/></svg>`;
  }
};

// Cache loaded symbol images
const imageCache = {};
const getSymbolImage = (id, color) => {
  const key = `${id}_${color}`;
  if (imageCache[key]) return imageCache[key];
  const svg = symbolSVG(id, color, 56);
  const img = new Image();
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  imageCache[key] = img;
  return img;
};

const GRID_SIZE = 25;
const SYMBOL_SIZE = 56;

const GDraftCanvas = forwardRef((props, ref) => {
  const canvasRef = useRef(null);
  const containerRef = useRef(null);
  const [tool, setTool] = useState('pen'); // pen | eraser | select
  const [color, setColor] = useState('#0f172a');
  const [width, setWidth] = useState(2);
  const [strokes, setStrokes] = useState([]); // [{points:[{x,y}], color, width, eraser}]
  const [redoStack, setRedoStack] = useState([]);
  const [symbols, setSymbols] = useState([]); // [{id,type,color,x,y,rotation,label}]
  const [draggingSymbolIndex, setDraggingSymbolIndex] = useState(null);
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const [isDrawing, setIsDrawing] = useState(false);
  const [currentStroke, setCurrentStroke] = useState(null);
  const [size, setSize] = useState({ w: 1000, h: 600 });
  const [paletteDragSymbol, setPaletteDragSymbol] = useState(null);

  // Resize canvas to container
  useEffect(() => {
    const updateSize = () => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (rect) {
        setSize({ w: Math.max(640, rect.width), h: 600 });
      }
    };
    updateSize();
    window.addEventListener('resize', updateSize);
    return () => window.removeEventListener('resize', updateSize);
  }, []);

  // Render
  const render = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const W = canvas.width;
    const H = canvas.height;

    // White background
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);

    // Grid
    ctx.strokeStyle = '#e5e7eb';
    ctx.lineWidth = 1;
    for (let x = 0; x <= W; x += GRID_SIZE) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();
    }
    for (let y = 0; y <= H; y += GRID_SIZE) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }
    // Major gridlines every 5
    ctx.strokeStyle = '#cbd5e1';
    for (let x = 0; x <= W; x += GRID_SIZE * 5) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
    }
    for (let y = 0; y <= H; y += GRID_SIZE * 5) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
    }

    // Strokes
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    [...strokes, currentStroke].filter(Boolean).forEach((s) => {
      if (!s.points || s.points.length === 0) return;
      ctx.strokeStyle = s.eraser ? '#ffffff' : s.color;
      ctx.lineWidth = s.eraser ? Math.max(8, s.width * 4) : s.width;
      ctx.beginPath();
      ctx.moveTo(s.points[0].x, s.points[0].y);
      for (let i = 1; i < s.points.length; i++) {
        ctx.lineTo(s.points[i].x, s.points[i].y);
      }
      ctx.stroke();
    });

    // Symbols
    symbols.forEach((sym, idx) => {
      const img = getSymbolImage(sym.type, sym.color);
      ctx.save();
      ctx.translate(sym.x, sym.y);
      ctx.rotate(((sym.rotation || 0) * Math.PI) / 180);
      try {
        ctx.drawImage(img, -SYMBOL_SIZE / 2, -SYMBOL_SIZE / 2, SYMBOL_SIZE, SYMBOL_SIZE);
      } catch (e) { /* image may not be loaded yet */ }
      // Label
      ctx.fillStyle = sym.color;
      ctx.font = '11px Arial';
      ctx.textAlign = 'center';
      ctx.fillText(sym.label, 0, SYMBOL_SIZE / 2 + 12);
      // Selection outline
      if (idx === draggingSymbolIndex) {
        ctx.strokeStyle = '#3b82f6';
        ctx.setLineDash([4, 4]);
        ctx.strokeRect(-SYMBOL_SIZE / 2 - 2, -SYMBOL_SIZE / 2 - 2, SYMBOL_SIZE + 4, SYMBOL_SIZE + 4);
        ctx.setLineDash([]);
      }
      ctx.restore();
    });
  }, [strokes, currentStroke, symbols, draggingSymbolIndex]);

  useEffect(() => {
    render();
  }, [render, size]);

  // Re-render when symbol images load
  useEffect(() => {
    const timer = setInterval(render, 500);
    setTimeout(() => clearInterval(timer), 3000); // ensure images load
    return () => clearInterval(timer);
  }, [render]);

  const getCanvasPoint = (evt) => {
    const canvas = canvasRef.current;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const clientX = evt.touches ? evt.touches[0].clientX : evt.clientX;
    const clientY = evt.touches ? evt.touches[0].clientY : evt.clientY;
    return {
      x: (clientX - rect.left) * scaleX,
      y: (clientY - rect.top) * scaleY,
    };
  };

  const findSymbolAt = (x, y) => {
    for (let i = symbols.length - 1; i >= 0; i--) {
      const s = symbols[i];
      if (Math.abs(x - s.x) <= SYMBOL_SIZE / 2 && Math.abs(y - s.y) <= SYMBOL_SIZE / 2) {
        return i;
      }
    }
    return -1;
  };

  // Pointer events
  const handleDown = (evt) => {
    evt.preventDefault();
    const p = getCanvasPoint(evt);

    if (tool === 'select') {
      const idx = findSymbolAt(p.x, p.y);
      if (idx >= 0) {
        setDraggingSymbolIndex(idx);
        setDragOffset({ x: p.x - symbols[idx].x, y: p.y - symbols[idx].y });
      }
      return;
    }

    setIsDrawing(true);
    setCurrentStroke({
      points: [p],
      color,
      width,
      eraser: tool === 'eraser',
    });
  };

  const handleMove = (evt) => {
    const p = getCanvasPoint(evt);

    if (draggingSymbolIndex !== null) {
      setSymbols((prev) => {
        const next = [...prev];
        next[draggingSymbolIndex] = {
          ...next[draggingSymbolIndex],
          x: p.x - dragOffset.x,
          y: p.y - dragOffset.y,
        };
        return next;
      });
      return;
    }

    if (!isDrawing || !currentStroke) return;
    setCurrentStroke({
      ...currentStroke,
      points: [...currentStroke.points, p],
    });
  };

  const handleUp = () => {
    if (draggingSymbolIndex !== null) {
      setDraggingSymbolIndex(null);
      return;
    }
    if (isDrawing && currentStroke && currentStroke.points.length > 0) {
      setStrokes((prev) => [...prev, currentStroke]);
      setRedoStack([]);
    }
    setIsDrawing(false);
    setCurrentStroke(null);
  };

  // Drop from palette
  const onCanvasDragOver = (e) => e.preventDefault();
  const onCanvasDrop = (e) => {
    e.preventDefault();
    if (!paletteDragSymbol) return;
    const canvas = canvasRef.current;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const x = (e.clientX - rect.left) * scaleX;
    const y = (e.clientY - rect.top) * scaleY;
    setSymbols((prev) => [
      ...prev,
      {
        id: `sym-${Date.now()}`,
        type: paletteDragSymbol.id,
        label: paletteDragSymbol.label,
        color: paletteDragSymbol.color,
        x,
        y,
        rotation: 0,
      },
    ]);
    setPaletteDragSymbol(null);
  };

  const handleUndo = () => {
    if (strokes.length === 0 && symbols.length === 0) return;
    // Prefer to undo last action: heuristic - undo last stroke, else last symbol
    if (strokes.length > 0) {
      const last = strokes[strokes.length - 1];
      setRedoStack((prev) => [...prev, { type: 'stroke', data: last }]);
      setStrokes((prev) => prev.slice(0, -1));
    } else {
      const last = symbols[symbols.length - 1];
      setRedoStack((prev) => [...prev, { type: 'symbol', data: last }]);
      setSymbols((prev) => prev.slice(0, -1));
    }
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const last = redoStack[redoStack.length - 1];
    setRedoStack((prev) => prev.slice(0, -1));
    if (last.type === 'stroke') setStrokes((prev) => [...prev, last.data]);
    else setSymbols((prev) => [...prev, last.data]);
  };

  const handleClear = () => {
    if (!window.confirm('Tüm çizimi silmek istiyor musunuz?')) return;
    setStrokes([]);
    setSymbols([]);
    setRedoStack([]);
  };

  const handleRotateSelected = () => {
    if (draggingSymbolIndex === null) return;
    setSymbols((prev) => {
      const next = [...prev];
      next[draggingSymbolIndex] = {
        ...next[draggingSymbolIndex],
        rotation: (next[draggingSymbolIndex].rotation || 0) + 45,
      };
      return next;
    });
  };

  const handleDeleteSelected = () => {
    if (draggingSymbolIndex === null) return;
    setSymbols((prev) => prev.filter((_, i) => i !== draggingSymbolIndex));
    setDraggingSymbolIndex(null);
  };

  // Public API
  useImperativeHandle(ref, () => ({
    exportDataURL: () => {
      try {
        return canvasRef.current?.toDataURL('image/png');
      } catch (e) {
        return null;
      }
    },
    getSymbols: () => symbols,
    getStrokes: () => strokes,
    clear: () => {
      setStrokes([]);
      setSymbols([]);
      setRedoStack([]);
    },
  }));

  return (
    <div className="space-y-3">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2 bg-gray-50 p-2 rounded-lg border">
        <Button
          variant={tool === 'pen' ? 'default' : 'outline'}
          size="sm"
          onClick={() => setTool('pen')}
          className={tool === 'pen' ? 'bg-blue-600 hover:bg-blue-700' : ''}
        >
          <Pencil className="h-4 w-4 mr-1" /> Kalem
        </Button>
        <Button
          variant={tool === 'eraser' ? 'default' : 'outline'}
          size="sm"
          onClick={() => setTool('eraser')}
        >
          <Eraser className="h-4 w-4 mr-1" /> Silgi
        </Button>
        <Button
          variant={tool === 'select' ? 'default' : 'outline'}
          size="sm"
          onClick={() => setTool('select')}
        >
          <MousePointer2 className="h-4 w-4 mr-1" /> Seç
        </Button>
        <div className="h-6 w-px bg-gray-300 mx-1" />
        <input
          type="color"
          value={color}
          onChange={(e) => setColor(e.target.value)}
          className="w-9 h-9 rounded border cursor-pointer"
          title="Renk"
        />
        <div className="flex items-center gap-2 px-2">
          <span className="text-xs text-gray-600">Kalınlık:</span>
          <div className="w-32">
            <Slider
              value={[width]}
              min={1}
              max={10}
              step={1}
              onValueChange={(v) => setWidth(v[0])}
            />
          </div>
          <span className="text-xs text-gray-600 w-4">{width}</span>
        </div>
        <div className="h-6 w-px bg-gray-300 mx-1" />
        <Button variant="outline" size="sm" onClick={handleUndo}>
          <Undo2 className="h-4 w-4" />
        </Button>
        <Button variant="outline" size="sm" onClick={handleRedo}>
          <Redo2 className="h-4 w-4" />
        </Button>
        {tool === 'select' && draggingSymbolIndex !== null && (
          <>
            <Button variant="outline" size="sm" onClick={handleRotateSelected}>
              <RotateCw className="h-4 w-4 mr-1" /> 45°
            </Button>
            <Button variant="outline" size="sm" className="text-red-600" onClick={handleDeleteSelected}>
              <Trash2 className="h-4 w-4" />
            </Button>
          </>
        )}
        <div className="ml-auto">
          <Button variant="outline" size="sm" onClick={handleClear} className="text-red-600">
            <Trash2 className="h-4 w-4 mr-1" /> Temizle
          </Button>
        </div>
      </div>

      {/* Symbols Palette */}
      <div className="flex items-center gap-2 overflow-x-auto py-2 px-2 bg-blue-50 border border-blue-200 rounded-lg">
        <span className="text-xs font-medium text-blue-800 whitespace-nowrap pr-2">Semboller (sürükle-bırak):</span>
        {SYMBOLS.map((s) => (
          <div
            key={s.id}
            draggable
            onDragStart={() => setPaletteDragSymbol(s)}
            onDragEnd={() => setPaletteDragSymbol(null)}
            className="flex flex-col items-center gap-0.5 px-2 py-1 bg-white rounded border border-blue-200 hover:border-blue-500 cursor-grab active:cursor-grabbing flex-shrink-0"
            title={`${s.label} (sürükleyip bırakın)`}
          >
            <div
              className="w-9 h-9 flex items-center justify-center"
              dangerouslySetInnerHTML={{ __html: symbolSVG(s.id, s.color, 36) }}
            />
            <span className="text-[10px] text-gray-700">{s.label}</span>
          </div>
        ))}
      </div>

      {/* Canvas */}
      <div
        ref={containerRef}
        className="relative w-full border-2 border-dashed border-blue-300 rounded-lg overflow-hidden bg-white"
        style={{ touchAction: 'none' }}
        onDragOver={onCanvasDragOver}
        onDrop={onCanvasDrop}
      >
        <canvas
          ref={canvasRef}
          width={size.w}
          height={size.h}
          className="w-full block cursor-crosshair"
          style={{
            touchAction: 'none',
            cursor: tool === 'select' ? 'pointer' : (tool === 'eraser' ? 'cell' : 'crosshair'),
          }}
          onMouseDown={handleDown}
          onMouseMove={handleMove}
          onMouseUp={handleUp}
          onMouseLeave={handleUp}
          onTouchStart={handleDown}
          onTouchMove={handleMove}
          onTouchEnd={handleUp}
        />
      </div>

      <p className="text-xs text-gray-500">
        İpucu: Sembolleri sürükleyip canvas'a bırakın. Konumlandırmak için "Seç" aracını seçin ve sembolü taşıyın. Mobilde parmak ile çizebilirsiniz.
      </p>
    </div>
  );
});

GDraftCanvas.displayName = 'GDraftCanvas';

export default GDraftCanvas;
