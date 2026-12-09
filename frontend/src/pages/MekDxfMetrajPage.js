/**
 * Mekanik Tesisat — DXF Metraj ve Konum (Faz 5).
 *
 * Adımlar: 1) Dosya (Faz 1 pafta revizyonu ya da yükleme, çizim birimi, okuma ilerlemesi)
 *          2) Katman eşleme (proje bazlı; tüm katmanlar eşliyse atlanır)
 *          3) Kat bölgeleri (otomatik + dikdörtgenle düzeltme, blok/kat bağlama) ve hesap
 *          4) Sonuç: metraj, nokta listesi, etkileşimli önizleme (aks ölçüleri, iki nokta ölçümü),
 *             PDF / Excel / DXF indirme, metraj listesine aktarma (otomatik kaynaklı kalemler).
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import { toast } from 'sonner';
import Layout from '@/components/Layout';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  AlertTriangle, ArrowLeft, Calculator, Download, FileSpreadsheet, FileText, FolderOpen, Info, Loader2,
  MousePointer2, Ruler, Save, Square, Trash2, Upload, Wand2, Layers, Table2,
} from 'lucide-react';
import DxfKanvas, { cizgiler, olcuCizgisi } from '@/components/mek/DxfKanvas';
import { aktifKullanici, izinVar } from '@/utils/izinler';

const API = process.env.REACT_APP_BACKEND_URL;
const DXF = `${API}/api/mek/dxf`;
const authHeader = () => ({ Authorization: `Bearer ${localStorage.getItem('token') || ''}` });
const hataMesaji = (e, varsayilan) => {
  const d = e?.response?.data?.detail;
  return typeof d === 'string' ? d : varsayilan;
};
const DWG_MESAJI = 'DWG dosyaları sunucuda okunamıyor. Dosyayı AutoCAD\'de açıp "Farklı Kaydet → DXF" (ör. AutoCAD 2013 DXF) ile kaydedin ve DXF dosyasını yükleyin.';
const NOT_METNI = 'Bu hesaplar plandan otomatik çıkarılmıştır, imalat için onaylı pafta esastır.';
const BIRIM_CM = { mm: 0.1, cm: 1, m: 100 };
const SINIF_CIZGI = { doseme_alti: [], tavan_alti: [8, 4], bina_disi: [10, 3, 2, 3], belirsiz: [2, 3] };
const SINIF_ADI = { doseme_alti: 'Döşeme altı', tavan_alti: 'Tavan altı', bina_disi: 'Bina dışı', belirsiz: 'Sınıfı belirsiz' };
const ADIMLAR = [
  { key: 'dosya', etiket: 'Dosya' },
  { key: 'esleme', etiket: 'Katmanlar' },
  { key: 'bolge', etiket: 'Bölge & Hesap' },
  { key: 'sonuc', etiket: 'Sonuç' },
];
function Ilerleme({ deger, etiket }) {
  return (
    <div className="h-2.5 w-full rounded-full bg-gray-200 overflow-hidden" role="progressbar" aria-label={etiket}
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={deger}>
      <div className="h-full bg-teal-600 transition-all" style={{ width: `${deger}%` }} />
    </div>
  );
}

const secimSinifi = 'h-12 md:h-10 w-full rounded-md border border-input bg-white px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring';

function OtomatikNot() {
  return (
    <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900" role="note" data-testid="dxf-otomatik-not">
      <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" aria-hidden="true" />
      <span>{NOT_METNI}</span>
    </div>
  );
}

async function indir(url, params, varsayilanAd) {
  const r = await axios.get(url, { params, headers: authHeader(), responseType: 'blob' });
  const cd = r.headers['content-disposition'] || '';
  const m = /filename\*=UTF-8''([^;]+)/i.exec(cd);
  const ad = m ? decodeURIComponent(m[1]) : varsayilanAd;
  const href = URL.createObjectURL(r.data);
  const a = document.createElement('a');
  a.href = href;
  a.download = ad;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 5000);
}

// ───────────────────────────── Nokta işaretleri (önizleme) ─────────────────────────────
function isaretCiz(ctx, tip, x, y, r = 6) {
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  if (tip === 'suzgec') {
    ctx.rect(x - r, y - r, 2 * r, 2 * r);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, r * 0.45, 0, Math.PI * 2);
    ctx.stroke();
  } else if (tip === 'rogar') {
    ctx.rect(x - r * 1.3, y - r * 1.3, 2.6 * r, 2.6 * r);
    ctx.moveTo(x - r * 1.3, y + r * 1.3);
    ctx.lineTo(x + r * 1.3, y - r * 1.3);
    ctx.stroke();
  } else if (tip === 'kolon') {
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  } else if (tip === 'yagmur_kolon') {
    for (let i = 0; i < 6; i += 1) {
      const a = (Math.PI / 3) * i;
      if (i === 0) ctx.moveTo(x + r * Math.cos(a), y + r * Math.sin(a));
      else ctx.lineTo(x + r * Math.cos(a), y + r * Math.sin(a));
    }
    ctx.closePath();
    ctx.stroke();
  } else if (tip === 'menfez') {
    ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); ctx.closePath();
    ctx.stroke();
  } else {
    ctx.moveTo(x, y - r); ctx.lineTo(x + r * 0.9, y + r * 0.6); ctx.lineTo(x - r * 0.9, y + r * 0.6); ctx.closePath();
    if (tip === 'perde_cikisi') ctx.fill(); else ctx.stroke();
  }
}

function balon(ctx, x, y, ad) {
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#1f2937';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(x, y, 13, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#111827';
  ctx.font = '700 12px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(ad, x, y + 0.5);
}

// ───────────────────────────── Sonuç önizlemesi ─────────────────────────────
function PlanOnizleme({ onizleme, birim, seciliId, setSeciliId }) {
  const kanvas = useRef(null);
  const [mod, setMod] = useState('kaydir');
  const [olcu, setOlcu] = useState([]);
  const k = BIRIM_CM[birim] || 1;
  const renkler = useMemo(() => {
    const m = new Map();
    (onizleme.cap_renkleri || []).forEach((c) => m.set(c.cap ?? null, c.renk));
    return m;
  }, [onizleme]);
  const secili = onizleme.noktalar.find((p) => p.id === seciliId);

  useEffect(() => {
    if (!secili || !kanvas.current) return;
    // Kısa aks ölçüsü ekranda ~70 px olsun; uzun olan ~260 px'i geçmesin
    const olculer = [secili.aks.dx_cm, secili.aks.dy_cm].filter((d) => d).map((d) => Math.max(Math.abs(d), 20) / k);
    const kisa = olculer.length ? Math.min(...olculer) : 50 / k;
    const uzun = olculer.length ? Math.max(...olculer) : 50 / k;
    kanvas.current.merkezle(secili.x, secili.y, Math.min(70 / kisa, 260 / uzun));
  }, [seciliId]); // eslint-disable-line

  const ciz = useCallback((ctx, { T, olcek, W, H }) => {
    const a = onizleme.altlik;
    cizgiler(ctx, T, a.ince, '#d1d5db', 0.7);
    cizgiler(ctx, T, a.diger, '#e5e7eb', 0.7);
    cizgiler(ctx, T, a.duvar, '#9ca3af', 1.2);
    cizgiler(ctx, T, a.beton, '#6b7280', 1.7);
    // Aks çizgileri (ekran boyu)
    ctx.save();
    ctx.setLineDash([12, 4, 2, 4]);
    ctx.strokeStyle = '#93c5fd';
    ctx.lineWidth = 1;
    onizleme.akslar.dikey.forEach((ax) => { const [x] = T(ax.x, 0); ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); });
    onizleme.akslar.yatay.forEach((ay) => { const [, y] = T(0, ay.y); ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); });
    ctx.restore();
    // Borular
    ctx.save();
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    onizleme.boru.forEach(([x1, y1, x2, y2, cap, sinif]) => {
      ctx.strokeStyle = renkler.get(cap ?? null) || '#c026d3';
      ctx.setLineDash(SINIF_CIZGI[sinif] || []);
      const [a1, b1] = T(x1, y1);
      const [a2, b2] = T(x2, y2);
      ctx.beginPath(); ctx.moveTo(a1, b1); ctx.lineTo(a2, b2); ctx.stroke();
    });
    ctx.restore();
    // Mahal adları (yeterince yakınken)
    if (olcek * k > 0.25) {
      ctx.fillStyle = '#9ca3af';
      ctx.font = '12px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      onizleme.mahal.forEach(([x, y, t]) => { const [sx, sy] = T(x, y); ctx.fillText(t, sx, sy); });
    }
    // Noktalar
    onizleme.noktalar.forEach((p) => {
      const [sx, sy] = T(p.x, p.y);
      const sec = p.id === seciliId;
      ctx.strokeStyle = sec ? '#dc2626' : '#111827';
      ctx.fillStyle = sec ? '#dc2626' : '#111827';
      isaretCiz(ctx, p.tip, sx, sy, sec ? 8 : 6);
      ctx.font = `${sec ? 700 : 600} 12px system-ui, sans-serif`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      const t = p.ad;
      const w = ctx.measureText(t).width;
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.fillRect(sx + 8, sy - 22, w + 6, 16);
      ctx.fillStyle = sec ? '#dc2626' : '#111827';
      ctx.fillText(t, sx + 11, sy - 8);
    });
    // Seçili noktanın aks ölçüleri
    if (secili) {
      const [sx, sy] = T(secili.x, secili.y);
      const ak = secili.aks;
      if (ak.dikey != null) {
        const ax = onizleme.akslar.dikey.find((d) => d.ad === ak.dikey);
        if (ax) { const [x] = T(ax.x, 0); olcuCizgisi(ctx, x, sy, sx, sy, `${Math.abs(ak.dx_cm)} cm`, '#1d4ed8', 'ust'); }
      }
      if (ak.yatay != null) {
        const ay = onizleme.akslar.yatay.find((d) => d.ad === ak.yatay);
        if (ay) { const [, y] = T(0, ay.y); olcuCizgisi(ctx, sx, y, sx, sy, `${Math.abs(ak.dy_cm)} cm`, '#047857', 'yan'); }
      }
      ctx.strokeStyle = '#dc2626';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(sx, sy, 14, 0, Math.PI * 2); ctx.stroke();
    }
    // İki nokta ölçümü
    if (olcu.length) {
      const [p1x, p1y] = T(olcu[0][0], olcu[0][1]);
      ctx.fillStyle = '#7c3aed';
      ctx.beginPath(); ctx.arc(p1x, p1y, 4, 0, Math.PI * 2); ctx.fill();
      if (olcu.length === 2) {
        const [p2x, p2y] = T(olcu[1][0], olcu[1][1]);
        const d = Math.hypot(olcu[1][0] - olcu[0][0], olcu[1][1] - olcu[0][1]) * k;
        olcuCizgisi(ctx, p1x, p1y, p2x, p2y, d >= 100 ? `${(d / 100).toFixed(2)} m` : `${Math.round(d)} cm`, '#7c3aed');
      }
    }
    // Aks balonları ekran kenarlarında
    onizleme.akslar.dikey.forEach((ax) => {
      const [x] = T(ax.x, 0);
      if (x > 34 && x < W - 34) { balon(ctx, x, 16, ax.ad); balon(ctx, x, H - 16, ax.ad); }
    });
    onizleme.akslar.yatay.forEach((ay) => {
      const [, y] = T(0, ay.y);
      if (y > 34 && y < H - 34) { balon(ctx, 16, y, ay.ad); balon(ctx, W - 16, y, ay.ad); }
    });
  }, [onizleme, renkler, seciliId, secili, olcu, k]);

  const tikla = (x, y) => {
    if (mod === 'olcu') {
      setOlcu((o) => (o.length >= 2 ? [[x, y]] : [...o, [x, y]]));
      return;
    }
    const s = kanvas.current?.olcek() || 1;
    let enYakin = null;
    let enMesafe = 24 / s;
    onizleme.noktalar.forEach((p) => {
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < enMesafe) { enMesafe = d; enYakin = p; }
    });
    setSeciliId(enYakin ? enYakin.id : null);
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-lg border p-1 bg-gray-50" role="group" aria-label="Önizleme aracı">
          <button type="button" onClick={() => setMod('kaydir')} aria-pressed={mod === 'kaydir'}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 min-h-dokunma md:min-h-0 md:py-1.5 text-sm ${mod === 'kaydir' ? 'bg-white shadow font-semibold' : 'text-gray-600'}`}>
            <MousePointer2 className="h-4 w-4" aria-hidden="true" /> Seç / kaydır
          </button>
          <button type="button" onClick={() => { setMod('olcu'); setOlcu([]); }} aria-pressed={mod === 'olcu'}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 min-h-dokunma md:min-h-0 md:py-1.5 text-sm ${mod === 'olcu' ? 'bg-white shadow font-semibold' : 'text-gray-600'}`}
            data-testid="dxf-olcu-araci">
            <Ruler className="h-4 w-4" aria-hidden="true" /> İki nokta ölç
          </button>
        </div>
        <span className="text-xs text-gray-600">
          {mod === 'olcu' ? 'Ölçmek için plana iki kez dokunun.' : 'Bir noktaya dokunun: aks ölçüleri gösterilir. İki parmakla yakınlaştırın.'}
        </span>
      </div>
      <DxfKanvas ref={kanvas} kutu={onizleme.kutu} ciz={ciz} onTikla={tikla} surum={`${seciliId}-${olcu.length}-${mod}`}
        etiket="Seçili tesisatın plan önizlemesi" />
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-700">
        {(onizleme.cap_renkleri || []).filter((c) => c.cap != null || onizleme.boru.some((b) => b[4] == null)).map((c) => (
          <span key={String(c.cap)} className="inline-flex items-center gap-1.5">
            <span className="inline-block h-1 w-6 rounded" style={{ background: c.renk }} aria-hidden="true" />
            {c.cap != null ? `Ø${c.cap}` : 'Çap yazısız'}
          </span>
        ))}
        {Object.entries(SINIF_ADI).filter(([s]) => onizleme.boru.some((b) => b[5] === s)).map(([s, ad]) => (
          <span key={s} className="inline-flex items-center gap-1.5">
            <svg width="26" height="6" aria-hidden="true"><line x1="0" y1="3" x2="26" y2="3" stroke="#374151" strokeWidth="2" strokeDasharray={(SINIF_CIZGI[s] || []).join(' ')} /></svg>
            {ad}
          </span>
        ))}
      </div>
    </div>
  );
}

// ───────────────────────────── Bölge seçimi tuvali ─────────────────────────────
function BolgeKanvasi({ genel, bolgeler, seciliBolge, setSeciliBolge, cizimModu, onDikdortgen }) {
  const kutu = useMemo(() => genel?.bbox || [0, 0, 1, 1], [genel]);
  const ciz = useCallback((ctx, { T }) => {
    if (!genel) return;
    cizgiler(ctx, T, genel.mimari, '#9ca3af', 0.6);
    cizgiler(ctx, T, genel.aks, '#93c5fd', 0.6);
    cizgiler(ctx, T, genel.tesisat, '#dc2626', 1);
    ctx.font = '600 12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#374151';
    genel.basliklar.forEach(([x, y, t]) => { const [sx, sy] = T(x, y); ctx.fillText(t, sx, sy); });
    bolgeler.forEach((b) => {
      const [x1, y1] = T(b.kutu[0], b.kutu[3]);
      const [x2, y2] = T(b.kutu[2], b.kutu[1]);
      const sec = b.id === seciliBolge;
      ctx.save();
      ctx.strokeStyle = sec ? '#2563eb' : '#16a34a';
      ctx.lineWidth = sec ? 3 : 2;
      ctx.setLineDash(sec ? [] : [6, 4]);
      ctx.fillStyle = sec ? 'rgba(37,99,235,0.08)' : 'rgba(22,163,74,0.05)';
      ctx.fillRect(x1, y1, x2 - x1, y2 - y1);
      ctx.strokeRect(x1, y1, x2 - x1, y2 - y1);
      ctx.setLineDash([]);
      ctx.font = '700 13px system-ui, sans-serif';
      const w = ctx.measureText(b.ad).width + 10;
      ctx.fillStyle = sec ? '#2563eb' : '#16a34a';
      ctx.fillRect(x1, y1, w, 20);
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(b.ad, x1 + 5, y1 + 10);
      ctx.restore();
    });
  }, [genel, bolgeler, seciliBolge]);

  const tikla = (x, y) => {
    const b = bolgeler.find((z) => x >= z.kutu[0] && x <= z.kutu[2] && y >= z.kutu[1] && y <= z.kutu[3]);
    if (b) setSeciliBolge(b.id);
  };

  return (
    <DxfKanvas kutu={kutu} ciz={ciz} mod={cizimModu ? 'dikdortgen' : 'kaydir'} onTikla={tikla} onDikdortgen={onDikdortgen}
      surum={`${bolgeler.length}-${seciliBolge}-${JSON.stringify(bolgeler.map((b) => b.kutu))}`} yukseklik="h-[50vh] min-h-[300px]"
      etiket="DXF genel görünümü ve kat bölgeleri" />
  );
}

// ───────────────────────────── Metraj aktarma ─────────────────────────────
const TESISAT_SISTEM = {
  pis_su_boru: 'Pis Su', yagmur_boru: 'Yağmur Suyu', temiz_su_boru: 'Temiz Su', sicak_su_boru: 'Temiz Su',
  isitma_boru: 'Isıtma', havalandirma_kanali: 'Havalandırma',
};

function MetrajAktarDialog({ acik, kapat, sonuc, projeId }) {
  const [cetveller, setCetveller] = useState([]);
  const [cetvelId, setCetvelId] = useState('');
  const [satirlar, setSatirlar] = useState([]);
  const [mesgul, setMesgul] = useState(false);

  useEffect(() => {
    if (!acik) return;
    axios.get(`${API}/api/metraj/listeler`, { params: { proje_id: projeId }, headers: authHeader() })
      .then((r) => {
        const sistem = TESISAT_SISTEM[sonuc.tesisat];
        // Tesisatın sistemine uyan listeler önce
        const l = (Array.isArray(r.data) ? r.data : []).sort((a, b) => (b.sistem === sistem) - (a.sistem === sistem));
        setCetveller(l);
        setCetvelId(l[0]?.id || '');
      })
      .catch(() => setCetveller([]));
    setSatirlar(sonuc.metraj.map((m) => ({
      anahtar: `${m.sinif}|${m.cap ?? ''}`,
      etiket: `${m.cap ? `Ø${m.cap}` : 'Çap yazısız'} — ${m.sinif_adi}`,
      miktar: m.uzunluk_m,
      malzeme_adi: '',
      bolum: '',
      dahil: m.tur === 'yatay',
    })));
  }, [acik, projeId, sonuc]);

  const degis = (i, alan, deger) => setSatirlar((s) => s.map((x, j) => (j === i ? { ...x, [alan]: deger } : x)));

  const aktar = async () => {
    if (!cetvelId) return toast.error('Bir metraj listesi seçin');
    setMesgul(true);
    try {
      const r = await axios.post(`${DXF}/sonuclar/${sonuc.id}/metraj-aktar`, {
        liste_id: cetvelId,
        satirlar: satirlar.map((s) => ({ anahtar: s.anahtar, malzeme_adi: s.malzeme_adi, bolum: s.bolum, dahil: s.dahil })),
      }, { headers: authHeader() });
      toast.success(r.data.eklenen
        ? `${r.data.eklenen} kalem metraj listesine eklendi`
        : 'Bu satırlar listede zaten var; yeni kalem eklenmedi');
      kapat();
    } catch (e) {
      toast.error(hataMesaji(e, 'Aktarılamadı'));
    } finally {
      setMesgul(false);
    }
  };

  return (
    <Dialog open={acik} onOpenChange={(v) => !v && kapat()}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Metraj listesine aktar</DialogTitle>
          <DialogDescription>
            Seçilen satırlar listeye “otomatik” kaynaklı kalem olarak eklenir (birim: m). Ölçülen uzunluk proje miktarı olur;
            sahadaki fark sebebiyle düzeltilir. Aynı sonuç tekrar aktarılırsa kalemler çoğalmaz.
          </DialogDescription>
        </DialogHeader>
        {cetveller.length === 0 ? (
          <p className="text-sm text-gray-700">Bu projede metraj listesi yok. Önce Metraj modülünde bu proje için bir liste oluşturun.</p>
        ) : (
          <div className="space-y-3">
            <div>
              <Label htmlFor="dxf-cetvel">Metraj listesi</Label>
              <select id="dxf-cetvel" className={secimSinifi} value={cetvelId} onChange={(e) => setCetvelId(e.target.value)}>
                {cetveller.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.baslik || c.id} · {c.sistem}{c.blok_tipi ? ` · ${c.blok_tipi}` : ''}{c.durum === 'onaylı' ? ' (onaylı)' : ''}
                  </option>
                ))}
              </select>
            </div>
            <ul className="space-y-2">
              {satirlar.map((s, i) => (
                <li key={s.anahtar} className="rounded-lg border p-3 space-y-2">
                  <label className="flex items-center gap-3 min-h-dokunma md:min-h-0 cursor-pointer">
                    <input type="checkbox" className="h-5 w-5" checked={s.dahil} onChange={(e) => degis(i, 'dahil', e.target.checked)} />
                    <span className="font-medium text-sm">{s.etiket}</span>
                    <span className="ml-auto text-sm tabular-nums">{s.miktar.toFixed(2)} m</span>
                  </label>
                  {s.dahil && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div>
                        <Label htmlFor={`mlz-${i}`} className="text-xs">Malzeme (boşsa tesisat adı)</Label>
                        <Input id={`mlz-${i}`} className="max-md:h-12" value={s.malzeme_adi} onChange={(e) => degis(i, 'malzeme_adi', e.target.value)} />
                      </div>
                      <div>
                        <Label htmlFor={`blm-${i}`} className="text-xs">Bölüm (boşsa kat adı)</Label>
                        <Input id={`blm-${i}`} className="max-md:h-12" value={s.bolum} onChange={(e) => degis(i, 'bolum', e.target.value)} />
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={kapat} className="max-md:w-full max-md:h-12">Vazgeç</Button>
          <Button onClick={aktar} disabled={mesgul || !cetveller.length} className="max-md:w-full max-md:h-12" data-testid="dxf-aktar-onayla">
            {mesgul && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}Aktar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ───────────────────────────── Sayfa ─────────────────────────────
export default function MekDxfMetrajPage() {
  const user = aktifKullanici();
  const gorebilir = izinVar(user, 'mek_dxf_view');
  const yazabilir = izinVar(user, 'mek_dxf_create');

  const [meta, setMeta] = useState(null);
  const [projeler, setProjeler] = useState([]);
  const [projeId, setProjeId] = useState('');
  const [bloklar, setBloklar] = useState([]);
  const [paftalar, setPaftalar] = useState([]);
  const [isler, setIsler] = useState([]);
  const [adim, setAdim] = useState('dosya');
  const [is_, setIs] = useState(null);

  // Dosya adımı
  const [kaynakTur, setKaynakTur] = useState('pafta');
  const [paftaSecim, setPaftaSecim] = useState('');
  const [dosya, setDosya] = useState(null);
  const [birim, setBirim] = useState('cm');
  const [yukleme, setYukleme] = useState(null); // yüzde
  const [dwgUyari, setDwgUyari] = useState(false);

  // Eşleme
  const [esleme, setEsleme] = useState({});
  const [eslemeAra, setEslemeAra] = useState('');
  const [yalnizEslenmemis, setYalnizEslenmemis] = useState(false);

  // Bölgeler
  const [genel, setGenel] = useState(null);
  const [bolgeler, setBolgeler] = useState([]);
  const [seciliBolge, setSeciliBolge] = useState(null);
  const [cizimModu, setCizimModu] = useState(false);
  const [bolgeDegisti, setBolgeDegisti] = useState(false);
  const [tesisat, setTesisat] = useState('');
  const [katSayisi, setKatSayisi] = useState('');
  const [katYuksekligi, setKatYuksekligi] = useState('');
  const [oncekiSonuclar, setOncekiSonuclar] = useState([]);
  const [mesgul, setMesgul] = useState(false);

  // Sonuç
  const [sonuc, setSonuc] = useState(null);
  const [seciliNokta, setSeciliNokta] = useState(null);
  const [yaziBoyu, setYaziBoyu] = useState(12);
  const [aktarAcik, setAktarAcik] = useState(false);
  const [indiriliyor, setIndiriliyor] = useState('');

  useEffect(() => {
    if (!gorebilir) return;
    axios.get(`${DXF}/katman-rolleri`, { headers: authHeader() }).then((r) => setMeta(r.data)).catch(() => {});
    axios.get(`${API}/api/projeler`, { headers: authHeader() }).then((r) => {
      const l = Array.isArray(r.data) ? r.data : [];
      setProjeler(l);
      if (l.length) setProjeId(l[0].id);
    }).catch(() => toast.error('Projeler yüklenemedi'));
  }, [gorebilir]);

  const isleriYukle = useCallback(() => {
    if (!projeId) return;
    axios.get(`${DXF}/isler`, { params: { proje_id: projeId }, headers: authHeader() })
      .then((r) => setIsler(Array.isArray(r.data) ? r.data : [])).catch(() => {});
  }, [projeId]);

  useEffect(() => {
    if (!projeId) return;
    setIs(null); setSonuc(null); setAdim('dosya'); setGenel(null); setBolgeler([]);
    axios.get(`${API}/api/mek/bloklar`, { params: { proje_id: projeId }, headers: authHeader() })
      .then((r) => setBloklar(Array.isArray(r.data) ? r.data : [])).catch(() => setBloklar([]));
    axios.get(`${API}/api/mek/paftalar`, { params: { proje_id: projeId }, headers: authHeader() })
      .then((r) => setPaftalar(Array.isArray(r.data) ? r.data : [])).catch(() => setPaftalar([]));
    isleriYukle();
  }, [projeId, isleriYukle]);

  const paftaSecenekleri = useMemo(() => {
    const l = [];
    paftalar.forEach((p) => (p.revizyonlar || []).forEach((r) => {
      l.push({ deger: `${p.id}::${r.rev_no}`, etiket: `${p.pafta_no ? `${p.pafta_no} · ` : ''}${p.pafta_adi} — Rev ${r.rev_no} (${(r.dosya_turu || '').toUpperCase()})`, tur: (r.dosya_turu || '').toLowerCase() });
    }));
    return l.filter((x) => x.tur === 'dxf' || x.tur === 'dwg');
  }, [paftalar]);

  const tesisatSecenekleri = useMemo(() => {
    const varolan = new Set(Object.values(esleme));
    return (meta?.tesisatlar || []).filter((t) => varolan.has(t.rol));
  }, [meta, esleme]);

  useEffect(() => {
    if (tesisatSecenekleri.length && !tesisatSecenekleri.some((t) => t.rol === tesisat)) setTesisat(tesisatSecenekleri[0].rol);
  }, [tesisatSecenekleri, tesisat]);

  // İş durumunu izle
  useEffect(() => {
    if (!is_ || is_.durum !== 'isleniyor') return undefined;
    const t = setInterval(async () => {
      try {
        const r = await axios.get(`${DXF}/isler/${is_.id}`, { headers: authHeader() });
        setIs(r.data);
      } catch { /* sonraki denemede */ }
    }, 1000);
    return () => clearInterval(t);
  }, [is_]);

  const bolgeAdiminaGec = useCallback(async (isId) => {
    setAdim('bolge');
    try {
      const [g, d, s] = await Promise.all([
        axios.get(`${DXF}/isler/${isId}/genel`, { headers: authHeader() }),
        axios.get(`${DXF}/isler/${isId}`, { headers: authHeader() }),
        axios.get(`${DXF}/sonuclar`, { params: { is_id: isId }, headers: authHeader() }),
      ]);
      setGenel(g.data);
      setOncekiSonuclar(Array.isArray(s.data) ? s.data : []);
      let b = d.data.bolgeler || [];
      if (!b.length && yazabilir) {
        const r = await axios.post(`${DXF}/isler/${isId}/bolgeler/oto`, {}, { headers: authHeader() });
        b = r.data.bolgeler;
      }
      setBolgeler(b);
      setSeciliBolge(b[0]?.id || null);
      setBolgeDegisti(false);
    } catch (e) {
      toast.error(hataMesaji(e, 'Bölgeler yüklenemedi'));
    }
  }, [yazabilir]);

  // İş hazır olunca: eşleme tamsa bölgeye geç
  const oncekiDurum = useRef(null);
  useEffect(() => {
    if (!is_) { oncekiDurum.current = null; return; }
    if (is_.durum === 'hazir' && oncekiDurum.current !== 'hazir') {
      const e = {};
      Object.entries(is_.esleme || {}).forEach(([k, v]) => { e[k] = v.rol || ''; });
      setEsleme(e);
      setBirim(is_.birim || 'cm');
      if (is_.esleme_tam) bolgeAdiminaGec(is_.id);
      else setAdim('esleme');
      isleriYukle();
    }
    if (is_.durum === 'hata' && oncekiDurum.current !== 'hata') toast.error(is_.hata || 'DXF işlenemedi');
    oncekiDurum.current = is_.durum;
  }, [is_, bolgeAdiminaGec, isleriYukle]);

  const dosyaSec = (f) => {
    setDwgUyari(false);
    if (!f) { setDosya(null); return; }
    if (/\.dwg$/i.test(f.name)) { setDwgUyari(true); setDosya(null); return; }
    if (!/\.dxf$/i.test(f.name)) { toast.error('Yalnızca DXF dosyası seçin'); setDosya(null); return; }
    if (f.size > 120 * 1024 * 1024) { toast.error('Dosya 120 MB\'dan büyük olamaz'); setDosya(null); return; }
    setDosya(f);
  };

  const baslat = async () => {
    setDwgUyari(false);
    const fd = new FormData();
    fd.append('proje_id', projeId);
    fd.append('birim', birim);
    if (kaynakTur === 'pafta') {
      const s = paftaSecenekleri.find((x) => x.deger === paftaSecim);
      if (!s) return toast.error('Bir pafta revizyonu seçin');
      if (s.tur === 'dwg') { setDwgUyari(true); return undefined; }
      const [pid, rev] = paftaSecim.split('::');
      fd.append('pafta_id', pid);
      fd.append('rev_no', rev);
    } else {
      if (!dosya) return toast.error('DXF dosyası seçin');
      fd.append('file', dosya);
    }
    setYukleme(0);
    try {
      const r = await axios.post(`${DXF}/isler`, fd, {
        headers: { ...authHeader(), 'Content-Type': 'multipart/form-data' },
        onUploadProgress: (e) => { if (e.total) setYukleme(Math.round((e.loaded / e.total) * 100)); },
      });
      setIs(r.data);
      setSonuc(null);
    } catch (e) {
      const m = hataMesaji(e, 'Dosya gönderilemedi');
      if (/DWG/.test(m)) setDwgUyari(true);
      else toast.error(m);
    } finally {
      setYukleme(null);
    }
    return undefined;
  };

  const isAc = async (id) => {
    try {
      const r = await axios.get(`${DXF}/isler/${id}`, { headers: authHeader() });
      oncekiDurum.current = null;
      setSonuc(null);
      setIs(r.data);
    } catch (e) { toast.error(hataMesaji(e, 'Açılamadı')); }
  };

  const isSil = async (id) => {
    if (!window.confirm('Bu DXF işi ve hesap sonuçları silinsin mi?')) return;
    try {
      await axios.delete(`${DXF}/isler/${id}`, { headers: authHeader() });
      if (is_?.id === id) { setIs(null); setAdim('dosya'); }
      isleriYukle();
    } catch (e) { toast.error(hataMesaji(e, 'Silinemedi')); }
  };

  const birimKaydet = async (b) => {
    setBirim(b);
    if (!is_ || !yazabilir) return;
    try {
      const r = await axios.put(`${DXF}/isler/${is_.id}`, { birim: b }, { headers: authHeader() });
      setIs((x) => ({ ...x, birim: r.data.birim }));
    } catch (e) { toast.error(hataMesaji(e, 'Birim kaydedilemedi')); }
  };

  const eslemeKaydet = async () => {
    setMesgul(true);
    try {
      const govde = {};
      Object.entries(esleme).forEach(([k, v]) => { govde[k] = v || 'yok_say'; });
      await axios.put(`${DXF}/esleme`, { proje_id: projeId, esleme: govde }, { headers: authHeader() });
      toast.success('Katman eşlemesi projeye kaydedildi');
      const e = { ...govde };
      setEsleme(e);
      await bolgeAdiminaGec(is_.id);
    } catch (e) {
      toast.error(hataMesaji(e, 'Kaydedilemedi'));
    } finally {
      setMesgul(false);
    }
  };

  const otoBolge = async () => {
    setMesgul(true);
    try {
      const r = await axios.post(`${DXF}/isler/${is_.id}/bolgeler/oto`, {}, { headers: authHeader() });
      setBolgeler(r.data.bolgeler);
      setSeciliBolge(r.data.bolgeler[0]?.id || null);
      setBolgeDegisti(false);
      toast.success(`${r.data.bolgeler.length} bölge bulundu`);
    } catch (e) { toast.error(hataMesaji(e, 'Bölgeler bulunamadı')); } finally { setMesgul(false); }
  };

  const bolgeGuncelle = (id, alan, deger) => {
    setBolgeler((l) => l.map((b) => {
      if (b.id !== id) return b;
      if (alan !== 'blok_id') return { ...b, [alan]: deger };
      // Blok değişince kat, tahmin edilen kat kodu o blokta varsa onunla doldurulur
      const katlar = bloklar.find((x) => x.id === deger)?.katlar || [];
      const tahmin = katlar.some((k) => k.kod === b.kat_kodu_tahmini) ? b.kat_kodu_tahmini : null;
      return { ...b, blok_id: deger, kat_kod: tahmin };
    }));
    setBolgeDegisti(true);
  };

  const dikdortgenCizildi = (kutu) => {
    setCizimModu(false);
    if (seciliBolge && bolgeler.some((b) => b.id === seciliBolge && b.yeniden)) {
      setBolgeler((l) => l.map((b) => (b.id === seciliBolge ? { ...b, kutu, yeniden: false, oto: false } : b)));
    } else {
      const id = `e${Date.now().toString(36)}`;
      setBolgeler((l) => [...l, { id, ad: `Bölge ${l.length + 1}`, kutu, oto: false, blok_id: null, kat_kod: null }]);
      setSeciliBolge(id);
    }
    setBolgeDegisti(true);
  };

  const bolgeleriKaydet = async () => {
    try {
      const r = await axios.put(`${DXF}/isler/${is_.id}/bolgeler`, {
        bolgeler: bolgeler.map(({ yeniden, ...b }) => b),
      }, { headers: authHeader() });
      setBolgeler(r.data.bolgeler);
      setBolgeDegisti(false);
      return true;
    } catch (e) {
      toast.error(hataMesaji(e, 'Bölgeler kaydedilemedi'));
      return false;
    }
  };

  const hesapla = async () => {
    if (!seciliBolge) return toast.error('Bir bölge seçin');
    if (!tesisat) return toast.error('Tesisat türü seçin');
    setMesgul(true);
    try {
      if (bolgeDegisti && !(await bolgeleriKaydet())) return undefined;
      const r = await axios.post(`${DXF}/isler/${is_.id}/hesapla`, {
        bolge_id: seciliBolge,
        tesisat,
        kat_sayisi: katSayisi ? parseInt(katSayisi, 10) : null,
        kat_yuksekligi_m: katYuksekligi ? parseFloat(String(katYuksekligi).replace(',', '.')) : null,
      }, { headers: authHeader() });
      setSonuc(r.data);
      setSeciliNokta(null);
      setAdim('sonuc');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) {
      toast.error(hataMesaji(e, 'Hesaplanamadı'));
    } finally {
      setMesgul(false);
    }
    return undefined;
  };

  const sonucAc = async (id) => {
    try {
      const r = await axios.get(`${DXF}/sonuclar/${id}`, { headers: authHeader() });
      setSonuc(r.data);
      setSeciliNokta(null);
      setAdim('sonuc');
    } catch (e) { toast.error(hataMesaji(e, 'Sonuç açılamadı')); }
  };

  const dosyaIndir = async (tur) => {
    setIndiriliyor(tur);
    try {
      await indir(`${DXF}/sonuclar/${sonuc.sonuc.id}/${tur}`, tur === 'pdf' ? { yazi_boyu: yaziBoyu } : {}, `dxf_metraj.${tur === 'excel' ? 'xlsx' : tur}`);
    } catch {
      toast.error('İndirilemedi');
    } finally {
      setIndiriliyor('');
    }
  };

  const katmanlar = useMemo(() => {
    const l = is_?.ozet?.katmanlar || [];
    const ara = eslemeAra.trim().toLocaleLowerCase('tr');
    return l.filter((k) => (!ara || k.ad.toLocaleLowerCase('tr').includes(ara)) && (!yalnizEslenmemis || !esleme[k.ad]));
  }, [is_, eslemeAra, yalnizEslenmemis, esleme]);

  const rolGruplari = useMemo(() => {
    const g = {};
    (meta?.roller || []).forEach((r) => { (g[r.grup] = g[r.grup] || []).push(r); });
    return g;
  }, [meta]);
  const GRUP_ADI = { tesisat: 'Tesisat', nokta: 'Tesisat noktaları', etiket: 'Yazılar / etiketler', aks: 'Aks', mimari: 'Mimari', diger: 'Diğer' };

  const adimErisilebilir = (k) => ({
    dosya: true,
    esleme: is_?.durum === 'hazir' && yazabilir,
    bolge: is_?.durum === 'hazir' && Object.keys(esleme).length > 0,
    sonuc: !!sonuc,
  }[k]);

  const seciliBolgeObj = bolgeler.find((b) => b.id === seciliBolge);

  if (!gorebilir) {
    return (
      <Layout>
        <div className="p-6 text-center text-gray-700">Bu modülü görüntüleme yetkiniz yok.</div>
      </Layout>
    );
  }

  return (
    <Layout>
      <div className="max-w-7xl mx-auto px-3 md:px-6 py-4 space-y-4" data-testid="mek-dxf-sayfa">
        <div className="flex flex-col md:flex-row md:items-end gap-3">
          <div className="flex-1">
            <h1 className="text-xl md:text-2xl font-bold text-gray-900 flex items-center gap-2">
              <Calculator className="h-6 w-6 text-teal-700" aria-hidden="true" /> DXF Metraj ve Konum
            </h1>
            <p className="text-sm text-gray-600">Mekanik tesisat DXF'inden çap bazlı metraj, nokta listesi ve aks ölçülü konum paftası.</p>
          </div>
          <div className="md:w-72">
            <Label htmlFor="dxf-proje" className="text-xs">Proje</Label>
            <select id="dxf-proje" className={secimSinifi} value={projeId} onChange={(e) => setProjeId(e.target.value)} data-testid="dxf-proje">
              {projeler.map((p) => <option key={p.id} value={p.id}>{p.proje_adi}</option>)}
            </select>
          </div>
        </div>

        {/* Adımlar */}
        <nav aria-label="Adımlar">
          <ol className="grid grid-cols-4 gap-1 md:gap-2">
            {ADIMLAR.map((a, i) => {
              const aktif = adim === a.key;
              const erisim = adimErisilebilir(a.key);
              return (
                <li key={a.key}>
                  <button type="button" disabled={!erisim}
                    onClick={() => (a.key === 'bolge' && !genel ? bolgeAdiminaGec(is_.id) : setAdim(a.key))}
                    aria-current={aktif ? 'step' : undefined}
                    className={`w-full min-h-dokunma rounded-lg border px-1 md:px-3 py-1 text-xs md:text-sm flex flex-col md:flex-row items-center justify-center gap-1 transition
                      ${aktif ? 'border-teal-600 bg-teal-50 text-teal-900 font-semibold' : 'bg-white text-gray-700'} ${!erisim ? 'opacity-50 cursor-not-allowed' : 'hover:border-teal-400'}`}
                    data-testid={`dxf-adim-${a.key}`}>
                    <span className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs ${aktif ? 'bg-teal-600 text-white' : 'bg-gray-200 text-gray-800'}`}>{i + 1}</span>
                    {a.etiket}
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>

        {/* 1) Dosya */}
        {adim === 'dosya' && (
          <div className="grid gap-4 lg:grid-cols-[1fr_380px]">
            <Card>
              <CardContent className="p-4 space-y-4">
                {!yazabilir && <p className="text-sm text-gray-700">Yeni dosya işlemek için "DXF Metraj ve Konum Ekleme" yetkisi gerekir. Önceki işleri sağdan açabilirsiniz.</p>}
                {yazabilir && (
                  <>
                    <div className="inline-flex w-full md:w-auto rounded-lg border p-1 bg-gray-50" role="group" aria-label="Dosya kaynağı">
                      {[['pafta', 'Paftalardan seç', FolderOpen], ['yukleme', 'Dosya yükle', Upload]].map(([k, e, Ic]) => (
                        <button key={k} type="button" onClick={() => setKaynakTur(k)} aria-pressed={kaynakTur === k}
                          className={`flex-1 md:flex-none inline-flex items-center justify-center gap-2 rounded-md px-4 min-h-dokunma md:min-h-0 md:py-2 text-sm ${kaynakTur === k ? 'bg-white shadow font-semibold' : 'text-gray-600'}`}>
                          <Ic className="h-4 w-4" aria-hidden="true" />{e}
                        </button>
                      ))}
                    </div>
                    {kaynakTur === 'pafta' ? (
                      <div>
                        <Label htmlFor="dxf-pafta">Faz 1 pafta revizyonu</Label>
                        <select id="dxf-pafta" className={secimSinifi} value={paftaSecim} onChange={(e) => { setPaftaSecim(e.target.value); setDwgUyari(false); }}>
                          <option value="">Seçin…</option>
                          {paftaSecenekleri.map((p) => <option key={p.deger} value={p.deger}>{p.etiket}</option>)}
                        </select>
                        {!paftaSecenekleri.length && <p className="text-xs text-gray-600 mt-1">Bu projede DXF revizyonu olan pafta yok; dosya yükleyebilirsiniz.</p>}
                      </div>
                    ) : (
                      <div>
                        <Label htmlFor="dxf-dosya">DXF dosyası (en çok 120 MB)</Label>
                        <Input id="dxf-dosya" type="file" accept=".dxf,.dwg" className="max-md:h-12" onChange={(e) => dosyaSec(e.target.files?.[0])} data-testid="dxf-dosya" />
                        {dosya && <p className="text-xs text-gray-600 mt-1">{dosya.name} · {(dosya.size / 1024 / 1024).toFixed(1)} MB</p>}
                      </div>
                    )}
                    {dwgUyari && (
                      <div className="flex items-start gap-2 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-900" role="alert" data-testid="dxf-dwg-uyari">
                        <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" aria-hidden="true" />
                        <span>{DWG_MESAJI}</span>
                      </div>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <Label htmlFor="dxf-birim">Çizim birimi</Label>
                        <select id="dxf-birim" className={secimSinifi} value={birim} onChange={(e) => setBirim(e.target.value)}>
                          <option value="cm">Santimetre (cm)</option>
                          <option value="mm">Milimetre (mm)</option>
                          <option value="m">Metre (m)</option>
                        </select>
                        <p className="text-xs text-gray-600 mt-1">TOKİ çizimleri genellikle cm'dir.</p>
                      </div>
                      <div className="flex items-end">
                        <Button onClick={baslat} disabled={yukleme != null || is_?.durum === 'isleniyor'} className="w-full h-12 md:h-10" data-testid="dxf-baslat">
                          {(yukleme != null || is_?.durum === 'isleniyor') ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Upload className="h-4 w-4 mr-2" />}
                          DXF'i oku
                        </Button>
                      </div>
                    </div>
                  </>
                )}
                {yukleme != null && (
                  <div className="space-y-1">
                    <p className="text-sm">Yükleniyor… %{yukleme}</p>
                    <Ilerleme deger={yukleme} etiket="Yükleme ilerlemesi" />
                  </div>
                )}
                {is_?.durum === 'isleniyor' && (
                  <div className="space-y-1" data-testid="dxf-isleniyor">
                    <p className="text-sm">DXF okunuyor… %{is_.ilerleme || 0}</p>
                    <Ilerleme deger={is_.ilerleme || 0} etiket="Okuma ilerlemesi" />
                    <p className="text-xs text-gray-600">Büyük dosyalarda bir iki dakika sürebilir; sayfadan ayrılabilirsiniz, iş sağdaki listede kalır.</p>
                  </div>
                )}
                {is_?.durum === 'hata' && (
                  <div className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-900" role="alert">{is_.hata}</div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-4">
                <h2 className="font-semibold text-gray-900 mb-2">Bu projedeki DXF işleri</h2>
                {!isler.length && <p className="text-sm text-gray-600">Henüz iş yok.</p>}
                <ul className="divide-y">
                  {isler.map((x) => (
                    <li key={x.id} className="py-2 flex items-center gap-2">
                      <button type="button" onClick={() => isAc(x.id)} className="flex-1 text-left min-h-dokunma md:min-h-0 py-1 hover:underline">
                        <span className="block text-sm font-medium text-gray-900 break-all">{x.kaynak?.dosya_adi || 'DXF'}</span>
                        <span className="block text-xs text-gray-600">
                          {new Date(x.created_at).toLocaleString('tr-TR')} · {x.birim} · {x.durum === 'hazir' ? 'hazır' : x.durum === 'hata' ? 'hata' : 'işleniyor'}
                        </span>
                      </button>
                      {yazabilir && (
                        <button type="button" onClick={() => isSil(x.id)} aria-label={`${x.kaynak?.dosya_adi || 'DXF'} işini sil`}
                          className="h-12 w-12 md:h-9 md:w-9 inline-flex items-center justify-center rounded-md text-red-700 hover:bg-red-50">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          </div>
        )}

        {/* 2) Katman eşleme */}
        {adim === 'esleme' && is_ && (
          <Card>
            <CardContent className="p-4 space-y-3">
              <div className="flex flex-col md:flex-row md:items-center gap-2">
                <div className="flex-1">
                  <h2 className="font-semibold text-gray-900 flex items-center gap-2"><Layers className="h-5 w-5" aria-hidden="true" /> Katman eşleme</h2>
                  <p className="text-sm text-gray-600">
                    Her katmanın rolünü seçin. Öneriler TOKİ katman adlarından gelir. Eşleme projeye kaydedilir; aynı projenin diğer bloklarında tekrar sorulmaz.
                  </p>
                </div>
                <Badge variant="secondary">{is_.ozet.katmanlar.length} katman</Badge>
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <Input placeholder="Katman ara…" aria-label="Katman ara" value={eslemeAra} onChange={(e) => setEslemeAra(e.target.value)} className="max-md:h-12" />
                <label className="inline-flex items-center gap-2 text-sm min-h-dokunma md:min-h-0 whitespace-nowrap">
                  <input type="checkbox" className="h-5 w-5" checked={yalnizEslenmemis} onChange={(e) => setYalnizEslenmemis(e.target.checked)} />
                  Yalnız eşlenmemişler
                </label>
              </div>
              <ul className="divide-y border rounded-lg" data-testid="dxf-katman-listesi">
                {katmanlar.map((k) => {
                  const kay = is_.esleme?.[k.ad]?.kaynak;
                  const id = `rol-${k.ad}`;
                  return (
                    <li key={k.ad} className="p-3 grid gap-2 md:grid-cols-[1fr_280px] md:items-center">
                      <div className="min-w-0">
                        <label htmlFor={id} className="block font-mono text-sm text-gray-900 break-all">{k.ad}</label>
                        <span className="text-xs text-gray-600">
                          {k.seg} çizgi · {k.txt} yazı · {k.cir} daire{k.ins ? ` · ${k.ins} blok` : ''}
                          {kay === 'oneri' && esleme[k.ad] && <Badge className="ml-2 bg-blue-100 text-blue-800 hover:bg-blue-100">öneri</Badge>}
                          {kay === 'kayitli' && <Badge className="ml-2 bg-emerald-100 text-emerald-800 hover:bg-emerald-100">kayıtlı</Badge>}
                        </span>
                      </div>
                      <select id={id} className={secimSinifi} value={esleme[k.ad] || ''}
                        onChange={(e) => setEsleme((m) => ({ ...m, [k.ad]: e.target.value }))}>
                        <option value="">— Yok say —</option>
                        {Object.entries(rolGruplari).map(([g, roller]) => (
                          <optgroup key={g} label={GRUP_ADI[g] || g}>
                            {roller.filter((r) => r.rol !== 'yok_say').map((r) => <option key={r.rol} value={r.rol}>{r.etiket}</option>)}
                          </optgroup>
                        ))}
                      </select>
                    </li>
                  );
                })}
              </ul>
              <div className="flex flex-col-reverse sm:flex-row gap-2 sm:justify-end">
                <Button variant="outline" onClick={() => setAdim('dosya')} className="h-12 md:h-10"><ArrowLeft className="h-4 w-4 mr-2" />Geri</Button>
                <Button onClick={eslemeKaydet} disabled={mesgul} className="h-12 md:h-10" data-testid="dxf-esleme-kaydet">
                  {mesgul ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Save className="h-4 w-4 mr-2" />}Eşlemeyi kaydet ve devam et
                </Button>
              </div>
            </CardContent>
          </Card>
        )}

        {/* 3) Bölgeler + hesap */}
        {adim === 'bolge' && is_ && (
          <div className="grid gap-4 lg:grid-cols-[1fr_400px]">
            <Card className="min-w-0">
              <CardContent className="p-3 md:p-4 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-semibold text-gray-900 flex-1">Kat paftaları</h2>
                  {yazabilir && (
                    <>
                      <Button variant="outline" onClick={otoBolge} disabled={mesgul} className="h-12 md:h-9"><Wand2 className="h-4 w-4 mr-1.5" />Otomatik bul</Button>
                      <Button variant={cizimModu ? 'default' : 'outline'} className="h-12 md:h-9" aria-pressed={cizimModu}
                        onClick={() => { setCizimModu((v) => !v); setBolgeler((l) => l.map((b) => ({ ...b, yeniden: false }))); }}>
                        <Square className="h-4 w-4 mr-1.5" />{cizimModu ? 'Çizimi iptal et' : 'Yeni bölge çiz'}
                      </Button>
                    </>
                  )}
                </div>
                {cizimModu && <p className="text-sm text-blue-800 bg-blue-50 rounded px-2 py-1">Plan üzerinde sürükleyerek dikdörtgen çizin.</p>}
                {genel ? (
                  <BolgeKanvasi genel={genel} bolgeler={bolgeler} seciliBolge={seciliBolge} setSeciliBolge={setSeciliBolge}
                    cizimModu={cizimModu} onDikdortgen={dikdortgenCizildi} />
                ) : <div className="h-64 flex items-center justify-center text-gray-600"><Loader2 className="h-5 w-5 animate-spin mr-2" />Yükleniyor…</div>}
                <p className="text-xs text-gray-600">Mavi: aks · kırmızı: tesisat · gri: mimari. Bölgeyi seçmek için dokunun.</p>
              </CardContent>
            </Card>

            <div className="space-y-4">
              <Card>
                <CardContent className="p-3 md:p-4 space-y-2">
                  <h2 className="font-semibold text-gray-900">Bölgeler</h2>
                  {!bolgeler.length && <p className="text-sm text-gray-600">Bölge yok. "Otomatik bul" ya da "Yeni bölge çiz" kullanın.</p>}
                  <ul className="space-y-2">
                    {bolgeler.map((b) => {
                      const blok = bloklar.find((x) => x.id === b.blok_id);
                      const sec = b.id === seciliBolge;
                      return (
                        <li key={b.id} className={`rounded-lg border p-2 space-y-2 ${sec ? 'border-blue-500 ring-1 ring-blue-500' : ''}`}>
                          <div className="flex items-center gap-2">
                            <input type="radio" name="dxf-bolge" className="h-5 w-5" checked={sec} onChange={() => setSeciliBolge(b.id)} aria-label={`${b.ad} bölgesini seç`} />
                            <Input value={b.ad} onChange={(e) => bolgeGuncelle(b.id, 'ad', e.target.value)} disabled={!yazabilir}
                              aria-label="Bölge adı" className="h-12 md:h-9 font-medium" />
                            {yazabilir && (
                              <>
                                <button type="button" title="Kutuyu yeniden çiz" aria-label={`${b.ad} kutusunu yeniden çiz`}
                                  onClick={() => { setSeciliBolge(b.id); setBolgeler((l) => l.map((z) => ({ ...z, yeniden: z.id === b.id }))); setCizimModu(true); }}
                                  className="h-12 w-12 md:h-9 md:w-9 shrink-0 inline-flex items-center justify-center rounded-md border hover:bg-gray-50">
                                  <Square className="h-4 w-4" />
                                </button>
                                <button type="button" aria-label={`${b.ad} bölgesini sil`}
                                  onClick={() => { setBolgeler((l) => l.filter((z) => z.id !== b.id)); setBolgeDegisti(true); }}
                                  className="h-12 w-12 md:h-9 md:w-9 shrink-0 inline-flex items-center justify-center rounded-md text-red-700 hover:bg-red-50">
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              </>
                            )}
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <select aria-label={`${b.ad} bloğu`} className={secimSinifi} value={b.blok_id || ''} disabled={!yazabilir}
                              onChange={(e) => bolgeGuncelle(b.id, 'blok_id', e.target.value || null)}>
                              <option value="">Blok —</option>
                              {bloklar.map((x) => <option key={x.id} value={x.id}>{x.blok_adi}</option>)}
                            </select>
                            <select aria-label={`${b.ad} katı`} className={secimSinifi} value={b.kat_kod || ''} disabled={!yazabilir || !blok}
                              onChange={(e) => bolgeGuncelle(b.id, 'kat_kod', e.target.value || null)}>
                              <option value="">{b.kat_kodu_tahmini ? `Kat — (tahmin ${b.kat_kodu_tahmini})` : 'Kat —'}</option>
                              {(blok?.katlar || []).map((k) => <option key={k.kod} value={k.kod}>{k.ad || k.kod}</option>)}
                            </select>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                  {yazabilir && bolgeDegisti && (
                    <Button variant="outline" onClick={bolgeleriKaydet} className="w-full h-12 md:h-9"><Save className="h-4 w-4 mr-2" />Bölgeleri kaydet</Button>
                  )}
                </CardContent>
              </Card>

              {yazabilir && (
                <Card>
                  <CardContent className="p-3 md:p-4 space-y-3">
                    <h2 className="font-semibold text-gray-900">Hesapla</h2>
                    <div>
                      <Label htmlFor="dxf-tesisat">Tesisat</Label>
                      <select id="dxf-tesisat" className={secimSinifi} value={tesisat} onChange={(e) => setTesisat(e.target.value)} data-testid="dxf-tesisat">
                        {tesisatSecenekleri.map((t) => <option key={t.rol} value={t.rol}>{t.etiket}</option>)}
                      </select>
                      {!tesisatSecenekleri.length && <p className="text-xs text-red-700 mt-1">Hiçbir katman bir tesisat rolüne eşlenmemiş.</p>}
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <Label htmlFor="dxf-kat-sayisi" className="text-xs">Kolon kat sayısı</Label>
                        <Input id="dxf-kat-sayisi" inputMode="numeric" value={katSayisi} onChange={(e) => setKatSayisi(e.target.value.replace(/\D/g, ''))} className="max-md:h-12" placeholder="ör. 3" />
                      </div>
                      <div>
                        <Label htmlFor="dxf-kat-yuk" className="text-xs">Kat yüksekliği (m)</Label>
                        <Input id="dxf-kat-yuk" inputMode="decimal" value={katYuksekligi} onChange={(e) => setKatYuksekligi(e.target.value)} className="max-md:h-12" placeholder="ör. 2,91" />
                      </div>
                    </div>
                    <p className="text-xs text-gray-600">Kolonların düşey boyu = kat sayısı × kat yüksekliği; metrajda ayrı satırda gösterilir.</p>
                    <div>
                      <Label htmlFor="dxf-birim2" className="text-xs">Çizim birimi</Label>
                      <select id="dxf-birim2" className={secimSinifi} value={birim} onChange={(e) => birimKaydet(e.target.value)}>
                        <option value="cm">cm</option><option value="mm">mm</option><option value="m">m</option>
                      </select>
                    </div>
                    <Button onClick={hesapla} disabled={mesgul || !seciliBolgeObj || !tesisat} className="w-full h-12 md:h-10" data-testid="dxf-hesapla">
                      {mesgul ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Calculator className="h-4 w-4 mr-2" />}
                      {seciliBolgeObj ? `${seciliBolgeObj.ad} — hesapla` : 'Hesapla'}
                    </Button>
                  </CardContent>
                </Card>
              )}

              {oncekiSonuclar.length > 0 && (
                <Card>
                  <CardContent className="p-3 md:p-4">
                    <h2 className="font-semibold text-gray-900 mb-1">Önceki hesaplar</h2>
                    <ul className="divide-y">
                      {oncekiSonuclar.map((s) => (
                        <li key={s.id}>
                          <button type="button" onClick={() => sonucAc(s.id)} className="w-full text-left py-2 min-h-dokunma md:min-h-0 hover:underline">
                            <span className="block text-sm font-medium">{s.bolge?.ad} · {s.tesisat_adi}</span>
                            <span className="block text-xs text-gray-600">{new Date(s.created_at).toLocaleString('tr-TR')} · {Object.values(s.ozet?.nokta_sayisi || {}).reduce((t, n) => t + n, 0)} nokta</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </CardContent>
                </Card>
              )}
            </div>
          </div>
        )}

        {/* 4) Sonuç */}
        {adim === 'sonuc' && sonuc && (
          <div className="space-y-4" data-testid="dxf-sonuc">
            <OtomatikNot />
            <div className="flex flex-col md:flex-row md:items-center gap-2">
              <div className="flex-1">
                <h2 className="text-lg font-semibold text-gray-900">
                  {sonuc.sonuc.bilgi?.blok ? `${sonuc.sonuc.bilgi.blok} · ` : ''}{sonuc.sonuc.bilgi?.kat || sonuc.sonuc.bolge?.ad} — {sonuc.sonuc.tesisat_adi}
                </h2>
                <p className="text-sm text-gray-600">
                  {sonuc.sonuc.noktalar.length} nokta · {sonuc.sonuc.metraj.reduce((t, m) => t + m.uzunluk_m, 0).toFixed(2)} m boru
                  {sonuc.sonuc.bilgi?.kot ? ` · kot ${sonuc.sonuc.bilgi.kot}` : ''}
                </p>
              </div>
              <Button variant="outline" onClick={() => setAdim('bolge')} className="h-12 md:h-9"><ArrowLeft className="h-4 w-4 mr-2" />Bölgelere dön</Button>
            </div>

            {(sonuc.sonuc.uyarilar || []).length > 0 && (
              <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" role="status">
                <p className="font-semibold flex items-center gap-1.5"><Info className="h-4 w-4" aria-hidden="true" />Kontrol edin</p>
                <ul className="list-disc pl-5">{sonuc.sonuc.uyarilar.map((u) => <li key={u}>{u}</li>)}</ul>
              </div>
            )}

            <div className="grid gap-4 xl:grid-cols-[1fr_420px]">
              <Card className="min-w-0">
                <CardContent className="p-3 md:p-4">
                  {sonuc.onizleme ? (
                    <PlanOnizleme onizleme={sonuc.onizleme} birim={sonuc.sonuc.birim} seciliId={seciliNokta} setSeciliId={setSeciliNokta} />
                  ) : <p className="text-sm text-gray-600">Önizleme için kaynak DXF bulunamadı.</p>}
                  {seciliNokta && (() => {
                    const p = sonuc.sonuc.noktalar.find((x) => x.id === seciliNokta);
                    return p ? (
                      <div className="mt-2 rounded-lg bg-blue-50 border border-blue-200 p-3 text-sm" aria-live="polite" data-testid="dxf-secili-nokta">
                        <p className="font-semibold">{p.ad} · {p.tip_adi}{p.olcu ? ` · ${p.olcu}` : ''}{p.cap ? ` · Ø${p.cap}` : ''}</p>
                        <p>{p.aks.metin}</p>
                        {p.mahal && <p className="text-gray-700">Mahal: {p.mahal}</p>}
                      </div>
                    ) : null;
                  })()}
                </CardContent>
              </Card>

              <div className="space-y-4">
                <Card>
                  <CardContent className="p-3 md:p-4 space-y-3">
                    <h3 className="font-semibold text-gray-900">Çıktılar</h3>
                    <div className="flex items-end gap-2">
                      <div className="w-28">
                        <Label htmlFor="dxf-yazi" className="text-xs">PDF yazı boyu (pt)</Label>
                        <Input id="dxf-yazi" type="number" min={12} max={24} value={yaziBoyu}
                          onChange={(e) => setYaziBoyu(Math.min(24, Math.max(12, parseInt(e.target.value, 10) || 12)))} className="max-md:h-12" />
                      </div>
                      <Button onClick={() => dosyaIndir('pdf')} disabled={!!indiriliyor} className="flex-1 h-12 md:h-10" data-testid="dxf-indir-pdf">
                        {indiriliyor === 'pdf' ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <FileText className="h-4 w-4 mr-2" />}A3 PDF pafta
                      </Button>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <Button variant="outline" onClick={() => dosyaIndir('excel')} disabled={!!indiriliyor} className="h-12 md:h-10">
                        {indiriliyor === 'excel' ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <FileSpreadsheet className="h-4 w-4 mr-2" />}Excel
                      </Button>
                      <Button variant="outline" onClick={() => dosyaIndir('dxf')} disabled={!!indiriliyor} className="h-12 md:h-10">
                        {indiriliyor === 'dxf' ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Download className="h-4 w-4 mr-2" />}DXF
                      </Button>
                    </div>
                    {yazabilir && izinVar(user, 'metraj_create') && (
                      <Button variant="secondary" onClick={() => setAktarAcik(true)} className="w-full h-12 md:h-10" data-testid="dxf-metraj-aktar">
                        <Table2 className="h-4 w-4 mr-2" />Metraj listesine aktar
                      </Button>
                    )}
                  </CardContent>
                </Card>

                <Card>
                  <CardContent className="p-3 md:p-4">
                    <h3 className="font-semibold text-gray-900 mb-2">Metraj</h3>
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm" data-testid="dxf-metraj-tablo">
                        <thead>
                          <tr className="text-left text-gray-600 border-b">
                            <th className="py-1.5 pr-2 font-medium">Sınıf</th>
                            <th className="py-1.5 pr-2 font-medium">Çap</th>
                            <th className="py-1.5 text-right font-medium">m</th>
                          </tr>
                        </thead>
                        <tbody>
                          {sonuc.sonuc.metraj.map((m) => (
                            <tr key={`${m.sinif}-${m.cap}-${m.tur}`} className="border-b last:border-0">
                              <td className="py-1.5 pr-2">{m.sinif_adi}</td>
                              <td className="py-1.5 pr-2 whitespace-nowrap">{m.cap ? `Ø${m.cap}` : <span className="text-fuchsia-700">çap yazısız</span>}</td>
                              <td className="py-1.5 text-right tabular-nums">{m.uzunluk_m.toFixed(2)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </CardContent>
                </Card>
              </div>
            </div>

            <Card>
              <CardContent className="p-3 md:p-4">
                <h3 className="font-semibold text-gray-900 mb-2">Noktalar ({sonuc.sonuc.noktalar.length})</h3>
                <ul className="divide-y md:hidden">
                  {sonuc.sonuc.noktalar.map((p) => (
                    <li key={p.id}>
                      <button type="button" onClick={() => { setSeciliNokta(p.id); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
                        className={`w-full text-left py-2 min-h-dokunma ${p.id === seciliNokta ? 'bg-blue-50' : ''}`}>
                        <span className="block text-sm font-semibold">{p.ad} · {p.tip_adi}{p.olcu ? ` · ${p.olcu}` : ''}{p.cap ? ` · Ø${p.cap}` : ''}</span>
                        <span className="block text-sm text-gray-700">{p.aks.metin}</span>
                        {p.mahal && <span className="block text-xs text-gray-600">{p.mahal}</span>}
                      </button>
                    </li>
                  ))}
                </ul>
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-sm" data-testid="dxf-nokta-tablo">
                    <thead>
                      <tr className="text-left text-gray-600 border-b">
                        <th className="py-1.5 pr-3 font-medium">Ad</th><th className="py-1.5 pr-3 font-medium">Tip</th>
                        <th className="py-1.5 pr-3 font-medium">Ölçü</th><th className="py-1.5 pr-3 font-medium">Çap</th>
                        <th className="py-1.5 pr-3 font-medium">Mahal</th><th className="py-1.5 font-medium">Aks konumu</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sonuc.sonuc.noktalar.map((p) => (
                        <tr key={p.id} onClick={() => setSeciliNokta(p.id)}
                          className={`border-b last:border-0 cursor-pointer hover:bg-gray-50 ${p.id === seciliNokta ? 'bg-blue-50' : ''}`}>
                          <td className="py-1.5 pr-3 font-semibold">
                            <button type="button" className="hover:underline" onClick={() => setSeciliNokta(p.id)}>{p.ad}</button>
                          </td>
                          <td className="py-1.5 pr-3">{p.tip_adi}</td>
                          <td className="py-1.5 pr-3">{p.olcu || ''}</td>
                          <td className="py-1.5 pr-3">{p.cap ? `Ø${p.cap}` : ''}</td>
                          <td className="py-1.5 pr-3">{p.mahal || ''}</td>
                          <td className="py-1.5">{p.aks.metin}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
            <OtomatikNot />
            <MetrajAktarDialog acik={aktarAcik} kapat={() => setAktarAcik(false)} sonuc={sonuc.sonuc} projeId={projeId} />
          </div>
        )}
      </div>
    </Layout>
  );
}
