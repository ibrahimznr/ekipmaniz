/**
 * DxfKanvas — DXF koordinatlarında (y yukarı) çizim yapan, kaydırma / tekerlek ve iki parmakla
 * yakınlaştırma destekli Canvas2D yüzeyi.
 *
 * Props:
 *  - kutu: [x1, y1, x2, y2] başlangıçta sığdırılacak dünya kutusu
 *  - ciz(ctx, g): çizim fonksiyonu; g = { T(x,y)→[sx,sy], olcek (px/birim), W, H, ters(sx,sy)→[x,y] }
 *  - mod: 'kaydir' (varsayılan) | 'dikdortgen' (sürükleyerek kutu çizer) | 'olcu' (iki nokta seçer)
 *  - onTikla(x, y): sürükleme olmadan dokunma/tıklama (dünya koordinatı)
 *  - onDikdortgen([x1,y1,x2,y2])
 *  - surum: değiştiğinde yeniden çizer (ciz'in bağımlılıkları)
 */
import React, { useCallback, useEffect, useImperativeHandle, useRef, useState, forwardRef } from 'react';
import { ZoomIn, ZoomOut, Maximize } from 'lucide-react';

const DxfKanvas = forwardRef(function DxfKanvas(
  { kutu, ciz, mod = 'kaydir', onTikla, onDikdortgen, surum, yukseklik = 'h-[60vh] min-h-[320px]', etiket = 'Plan önizlemesi' },
  ref,
) {
  const kapRef = useRef(null);
  const canvasRef = useRef(null);
  const gorunum = useRef({ ox: 0, oy: 0, s: 1 });
  const boyut = useRef({ W: 0, H: 0, dpr: 1 });
  const isaretciler = useRef(new Map());
  const surukle = useRef(null);
  const [dikdortgen, setDikdortgen] = useState(null); // ekran koordinatı [x1,y1,x2,y2]
  const [, setTik] = useState(0);

  const T = useCallback((x, y) => {
    const g = gorunum.current;
    return [g.ox + x * g.s, g.oy - y * g.s];
  }, []);
  const ters = useCallback((sx, sy) => {
    const g = gorunum.current;
    return [(sx - g.ox) / g.s, (g.oy - sy) / g.s];
  }, []);

  const yenidenCiz = useCallback(() => {
    const c = canvasRef.current;
    if (!c) return;
    const { W, H, dpr } = boyut.current;
    const ctx = c.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);
    if (ciz) ciz(ctx, { T, ters, olcek: gorunum.current.s, W, H });
  }, [ciz, T, ters]);

  const sigdir = useCallback(() => {
    const { W, H } = boyut.current;
    if (!kutu || !W || !H) return;
    const [x1, y1, x2, y2] = kutu;
    const w = Math.max(x2 - x1, 1e-6);
    const h = Math.max(y2 - y1, 1e-6);
    const s = Math.min((W - 40) / w, (H - 40) / h);
    gorunum.current = { s, ox: (W - w * s) / 2 - x1 * s, oy: H - (H - h * s) / 2 + y1 * s };
    yenidenCiz();
  }, [kutu, yenidenCiz]);

  const yakinlas = useCallback((k, sx, sy) => {
    const g = gorunum.current;
    const { W, H } = boyut.current;
    const cx = sx ?? W / 2;
    const cy = sy ?? H / 2;
    g.ox = cx - (cx - g.ox) * k;
    g.oy = cy - (cy - g.oy) * k;
    g.s *= k;
    yenidenCiz();
  }, [yenidenCiz]);

  const merkezle = useCallback((x, y, enAzOlcek) => {
    const { W, H } = boyut.current;
    const g = gorunum.current;
    if (enAzOlcek && g.s < enAzOlcek) g.s = enAzOlcek;
    g.ox = W / 2 - x * g.s;
    g.oy = H / 2 + y * g.s;
    yenidenCiz();
  }, [yenidenCiz]);

  useImperativeHandle(ref, () => ({ sigdir, yakinlas, merkezle, yenidenCiz, olcek: () => gorunum.current.s }),
    [sigdir, yakinlas, merkezle, yenidenCiz]);

  // Boyut değişimi
  useEffect(() => {
    const kap = kapRef.current;
    if (!kap) return undefined;
    let ilk = true;
    const ro = new ResizeObserver(() => {
      const r = kap.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      boyut.current = { W: r.width, H: r.height, dpr };
      const c = canvasRef.current;
      if (!c) return;
      c.width = Math.round(r.width * dpr);
      c.height = Math.round(r.height * dpr);
      c.style.width = `${r.width}px`;
      c.style.height = `${r.height}px`;
      if (ilk) { ilk = false; sigdir(); } else yenidenCiz();
    });
    ro.observe(kap);
    return () => ro.disconnect();
    // eslint-disable-next-line
  }, []);

  useEffect(() => { sigdir(); /* kutu değişince sığdır */ }, [kutu]); // eslint-disable-line
  useEffect(() => { yenidenCiz(); }, [surum, yenidenCiz]);

  // Tekerlek (pasif olmayan dinleyici)
  useEffect(() => {
    const c = canvasRef.current;
    const tekerlek = (e) => {
      e.preventDefault();
      const r = c.getBoundingClientRect();
      yakinlas(e.deltaY < 0 ? 1.2 : 1 / 1.2, e.clientX - r.left, e.clientY - r.top);
    };
    c.addEventListener('wheel', tekerlek, { passive: false });
    return () => c.removeEventListener('wheel', tekerlek);
  }, [yakinlas]);

  const yerel = (e) => {
    const r = canvasRef.current.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };

  const asagi = (e) => {
    try { canvasRef.current.setPointerCapture(e.pointerId); } catch { /* sentetik/iptal edilmiş işaretçi */ }
    // Fare/kalem tek işaretçidir; kaybolmuş (pointerup'ı gelmemiş) kayıtlar iki parmak sanılmasın
    if (e.pointerType !== 'touch') isaretciler.current.clear();
    const p = yerel(e);
    isaretciler.current.set(e.pointerId, p);
    if (isaretciler.current.size === 2) {
      const [a, b] = [...isaretciler.current.values()];
      surukle.current = { tur: 'pinch', mesafe: Math.hypot(a[0] - b[0], a[1] - b[1]), merkez: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] };
      setDikdortgen(null);
      return;
    }
    surukle.current = { tur: mod === 'dikdortgen' ? 'kutu' : 'kaydir', bas: p, son: p, hareket: 0 };
  };

  const hareket = (e) => {
    if (e.pointerType === 'touch' ? !isaretciler.current.has(e.pointerId) : !surukle.current) return;
    const p = yerel(e);
    if (e.pointerType === 'touch') isaretciler.current.set(e.pointerId, p);
    const s = surukle.current;
    if (!s) return;
    if (s.tur === 'pinch' && isaretciler.current.size === 2) {
      const [a, b] = [...isaretciler.current.values()];
      const m = Math.hypot(a[0] - b[0], a[1] - b[1]);
      const merkez = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const g = gorunum.current;
      g.ox += merkez[0] - s.merkez[0];
      g.oy += merkez[1] - s.merkez[1];
      if (s.mesafe > 0) yakinlas(m / s.mesafe, merkez[0], merkez[1]);
      else yenidenCiz();
      s.mesafe = m;
      s.merkez = merkez;
      return;
    }
    s.hareket += Math.abs(p[0] - s.son[0]) + Math.abs(p[1] - s.son[1]);
    if (s.tur === 'kaydir') {
      const g = gorunum.current;
      g.ox += p[0] - s.son[0];
      g.oy += p[1] - s.son[1];
      yenidenCiz();
    } else if (s.tur === 'kutu') {
      setDikdortgen([s.bas[0], s.bas[1], p[0], p[1]]);
    }
    s.son = p;
  };

  const yukari = (e) => {
    if (e.pointerType !== 'touch') isaretciler.current.clear();
    else isaretciler.current.delete(e.pointerId);
    const s = surukle.current;
    if (!s) return;
    if (s.tur === 'pinch') {
      if (isaretciler.current.size === 0) surukle.current = null;
      return;
    }
    surukle.current = null;
    if (s.hareket < 6) {
      setDikdortgen(null);
      if (onTikla) onTikla(...ters(...s.bas));
      return;
    }
    if (s.tur === 'kutu') {
      const [a, b] = [ters(s.bas[0], s.bas[1]), ters(s.son[0], s.son[1])];
      setDikdortgen(null);
      if (onDikdortgen) onDikdortgen([Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])]);
    }
    setTik((t) => t + 1);
  };

  return (
    <div className="relative">
      <div ref={kapRef} className={`relative w-full ${yukseklik} rounded-lg border bg-white overflow-hidden`}>
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={etiket}
          className={`block touch-none select-none ${mod === 'kaydir' ? 'cursor-grab active:cursor-grabbing' : 'cursor-crosshair'}`}
          onPointerDown={asagi}
          onPointerMove={hareket}
          onPointerUp={yukari}
          onPointerCancel={yukari}
        />
        {dikdortgen && (
          <div
            className="absolute border-2 border-dashed border-blue-600 bg-blue-500/10 pointer-events-none"
            style={{
              left: Math.min(dikdortgen[0], dikdortgen[2]), top: Math.min(dikdortgen[1], dikdortgen[3]),
              width: Math.abs(dikdortgen[2] - dikdortgen[0]), height: Math.abs(dikdortgen[3] - dikdortgen[1]),
            }}
          />
        )}
      </div>
      <div className="mt-2 flex justify-end gap-2">
        <button type="button" onClick={() => yakinlas(1.4)} aria-label="Yakınlaştır"
          className="h-12 w-12 md:h-9 md:w-9 rounded-lg bg-white/95 border shadow flex items-center justify-center hover:bg-gray-50">
          <ZoomIn className="h-5 w-5" />
        </button>
        <button type="button" onClick={() => yakinlas(1 / 1.4)} aria-label="Uzaklaştır"
          className="h-12 w-12 md:h-9 md:w-9 rounded-lg bg-white/95 border shadow flex items-center justify-center hover:bg-gray-50">
          <ZoomOut className="h-5 w-5" />
        </button>
        <button type="button" onClick={sigdir} aria-label="Tümünü sığdır"
          className="h-12 w-12 md:h-9 md:w-9 rounded-lg bg-white/95 border shadow flex items-center justify-center hover:bg-gray-50">
          <Maximize className="h-5 w-5" />
        </button>
      </div>
    </div>
  );
});

export default DxfKanvas;

/** Düz [x1,y1,x2,y2,...] dizisini tek path olarak çizer. */
export function cizgiler(ctx, T, duz, renk, kalinlik = 1) {
  if (!duz || !duz.length) return;
  ctx.strokeStyle = renk;
  ctx.lineWidth = kalinlik;
  ctx.beginPath();
  for (let i = 0; i + 3 < duz.length; i += 4) {
    const [a, b] = T(duz[i], duz[i + 1]);
    const [c, d] = T(duz[i + 2], duz[i + 3]);
    ctx.moveTo(a, b);
    ctx.lineTo(c, d);
  }
  ctx.stroke();
}

/** (x1,y1)→(x2,y2) çift oklu ölçü çizgisi ve ortada metin (ekran koordinatı). */
export function olcuCizgisi(ctx, x1, y1, x2, y2, metin, renk = '#1d4ed8', konum = 'orta') {
  const a = Math.atan2(y2 - y1, x2 - x1);
  const ok = (x, y, yon) => {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x - yon * 9 * Math.cos(a - 0.35), y - yon * 9 * Math.sin(a - 0.35));
    ctx.lineTo(x - yon * 9 * Math.cos(a + 0.35), y - yon * 9 * Math.sin(a + 0.35));
    ctx.closePath();
    ctx.fill();
  };
  ctx.strokeStyle = renk;
  ctx.fillStyle = renk;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  if (Math.hypot(x2 - x1, y2 - y1) > 20) {
    ok(x2, y2, 1);
    ok(x1, y1, -1);
  }
  if (metin) {
    ctx.font = '600 13px system-ui, sans-serif';
    const w = ctx.measureText(metin).width + 10;
    // konum: 'ust' → etiket çizginin üstünde, 'yan' → sağında (kısa ölçülerde etiketler çakışmasın)
    const mx = (x1 + x2) / 2 + (konum === 'yan' ? w / 2 + 8 : 0);
    const my = (y1 + y2) / 2 + (konum === 'ust' ? -16 : 0);
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    ctx.fillRect(mx - w / 2, my - 11, w, 22);
    ctx.strokeStyle = renk;
    ctx.lineWidth = 1;
    ctx.strokeRect(mx - w / 2, my - 11, w, 22);
    ctx.fillStyle = renk;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(metin, mx, my + 1);
  }
}
