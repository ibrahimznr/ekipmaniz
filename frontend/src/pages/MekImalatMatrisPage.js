import React, { useEffect, useMemo, useState, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import Layout from '@/components/Layout';
import { cachedGet } from '@/services/offlineReadApi';
import OnbellekRozeti from '@/components/OnbellekRozeti';
import OnlineOnlyButton from '@/components/OnlineOnlyButton';
import { offlineAwareRequest } from '@/services/offlineAwareApi';
import { fotoYukleVeyaBekle, fotolariAyir } from '@/services/bekleyenFoto';
import { getLocalRecordsFor } from '@/services/offlineDB';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import { Camera, Check, X, Clock, Hash, CircleAlert, Wrench, Download, QrCode, Factory } from 'lucide-react';

const API = process.env.REACT_APP_BACKEND_URL;

const DURUM_META = {
  Baslanmadi:    { label: 'Başlanmadı',    cls: 'bg-slate-300 text-slate-800',    icon: Clock },
  Devam:         { label: 'Devam ediyor',  cls: 'bg-amber-400 text-amber-950',    icon: Wrench },
  Tamamlandi:    { label: 'Tamamlandı',    cls: 'bg-emerald-500 text-white',      icon: Check },
  KontrolEdildi: { label: 'Kontrol edildi',cls: 'bg-emerald-800 text-white',      icon: Check },
  Uygunsuz:      { label: 'Uygunsuz',      cls: 'bg-rose-600 text-white',         icon: CircleAlert },
};
const DURUM_SIRALI = ['Baslanmadi', 'Devam', 'Tamamlandi', 'KontrolEdildi', 'Uygunsuz'];

const authHeader = () => {
  const t = localStorage.getItem('token');
  return t ? { Authorization: `Bearer ${t}` } : {};
};

export default function MekImalatMatrisPage() {
  const [searchParams] = useSearchParams();
  const qrParam = searchParams.get('konum'); // "proje_id::blok_id::kat_kod"

  const [projeler, setProjeler] = useState([]);
  const [bloklar, setBloklar] = useState([]);
  const [kalemler, setKalemler] = useState([]);
  const [kayitlar, setKayitlar] = useState([]);
  const [projectId, setProjectId] = useState('');
  const [blokId, setBlokId] = useState('');
  const [grupFilter, setGrupFilter] = useState('__all__');
  const [loading, setLoading] = useState(false);

  // Sheet state
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetCtx, setSheetCtx] = useState(null); // {kat_kod, daire_no?, kalem, mevcut}
  const [sheetForm, setSheetForm] = useState({ durum: 'Tamamlandi', yuzde: 100, ekip: '', not: '', fotograflar: [] });
  const [savingSheet, setSavingSheet] = useState(false);

  useEffect(() => { loadProjects(); }, []);
  useEffect(() => { if (projectId) { loadBloks(); loadKalemler(); loadKayitlar(); } }, [projectId]);

  // QR deep link support
  useEffect(() => {
    if (!qrParam || !projectId) return;
    const parts = qrParam.split('::');
    // Expect either "projeId::blokId::katKod" (new) or just "blokId::katKod"
    let [pid, bid, kat] = parts.length === 3 ? parts : [projectId, parts[0], parts[1]];
    if (pid !== projectId) setProjectId(pid);
    setTimeout(() => setBlokId(bid), 100);
    if (bid && kat) {
      // Scroll to that row; sheet doesn't auto-open (user picks the kalem)
      setTimeout(() => {
        const row = document.querySelector(`[data-testid='matrix-row-${kat}']`);
        if (row) row.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 1200);
    }
  }, [qrParam, projectId]);

  const loadProjects = async () => {
    try {
      const r = await cachedGet('/api/projeler');
      setProjeler(r.data || []);
      if (r.data?.length) setProjectId(r.data[0].id);
    } catch (e) { toast.error('Projeler yüklenemedi'); }
  };
  const loadBloks = async () => {
    try {
      const r = await cachedGet('/api/mek/bloklar', { params: { proje_id: projectId } });
      setBloklar(r.data || []);
      if (!blokId && r.data?.length) setBlokId(r.data[0].id);
    } catch (e) { toast.error('Bloklar yüklenemedi'); }
  };
  const loadKalemler = async () => {
    try {
      const r = await cachedGet('/api/mek-imalat/is-kalemleri', { params: { proje_id: projectId } });
      setKalemler(r.data || []);
    } catch (e) { toast.error('İş kalemleri yüklenemedi'); }
  };
  const loadKayitlar = async () => {
    setLoading(true);
    try {
      const r = await cachedGet('/api/mek-imalat/kayitlar', { params: { proje_id: projectId } });
      let liste = Array.isArray(r.data) ? [...r.data] : [];
      // Çevrimdışı girilip henüz gönderilmemiş ilerlemeler (yalnızca bu kullanıcı+firma) üstüne yazılır
      try {
        const yereller = await getLocalRecordsFor('mek_imalat_kayit');
        for (const lr of yereller) {
          const d = lr.data || {};
          if (d.proje_id !== projectId) continue;
          const ayni = (x) => x.blok_id === d.blok_id && x.is_kalemi_id === d.is_kalemi_id &&
            (x.kat_kod || null) === (d.kat_kod || null) && (x.daire_no || null) === (d.daire_no || null);
          const yeni = { ...(liste.find(ayni) || {}), ...d, _localStatus: lr.status || 'pending' };
          liste = [...liste.filter((x) => !ayni(x)), yeni];
        }
      } catch { /* noop */ }
      setKayitlar(liste);
    } catch (e) { toast.error('Kayıtlar yüklenemedi'); }
    finally { setLoading(false); }
  };

  const activeBlok = useMemo(() => bloklar.find(b => b.id === blokId), [bloklar, blokId]);
  const katlar = useMemo(() => {
    const ks = (activeBlok?.katlar || []).slice().sort((a, b) => (b.sira || 0) - (a.sira || 0));
    return ks;
  }, [activeBlok]);

  const kalemlerFilt = useMemo(() => {
    const flt = kalemler.filter(k => k.aktif);
    return grupFilter === '__all__' ? flt : flt.filter(k => k.grup === grupFilter);
  }, [kalemler, grupFilter]);

  const gruplar = useMemo(() => Array.from(new Set(kalemler.map(k => k.grup))), [kalemler]);

  const kayitFind = (kat_kod, daire_no, is_kalemi_id) =>
    kayitlar.find(r =>
      r.blok_id === blokId &&
      (r.is_kalemi_id === is_kalemi_id) &&
      (r.kat_kod || null) === (kat_kod || null) &&
      (r.daire_no || null) === (daire_no || null)
    );

  const daireHucreSummary = (kat_kod, kalem) => {
    const daireler = (activeBlok?.daireler || []).filter(d => d.kat_kod === kat_kod);
    if (daireler.length === 0) return null;
    const bittiCount = daireler.filter(d => {
      const k = kayitFind(kat_kod, d.daire_no, kalem.id);
      return k && (k.durum === 'Tamamlandi' || k.durum === 'KontrolEdildi');
    }).length;
    return { total: daireler.length, done: bittiCount };
  };

  const openSheet = (kat_kod, kalem, daire_no = null) => {
    const mevcut = kayitFind(kat_kod, daire_no, kalem.id);
    setSheetCtx({ kat_kod, daire_no, kalem, mevcut });
    setSheetForm({
      durum: mevcut?.durum || 'Tamamlandi',
      yuzde: mevcut?.yuzde ?? 100,
      ekip: mevcut?.ekip_veya_taseron || '',
      not: mevcut?.not || mevcut?.not_alan || '',
      fotograflar: mevcut?.fotograflar || [],
    });
    setSheetOpen(true);
  };

  const uploadFoto = async (file) => {
    try {
      // Çevrimdışıysa fotoğraf cihazda bekler, kayıtla birlikte kuyruğa girer
      const foto = await fotoYukleVeyaBekle('/mek-imalat/kayitlar/upload-foto', file);
      if (foto._bekleyen) toast.info('Çevrimdışı: fotoğraf internet gelince yüklenecek');
      setSheetForm(f => ({ ...f, fotograflar: [...(f.fotograflar || []), foto].slice(0, 6) }));
    } catch (e) { toast.error('Foto yüklenemedi'); }
  };

  const saveSheet = async () => {
    if (!sheetCtx) return;
    setSavingSheet(true);
    try {
      const { yuklenmis, files } = fotolariAyir(sheetForm.fotograflar, {
        uploadUrl: '/mek-imalat/kayitlar/upload-foto', field: 'fotograflar',
      });
      const kalemKod = `${blokId}|${sheetCtx.kat_kod || ''}|${sheetCtx.daire_no || ''}|${sheetCtx.kalem.id}`;
      const sonuc = await offlineAwareRequest({
        method: 'POST',
        url: '/mek-imalat/kayitlar',
        entity: 'mek_imalat_kayit',
        action: 'upsert',
        files,
        data: {
        // Hücre başına sabit kimlik: aynı hücreye çevrimdışı birden fazla giriş tek işlemde birleşir
        id: `imalat:${kalemKod}`,
        proje_id: projectId,
        blok_id: blokId,
        kat_kod: sheetCtx.kat_kod,
        daire_no: sheetCtx.daire_no,
        is_kalemi_id: sheetCtx.kalem.id,
        durum: sheetForm.durum,
        yuzde: sheetForm.yuzde,
        tarih: new Date().toISOString().slice(0, 10),
        ekip_veya_taseron: sheetForm.ekip,
        not: sheetForm.not,
        fotograflar: yuklenmis,
        },
      });
      toast.success(sonuc.queued ? 'Çevrimdışı kaydedildi — internet gelince gönderilecek' : 'Kayıt güncellendi');
      setSheetOpen(false);
      loadKayitlar();
    } catch (e) { toast.error(e.response?.data?.detail || 'Kaydetme hatası'); }
    finally { setSavingSheet(false); }
  };

  const hucreClass = (kay, summary) => {
    if (summary) {
      // Daire-seviye hücre: daire tamam oranına göre renk
      const pct = summary.total ? Math.round(summary.done / summary.total * 100) : 0;
      if (pct >= 100) return 'bg-emerald-500 text-white';
      if (pct >= 50)  return 'bg-emerald-200 text-emerald-900';
      if (pct > 0)    return 'bg-amber-200 text-amber-900';
      return 'bg-slate-100 text-slate-500';
    }
    if (!kay) return 'bg-slate-100 text-slate-500';
    return DURUM_META[kay.durum]?.cls || 'bg-slate-100';
  };

  const printQR = async () => {
    if (!blokId) return;
    const r = await fetch(`${API}/api/mek-imalat/qr-etiketleri?blok_id=${blokId}`, { headers: authHeader() });
    if (!r.ok) return toast.error('QR PDF alınamadı');
    const b = await r.blob(); const u = URL.createObjectURL(b);
    const a = document.createElement('a'); a.href = u; a.download = `qr-${activeBlok?.blok_adi || blokId}.pdf`;
    document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(u);
  };

  return (
    <Layout>
      <div className="p-3 sm:p-6 space-y-3" data-testid="imalat-matris-page">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold flex items-center gap-2"><Factory className="h-5 w-5 text-cyan-700" />İmalat Matrisi</h1>
            <OnbellekRozeti />
            <p className="text-xs text-muted-foreground">Vaziyet A3'ünü telefona taşıdık; hücreye dokun, iki adımda durum gir.</p>
          </div>
          <OnlineOnlyButton variant="outline" size="sm" onClick={printQR} disabled={!blokId} data-testid="print-qr-btn"><QrCode className="h-4 w-4 mr-1" />QR Etiket</OnlineOnlyButton>
        </div>

        <Card>
          <CardContent className="pt-3 grid grid-cols-1 sm:grid-cols-3 gap-2">
            <Select value={projectId} onValueChange={setProjectId}>
              <SelectTrigger data-testid="matris-proje"><SelectValue placeholder="Proje" /></SelectTrigger>
              <SelectContent>{projeler.map(p => <SelectItem key={p.id} value={p.id}>{p.proje_adi || p.adi || p.ad}</SelectItem>)}</SelectContent>
            </Select>
            <Select value={blokId} onValueChange={setBlokId}>
              <SelectTrigger data-testid="matris-blok"><SelectValue placeholder="Blok" /></SelectTrigger>
              <SelectContent>{bloklar.map(b => <SelectItem key={b.id} value={b.id}>{b.blok_adi}</SelectItem>)}</SelectContent>
            </Select>
            <Select value={grupFilter} onValueChange={setGrupFilter}>
              <SelectTrigger data-testid="matris-grup"><SelectValue placeholder="Grup" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="__all__">Tüm Gruplar</SelectItem>
                {gruplar.map(g => <SelectItem key={g} value={g}>{g}</SelectItem>)}
              </SelectContent>
            </Select>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center justify-between">
              <span>{activeBlok?.blok_adi || 'Blok'} — {katlar.length} kat × {kalemlerFilt.length} iş kalemi</span>
              <div className="flex gap-1 text-[10px]">
                {DURUM_SIRALI.map(k => (
                  <span key={k} className={`px-1.5 py-0.5 rounded ${DURUM_META[k].cls}`}>{DURUM_META[k].label}</span>
                ))}
              </div>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {loading ? <p>Yükleniyor…</p> : katlar.length === 0 ? (
              <p className="text-sm text-muted-foreground">Bu bloğa kat tanımlı değil. "Bloklar" sayfasından ekleyin.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full border-collapse" data-testid="matris-table">
                  <thead>
                    <tr>
                      <th className="sticky left-0 z-10 bg-white border p-1 text-xs min-w-[72px]">Kat</th>
                      {kalemlerFilt.map(k => (
                        <th key={k.id} className="border p-1 text-[10px] font-medium whitespace-normal align-bottom" style={{ writingMode: 'vertical-lr', transform: 'rotate(180deg)', minHeight: 110, minWidth: 28 }}>
                          <span title={k.ad}>{k.ad}</span>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {katlar.map(kat => (
                      <tr key={kat.kod} data-testid={`matrix-row-${kat.kod}`}>
                        <th className="sticky left-0 z-10 bg-white border p-1 text-xs font-bold text-slate-700">
                          {kat.kod}<div className="text-[10px] font-normal text-slate-500">{kat.ad}</div>
                        </th>
                        {kalemlerFilt.map(kalem => {
                          const isDaireSeviye = kalem.uygulama_seviyesi === 'daire';
                          const summary = isDaireSeviye ? daireHucreSummary(kat.kod, kalem) : null;
                          const kay = kayitFind(kat.kod, null, kalem.id);
                          const cls = hucreClass(kay, summary);
                          const label = summary ? `${summary.done}/${summary.total}` : (kay?.yuzde != null ? `%${kay.yuzde}` : '');
                          return (
                            <td key={kalem.id} className={`border p-0`}>
                              <button
                                onClick={() => {
                                  if (isDaireSeviye && (activeBlok?.daireler || []).some(d => d.kat_kod === kat.kod)) {
                                    // Pick first daire for sheet, or let user pick
                                    const firstDaire = (activeBlok?.daireler || []).find(d => d.kat_kod === kat.kod);
                                    openSheet(kat.kod, kalem, firstDaire?.daire_no);
                                  } else {
                                    openSheet(kat.kod, kalem, null);
                                  }
                                }}
                                className={`w-full h-10 ${cls} hover:ring-2 hover:ring-cyan-500 transition flex items-center justify-center text-[10px] font-semibold`}
                                data-testid={`cell-${kat.kod}-${kalem.id}`}
                              >
                                {label}
                              </button>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Sheet Dialog */}
        <Dialog open={sheetOpen} onOpenChange={setSheetOpen}>
          <DialogContent className="max-w-lg" data-testid="imalat-sheet">
            <DialogHeader>
              <DialogTitle className="text-base">
                {sheetCtx?.kalem?.ad}
                <div className="text-xs text-muted-foreground font-normal mt-1">
                  {activeBlok?.blok_adi} • Kat {sheetCtx?.kat_kod}
                  {sheetCtx?.daire_no && <> • Daire {sheetCtx.daire_no}</>}
                </div>
              </DialogTitle>
            </DialogHeader>

            {/* Daire seçici (daire-seviye kalem) */}
            {sheetCtx?.kalem?.uygulama_seviyesi === 'daire' && (activeBlok?.daireler || []).some(d => d.kat_kod === sheetCtx.kat_kod) && (
              <div>
                <Label>Daire</Label>
                <div className="flex flex-wrap gap-1 mt-1">
                  {(activeBlok?.daireler || []).filter(d => d.kat_kod === sheetCtx.kat_kod).map(d => (
                    <Badge key={d.daire_no}
                      className={`cursor-pointer ${sheetCtx.daire_no === d.daire_no ? 'bg-cyan-700 text-white' : 'bg-slate-100 text-slate-700'}`}
                      onClick={() => {
                        const mevcut = kayitFind(sheetCtx.kat_kod, d.daire_no, sheetCtx.kalem.id);
                        setSheetCtx(c => ({ ...c, daire_no: d.daire_no, mevcut }));
                        setSheetForm({
                          durum: mevcut?.durum || 'Tamamlandi',
                          yuzde: mevcut?.yuzde ?? 100,
                          ekip: mevcut?.ekip_veya_taseron || '',
                          not: mevcut?.not || mevcut?.not_alan || '',
                          fotograflar: mevcut?.fotograflar || [],
                        });
                      }}
                      data-testid={`sheet-daire-${d.daire_no}`}
                    >
                      {d.daire_no}
                    </Badge>
                  ))}
                </div>
              </div>
            )}

            <div>
              <Label>Durum</Label>
              <div className="grid grid-cols-5 gap-1 mt-1">
                {DURUM_SIRALI.map(k => {
                  const m = DURUM_META[k];
                  const Icon = m.icon;
                  const active = sheetForm.durum === k;
                  return (
                    <button
                      key={k}
                      onClick={() => setSheetForm(f => ({ ...f, durum: k, yuzde: k === 'Tamamlandi' || k === 'KontrolEdildi' ? 100 : (k === 'Baslanmadi' ? 0 : (f.yuzde || 50)) }))}
                      className={`p-2 rounded text-[11px] font-semibold flex flex-col items-center gap-0.5 ${active ? `${m.cls} ring-2 ring-offset-1 ring-cyan-600` : 'bg-slate-100 text-slate-700'}`}
                      data-testid={`sheet-durum-${k}`}
                    >
                      <Icon className="h-3 w-3" />
                      {m.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <Label>Yüzde</Label>
                <Input type="number" min="0" max="100" value={sheetForm.yuzde} onChange={e => setSheetForm(f => ({ ...f, yuzde: parseInt(e.target.value) || 0 }))} data-testid="sheet-yuzde" />
              </div>
              <div>
                <Label>Ekip/Taşeron</Label>
                <Input list="ekip-list" value={sheetForm.ekip} onChange={e => setSheetForm(f => ({ ...f, ekip: e.target.value }))} placeholder="Ör: Çelik Mekanik" data-testid="sheet-ekip" />
                <datalist id="ekip-list">
                  {Array.from(new Set(kayitlar.map(r => r.ekip_veya_taseron).filter(Boolean))).map(e => <option key={e} value={e} />)}
                </datalist>
              </div>
            </div>

            <div>
              <Label>Not</Label>
              <Textarea rows={2} value={sheetForm.not} onChange={e => setSheetForm(f => ({ ...f, not: e.target.value }))} data-testid="sheet-not" />
            </div>

            <div>
              <Label className="flex items-center gap-1"><Camera className="h-3 w-3" />Fotoğraflar ({(sheetForm.fotograflar || []).length}/6)</Label>
              <Input type="file" accept="image/*" capture="environment" onChange={e => { if (e.target.files?.[0]) uploadFoto(e.target.files[0]); e.target.value = ''; }} data-testid="sheet-foto-input" />
              <div className="flex flex-wrap gap-1 mt-1">
                {(sheetForm.fotograflar || []).map((f, i) => (
                  <div key={i} className="relative w-14 h-14 border rounded bg-slate-100 text-[9px] flex items-center justify-center">
                    foto {i + 1}
                    <button onClick={() => setSheetForm(sf => ({ ...sf, fotograflar: sf.fotograflar.filter((_, idx) => idx !== i) }))} className="absolute -top-1 -right-1 bg-red-600 text-white rounded-full h-4 w-4 flex items-center justify-center"><X className="h-3 w-3" /></button>
                  </div>
                ))}
              </div>
            </div>

            {sheetCtx?.mevcut?.gecmis?.length > 0 && (
              <details className="text-xs">
                <summary className="cursor-pointer text-slate-500">Geçmiş ({sheetCtx.mevcut.gecmis.length})</summary>
                <div className="mt-1 space-y-1 max-h-32 overflow-y-auto">
                  {sheetCtx.mevcut.gecmis.slice().reverse().map((g, i) => (
                    <div key={i} className="border-l-2 border-slate-300 pl-2">
                      {new Date(g.tarih).toLocaleString('tr-TR')} — {g.kullanici || 'bilinmiyor'}: {g.eski_durum || '—'} → <b>{DURUM_META[g.yeni_durum]?.label || g.yeni_durum}</b> (%{g.yuzde ?? 0})
                    </div>
                  ))}
                </div>
              </details>
            )}

            <DialogFooter>
              <Button variant="outline" onClick={() => setSheetOpen(false)} disabled={savingSheet}>İptal</Button>
              <Button onClick={saveSheet} disabled={savingSheet} data-testid="sheet-save">{savingSheet ? 'Kaydediliyor…' : 'Kaydet'}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </Layout>
  );
}
