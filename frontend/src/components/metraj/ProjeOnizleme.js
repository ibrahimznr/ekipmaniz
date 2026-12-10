/**
 * ProjeOnizleme — "Projeden hesapla" çizim önizlemesi (DxfKanvas üstünde Canvas2D).
 *
 * Sunucudaki sadeleştirilmiş önizleme: koordinatlar bbox köşesine göre tamsayı (× q = çizim birimi).
 * Katmanlar açılıp kapatılır; plan (ölçekli) ve şema (ölçeksiz) alanları dikdörtgen olarak çizilir;
 * birim doğrulaması için ölçü çizgisi vurgulanır. Kaydırma / tekerlek / iki parmakla yakınlaştırma DxfKanvas'ta.
 *
 * Props: veri (önizleme JSON), gizli (Set<katman indeksi>), renkler (dizi), alanlar, olcu {x1,y1,x2,y2},
 *        mod ('kaydir' | 'plan' | 'sema' | 'olcu'), onAlan(tur, kutu), onNokta(x, y)
 * M4 (isteğe bağlı): soluk (alttaki çizimi gri çiz), zincirler [{cizgi:[x1,y1,x2,y2…], renk, kalin, kesik}],
 *        kutular [{kutu, renk, etiket, kesik}], noktalar [{x, y, renk}], kanvasMod ('kaydir' | 'dikdortgen'),
 *        onKutu(kutu), onDokun(x, y) — verilirse mod/onAlan/onNokta yerine kullanılır.
 */
import React, { forwardRef, useCallback, useMemo } from 'react';
import DxfKanvas from '@/components/mek/DxfKanvas';

const ALAN_RENK = { plan: '#059669', sema: '#ea580c' };

const ProjeOnizleme = forwardRef(function ProjeOnizleme(
  { veri, gizli, renkler, alanlar, olcu, olcuNoktalari, mod, onAlan, onNokta,
    soluk, zincirler, kutular, noktalar, kanvasMod, onKutu, onDokun }, ref,
) {
  const kutu = useMemo(() => (veri ? veri.bbox : null), [veri]);

  const ciz = useCallback((ctx, g) => {
    if (!veri) return;
    const [x0, y0] = veri.bbox;
    const { q } = veri;
    const s = g.olcek;
    const [ox, oy] = g.T(0, 0);
    const a = s * q;
    const bx = ox + x0 * s;
    const by = oy - y0 * s;
    const { W, H } = g;
    ctx.lineWidth = 1;
    ctx.lineCap = 'round';
    Object.entries(veri.seg).forEach(([li, dizi]) => {
      if (gizli.has(Number(li))) return;
      ctx.strokeStyle = soluk ? '#d1d5db' : (renkler[Number(li)] || '#64748b');
      ctx.beginPath();
      for (let i = 0; i < dizi.length; i += 4) {
        const sx1 = bx + dizi[i] * a;
        const sy1 = by - dizi[i + 1] * a;
        const sx2 = bx + dizi[i + 2] * a;
        const sy2 = by - dizi[i + 3] * a;
        if ((sx1 < 0 && sx2 < 0) || (sx1 > W && sx2 > W) || (sy1 < 0 && sy2 < 0) || (sy1 > H && sy2 > H)) continue;
        ctx.moveTo(sx1, sy1);
        ctx.lineTo(sx2, sy2);
      }
      ctx.stroke();
    });
    // Yazılar: ekranda okunabilecek büyüklükteyse (en çok 2500)
    let yazilan = 0;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < veri.txt.length && yazilan < 2500; i += 1) {
      const [li, xi, yi, hi, rot, metin, belirsiz] = veri.txt[i];
      if (gizli.has(li)) continue;
      const px = hi * a;
      if (px < 5) continue;
      const sx = bx + xi * a;
      const sy = by - yi * a;
      if (sx < -200 || sx > W + 200 || sy < -50 || sy > H + 50) continue;
      ctx.save();
      ctx.translate(sx, sy);
      if (rot) ctx.rotate((-rot * Math.PI) / 180);
      ctx.font = `${Math.min(px, 64)}px sans-serif`;
      ctx.fillStyle = belirsiz ? '#c2410c' : (soluk ? '#6b7280' : (renkler[li] || '#334155'));
      ctx.fillText(metin, 0, 0);
      if (belirsiz) {
        const w = ctx.measureText(metin).width;
        ctx.strokeStyle = '#c2410c';
        ctx.setLineDash([3, 2]);
        ctx.strokeRect(-w / 2 - 2, -px / 2 - 2, w + 4, px + 4);
        ctx.setLineDash([]);
      }
      ctx.restore();
      yazilan += 1;
    }
    // Zincirler (M4): renge göre toplu çizim
    if (zincirler && zincirler.length) {
      ctx.save();
      ctx.lineCap = 'round';
      zincirler.forEach((z) => {
        ctx.strokeStyle = z.renk;
        ctx.lineWidth = z.kalin || 2.5;
        ctx.setLineDash(z.kesik ? [6, 4] : []);
        ctx.beginPath();
        const c = z.cizgi;
        for (let i = 0; i < c.length; i += 4) {
          const sx1 = ox + c[i] * s;
          const sy1 = oy - c[i + 1] * s;
          const sx2 = ox + c[i + 2] * s;
          const sy2 = oy - c[i + 3] * s;
          if ((sx1 < 0 && sx2 < 0) || (sx1 > W && sx2 > W) || (sy1 < 0 && sy2 < 0) || (sy1 > H && sy2 > H)) continue;
          ctx.moveTo(sx1, sy1);
          ctx.lineTo(sx2, sy2);
        }
        ctx.stroke();
      });
      ctx.setLineDash([]);
      ctx.restore();
    }
    (kutular || []).forEach((kb) => {
      const [p1x, p1y] = g.T(kb.kutu[0], kb.kutu[3]);
      const [p2x, p2y] = g.T(kb.kutu[2], kb.kutu[1]);
      ctx.save();
      ctx.strokeStyle = kb.renk;
      ctx.lineWidth = 2;
      if (kb.kesik) ctx.setLineDash([8, 5]);
      ctx.strokeRect(p1x, p1y, p2x - p1x, p2y - p1y);
      ctx.setLineDash([]);
      if (kb.etiket) {
        ctx.font = 'bold 12px sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillStyle = kb.renk;
        ctx.fillText(kb.etiket, p1x + 4, p1y + 4);
      }
      ctx.restore();
    });
    (noktalar || []).forEach((n) => {
      const [sx, sy] = g.T(n.x, n.y);
      ctx.beginPath();
      ctx.arc(sx, sy, 8, 0, Math.PI * 2);
      ctx.strokeStyle = n.renk || '#dc2626';
      ctx.lineWidth = 3;
      ctx.stroke();
    });
    // Alanlar
    (alanlar || []).forEach((al) => {
      const [p1x, p1y] = g.T(al.kutu[0], al.kutu[3]);
      const [p2x, p2y] = g.T(al.kutu[2], al.kutu[1]);
      ctx.save();
      ctx.strokeStyle = ALAN_RENK[al.tur];
      ctx.fillStyle = al.tur === 'plan' ? 'rgba(5,150,105,0.06)' : 'rgba(234,88,12,0.08)';
      ctx.lineWidth = 2;
      if (al.tur === 'sema') ctx.setLineDash([8, 5]);
      ctx.fillRect(p1x, p1y, p2x - p1x, p2y - p1y);
      ctx.strokeRect(p1x, p1y, p2x - p1x, p2y - p1y);
      ctx.setLineDash([]);
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = ALAN_RENK[al.tur];
      ctx.fillText(`${al.tur === 'plan' ? 'PLAN' : 'ŞEMA'}${al.ad ? ` · ${al.ad}` : ''}`, p1x + 4, p1y + 4);
      ctx.restore();
    });
    // Birim doğrulama çizgisi
    if (olcu) {
      const [ax, ay] = g.T(olcu.x1, olcu.y1);
      const [cx, cy] = g.T(olcu.x2, olcu.y2);
      ctx.save();
      ctx.strokeStyle = '#dc2626';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(cx, cy);
      ctx.stroke();
      [[ax, ay], [cx, cy]].forEach(([x, y]) => {
        ctx.beginPath();
        ctx.arc(x, y, 5, 0, Math.PI * 2);
        ctx.fillStyle = '#dc2626';
        ctx.fill();
      });
      ctx.restore();
    }
    (olcuNoktalari || []).forEach(([x, y]) => {
      const [sx, sy] = g.T(x, y);
      ctx.beginPath();
      ctx.arc(sx, sy, 6, 0, Math.PI * 2);
      ctx.fillStyle = '#dc2626';
      ctx.fill();
    });
  }, [veri, gizli, renkler, alanlar, olcu, olcuNoktalari, soluk, zincirler, kutular, noktalar]);

  const surum = useMemo(() => ({}), [ciz]); // eslint-disable-line

  return (
    <DxfKanvas
      ref={ref}
      kutu={kutu}
      ciz={ciz}
      surum={surum}
      mod={kanvasMod || (mod === 'plan' || mod === 'sema' ? 'dikdortgen' : 'kaydir')}
      onDikdortgen={(k) => (onKutu ? onKutu(k) : onAlan && onAlan(mod, k))}
      onTikla={(x, y) => (onDokun ? onDokun(x, y) : mod === 'olcu' && onNokta && onNokta(x, y))}
      yukseklik="h-[55vh] min-h-[300px] md:h-[62vh]"
      etiket="Proje çizimi önizlemesi"
    />
  );
});

export default ProjeOnizleme;
