import React, { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import Layout from '@/components/Layout';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { Truck, FileText, FlaskConical, AlertTriangle, CheckCircle2, Download, Upload, Plus, Trash2 } from 'lucide-react';

const API = process.env.REACT_APP_BACKEND_URL;
const authHeader = () => ({ Authorization: `Bearer ${localStorage.getItem('token') || ''}` });

export default function MekSevkiyatPage() {
  const [tab, setTab] = useState('sevkiyat');
  const [projects, setProjects] = useState([]);
  const [projeId, setProjeId] = useState('');
  const [sevkiyatlar, setSevkiyatlar] = useState([]);
  const [numuneler, setNumuneler] = useState([]);
  const [dosyalar, setDosyalar] = useState([]);
  const [kalemlerByDosya, setKalemlerByDosya] = useState({});

  // Sevkiyat modal
  const [sevModalOpen, setSevModalOpen] = useState(false);
  const [sevDraft, setSevDraft] = useState(null);
  const [validateResult, setValidateResult] = useState(null);

  // Numune modal
  const [numModalOpen, setNumModalOpen] = useState(false);
  const [numDraft, setNumDraft] = useState(null);
  const [selectedSevForNumune, setSelectedSevForNumune] = useState(null);

  useEffect(() => {
    fetch(`${API}/api/projeler`, { headers: authHeader() })
      .then(r => r.json()).then(d => {
        const list = Array.isArray(d) ? d : [];
        setProjects(list);
        if (list.length && !projeId) setProjeId(list[0].id);
      }).catch(() => {});
    // eslint-disable-next-line
  }, []);

  useEffect(() => {
    if (!projeId) return;
    reloadAll();
    // eslint-disable-next-line
  }, [projeId]);

  const reloadAll = async () => {
    try {
      const [s, n, d] = await Promise.all([
        fetch(`${API}/api/mek/sevkiyatlar?proje_id=${projeId}`, { headers: authHeader() }).then(r => r.json()),
        fetch(`${API}/api/mek/numuneler?proje_id=${projeId}`, { headers: authHeader() }).then(r => r.json()),
        fetch(`${API}/api/mek/onay-dosyalari?proje_id=${projeId}`, { headers: authHeader() }).then(r => r.json()),
      ]);
      setSevkiyatlar(Array.isArray(s) ? s : []);
      setNumuneler(Array.isArray(n) ? n : []);
      setDosyalar(Array.isArray(d) ? d : []);
    } catch (e) { toast.error('Veriler yüklenemedi'); }
  };

  const loadKalemler = async (dosyaId) => {
    if (kalemlerByDosya[dosyaId]) return kalemlerByDosya[dosyaId];
    try {
      const r = await fetch(`${API}/api/mek/onay-dosyalari/${dosyaId}`, { headers: authHeader() });
      const detail = await r.json();
      const kalemler = detail.kalemler || [];
      setKalemlerByDosya(m => ({ ...m, [dosyaId]: kalemler }));
      return kalemler;
    } catch { return []; }
  };

  const allKalemler = useMemo(() => {
    const out = [];
    Object.values(kalemlerByDosya).forEach(ks => ks.forEach(k => out.push(k)));
    return out;
  }, [kalemlerByDosya]);

  // Preload kalemler for all dosyalar when they load
  useEffect(() => {
    if (!dosyalar.length) return;
    dosyalar.forEach(d => loadKalemler(d.id));
    // eslint-disable-next-line
  }, [dosyalar]);

  // ---------- Sevkiyat ----------
  const openSevModal = () => {
    setSevDraft({
      proje_id: projeId,
      tarih: new Date().toISOString().slice(0, 10),
      irsaliye_no: '',
      onay_kalemi_id: '',
      marka_sira: '',
      miktar: 1,
      birim: 'adet',
      parti_lot_no: '',
      teslim_alan: '',
      kabul_durumu: 'Kabul',
      aciklama: '',
    });
    setValidateResult(null);
    setSevModalOpen(true);
  };

  const validateMarka = async (draft) => {
    if (!draft.onay_kalemi_id || !draft.marka_sira) { setValidateResult(null); return; }
    try {
      const r = await fetch(`${API}/api/mek/sevkiyatlar/validate`, {
        method: 'POST', headers: { ...authHeader(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ onay_kalemi_id: draft.onay_kalemi_id, marka_sira: Number(draft.marka_sira), teslim_tarihi: draft.tarih }),
      });
      const j = await r.json();
      setValidateResult(j);
    } catch { setValidateResult(null); }
  };

  useEffect(() => { if (sevDraft) validateMarka(sevDraft); // eslint-disable-next-line
  }, [sevDraft?.onay_kalemi_id, sevDraft?.marka_sira, sevDraft?.tarih]);

  const saveSevkiyat = async () => {
    if (!sevDraft?.irsaliye_no || !sevDraft?.onay_kalemi_id || !sevDraft?.marka_sira) {
      toast.error('İrsaliye no, kalem ve marka seçilmeli'); return;
    }
    const hasRed = (validateResult?.uyarilar || []).some(u => u.tip === 'red');
    if (hasRed && !window.confirm('Uyarılar var. Yine de kaydetmek istiyor musunuz?')) return;
    try {
      const body = { ...sevDraft, marka_sira: Number(sevDraft.marka_sira), miktar: Number(sevDraft.miktar) };
      const r = await fetch(`${API}/api/mek/sevkiyatlar`, {
        method: 'POST', headers: { ...authHeader(), 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.detail || 'Kaydedilemedi');
      toast.success('Sevkiyat kaydedildi');
      setSevModalOpen(false);
      reloadAll();
    } catch (e) { toast.error(e.message); }
  };

  const updateSevkiyatDurum = async (sid, durum) => {
    try {
      await fetch(`${API}/api/mek/sevkiyatlar/${sid}`, {
        method: 'PUT', headers: { ...authHeader(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ kabul_durumu: durum }),
      });
      toast.success('Durum güncellendi');
      reloadAll();
    } catch { toast.error('Hata'); }
  };

  const deleteSevkiyat = async (sid) => {
    if (!window.confirm('Sevkiyat silinsin mi?')) return;
    await fetch(`${API}/api/mek/sevkiyatlar/${sid}`, { method: 'DELETE', headers: authHeader() });
    reloadAll();
  };

  const uploadFoto = async (sid, file, tur) => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('tur', tur || 'diger');
    await fetch(`${API}/api/mek/sevkiyatlar/${sid}/foto`, { method: 'POST', headers: authHeader(), body: fd });
    toast.success('Fotoğraf yüklendi');
    reloadAll();
  };

  // ---------- Numune ----------
  const openNumModal = (sev) => {
    setSelectedSevForNumune(sev);
    setNumDraft({
      sevkiyat_id: sev.id,
      numune_tarihi: new Date().toISOString().slice(0, 10),
      alinan_miktar: 1,
      alinan_birim: sev.birim || 'adet',
      muhur_no: '',
      sahit_var: false,
      sahit_saklama: '',
      laboratuvar_adi: '',
      gonderim_tarihi: '',
      istenen_deneyler_text: '',
    });
    setNumModalOpen(true);
  };

  const saveNumune = async () => {
    if (!numDraft?.sevkiyat_id || !numDraft.numune_tarihi) { toast.error('Numune tarihi gerekli'); return; }
    const body = {
      sevkiyat_id: numDraft.sevkiyat_id,
      numune_tarihi: numDraft.numune_tarihi,
      alinan_miktar: Number(numDraft.alinan_miktar) || null,
      alinan_birim: numDraft.alinan_birim,
      muhur_no: numDraft.muhur_no,
      sahit_var: !!numDraft.sahit_var,
      sahit_saklama: numDraft.sahit_saklama,
      laboratuvar_adi: numDraft.laboratuvar_adi,
      gonderim_tarihi: numDraft.gonderim_tarihi || null,
      istenen_deneyler: (numDraft.istenen_deneyler_text || '').split(',').map(s => s.trim()).filter(Boolean),
    };
    try {
      const r = await fetch(`${API}/api/mek/numuneler`, {
        method: 'POST', headers: { ...authHeader(), 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.detail || 'Hata');
      toast.success('Numune kaydedildi');
      setNumModalOpen(false);
      reloadAll();
    } catch (e) { toast.error(e.message); }
  };

  const updateNumuneSonuc = async (nid, sonuc) => {
    await fetch(`${API}/api/mek/numuneler/${nid}`, {
      method: 'PUT', headers: { ...authHeader(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ sonuc }),
    });
    reloadAll();
  };

  const deleteNumune = async (nid) => {
    if (!window.confirm('Numune silinsin mi?')) return;
    await fetch(`${API}/api/mek/numuneler/${nid}`, { method: 'DELETE', headers: authHeader() });
    reloadAll();
  };

  const uploadRapor = async (nid, file) => {
    const fd = new FormData();
    fd.append('file', file);
    await fetch(`${API}/api/mek/numuneler/${nid}/rapor`, { method: 'POST', headers: authHeader(), body: fd });
    toast.success('Rapor yüklendi');
    reloadAll();
  };

  const downloadTutanak = async (nid) => {
    const r = await fetch(`${API}/api/mek/numuneler/${nid}/tutanak`, { headers: authHeader() });
    if (!r.ok) { toast.error('Tutanak üretilemedi'); return; }
    const b = await r.blob();
    const url = URL.createObjectURL(b);
    const a = document.createElement('a'); a.href = url; a.download = `numune-tutanagi-${nid.slice(0, 8)}.pdf`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  const viewRapor = async (nid) => {
    const r = await fetch(`${API}/api/mek/numuneler/${nid}/rapor`, { headers: authHeader() });
    if (!r.ok) { toast.error('Rapor bulunamadı'); return; }
    const b = await r.blob();
    const url = URL.createObjectURL(b);
    window.open(url, '_blank', 'noopener');
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  };

  const redToNcr = async (nid) => {
    if (!window.confirm("Numune sonucu 'Uygun değil'. Sevkiyat Red edilip uygunsuzluk kaydı açılsın mı?")) return;
    try {
      const r = await fetch(`${API}/api/mek/numuneler/${nid}/red-ncr`, {
        method: 'POST', headers: authHeader(),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.detail || 'Hata');
      toast.success(j.msg || `Uygunsuzluk açıldı (${j.ncr_id?.slice(0, 8)})`);
      reloadAll();
    } catch (e) { toast.error(e.message); }
  };

  // ---------- Render ----------
  const kalemOptions = useMemo(() => {
    return allKalemler.map(k => ({
      id: k.id,
      label: `${k.sira_no || ''}. ${k.malzeme_cinsi}`,
      markalar: (k.markalar || []).map(m => ({
        sira: m.sira, label: `${m.sira}. ${m.marka || '-'} — ${m.firma_unvani || '-'}`,
        durum: m.durum, belge: m.belge_gecerlilik_tarihi,
      })),
    }));
  }, [allKalemler]);

  const currentDraftKalem = kalemOptions.find(k => k.id === sevDraft?.onay_kalemi_id);

  const kabulBadge = (d) => {
    const cls = d === 'Kabul' ? 'bg-emerald-100 text-emerald-800'
      : d === 'Sartli' ? 'bg-amber-100 text-amber-800'
      : 'bg-red-100 text-red-800';
    return <Badge className={cls}>{d === 'Sartli' ? 'Şartlı' : d}</Badge>;
  };

  const belgeKontrolBadge = (s) => {
    if (s === 'Gecerli') return <Badge className="bg-emerald-100 text-emerald-800">Belge geçerli</Badge>;
    if (s === 'Dolmus') return <Badge className="bg-red-100 text-red-800">Belge dolmuş</Badge>;
    if (s === 'OnaysizMarka') return <Badge className="bg-red-100 text-red-800">Onaysız marka</Badge>;
    if (s === 'OnayKalemiYok') return <Badge className="bg-amber-100 text-amber-800">Onay kalemi yok</Badge>;
    return <Badge className="bg-slate-100 text-slate-700">Belge yok/bilinmiyor</Badge>;
  };

  const sonucBadge = (s) => {
    if (s === 'Uygun') return <Badge className="bg-emerald-100 text-emerald-800">Uygun</Badge>;
    if (s === 'UygunDegil') return <Badge className="bg-red-100 text-red-800">Uygun değil</Badge>;
    return <Badge className="bg-amber-100 text-amber-800">Bekleniyor</Badge>;
  };

  return (
    <Layout>
      <div className="p-4 sm:p-6 space-y-4 max-w-7xl mx-auto">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Truck className="h-6 w-6 text-indigo-700" /> Sevkiyat, Numune ve Laboratuvar
          </h1>
          <Select value={projeId} onValueChange={setProjeId}>
            <SelectTrigger className="w-72 max-md:w-full" data-testid="sev-proje-select"><SelectValue placeholder="Proje" /></SelectTrigger>
            <SelectContent>
              {projects.map(p => <SelectItem key={p.id} value={p.id}>{p.adi}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>

        <div className="flex gap-2 border-b max-md:gap-0">
          <button onClick={() => setTab('sevkiyat')} data-testid="tab-sevkiyat"
            className={`px-4 py-2 text-sm font-medium border-b-2 max-md:min-h-dokunma max-md:flex-1 max-md:px-2 ${tab === 'sevkiyat' ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-slate-600'}`}>
            Sevkiyatlar ({sevkiyatlar.length})
          </button>
          <button onClick={() => setTab('numune')} data-testid="tab-numune"
            className={`px-4 py-2 text-sm font-medium border-b-2 max-md:min-h-dokunma max-md:flex-1 max-md:px-2 ${tab === 'numune' ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-slate-600'}`}>
            Numune / Laboratuvar ({numuneler.length})
          </button>
        </div>

        {tab === 'sevkiyat' && (
          <>
            <div className="flex justify-end">
              <Button className="max-md:w-full" onClick={openSevModal} data-testid="btn-yeni-sevkiyat">
                <Plus className="h-4 w-4 mr-1" /> Yeni Sevkiyat
              </Button>
            </div>
            {sevkiyatlar.length === 0 && <Card><CardContent className="p-6 text-center text-sm text-slate-500">Henüz sevkiyat yok.</CardContent></Card>}
            <div className="space-y-2">
              {sevkiyatlar.map(s => (
                <Card key={s.id} data-testid={`sev-card-${s.id}`}>
                  <CardContent className="p-4">
                    <div className="flex flex-wrap items-center gap-3 justify-between">
                      <div className="flex-1 min-w-[260px] max-md:min-w-0 max-md:basis-full">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold">{s.marka || (s.metraj ? `${s.metraj.malzeme}${s.metraj.cap ? ` ${s.metraj.cap}` : ''}` : '-')}</span>
                          {s.metraj ? (
                            <span className="text-xs max-md:text-sm text-slate-500">(Metraj saha · {s.metraj.ortak_depo ? 'Ortak depo' : `${s.metraj.blok_tipi} Blok`})</span>
                          ) : (
                            <span className="text-xs max-md:text-sm text-slate-500">({s.firma_unvani || '-'})</span>
                          )}
                          {kabulBadge(s.kabul_durumu)}
                          {belgeKontrolBadge(s.belge_kontrolu)}
                        </div>
                        <div className="text-xs max-md:text-sm text-slate-600 mt-1">
                          İrsaliye: <b>{s.irsaliye_no}</b> · {s.tarih?.slice(0, 10)} · {s.miktar} {s.birim}
                          {s.parti_lot_no && <> · Lot: {s.parti_lot_no}</>}
                          {s.teslim_alan && <> · Teslim alan: {s.teslim_alan}</>}
                        </div>
                      </div>
                      <div className="flex gap-1 flex-wrap max-md:w-full max-md:gap-2">
                        <Select value={s.kabul_durumu} onValueChange={(v) => updateSevkiyatDurum(s.id, v)}>
                          <SelectTrigger className="w-28 h-8 text-xs max-md:text-sm" aria-label="Kabul durumu"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="Kabul">Kabul</SelectItem>
                            <SelectItem value="Sartli">Şartlı</SelectItem>
                            <SelectItem value="Red">Red</SelectItem>
                          </SelectContent>
                        </Select>
                        <label className="inline-flex items-center gap-1 text-xs bg-slate-100 hover:bg-slate-200 px-2 py-1 rounded cursor-pointer max-md:min-h-dokunma max-md:px-3 max-md:text-sm">
                          <Upload className="h-3 w-3" /> Foto
                          <input type="file" accept="image/*" className="hidden"
                            onChange={(e) => e.target.files?.[0] && uploadFoto(s.id, e.target.files[0], 'irsaliye')} />
                        </label>
                        <Button size="sm" variant="outline" onClick={() => openNumModal(s)} data-testid={`btn-numune-${s.id}`}>
                          <FlaskConical className="h-3 w-3 mr-1" /> Numune
                        </Button>
                        <Button size="sm" variant="ghost" aria-label="Sevkiyatı sil" onClick={() => deleteSevkiyat(s.id)}><Trash2 className="h-3 w-3" /></Button>
                      </div>
                    </div>
                    {(s.fotolar || []).length > 0 && (
                      <div className="flex gap-2 flex-wrap mt-2">
                        {s.fotolar.map(f => (
                          <a key={f.file_id} href={`${API}/api/mek/sevkiyatlar/${s.id}/foto/${f.file_id}`}
                            target="_blank" rel="noopener noreferrer"
                            className="text-xs max-md:text-sm bg-slate-100 px-2 py-1 rounded hover:underline">
                            {f.tur || 'foto'} — {(f.dosya_adi || '').slice(0, 24)}
                          </a>
                        ))}
                      </div>
                    )}
                  </CardContent>
                </Card>
              ))}
            </div>
          </>
        )}

        {tab === 'numune' && (
          <>
            {numuneler.length === 0 && <Card><CardContent className="p-6 text-center text-sm text-slate-500">Henüz numune kaydı yok. Bir sevkiyattan "Numune" butonu ile ekleyebilirsiniz.</CardContent></Card>}
            <div className="space-y-2">
              {numuneler.map(n => {
                const sev = sevkiyatlar.find(s => s.id === n.sevkiyat_id);
                return (
                  <Card key={n.id} data-testid={`num-card-${n.id}`}>
                    <CardContent className="p-4">
                      <div className="flex flex-wrap items-center gap-3 justify-between">
                        <div className="flex-1 min-w-[260px] max-md:min-w-0 max-md:basis-full">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-semibold">{sev?.marka || '-'}</span>
                            <span className="text-xs max-md:text-sm text-slate-500">İrsaliye: {sev?.irsaliye_no || '-'}</span>
                            {sonucBadge(n.sonuc)}
                            {n.ncr_id && <Badge className="bg-rose-100 text-rose-800">NCR açıldı</Badge>}
                          </div>
                          <div className="text-xs max-md:text-sm text-slate-600 mt-1">
                            Mühür: <b>{n.muhur_no || '-'}</b> · {n.numune_tarihi?.slice(0, 10)}
                            {n.laboratuvar_adi && <> · {n.laboratuvar_adi}</>}
                            {n.rapor_no && <> · Rapor #{n.rapor_no}</>}
                            {(n.sahit_numune?.var) && <> · Şahit: {n.sahit_numune.saklama_yeri || 'var'}</>}
                          </div>
                          {(n.istenen_deneyler || []).length > 0 && (
                            <div className="text-xs max-md:text-sm text-slate-500 mt-1">Deneyler: {n.istenen_deneyler.join(', ')}</div>
                          )}
                        </div>
                        <div className="flex gap-1 flex-wrap max-md:w-full max-md:gap-2">
                          <Select value={n.sonuc} onValueChange={(v) => updateNumuneSonuc(n.id, v)}>
                            <SelectTrigger className="w-32 h-8 text-xs max-md:text-sm" aria-label="Numune sonucu"><SelectValue /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="Bekleniyor">Bekleniyor</SelectItem>
                              <SelectItem value="Uygun">Uygun</SelectItem>
                              <SelectItem value="UygunDegil">Uygun değil</SelectItem>
                            </SelectContent>
                          </Select>
                          <Button size="sm" variant="outline" onClick={() => downloadTutanak(n.id)} data-testid={`btn-tutanak-${n.id}`}>
                            <Download className="h-3 w-3 mr-1" /> Tutanak
                          </Button>
                          <label className="inline-flex items-center gap-1 text-xs bg-slate-100 hover:bg-slate-200 px-2 py-1 rounded cursor-pointer max-md:min-h-dokunma max-md:px-3 max-md:text-sm">
                            <Upload className="h-3 w-3" /> Rapor
                            <input type="file" accept="application/pdf" className="hidden"
                              onChange={(e) => e.target.files?.[0] && uploadRapor(n.id, e.target.files[0])} />
                          </label>
                          {n.rapor_pdf_storage_path && (
                            <Button size="sm" variant="outline" onClick={() => viewRapor(n.id)}>
                              <FileText className="h-3 w-3 mr-1" /> Göster
                            </Button>
                          )}
                          {n.sonuc === 'UygunDegil' && !n.ncr_id && (
                            <Button size="sm" variant="destructive" onClick={() => redToNcr(n.id)} data-testid={`btn-red-ncr-${n.id}`}>
                              <AlertTriangle className="h-3 w-3 mr-1" /> Red + NCR
                            </Button>
                          )}
                          <Button size="sm" variant="ghost" aria-label="Numuneyi sil" onClick={() => deleteNumune(n.id)}><Trash2 className="h-3 w-3" /></Button>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </>
        )}

        {/* Yeni Sevkiyat Modal */}
        <Dialog open={sevModalOpen} onOpenChange={setSevModalOpen}>
          <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
            <DialogHeader><DialogTitle>Yeni Sevkiyat</DialogTitle></DialogHeader>
            {sevDraft && (
              <div className="space-y-3 text-sm">
                <div className="grid grid-cols-2 gap-3">
                  <div><Label>Teslim Tarihi</Label>
                    <Input type="date" value={sevDraft.tarih} onChange={(e) => setSevDraft({ ...sevDraft, tarih: e.target.value })} data-testid="sev-tarih" /></div>
                  <div><Label>İrsaliye No</Label>
                    <Input value={sevDraft.irsaliye_no} onChange={(e) => setSevDraft({ ...sevDraft, irsaliye_no: e.target.value })} data-testid="sev-irsaliye" /></div>
                </div>
                <div><Label>Onay Kalemi</Label>
                  <Select value={sevDraft.onay_kalemi_id} onValueChange={(v) => setSevDraft({ ...sevDraft, onay_kalemi_id: v, marka_sira: '' })}>
                    <SelectTrigger data-testid="sev-kalem"><SelectValue placeholder="Malzeme seç…" /></SelectTrigger>
                    <SelectContent>
                      {kalemOptions.map(k => <SelectItem key={k.id} value={k.id}>{k.label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div><Label>Marka</Label>
                  <Select value={sevDraft.marka_sira ? String(sevDraft.marka_sira) : ''}
                    onValueChange={(v) => setSevDraft({ ...sevDraft, marka_sira: Number(v) })}>
                    <SelectTrigger data-testid="sev-marka"><SelectValue placeholder="Marka seç…" /></SelectTrigger>
                    <SelectContent>
                      {(currentDraftKalem?.markalar || []).map(m => (
                        <SelectItem key={m.sira} value={String(m.sira)}>{m.label}{m.durum !== 'Onaylandı' ? ` [${m.durum}]` : ''}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                {validateResult && validateResult.uyarilar && validateResult.uyarilar.length > 0 && (
                  <div className="space-y-2">
                    {validateResult.uyarilar.map((u, i) => (
                      <div key={i} className={`p-3 rounded flex gap-2 text-xs ${u.tip === 'red' ? 'bg-red-50 text-red-900 border border-red-200' : 'bg-amber-50 text-amber-900 border border-amber-200'}`}
                        data-testid={`sev-uyari-${u.tip}`}>
                        <AlertTriangle className="h-4 w-4 flex-shrink-0" />
                        <span>{u.mesaj}</span>
                      </div>
                    ))}
                  </div>
                )}
                {validateResult?.belge_durumu?.status === 'Gecerli' && (
                  <div className="p-3 rounded bg-emerald-50 text-emerald-900 border border-emerald-200 flex gap-2 text-xs">
                    <CheckCircle2 className="h-4 w-4 flex-shrink-0" />
                    <span>{validateResult.belge_durumu.aciklama}</span>
                  </div>
                )}
                <div className="grid grid-cols-3 gap-3 max-md:grid-cols-2">
                  <div><Label>Miktar</Label><Input type="number" step="0.01" value={sevDraft.miktar} onChange={(e) => setSevDraft({ ...sevDraft, miktar: e.target.value })} data-testid="sev-miktar" /></div>
                  <div><Label>Birim</Label>
                    <Select value={sevDraft.birim} onValueChange={(v) => setSevDraft({ ...sevDraft, birim: v })}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {['adet', 'm', 'm2', 'm3', 'kg', 'ton', 'lt', 'paket'].map(b => <SelectItem key={b} value={b}>{b}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div><Label>Parti / Lot</Label><Input value={sevDraft.parti_lot_no} onChange={(e) => setSevDraft({ ...sevDraft, parti_lot_no: e.target.value })} /></div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div><Label>Teslim Alan</Label><Input value={sevDraft.teslim_alan} onChange={(e) => setSevDraft({ ...sevDraft, teslim_alan: e.target.value })} data-testid="sev-teslim-alan" /></div>
                  <div><Label>Kabul Durumu</Label>
                    <Select value={sevDraft.kabul_durumu} onValueChange={(v) => setSevDraft({ ...sevDraft, kabul_durumu: v })}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Kabul">Kabul</SelectItem>
                        <SelectItem value="Sartli">Şartlı</SelectItem>
                        <SelectItem value="Red">Red</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div><Label>Açıklama</Label><Textarea rows={2} value={sevDraft.aciklama} onChange={(e) => setSevDraft({ ...sevDraft, aciklama: e.target.value })} /></div>
              </div>
            )}
            <DialogFooter>
              <Button variant="outline" onClick={() => setSevModalOpen(false)}>İptal</Button>
              <Button onClick={saveSevkiyat} data-testid="btn-sev-kaydet">Kaydet</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Yeni Numune Modal */}
        <Dialog open={numModalOpen} onOpenChange={setNumModalOpen}>
          <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
            <DialogHeader><DialogTitle>Yeni Numune — {selectedSevForNumune?.marka}</DialogTitle></DialogHeader>
            {numDraft && (
              <div className="space-y-3 text-sm">
                <div className="grid grid-cols-2 gap-3">
                  <div><Label>Numune Tarihi</Label><Input type="date" value={numDraft.numune_tarihi} onChange={(e) => setNumDraft({ ...numDraft, numune_tarihi: e.target.value })} data-testid="num-tarih" /></div>
                  <div><Label>Mühür No</Label><Input value={numDraft.muhur_no} onChange={(e) => setNumDraft({ ...numDraft, muhur_no: e.target.value })} data-testid="num-muhur" /></div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div><Label>Alınan Miktar</Label><Input type="number" step="0.01" value={numDraft.alinan_miktar} onChange={(e) => setNumDraft({ ...numDraft, alinan_miktar: e.target.value })} /></div>
                  <div><Label>Birim</Label>
                    <Select value={numDraft.alinan_birim} onValueChange={(v) => setNumDraft({ ...numDraft, alinan_birim: v })}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {['adet', 'm', 'm2', 'm3', 'kg', 'ton', 'lt', 'paket'].map(b => <SelectItem key={b} value={b}>{b}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={!!numDraft.sahit_var} onChange={(e) => setNumDraft({ ...numDraft, sahit_var: e.target.checked })} />
                    <span>Şahit numune var</span>
                  </label>
                  {numDraft.sahit_var && (
                    <Input placeholder="Saklama yeri" value={numDraft.sahit_saklama} onChange={(e) => setNumDraft({ ...numDraft, sahit_saklama: e.target.value })} className="flex-1" />
                  )}
                </div>
                <div><Label>Laboratuvar</Label><Input value={numDraft.laboratuvar_adi} onChange={(e) => setNumDraft({ ...numDraft, laboratuvar_adi: e.target.value })} data-testid="num-lab" /></div>
                <div className="grid grid-cols-2 gap-3">
                  <div><Label>Gönderim Tarihi</Label><Input type="date" value={numDraft.gonderim_tarihi} onChange={(e) => setNumDraft({ ...numDraft, gonderim_tarihi: e.target.value })} /></div>
                </div>
                <div><Label>İstenen Deneyler (virgülle)</Label><Input value={numDraft.istenen_deneyler_text} onChange={(e) => setNumDraft({ ...numDraft, istenen_deneyler_text: e.target.value })} placeholder="Çekme dayanımı, korozyon…" /></div>
              </div>
            )}
            <DialogFooter>
              <Button variant="outline" onClick={() => setNumModalOpen(false)}>İptal</Button>
              <Button onClick={saveNumune} data-testid="btn-num-kaydet">Kaydet</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </Layout>
  );
}
