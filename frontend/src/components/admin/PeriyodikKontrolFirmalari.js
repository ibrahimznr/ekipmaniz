/**
 * Yönetim › Periyodik Kontrol Firmaları (backend: routers/pk_firmalari.py, yalnız platform admin).
 * Periyodik kontrolü yapan firmanın bilgileri, logosu, akreditasyonları, ölçü aletleri (kalibrasyon)
 * ve ekipman muayene belgeleri. Dosyalar kimlik doğrulamalı uçtan blob olarak alınır.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  AlertTriangle, ArrowLeft, Award, Building2, CheckCircle2, ClipboardCheck, Eye, Gauge, ImagePlus, Loader2, Paperclip,
  Plus, Save, Trash2, Upload, UserCheck, X,
} from 'lucide-react';
import api from '@/utils/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardContent } from '@/components/ui/card';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';

const YAKLASIYOR_GUN = 30;
const BOS_FIRMA = {
  unvan: '', kisa_ad: '', adres: '', telefon: '', eposta: '', web: '', vergi_dairesi: '', vergi_no: '', mersis_no: '',
  sorumlu_mudur: '', notlar: '', aktif: true, logo_dosya_id: null, akreditasyonlar: [], olcu_aletleri: [], muayene_belgeleri: [],
};
const YENI = {
  akreditasyonlar: () => ({ kurum: 'TÜRKAK', akreditasyon_no: '', standart: 'TS EN ISO/IEC 17020', tip: '', kapsam: '', baslangic_tarihi: '', gecerlilik_tarihi: '', dosya_id: null }),
  olcu_aletleri: () => ({ alet_adi: '', marka_model: '', seri_no: '', olcum_araligi: '', kalibrasyon_kurulusu: '', sertifika_no: '', kalibrasyon_tarihi: '', gecerlilik_tarihi: '', dosya_id: null }),
  muayene_belgeleri: () => ({ ekipman_grubu: '', kapsam: '', belge_no: '', veren_kurum: '', baslangic_tarihi: '', gecerlilik_tarihi: '', dosya_id: null }),
};

const hata = (e, v) => {
  const d = e?.response?.data?.detail;
  return Array.isArray(d) ? (d[0]?.msg || v) : (typeof d === 'string' ? d : v);
};
/** Backend services/firma_names.normalize_firma ile aynı: büyük/küçük harf ve Türkçe karakter duyarsız. */
const TR = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u' };
const normalAd = (v) => String(v || '').trim().replace(/İ/g, 'i').replace(/I/g, 'ı').toLowerCase()
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[çğıöşüâîû]/g, (c) => TR[c])
  .replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const trTarih = (v) => (v ? new Date(`${v}T00:00:00`).toLocaleDateString('tr-TR') : '—');

/** Geçerlilik durumu: 'dolmus' | 'yaklasiyor' | 'gecerli' | null */
export function durum(gecerlilik) {
  if (!gecerlilik) return null;
  const bugun = new Date(); bugun.setHours(0, 0, 0, 0);
  const gun = Math.round((new Date(`${gecerlilik}T00:00:00`) - bugun) / 86400000);
  if (gun < 0) return { tur: 'dolmus', gun };
  if (gun <= YAKLASIYOR_GUN) return { tur: 'yaklasiyor', gun };
  return { tur: 'gecerli', gun };
}

function DurumRozeti({ tarih }) {
  const d = durum(tarih);
  if (!d) return null;
  const s = {
    dolmus: ['bg-red-100 text-red-800', 'Süresi doldu'],
    yaklasiyor: ['bg-amber-100 text-amber-800', `${d.gun} gün kaldı`],
    gecerli: ['bg-emerald-100 text-emerald-800', 'Geçerli'],
  }[d.tur];
  return <span className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-xs font-medium ${s[0]}`}>{s[1]}</span>;
}

/** Firma kayıtlarındaki geçerlilik uyarılarını sayar. */
function uyarilar(f) {
  const t = [
    ...(f.akreditasyonlar || []).map((k) => k.gecerlilik_tarihi),
    ...(f.olcu_aletleri || []).map((k) => k.gecerlilik_tarihi),
    ...(f.muayene_belgeleri || []).map((k) => k.gecerlilik_tarihi),
  ].map(durum).filter(Boolean);
  return { dolmus: t.filter((x) => x.tur === 'dolmus').length, yaklasiyor: t.filter((x) => x.tur === 'yaklasiyor').length };
}

async function dosyaBlob(fid, dosyaId) {
  const r = await api.get(`/pk-firmalari/${fid}/dosyalar/${dosyaId}`, { responseType: 'blob' });
  return r.data;
}

function Logo({ fid, dosyaId, className = 'h-12 w-12' }) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    let u = null;
    let iptal = false;
    if (fid && dosyaId) {
      dosyaBlob(fid, dosyaId).then((b) => { if (!iptal) { u = URL.createObjectURL(b); setUrl(u); } }).catch(() => setUrl(null));
    } else setUrl(null);
    return () => { iptal = true; if (u) URL.revokeObjectURL(u); };
  }, [fid, dosyaId]);
  return (
    <div className={`${className} flex shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-white`}>
      {url ? <img src={url} alt="Firma logosu" className="h-full w-full object-contain" /> : <Building2 className="h-1/2 w-1/2 text-gray-300" />}
    </div>
  );
}

function Alan({ etiket, zorunlu, className = '', children }) {
  return (
    <label className={`block space-y-1 ${className}`}>
      <span className="text-sm font-medium text-gray-700">{etiket}{zorunlu && <span className="text-red-600"> *</span>}</span>
      {children}
    </label>
  );
}

function Bolum({ ikon: Ikon, baslik, aciklama, sag, children }) {
  return (
    <Card>
      <CardContent className="space-y-4 p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="flex items-center gap-2 font-semibold text-gray-900"><Ikon className="h-4 w-4 shrink-0 text-cyan-700" />{baslik}</h3>
            {aciklama && <p className="mt-0.5 text-xs text-gray-500">{aciklama}</p>}
          </div>
          {sag}
        </div>
        {children}
      </CardContent>
    </Card>
  );
}

/** Belge eki: yükle / görüntüle / kaldır. Dosya kayıtla birlikte "Kaydet"e basılınca kalıcı olur. */
function BelgeEki({ fid, dosyaId, dosyalar, onDegis, tur = 'belge', kabul = '.pdf,.jpg,.jpeg,.png,.webp', onYuklendi }) {
  const girdi = useRef(null);
  const [yukleniyor, setYukleniyor] = useState(false);
  const d = dosyalar.find((x) => x.id === dosyaId);
  const yukle = async (e) => {
    const dosya = e.target.files?.[0];
    e.target.value = '';
    if (!dosya) return;
    setYukleniyor(true);
    try {
      const fd = new FormData();
      fd.append('dosya', dosya);
      fd.append('tur', tur);
      const { data } = await api.post(`/pk-firmalari/${fid}/dosyalar`, fd);
      onYuklendi(data);
      onDegis(data.id);
    } catch (err) {
      toast.error(hata(err, 'Dosya yüklenemedi'));
    } finally {
      setYukleniyor(false);
    }
  };
  const ac = async () => {
    try {
      const b = await dosyaBlob(fid, dosyaId);
      const u = URL.createObjectURL(b);
      window.open(u, '_blank', 'noopener');
      setTimeout(() => URL.revokeObjectURL(u), 60000);
    } catch { toast.error('Dosya açılamadı'); }
  };
  if (!fid) return <p className="text-xs text-gray-500">Belge eklemek için önce firmayı kaydedin.</p>;
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
      <input ref={girdi} type="file" accept={kabul} className="hidden" onChange={yukle} />
      {d ? (
        <>
          <span className="flex min-w-0 max-w-full items-center gap-1 rounded-md bg-slate-100 px-2 py-1 text-xs text-gray-700">
            <Paperclip className="h-3 w-3 shrink-0" /><span className="truncate">{d.ad}</span>
          </span>
          <Button type="button" variant="ghost" size="sm" onClick={ac}><Eye className="mr-1 h-3.5 w-3.5" />Aç</Button>
          <Button type="button" variant="ghost" size="sm" className="text-red-600" onClick={() => onDegis(null)} aria-label="Belgeyi kaldır"><X className="h-3.5 w-3.5" /></Button>
        </>
      ) : (
        <Button type="button" variant="outline" size="sm" disabled={yukleniyor} onClick={() => girdi.current?.click()}>
          {yukleniyor ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Upload className="mr-1 h-3.5 w-3.5" />}Belge ekle
        </Button>
      )}
    </div>
  );
}

/** Tekrarlanan kayıtlar (akreditasyon / ölçü aleti / muayene belgesi) için kart listesi. */
function Kayitlar({ liste, f, setF, fid, dosyalar, onYuklendi, baslikAlani, gecerlilikAlani, bosMetin, children }) {
  const satirlar = f[liste];
  const degis = (i, alan, v) => setF((o) => ({ ...o, [liste]: o[liste].map((k, j) => (j === i ? { ...k, [alan]: v } : k)) }));
  const sil = (i) => setF((o) => ({ ...o, [liste]: o[liste].filter((_, j) => j !== i) }));
  if (!satirlar.length) return <p className="rounded-lg border border-dashed p-4 text-center text-sm text-gray-500">{bosMetin}</p>;
  return (
    <div className="space-y-3">
      {satirlar.map((k, i) => (
        <div key={k.id || `yeni-${i}`} className="space-y-3 rounded-lg border bg-slate-50/60 p-3">
          <div className="flex items-center justify-between gap-2">
            <p className="min-w-0 truncate text-sm font-semibold text-gray-800">{i + 1}. {k[baslikAlani] || 'Yeni kayıt'}</p>
            <div className="flex items-center gap-1">
              <DurumRozeti tarih={k[gecerlilikAlani]} />
              <Button type="button" variant="ghost" size="sm" className="text-red-600" onClick={() => sil(i)} aria-label={`${i + 1}. kaydı sil`}><Trash2 className="h-4 w-4" /></Button>
            </div>
          </div>
          {children(k, (alan) => ({ value: k[alan] || '', onChange: (e) => degis(i, alan, e.target.value), className: 'h-11 bg-white' }), i)}
          <BelgeEki fid={fid} dosyaId={k.dosya_id} dosyalar={dosyalar} onYuklendi={onYuklendi} onDegis={(v) => degis(i, 'dosya_id', v)} />
        </div>
      ))}
    </div>
  );
}

function FirmaFormu({ kayit, kategoriler, digerleri = [], onGeri, onKaydedildi, onSilindi }) {
  const [f, setF] = useState(() => ({ ...BOS_FIRMA, ...(kayit || {}) }));
  const [dosyalar, setDosyalar] = useState(kayit?.dosyalar || []);
  const [kaydediliyor, setKaydediliyor] = useState(false);
  const [silOnay, setSilOnay] = useState(false);
  const logoGirdi = useRef(null);
  const fid = kayit?.id;
  // Aynı unvan/kısa ad başka bir firmada varsa (kayıt eşleşmesi tek anlamlı kalsın) uyarı
  const cakisan = (deger) => {
    const n = normalAd(deger);
    return n ? digerleri.find((x) => x.id !== fid && [x.unvan, x.kisa_ad].some((y) => normalAd(y) === n)) : null;
  };
  const unvanCakisma = cakisan(f.unvan);
  const kisaCakisma = cakisan(f.kisa_ad);
  const Uyari = ({ firma }) => (firma ? (
    <p className="flex items-center gap-1 text-xs font-medium text-red-700" role="alert" data-testid="pk-mukerrer">
      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />Bu firma kayıtlı: {firma.unvan}
    </p>
  ) : null);
  const d = (alan, ek = {}) => ({ value: f[alan] || '', onChange: (e) => setF((o) => ({ ...o, [alan]: e.target.value })), className: 'h-11', ...ek });
  const ekle = (liste) => setF((o) => ({ ...o, [liste]: [...o[liste], YENI[liste]()] }));
  const yuklendi = (x) => setDosyalar((o) => [...o, x]);

  const logoYukle = async (e) => {
    const dosya = e.target.files?.[0];
    e.target.value = '';
    if (!dosya) return;
    const fd = new FormData();
    fd.append('dosya', dosya);
    fd.append('tur', 'logo');
    try {
      const { data } = await api.post(`/pk-firmalari/${fid}/dosyalar`, fd);
      yuklendi(data);
      setF((o) => ({ ...o, logo_dosya_id: data.id }));
    } catch (err) { toast.error(hata(err, 'Logo yüklenemedi')); }
  };

  const kaydet = async (e) => {
    e.preventDefault();
    setKaydediliyor(true);
    try {
      const govde = { ...f };
      delete govde.dosyalar;
      delete govde.yetkililer;
      const { data } = fid ? await api.put(`/pk-firmalari/${fid}`, govde) : await api.post('/pk-firmalari', govde);
      toast.success(fid ? 'Kaydedildi' : 'Firma oluşturuldu; şimdi logo ve belgeleri ekleyebilirsiniz');
      setF({ ...BOS_FIRMA, ...data });
      setDosyalar(data.dosyalar || []);
      onKaydedildi({ ...data, yetkililer: kayit?.yetkililer || [] });
    } catch (err) {
      toast.error(hata(err, 'Kaydedilemedi'));
    } finally {
      setKaydediliyor(false);
    }
  };

  return (
    <form onSubmit={kaydet} className="space-y-4 pb-4" data-testid="pk-firma-formu">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onGeri}><ArrowLeft className="mr-1.5 h-4 w-4" />Firmalar</Button>
        {fid && <Button type="button" variant="ghost" size="sm" className="text-red-600" onClick={() => setSilOnay(true)}><Trash2 className="mr-1.5 h-4 w-4" />Firmayı sil</Button>}
      </div>

      <Bolum ikon={Building2} baslik="Firma bilgileri">
        <div className="flex flex-col gap-4 sm:flex-row">
          <div className="flex shrink-0 flex-row items-center gap-3 sm:flex-col sm:items-start">
            <Logo fid={fid} dosyaId={f.logo_dosya_id} className="h-24 w-24 sm:h-28 sm:w-28" />
            <input ref={logoGirdi} type="file" accept=".png,.jpg,.jpeg,.webp" className="hidden" onChange={logoYukle} />
            <div className="flex flex-wrap gap-1">
              <Button type="button" variant="outline" size="sm" disabled={!fid} onClick={() => logoGirdi.current?.click()} data-testid="pk-logo-yukle">
                <ImagePlus className="mr-1 h-3.5 w-3.5" />{f.logo_dosya_id ? 'Değiştir' : 'Logo yükle'}
              </Button>
              {f.logo_dosya_id && <Button type="button" variant="ghost" size="sm" className="text-red-600" onClick={() => setF((o) => ({ ...o, logo_dosya_id: null }))} aria-label="Logoyu kaldır"><X className="h-3.5 w-3.5" /></Button>}
            </div>
            <p className="text-xs text-gray-500 sm:max-w-[7rem]">{fid ? 'PNG/JPG/WEBP, en çok 2 MB' : 'Logo için önce kaydedin'}</p>
          </div>
          <div className="grid min-w-0 flex-1 grid-cols-1 gap-3 sm:grid-cols-2">
            <Alan etiket="Firma unvanı" zorunlu className="sm:col-span-2">
              <Input {...d('unvan')} required minLength={2} maxLength={250} data-testid="pk-unvan" aria-invalid={!!unvanCakisma} />
              <Uyari firma={unvanCakisma} />
            </Alan>
            <Alan etiket="Kısa adı">
              <Input {...d('kisa_ad')} maxLength={80} aria-invalid={!!kisaCakisma} data-testid="pk-kisa-ad" />
              <Uyari firma={kisaCakisma} />
            </Alan>
            <Alan etiket="Sorumlu müdür / teknik yönetici"><Input {...d('sorumlu_mudur')} maxLength={120} /></Alan>
            <Alan etiket="Adres" className="sm:col-span-2">
              <Textarea value={f.adres || ''} onChange={(e) => setF((o) => ({ ...o, adres: e.target.value }))} rows={2} maxLength={500} />
            </Alan>
            <Alan etiket="Telefon"><Input {...d('telefon', { type: 'tel', inputMode: 'tel', maxLength: 20 })} /></Alan>
            <Alan etiket="E-posta"><Input {...d('eposta', { type: 'email', maxLength: 254 })} /></Alan>
            <Alan etiket="Web sitesi"><Input {...d('web', { maxLength: 200 })} placeholder="www.…" /></Alan>
            <Alan etiket="Vergi dairesi"><Input {...d('vergi_dairesi', { maxLength: 120 })} /></Alan>
            <Alan etiket="Vergi / TC kimlik no">
              <Input {...d('vergi_no', { inputMode: 'numeric', maxLength: 11 })} onChange={(e) => setF((o) => ({ ...o, vergi_no: e.target.value.replace(/\D/g, '') }))} />
            </Alan>
            <Alan etiket="MERSİS no">
              <Input {...d('mersis_no', { inputMode: 'numeric', maxLength: 16 })} onChange={(e) => setF((o) => ({ ...o, mersis_no: e.target.value.replace(/\D/g, '') }))} />
            </Alan>
            <Alan etiket="Notlar" className="sm:col-span-2">
              <Textarea value={f.notlar || ''} onChange={(e) => setF((o) => ({ ...o, notlar: e.target.value }))} rows={2} maxLength={2000} />
            </Alan>
            <label className="flex items-center gap-2 text-sm text-gray-700 sm:col-span-2">
              <input type="checkbox" className="h-4 w-4" checked={!!f.aktif} onChange={(e) => setF((o) => ({ ...o, aktif: e.target.checked }))} />
              Aktif (periyodik kontrol yapıyor)
            </label>
          </div>
        </div>
      </Bolum>

      {fid && (
        <Bolum ikon={UserCheck} baslik={`Periyodik kontrol yetkilileri (${(kayit?.yetkililer || []).length})`}
          aciklama="Bu firma adına muayene yapan yetkililer. Bir yetkili en fazla bir firmada çalışır: firması bu firma olan yetkili rolündeki kullanıcılar ve bu firmaya atanmış yöneticiler. Atama Kullanıcılar ekranından yapılır.">
          {(kayit?.yetkililer || []).length === 0 ? (
            <p className="text-sm text-gray-500">Henüz yetkili yok.</p>
          ) : (
            <ul className="divide-y rounded-md border" data-testid="pk-yetkililer">
              {kayit.yetkililer.map((y) => (
                <li key={y.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                  <span className="min-w-0">
                    <span className="font-medium text-gray-900">{y.ad}</span>
                    {y.admin && <span className="ml-2 rounded-full bg-blue-100 px-2 py-0.5 text-xs text-blue-800">Yönetici</span>}
                    <span className="block text-xs text-gray-500 [overflow-wrap:anywhere]">{[y.brans, y.oda_sicil_no && `Oda sicil ${y.oda_sicil_no}`, y.email].filter(Boolean).join(' · ')}</span>
                  </span>
                  {!y.bilgiler_tam && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-800">Bilgileri eksik</span>}
                </li>
              ))}
            </ul>
          )}
        </Bolum>
      )}

      <Bolum ikon={Award} baslik="Akreditasyon"
        aciklama="Muayene kuruluşu akreditasyonu (ör. TÜRKAK, TS EN ISO/IEC 17020) ve kapsamı."
        sag={<Button type="button" variant="outline" size="sm" onClick={() => ekle('akreditasyonlar')} data-testid="pk-akr-ekle"><Plus className="mr-1 h-3.5 w-3.5" />Akreditasyon ekle</Button>}>
        <Kayitlar liste="akreditasyonlar" f={f} setF={setF} fid={fid} dosyalar={dosyalar} onYuklendi={yuklendi}
          baslikAlani="akreditasyon_no" gecerlilikAlani="gecerlilik_tarihi" bosMetin="Akreditasyon bilgisi eklenmedi.">
          {(k, a) => (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <Alan etiket="Akreditasyon kurumu"><Input {...a('kurum')} maxLength={120} /></Alan>
              <Alan etiket="Akreditasyon no" zorunlu><Input {...a('akreditasyon_no')} required minLength={2} maxLength={60} placeholder="AB-0000-M" /></Alan>
              <Alan etiket="Standart"><Input {...a('standart')} maxLength={120} /></Alan>
              <Alan etiket="Muayene kuruluşu tipi">
                <select {...a('tip')} className="h-11 w-full rounded-md border border-input bg-white px-3 text-sm">
                  <option value="">—</option><option value="A">A tipi</option><option value="B">B tipi</option><option value="C">C tipi</option>
                </select>
              </Alan>
              <Alan etiket="Başlangıç tarihi"><Input type="date" {...a('baslangic_tarihi')} /></Alan>
              <Alan etiket="Geçerlilik tarihi"><Input type="date" {...a('gecerlilik_tarihi')} /></Alan>
              <Alan etiket="Kapsam" className="sm:col-span-2 lg:col-span-3">
                <Textarea value={k.kapsam || ''} onChange={a('kapsam').onChange} rows={2} maxLength={2000} className="bg-white" />
              </Alan>
            </div>
          )}
        </Kayitlar>
      </Bolum>

      <Bolum ikon={Gauge} baslik="Ölçü aletleri ve kalibrasyon"
        aciklama={`Geçerlilik tarihine ${YAKLASIYOR_GUN} gün kala sarı, geçince kırmızı uyarı gösterilir.`}
        sag={<Button type="button" variant="outline" size="sm" onClick={() => ekle('olcu_aletleri')} data-testid="pk-alet-ekle"><Plus className="mr-1 h-3.5 w-3.5" />Ölçü aleti ekle</Button>}>
        <Kayitlar liste="olcu_aletleri" f={f} setF={setF} fid={fid} dosyalar={dosyalar} onYuklendi={yuklendi}
          baslikAlani="alet_adi" gecerlilikAlani="gecerlilik_tarihi" bosMetin="Ölçü aleti eklenmedi.">
          {(k, a) => (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <Alan etiket="Ölçü aleti" zorunlu><Input {...a('alet_adi')} required minLength={2} maxLength={120} placeholder="ör. Topraklama ölçer" /></Alan>
              <Alan etiket="Marka / model"><Input {...a('marka_model')} maxLength={120} /></Alan>
              <Alan etiket="Seri no"><Input {...a('seri_no')} maxLength={80} /></Alan>
              <Alan etiket="Ölçüm aralığı"><Input {...a('olcum_araligi')} maxLength={120} /></Alan>
              <Alan etiket="Kalibrasyon kuruluşu"><Input {...a('kalibrasyon_kurulusu')} maxLength={160} /></Alan>
              <Alan etiket="Sertifika no"><Input {...a('sertifika_no')} maxLength={80} /></Alan>
              <Alan etiket="Kalibrasyon tarihi" zorunlu><Input type="date" {...a('kalibrasyon_tarihi')} required /></Alan>
              <Alan etiket="Geçerlilik (sonraki kalibrasyon)"><Input type="date" {...a('gecerlilik_tarihi')} /></Alan>
            </div>
          )}
        </Kayitlar>
      </Bolum>

      <Bolum ikon={ClipboardCheck} baslik="Ekipman muayene belgeleri"
        aciklama="Ekipman muayene (eski adıyla akredite muayene) şartı olan ekipman grupları için firmanın muayene belgeleri."
        sag={<Button type="button" variant="outline" size="sm" onClick={() => ekle('muayene_belgeleri')} data-testid="pk-belge-ekle"><Plus className="mr-1 h-3.5 w-3.5" />Belge ekle</Button>}>
        <datalist id="pk-ekipman-gruplari">{kategoriler.map((k) => <option key={k} value={k} />)}</datalist>
        <Kayitlar liste="muayene_belgeleri" f={f} setF={setF} fid={fid} dosyalar={dosyalar} onYuklendi={yuklendi}
          baslikAlani="ekipman_grubu" gecerlilikAlani="gecerlilik_tarihi" bosMetin="Ekipman muayene belgesi eklenmedi.">
          {(k, a) => (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <Alan etiket="Ekipman grubu" zorunlu className="sm:col-span-2"><Input {...a('ekipman_grubu')} list="pk-ekipman-gruplari" required minLength={2} maxLength={200} autoComplete="off" /></Alan>
              <Alan etiket="Belge no"><Input {...a('belge_no')} maxLength={80} /></Alan>
              <Alan etiket="Veren kurum"><Input {...a('veren_kurum')} maxLength={160} /></Alan>
              <Alan etiket="Başlangıç tarihi"><Input type="date" {...a('baslangic_tarihi')} /></Alan>
              <Alan etiket="Geçerlilik tarihi" zorunlu><Input type="date" {...a('gecerlilik_tarihi')} required /></Alan>
              <Alan etiket="Kapsam (ekipmanlar)" className="sm:col-span-2 lg:col-span-3">
                <Textarea value={k.kapsam || ''} onChange={a('kapsam').onChange} rows={2} maxLength={2000} className="bg-white" />
              </Alan>
            </div>
          )}
        </Kayitlar>
      </Bolum>

      <div className="sticky bottom-20 z-20 rounded-xl border bg-white/95 p-3 shadow-lg backdrop-blur md:bottom-6 md:ml-auto md:w-fit">
        <Button type="submit" disabled={kaydediliyor || !!unvanCakisma || !!kisaCakisma} className="h-12 w-full bg-cyan-700 text-white hover:bg-cyan-800 md:w-auto md:px-8" data-testid="pk-kaydet">
          {kaydediliyor ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}{fid ? 'Kaydet' : 'Firmayı oluştur'}
        </Button>
      </div>

      <AlertDialog open={silOnay} onOpenChange={setSilOnay}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Firma silinsin mi?</AlertDialogTitle>
            <AlertDialogDescription>
              {f.unvan} ile akreditasyon, ölçü aleti ve muayene belgesi kayıtları ve yüklenen tüm dosyalar kalıcı olarak silinir. Geri alınamaz.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Vazgeç</AlertDialogCancel>
            <AlertDialogAction className="bg-red-600 hover:bg-red-700" onClick={async () => {
              try { await api.delete(`/pk-firmalari/${fid}`); toast.success('Firma silindi'); onSilindi(); } catch (err) { toast.error(hata(err, 'Silinemedi')); }
            }}>Sil</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </form>
  );
}

export default function PeriyodikKontrolFirmalari({ onSayi }) {
  const [firmalar, setFirmalar] = useState(null);
  const [kategoriler, setKategoriler] = useState([]);
  const [acik, setAcik] = useState(null); // null: liste, {} : yeni, kayıt: düzenle

  const yukle = useCallback(async () => {
    try {
      const { data } = await api.get('/pk-firmalari');
      setFirmalar(data);
      onSayi?.(data.length);
    } catch (e) {
      toast.error(hata(e, 'Firmalar alınamadı'));
      setFirmalar([]);
    }
  }, [onSayi]);
  useEffect(() => {
    yukle();
    api.get('/kategoriler').then((r) => setKategoriler((r.data || []).map((k) => k.isim).filter(Boolean))).catch(() => {});
  }, [yukle]);

  const sirali = useMemo(() => firmalar || [], [firmalar]);

  if (acik) {
    return (
      <FirmaFormu key={acik.id || 'yeni'} kayit={acik.id ? acik : null} kategoriler={kategoriler} digerleri={sirali}
        onGeri={() => { setAcik(null); yukle(); }}
        onKaydedildi={(k) => { setAcik(k); yukle(); }}
        onSilindi={() => { setAcik(null); yukle(); }} />
    );
  }

  return (
    <div className="space-y-4" data-testid="pk-firmalari">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <p className="max-w-2xl text-sm text-gray-600">
          Periyodik kontrolü gerçekleştiren firmalar: firma bilgileri, logo, akreditasyon, ölçü aletlerinin kalibrasyonu ve ekipman
          muayene belgeleri. Süresi {YAKLASIYOR_GUN} gün içinde dolacak ya da dolmuş kayıtlar işaretlenir.
        </p>
        <Button onClick={() => setAcik({})} className="h-11 bg-cyan-700 text-white hover:bg-cyan-800" data-testid="pk-yeni-firma">
          <Plus className="mr-1.5 h-4 w-4" />Yeni firma
        </Button>
      </div>

      {firmalar === null ? (
        <Loader2 className="mx-auto h-6 w-6 animate-spin text-gray-400" />
      ) : sirali.length === 0 ? (
        <p className="rounded-xl border border-dashed bg-white p-8 text-center text-sm text-gray-500">Henüz periyodik kontrol firması eklenmedi.</p>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {sirali.map((f) => {
            const u = uyarilar(f);
            const akr = f.akreditasyonlar?.[0];
            return (
              <button key={f.id} type="button" onClick={() => setAcik(f)}
                className="flex w-full items-start gap-3 rounded-xl border bg-white p-4 text-left transition hover:shadow-md" data-testid="pk-firma-karti">
                <Logo fid={f.id} dosyaId={f.logo_dosya_id} className="h-14 w-14" />
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="font-semibold text-gray-900 [overflow-wrap:anywhere]">{f.unvan}
                    {!f.aktif && <span className="ml-2 rounded-full bg-gray-100 px-2 py-0.5 text-xs font-normal text-gray-600">Pasif</span>}
                  </p>
                  {akr && <p className="truncate text-xs text-gray-600">{akr.kurum} {akr.akreditasyon_no}{akr.gecerlilik_tarihi ? ` · ${trTarih(akr.gecerlilik_tarihi)}` : ''}</p>}
                  <p className="text-xs text-gray-500">
                    {(f.yetkililer || []).length} yetkili · {f.akreditasyonlar.length} akreditasyon · {f.olcu_aletleri.length} ölçü aleti · {f.muayene_belgeleri.length} muayene belgesi
                  </p>
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {u.dolmus > 0 && <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 text-xs text-red-800"><AlertTriangle className="h-3 w-3" />{u.dolmus} süresi dolmuş</span>}
                    {u.yaklasiyor > 0 && <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-800"><AlertTriangle className="h-3 w-3" />{u.yaklasiyor} yaklaşıyor</span>}
                    {!u.dolmus && !u.yaklasiyor && (f.akreditasyonlar.length + f.olcu_aletleri.length + f.muayene_belgeleri.length) > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-xs text-emerald-800"><CheckCircle2 className="h-3 w-3" />Tümü geçerli</span>
                    )}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
