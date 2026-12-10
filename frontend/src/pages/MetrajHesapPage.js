/**
 * MetrajHesapPage — "Projeden hesapla" M4: okunan çizimden metraj kalemleri üretimi.
 *
 * Sekmeler:
 *  1) Eşleme   — katman → Boru (malzeme + sistem, ×2) | Mimari | Cihaz/sembol | Yok say; alan bazlı eşleme
 *                (bu katman şu dikdörtgende boru); önizlemede tek çizgi seçip başka gruba atama.
 *                Eşleme firma + proje şablonuna yazılır (aynı projenin diğer blok dosyalarında önerilir).
 *  2) Kontrol  — zincirler çapa göre renkli; dokunulan zincirin uzunluk/çap/etiket kaynağı/güveni; çap, bölüm,
 *                metrajdan çıkarma; ÇAP BELİRSİZ grubu; bölüm alanları; yük (Watt) uyarıları; Bölüm × Çap özeti.
 *  3) Kolon & sembol — düşey kolon formu (şemadan öneri), sembolik cihazlar (ölçülemez), ayarlar.
 *  4) Onay     — kalem önizlemesi; çap belirsiz grup boşken "Onayla ve metraja aktar"; fittings ayrı düğme.
 *
 * Hiçbir sonuç onaysız listeye yazılmaz: kalemler yalnızca "Onayla ve metraja aktar" ile yazılır.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import Layout from '@/components/Layout';
import OnlineOnlyButton from '@/components/OnlineOnlyButton';
import BosDurum from '@/components/mobil/BosDurum';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import ProjeOnizleme from '@/components/metraj/ProjeOnizleme';
import api from '@/utils/api';
import { aktifKullanici, izinVar } from '@/utils/izinler';
import { toast } from 'sonner';
import {
  AlertTriangle, Calculator, CheckCircle2, ChevronLeft, Crosshair, Hand, Layers, Loader2, MousePointerClick,
  Plus, SquareDashed, Trash2,
} from 'lucide-react';
import { GUVEN_RENK, SISTEMLER, hataMetni, sayi, tarihSaat, yeniId } from '@/components/metraj/metrajOrtak';

const SECIM = 'h-12 md:h-10 rounded-md border border-input bg-background px-2 text-base md:text-sm';
const KUCUK_GIRDI = 'h-12 text-base md:h-10 md:text-sm';
const CAP_RENK = ['#2563eb', '#16a34a', '#9333ea', '#ea580c', '#0891b2', '#c026d3', '#65a30d', '#b45309', '#0d9488',
  '#4f46e5', '#db2777', '#854d0e', '#0369a1', '#7c3aed'];
const TUR_ADI = { boru: 'Boru', mimari: 'Mimari (yok say)', sembol: 'Cihaz / sembol', yok: 'Yok say' };
const TUR_RENK = { boru: '#2563eb', sembol: '#9333ea', mimari: '#d1d5db', yok: '#e5e7eb' };
const CAP_ONERI = ['½"', '¾"', '1"', '1¼"', '1½"', '2"', '2½"', '3"', '4"', '5"', '6"', 'DN50', 'DN65', 'DN80', 'DN100',
  'Ø20', 'Ø25', 'Ø32', 'Ø40', 'Ø50', 'Ø63', 'Ø75', 'Ø110'];
const SEKMELER = [['esleme', 'Eşleme'], ['kontrol', 'Kontrol'], ['kolon', 'Kolon & sembol'], ['onay', 'Onay']];

const metre = (v) => (v === null || v === undefined ? '—' : `${sayi(Math.round(v * 100) / 100)} m`);
const say = (v) => Number(String(v ?? '').replace(',', '.'));

function Kart({ baslik, sag, children, testId, className = '' }) {
  return (
    <div className={`rounded-xl border bg-white p-3 shadow-sm md:p-4 ${className}`} data-testid={testId}>
      {(baslik || sag) && (
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <p className="mr-auto font-semibold text-gray-900">{baslik}</p>
          {sag}
        </div>
      )}
      {children}
    </div>
  );
}

function BoruSecimi({ deger, onDegis, malzemeler, disabled, kimlik }) {
  return (
    <div className="flex w-full flex-wrap items-center gap-2">
      <Input value={deger.malzeme || ''} onChange={(e) => onDegis({ malzeme: e.target.value })} list={`malzemeler-${kimlik}`}
        placeholder="Malzeme" maxLength={200} disabled={disabled} className={`${KUCUK_GIRDI} min-w-0 flex-1 basis-40`} aria-label="Malzeme" />
      <datalist id={`malzemeler-${kimlik}`}>{malzemeler.map((m) => <option key={m} value={m} />)}</datalist>
      <select value={deger.sistem || ''} onChange={(e) => onDegis({ sistem: e.target.value })} className={SECIM} disabled={disabled} aria-label="Sistem">
        <option value="">Sistem —</option>
        {SISTEMLER.map((s) => <option key={s} value={s}>{s}</option>)}
      </select>
      <label className="flex min-h-dokunma items-center gap-2 whitespace-nowrap text-govde md:min-h-0">
        <input type="checkbox" className="h-5 w-5" checked={!!deger.cift} disabled={disabled}
          onChange={(e) => onDegis({ cift: e.target.checked })} />
        ×2 (gidiş+dönüş)
      </label>
    </div>
  );
}

function TurSecimi({ deger, onDegis, disabled, etiket }) {
  return (
    <select value={deger} onChange={(e) => onDegis(e.target.value)} className={`${SECIM} min-w-[10rem]`} disabled={disabled} aria-label={etiket}>
      {Object.entries(TUR_ADI).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
    </select>
  );
}

// noktanın parçaya uzaklığı
function uzaklik(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const L2 = dx * dx + dy * dy;
  const t = L2 ? Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / L2)) : 0;
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export default function MetrajHesapPage() {
  const { listeId, okumaId } = useParams();
  const kullanici = aktifKullanici();
  const yazabilir = izinVar(kullanici, 'metraj_create');
  const kanvas = useRef(null);

  const [liste, setListe] = useState(null);
  const [okuma, setOkuma] = useState(null);
  const [h, setH] = useState(null);
  const [onizleme, setOnizleme] = useState(null);
  const [zincirler, setZincirler] = useState([]);
  const [oneriler, setOneriler] = useState({ malzemeler: [], bolumler: [] });
  const [hata, setHata] = useState(null);
  const [mesgul, setMesgul] = useState(false);
  const [sekme, setSekme] = useState('esleme');
  const [mod, setMod] = useState('kaydir');
  const [secili, setSecili] = useState(null);           // zincir id
  const [vurgu, setVurgu] = useState(null);             // {kutu} | {nokta}
  // taslaklar
  const [esleme, setEsleme] = useState({});
  const [eslemeDegisti, setEslemeDegisti] = useState(false);
  const [alanEsleme, setAlanEsleme] = useState([]);
  const [alanDegisti, setAlanDegisti] = useState(false);
  const [cizgiSecim, setCizgiSecim] = useState(null);    // sunucudan seçilen öğe + atanacak spec
  const [bolumler, setBolumler] = useState([]);
  const [bolumDegisti, setBolumDegisti] = useState(false);
  const [kolonlar, setKolonlar] = useState([]);
  const [kolonDegisti, setKolonDegisti] = useState(false);
  const [semboller, setSemboller] = useState([]);
  const [sembolDegisti, setSembolDegisti] = useState(false);
  const [ayar, setAyar] = useState({});
  const [katmanAra, setKatmanAra] = useState('');
  const [capGirdi, setCapGirdi] = useState({});
  const [aktariliyor, setAktariliyor] = useState(false);

  const hesabiYukle = useCallback((d) => {
    setH(d);
    setEsleme(Object.fromEntries((d.esleme || []).map((e) => [e.katman, e])));
    setEslemeDegisti(false);
    setAlanEsleme(d.alan_esleme || []);
    setAlanDegisti(false);
    setBolumler(d.bolumler || []);
    setBolumDegisti(false);
    setKolonlar(d.kolonlar || []);
    setKolonDegisti(false);
    setSemboller(d.semboller || []);
    setSembolDegisti(false);
    setAyar(d.ayarlar || {});
  }, []);

  const zincirleriGetir = useCallback(async () => {
    try {
      const r = await api.get(`/metraj/proje-hesaplari/${okumaId}/zincirler`);
      setZincirler(r.data || []);
    } catch {
      setZincirler([]);
    }
  }, [okumaId]);

  const kaydet = useCallback(async (govde, mesaj) => {
    setMesgul(true);
    try {
      const r = await api.put(`/metraj/proje-hesaplari/${okumaId}`, govde, { timeout: 0 });
      hesabiYukle(r.data);
      await zincirleriGetir();
      if (mesaj) toast.success(mesaj);
      return r.data;
    } catch (e) {
      toast.error(hataMetni(e, 'Hesaplanamadı'));
      return null;
    } finally {
      setMesgul(false);
    }
  }, [okumaId, hesabiYukle, zincirleriGetir]);

  useEffect(() => {
    (async () => {
      try {
        const [l, o, d, on] = await Promise.all([
          api.get(`/metraj/listeler/${listeId}`), api.get(`/metraj/proje-okumalari/${okumaId}`),
          api.get(`/metraj/proje-hesaplari/${okumaId}`), api.get('/metraj/oneriler'),
        ]);
        setListe(l.data.liste);
        setOkuma(o.data);
        setOneriler(on.data);
        hesabiYukle(d.data);
        if (o.data.durum !== 'hazir') { setHata('Proje dosyası henüz okunmadı'); return; }
        api.get(`/metraj/proje-okumalari/${okumaId}/onizleme`).then((r) => setOnizleme(r.data))
          .catch((e) => toast.error(hataMetni(e, 'Önizleme yüklenemedi')));
        if (d.data.hesaplandi && !d.data.eskimis) zincirleriGetir();
        else if (yazabilir) kaydet({});
      } catch (e) {
        setHata(hataMetni(e, 'Yüklenemedi'));
      }
    })();
  }, [listeId, okumaId]); // eslint-disable-line

  // ------------------------------------------------------------ türetilmiş
  const katmanlar = useMemo(() => (okuma?.ozet?.katmanlar || []).map((k, i) => ({ ...k, i })), [okuma]);
  const katsayi = okuma?.birim_katsayisi || okuma?.tahmini_katsayi || 0.01;
  const capRenk = useMemo(() => {
    const m = {};
    (h?.cap_toplam || []).forEach((c, i) => { m[c.cap] = CAP_RENK[i % CAP_RENK.length]; });
    return m;
  }, [h]);
  const zMap = useMemo(() => Object.fromEntries(zincirler.map((z) => [z.id, z])), [zincirler]);
  const duzeltmeMap = useMemo(() => Object.fromEntries((h?.zincir_duzeltme || []).map((z) => [z.zincir, z])), [h]);
  const bolumAdlari = useMemo(() => [...new Set(bolumler.map((b) => b.ad).filter(Boolean))], [bolumler]);
  const malzemeler = oneriler.malzemeler || [];

  const katmanRenk = useMemo(() => katmanlar.map((k) => TUR_RENK[(esleme[k.ad] || {}).tur || 'yok']), [katmanlar, esleme]);
  const gizliYok = useMemo(() => new Set(), []);

  const zincirCizim = useMemo(() => {
    if (sekme === 'esleme') {
      return cizgiSecim ? [{ cizgi: cizgiSecim.cizgi, renk: '#dc2626', kalin: 5 }] : [];
    }
    const out = zincirler.map((z) => {
      if (z.haric) return { cizgi: z.cizgi, renk: '#9ca3af', kalin: 2, kesik: true };
      if (!z.cap) return { cizgi: z.cizgi, renk: '#dc2626', kalin: 4, kesik: true };
      return { cizgi: z.cizgi, renk: capRenk[z.cap] || '#2563eb', kalin: 3 };
    });
    if (secili && zMap[secili]) out.push({ cizgi: zMap[secili].cizgi, renk: '#111827', kalin: 6 });
    return out;
  }, [sekme, zincirler, capRenk, secili, zMap, cizgiSecim]);

  const kutuCizim = useMemo(() => {
    const out = [];
    if (sekme === 'esleme') {
      alanEsleme.forEach((a) => out.push({ kutu: a.kutu, renk: '#2563eb', kesik: true, etiket: `${a.katman || 'katman seçin'} → ${TUR_ADI[a.tur]}` }));
    } else if (sekme === 'kontrol') {
      bolumler.forEach((b) => out.push({ kutu: b.kutu, renk: '#0f766e', etiket: b.ad }));
    } else if (sekme === 'kolon') {
      const ad = Object.fromEntries((h?.sembol_adaylari || []).map((a) => [a.id, a]));
      semboller.forEach((s) => {
        const k = s.kutu || ad[s.aday_id]?.kutu;
        if (k) out.push({ kutu: k, renk: '#9333ea', etiket: s.ad || h?.sembol_turleri?.[s.tur] });
      });
    }
    if (vurgu?.kutu) out.push({ kutu: vurgu.kutu, renk: '#dc2626' });
    return out;
  }, [sekme, alanEsleme, bolumler, semboller, h, vurgu]);

  const noktaCizim = useMemo(() => {
    const out = [];
    if (sekme === 'kontrol') (h?.yuk_uyarilari || []).forEach((u) => out.push({ x: u.x, y: u.y, renk: '#dc2626' }));
    if (vurgu?.nokta) out.push({ x: vurgu.nokta[0], y: vurgu.nokta[1], renk: '#111827' });
    return out;
  }, [sekme, h, vurgu]);

  // ------------------------------------------------------------ önizleme etkileşimi
  const kutuyaGit = (k) => {
    if (!kanvas.current || !k) return;
    kanvas.current.merkezle((k[0] + k[2]) / 2, (k[1] + k[3]) / 2, 0);
    const s = kanvas.current.olcek();
    const L = Math.max(k[2] - k[0], k[3] - k[1], 1e-6);
    kanvas.current.yakinlas(260 / L / s);
  };
  const zinciraGit = (z) => {
    if (!z?.cizgi?.length) return;
    let x1 = Infinity; let y1 = Infinity; let x2 = -Infinity; let y2 = -Infinity;
    for (let i = 0; i < z.cizgi.length; i += 2) {
      x1 = Math.min(x1, z.cizgi[i]); x2 = Math.max(x2, z.cizgi[i]);
      y1 = Math.min(y1, z.cizgi[i + 1]); y2 = Math.max(y2, z.cizgi[i + 1]);
    }
    setSecili(z.id);
    kutuyaGit([x1, y1, x2, y2]);
  };

  const dokun = async (x, y) => {
    const s = kanvas.current?.olcek() || 1;
    const r = 14 / s;
    if (sekme === 'esleme' && mod === 'cizgi') {
      try {
        const d = await api.post(`/metraj/proje-hesaplari/${okumaId}/cizgi-sec`, { x, y, r });
        const varolan = (h?.cizgi_atama || []).find((c) => c.oge === d.data.oge);
        const kat = esleme[d.data.katman] || {};
        setCizgiSecim({ ...d.data, spec: varolan || { tur: 'boru', malzeme: kat.malzeme || '', sistem: kat.sistem || liste?.sistem || '', cift: !!kat.cift } });
      } catch (e) {
        setCizgiSecim(null);
        toast.message(hataMetni(e, 'Dokunulan yerde çizgi yok'));
      }
      return;
    }
    if (sekme === 'kontrol') {
      let en = null;
      zincirler.forEach((z) => {
        const c = z.cizgi;
        for (let i = 0; i < c.length; i += 4) {
          const d = uzaklik(x, y, c[i], c[i + 1], c[i + 2], c[i + 3]);
          if (d <= r && (!en || d < en[0])) en = [d, z.id];
        }
      });
      setSecili(en ? en[1] : null);
    }
  };

  const kutuCizildi = (k) => {
    if (k[2] - k[0] <= 0 || k[3] - k[1] <= 0) return;
    if (mod === 'alan') {
      const ilkBoru = Object.values(esleme).find((e) => e.tur === 'boru');
      setAlanEsleme((a) => [...a, {
        id: yeniId(), katman: '', kutu: k, tur: 'boru', malzeme: ilkBoru?.malzeme || '', sistem: ilkBoru?.sistem || liste?.sistem || '', cift: false,
      }]);
      setAlanDegisti(true);
    } else if (mod === 'bolum') {
      const kullanilan = new Set(bolumler.map((b) => b.ad));
      const ad = (oneriler.bolumler || []).find((b) => !kullanilan.has(b)) || `Bölüm ${bolumler.length + 1}`;
      setBolumler((b) => [...b, { id: yeniId(), ad, kutu: k }]);
      setBolumDegisti(true);
    }
    setMod('kaydir');
  };

  // ------------------------------------------------------------ eylemler
  const eslemeKaydet = () => kaydet({
    esleme: Object.values(esleme).map(({ katman, tur, malzeme, sistem, cift }) => ({ katman, tur, malzeme: malzeme || '', sistem: sistem || '', cift: !!cift })),
    alan_esleme: alanEsleme.map(({ id, katman, kutu, tur, malzeme, sistem, cift }) => ({ id, katman, kutu, tur, malzeme: malzeme || '', sistem: sistem || '', cift: !!cift })),
  }, 'Eşleme kaydedildi (proje şablonu güncellendi) ve hesaplandı');

  const eslemeDegis = (katman, d) => {
    setEsleme((e) => {
      const onceki = e[katman] || { katman, tur: 'yok' };
      const yeni = { ...onceki, ...d, kaynak: 'elle' };
      if (yeni.tur === 'boru' && !yeni.malzeme) {
        const ilk = Object.values(e).find((x) => x.tur === 'boru' && x.malzeme);
        yeni.malzeme = ilk?.malzeme || '';
        yeni.sistem = yeni.sistem || ilk?.sistem || liste?.sistem || '';
      }
      return { ...e, [katman]: yeni };
    });
    setEslemeDegisti(true);
  };

  const cizgiAta = async (sil) => {
    if (!cizgiSecim) return;
    const diger = (h?.cizgi_atama || []).filter((c) => c.oge !== cizgiSecim.oge);
    const yeni = sil ? diger : [...diger, { oge: cizgiSecim.oge, ...cizgiSecim.spec }];
    const d = await kaydet({ cizgi_atama: yeni.map(({ oge, tur, malzeme, sistem, cift }) => ({ oge, tur, malzeme: malzeme || '', sistem: sistem || '', cift: !!cift })) },
      sil ? 'Atama kaldırıldı' : 'Çizgi atandı');
    if (d) setCizgiSecim(null);
  };
  const atamaSil = (oge) => kaydet({
    cizgi_atama: (h?.cizgi_atama || []).filter((c) => c.oge !== oge)
      .map(({ oge: o, tur, malzeme, sistem, cift }) => ({ oge: o, tur, malzeme: malzeme || '', sistem: sistem || '', cift: !!cift })),
  }, 'Atama kaldırıldı');

  const zincirDuzelt = (id, d) => {
    const liste_ = (h?.zincir_duzeltme || []).filter((z) => z.zincir !== id);
    const onceki = duzeltmeMap[id] || {};
    const yeni = { zincir: id, cap: onceki.cap || null, haric: !!onceki.haric, bolum: onceki.bolum ?? null, ...d };
    const temiz = (z) => ({ zincir: z.zincir, cap: z.cap || null, haric: !!z.haric, bolum: z.bolum ?? null });
    return kaydet({ zincir_duzeltme: [...liste_.map(temiz), ...(yeni.cap || yeni.haric || yeni.bolum !== null ? [temiz(yeni)] : [])] });
  };
  const capAta = (id) => {
    const c = (capGirdi[id] || '').trim();
    if (!c) { toast.error('Çap yazın'); return; }
    zincirDuzelt(id, { cap: c, haric: false }).then((d) => d && setCapGirdi((g) => ({ ...g, [id]: '' })));
  };

  const bolumleriKaydet = () => kaydet({ bolumler: bolumler.map(({ id, ad, kutu }) => ({ id, ad: ad.trim() || 'Bölüm', kutu })) }, 'Bölümler kaydedildi');
  const kolonlariKaydet = () => kaydet({
    kolonlar: kolonlar.map((k) => ({
      id: k.id, no: (k.no || '').trim() || '?', baslangic_kat: parseInt(k.baslangic_kat, 10) || 0, bitis_kat: parseInt(k.bitis_kat, 10) || 0,
      kat_yuksekligi: say(k.kat_yuksekligi) > 0 ? say(k.kat_yuksekligi) : null, caplar: (k.caplar || []).map((c) => c || ''),
      cift: !!k.cift, malzeme: k.malzeme || '', bolum: k.bolum || 'Kolonlar', oneriden: !!k.oneriden,
    })),
  }, 'Kolonlar kaydedildi');
  const sembolleriKaydet = () => kaydet({
    semboller: semboller.map(({ id, aday_id: adayId, kutu, tur, ad, bolum }) => ({ id, aday_id: adayId || null, kutu: kutu || null, tur, ad: ad || '', bolum: bolum ?? null })),
  }, 'Semboller kaydedildi');
  const ayarKaydet = () => {
    const a = Object.fromEntries(Object.entries(ayar).map(([k, v]) => [k, say(v)]));
    if (Object.values(a).some((v) => Number.isNaN(v))) { toast.error('Ayarlar sayı olmalı'); return; }
    kaydet({ ayarlar: a }, 'Ayarlar kaydedildi');
  };

  const kolonDegis = (id, d) => { setKolonlar((k) => k.map((x) => (x.id === id ? { ...x, ...d } : x))); setKolonDegisti(true); };
  const kolonEkle = (oneri) => {
    const caplar = oneri?.caplar || [];
    setKolonlar((k) => [...k, {
      id: yeniId(), no: oneri?.no || `K${k.length + 1}`, baslangic_kat: 0, bitis_kat: Math.max(caplar.length, 1), kat_yuksekligi: '',
      caplar, cift: true, malzeme: Object.values(esleme).find((e) => e.tur === 'boru')?.malzeme || '', bolum: 'Kolonlar', oneriden: !!oneri,
    }]);
    setKolonDegisti(true);
  };

  const aktar = async (fittings) => {
    const metin = fittings
      ? 'Fittings tahmini (dirsek, te, redüksiyon) "otomatik-tahmin" kaynağıyla listeye yazılacak. Devam edilsin mi?'
      : 'Hesaplanan kalemler listeye yazılacak. Aynı bölüm/malzeme/çaptaki eski otomatik kalemlerin yalnızca proje miktarı güncellenir; düzeltmeleriniz korunur. Devam edilsin mi?';
    if (!window.confirm(metin)) return;
    setAktariliyor(true);
    try {
      const r = await api.post(`/metraj/proje-hesaplari/${okumaId}/aktar`, { fittings }, { timeout: 0 });
      const d = r.data;
      toast.success(`${d.eklenen} kalem eklendi, ${d.guncellenen} güncellendi${d.projede_bulunamadi ? `, ${d.projede_bulunamadi} kalem projede bulunamadı` : ''}${d.uyari ? ` · ${d.uyari} uyarı` : ''}`);
      const yeni = await api.get(`/metraj/proje-hesaplari/${okumaId}`);
      setH(yeni.data);
    } catch (e) {
      toast.error(hataMetni(e, 'Aktarılamadı'));
    } finally {
      setAktariliyor(false);
    }
  };

  if (hata) return <Layout><BosDurum metin={hata} simge={AlertTriangle} /></Layout>;
  if (!liste || !okuma || !h) {
    return <Layout><div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-emerald-600" /></div></Layout>;
  }

  const belirsiz = (h.belirsiz || []).map((id) => zMap[id]).filter(Boolean);
  const seciliZ = secili ? zMap[secili] : null;
  const kayitliAta = h.cizgi_atama || [];
  const aranan = katmanAra.trim().toLocaleLowerCase('tr');
  const gorunenKatmanlar = katmanlar
    .filter((k) => !aranan || k.ad.toLocaleLowerCase('tr').includes(aranan))
    .sort((a, b) => (b.boru_olabilir - a.boru_olabilir) || (b.uzunluk - a.uzunluk));
  const tumKalemler = [...(h.kalemler || []), ...(h.kolon_kalemleri || []), ...(h.sembol_kalemleri || [])];
  const engel = !h.hesaplandi ? 'Henüz hesaplanmadı'
    : h.eskimis ? 'Birim ya da alanlar değişti; yeniden hesaplayın'
      : !h.birim_dogrulandi ? 'Önce çizim birimini doğrulayın'
        : belirsiz.length || (h.belirsiz || []).length ? `Çap belirsiz ${(h.belirsiz || []).length} hat var: çap atayın ya da "metraja girmez" deyin`
          : null;
  const bolumOzet = {};
  (h.kalemler || []).forEach((k) => {
    const b = k.bolum || 'Bölümsüz';
    (bolumOzet[b] = bolumOzet[b] || []).push(k);
  });

  const modDugmeleri = {
    esleme: [['kaydir', Hand, 'Kaydır'], ['alan', SquareDashed, 'Alan eşle'], ['cizgi', MousePointerClick, 'Çizgi seç']],
    kontrol: [['kaydir', Hand, 'Seç / kaydır'], ['bolum', SquareDashed, 'Bölüm çiz']],
    kolon: [['kaydir', Hand, 'Kaydır']],
  }[sekme] || [];
  const ipucu = {
    alan: 'Sürükleyerek alan çizin; aşağıdan hangi katmanın bu alanda ne sayılacağını seçin.',
    cizgi: 'Başka gruba atanacak çizgiye dokunun.',
    bolum: 'Sürükleyerek bölüm alanı çizin (Kazan dairesi, Bodrum dağıtım…).',
  }[mod] || (sekme === 'kontrol' ? 'Bir hatta dokunun: uzunluk, çap ve etiket kaynağı görünür. İki parmakla yakınlaştırın.'
    : 'Sürükleyerek kaydırın; iki parmakla ya da tekerlekle yakınlaştırın.');

  return (
    <Layout>
      <div className="space-y-4 pb-4" data-testid="metraj-hesap">
        <Link to={`/metraj/${listeId}/proje`} className="inline-flex min-h-dokunma items-center text-govde text-emerald-700 md:min-h-0">
          <ChevronLeft className="h-4 w-4" />Projeden hesapla · {liste.baslik}
        </Link>

        <div className="rounded-xl border bg-white p-4 shadow-sm">
          <div className="flex flex-wrap items-start gap-3">
            <div className="min-w-0 flex-1">
              <h1 className="flex items-center gap-2 text-lg font-bold text-gray-900 md:text-2xl">
                <Calculator className="h-5 w-5 text-emerald-700" />Metraj üret
              </h1>
              <p className="break-words text-govde text-gray-600">Rev.{okuma.revizyon_no} · {okuma.dosya_adi}</p>
              {h.hesaplandi && (
                <p className="mt-1 text-ikincil text-gray-500">
                  {sayi(h.istatistik?.zincir)} hat · {sayi(h.istatistik?.t_noktasi)} T noktası · {sayi(h.istatistik?.bosluk_kapatilan)} çapraz geçiş boşluğu kapatıldı
                  {h.hesap_tarihi ? ` · ${tarihSaat(h.hesap_tarihi)}` : ''}
                </p>
              )}
              <p className="mt-1 text-ikincil text-gray-500">Hiçbir sonuç onaysız listeye yazılmaz; son adımda "Onayla ve metraja aktar" deyin.</p>
            </div>
            {yazabilir && (
              <OnlineOnlyButton variant="outline" onClick={() => kaydet({}, 'Yeniden hesaplandı')} disabled={mesgul}
                className="h-12 w-full md:h-10 md:w-auto" data-testid="yeniden-hesapla">
                {mesgul ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Calculator className="mr-2 h-4 w-4" />}Yeniden hesapla
              </OnlineOnlyButton>
            )}
          </div>
          {h.eskimis && (
            <p className="mt-2 rounded-md bg-amber-50 p-2 text-govde text-amber-900">Birim ya da plan/şema alanları değişti; sonuçlar eski. Yeniden hesaplayın.</p>
          )}
          {!h.birim_dogrulandi && (
            <p className="mt-2 rounded-md bg-amber-50 p-2 text-govde text-amber-900">
              Çizim birimi doğrulanmadı; uzunluklar tahmini. <Link className="underline" to={`/metraj/${listeId}/proje`}>Birimi doğrulayın</Link>.
            </p>
          )}
          {h.onceki_hesap_okuma_id && !h.hesaplandi && (
            <p className="mt-2 text-ikincil text-gray-600">Bölümler, alan eşlemeleri, kolonlar ve semboller önceki revizyondan taşındı.</p>
          )}
        </div>

        {/* Sekmeler */}
        <div className="sticky top-0 z-10 -mx-1 overflow-x-auto bg-gray-50/95 px-1 py-1 backdrop-blur" role="tablist" aria-label="Adımlar">
          <div className="flex min-w-max gap-1 rounded-lg bg-gray-100 p-1 md:min-w-0">
            {SEKMELER.map(([k, ad], i) => (
              <button key={k} type="button" role="tab" aria-selected={sekme === k} data-testid={`sekme-${k}`}
                onClick={() => { setSekme(k); setMod('kaydir'); setVurgu(null); setCizgiSecim(null); }}
                className={`flex min-h-dokunma flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-md px-3 text-govde md:min-h-0 md:py-1.5 ${sekme === k ? 'bg-white font-semibold shadow' : 'text-gray-600'}`}>
                <span className="text-gray-400">{i + 1}</span>{ad}
                {k === 'kontrol' && (h.belirsiz || []).length > 0 && <Badge className="ml-1 bg-red-600 px-1.5">{h.belirsiz.length}</Badge>}
              </button>
            ))}
          </div>
        </div>

        {/* Önizleme */}
        {sekme !== 'onay' && (
          <Kart testId="hesap-onizleme" baslik="Çizim" sag={modDugmeleri.length > 1 && (
            <div className="flex w-full gap-1 rounded-lg bg-gray-100 p-1 md:w-auto" role="group" aria-label="Önizleme modu">
              {modDugmeleri.map(([m, Simge, ad]) => (
                <button key={m} type="button" onClick={() => { setMod(m); setCizgiSecim(null); }} aria-pressed={mod === m}
                  disabled={!yazabilir && m !== 'kaydir'} data-testid={`hmod-${m}`}
                  className={`flex min-h-dokunma flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-md px-2 text-govde md:min-h-0 md:py-1.5 ${mod === m ? 'bg-white font-semibold shadow' : 'text-gray-600'}`}>
                  <Simge className="h-4 w-4" />{ad}
                </button>
              ))}
            </div>
          )}>
            <p className={`mb-2 min-h-[3rem] rounded-md p-2 text-govde md:min-h-0 ${mod !== 'kaydir' ? 'bg-blue-50 text-blue-900' : 'bg-gray-50 text-gray-700'}`} data-testid="hmod-ipucu">{ipucu}</p>
            {onizleme ? (
              <ProjeOnizleme ref={kanvas} veri={onizleme} gizli={gizliYok} renkler={sekme === 'esleme' ? katmanRenk : []}
                alanlar={okuma.alanlar || []} soluk={sekme !== 'esleme'} zincirler={zincirCizim} kutular={kutuCizim} noktalar={noktaCizim}
                kanvasMod={mod === 'alan' || mod === 'bolum' ? 'dikdortgen' : 'kaydir'} onKutu={kutuCizildi} onDokun={dokun} />
            ) : (
              <div className="flex h-64 items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-emerald-600" /></div>
            )}
            {sekme === 'esleme' && (
              <div className="mt-2 flex flex-wrap gap-3 text-ikincil text-gray-600">
                {Object.entries(TUR_ADI).map(([k, v]) => (
                  <span key={k} className="flex items-center gap-1"><span className="inline-block h-1 w-5 rounded" style={{ background: TUR_RENK[k] }} />{v}</span>
                ))}
              </div>
            )}
            {sekme === 'kontrol' && h.hesaplandi && (
              <div className="mt-2" data-testid="cap-lejant">
                <ul className="flex flex-wrap gap-x-4 gap-y-1 text-govde">
                  {(h.cap_toplam || []).map((c) => (
                    <li key={c.cap} className="flex items-center gap-1.5">
                      <span className="inline-block h-1.5 w-6 rounded" style={{ background: capRenk[c.cap] }} />
                      <strong>{c.cap}</strong><span className="tabular-nums text-gray-700">{metre(c.metre)}</span>
                    </li>
                  ))}
                  {(h.belirsiz || []).length > 0 && (
                    <li className="flex items-center gap-1.5 text-red-700"><span className="inline-block h-1.5 w-6 rounded border-2 border-dashed border-red-600" />Çap belirsiz</li>
                  )}
                  <li className="flex items-center gap-1.5 text-gray-500"><span className="inline-block h-1.5 w-6 rounded border-2 border-dashed border-gray-400" />Metraja girmez</li>
                </ul>
              </div>
            )}
          </Kart>
        )}

        {/* ---------------------------------------------------------- 1) Eşleme */}
        {sekme === 'esleme' && (
          <>
            {cizgiSecim && (
              <Kart testId="cizgi-secim" className="border-red-300" baslik={`Seçilen çizgi · ${cizgiSecim.katman}`}
                sag={<span className="text-govde text-gray-600">{metre(cizgiSecim.uzunluk_m)}{cizgiSecim.kapali ? ' · kapalı şekil' : ''}</span>}>
                <div className="flex flex-wrap items-center gap-2">
                  <TurSecimi deger={cizgiSecim.spec.tur} etiket="Çizginin türü" disabled={!yazabilir}
                    onDegis={(t) => setCizgiSecim((c) => ({ ...c, spec: { ...c.spec, tur: t } }))} />
                  {cizgiSecim.spec.tur === 'boru' && (
                    <BoruSecimi kimlik="cizgi" deger={cizgiSecim.spec} malzemeler={malzemeler} disabled={!yazabilir}
                      onDegis={(d) => setCizgiSecim((c) => ({ ...c, spec: { ...c.spec, ...d } }))} />
                  )}
                </div>
                {yazabilir && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button className="h-12 bg-emerald-600 hover:bg-emerald-700 md:h-10" disabled={mesgul} onClick={() => cizgiAta(false)} data-testid="cizgi-ata">Bu çizgiyi ata</Button>
                    {kayitliAta.some((c) => c.oge === cizgiSecim.oge) && (
                      <Button variant="outline" className="h-12 md:h-10" disabled={mesgul} onClick={() => cizgiAta(true)}>Atamayı kaldır</Button>
                    )}
                    <Button variant="ghost" className="h-12 md:h-10" onClick={() => setCizgiSecim(null)}>Vazgeç</Button>
                  </div>
                )}
              </Kart>
            )}

            <Kart testId="katman-esleme" baslik={`Katman eşleme (${katmanlar.length})`} sag={(
              <>
                {eslemeDegisti || alanDegisti ? <span className="text-ikincil text-amber-700">kaydedilmedi</span>
                  : h.sablondan && <Badge variant="outline">proje şablonundan</Badge>}
                {yazabilir && (
                  <Button className="h-12 w-full bg-emerald-600 hover:bg-emerald-700 md:h-9 md:w-auto" onClick={eslemeKaydet}
                    disabled={mesgul || (!eslemeDegisti && !alanDegisti)} data-testid="esleme-kaydet">
                    {mesgul && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}Kaydet ve hesapla
                  </Button>
                )}
              </>
            )}>
              <p className="mb-2 text-govde text-gray-600">
                Her katmanın ne olduğunu seçin. Eşleme bu proje için şablon olarak saklanır; aynı projenin diğer blok dosyalarında önerilir.
              </p>
              <Input value={katmanAra} onChange={(e) => setKatmanAra(e.target.value)} placeholder="Katman ara" className={`${KUCUK_GIRDI} mb-2`} aria-label="Katman ara" />
              <ul className="divide-y rounded-lg border">
                {gorunenKatmanlar.map((k) => {
                  const e = esleme[k.ad] || { tur: 'yok' };
                  return (
                    <li key={k.ad} className="space-y-2 p-3" data-testid="esleme-satir">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-block h-3 w-3 shrink-0 rounded-sm" style={{ background: TUR_RENK[e.tur] }} />
                        <span className="min-w-0 flex-1 break-words font-medium">{k.ad}</span>
                        {e.kaynak === 'sablon' && <Badge variant="outline" className="border-emerald-300 text-emerald-800">şablon</Badge>}
                        {e.kaynak === 'oneri' && <Badge variant="outline" className="text-gray-600">öneri</Badge>}
                        <span className="text-ikincil tabular-nums text-gray-500">{sayi(k.oge)} öğe · {k.cizgi_parca ? metre(k.uzunluk * katsayi) : 'çizgi yok'}</span>
                      </div>
                      {k.ornek_yazilar?.length > 0 && <p className="break-words text-ikincil text-gray-500">{k.ornek_yazilar.slice(0, 6).join(' · ')}</p>}
                      <div className="flex flex-wrap items-center gap-2">
                        <TurSecimi deger={e.tur} disabled={!yazabilir} etiket={`${k.ad} türü`} onDegis={(t) => eslemeDegis(k.ad, { tur: t })} />
                        {e.tur === 'boru' && (
                          <div className="min-w-0 flex-1">
                            <BoruSecimi kimlik={`k${k.i}`} deger={e} malzemeler={malzemeler} disabled={!yazabilir} onDegis={(d) => eslemeDegis(k.ad, d)} />
                          </div>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </Kart>

            <Kart testId="alan-esleme" baslik={`Alan bazlı eşleme (${alanEsleme.length})`} sag={yazabilir && (
              <Button variant="outline" className="h-12 md:h-9" onClick={() => setMod('alan')}><SquareDashed className="mr-1 h-4 w-4" />Alan çiz</Button>
            )}>
              <p className="text-govde text-gray-600">
                Borular bazen yanlış katmanda çizilir (ör. ısıtma hatları "AKÜMÜLASYON TANKI PLAN" katmanında). Alan çizip "bu katman, bu dikdörtgen içinde boru" deyin.
              </p>
              <ul className="mt-2 space-y-2">
                {alanEsleme.map((a) => (
                  <li key={a.id} className="space-y-2 rounded-lg border-l-4 border-blue-600 bg-gray-50 p-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <select value={a.katman} className={`${SECIM} min-w-0 flex-1`} disabled={!yazabilir} aria-label="Alan katmanı"
                        onChange={(e) => { setAlanEsleme((l) => l.map((x) => (x.id === a.id ? { ...x, katman: e.target.value } : x))); setAlanDegisti(true); }}>
                        <option value="">Katman seçin</option>
                        {katmanlar.map((k) => <option key={k.ad} value={k.ad}>{k.ad}</option>)}
                      </select>
                      <TurSecimi deger={a.tur} disabled={!yazabilir} etiket="Alandaki tür"
                        onDegis={(t) => { setAlanEsleme((l) => l.map((x) => (x.id === a.id ? { ...x, tur: t } : x))); setAlanDegisti(true); }} />
                      <Button variant="ghost" className="h-12 md:h-10" onClick={() => kutuyaGit(a.kutu)}><Crosshair className="h-4 w-4" /></Button>
                      {yazabilir && (
                        <Button variant="ghost" size="icon" className="h-12 w-12 md:h-10 md:w-10" aria-label="Alan eşlemesini sil"
                          onClick={() => { setAlanEsleme((l) => l.filter((x) => x.id !== a.id)); setAlanDegisti(true); }}>
                          <Trash2 className="h-4 w-4 text-red-600" />
                        </Button>
                      )}
                    </div>
                    {a.tur === 'boru' && (
                      <BoruSecimi kimlik={`a${a.id}`} deger={a} malzemeler={malzemeler} disabled={!yazabilir}
                        onDegis={(d) => { setAlanEsleme((l) => l.map((x) => (x.id === a.id ? { ...x, ...d } : x))); setAlanDegisti(true); }} />
                    )}
                  </li>
                ))}
              </ul>
            </Kart>

            <Kart testId="cizgi-atamalari" baslik={`Tek tek atanan çizgiler (${kayitliAta.length})`} sag={yazabilir && (
              <Button variant="outline" className="h-12 md:h-9" onClick={() => setMod('cizgi')}><MousePointerClick className="mr-1 h-4 w-4" />Çizgi seç</Button>
            )}>
              {!kayitliAta.length && <p className="text-govde text-gray-600">Önizlemede bir çizgiye dokunup başka gruba (boru, mimari, sembol, yok say) atayabilirsiniz.</p>}
              <ul className="divide-y">
                {kayitliAta.map((c) => (
                  <li key={c.oge} className="flex flex-wrap items-center gap-2 py-2 text-govde">
                    <span className="font-medium">Öğe #{c.oge}</span>
                    <span className="text-gray-700">→ {TUR_ADI[c.tur]}{c.tur === 'boru' ? ` · ${c.malzeme}${c.sistem ? ` · ${c.sistem}` : ''}${c.cift ? ' · ×2' : ''}` : ''}</span>
                    {yazabilir && (
                      <Button variant="ghost" size="icon" className="ml-auto h-12 w-12 md:h-8 md:w-8" aria-label="Atamayı kaldır" onClick={() => atamaSil(c.oge)} disabled={mesgul}>
                        <Trash2 className="h-4 w-4 text-red-600" />
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            </Kart>
          </>
        )}

        {/* ---------------------------------------------------------- 2) Kontrol */}
        {sekme === 'kontrol' && h.hesaplandi && (
          <>
            {seciliZ && (
              <Kart testId="zincir-detay" className="border-gray-900" baslik={`Hat · ${metre(seciliZ.metre)}${seciliZ.cift ? ' (×2)' : ''}`}
                sag={<Button variant="ghost" className="h-10 md:h-8" onClick={() => setSecili(null)}>Kapat</Button>}>
                <dl className="grid grid-cols-[auto,1fr] gap-x-3 gap-y-1 text-govde">
                  <dt className="text-gray-500">Çap</dt>
                  <dd className="font-semibold">{seciliZ.cap || <span className="text-red-700">ÇAP BELİRSİZ</span>}
                    {seciliZ.guven && <span className={`ml-2 rounded px-1.5 py-0.5 text-ikincil font-normal ${GUVEN_RENK[seciliZ.guven] || ''}`}>güven: {seciliZ.guven}</span>}
                  </dd>
                  <dt className="text-gray-500">Kaynak</dt>
                  <dd>
                    {seciliZ.kaynak?.tur === 'etiket' && <>"{seciliZ.kaynak.metin}" yazısı, {metre(seciliZ.kaynak.mesafe_m)} uzakta{seciliZ.kaynak.yontem === 'kilavuz' ? ' (kılavuz çizgisi)' : ''}</>}
                    {seciliZ.kaynak?.tur === 'devralma' && <>bitişik hattan devralındı</>}
                    {seciliZ.kaynak?.tur === 'elle' && <>elle atandı{seciliZ.kaynak.kullanici ? ` (${seciliZ.kaynak.kullanici})` : ''}</>}
                    {!seciliZ.kaynak && '—'}
                  </dd>
                  {seciliZ.yuk != null && (<><dt className="text-gray-500">Yük</dt><dd>{sayi(seciliZ.yuk)} W</dd></>)}
                  <dt className="text-gray-500">Bölüm</dt><dd>{seciliZ.bolum || '—'}{seciliZ.bolum_elle != null ? ' (elle)' : ''}</dd>
                  {seciliZ.etiketler?.length > 1 && (<><dt className="text-gray-500">Etiketler</dt><dd>{seciliZ.etiketler.map((e) => e.metin).join(' · ')}</dd></>)}
                  {seciliZ.haric && (<><dt className="text-gray-500">Durum</dt><dd className="text-gray-700">metraja girmez</dd></>)}
                </dl>
                {yazabilir && (
                  <div className="mt-3 space-y-2">
                    <div className="flex flex-wrap gap-2">
                      <Input value={capGirdi[seciliZ.id] || ''} onChange={(e) => setCapGirdi((g) => ({ ...g, [seciliZ.id]: e.target.value }))}
                        list="cap-onerileri" placeholder='Çap (ör. 1¼", DN50)' className={`${KUCUK_GIRDI} w-40`} aria-label="Yeni çap" data-testid="zincir-cap" />
                      <Button className="h-12 bg-emerald-600 hover:bg-emerald-700 md:h-10" disabled={mesgul} onClick={() => capAta(seciliZ.id)} data-testid="zincir-cap-ata">Çapı değiştir</Button>
                      <select value={duzeltmeMap[seciliZ.id]?.bolum ?? ''} className={SECIM} aria-label="Bölüm" disabled={mesgul}
                        onChange={(e) => zincirDuzelt(seciliZ.id, { bolum: e.target.value === '' ? null : e.target.value })}>
                        <option value="">Bölüm: alana göre</option>
                        {bolumAdlari.map((b) => <option key={b} value={b}>{b}</option>)}
                      </select>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button variant="outline" className="h-12 md:h-10" disabled={mesgul} onClick={() => zincirDuzelt(seciliZ.id, { haric: !seciliZ.haric })} data-testid="zincir-haric">
                        {seciliZ.haric ? 'Metraja geri al' : 'Metrajdan çıkar'}
                      </Button>
                      {duzeltmeMap[seciliZ.id] && (
                        <Button variant="ghost" className="h-12 md:h-10" disabled={mesgul}
                          onClick={() => kaydet({ zincir_duzeltme: (h.zincir_duzeltme || []).filter((z) => z.zincir !== seciliZ.id).map((z) => ({ zincir: z.zincir, cap: z.cap || null, haric: !!z.haric, bolum: z.bolum ?? null })) })}>
                          Elle düzeltmeyi kaldır
                        </Button>
                      )}
                    </div>
                  </div>
                )}
              </Kart>
            )}
            <datalist id="cap-onerileri">{[...new Set([...(h.cap_toplam || []).map((c) => c.cap), ...CAP_ONERI])].map((c) => <option key={c} value={c} />)}</datalist>

            <Kart testId="cap-belirsiz" className={(h.belirsiz || []).length ? 'border-red-300' : ''}
              baslik={`ÇAP BELİRSİZ (${(h.belirsiz || []).length})`}
              sag={!(h.belirsiz || []).length && <span className="flex items-center gap-1 text-govde text-emerald-700"><CheckCircle2 className="h-4 w-4" />Tüm hatların çapı var</span>}>
              {(h.belirsiz || []).length > 0 && (
                <p className="mb-2 text-govde text-gray-700">Etiketi olmayan ve bitişik hattan çap devralamayan hatlar. Bu grup boşalmadan onay verilemez.</p>
              )}
              <ul className="divide-y">
                {belirsiz.map((z) => (
                  <li key={z.id} className="flex flex-wrap items-center gap-2 py-2" data-testid="belirsiz-satir">
                    <button type="button" className="min-w-0 flex-1 text-left text-govde" onClick={() => zinciraGit(z)}>
                      <span className="font-semibold">{metre(z.metre)}</span>
                      <span className="ml-2 text-gray-600">{z.bolum || 'bölümsüz'}</span>
                      <span className="ml-2 text-emerald-700 underline">göster</span>
                    </button>
                    {yazabilir && (
                      <>
                        <Input value={capGirdi[z.id] || ''} onChange={(e) => setCapGirdi((g) => ({ ...g, [z.id]: e.target.value }))} list="cap-onerileri"
                          placeholder="Çap" className={`${KUCUK_GIRDI} w-28`} aria-label="Çap" />
                        <Button className="h-12 bg-emerald-600 hover:bg-emerald-700 md:h-10" disabled={mesgul} onClick={() => capAta(z.id)}>Ata</Button>
                        <Button variant="outline" className="h-12 md:h-10" disabled={mesgul} onClick={() => zincirDuzelt(z.id, { haric: true })} data-testid="belirsiz-haric">Metraja girmez</Button>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            </Kart>

            <Kart testId="bolumler" baslik={`Bölümler (${bolumler.length})`} sag={(
              <>
                {bolumDegisti && <span className="text-ikincil text-amber-700">kaydedilmedi</span>}
                {yazabilir && <Button variant="outline" className="h-12 md:h-9" onClick={() => setMod('bolum')}><SquareDashed className="mr-1 h-4 w-4" />Bölüm çiz</Button>}
                {yazabilir && <Button className="h-12 bg-emerald-600 hover:bg-emerald-700 md:h-9" disabled={!bolumDegisti || mesgul} onClick={bolumleriKaydet} data-testid="bolum-kaydet">Kaydet</Button>}
              </>
            )}>
              {!bolumler.length && <p className="text-govde text-gray-600">Alan çizip "Kazan dairesi", "Bodrum dağıtım" gibi adlar verin; hatlar bulunduğu alana göre bölüme düşer.</p>}
              <datalist id="bolum-onerileri">{(oneriler.bolumler || []).map((b) => <option key={b} value={b} />)}</datalist>
              <ul className="space-y-2">
                {bolumler.map((b) => (
                  <li key={b.id} className="flex items-center gap-2 rounded-lg border-l-4 border-teal-700 bg-gray-50 p-2">
                    <Input value={b.ad} list="bolum-onerileri" maxLength={120} disabled={!yazabilir} className={`${KUCUK_GIRDI} min-w-0 flex-1`} aria-label="Bölüm adı"
                      onChange={(e) => { setBolumler((l) => l.map((x) => (x.id === b.id ? { ...x, ad: e.target.value } : x))); setBolumDegisti(true); }} />
                    <Button variant="ghost" className="h-12 md:h-10" onClick={() => kutuyaGit(b.kutu)} aria-label="Bölümü göster"><Crosshair className="h-4 w-4" /></Button>
                    {yazabilir && (
                      <Button variant="ghost" size="icon" className="h-12 w-12 md:h-10 md:w-10" aria-label="Bölümü sil"
                        onClick={() => { setBolumler((l) => l.filter((x) => x.id !== b.id)); setBolumDegisti(true); }}>
                        <Trash2 className="h-4 w-4 text-red-600" />
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            </Kart>

            {(h.yuk_uyarilari || []).length > 0 && (
              <Kart testId="yuk-uyarilari" className="border-orange-300 bg-orange-50" baslik={`Yük kontrolü: ${h.yuk_uyarilari.length} dallanma tutmuyor`}>
                <ul className="divide-y divide-orange-200">
                  {h.yuk_uyarilari.map((u, i) => (
                    <li key={i} className="flex flex-wrap items-center gap-2 py-2 text-govde text-orange-900">
                      <span className="flex-1">Giren {sayi(u.giren_w)} W · çıkanlar toplamı {sayi(u.cikan_w)} W · fark {sayi(u.fark_w)} W</span>
                      <Button variant="outline" className="h-10 md:h-8" onClick={() => { setVurgu({ nokta: [u.x, u.y] }); kutuyaGit([u.x - 200, u.y - 200, u.x + 200, u.y + 200]); }}>Göster</Button>
                    </li>
                  ))}
                </ul>
              </Kart>
            )}

            <Kart testId="bolum-cap-ozet" baslik="Özet: Bölüm × Çap">
              {!Object.keys(bolumOzet).length && <p className="text-govde text-gray-600">Çapı belli boru hattı yok.</p>}
              <div className="grid gap-3 md:grid-cols-2">
                {Object.entries(bolumOzet).map(([b, kal]) => (
                  <div key={b} className="rounded-lg border">
                    <p className="border-b bg-gray-50 px-3 py-2 font-semibold">{b} <span className="font-normal text-gray-600">· {metre(kal.reduce((t, k) => t + k.proje_miktari, 0))}</span></p>
                    <ul className="divide-y">
                      {kal.map((k) => (
                        <li key={`${k.malzeme}|${k.cap}`} className="flex items-center gap-2 px-3 py-1.5 text-govde">
                          <span className="inline-block h-1.5 w-4 shrink-0 rounded" style={{ background: capRenk[k.cap] }} />
                          <span className="font-medium">{k.cap}</span>
                          <span className="min-w-0 flex-1 truncate text-gray-600">{k.malzeme}</span>
                          <span className="tabular-nums">{metre(k.proje_miktari)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </Kart>
          </>
        )}
        {sekme === 'kontrol' && !h.hesaplandi && <BosDurum metin="Henüz hesaplanmadı. Eşleme sekmesinde kaydedip hesaplayın." simge={Layers} />}

        {/* ---------------------------------------------------------- 3) Kolon & sembol */}
        {sekme === 'kolon' && (
          <>
            <Kart testId="kolonlar" baslik={`Düşey hatlar / kolonlar (${kolonlar.length})`} sag={(
              <>
                {kolonDegisti && <span className="text-ikincil text-amber-700">kaydedilmedi</span>}
                {yazabilir && <Button variant="outline" className="h-12 md:h-9" onClick={() => kolonEkle(null)}><Plus className="mr-1 h-4 w-4" />Kolon ekle</Button>}
                {yazabilir && <Button className="h-12 bg-emerald-600 hover:bg-emerald-700 md:h-9" disabled={!kolonDegisti || mesgul} onClick={kolonlariKaydet} data-testid="kolon-kaydet">Kaydet</Button>}
              </>
            )}>
              <p className="mb-2 text-govde text-gray-600">
                Kolonlar planda nokta görünür, şema ölçeksizdir. Uzunluk = kat arası sayısı × kat yüksekliği{ayar.kat_yuksekligi ? ` (varsayılan ${sayi(ayar.kat_yuksekligi)} m)` : ''} × (gidiş+dönüş ise 2).
              </p>
              {(h.kolon_onerileri || []).length > 0 && (
                <div className="mb-3 rounded-lg bg-blue-50 p-2" data-testid="kolon-onerileri">
                  <p className="text-govde font-semibold text-blue-900">Kolon şemasından okunanlar (öneri — kontrol edin)</p>
                  <ul className="mt-1 space-y-1">
                    {h.kolon_onerileri.map((o) => (
                      <li key={o.no} className="flex flex-wrap items-center gap-2 text-govde">
                        <span className="font-semibold">{o.no}</span>
                        <span className="min-w-0 flex-1 text-blue-900">{o.caplar.join(' → ') || 'çap okunamadı'}</span>
                        {yazabilir && !kolonlar.some((k) => k.no === o.no) && (
                          <Button variant="outline" className="h-10 md:h-8" onClick={() => kolonEkle(o)}>Forma ekle</Button>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <ul className="space-y-3">
                {kolonlar.map((k) => {
                  const bas = parseInt(k.baslangic_kat, 10) || 0;
                  const bit = parseInt(k.bitis_kat, 10) || 0;
                  const n = Math.max(0, Math.min(bit - bas, 200));
                  const hy = say(k.kat_yuksekligi) > 0 ? say(k.kat_yuksekligi) : say(ayar.kat_yuksekligi) || 2.91;
                  return (
                    <li key={k.id} className="rounded-lg border p-3" data-testid="kolon-satir">
                      <div className="flex flex-wrap items-end gap-2">
                        <label className="block w-24"><span className="text-ikincil text-gray-600">Kolon no</span>
                          <Input value={k.no} onChange={(e) => kolonDegis(k.id, { no: e.target.value })} className={KUCUK_GIRDI} disabled={!yazabilir} /></label>
                        <label className="block w-24"><span className="text-ikincil text-gray-600">Başlangıç katı</span>
                          <Input inputMode="numeric" value={k.baslangic_kat} onChange={(e) => kolonDegis(k.id, { baslangic_kat: e.target.value })} className={KUCUK_GIRDI} disabled={!yazabilir} /></label>
                        <label className="block w-24"><span className="text-ikincil text-gray-600">Bitiş katı</span>
                          <Input inputMode="numeric" value={k.bitis_kat} onChange={(e) => kolonDegis(k.id, { bitis_kat: e.target.value })} className={KUCUK_GIRDI} disabled={!yazabilir} /></label>
                        <label className="block w-28"><span className="text-ikincil text-gray-600">Kat yüksekliği</span>
                          <Input inputMode="decimal" value={k.kat_yuksekligi ?? ''} placeholder={sayi(say(ayar.kat_yuksekligi) || 2.91)}
                            onChange={(e) => kolonDegis(k.id, { kat_yuksekligi: e.target.value })} className={KUCUK_GIRDI} disabled={!yazabilir} /></label>
                        <label className="flex min-h-dokunma items-center gap-2 text-govde md:min-h-0">
                          <input type="checkbox" className="h-5 w-5" checked={!!k.cift} disabled={!yazabilir} onChange={(e) => kolonDegis(k.id, { cift: e.target.checked })} />×2
                        </label>
                        {yazabilir && (
                          <Button variant="ghost" size="icon" className="ml-auto h-12 w-12 md:h-10 md:w-10" aria-label="Kolonu sil"
                            onClick={() => { setKolonlar((l) => l.filter((x) => x.id !== k.id)); setKolonDegisti(true); }}>
                            <Trash2 className="h-4 w-4 text-red-600" />
                          </Button>
                        )}
                      </div>
                      <Input value={k.malzeme || ''} onChange={(e) => kolonDegis(k.id, { malzeme: e.target.value })} list="malzemeler-k" placeholder="Malzeme"
                        className={`${KUCUK_GIRDI} mt-2`} disabled={!yazabilir} aria-label="Kolon malzemesi" />
                      <datalist id="malzemeler-k">{malzemeler.map((m) => <option key={m} value={m} />)}</datalist>
                      {n > 0 && (
                        <div className="mt-2">
                          <p className="text-ikincil text-gray-600">Her kat arası için çap{k.oneriden ? ' (şemadan önerildi — onaylayın)' : ''}</p>
                          <div className="mt-1 grid grid-cols-2 gap-2 sm:grid-cols-4 md:grid-cols-6">
                            {Array.from({ length: n }, (_, j) => (
                              <label key={j} className="block"><span className="text-ikincil text-gray-500">{bas + j}→{bas + j + 1}</span>
                                <Input value={(k.caplar || [])[j] || ''} list="cap-onerileri-k" placeholder="Çap" className={KUCUK_GIRDI} disabled={!yazabilir}
                                  onChange={(e) => { const c = [...(k.caplar || [])]; while (c.length < n) c.push(''); c[j] = e.target.value; kolonDegis(k.id, { caplar: c }); }} />
                              </label>
                            ))}
                          </div>
                        </div>
                      )}
                      <p className="mt-2 text-govde text-gray-700">
                        {n} kat arası × {sayi(hy)} m{k.cift ? ' × 2' : ''} = <strong>{metre(n * hy * (k.cift ? 2 : 1))}</strong>
                      </p>
                    </li>
                  );
                })}
              </ul>
              <datalist id="cap-onerileri-k">{CAP_ONERI.map((c) => <option key={c} value={c} />)}</datalist>
            </Kart>

            <Kart testId="semboller" baslik={`Sembolik cihazlar (${semboller.length})`} sag={(
              <>
                {sembolDegisti && <span className="text-ikincil text-amber-700">kaydedilmedi</span>}
                {yazabilir && <Button className="h-12 bg-emerald-600 hover:bg-emerald-700 md:h-9" disabled={!sembolDegisti || mesgul} onClick={sembolleriKaydet} data-testid="sembol-kaydet">Kaydet</Button>}
              </>
            )}>
              <p className="mb-2 text-govde text-gray-600">
                Kollektör, denge kabı, eşanjör gibi cihazlar planda sembol olarak çizilir; borudan sayılmaz. İşaretlenen cihaz miktarsız ("ölçülemez") kalem olur, imalat ölçüsünü sonra girin.
              </p>
              <ul className="space-y-2">
                {semboller.map((s) => (
                  <li key={s.id} className="flex flex-wrap items-center gap-2 rounded-lg border-l-4 border-purple-600 bg-gray-50 p-2">
                    <select value={s.tur} className={SECIM} disabled={!yazabilir} aria-label="Cihaz türü"
                      onChange={(e) => { setSemboller((l) => l.map((x) => (x.id === s.id ? { ...x, tur: e.target.value } : x))); setSembolDegisti(true); }}>
                      {Object.entries(h.sembol_turleri || {}).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </select>
                    <Input value={s.ad || ''} placeholder="Kalem adı (boşsa tür adı)" maxLength={200} disabled={!yazabilir} className={`${KUCUK_GIRDI} min-w-0 flex-1`}
                      onChange={(e) => { setSemboller((l) => l.map((x) => (x.id === s.id ? { ...x, ad: e.target.value } : x))); setSembolDegisti(true); }} aria-label="Kalem adı" />
                    {yazabilir && (
                      <Button variant="ghost" size="icon" className="h-12 w-12 md:h-10 md:w-10" aria-label="İşareti kaldır"
                        onClick={() => { setSemboller((l) => l.filter((x) => x.id !== s.id)); setSembolDegisti(true); }}>
                        <Trash2 className="h-4 w-4 text-red-600" />
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
              {(h.sembol_adaylari || []).length > 0 && (
                <>
                  <p className="mb-1 mt-3 text-govde font-semibold text-gray-800">Sembol adayları (kapalı şekiller ve cihaz katmanları)</p>
                  <ul className="divide-y rounded-lg border">
                    {h.sembol_adaylari.slice(0, 60).map((a) => {
                      const isaretli = semboller.some((s) => s.aday_id === a.id);
                      return (
                        <li key={a.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-govde" data-testid="sembol-aday">
                          <span className="min-w-0 flex-1 break-words">{a.katman} <span className="text-gray-500">· planda {sayi(a.en_m)} × {sayi(a.boy_m)} m</span></span>
                          <Button variant="ghost" className="h-10 md:h-8" onClick={() => { setVurgu({ kutu: a.kutu }); kutuyaGit(a.kutu); }}>Göster</Button>
                          {yazabilir && !isaretli && (
                            <Button variant="outline" className="h-10 md:h-8" onClick={() => {
                              setSemboller((l) => [...l, { id: yeniId(), aday_id: a.id, tur: a.tur_onerisi || 'diger', ad: '', bolum: null }]);
                              setSembolDegisti(true);
                            }}>{h.sembol_turleri?.[a.tur_onerisi] || 'Cihaz'} olarak işaretle</Button>
                          )}
                          {isaretli && <Badge className="bg-purple-600">işaretli</Badge>}
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
            </Kart>

            <Kart testId="ayarlar" baslik="Ayarlar" sag={yazabilir && <Button variant="outline" className="h-12 md:h-9" disabled={mesgul} onClick={ayarKaydet}>Kaydet ve hesapla</Button>}>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
                {[['uc_tol_cm', 'Uç toleransı (cm)'], ['bosluk_cm', 'Çapraz geçiş boşluğu (cm)'], ['etiket_mesafe_cm', 'Etiket en uzak (cm)'],
                  ['kat_yuksekligi', 'Kat yüksekliği (m)'], ['yuk_tol_yuzde', 'Yük toleransı (%)']].map(([k, ad]) => (
                    <label key={k} className="block"><span className="text-ikincil text-gray-600">{ad}</span>
                      <Input inputMode="decimal" value={ayar[k] ?? ''} disabled={!yazabilir} className={KUCUK_GIRDI}
                        onChange={(e) => setAyar((a) => ({ ...a, [k]: e.target.value }))} /></label>
                ))}
              </div>
            </Kart>
          </>
        )}

        {/* ---------------------------------------------------------- 4) Onay */}
        {sekme === 'onay' && (
          <>
            <Kart testId="onay" baslik={`Listeye yazılacak kalemler (${tumKalemler.length})`}>
              {engel && (
                <p className="mb-2 flex gap-2 rounded-md bg-amber-50 p-2 text-govde text-amber-900" data-testid="onay-engel">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{engel}
                </p>
              )}
              <ul className="divide-y rounded-lg border">
                {tumKalemler.map((k, i) => (
                  <li key={i} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-govde" data-testid="onay-kalem">
                    <span className="min-w-0 flex-1">
                      <span className="font-medium">{k.malzeme}</span>{k.cap ? <span className="ml-1 font-semibold">{k.cap}</span> : null}
                      <span className="block text-ikincil text-gray-500">{k.bolum || 'Bölümsüz'}{k.tur === 'kolon' ? ' · kolon formu' : ''}{k.tur === 'sembol' ? ' · imalat ölçüsü girilmeli' : ''}</span>
                    </span>
                    <span className={`rounded px-1.5 py-0.5 text-ikincil ${GUVEN_RENK[k.guven] || ''}`}>{k.guven}</span>
                    <span className="w-24 text-right tabular-nums font-semibold">{k.proje_miktari == null ? '—' : `${sayi(k.proje_miktari)} ${k.birim}`}</span>
                  </li>
                ))}
              </ul>
              {h.aktarim?.metraj && (
                <p className="mt-2 text-ikincil text-gray-600">
                  Son aktarım: {tarihSaat(h.aktarim.metraj.tarih)} · {h.aktarim.metraj.kullanici_adi} · {h.aktarim.metraj.eklenen} eklendi, {h.aktarim.metraj.guncellenen} güncellendi
                </p>
              )}
              {yazabilir && (
                <OnlineOnlyButton className="mt-3 h-12 w-full bg-emerald-600 hover:bg-emerald-700 md:h-10 md:w-auto" disabled={!!engel || aktariliyor || mesgul || !tumKalemler.length}
                  onClick={() => aktar(false)} data-testid="onayla-aktar">
                  {aktariliyor ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CheckCircle2 className="mr-2 h-4 w-4" />}Onayla ve metraja aktar
                </OnlineOnlyButton>
              )}
              <p className="mt-2 text-ikincil text-gray-500">
                Yeniden aktarımda düzeltmeleriniz silinmez: aynı bölüm/malzeme/çaptaki kalemin yalnızca proje miktarı güncellenir; %5'ten fazla değişen düzeltilmiş kalemlerde uyarı çıkar.
              </p>
            </Kart>

            <Kart testId="fittings" baslik={`Fittings tahmini (${(h.fittings || []).length})`}>
              <p className="mb-2 text-govde text-gray-600">Hat topolojisinden tahmin: dirsek (yön değişimi), te (T noktası), redüksiyon (aynı hatta çap değişimi). Güven: orta.</p>
              <ul className="divide-y rounded-lg border">
                {(h.fittings || []).map((f, i) => (
                  <li key={i} className="flex items-center gap-2 px-3 py-2 text-govde">
                    <span className="min-w-0 flex-1">{f.tur} <strong>{f.cap}</strong> <span className="text-gray-500">{f.bolum ? `· ${f.bolum}` : ''}</span></span>
                    <span className="tabular-nums font-semibold">{sayi(f.adet)} adet</span>
                  </li>
                ))}
              </ul>
              {yazabilir && (
                <OnlineOnlyButton variant="outline" className="mt-3 h-12 w-full md:h-10 md:w-auto" disabled={!!engel || aktariliyor || !(h.fittings || []).length}
                  onClick={() => aktar(true)} data-testid="fittings-aktar">Fittings tahminini aktar</OnlineOnlyButton>
              )}
            </Kart>
          </>
        )}
      </div>
    </Layout>
  );
}
