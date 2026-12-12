/**
 * Periyodik Kontrol Raporu Oluştur (/periyodik?sekme=is-emirleri|benim|onay)
 *
 * Üstte 6 aşama şeridi ve sayaç kutuları; altında sekmeler:
 *  - İş emirleri (periyodik_view): firmanın iş emirleri + "Yeni iş emri" (periyodik_create)
 *  - İş emirlerim: bana atananlar (muayene personeli)
 *  - Onay (periyodik_onay_view): onay bekleyen muayeneler; onayla / iade (periyodik_onay_create)
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import Layout from '@/components/Layout';
import BosDurum from '@/components/mobil/BosDurum';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { cachedGet } from '@/services/offlineReadApi';
import api from '@/utils/api';
import { aktifKullanici, izinVar } from '@/utils/izinler';
import { hataMetni, tarih } from '@/components/metraj/metrajOrtak';
import { toast } from 'sonner';
import {
  BadgeCheck, ChevronRight, ClipboardList, FileText, Loader2, Plus, RotateCcw, Trash2, UserCheck,
} from 'lucide-react';
import {
  AsamaSeridi, BASLIK, DurumRozeti, IS_EMRI_DURUM, MUAYENE_DURUM, raporPdfAc,
} from '@/pages/periyodik/periyodikOrtak';

const SECIM = 'h-12 md:h-10 w-full rounded-md border border-input bg-background px-2 text-base md:text-sm';
const GIRDI = 'h-12 text-base md:h-10 md:text-sm';
const BUGUN = () => new Date().toISOString().slice(0, 10);

function Sayac({ deger, etiket, onClick, testId }) {
  if (deger === null || deger === undefined) return null;
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-[84px] flex-col items-center justify-center rounded-xl border bg-white px-3 py-3 text-center shadow-sm transition hover:border-blue-400"
      data-testid={testId}
    >
      <span className={`text-3xl font-bold leading-none ${deger > 0 ? 'text-blue-700' : 'text-gray-800'}`}>{deger}</span>
      <span className="mt-1.5 text-xs font-medium leading-tight text-gray-600">{etiket}</span>
    </button>
  );
}

function IsEmriKarti({ ie, onAc }) {
  const s = ie.muayene_sayilari || {};
  return (
    <button
      type="button"
      onClick={onAc}
      className="flex w-full items-start gap-3 rounded-xl border bg-white p-3 text-left shadow-sm transition hover:border-blue-400"
      data-testid={`pk-is-emri-${ie.id}`}
    >
      <ClipboardList className="mt-0.5 h-5 w-5 shrink-0 text-blue-600" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-gray-900">{ie.is_emri_no}</span>
          <DurumRozeti durum={ie.durum} tablo={IS_EMRI_DURUM} />
          {ie.paylasim && <span className="text-xs font-medium text-green-700">Link paylaşıldı</span>}
        </div>
        <div className="mt-0.5 truncate text-sm text-gray-700">{ie.proje_adi}{ie.musteri_adi ? ` · ${ie.musteri_adi}` : ''}</div>
        <div className="mt-0.5 text-xs text-gray-500">
          {tarih(ie.tarih)} · Personel: {ie.personel_adi}
        </div>
        <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs text-gray-600">
          <span>{s.toplam || 0} muayene</span>
          {s.OnayBekliyor > 0 && <span className="text-amber-700">{s.OnayBekliyor} onay bekliyor</span>}
          {s.Iade > 0 && <span className="text-red-700">{s.Iade} iade</span>}
          {s.Onaylandi > 0 && <span className="text-green-700">{s.Onaylandi} onaylı</span>}
        </div>
      </div>
      <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-gray-400" aria-hidden="true" />
    </button>
  );
}

const bosHizmet = () => ({ kategori: '', alt_kategori: '', adet: 1 });
const ISYERI_BOS = {
  isyeri_unvani: '', isyeri_adresi: '', sgk_sicil_no: '', isg_katip_sozlesme_id: '',
  kontrol_standardi: '', kontrol_metodu: '', // 1.1 Periyodik Kontrol Metodu → ekipmanlara yazılır
};

function YeniIsEmri({ acik, onKapat, onOlustu }) {
  const [projeler, setProjeler] = useState([]);
  const [kategoriler, setKategoriler] = useState([]);
  const [personel, setPersonel] = useState([]);
  const [f, setF] = useState({ proje_id: '', tarih: BUGUN(), personel_id: '', musteri_adi: '', musteri_eposta: '', aciklama: '', ...ISYERI_BOS });
  const [hizmetler, setHizmetler] = useState([bosHizmet()]);
  const [kaydediliyor, setKaydediliyor] = useState(false);
  const [firma, setFirma] = useState('');

  // Önce firma seçilir; proje listesi o firmanın açık (Aktif) projeleridir.
  const firmalar = useMemo(() => [...new Set(projeler.map((p) => p.firma_adi).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, 'tr')), [projeler]);
  const firmaProjeleri = useMemo(() => projeler
    .filter((p) => p.firma_adi === firma && (p.durum || 'Aktif') === 'Aktif')
    .sort((a, b) => String(a.proje_adi).localeCompare(String(b.proje_adi), 'tr')), [projeler, firma]);
  useEffect(() => { if (firmalar.length === 1 && !firma) setFirma(firmalar[0]); }, [firmalar, firma]);

  useEffect(() => {
    if (!acik) return;
    setF({ proje_id: '', tarih: BUGUN(), personel_id: '', musteri_adi: '', musteri_eposta: '', aciklama: '', ...ISYERI_BOS });
    setHizmetler([bosHizmet()]);
    setFirma('');
    cachedGet('/api/projeler').then(({ data }) => setProjeler(Array.isArray(data) ? data : [])).catch(() => {});
    cachedGet('/api/kategoriler').then(({ data }) => setKategoriler(Array.isArray(data) ? data : [])).catch(() => {});
  }, [acik]);

  useEffect(() => {
    setPersonel([]);
    if (!f.proje_id) return;
    api.get('/periyodik/personel', { params: { proje_id: f.proje_id } })
      .then(({ data }) => setPersonel(data))
      .catch((e) => toast.error(hataMetni(e, 'Personel listesi alınamadı')));
  }, [f.proje_id]);

  const turler = (kat) => kategoriler.find((k) => k.isim === kat)?.alt_kategoriler || [];
  const hizmetDegis = (i, alan, deger) => setHizmetler((h) => h.map((x, j) => (j === i
    ? { ...x, [alan]: deger, ...(alan === 'kategori' ? { alt_kategori: '' } : {}) } : x)));

  const kaydet = async () => {
    const hz = hizmetler.filter((h) => h.kategori).map((h) => ({
      kategori: h.kategori, alt_kategori: h.alt_kategori || null, adet: Math.max(1, Number(h.adet) || 1),
    }));
    if (!f.proje_id || !f.tarih || !f.personel_id || hz.length === 0) {
      toast.error('Proje, tarih, muayene personeli ve en az bir muayene hizmeti seçin');
      return;
    }
    setKaydediliyor(true);
    try {
      const { data } = await api.post('/periyodik/is-emirleri', {
        ...f, hizmetler: hz,
        musteri_adi: f.musteri_adi || null, musteri_eposta: f.musteri_eposta || null, aciklama: f.aciklama || null,
        ...Object.fromEntries(Object.keys(ISYERI_BOS).map((k) => [k, f[k].trim() || null])),
      });
      toast.success(`${data.is_emri_no} oluşturuldu ve ${data.personel_adi} kişisine atandı`);
      onOlustu(data);
    } catch (e) {
      toast.error(hataMetni(e, 'İş emri oluşturulamadı'));
    } finally {
      setKaydediliyor(false);
    }
  };

  return (
    <Dialog open={acik} onOpenChange={(v) => !v && onKapat()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl" data-testid="pk-yeni-is-emri">
        <DialogHeader>
          <DialogTitle>Yeni iş emri</DialogTitle>
          <DialogDescription>Firma/proje, tarih, muayene hizmetleri ve muayene personelini seçin.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm font-medium">Firma *
              <select className={SECIM} value={firma} data-testid="pk-firma"
                onChange={(e) => {
                  const yeni = e.target.value;
                  setFirma(yeni);
                  setF((o) => ({ ...o, proje_id: '', personel_id: '', musteri_adi: !o.musteri_adi || o.musteri_adi === firma ? yeni : o.musteri_adi }));
                }}>
                <option value="">Firma seçin</option>
                {firmalar.map((x) => <option key={x} value={x}>{x}</option>)}
              </select>
            </label>
            <label className="block text-sm font-medium">Proje *
              <select className={SECIM} value={f.proje_id} disabled={!firma} onChange={(e) => setF({ ...f, proje_id: e.target.value, personel_id: '' })} data-testid="pk-proje">
                <option value="">{!firma ? 'Önce firma seçin' : (firmaProjeleri.length ? 'Proje seçin' : 'Bu firmanın açık projesi yok')}</option>
                {firmaProjeleri.map((p) => <option key={p.id} value={p.id}>{p.proje_adi}{p.proje_kodu ? ` (${p.proje_kodu})` : ''}</option>)}
              </select>
            </label>
            <label className="block text-sm font-medium">Muayene tarihi *
              <Input type="date" className={GIRDI} value={f.tarih} onChange={(e) => setF({ ...f, tarih: e.target.value })} />
            </label>
            <label className="block text-sm font-medium">Müşteri (firma / yetkili)
              <Input className={GIRDI} value={f.musteri_adi} maxLength={200} onChange={(e) => setF({ ...f, musteri_adi: e.target.value })} />
            </label>
            <label className="block text-sm font-medium">Müşteri e-postası
              <Input type="email" className={GIRDI} value={f.musteri_eposta} maxLength={200} onChange={(e) => setF({ ...f, musteri_eposta: e.target.value })} />
            </label>
          </div>

          <fieldset className="rounded-lg border p-3" data-testid="pk-isyeri">
            <legend className="px-1 text-sm font-semibold">İşyeri bilgileri</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm font-medium sm:col-span-2">İşyeri Unvanı
                <Input className={GIRDI} value={f.isyeri_unvani} maxLength={300} onChange={(e) => setF({ ...f, isyeri_unvani: e.target.value })} data-testid="pk-isyeri-unvani" />
              </label>
              <label className="block text-sm font-medium sm:col-span-2">İşyerinin Adresi
                <Textarea rows={2} value={f.isyeri_adresi} maxLength={1000} onChange={(e) => setF({ ...f, isyeri_adresi: e.target.value })} data-testid="pk-isyeri-adresi" />
              </label>
              <label className="block text-sm font-medium">SGK Sicil Numarası
                <Input className={GIRDI} inputMode="numeric" value={f.sgk_sicil_no} maxLength={50} onChange={(e) => setF({ ...f, sgk_sicil_no: e.target.value })} data-testid="pk-sgk-sicil" />
              </label>
              <label className="block text-sm font-medium">İSG Katip Sözleşme ID
                <Input className={GIRDI} value={f.isg_katip_sozlesme_id} maxLength={50} onChange={(e) => setF({ ...f, isg_katip_sozlesme_id: e.target.value })} data-testid="pk-isg-katip" />
              </label>
            </div>
          </fieldset>

          <fieldset className="rounded-lg border p-3" data-testid="pk-metot">
            <legend className="px-1 text-sm font-semibold">Periyodik kontrol metodu</legend>
            <p className="mb-2 text-xs text-gray-500">Bu iş emrine girilen tüm ekipman formlarına (1.1 bölümü) yazılır.</p>
            <div className="grid gap-3">
              <label className="block text-sm font-medium">Uygulanan Standart / Mevzuat
                <Input className={GIRDI} value={f.kontrol_standardi} maxLength={300} placeholder="Örn: TS EN 12999, İSG Yönetmeliği"
                  onChange={(e) => setF({ ...f, kontrol_standardi: e.target.value })} data-testid="pk-kontrol-standardi" />
              </label>
              <label className="block text-sm font-medium">Metot Açıklaması
                <Textarea rows={2} value={f.kontrol_metodu} maxLength={4000} placeholder="Örn: Gözle muayene, fonksiyon testi ve yük testi"
                  onChange={(e) => setF({ ...f, kontrol_metodu: e.target.value })} data-testid="pk-kontrol-metodu" />
              </label>
            </div>
          </fieldset>

          <fieldset className="rounded-lg border p-3">
            <legend className="px-1 text-sm font-semibold">Muayene hizmetleri (ekipman) *</legend>
            <div className="space-y-3">
              {hizmetler.map((h, i) => (
                <div key={i} className="grid gap-2 sm:grid-cols-[1fr_1fr_80px_auto] sm:items-end" data-testid={`pk-hizmet-${i}`}>
                  <label className="block text-xs font-medium text-gray-600">Ekipman kategorisi
                    <select className={SECIM} value={h.kategori} onChange={(e) => hizmetDegis(i, 'kategori', e.target.value)}>
                      <option value="">Seçin</option>
                      {kategoriler.map((k) => <option key={k.id} value={k.isim}>{k.isim}</option>)}
                    </select>
                  </label>
                  <label className="block text-xs font-medium text-gray-600">Ekipman türü
                    <select className={SECIM} value={h.alt_kategori} disabled={!h.kategori} onChange={(e) => hizmetDegis(i, 'alt_kategori', e.target.value)}>
                      <option value="">{h.kategori ? 'Tüm türler' : 'Önce kategori'}</option>
                      {turler(h.kategori).map((t) => <option key={t} value={t}>{t}</option>)}
                    </select>
                  </label>
                  <label className="block text-xs font-medium text-gray-600">Adet
                    <Input type="number" min={1} inputMode="numeric" className={GIRDI} value={h.adet} onChange={(e) => hizmetDegis(i, 'adet', e.target.value)} />
                  </label>
                  <Button type="button" variant="ghost" className="h-12 md:h-10" disabled={hizmetler.length === 1}
                    onClick={() => setHizmetler((x) => x.filter((_, j) => j !== i))} aria-label="Hizmeti kaldır">
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              ))}
              <Button type="button" variant="outline" size="sm" onClick={() => setHizmetler((x) => [...x, bosHizmet()])}>
                <Plus className="mr-1 h-4 w-4" /> Hizmet ekle
              </Button>
            </div>
          </fieldset>

          <label className="block text-sm font-medium">Muayene personeli *
            <select className={SECIM} value={f.personel_id} disabled={!f.proje_id} onChange={(e) => setF({ ...f, personel_id: e.target.value })} data-testid="pk-personel">
              <option value="">{f.proje_id ? (personel.length ? 'Personel seçin' : 'Periyodik kontrol yetkilisi yok') : 'Önce proje seçin'}</option>
              {personel.map((p) => <option key={p.id} value={p.id}>{p.ad}</option>)}
            </select>
            <span className="mt-1 block text-xs font-normal text-gray-500">
              {f.proje_id && !personel.length
                ? 'Bu projenin periyodik kontrol firmasında yetkili yok. Müşteri Portalı\'nda müşteriye PK firması atayın ve Kullanıcılar\'dan yetkili tanımlayın.'
                : 'Yalnız projenin periyodik kontrol firmasının yetkilileri listelenir.'}
            </span>
          </label>
          <label className="block text-sm font-medium">Açıklama
            <Textarea rows={2} value={f.aciklama} maxLength={2000} onChange={(e) => setF({ ...f, aciklama: e.target.value })} />
          </label>
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onKapat}>Vazgeç</Button>
          <Button onClick={kaydet} disabled={kaydediliyor} data-testid="pk-is-emri-kaydet">
            {kaydediliyor && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} İş emrini oluştur
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function IadeDialog({ muayene, onKapat, onTamam }) {
  const [sebep, setSebep] = useState('');
  const [gonderiliyor, setGonderiliyor] = useState(false);
  useEffect(() => { setSebep(''); }, [muayene]);
  const gonder = async () => {
    setGonderiliyor(true);
    try {
      await api.post(`/periyodik/muayeneler/${muayene.id}/iade`, { sebep });
      toast.success('Muayene gerekçesiyle personele iade edildi');
      onTamam();
    } catch (e) {
      toast.error(hataMetni(e, 'İade edilemedi'));
    } finally {
      setGonderiliyor(false);
    }
  };
  return (
    <Dialog open={!!muayene} onOpenChange={(v) => !v && onKapat()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Muayeneyi iade et</DialogTitle>
          <DialogDescription>{muayene?.rapor?.rapor_no} — {muayene?.rapor?.ekipman_adi}. Personel gerekçeyi görecek.</DialogDescription>
        </DialogHeader>
        <Textarea rows={3} value={sebep} maxLength={1000} placeholder="İade gerekçesi (en az 5 karakter)"
          onChange={(e) => setSebep(e.target.value)} data-testid="pk-iade-sebep" />
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onKapat}>Vazgeç</Button>
          <Button variant="destructive" onClick={gonder} disabled={gonderiliyor || sebep.trim().length < 5} data-testid="pk-iade-gonder">
            {gonderiliyor && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} İade et
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function OnayListesi({ yenile }) {
  const kullanici = aktifKullanici();
  const onaylayabilir = izinVar(kullanici, 'periyodik_onay_create');
  const [liste, setListe] = useState(null);
  const [iade, setIade] = useState(null);
  const [isleniyor, setIsleniyor] = useState(null);
  const yukle = useCallback(() => {
    api.get('/periyodik/onay-bekleyenler').then(({ data }) => setListe(data))
      .catch((e) => { setListe([]); toast.error(hataMetni(e, 'Onay listesi alınamadı')); });
  }, []);
  useEffect(() => { yukle(); }, [yukle]);
  const bitti = () => { yukle(); yenile(); };

  const onayla = async (m) => {
    setIsleniyor(m.id);
    try {
      await api.post(`/periyodik/muayeneler/${m.id}/onayla`);
      toast.success(`${m.rapor?.rapor_no || 'Muayene'} onaylandı`);
      bitti();
    } catch (e) {
      toast.error(hataMetni(e, 'Onaylanamadı'));
    } finally {
      setIsleniyor(null);
    }
  };

  if (liste === null) return <div className="py-8 text-center"><Loader2 className="mx-auto h-6 w-6 animate-spin text-gray-400" /></div>;
  if (liste.length === 0) return <BosDurum metin="Onay bekleyen muayene yok." simge={BadgeCheck} />;
  return (
    <div className="space-y-2">
      {liste.map((m) => (
        <div key={m.id} className="rounded-xl border bg-white p-3 shadow-sm" data-testid={`pk-onay-${m.id}`}>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">{m.rapor?.rapor_no}</span>
            <DurumRozeti durum={m.durum} tablo={MUAYENE_DURUM} />
            <span className="text-xs text-gray-500">{m.is_emri_no}</span>
          </div>
          <div className="mt-0.5 text-sm text-gray-800">{m.rapor?.ekipman_adi}</div>
          <div className="text-xs text-gray-500">
            {[m.rapor?.alt_kategori || m.rapor?.kategori, m.rapor?.seri_no && `Seri: ${m.rapor.seri_no}`, m.rapor?.uygunluk].filter(Boolean).join(' · ')}
          </div>
          <div className="text-xs text-gray-500">{m.is_emri?.proje_adi} · Personel: {m.personel_adi}</div>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button size="sm" variant="outline" className="h-10 md:h-9" onClick={() => raporPdfAc(m.rapor_id).catch((e) => toast.error(hataMetni(e, 'PDF açılamadı')))}>
              <FileText className="mr-1 h-4 w-4" /> Raporu incele
            </Button>
            {onaylayabilir && !m.kendi && (
              <>
                <Button size="sm" className="h-10 bg-green-600 hover:bg-green-700 md:h-9" disabled={isleniyor === m.id} onClick={() => onayla(m)} data-testid={`pk-onayla-${m.id}`}>
                  {isleniyor === m.id ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <BadgeCheck className="mr-1 h-4 w-4" />} Onayla
                </Button>
                <Button size="sm" variant="outline" className="h-10 border-red-200 text-red-700 md:h-9" onClick={() => setIade(m)} data-testid={`pk-iade-${m.id}`}>
                  <RotateCcw className="mr-1 h-4 w-4" /> İade et
                </Button>
              </>
            )}
            {m.kendi && <span className="self-center text-xs text-gray-500">Kendi girdiğiniz muayeneyi onaylayamazsınız.</span>}
          </div>
        </div>
      ))}
      <IadeDialog muayene={iade} onKapat={() => setIade(null)} onTamam={() => { setIade(null); bitti(); }} />
    </div>
  );
}

export default function PeriyodikKontrolPage() {
  const nav = useNavigate();
  const kullanici = aktifKullanici();
  const [params, setParams] = useSearchParams();
  const gorebilir = izinVar(kullanici, 'periyodik_view');
  const olusturabilir = izinVar(kullanici, 'periyodik_create');
  const onayGorur = izinVar(kullanici, 'periyodik_onay_view');
  const sekmeler = useMemo(() => [
    gorebilir && { kod: 'is-emirleri', ad: 'İş emirleri' },
    { kod: 'benim', ad: 'İş emirlerim' },
    onayGorur && { kod: 'onay', ad: 'Onay' },
  ].filter(Boolean), [gorebilir, onayGorur]);
  const sekme = sekmeler.some((s) => s.kod === params.get('sekme')) ? params.get('sekme') : sekmeler[0].kod;
  const sekmeSec = (kod) => setParams((p) => { const n = new URLSearchParams(p); n.set('sekme', kod); return n; }, { replace: true });

  const [ozet, setOzet] = useState(null);
  const [liste, setListe] = useState(null);
  const [yeniAcik, setYeniAcik] = useState(false);

  const yenile = useCallback(() => {
    api.get('/periyodik/ozet').then(({ data }) => setOzet(data)).catch(() => {});
  }, []);
  useEffect(() => { yenile(); }, [yenile]);
  useEffect(() => {
    if (sekme === 'onay') return;
    setListe(null);
    api.get('/periyodik/is-emirleri', { params: { kapsam: sekme === 'benim' ? 'benim' : 'tumu' } })
      .then(({ data }) => setListe(data))
      .catch((e) => { setListe([]); toast.error(hataMetni(e, 'İş emirleri alınamadı')); });
  }, [sekme]);

  const asamaSec = (a) => {
    if (a.kod === 'is_emri') {
      if (olusturabilir) setYeniAcik(true); else if (gorebilir) sekmeSec('is-emirleri');
      else toast.info('İş emri oluşturma yetkiniz yok. Yöneticinizden "Periyodik Kontrol İş Emri Ekleme" iznini isteyin.');
    } else if (a.kod === 'muayene' || a.kod === 'onaya') sekmeSec('benim');
    else if (a.kod === 'onay') {
      if (onayGorur) sekmeSec('onay'); else toast.info('Muayene onayı yetkiniz yok.');
    } else if (a.kod === 'imza') toast.info('E-imza entegrasyonu yakında. Onaylanan muayeneler şimdilik doğrudan gönderime hazırdır.');
    else if (a.kod === 'gonderim') {
      if (gorebilir) sekmeSec('is-emirleri');
      toast.info('Gönderim için onaylı muayenesi olan iş emrini açın.');
    }
  };

  return (
    <Layout>
      <div className="mx-auto max-w-7xl space-y-5 p-4 md:p-6" data-testid="pk-sayfa">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-xl font-bold text-gray-900 md:text-2xl">{BASLIK}</h1>
            <p className="text-sm text-gray-600">İş emrinden müşteriye gönderime kadar periyodik kontrol süreci.</p>
          </div>
          {olusturabilir && (
            <Button className="h-11 md:h-10" onClick={() => setYeniAcik(true)} data-testid="pk-yeni-buton">
              <Plus className="mr-1 h-4 w-4" /> Yeni iş emri
            </Button>
          )}
        </div>

        <AsamaSeridi onSec={asamaSec} />

        <div className="grid grid-cols-2 gap-2 md:grid-cols-4 md:gap-3">
          <Sayac deger={ozet?.gorev_kabulu_bekleyen} etiket="Görev kabulü bekleyen iş emirlerim" onClick={() => sekmeSec('benim')} testId="pk-sayac-kabul" />
          <Sayac deger={ozet?.onaya_gonderilmeyi_bekleyen} etiket="Onaya gönderilmeyi bekleyen muayenelerim" onClick={() => sekmeSec('benim')} testId="pk-sayac-onaya" />
          <Sayac deger={ozet?.onay_bekleyen} etiket="Onay bekleyen muayeneler" onClick={() => sekmeSec('onay')} testId="pk-sayac-onay" />
          <Sayac deger={ozet?.gonderime_hazir} etiket="Gönderime hazır iş emirleri" onClick={() => sekmeSec('is-emirleri')} testId="pk-sayac-gonderim" />
        </div>

        <div>
          <div className="mb-3 flex gap-1 overflow-x-auto border-b" role="tablist">
            {sekmeler.map((s) => (
              <button key={s.kod} type="button" role="tab" aria-selected={sekme === s.kod} onClick={() => sekmeSec(s.kod)}
                className={`-mb-px whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium ${sekme === s.kod ? 'border-blue-600 text-blue-700' : 'border-transparent text-gray-600 hover:text-gray-900'}`}
                data-testid={`pk-sekme-${s.kod}`}>
                {s.ad}
              </button>
            ))}
          </div>
          {sekme === 'onay' ? <OnayListesi yenile={yenile} /> : liste === null ? (
            <div className="py-8 text-center"><Loader2 className="mx-auto h-6 w-6 animate-spin text-gray-400" /></div>
          ) : liste.length === 0 ? (
            <BosDurum metin={sekme === 'benim' ? 'Size atanmış iş emri yok.' : 'Henüz iş emri yok.'} simge={sekme === 'benim' ? UserCheck : ClipboardList} />
          ) : (
            <div className="grid gap-2 lg:grid-cols-2">
              {liste.map((ie) => <IsEmriKarti key={ie.id} ie={ie} onAc={() => nav(`/periyodik/${ie.id}`)} />)}
            </div>
          )}
        </div>
      </div>
      <YeniIsEmri acik={yeniAcik} onKapat={() => setYeniAcik(false)} onOlustu={(ie) => { setYeniAcik(false); nav(`/periyodik/${ie.id}`); }} />
    </Layout>
  );
}
