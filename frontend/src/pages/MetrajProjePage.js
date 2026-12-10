/**
 * Metraj listesi — "Projeden hesapla" (/metraj/:listeId/proje), okuma adımı.
 *
 * DXF (ya da sunucuda dwg2dxf varsa DWG) yüklenir; okuma sunucuda ARKA PLANDA (ayrı süreçte) yapılır, burada
 * yalnızca ilerleme sorgulanır — büyük dosyada arayüz kilitlenmez. Okuma bitince:
 *   - birim doğrulama: çizimden bir ölçü gösterilir, "Bu ölçü sahada kaç metre?" → birim katsayısı (listeye yazılır)
 *   - katman listesi: öğe sayısı, toplam uzunluk (m), yazı örnekleri, "boru olabilir" önerisi
 *   - önizleme: katmanlar aç/kapa, yakınlaştırma/kaydırma (telefonda iki parmak), plan / şema alanı işaretleme
 *   - proje revizyonları: her yükleme yeni revizyon; eskiler silinmez
 * Çap atama ve metraj üretimi bir sonraki adımdadır; bu ekran metraj üretmez.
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
  AlertTriangle, Calculator, CheckCircle2, ChevronDown, ChevronLeft, DraftingCompass, Eye, EyeOff, FileUp, Hand, History,
  Loader2, Ruler, SquareDashed, Trash2,
} from 'lucide-react';
import { hataMetni, sayi, tarihSaat, yeniId } from '@/components/metraj/metrajOrtak';

const RENKLER = ['#dc2626', '#2563eb', '#16a34a', '#9333ea', '#ea580c', '#0891b2', '#c026d3', '#65a30d', '#b45309',
  '#0d9488', '#e11d48', '#4f46e5'];
const SECIM = 'h-12 md:h-10 rounded-md border border-input bg-background px-2 text-base md:text-sm';
const BITMIS = ['hazir', 'hata'];

const metre = (v) => (v === null || v === undefined ? '—' : `${sayi(Math.round(v * 100) / 100)} m`);
const BIRIM_ADI = [[1, 'm'], [0.1, 'dm'], [0.01, 'cm'], [0.001, 'mm']];
const katsayiMetni = (k) => {
  if (!k) return '—';
  const ad = BIRIM_ADI.find(([v]) => Math.abs(k / v - 1) < 1e-6);
  return ad ? `1 birim = 1 ${ad[1]}` : `1 birim = ${k.toLocaleString('tr-TR', { maximumSignificantDigits: 6 })} m`;
};
const mb = (b) => `${sayi(Math.round((b / 1048576) * 10) / 10)} MB`;

function DurumRozeti({ d }) {
  if (d.durum === 'hazir') return <Badge variant="outline" className="border-emerald-300 bg-emerald-50 text-emerald-800">Hazır</Badge>;
  if (d.durum === 'hata') return <Badge variant="outline" className="border-red-300 bg-red-50 text-red-700">Hata</Badge>;
  return <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-800">%{d.ilerleme || 0} {d.asama || ''}</Badge>;
}

function Ilerleme({ yuzde, etiket }) {
  return (
    <div aria-live="polite">
      <div className="flex justify-between text-govde text-gray-700"><span>{etiket}</span><span>%{Math.round(yuzde)}</span></div>
      <div className="mt-1 h-3 w-full overflow-hidden rounded-full bg-gray-200" role="progressbar" aria-valuenow={Math.round(yuzde)} aria-valuemin={0} aria-valuemax={100}>
        <div className="h-full rounded-full bg-emerald-600 transition-all" style={{ width: `${yuzde}%` }} />
      </div>
    </div>
  );
}

export default function MetrajProjePage() {
  const { listeId } = useParams();
  const kullanici = aktifKullanici();
  const yazabilir = izinVar(kullanici, 'metraj_create');
  const kanvas = useRef(null);
  const dosyaRef = useRef(null);

  const [liste, setListe] = useState(null);
  const [rev, setRev] = useState(null);           // {aktif_id, revizyonlar, destek}
  const [seciliId, setSeciliId] = useState(null);
  const [okuma, setOkuma] = useState(null);
  const [onizleme, setOnizleme] = useState(null);
  const [yukleme, setYukleme] = useState(null);   // yükleme yüzdesi
  const [hata, setHata] = useState(null);
  const [gizli, setGizli] = useState(() => new Set());
  const [sadeceBoru, setSadeceBoru] = useState(false);
  const [mod, setMod] = useState('kaydir');
  const [alanlar, setAlanlar] = useState([]);
  const [alanDegisti, setAlanDegisti] = useState(false);
  const [kaydediliyor, setKaydediliyor] = useState(false);
  const [olcu, setOlcu] = useState(null);          // {x1,y1,x2,y2,uzunluk, kaynak}
  const [olcuNoktalari, setOlcuNoktalari] = useState([]);
  const [sahaMetre, setSahaMetre] = useState('');
  const [birimAcik, setBirimAcik] = useState(false);
  const [revAcik, setRevAcik] = useState(false);

  const revizyonlariGetir = useCallback(async () => {
    const r = await api.get(`/metraj/listeler/${listeId}/proje-dosyalari`);
    setRev(r.data);
    return r.data;
  }, [listeId]);

  useEffect(() => {
    (async () => {
      try {
        const [l, r] = await Promise.all([api.get(`/metraj/listeler/${listeId}`), revizyonlariGetir()]);
        setListe(l.data.liste);
        setSeciliId(r.aktif_id || r.revizyonlar[0]?.id || null);
      } catch (e) {
        setHata(hataMetni(e, 'Liste yüklenemedi'));
      }
    })();
  }, [listeId, revizyonlariGetir]);

  // Seçili okuma: bitene dek ilerleme sorgula
  useEffect(() => {
    if (!seciliId) { setOkuma(null); return undefined; }
    let iptal = false;
    let zaman = null;
    const getir = async () => {
      try {
        const r = await api.get(`/metraj/proje-okumalari/${seciliId}`);
        if (iptal) return;
        setOkuma(r.data);
        if (!BITMIS.includes(r.data.durum)) zaman = setTimeout(getir, 1500);
        else revizyonlariGetir().catch(() => {});
      } catch {
        if (!iptal) zaman = setTimeout(getir, 4000);
      }
    };
    setOnizleme(null);
    getir();
    return () => { iptal = true; clearTimeout(zaman); };
  }, [seciliId, revizyonlariGetir]);

  const hazir = okuma?.durum === 'hazir';
  const okumaId = okuma?.id;
  useEffect(() => {
    if (!hazir || !okumaId) return;
    setGizli(new Set());
    setAlanlar(okuma.alanlar || []);
    setAlanDegisti(false);
    setOlcu(okuma.ozet?.olcu_onerisi ? { ...okuma.ozet.olcu_onerisi, kaynak: 'oneri' } : null);
    setOlcuNoktalari([]);
    setBirimAcik(!okuma.birim_katsayisi || okuma.birim_dogrulama?.kaynak !== 'kullanici');
    api.get(`/metraj/proje-okumalari/${okumaId}/onizleme`)
      .then((r) => setOnizleme(r.data))
      .catch((e) => toast.error(hataMetni(e, 'Önizleme yüklenemedi')));
  }, [hazir, okumaId]); // eslint-disable-line

  const katsayi = okuma?.birim_katsayisi || okuma?.tahmini_katsayi || 0.01;
  const birimDogrulandi = !!okuma?.birim_katsayisi;

  const katmanlar = useMemo(() => {
    const k = (okuma?.ozet?.katmanlar || []).map((x, i) => ({ ...x, i }));
    return k.sort((a, b) => (b.boru_olabilir - a.boru_olabilir) || (b.uzunluk - a.uzunluk));
  }, [okuma]);
  const renkler = useMemo(() => {
    let n = 0;
    return (okuma?.ozet?.katmanlar || []).map((k) => {
      if (k.boru_olabilir) { n += 1; return RENKLER[(n - 1) % RENKLER.length]; }
      return '#94a3b8';
    });
  }, [okuma]);

  // ------------------------------------------------------------ yükleme
  const dosyaSec = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    const dwg = f.name.toLowerCase().endsWith('.dwg');
    if (dwg && !rev?.destek?.dwg) {
      toast.error(rev?.destek?.dwg_mesaji || "Bu dosyayı AutoCAD'de 'Farklı kaydet > DXF' ile kaydedip yükleyin.");
      return;
    }
    if (!dwg && !f.name.toLowerCase().endsWith('.dxf')) {
      toast.error('Yalnızca DXF ya da DWG dosyası yüklenebilir');
      return;
    }
    const fd = new FormData();
    fd.append('dosya', f);
    setYukleme(0);
    try {
      const r = await api.post(`/metraj/listeler/${listeId}/proje-dosyalari`, fd, {
        timeout: 0,
        onUploadProgress: (p) => p.total && setYukleme((p.loaded * 100) / p.total),
      });
      toast.success(`Rev.${r.data.revizyon_no} yüklendi; okuma arka planda sürüyor`);
      await revizyonlariGetir();
      setSeciliId(r.data.id);
    } catch (err) {
      toast.error(hataMetni(err, 'Dosya yüklenemedi'));
    } finally {
      setYukleme(null);
    }
  };

  // ------------------------------------------------------------ birim
  const birimKaydet = async () => {
    const m = Number(String(sahaMetre).replace(',', '.'));
    if (!olcu || !(m > 0)) { toast.error('Sahadaki uzunluğu metre olarak yazın'); return; }
    try {
      const r = await api.put(`/metraj/proje-okumalari/${okuma.id}/birim`, {
        olcu_birim: olcu.uzunluk, saha_metre: m, cizgi: [olcu.x1, olcu.y1, olcu.x2, olcu.y2],
      });
      setOkuma(r.data);
      setBirimAcik(false);
      toast.success('Birim katsayısı kaydedildi');
    } catch (e) {
      toast.error(hataMetni(e, 'Kaydedilemedi'));
    }
  };

  const olcuyeGit = (o) => {
    if (!o || !kanvas.current) return;
    const L = Math.max(o.uzunluk, 1);
    kanvas.current.merkezle((o.x1 + o.x2) / 2, (o.y1 + o.y2) / 2, 0);
    const s = kanvas.current.olcek();
    const hedef = 160 / L;
    kanvas.current.yakinlas(hedef / s);
  };

  const noktaEkle = (x, y) => {
    setOlcuNoktalari((n) => {
      const yeni = n.length >= 2 ? [[x, y]] : [...n, [x, y]];
      if (yeni.length === 2) {
        const [[x1, y1], [x2, y2]] = yeni;
        const L = Math.hypot(x2 - x1, y2 - y1);
        if (L > 0) {
          setOlcu({ x1, y1, x2, y2, uzunluk: Math.round(L * 10000) / 10000, kaynak: 'kullanici' });
          setSahaMetre('');
          setMod('kaydir');
          return [];
        }
      }
      return yeni;
    });
  };

  // ------------------------------------------------------------ alanlar
  const alanEkle = (tur, kutu) => {
    if (kutu[2] - kutu[0] <= 0 || kutu[3] - kutu[1] <= 0) return;
    setAlanlar((a) => [...a, { id: yeniId(), tur, kutu, ad: `${tur === 'plan' ? 'Plan' : 'Şema'} ${a.filter((x) => x.tur === tur).length + 1}` }]);
    setAlanDegisti(true);
  };
  const alanGuncelle = (id, d) => { setAlanlar((a) => a.map((x) => (x.id === id ? { ...x, ...d } : x))); setAlanDegisti(true); };
  const alanSil = (id) => { setAlanlar((a) => a.filter((x) => x.id !== id)); setAlanDegisti(true); };
  const alanlariKaydet = async () => {
    setKaydediliyor(true);
    try {
      const r = await api.put(`/metraj/proje-okumalari/${okuma.id}/alanlar`, { alanlar });
      setOkuma(r.data);
      setAlanlar(r.data.alanlar || []);
      setAlanDegisti(false);
      toast.success('Alanlar kaydedildi');
    } catch (e) {
      toast.error(hataMetni(e, 'Alanlar kaydedilemedi'));
    } finally {
      setKaydediliyor(false);
    }
  };

  const aktifYap = async (id) => {
    try {
      await api.put(`/metraj/listeler/${listeId}/proje-dosyalari/aktif`, { okuma_id: id });
      await revizyonlariGetir();
      toast.success('Liste bu revizyonu kullanacak');
    } catch (e) {
      toast.error(hataMetni(e, 'Seçilemedi'));
    }
  };

  const katmanDegistir = (i) => setGizli((g) => {
    const y = new Set(g);
    if (y.has(i)) y.delete(i); else y.add(i);
    return y;
  });
  const hepsiniGoster = (goster) => setGizli(goster ? new Set()
    : new Set((okuma?.ozet?.katmanlar || []).map((_, i) => i)));
  const yalnizBoruGoster = () => setGizli(new Set((okuma?.ozet?.katmanlar || []).map((k, i) => (k.boru_olabilir ? -1 : i)).filter((i) => i >= 0)));

  if (hata) return <Layout><BosDurum metin={hata} simge={AlertTriangle} /></Layout>;
  if (!liste || !rev) {
    return <Layout><div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-emerald-600" /></div></Layout>;
  }

  const gorunenKatmanlar = sadeceBoru ? katmanlar.filter((k) => k.boru_olabilir) : katmanlar;
  const aktifId = rev.aktif_id;
  const ozet = okuma?.ozet;
  const alanOzeti = okuma?.alan_ozeti;
  const kayitliAlanVar = (okuma?.alanlar || []).some((a) => a.tur === 'plan');
  const L = olcu?.uzunluk || 0;
  const hizli = L ? [['cm', L / 100], ['mm', L / 1000], ['m', L]] : [];

  return (
    <Layout>
      <div className="space-y-4 pb-4" data-testid="metraj-proje">
        <Link to={`/metraj/${listeId}`} className="inline-flex min-h-dokunma items-center text-govde text-emerald-700 md:min-h-0">
          <ChevronLeft className="h-4 w-4" />{liste.baslik}
        </Link>

        <div className="rounded-xl border bg-white p-4 shadow-sm">
          <div className="flex flex-wrap items-start gap-3">
            <div className="min-w-0 flex-1">
              <h1 className="flex items-center gap-2 text-lg font-bold text-gray-900 md:text-2xl">
                <DraftingCompass className="h-5 w-5 text-emerald-700" />Projeden hesapla
              </h1>
              <p className="text-govde text-gray-600">
                {liste.proje_adi || 'Projesiz'}{liste.blok_tipi ? ` · ${liste.blok_tipi} Blok` : ''} · {liste.sistem}
              </p>
              <p className="mt-1 text-ikincil text-gray-500">
                Önce dosyayı okuyup birimi doğrulayın; ardından "Metraj üret" ile katmanları eşleyip çapları kontrol edin.
              </p>
            </div>
            {yazabilir && (
              <>
                <input ref={dosyaRef} type="file" accept=".dxf,.dwg" className="hidden" onChange={dosyaSec} data-testid="proje-dosya" />
                <OnlineOnlyButton onClick={() => dosyaRef.current?.click()} disabled={yukleme !== null}
                  className="h-12 w-full bg-emerald-600 hover:bg-emerald-700 md:h-10 md:w-auto" data-testid="proje-yukle">
                  <FileUp className="mr-2 h-4 w-4" />{rev.revizyonlar.length ? 'Yeni revizyon yükle' : 'DXF / DWG yükle'}
                </OnlineOnlyButton>
              </>
            )}
          </div>
          {!rev.destek?.dwg && (
            <p className="mt-2 text-ikincil text-gray-500">
              DWG: bu sunucuda çevirici yok — dosyayı AutoCAD'de 'Farklı kaydet &gt; DXF' ile kaydedip yükleyin.
              En büyük dosya {rev.destek?.max_mb} MB.
            </p>
          )}
          {yukleme !== null && <div className="mt-3"><Ilerleme yuzde={yukleme} etiket="Dosya gönderiliyor" /></div>}
        </div>

        {/* Revizyonlar */}
        {rev.revizyonlar.length > 0 && (
          <div className="rounded-xl border bg-white shadow-sm">
            <button type="button" onClick={() => setRevAcik((a) => !a)} aria-expanded={revAcik}
              className="flex min-h-dokunma w-full items-center gap-2 px-4 py-3 text-left font-semibold text-gray-800">
              <History className="h-4 w-4 shrink-0" /><span className="whitespace-nowrap">Proje revizyonları ({rev.revizyonlar.length})</span>
              <span className="ml-auto min-w-0 truncate text-govde font-normal text-gray-600">
                {okuma ? `Rev.${okuma.revizyon_no} · ${okuma.dosya_adi}` : ''}
              </span>
              <ChevronDown className={`h-4 w-4 shrink-0 transition-transform ${revAcik ? 'rotate-180' : ''}`} />
            </button>
            {revAcik && (
              <ul className="divide-y border-t" data-testid="proje-revizyonlar">
                {rev.revizyonlar.map((r) => (
                  <li key={r.id} className={`flex flex-wrap items-center gap-2 px-4 py-3 ${r.id === seciliId ? 'bg-emerald-50/60' : ''}`}>
                    <button type="button" onClick={() => setSeciliId(r.id)} className="min-w-0 flex-1 text-left">
                      <span className="font-semibold">Rev.{r.revizyon_no}</span>
                      <span className="ml-2 break-all text-gray-700">{r.dosya_adi}</span>
                      <span className="block text-ikincil text-gray-500">{tarihSaat(r.tarih)} · {r.yukleyen_adi} · {mb(r.boyut)}</span>
                    </button>
                    <DurumRozeti d={r} />
                    {r.id === aktifId ? (
                      <Badge className="bg-emerald-600">Listede kullanılan</Badge>
                    ) : (yazabilir && r.durum === 'hazir' && (
                      <Button variant="outline" size="sm" className="h-10 md:h-8" onClick={() => aktifYap(r.id)}>Bunu kullan</Button>
                    ))}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {!rev.revizyonlar.length && (
          <BosDurum metin="Henüz proje dosyası yüklenmedi." simge={DraftingCompass} />
        )}

        {okuma && !BITMIS.includes(okuma.durum) && (
          <div className="rounded-xl border bg-white p-4 shadow-sm" data-testid="okuma-ilerleme">
            <Ilerleme yuzde={okuma.ilerleme || 0} etiket={`Rev.${okuma.revizyon_no} · ${okuma.asama || 'Kuyrukta'}`} />
            <p className="mt-2 text-ikincil text-gray-500">
              Dosya sunucuda işleniyor ({mb(okuma.boyut)}). Bu sayfadan ayrılabilirsiniz; işlem sürer.
            </p>
          </div>
        )}

        {okuma?.durum === 'hata' && (
          <div className="flex gap-2 rounded-xl border border-red-300 bg-red-50 p-4 text-red-800" role="alert" data-testid="okuma-hata">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
            <div>
              <p className="font-semibold">Rev.{okuma.revizyon_no} okunamadı</p>
              <p className="text-govde">{okuma.hata}</p>
            </div>
          </div>
        )}

        {hazir && ozet && (
          <>
            {/* Uyarılar */}
            {(ozet.belirsiz_yazi > 0 || Object.keys(ozet.okunamayan || {}).length > 0) && (
              <div className="rounded-xl border border-orange-300 bg-orange-50 p-4 text-orange-900" data-testid="okuma-uyari">
                {ozet.belirsiz_yazi > 0 && (
                  <>
                    <p className="flex items-center gap-1 font-semibold"><AlertTriangle className="h-4 w-4" />{ozet.belirsiz_yazi} yazıda bozuk karakter düzeltildi (belirsiz)</p>
                    <ul className="mt-1 space-y-0.5 text-govde">
                      {ozet.belirsiz_ornekler.slice(0, 5).map((b, i) => (
                        <li key={i}><code>{b.ham}</code> → <strong>{b.metin}</strong> <span className="text-orange-700">({b.katman})</span></li>
                      ))}
                    </ul>
                    <p className="mt-1 text-ikincil">Önizlemede turuncu çerçeveli; çap atamada kontrol edin.</p>
                  </>
                )}
                {Object.keys(ozet.okunamayan || {}).length > 0 && (
                  <p className="mt-1 text-govde">Okunamayan öğeler: {Object.entries(ozet.okunamayan).map(([k, v]) => `${k} ×${v}`).join(', ')}</p>
                )}
              </div>
            )}

            {/* M4: metraj üretimi */}
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 p-4" data-testid="metraj-uret-kart">
              <Calculator className="h-5 w-5 text-emerald-700" />
              <p className="min-w-0 flex-1 text-govde text-emerald-900">
                <strong>Metraj üret:</strong> katman eşleme, hat zincirleri, çap atama, kontrol ve onay.
                {!birimDogrulandi && ' Önce aşağıdan birimi doğrulayın.'}
              </p>
              <Button asChild className="h-12 w-full bg-emerald-600 hover:bg-emerald-700 md:h-10 md:w-auto" data-testid="metraj-uret">
                <Link to={`/metraj/${listeId}/proje/hesap/${okuma.id}`}><Calculator className="mr-2 h-4 w-4" />Metraj üret</Link>
              </Button>
            </div>

            {/* Birim doğrulama */}
            <div className={`rounded-xl border p-4 shadow-sm ${birimDogrulandi && !birimAcik ? 'bg-white' : 'border-amber-300 bg-amber-50'}`} data-testid="birim-kart">
              <div className="flex flex-wrap items-center gap-2">
                <Ruler className="h-5 w-5 text-amber-700" />
                <p className="flex-1 font-semibold text-gray-900">Çizim birimi</p>
                {birimDogrulandi ? (
                  <span className="flex items-center gap-1 text-govde text-emerald-800">
                    <CheckCircle2 className="h-4 w-4" />{katsayiMetni(okuma.birim_katsayisi)}
                    {okuma.birim_dogrulama?.kaynak === 'onceki_revizyon' ? ' (önceki revizyondan)' : ''}
                  </span>
                ) : (
                  <span className="text-govde text-amber-800">Doğrulanmadı — uzunluklar tahmini ({katsayiMetni(okuma.tahmini_katsayi)})</span>
                )}
                {!birimAcik && yazabilir && (
                  <Button variant="outline" size="sm" className="h-10 md:h-8" onClick={() => setBirimAcik(true)}>Yeniden doğrula</Button>
                )}
              </div>
              {birimAcik && yazabilir && (
                <div className="mt-3 space-y-3">
                  <p className="text-govde text-gray-700">
                    Antetteki 1/50 baskı ölçeğidir, çizim birimini göstermez. Çizimde <span className="font-semibold text-red-700">kırmızı</span> gösterilen
                    ölçüyü sahadaki karşılığıyla doğrulayın.
                  </p>
                  {olcu ? (
                    <p className="text-govde" data-testid="birim-olcu">
                      {olcu.kaynak === 'kullanici' ? 'Sizin ölçtüğünüz çizgi' : `Önerilen çizgi (${olcu.katman})`}: <strong>{sayi(olcu.uzunluk)}</strong> çizim birimi
                      <button type="button" className="ml-2 text-emerald-700 underline" onClick={() => olcuyeGit(olcu)}>çizimde göster</button>
                    </p>
                  ) : (
                    <p className="text-govde text-gray-700">Önerilecek bir çizgi bulunamadı; çizimde iki nokta seçerek ölçün.</p>
                  )}
                  <div className="flex flex-wrap items-end gap-2">
                    <label className="block">
                      <span className="text-govde font-medium text-gray-800">Bu ölçü sahada kaç metre?</span>
                      <Input inputMode="decimal" value={sahaMetre} onChange={(e) => setSahaMetre(e.target.value)} placeholder="ör. 4,5"
                        className="mt-1 h-12 w-40 text-base md:h-10" data-testid="birim-metre" disabled={!olcu} />
                    </label>
                    <Button className="h-12 bg-emerald-600 hover:bg-emerald-700 md:h-10" onClick={birimKaydet} disabled={!olcu} data-testid="birim-kaydet">Kaydet</Button>
                    <Button variant="outline" className="h-12 md:h-10" onClick={() => { setMod('olcu'); setOlcuNoktalari([]); }}>
                      <Ruler className="mr-1 h-4 w-4" />Kendim ölçeyim
                    </Button>
                  </div>
                  {hizli.length > 0 && (
                    <div className="flex flex-wrap gap-2 text-govde">
                      <span className="self-center text-gray-600">Hızlı seç:</span>
                      {hizli.map(([b, m]) => (
                        <button key={b} type="button" onClick={() => setSahaMetre(String(Math.round(m * 1000) / 1000).replace('.', ','))}
                          className="min-h-dokunma rounded-full border bg-white px-3 md:min-h-0 md:py-1">
                          {sayi(Math.round(m * 1000) / 1000)} m <span className="text-gray-500">(çizim {b})</span>
                        </button>
                      ))}
                    </div>
                  )}
                  {mod === 'olcu' && (
                    <p className="rounded-md bg-red-50 p-2 text-govde text-red-800">Çizimde ölçülecek uzunluğun iki ucuna dokunun ({olcuNoktalari.length}/2).</p>
                  )}
                </div>
              )}
            </div>

            {/* Önizleme */}
            <div className="rounded-xl border bg-white p-3 shadow-sm md:p-4" data-testid="proje-onizleme">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <p className="mr-auto font-semibold text-gray-900">Çizim önizlemesi</p>
                <div className="flex w-full gap-1 rounded-lg bg-gray-100 p-1 md:w-auto" role="group" aria-label="Önizleme modu">
                  {[['kaydir', Hand, 'Kaydır'], ['plan', SquareDashed, 'Plan alanı'], ['sema', SquareDashed, 'Şema alanı']].map(([m, Simge, ad]) => (
                    <button key={m} type="button" onClick={() => setMod(m)} aria-pressed={mod === m} disabled={!yazabilir && m !== 'kaydir'}
                      data-testid={`mod-${m}`}
                      className={`flex min-h-dokunma flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-md px-2 text-govde md:min-h-0 md:py-1.5 ${mod === m ? 'bg-white font-semibold shadow' : 'text-gray-600'} ${m === 'plan' ? 'text-emerald-800' : ''} ${m === 'sema' ? 'text-orange-800' : ''}`}>
                      <Simge className="h-4 w-4" />{ad}
                    </button>
                  ))}
                </div>
              </div>
              <p className={`mb-2 min-h-[3.5rem] rounded-md p-2 text-govde md:min-h-0 ${{ plan: 'bg-emerald-50 text-emerald-900', sema: 'bg-orange-50 text-orange-900', olcu: 'bg-red-50 text-red-800' }[mod] || 'bg-gray-50 text-gray-700'}`}
                data-testid="mod-ipucu">
                {{
                  plan: 'Sürükleyerek ölçekli PLAN alanını çizin (uzunluk ölçümüne girer).',
                  sema: 'Sürükleyerek ŞEMA / DETAY alanını çizin (ölçeksiz: uzunluğa girmez, yazıları okunur).',
                  olcu: `Ölçülecek uzunluğun iki ucuna dokunun (${olcuNoktalari.length}/2).`,
                }[mod] || 'Sürükleyerek kaydırın; iki parmakla ya da tekerlekle yakınlaştırın.'}
              </p>
              {onizleme ? (
                <ProjeOnizleme ref={kanvas} veri={onizleme} gizli={gizli} renkler={renkler} alanlar={alanlar}
                  olcu={birimAcik ? olcu : null} olcuNoktalari={olcuNoktalari} mod={mod} onAlan={alanEkle} onNokta={noktaEkle} />
              ) : (
                <div className="flex h-64 items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-emerald-600" /></div>
              )}
              {onizleme?.atlanan_parca > 0 && (
                <p className="mt-1 text-ikincil text-gray-500">Önizleme sadeleştirildi: {sayi(onizleme.atlanan_parca)} çok kısa parça çizilmedi (uzunluk hesabına dahildir).</p>
              )}

              {/* Alanlar */}
              <div className="mt-3" data-testid="alanlar">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-semibold text-gray-900">Alanlar ({alanlar.length})</p>
                  {alanDegisti && <span className="text-ikincil text-amber-700">kaydedilmedi</span>}
                  {yazabilir && (
                    <Button size="sm" className="ml-auto h-10 bg-emerald-600 hover:bg-emerald-700 md:h-8" onClick={alanlariKaydet}
                      disabled={!alanDegisti || kaydediliyor} data-testid="alan-kaydet">
                      {kaydediliyor && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}Alanları kaydet
                    </Button>
                  )}
                </div>
                {!alanlar.length && (
                  <p className="mt-1 text-govde text-gray-600">
                    Akış ve kolon şemaları ölçekli değildir. Kat planlarını "Plan alanı", şemaları "Şema alanı" olarak işaretleyin.
                  </p>
                )}
                <ul className="mt-2 space-y-2">
                  {alanlar.map((a) => (
                    <li key={a.id} className={`flex flex-wrap items-center gap-2 rounded-lg border-l-4 bg-gray-50 p-2 ${a.tur === 'plan' ? 'border-emerald-600' : 'border-orange-500'}`}>
                      <select value={a.tur} onChange={(e) => alanGuncelle(a.id, { tur: e.target.value })} className={SECIM} disabled={!yazabilir} aria-label="Alan türü">
                        <option value="plan">Plan (ölçekli)</option>
                        <option value="sema">Şema / detay (ölçeksiz)</option>
                      </select>
                      <Input value={a.ad} onChange={(e) => alanGuncelle(a.id, { ad: e.target.value })} maxLength={80} disabled={!yazabilir}
                        className="h-12 min-w-0 flex-1 text-base md:h-10 md:text-sm" aria-label="Alan adı" />
                      {yazabilir && (
                        <Button variant="ghost" size="icon" className="h-12 w-12 md:h-10 md:w-10" onClick={() => alanSil(a.id)} aria-label="Alanı sil">
                          <Trash2 className="h-4 w-4 text-red-600" />
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            {/* Katmanlar */}
            <div className="rounded-xl border bg-white shadow-sm" data-testid="katmanlar">
              <div className="flex flex-wrap items-center gap-2 border-b p-3 md:p-4">
                <p className="mr-auto font-semibold text-gray-900">
                  Katmanlar ({katmanlar.length}) · {sayi(ozet.eleman.parca)} çizgi parçası · {sayi(ozet.eleman.yazi)} yazı
                </p>
                <label className="flex min-h-dokunma items-center gap-2 text-govde md:min-h-0">
                  <input type="checkbox" className="h-5 w-5" checked={sadeceBoru} onChange={(e) => setSadeceBoru(e.target.checked)} />
                  Yalnızca "boru olabilir"
                </label>
                <Button variant="outline" size="sm" className="h-10 md:h-8" onClick={yalnizBoruGoster}>Çizimde yalnızca borular</Button>
                <Button variant="outline" size="sm" className="h-10 md:h-8" onClick={() => hepsiniGoster(true)}>Tümünü göster</Button>
              </div>
              {!birimDogrulandi && (
                <p className="border-b bg-amber-50 px-4 py-2 text-ikincil text-amber-800">Uzunluklar tahmini birimle hesaplandı; birimi doğrulayın.</p>
              )}

              {/* Masaüstü tablo */}
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-sm">
                  <thead className="bg-gray-50 text-left text-xs uppercase text-gray-500">
                    <tr>
                      <th className="w-10 px-3 py-2"><span className="sr-only">Göster</span></th>
                      <th className="px-3 py-2">Katman</th>
                      <th className="px-3 py-2 text-right">Öğe</th>
                      <th className="px-3 py-2 text-right">Toplam uzunluk</th>
                      {alanOzeti && kayitliAlanVar && <th className="px-3 py-2 text-right">Plan alanında</th>}
                      <th className="px-3 py-2">Yazı örnekleri</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {gorunenKatmanlar.map((k) => (
                      <tr key={k.i} className={gizli.has(k.i) ? 'text-gray-400' : ''}>
                        <td className="px-3 py-2">
                          <button type="button" onClick={() => katmanDegistir(k.i)} aria-label={`${k.ad} katmanını ${gizli.has(k.i) ? 'göster' : 'gizle'}`} className="p-1">
                            {gizli.has(k.i) ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" style={{ color: renkler[k.i] }} />}
                          </button>
                        </td>
                        <td className="px-3 py-2">
                          <span className="mr-2 inline-block h-3 w-3 rounded-sm align-middle" style={{ background: renkler[k.i] }} />
                          <span className="font-medium">{k.ad}</span>
                          {k.boru_olabilir && <Badge variant="outline" className="ml-2 border-blue-300 bg-blue-50 text-blue-800">boru olabilir</Badge>}
                          {k.blok_icinden > 0 && <span className="ml-2 text-xs text-gray-500">{sayi(k.blok_icinden)} blok içinden</span>}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">{sayi(k.oge)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{k.cizgi_parca ? metre(k.uzunluk * katsayi) : '—'}</td>
                        {alanOzeti && kayitliAlanVar && (
                          <td className="px-3 py-2 text-right tabular-nums">{alanOzeti[k.ad] ? metre(alanOzeti[k.ad].plan_uzunluk * katsayi) : '—'}</td>
                        )}
                        <td className="max-w-md px-3 py-2 text-gray-700">{k.ornek_yazilar.join(' · ') || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Telefon kartları */}
              <ul className="divide-y md:hidden">
                {gorunenKatmanlar.map((k) => (
                  <li key={k.i} className={`p-3 ${gizli.has(k.i) ? 'opacity-50' : ''}`}>
                    <div className="flex items-start gap-2">
                      <button type="button" onClick={() => katmanDegistir(k.i)} className="-m-2 p-3"
                        aria-label={`${k.ad} katmanını ${gizli.has(k.i) ? 'göster' : 'gizle'}`}>
                        {gizli.has(k.i) ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" style={{ color: renkler[k.i] }} />}
                      </button>
                      <div className="min-w-0 flex-1">
                        <p className="break-words font-semibold">{k.ad}</p>
                        {k.boru_olabilir && <Badge variant="outline" className="mt-0.5 border-blue-300 bg-blue-50 text-blue-800">boru olabilir</Badge>}
                        <p className="mt-1 text-govde text-gray-700">
                          {sayi(k.oge)} öğe · {k.cizgi_parca ? metre(k.uzunluk * katsayi) : 'çizgi yok'}
                          {alanOzeti && kayitliAlanVar && alanOzeti[k.ad] ? ` · planda ${metre(alanOzeti[k.ad].plan_uzunluk * katsayi)}` : ''}
                        </p>
                        {k.ornek_yazilar.length > 0 && <p className="mt-0.5 break-words text-ikincil text-gray-500">{k.ornek_yazilar.join(' · ')}</p>}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </>
        )}
      </div>
    </Layout>
  );
}
