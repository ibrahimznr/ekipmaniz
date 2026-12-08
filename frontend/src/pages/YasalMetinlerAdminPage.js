import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import {
  ArrowLeft, ChevronRight, Eye, FileDown, FileSpreadsheet, FileText, Loader2, Paperclip, Plus, Save, Scale,
  Send, Trash2, Upload, ExternalLink,
} from 'lucide-react';
import Layout from '@/components/Layout';
import api from '@/utils/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import YasalEditor from '@/components/yasal/YasalEditor';
import YasalHtml from '@/components/yasal/YasalHtml';
import {
  DURUM_ADI, DURUM_RENK, ONAY_TIPI_ADI, YER_TUTUCU, dosyaIndir, metinYolu, tarihTR,
} from '@/components/yasal/yasalYardim';

const hataMesaji = (e, varsayilan) => e?.response?.data?.detail || varsayilan;

function DurumRozeti({ durum }) {
  return <span className={`text-xs px-2 py-0.5 rounded-full border whitespace-nowrap ${DURUM_RENK[durum]}`}>{DURUM_ADI[durum]}</span>;
}

// ───────────────────────────────────────────── Metin kartları

function MetinKarti({ m, onClick }) {
  const taslak = m.surumler.find((s) => s.durum === 'taslak');
  return (
    <Card className="cursor-pointer hover:shadow-md transition-shadow" onClick={onClick} data-testid={`yasal-metin-karti-${m.tur}`}>
      <CardContent className="p-4 sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1.5">
            <h3 className="font-semibold text-slate-800">{m.ad}</h3>
            <div className="flex flex-wrap gap-1.5 text-xs">
              <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">{ONAY_TIPI_ADI[m.onay_tipi]}</span>
              {m.zorunlu && <span className="px-2 py-0.5 rounded-full bg-red-50 text-red-700 border border-red-200">Zorunlu</span>}
              {taslak && <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">Taslak v{taslak.surum_no}</span>}
            </div>
            <p className="text-sm text-slate-500">
              {m.yayinda
                ? <>Yayında: <b className="text-slate-700">v{m.yayinda.surum_no}</b> · {tarihTR(m.yayinda.yayin_tarihi)}
                  {m.onay_tipi !== 'yok' && <> · {m.onaylayan_sayisi} {m.onay_tipi === 'okundu' ? 'okuyan' : 'onaylayan'}</>}</>
                : 'Henüz yayımlanmadı'}
            </p>
          </div>
          <ChevronRight className="h-5 w-5 text-slate-400 shrink-0" />
        </div>
      </CardContent>
    </Card>
  );
}

function YeniMetinDialog({ acik, onKapat, onOlustu }) {
  const [ad, setAd] = useState('');
  const [tip, setTip] = useState('onay');
  const [zorunlu, setZorunlu] = useState(false);
  const [bekle, setBekle] = useState(false);
  useEffect(() => { if (acik) { setAd(''); setTip('onay'); setZorunlu(false); } }, [acik]);
  const olustur = async () => {
    setBekle(true);
    try {
      const r = await api.post('/yasal/admin/metinler', { ad, onay_tipi: tip, zorunlu });
      toast.success('Metin türü eklendi (taslak v1)');
      onOlustu(r.data);
    } catch (e) {
      toast.error(hataMesaji(e, 'Eklenemedi'));
    } finally { setBekle(false); }
  };
  return (
    <Dialog open={acik} onOpenChange={(o) => !o && onKapat()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Yeni metin türü</DialogTitle>
          <DialogDescription>Örneğin "Pazarlama İzni" ya da "Konum Verisi Açık Rızası".</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="yeni-metin-ad">Metin adı</Label>
            <Input id="yeni-metin-ad" value={ad} onChange={(e) => setAd(e.target.value)} maxLength={120} />
          </div>
          <OnayAyarlari tip={tip} setTip={setTip} zorunlu={zorunlu} setZorunlu={setZorunlu} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onKapat}>Vazgeç</Button>
          <Button onClick={olustur} disabled={ad.trim().length < 2 || bekle}>
            {bekle && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}Ekle
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function OnayAyarlari({ tip, setTip, zorunlu, setZorunlu }) {
  return (
    <>
      <div className="space-y-1.5">
        <Label>Kullanıcıdan ne istenir?</Label>
        <Select value={tip} onValueChange={setTip}>
          <SelectTrigger><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="okundu">Okundu bildirimi (Aydınlatma gibi)</SelectItem>
            <SelectItem value="onay">Onay kutusu (Açık rıza, koşullar)</SelectItem>
            <SelectItem value="yok">Yalnızca bilgilendirme</SelectItem>
          </SelectContent>
        </Select>
      </div>
      {tip === 'onay' && (
        <label className="flex items-center justify-between gap-3 rounded-md border p-3">
          <span className="text-sm">
            <span className="font-medium text-slate-800">Onay zorunlu</span>
            <span className="block text-slate-500">Onaylamayan kullanıcı kayıt olamaz ve uygulamayı kullanamaz.</span>
          </span>
          <Switch checked={zorunlu} onCheckedChange={setZorunlu} />
        </label>
      )}
      {tip === 'okundu' && <p className="text-xs text-slate-500">Her yeni sürümde kullanıcıya bir kez gösterilir ve "okundu" kaydı alınır.</p>}
    </>
  );
}

// ───────────────────────────────────────────── Metin detayı

function MetinDetay({ metin, onGeri, onYenile }) {
  const [ad, setAd] = useState(metin.ad);
  const [tip, setTip] = useState(metin.onay_tipi);
  const [zorunlu, setZorunlu] = useState(metin.zorunlu);
  const [taslak, setTaslak] = useState(null);
  const [kirli, setKirli] = useState(false);
  const [bekle, setBekle] = useState('');
  const [onizleme, setOnizleme] = useState(null);
  const [yayinOnay, setYayinOnay] = useState(false);
  const [silOnay, setSilOnay] = useState(false);
  const dosyaRef = useRef(null);
  const taslakOzet = metin.surumler.find((s) => s.durum === 'taslak');

  useEffect(() => { setAd(metin.ad); setTip(metin.onay_tipi); setZorunlu(metin.zorunlu); }, [metin]);
  useEffect(() => {
    if (!taslakOzet) { setTaslak(null); return; }
    api.get(`/yasal/admin/surumler/${taslakOzet.id}`).then((r) => { setTaslak(r.data); setKirli(false); })
      .catch((e) => toast.error(hataMesaji(e, 'Taslak yüklenemedi')));
  }, [taslakOzet?.id, taslakOzet?.updated_at]); // eslint-disable-line react-hooks/exhaustive-deps

  const ayarKirli = ad !== metin.ad || tip !== metin.onay_tipi || zorunlu !== metin.zorunlu;
  const ayarKaydet = async () => {
    setBekle('ayar');
    try {
      await api.patch(`/yasal/admin/metinler/${metin.id}`, { ad, onay_tipi: tip, zorunlu: tip === 'onay' ? zorunlu : false });
      toast.success('Ayarlar kaydedildi');
      onYenile();
    } catch (e) { toast.error(hataMesaji(e, 'Kaydedilemedi')); } finally { setBekle(''); }
  };

  const yeniSurum = async () => {
    setBekle('yeni');
    try {
      await api.post(`/yasal/admin/metinler/${metin.id}/surumler`);
      toast.success('Yeni taslak oluşturuldu; yayındaki metinden kopyalandı');
      onYenile();
    } catch (e) { toast.error(hataMesaji(e, 'Oluşturulamadı')); } finally { setBekle(''); }
  };

  const taslakKaydet = async (sessiz = false) => {
    setBekle('kaydet');
    try {
      const r = await api.put(`/yasal/admin/surumler/${taslak.id}`, {
        icerik_html: taslak.icerik_html, degisiklik_ozeti: taslak.degisiklik_ozeti || '', yururluk_tarihi: taslak.yururluk_tarihi || '',
      });
      setTaslak(r.data);
      setKirli(false);
      if (!sessiz) toast.success('Taslak kaydedildi');
      return true;
    } catch (e) { toast.error(hataMesaji(e, 'Kaydedilemedi')); return false; } finally { setBekle(''); }
  };

  const dosyaYukle = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    if (kirli && !(await taslakKaydet(true))) return;
    const fd = new FormData();
    fd.append('dosya', f);
    setBekle('dosya');
    try {
      const r = await api.post(`/yasal/admin/surumler/${taslak.id}/dosya`, fd);
      setTaslak(r.data);
      toast.success(f.name.toLowerCase().endsWith('.docx') ? 'DOCX yüklendi, içerik editöre aktarıldı' : 'PDF eklendi');
    } catch (err) { toast.error(hataMesaji(err, 'Yüklenemedi')); } finally { setBekle(''); }
  };

  const dosyaKaldir = async () => {
    setBekle('dosya');
    try {
      await api.delete(`/yasal/admin/surumler/${taslak.id}/dosya`);
      setTaslak((t) => ({ ...t, dosya: null }));
    } catch (e) { toast.error(hataMesaji(e, 'Kaldırılamadı')); } finally { setBekle(''); }
  };

  const yayinla = async () => {
    setYayinOnay(false);
    if (kirli && !(await taslakKaydet(true))) return;
    setBekle('yayin');
    try {
      await api.post(`/yasal/admin/surumler/${taslak.id}/yayinla`);
      toast.success(`v${taslak.surum_no} yayımlandı`);
      onYenile();
    } catch (e) { toast.error(hataMesaji(e, 'Yayımlanamadı')); } finally { setBekle(''); }
  };

  const taslakSil = async () => {
    setSilOnay(false);
    try {
      await api.delete(`/yasal/admin/surumler/${taslak.id}`);
      toast.success('Taslak silindi');
      onYenile();
    } catch (e) { toast.error(hataMesaji(e, 'Silinemedi')); }
  };

  const surumGoster = async (s) => {
    try { setOnizleme((await api.get(`/yasal/admin/surumler/${s.id}`)).data); } catch (e) { toast.error(hataMesaji(e, 'Yüklenemedi')); }
  };

  const yerTutucuVar = (taslak?.icerik_html || '').includes(YER_TUTUCU);

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="sm" onClick={onGeri}><ArrowLeft className="h-4 w-4 mr-1" />Metinler</Button>
        {metin.yayinda && (
          <Link to={metinYolu(metin.public_yol)} target="_blank" className="ml-auto text-sm text-blue-600 inline-flex items-center gap-1 hover:underline">
            Herkese açık sayfa <ExternalLink className="h-3.5 w-3.5" />
          </Link>
        )}
      </div>

      <Card>
        <CardContent className="p-4 sm:p-5 space-y-4">
          <h2 className="font-semibold text-slate-800">Metin ayarları</h2>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="metin-ad">Metin adı</Label>
              <Input id="metin-ad" value={ad} onChange={(e) => setAd(e.target.value)} maxLength={120} />
              <p className="text-xs text-slate-500">Adres: {metinYolu(metin.public_yol)}</p>
            </div>
            <div className="space-y-3"><OnayAyarlari tip={tip} setTip={setTip} zorunlu={zorunlu} setZorunlu={setZorunlu} /></div>
          </div>
          {ayarKirli && (
            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
              <p className="text-xs text-amber-700 sm:flex-1">Onay tipi/zorunluluk değişikliği tüm kullanıcıların onay durumunu yeniden hesaplar.</p>
              <Button size="sm" onClick={ayarKaydet} disabled={bekle === 'ayar' || ad.trim().length < 2}>
                {bekle === 'ayar' ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <Save className="h-4 w-4 mr-1.5" />}Ayarları kaydet
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {taslak ? (
        <Card className="border-amber-300">
          <CardContent className="p-4 sm:p-5 space-y-4" data-testid="yasal-taslak">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-semibold text-slate-800">Taslak v{taslak.surum_no}</h2>
              <DurumRozeti durum="taslak" />
              {kirli && <span className="text-xs text-amber-700">Kaydedilmemiş değişiklik</span>}
            </div>
            <div className="grid gap-4 md:grid-cols-[1fr_200px]">
              <div className="space-y-1.5">
                <Label htmlFor="degisiklik-ozeti">Değişiklik özeti {taslak.surum_no > 1 && <span className="text-red-600">*</span>}</Label>
                <Textarea id="degisiklik-ozeti" rows={2} maxLength={1000} value={taslak.degisiklik_ozeti || ''}
                  placeholder="Kullanıcılara yeni sürümde gösterilecek kısa açıklama"
                  onChange={(e) => { setTaslak({ ...taslak, degisiklik_ozeti: e.target.value }); setKirli(true); }} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="yururluk">Yürürlük tarihi</Label>
                <Input id="yururluk" type="date" value={taslak.yururluk_tarihi || ''}
                  onChange={(e) => { setTaslak({ ...taslak, yururluk_tarihi: e.target.value }); setKirli(true); }} />
                <p className="text-xs text-slate-500">Boşsa yayın günü.</p>
              </div>
            </div>

            <YasalEditor value={taslak.icerik_html} onChange={(html) => { setTaslak((t) => ({ ...t, icerik_html: html })); setKirli(true); }} />
            {yerTutucuVar && (
              <p className="text-xs text-amber-700">Metin hâlâ "{YER_TUTUCU}" yer tutucusunu içeriyor. Hukuki içerik avukat tarafından hazırlanmalıdır.</p>
            )}

            <div className="flex flex-wrap items-center gap-2 rounded-md border border-dashed p-3">
              <Paperclip className="h-4 w-4 text-slate-500" />
              {taslak.dosya ? (
                <>
                  <button type="button" className="text-sm text-blue-600 underline truncate max-w-[60vw]"
                    onClick={() => dosyaIndir(api, `/yasal/admin/surumler/${taslak.id}/dosya`, taslak.dosya)}>{taslak.dosya}</button>
                  <Button variant="ghost" size="sm" onClick={dosyaKaldir} disabled={bekle === 'dosya'}><Trash2 className="h-4 w-4" /></Button>
                </>
              ) : <span className="text-sm text-slate-500">PDF ya da DOCX ekleyebilirsiniz (DOCX metni editöre aktarılır).</span>}
              <input ref={dosyaRef} type="file" accept=".pdf,.docx" className="hidden" onChange={dosyaYukle} />
              <Button variant="outline" size="sm" className="ml-auto" onClick={() => dosyaRef.current?.click()} disabled={bekle === 'dosya'}>
                {bekle === 'dosya' ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <Upload className="h-4 w-4 mr-1.5" />}Dosya yükle
              </Button>
            </div>

            <div className="flex flex-col-reverse sm:flex-row gap-2 sm:justify-end">
              <Button variant="ghost" className="text-red-600 sm:mr-auto" onClick={() => setSilOnay(true)}><Trash2 className="h-4 w-4 mr-1.5" />Taslağı sil</Button>
              <Button variant="outline" onClick={() => taslakKaydet()} disabled={!kirli || bekle === 'kaydet'}>
                {bekle === 'kaydet' ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <Save className="h-4 w-4 mr-1.5" />}Taslağı kaydet
              </Button>
              <Button onClick={() => setYayinOnay(true)} disabled={bekle === 'yayin'} data-testid="yasal-yayinla">
                {bekle === 'yayin' ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <Send className="h-4 w-4 mr-1.5" />}Yayınla
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center gap-3">
            <p className="text-sm text-slate-600 sm:flex-1">Yayındaki sürüm değiştirilemez. Değişiklik için yayındaki metinden kopyalanan yeni bir taslak oluşturun.</p>
            <Button onClick={yeniSurum} disabled={bekle === 'yeni'}>
              {bekle === 'yeni' ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <Plus className="h-4 w-4 mr-1.5" />}Yeni sürüm
            </Button>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardContent className="p-0">
          <h2 className="font-semibold text-slate-800 p-4 sm:p-5 pb-2">Sürümler</h2>
          <ul className="divide-y divide-slate-100">
            {metin.surumler.map((s) => (
              <li key={s.id} className="px-4 sm:px-5 py-3 flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-4">
                <div className="flex items-center gap-2 sm:w-36">
                  <span className="font-semibold text-slate-800">v{s.surum_no}</span>
                  <DurumRozeti durum={s.durum} />
                </div>
                <div className="text-sm text-slate-600 sm:flex-1 min-w-0">
                  <div>
                    {s.durum === 'taslak' ? `Son güncelleme ${tarihTR(s.updated_at, true)}` : `Yayın ${tarihTR(s.yayin_tarihi, true)} · yürürlük ${tarihTR(s.yururluk_tarihi)}`}
                  </div>
                  {s.degisiklik_ozeti && <div className="text-slate-500 truncate">{s.degisiklik_ozeti}</div>}
                </div>
                {s.durum !== 'taslak' && (
                  <Button variant="ghost" size="sm" className="self-start sm:self-auto" onClick={() => surumGoster(s)}><Eye className="h-4 w-4 mr-1.5" />Görüntüle</Button>
                )}
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <Dialog open={!!onizleme} onOpenChange={(o) => !o && setOnizleme(null)}>
        <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{metin.ad} — v{onizleme?.surum_no}</DialogTitle>
            <DialogDescription>{onizleme && `${DURUM_ADI[onizleme.durum]} · yayın ${tarihTR(onizleme.yayin_tarihi, true)}`}</DialogDescription>
          </DialogHeader>
          {onizleme?.dosya && (
            <button type="button" className="text-sm text-blue-600 underline self-start"
              onClick={() => dosyaIndir(api, `/yasal/admin/surumler/${onizleme.id}/dosya`, onizleme.dosya)}>{onizleme.dosya}</button>
          )}
          <YasalHtml html={onizleme?.icerik_html} />
        </DialogContent>
      </Dialog>

      <AlertDialog open={yayinOnay} onOpenChange={setYayinOnay}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>v{taslak?.surum_no} yayımlansın mı?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm text-slate-600">
                <p>Yayımlanan sürüm bir daha değiştirilemez; önceki sürüm arşive alınır.</p>
                {metin.onay_tipi === 'okundu' && <p>Tüm kullanıcılar bir sonraki girişte metni görüp "okundu" olarak işaretleyecek.</p>}
                {metin.onay_tipi === 'onay' && metin.zorunlu && <p className="font-medium text-red-700">Tüm kullanıcılar yeni sürümü onaylamadan uygulamayı kullanamayacak.</p>}
                {yerTutucuVar && <p className="font-medium text-amber-700">Uyarı: metin hâlâ avukat yer tutucusunu içeriyor.</p>}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Vazgeç</AlertDialogCancel>
            <AlertDialogAction onClick={yayinla} data-testid="yasal-yayinla-onay">Yayınla</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={silOnay} onOpenChange={setSilOnay}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Taslak silinsin mi?</AlertDialogTitle>
            <AlertDialogDescription>Taslak v{taslak?.surum_no} ve ekli dosyası silinir. Yayımlanmış sürümler etkilenmez.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Vazgeç</AlertDialogCancel>
            <AlertDialogAction onClick={taslakSil} className="bg-red-600 hover:bg-red-700">Sil</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

// ───────────────────────────────────────────── Onay raporu

function OnayRaporu({ metinler }) {
  const yayinlanan = metinler.filter((m) => m.onay_tipi !== 'yok' && m.surumler.some((s) => s.durum !== 'taslak'));
  const [metinId, setMetinId] = useState('');
  const [surumId, setSurumId] = useState('');
  const [firma, setFirma] = useState('__tum__');
  const [rapor, setRapor] = useState(null);
  const [liste, setListe] = useState('onaylamayan');
  const [yukleniyor, setYukleniyor] = useState(false);

  useEffect(() => { if (!metinId && yayinlanan[0]) setMetinId(yayinlanan[0].id); }, [yayinlanan, metinId]);
  const metin = metinler.find((m) => m.id === metinId);
  const surumler = metin ? metin.surumler.filter((s) => s.durum !== 'taslak') : [];

  useEffect(() => {
    if (!metinId) return;
    setYukleniyor(true);
    const p = new URLSearchParams({ metin_id: metinId });
    if (surumId) p.set('surum_id', surumId);
    if (firma !== '__tum__') p.set('firma', firma);
    api.get(`/yasal/admin/rapor?${p}`).then((r) => setRapor(r.data))
      .catch((e) => { setRapor(null); toast.error(hataMesaji(e, 'Rapor yüklenemedi')); })
      .finally(() => setYukleniyor(false));
  }, [metinId, surumId, firma]);

  const disari = async (bicim, params) => {
    try {
      await dosyaIndir(api, `/yasal/admin/disari-aktar?${new URLSearchParams({ bicim, ...params })}`, `kvkk-onaylari.${bicim}`);
    } catch { toast.error('Dışa aktarılamadı'); }
  };

  if (!yayinlanan.length) {
    return <p className="rounded-lg border bg-white p-4 text-sm text-slate-600">Onay gerektiren yayımlanmış metin yok.</p>;
  }
  const satirlar = rapor ? rapor[liste] : [];
  const okundu = metin?.onay_tipi === 'okundu';

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1.5">
          <Label>Metin</Label>
          <Select value={metinId} onValueChange={(v) => { setMetinId(v); setSurumId(''); }}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{yayinlanan.map((m) => <SelectItem key={m.id} value={m.id}>{m.ad}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label>Sürüm</Label>
          <Select value={surumId || '__yayinda__'} onValueChange={(v) => setSurumId(v === '__yayinda__' ? '' : v)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="__yayinda__">Yayındaki sürüm</SelectItem>
              {surumler.map((s) => <SelectItem key={s.id} value={s.id}>v{s.surum_no} ({DURUM_ADI[s.durum]})</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label>Firma</Label>
          <Select value={firma} onValueChange={setFirma}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="__tum__">Tüm firmalar</SelectItem>
              {(rapor?.firmalar || []).map((f) => <SelectItem key={f} value={f}>{f}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </div>

      {firma !== '__tum__' && (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => disari('pdf', { firma })}><FileDown className="h-4 w-4 mr-1.5" />{firma} — PDF</Button>
          <Button variant="outline" size="sm" onClick={() => disari('xlsx', { firma })}><FileSpreadsheet className="h-4 w-4 mr-1.5" />Excel</Button>
        </div>
      )}

      <div className="flex gap-2">
        {['onaylayan', 'onaylamayan'].map((k) => (
          <button key={k} type="button" onClick={() => setListe(k)}
            className={`flex-1 sm:flex-none rounded-full border px-3 py-1.5 text-sm ${liste === k ? 'bg-slate-800 text-white border-slate-800' : 'bg-white text-slate-700'}`}>
            {k === 'onaylayan' ? (okundu ? 'Okuyan' : 'Onaylayan') : (okundu ? 'Okumayan' : 'Onaylamayan')} ({rapor ? rapor[k].length : '…'})
          </button>
        ))}
      </div>

      {yukleniyor && <div className="flex justify-center py-6 text-slate-400"><Loader2 className="h-5 w-5 animate-spin" /></div>}
      {!yukleniyor && rapor && (
        <Card>
          <CardContent className="p-0">
            <ul className="divide-y divide-slate-100" data-testid="yasal-rapor-listesi">
              {satirlar.map((u) => (
                <li key={u.id} className="px-4 py-3 flex items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-slate-800 truncate">{u.ad}</p>
                    <p className="text-xs text-slate-500 truncate">{u.firma_adi || 'Firma yok'} · {u.email}</p>
                    {liste === 'onaylayan'
                      ? <p className="text-xs text-slate-600 mt-0.5">{u.tarih_tr} · IP {u.ip || '—'}</p>
                      : u.son_islem && <p className="text-xs text-slate-600 mt-0.5">Son işlem: {u.son_islem === 'geri_cekme' ? 'rıza geri çekildi' : `v${u.son_surum_no} ${u.son_islem}`}</p>}
                  </div>
                  <Button variant="ghost" size="sm" title="Kullanıcının onay kayıtları (PDF)" onClick={() => disari('pdf', { user_id: u.id })}>
                    <FileDown className="h-4 w-4" />
                  </Button>
                </li>
              ))}
              {!satirlar.length && <li className="px-4 py-6 text-center text-sm text-slate-500">Kayıt yok</li>}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

// ───────────────────────────────────────────── Sayfa

export default function YasalMetinlerAdminPage() {
  const [metinler, setMetinler] = useState(null);
  const [seciliId, setSeciliId] = useState(null);
  const [yeniAcik, setYeniAcik] = useState(false);

  const yukle = useCallback(async () => {
    try { setMetinler((await api.get('/yasal/admin/metinler')).data); } catch (e) { toast.error(hataMesaji(e, 'Metinler yüklenemedi')); }
  }, []);
  useEffect(() => { yukle(); }, [yukle]);

  const secili = metinler?.find((m) => m.id === seciliId);

  return (
    <Layout>
      <div className="max-w-5xl mx-auto space-y-5" data-testid="yasal-admin-sayfasi">
        <div className="flex items-start gap-3">
          <Scale className="h-7 w-7 text-indigo-600 shrink-0 mt-1" />
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-800">KVKK ve Yasal Metinler</h1>
            <p className="text-sm text-slate-500 mt-1">Sürümlü metinler, yayın ve kullanıcı onay kayıtları.</p>
          </div>
        </div>

        {!metinler && <div className="flex justify-center py-16 text-slate-400"><Loader2 className="h-6 w-6 animate-spin" /></div>}
        {metinler && (
          <Tabs defaultValue="metinler">
            <TabsList className="w-full sm:w-auto">
              <TabsTrigger value="metinler" className="flex-1 sm:flex-none"><FileText className="h-4 w-4 mr-1.5" />Metinler</TabsTrigger>
              <TabsTrigger value="rapor" className="flex-1 sm:flex-none">Onay raporu</TabsTrigger>
            </TabsList>
            <TabsContent value="metinler" className="mt-4">
              {secili ? (
                <MetinDetay metin={secili} onGeri={() => setSeciliId(null)} onYenile={yukle} />
              ) : (
                <div className="space-y-3">
                  <div className="grid gap-3 md:grid-cols-2">
                    {metinler.map((m) => <MetinKarti key={m.id} m={m} onClick={() => setSeciliId(m.id)} />)}
                  </div>
                  <Button variant="outline" onClick={() => setYeniAcik(true)}><Plus className="h-4 w-4 mr-1.5" />Yeni metin türü</Button>
                </div>
              )}
            </TabsContent>
            <TabsContent value="rapor" className="mt-4">
              <OnayRaporu metinler={metinler} />
            </TabsContent>
          </Tabs>
        )}
      </div>
      <YeniMetinDialog acik={yeniAcik} onKapat={() => setYeniAcik(false)}
        onOlustu={(m) => { setYeniAcik(false); yukle().then(() => setSeciliId(m.id)); }} />
    </Layout>
  );
}
