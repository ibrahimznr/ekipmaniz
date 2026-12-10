/**
 * Metraj listesi detayı (/metraj/:listeId) — kalem tablosu (telefonda kartlar), hızlı manuel giriş,
 * sebepli düzeltme, kalem geçmişi ve geri alma, durum (taslak → kontrolde → onaylı), Excel.
 *
 * Kalem ekleme, düzeltme ve geri alma çevrimdışı kuyruğa girer (metrajOrtak.js); kuyruktaki işlemler
 * ekranda hemen uygulanmış görünür ve "gönderilmeyi bekliyor" işaretini taşır. Senkronizasyonda kalem
 * bu arada başkası tarafından düzeltilmişse üzerine yazılmaz: çakışma ekranı iki değeri gösterir.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import Layout from '@/components/Layout';
import OnbellekRozeti from '@/components/OnbellekRozeti';
import OnlineOnlyButton from '@/components/OnlineOnlyButton';
import BosDurum from '@/components/mobil/BosDurum';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cachedGet } from '@/services/offlineReadApi';
import { offlineAwareRequest } from '@/services/offlineAwareApi';
import { subscribe as senkronaAbone } from '@/services/syncEngine';
import api from '@/utils/api';
import { downloadExcel, downloadPdf } from '@/utils/fileDownload';
import { aktifKullanici, izinVar } from '@/utils/izinler';
import { useMasaustu } from '@/hooks/useMedya';
import { toast } from 'sonner';
import {
  AlertTriangle, CheckCircle2, ChevronDown, ChevronLeft, CloudOff, DraftingCompass, FileSpreadsheet, FileText, History, Loader2, MoreVertical,
  Pencil, Plus, Send, Sigma, Trash2, Undo2, Upload,
} from 'lucide-react';
import ExcelIceAktar from '@/components/metraj/ExcelIceAktar';
import Pencere from '@/components/metraj/Pencere';
import ListeFormu from '@/components/metraj/ListeFormu';
import HizliGiris from '@/components/metraj/HizliGiris';
import DuzeltmeFormu from '@/components/metraj/DuzeltmeFormu';
import GecmisListesi from '@/components/metraj/GecmisListesi';
import {
  DURUM, GUVEN_RENK, bekleyenler, duzeltilmisMi, kalemToplami, kalemeBagli, kuyrukUygula, sayi, tarih, yeniId,
} from '@/components/metraj/metrajOrtak';

const hataMetni = (e, yedek) => {
  const d = e?.response?.data?.detail;
  if (typeof d === 'string') return d;
  if (Array.isArray(d)) return d.map((x) => x?.msg).filter(Boolean).join(', ') || yedek;
  return d?.message || yedek;
};

function BekliyorIsareti({ k }) {
  if (k._cakisma) {
    return <Badge variant="outline" className="border-purple-300 bg-purple-50 text-purple-800">Çakışma</Badge>;
  }
  if (!k._bekliyor) return null;
  return (
    <Badge variant="outline" className="border-sky-300 bg-sky-50 text-sky-800" title="İnternet gelince gönderilecek">
      <CloudOff className="mr-1 h-3 w-3" aria-hidden="true" />{k._geriAlBekliyor ? 'Geri alma bekliyor' : 'Bekliyor'}
    </Badge>
  );
}

function OlculemezNotu() {
  return (
    <span className="inline-flex items-center gap-1 rounded bg-orange-100 px-1.5 py-0.5 text-ikincil font-medium text-orange-800" data-testid="olculemez-notu">
      <AlertTriangle className="h-3 w-3" aria-hidden="true" />Ölçülemez · imalat ölçüsünü girin
    </span>
  );
}

/** Miktar hücresi: düzeltilmişse düzeltilmiş değer + yanında üstü çizili küçük gri proje miktarı. */
function Miktar({ k, buyuk = false }) {
  const d = duzeltilmisMi(k);
  return (
    <span className="inline-flex items-baseline gap-1.5">
      <span className={`${buyuk ? 'text-xl' : ''} font-semibold ${d ? 'text-amber-800' : 'text-gray-900'}`}>
        {sayi(k.gecerli_miktar)}{buyuk && <span className="ml-1 text-govde font-normal text-gray-500">{k.birim}</span>}
      </span>
      {d && <span className="text-ikincil text-gray-400 line-through" title="Proje miktarı">{sayi(k.proje_miktari)}</span>}
    </span>
  );
}

// Projeden yeniden hesaplamada eklenen uyarı ("Proje değişti: eski X, yeni Y, düzeltmeniz Z…")
function ProjeUyarisi({ k }) {
  if (!k.proje_uyarisi?.metin || k.proje_uyarisi.tur !== 'proje_degisti') return null;
  return (
    <div className="mt-1 flex gap-1 rounded-md bg-orange-50 px-2 py-1 text-ikincil text-orange-900" data-testid="proje-uyarisi">
      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{k.proje_uyarisi.metin}
    </div>
  );
}

export default function MetrajListeDetayPage() {
  const { listeId } = useParams();
  const nav = useNavigate();
  const masaustu = useMasaustu();
  const [veri, setVeri] = useState(null);
  const [ops, setOps] = useState([]);
  const [oneri, setOneri] = useState(null);
  const [projeler, setProjeler] = useState([]);
  const [hata, setHata] = useState('');
  const [isleniyor, setIsleniyor] = useState(false);
  const [sunucuHatasi, setSunucuHatasi] = useState('');
  const [hizliAcik, setHizliAcik] = useState(false);
  const [duzenleAcik, setDuzenleAcik] = useState(false);
  const [duzeltKalem, setDuzeltKalem] = useState(null);
  const [gecmisKalem, setGecmisKalem] = useState(null);
  const [ozetAcik, setOzetAcik] = useState(false);
  const [iceAktarAcik, setIceAktarAcik] = useState(false);
  const [blokGecmisi, setBlokGecmisi] = useState([]);
  const [ilkSebep, setIlkSebep] = useState('');
  const [araParam, setAraParam] = useSearchParams();
  const zamanlayici = useRef(null);

  const yukle = useCallback(async () => {
    try {
      const r = await cachedGet(`/api/metraj/listeler/${listeId}`, { tekil: true });
      const bekleyen = await bekleyenler(listeId);
      setOps(bekleyen);
      setVeri(kuyrukUygula(r.data, bekleyen));
      setHata('');
    } catch (e) {
      if (e?.code === 'CEVRIMDISI_YOK') setHata('Çevrimdışı: bu liste cihazda kayıtlı değil. İnternet gelince açın.');
      else if (e?.response?.status === 404) setHata('Metraj listesi bulunamadı.');
      else setHata(hataMetni(e, 'Metraj listesi yüklenemedi'));
    }
  }, [listeId]);

  useEffect(() => { yukle(); }, [yukle]);
  useEffect(() => {
    cachedGet('/api/metraj/oneriler', { tekil: true }).then((r) => setOneri(r.data)).catch(() => {});
    cachedGet('/api/projeler').then((r) => setProjeler(Array.isArray(r.data) ? r.data : [])).catch(() => {});
  }, []);
  // Kuyruk değişince (senkronizasyon, çakışma çözümü) yeniden oku
  useEffect(() => {
    const tetik = () => { clearTimeout(zamanlayici.current); zamanlayici.current = setTimeout(yukle, 400); };
    window.addEventListener('ekipmaniz:pending-count', tetik);
    window.addEventListener('ekipmaniz:cakisma-cozuldu', tetik);
    window.addEventListener('online', tetik);
    // Senkronizasyon turu bitince (syncing true → false) ya da bekleyen sayısı değişince
    let onceki = null;
    const aboneligiBitir = senkronaAbone((d) => {
      if (onceki && ((onceki.syncing && !d.syncing) || onceki.pendingCount !== d.pendingCount)) tetik();
      onceki = d;
    });
    return () => {
      aboneligiBitir();
      clearTimeout(zamanlayici.current);
      window.removeEventListener('ekipmaniz:pending-count', tetik);
      window.removeEventListener('ekipmaniz:cakisma-cozuldu', tetik);
      window.removeEventListener('online', tetik);
    };
  }, [yukle]);

  const kullanici = aktifKullanici();
  const duzeltmeYetkisi = oneri ? oneri.duzeltme_yetkisi : izinVar(kullanici, 'metraj_onay_create');
  const eklemeYetkisi = oneri ? oneri.ekleme_yetkisi : izinVar(kullanici, 'metraj_create');
  const liste = veri?.liste;
  const kalemler = useMemo(() => veri?.kalemler || [], [veri]);
  const onayli = liste?.durum === 'onaylı';
  const ekleyebilir = eklemeYetkisi && (!onayli || duzeltmeYetkisi);

  const sonuc = (s, basari) => {
    if (s.conflict) toast.warning('Kalem bu arada başka biri tarafından değiştirilmiş — hangi değerin geçerli olacağını seçin');
    else if (s.queued) toast.success('Çevrimdışı kaydedildi — internet gelince gönderilecek');
    else toast.success(basari);
  };

  const kalemleriEkle = async (yeniler) => {
    setIsleniyor(true);
    try {
      const s = await offlineAwareRequest({
        method: 'POST', url: `/metraj/listeler/${listeId}/kalemler`, entity: 'metraj_kalemler', action: 'create',
        data: { id: yeniId(), liste_id: listeId, kalemler: yeniler.map((k) => ({ ...k, id: yeniId() })) },
      });
      sonuc(s, `${yeniler.length} kalem eklendi`);
      setHizliAcik(false);
      await yukle();
    } catch (e) {
      toast.error(hataMetni(e, 'Kalemler eklenemedi'));
    } finally { setIsleniyor(false); }
  };

  const kalemIslemi = async (kalem, entity, url, govde, basari) => {
    const bagli = kalemeBagli(kalem.id);
    // Kalemin kuyrukta işlemi varsa çakışma kontrolünü ilk işlem taşır (kendi değişikliğimizle çakışmasın)
    const base = kalem._yeni || ops.some(bagli) ? undefined : kalem.guncelleme_tarihi;
    setIsleniyor(true);
    setSunucuHatasi('');
    try {
      const s = await offlineAwareRequest({
        method: 'POST', url, entity, action: 'create', base_updated_at: base, bekleyen_kontrol: bagli,
        data: { id: yeniId(), kalem_id: kalem.id, liste_id: listeId, ...govde },
      });
      sonuc(s, basari);
      setDuzeltKalem(null);
      setGecmisKalem(null);
      await yukle();
      return s;
    } catch (e) {
      const m = hataMetni(e, 'İşlem başarısız');
      setSunucuHatasi(m);
      toast.error(m);
      return null;
    } finally { setIsleniyor(false); }
  };

  const duzelt = async (kalem, degisen, benzerIdler = []) => {
    const s = await kalemIslemi(kalem, 'metraj_duzeltme', `/metraj/kalemler/${kalem.id}/duzelt`, degisen,
      onayli ? 'Düzeltme kaydedildi — liste yeniden kontrole döndü' : 'Düzeltme kaydedildi');
    if (!s || !benzerIdler.length) return;
    if (s.queued || s.conflict) { toast.warning('Diğer listelere uygulama yalnızca çevrimiçi ve çakışmasız düzeltmede yapılır'); return; }
    try {
      const r = await api.post(`/metraj/kalemler/${kalem.id}/benzerlere-uygula`, {
        kalem_idler: benzerIdler, duzeltilmis_miktar: degisen.duzeltilmis_miktar, sebep: degisen.sebep,
      });
      const hatali = r.data.sonuc.filter((x) => !x.ok);
      if (r.data.uygulanan) toast.success(`Ölçü ${r.data.uygulanan} listeye daha uygulandı (her biri ayrı düzeltme kaydı)`);
      if (hatali.length) toast.warning(`${hatali.length} listeye uygulanamadı: ${hatali[0].hata}`);
    } catch (e) {
      toast.error(hataMetni(e, 'Diğer listelere uygulanamadı (internet gerekli)'));
    }
  };
  const benzerGetir = useCallback(async () => {
    if (!duzeltKalem || duzeltKalem._yeni) return [];
    const r = await api.get(`/metraj/kalemler/${duzeltKalem.id}/benzerler`);
    return r.data.benzerler || [];
  }, [duzeltKalem]);
  // Saha karşılaştırmasından gelince (?duzelt=<kalem>&sebep=…): kalemi düzeltme penceresinde aç
  useEffect(() => {
    const id = araParam.get('duzelt');
    if (!id || !veri) return;
    const k = (veri.kalemler || []).find((x) => x.id === id);
    if (k && duzeltmeYetkisi) { setIlkSebep(araParam.get('sebep') || ''); setSunucuHatasi(''); setDuzeltKalem(k); }
    else if (k) setGecmisKalem(k);
    const yeni = new URLSearchParams(araParam);
    yeni.delete('duzelt');
    yeni.delete('sebep');
    setAraParam(yeni, { replace: true });
  }, [veri, araParam]); // eslint-disable-line
  const geriAl = (kalem, sebep) => kalemIslemi(kalem, 'metraj_geri_al', `/metraj/kalemler/${kalem.id}/geri-al`,
    { sebep, islem: 'Düzeltmeyi geri al' }, 'Düzeltme geri alındı');

  const durumYap = async (durum) => {
    setIsleniyor(true);
    try {
      await api.put(`/metraj/listeler/${listeId}/durum`, { durum });
      toast.success(`Durum: ${DURUM[durum].etiket}`);
      await yukle();
    } catch (e) { toast.error(hataMetni(e, 'Durum değiştirilemedi')); } finally { setIsleniyor(false); }
  };

  const listeKaydet = async (f) => {
    setIsleniyor(true);
    try {
      await api.put(`/metraj/listeler/${listeId}`, f);
      toast.success('Liste güncellendi');
      setDuzenleAcik(false);
      await yukle();
    } catch (e) { toast.error(hataMetni(e, 'Liste güncellenemedi')); } finally { setIsleniyor(false); }
  };

  const listeSil = async () => {
    if (!window.confirm('Bu taslak liste ve kalemleri silinsin mi?')) return;
    try {
      await api.delete(`/metraj/listeler/${listeId}`);
      toast.success('Liste silindi');
      nav('/metraj');
    } catch (e) { toast.error(hataMetni(e, 'Liste silinemedi')); }
  };

  const kalemSil = async (k) => {
    if (!window.confirm(`"${k.malzeme} ${k.cap || ''}" kalemi silinsin mi?`)) return;
    try {
      await api.delete(`/metraj/kalemler/${k.id}`);
      toast.success('Kalem silindi');
      await yukle();
    } catch (e) { toast.error(hataMetni(e, 'Kalem silinemedi')); }
  };

  const excel = async () => {
    try {
      const r = await api.get(`/metraj/listeler/${listeId}/excel`, { responseType: 'blob' });
      await downloadExcel(r.data, `Metraj_${liste?.sistem || ''}_${liste?.blok_tipi || 'liste'}.xlsx`.replace(/\s+/g, '_'));
    } catch { toast.error('Excel indirilemedi'); }
  };

  const pdf = async () => {
    try {
      const r = await api.get(`/metraj/listeler/${listeId}/pdf`, { responseType: 'blob' });
      await downloadPdf(r.data, `Metraj_${liste?.sistem || ''}_${liste?.blok_tipi || 'liste'}.pdf`.replace(/\s+/g, '_'));
    } catch { toast.error('PDF indirilemedi'); }
  };

  const duzenleAc = () => {
    setDuzenleAcik(true);
    api.get(`/metraj/listeler/${listeId}/gecmis`)
      .then((r) => setBlokGecmisi((r.data || []).filter((g) => g.alan === 'blok_adedi')))
      .catch(() => setBlokGecmisi([]));
  };

  const miktarDokun = (k) => {
    if (duzeltmeYetkisi) { setIlkSebep(''); setSunucuHatasi(''); setDuzeltKalem(k); } else setGecmisKalem(k);
  };

  if (hata && !veri) {
    return (
      <Layout>
        <div className="space-y-3">
          <Link to="/metraj" className="inline-flex min-h-dokunma items-center text-govde text-emerald-700 md:min-h-0">
            <ChevronLeft className="h-4 w-4" />Metraj listeleri
          </Link>
          <BosDurum metin={hata} />
        </div>
      </Layout>
    );
  }
  if (!veri) {
    return <Layout><div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-gray-400" /></div></Layout>;
  }

  const rb = liste.revizyon_bilgisi;
  const kalemOps = (k) => ops.filter(kalemeBagli(k.id));

  return (
    <Layout>
      <div className="space-y-4 pb-4" data-testid="metraj-detay">
        <Link to="/metraj" className="inline-flex min-h-dokunma items-center text-govde text-emerald-700 md:min-h-0">
          <ChevronLeft className="h-4 w-4" />Metraj listeleri
        </Link>

        {/* Başlık */}
        <div className="rounded-xl border bg-white p-4 shadow-sm">
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <h1 className="text-lg font-bold text-gray-900 md:text-2xl">{liste.baslik}</h1>
              <p className="text-govde text-gray-600">
                {liste.proje_adi || 'Projesiz'}
                {liste.blok_tipi ? ` · ${liste.blok_tipi} Blok` : ''}
                {liste.blok_adedi > 1 ? ` ×${liste.blok_adedi}` : ''} · {liste.sistem}
              </p>
            </div>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="h-12 w-12 md:h-10 md:w-10" aria-label="Liste işlemleri" data-testid="liste-menu">
                  <MoreVertical className="h-5 w-5" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => nav(`/metraj/ozet?proje=${liste.proje_id || ''}&sistem=${encodeURIComponent(liste.sistem)}`)}
                  disabled={!liste.proje_id}>
                  <Sigma className="mr-2 h-4 w-4" />Proje özeti (tüm bloklar)
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => nav(`/metraj/${listeId}/proje`)} data-testid="projeden-hesapla">
                  <DraftingCompass className="mr-2 h-4 w-4" />Projeden hesapla (DXF)
                </DropdownMenuItem>
                <DropdownMenuItem onClick={excel}><FileSpreadsheet className="mr-2 h-4 w-4" />Excel indir</DropdownMenuItem>
                <DropdownMenuItem onClick={pdf}><FileText className="mr-2 h-4 w-4" />PDF indir</DropdownMenuItem>
                {duzeltmeYetkisi && (
                  <DropdownMenuItem onClick={() => setIceAktarAcik(true)}><Upload className="mr-2 h-4 w-4" />Excel'den düzeltme yükle</DropdownMenuItem>
                )}
                {eklemeYetkisi && (!onayli || duzeltmeYetkisi) && (
                  <DropdownMenuItem onClick={duzenleAc}><Pencil className="mr-2 h-4 w-4" />Listeyi düzenle</DropdownMenuItem>
                )}
                {eklemeYetkisi && liste.durum === 'taslak' && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onClick={listeSil} className="text-red-600"><Trash2 className="mr-2 h-4 w-4" />Listeyi sil</DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Badge variant="outline" className={DURUM[liste.durum]?.renk} data-testid="detay-durum">{DURUM[liste.durum]?.etiket}</Badge>
            {liste.revizyon > 0 && rb && (
              <span className="text-govde font-medium text-slate-700" data-testid="revizyon-bilgisi">
                Rev.{liste.revizyon} – {tarih(rb.tarih)} – düzelten: {rb.kullanici_adi || '—'}
              </span>
            )}
            {onayli && liste.onay_bilgisi && (
              <span className="text-govde text-emerald-700">Onaylayan: {liste.onay_bilgisi.kullanici_adi} – {tarih(liste.onay_bilgisi.tarih)}</span>
            )}
            <OnbellekRozeti />
          </div>

          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-govde" data-testid="detay-sayaclar">
            <span><b>{liste.kalem_sayisi}</b> kalem</span>
            <span className={liste.duzeltilmis_sayisi ? 'text-amber-700' : 'text-gray-500'}><b>{liste.duzeltilmis_sayisi}</b> düzeltilmiş</span>
            <span className={liste.olculemez_sayisi ? 'font-medium text-orange-700' : 'text-gray-500'}><b>{liste.olculemez_sayisi}</b> ölçülemez</span>
            {ops.length > 0 && (
              <span className="text-sky-700"><CloudOff className="mr-0.5 inline h-3.5 w-3.5" /><b>{ops.length}</b> işlem gönderilmeyi bekliyor</span>
            )}
          </div>

          {/* Durum geçişleri (çevrimiçi) */}
          <div className="mt-3 flex flex-wrap gap-2">
            {eklemeYetkisi && liste.durum === 'taslak' && (
              <OnlineOnlyButton variant="outline" size="sm" disabled={isleniyor} onClick={() => durumYap('kontrolde')}
                className="min-h-dokunma md:min-h-0" data-testid="kontrole-gonder">
                <Send className="mr-1 h-4 w-4" />Kontrole gönder
              </OnlineOnlyButton>
            )}
            {duzeltmeYetkisi && liste.durum !== 'onaylı' && (
              <OnlineOnlyButton size="sm" disabled={isleniyor} onClick={() => durumYap('onaylı')}
                className="min-h-dokunma bg-emerald-600 hover:bg-emerald-700 md:min-h-0" data-testid="onayla">
                <CheckCircle2 className="mr-1 h-4 w-4" />Onayla
              </OnlineOnlyButton>
            )}
            {((eklemeYetkisi && liste.durum === 'kontrolde') || (duzeltmeYetkisi && onayli)) && (
              <OnlineOnlyButton variant="ghost" size="sm" disabled={isleniyor}
                onClick={() => durumYap(onayli ? 'kontrolde' : 'taslak')} className="min-h-dokunma md:min-h-0">
                <Undo2 className="mr-1 h-4 w-4" />{onayli ? 'Onayı kaldır' : 'Taslağa al'}
              </OnlineOnlyButton>
            )}
          </div>
          {onayli && duzeltmeYetkisi && (
            <p className="mt-2 text-ikincil text-gray-500">Onaylı listede yapılan düzeltme listeyi “Kontrolde” durumuna döndürür ve revizyonu 1 artırır.</p>
          )}
        </div>

        {/* Kalemler */}
        <div className="flex items-center gap-2">
          <h2 className="text-kart-baslik font-semibold text-gray-900">Kalemler</h2>
          {ekleyebilir && (
            <Button onClick={() => setHizliAcik(true)} className="ml-auto min-h-dokunma md:min-h-0" data-testid="kalem-ekle">
              <Plus className="mr-1 h-4 w-4" />Kalem ekle
            </Button>
          )}
        </div>

        {kalemler.length === 0 ? (
          <BosDurum metin="Bu listede kalem yok." />
        ) : masaustu ? (
          <div className="overflow-x-auto rounded-xl border bg-white" data-testid="kalem-tablosu">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-ikincil uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-3 py-2">Bölüm</th>
                  <th className="px-3 py-2">Malzeme</th>
                  <th className="px-3 py-2">Çap</th>
                  <th className="px-3 py-2">Birim</th>
                  <th className="px-3 py-2 text-right">Proje</th>
                  <th className="px-3 py-2 text-right">Düzeltilmiş</th>
                  <th className="px-3 py-2 text-right">Geçerli</th>
                  <th className="px-3 py-2 text-right">Fire %</th>
                  <th className="px-3 py-2 text-right">Fire dahil</th>
                  <th className="px-3 py-2 text-right" title="Fire dahil × blok adedi">Toplam ×{liste.blok_adedi || 1}</th>
                  <th className="px-3 py-2"><span className="sr-only">İşlemler</span></th>
                </tr>
              </thead>
              <tbody>
                {kalemler.map((k) => {
                  const d = duzeltilmisMi(k);
                  const olculemez = k.guven === 'ölçülemez';
                  return (
                    <tr key={k.id} data-testid="kalem-satiri" data-duzeltilmis={d ? '1' : '0'}
                      className={`border-t align-top ${d ? 'bg-amber-50' : ''} ${olculemez ? 'border-l-4 border-l-orange-400' : ''}`}>
                      <td className="px-3 py-2 text-gray-600">{k.bolum || '—'}</td>
                      <td className="px-3 py-2">
                        <div className="font-medium text-gray-900">{k.malzeme}</div>
                        <div className="mt-0.5 flex flex-wrap gap-1">
                          {olculemez && <OlculemezNotu />}
                          {k.kaynak !== 'manuel' && <Badge variant="outline" className="text-ikincil">{k.kaynak}</Badge>}
                          {k.guven !== 'yüksek' && !olculemez && <Badge variant="outline" className={`text-ikincil ${GUVEN_RENK[k.guven]}`}>güven: {k.guven}</Badge>}
                          <BekliyorIsareti k={k} />
                          {k.projede_bulunamadi && <Badge variant="outline" className="border-red-300 bg-red-50 text-ikincil text-red-800">projede bulunamadı</Badge>}
                        </div>
                        <ProjeUyarisi k={k} />
                        {k.not && <div className="mt-0.5 text-ikincil text-gray-500">{k.not}</div>}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2">{k.cap || '—'}</td>
                      <td className="px-3 py-2">{k.birim}</td>
                      <td className={`px-3 py-2 text-right tabular-nums ${d ? 'text-gray-400 line-through' : ''}`}>{sayi(k.proje_miktari)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        <button type="button" onClick={() => miktarDokun(k)} disabled={!duzeltmeYetkisi}
                          className="rounded px-1 font-semibold text-amber-800 enabled:hover:bg-amber-100 disabled:cursor-default"
                          title={duzeltmeYetkisi ? 'Düzelt' : undefined} data-testid="duzeltilmis-hucre">
                          {d ? sayi(k.duzeltilmis_miktar) : (duzeltmeYetkisi ? <span className="font-normal text-gray-400">düzelt</span> : '—')}
                        </button>
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums"><Miktar k={k} /></td>
                      <td className="px-3 py-2 text-right tabular-nums">{sayi(k.fire_orani)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{sayi(k.fire_dahil)}</td>
                      <td className="px-3 py-2 text-right font-semibold tabular-nums">{sayi(kalemToplami(k, liste.blok_adedi))}</td>
                      <td className="whitespace-nowrap px-1 py-1 text-right">
                        <Button variant="ghost" size="icon" aria-label="Geçmiş" title="Geçmiş" onClick={() => setGecmisKalem(k)} data-testid="gecmis-dugmesi">
                          <History className="h-4 w-4" />
                        </Button>
                        {eklemeYetkisi && liste.durum === 'taslak' && !k.duzeltme_var && !k._bekliyor && (
                          <Button variant="ghost" size="icon" aria-label="Kalemi sil" title="Kalemi sil" onClick={() => kalemSil(k)}>
                            <Trash2 className="h-4 w-4 text-gray-400" />
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <ul className="space-y-2" data-testid="kalem-kartlari">
            {kalemler.map((k) => {
              const d = duzeltilmisMi(k);
              const olculemez = k.guven === 'ölçülemez';
              return (
                <li key={k.id} data-testid="kalem-karti" data-duzeltilmis={d ? '1' : '0'}
                  className={`rounded-xl border p-3 shadow-sm ${d ? 'bg-amber-50 border-amber-200' : 'bg-white'} ${olculemez ? 'border-l-4 border-l-orange-400' : ''}`}>
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="text-kart-baslik font-semibold leading-snug text-gray-900">
                        {k.malzeme}{k.cap ? <span className="ml-1 text-gray-700">{k.cap}</span> : null}
                      </div>
                      <div className="text-ikincil text-gray-500">{k.bolum || 'Bölüm yok'}{k.kaynak !== 'manuel' ? ` · ${k.kaynak}` : ''}</div>
                    </div>
                    <Button variant="ghost" size="icon" className="h-12 w-12 shrink-0" aria-label="Geçmiş" onClick={() => setGecmisKalem(k)} data-testid="gecmis-dugmesi">
                      <History className="h-5 w-5" />
                    </Button>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {olculemez && <OlculemezNotu />}
                    {k.guven !== 'yüksek' && !olculemez && <Badge variant="outline" className={`text-ikincil ${GUVEN_RENK[k.guven]}`}>güven: {k.guven}</Badge>}
                    <BekliyorIsareti k={k} />
                    {k.projede_bulunamadi && <Badge variant="outline" className="border-red-300 bg-red-50 text-ikincil text-red-800">projede bulunamadı</Badge>}
                  </div>
                  <ProjeUyarisi k={k} />
                  <button type="button" onClick={() => miktarDokun(k)}
                    className="mt-2 flex min-h-dokunma w-full items-center justify-between rounded-lg border border-dashed border-gray-300 bg-white/70 px-3 py-2 text-left active:bg-amber-100"
                    data-testid="miktar-dokun" aria-label={duzeltmeYetkisi ? 'Miktarı düzelt' : 'Geçmişi göster'}>
                    <span className="text-ikincil text-gray-500">{d ? 'Düzeltilmiş' : 'Proje'} miktarı</span>
                    <Miktar k={k} buyuk />
                  </button>
                  <div className="mt-1.5 flex justify-between text-ikincil text-gray-600">
                    <span>Fire %{sayi(k.fire_orani)}</span>
                    <span>Fire dahil <b className="text-gray-900">{sayi(k.fire_dahil)} {k.birim}</b></span>
                  </div>
                  {(liste.blok_adedi || 1) > 1 && k.fire_dahil !== null && k.fire_dahil !== undefined && (
                    <div className="mt-0.5 flex justify-between text-ikincil text-gray-600">
                      <span>× {liste.blok_adedi} blok</span>
                      <span>Toplam <b className="text-gray-900">{sayi(kalemToplami(k, liste.blok_adedi))} {k.birim}</b></span>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {/* Özet: malzeme + çap toplamları */}
        {veri.ozet?.length > 0 && (
          <div className="rounded-xl border bg-white">
            <button type="button" className="flex min-h-dokunma w-full items-center justify-between px-4 py-2 text-left font-semibold"
              onClick={() => setOzetAcik((x) => !x)} aria-expanded={ozetAcik} data-testid="ozet-dugmesi">
              Malzeme / çap toplamları{liste.blok_adedi > 1 ? ` (× ${liste.blok_adedi} blok)` : ''}
              <ChevronDown className={`h-4 w-4 transition ${ozetAcik ? 'rotate-180' : ''}`} />
            </button>
            {ozetAcik && (
              <div className="overflow-x-auto border-t">
                <table className="w-full text-govde">
                  <thead className="text-left text-ikincil text-slate-500">
                    <tr>
                      <th className="px-3 py-1.5">Malzeme</th><th className="px-3 py-1.5">Çap</th>
                      <th className="px-3 py-1.5 text-right">Geçerli</th><th className="px-3 py-1.5 text-right">Fire dahil</th>
                      {liste.blok_adedi > 1 && <th className="px-3 py-1.5 text-right">× {liste.blok_adedi}</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {veri.ozet.map((o) => (
                      <tr key={`${o.malzeme}|${o.cap}|${o.birim}`} className="border-t">
                        <td className="px-3 py-1.5">{o.malzeme}</td><td className="px-3 py-1.5">{o.cap || '—'}</td>
                        <td className="px-3 py-1.5 text-right tabular-nums">{sayi(o.gecerli)} {o.birim}</td>
                        <td className="px-3 py-1.5 text-right tabular-nums">{sayi(o.fire_dahil)}</td>
                        {liste.blok_adedi > 1 && <td className="px-3 py-1.5 text-right font-medium tabular-nums">{sayi(o.toplam_blok)}</td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      <Pencere acik={hizliAcik} kapat={() => setHizliAcik(false)} baslik="Kalem ekle"
        aciklama="Aynı malzemeden birden çok çapı tek seferde girin. Girilen miktar proje miktarı olur." testId="hizli-giris-pencere" genis>
        {hizliAcik && (
          <HizliGiris oneri={oneri} varsayilanFire={liste.varsayilan_fire_orani} kaydediliyor={isleniyor}
            onKaydet={kalemleriEkle} onIptal={() => setHizliAcik(false)} />
        )}
      </Pencere>

      <Pencere acik={!!duzeltKalem} kapat={() => setDuzeltKalem(null)} testId="duzeltme-pencere"
        baslik={duzeltKalem ? `Düzelt: ${duzeltKalem.malzeme} ${duzeltKalem.cap || ''}` : 'Düzelt'}
        aciklama={onayli ? 'Liste onaylı: düzeltme listeyi kontrole döndürür ve revizyonu artırır.' : 'Her düzeltme sebebiyle birlikte geçmişe yazılır.'}>
        {duzeltKalem && (
          <DuzeltmeFormu key={duzeltKalem.id} kalem={duzeltKalem} oneri={oneri} kaydediliyor={isleniyor} sunucuHatasi={sunucuHatasi}
            ilkSebep={ilkSebep} benzerGetir={liste.blok_tipi ? benzerGetir : undefined}
            onKaydet={(degisen, benzerIdler) => duzelt(duzeltKalem, degisen, benzerIdler)} onIptal={() => setDuzeltKalem(null)} />
        )}
      </Pencere>

      <Pencere acik={!!gecmisKalem} kapat={() => setGecmisKalem(null)} testId="gecmis-pencere"
        baslik={gecmisKalem ? `Geçmiş: ${gecmisKalem.malzeme} ${gecmisKalem.cap || ''}` : 'Geçmiş'}>
        {gecmisKalem && (
          <>
            <GecmisListesi key={gecmisKalem.id} kalem={gecmisKalem} bekleyenOps={kalemOps(gecmisKalem)}
              duzeltmeYetkisi={duzeltmeYetkisi} isleniyor={isleniyor} onGeriAl={(sebep) => geriAl(gecmisKalem, sebep)} />
            {duzeltmeYetkisi && (
              <Button variant="outline" className="mt-3 min-h-dokunma w-full md:min-h-0 md:w-auto" data-testid="gecmisten-duzelt"
                onClick={() => { const k = gecmisKalem; setGecmisKalem(null); setSunucuHatasi(''); setDuzeltKalem(k); }}>
                <Pencil className="mr-2 h-4 w-4" />Düzelt
              </Button>
            )}
          </>
        )}
      </Pencere>

      <Pencere acik={duzenleAcik} kapat={() => setDuzenleAcik(false)} baslik="Listeyi düzenle" testId="liste-duzenle-pencere">
        {duzenleAcik && (
          <ListeFormu projeler={projeler} blokTipleri={oneri?.blok_tipleri || []} ilk={liste} kaydediliyor={isleniyor}
            onKaydet={listeKaydet} onIptal={() => setDuzenleAcik(false)} blokGecmisi={blokGecmisi} />
        )}
      </Pencere>
      <ExcelIceAktar acik={iceAktarAcik} kapat={() => setIceAktarAcik(false)} onBitti={yukle} />
    </Layout>
  );
}
