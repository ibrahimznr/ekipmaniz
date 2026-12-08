import React, { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import Layout from '@/components/Layout';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Wrench, Plus, Trash2, AlertTriangle, CheckCircle2, Edit2, Gauge } from 'lucide-react';

const API = process.env.REACT_APP_BACKEND_URL;
const authHeader = () => ({ Authorization: `Bearer ${localStorage.getItem('token') || ''}` });

const CIHAZ_TURLERI = [
  'Hidrofor', 'Kazan', 'AkumulasyonTanki', 'GenlesmeTanki',
  'Isi Pompasi', 'Esanjor', 'Boyler', 'Pompa', 'Fan', 'Jenerator',
  'KlimaIcUnit', 'KlimaDisUnit', 'Vana', 'Diger',
];

const statusBadge = (st) => {
  if (!st) return null;
  const map = {
    Gecerli: { cls: 'bg-emerald-100 text-emerald-800', label: 'Kontrol geçerli' },
    '60Gun': { cls: 'bg-blue-100 text-blue-800', label: '60 gün içinde' },
    '30Gun': { cls: 'bg-amber-100 text-amber-800', label: '30 gün içinde' },
    Gecmis: { cls: 'bg-red-100 text-red-800', label: 'Süresi geçmiş' },
    Yok: { cls: 'bg-slate-100 text-slate-700', label: 'Tarih yok' },
  };
  const m = map[st.status] || map.Yok;
  const txt = st.kalan_gun != null ? ` · ${st.kalan_gun}g` : '';
  return <Badge className={m.cls}>{m.label}{txt}</Badge>;
};

export default function MekCihazListesiPage() {
  const [projects, setProjects] = useState([]);
  const [projeId, setProjeId] = useState('');
  const [bloklar, setBloklar] = useState([]);
  const [filterBlok, setFilterBlok] = useState('all');
  const [filterBasincli, setFilterBasincli] = useState(false);
  const [cihazlar, setCihazlar] = useState([]);
  const [ozet, setOzet] = useState(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [draft, setDraft] = useState(null);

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
    loadBloklar();
    reload();
    // eslint-disable-next-line
  }, [projeId, filterBlok, filterBasincli]);

  const loadBloklar = async () => {
    try {
      const r = await fetch(`${API}/api/mek/bloklar?proje_id=${projeId}`, { headers: authHeader() });
      const d = await r.json();
      setBloklar(Array.isArray(d) ? d : []);
    } catch {}
  };

  const reload = async () => {
    try {
      const p = new URLSearchParams({ proje_id: projeId });
      if (filterBlok !== 'all') p.append('blok_id', filterBlok);
      if (filterBasincli) p.append('basincli_kap', 'true');
      const [cRes, oRes] = await Promise.all([
        fetch(`${API}/api/mek/cihazlar?${p.toString()}`, { headers: authHeader() }).then(r => r.json()),
        fetch(`${API}/api/mek/cihazlar/ozet?proje_id=${projeId}`, { headers: authHeader() }).then(r => r.json()),
      ]);
      setCihazlar(Array.isArray(cRes) ? cRes : []);
      setOzet(oRes || null);
    } catch { toast.error('Veriler yüklenemedi'); }
  };

  const openNew = () => {
    setDraft({
      proje_id: projeId,
      cihaz_turu: 'Hidrofor',
      cihaz_adi: '',
      marka: '', model: '', kapasite_metni: '', adet: 1,
      blok_id: '', mahal_adi: '',
      basincli_kap: false,
      son_kontrol_tarihi: '',
      sonraki_kontrol_tarihi: '',
      seri_no: '', aciklama: '',
    });
    setModalOpen(true);
  };

  const openEdit = (c) => {
    setDraft({ ...c, blok_id: c.blok_id || '', mahal_adi: c.mahal_adi || '' });
    setModalOpen(true);
  };

  const save = async () => {
    if (!draft?.cihaz_adi) { toast.error('Cihaz adı gerekli'); return; }
    try {
      const body = { ...draft, adet: Number(draft.adet) || 1, blok_id: draft.blok_id || null };
      const method = draft.id ? 'PUT' : 'POST';
      const url = draft.id ? `${API}/api/mek/cihazlar/${draft.id}` : `${API}/api/mek/cihazlar`;
      const r = await fetch(url, { method, headers: { ...authHeader(), 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.detail || 'Hata');
      toast.success(draft.id ? 'Güncellendi' : 'Eklendi');
      setModalOpen(false);
      reload();
    } catch (e) { toast.error(e.message); }
  };

  const del = async (id) => {
    if (!window.confirm('Cihaz silinsin mi?')) return;
    await fetch(`${API}/api/mek/cihazlar/${id}`, { method: 'DELETE', headers: authHeader() });
    reload();
  };

  const blokName = useMemo(() => {
    const m = {};
    bloklar.forEach(b => { m[b.id] = b.ad || b.blok_adi || b.name || b.id; });
    return m;
  }, [bloklar]);

  return (
    <Layout>
      <div className="p-4 sm:p-6 space-y-4 max-w-6xl mx-auto">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Wrench className="h-6 w-6 text-orange-700" /> Cihaz Listesi
          </h1>
          <div className="flex items-center gap-2 flex-wrap max-md:w-full max-md:flex-col-reverse max-md:items-stretch">
            <Select value={projeId} onValueChange={setProjeId}>
              <SelectTrigger className="w-60 max-md:w-full" data-testid="cz-proje"><SelectValue placeholder="Proje" /></SelectTrigger>
              <SelectContent>{projects.map(p => <SelectItem key={p.id} value={p.id}>{p.proje_adi || p.adi || p.name || p.id}</SelectItem>)}</SelectContent>
            </Select>
            <Button onClick={openNew} data-testid="btn-yeni-cihaz"><Plus className="h-4 w-4 mr-1" />Yeni Cihaz</Button>
          </div>
        </div>

        {/* Basınçlı kap kontrol özeti */}
        {ozet && (
          <Card>
            <CardContent className="p-3">
              <div className="flex items-center gap-2 mb-2 text-sm font-medium text-slate-700">
                <Gauge className="h-4 w-4" /> Basınçlı Kaplar — Periyodik Kontrol
              </div>
              <div className="grid grid-cols-5 gap-2 text-center text-xs max-md:grid-cols-3 max-md:text-sm">
                <StatCell label="Toplam" value={ozet.toplam} color="text-slate-800" />
                <StatCell label="Süresi geçmiş" value={ozet.Gecmis} color="text-red-700" />
                <StatCell label="30 gün içinde" value={ozet['30Gun']} color="text-amber-700" />
                <StatCell label="60 gün içinde" value={ozet['60Gun']} color="text-blue-700" />
                <StatCell label="Geçerli" value={ozet.Gecerli} color="text-emerald-700" />
              </div>
            </CardContent>
          </Card>
        )}

        {/* Filtreler */}
        <div className="flex items-center gap-3 flex-wrap">
          <Select value={filterBlok} onValueChange={setFilterBlok}>
            <SelectTrigger className="w-44 max-md:w-full" data-testid="cz-blok-filter"><SelectValue placeholder="Blok" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tüm bloklar</SelectItem>
              {bloklar.map(b => <SelectItem key={b.id} value={b.id}>{b.ad || b.blok_adi || b.id}</SelectItem>)}
            </SelectContent>
          </Select>
          <label className="inline-flex items-center gap-2 text-sm max-md:min-h-dokunma">
            <input type="checkbox" className="max-md:h-5 max-md:w-5" checked={filterBasincli} onChange={(e) => setFilterBasincli(e.target.checked)} data-testid="cz-basincli-filter" />
            Sadece basınçlı kaplar
          </label>
        </div>

        {cihazlar.length === 0 && (
          <Card><CardContent className="p-6 text-center text-sm text-slate-500">Henüz cihaz kaydı yok.</CardContent></Card>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
          {cihazlar.map(c => (
            <Card key={c.id} data-testid={`cz-card-${c.id}`}>
              <CardContent className="p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold">{c.cihaz_adi}</span>
                      <Badge variant="outline">{c.cihaz_turu}</Badge>
                      {c.basincli_kap && <Badge className="bg-orange-100 text-orange-800">Basınçlı</Badge>}
                      {c.basincli_kap && c.kontrol_durumu && statusBadge(c.kontrol_durumu)}
                    </div>
                    <div className="text-xs max-md:text-sm text-slate-600 mt-1">
                      {c.kapasite_metni && <>Kapasite: <b>{c.kapasite_metni}</b> · </>}
                      {c.adet && <>Adet: {c.adet} · </>}
                      {c.blok_id && <>Blok: {blokName[c.blok_id] || '-'} · </>}
                      {c.mahal_adi && <>Mahal: {c.mahal_adi}</>}
                    </div>
                    {(c.marka || c.model) && <div className="text-xs max-md:text-sm text-slate-500 mt-1">{[c.marka, c.model].filter(Boolean).join(' / ')}</div>}
                    {c.basincli_kap && c.sonraki_kontrol_tarihi && (
                      <div className="text-xs max-md:text-sm text-slate-500 mt-1 flex items-center gap-1">
                        {c.kontrol_durumu?.status === 'Gecmis'
                          ? <AlertTriangle className="h-3 w-3 text-red-600" />
                          : <CheckCircle2 className="h-3 w-3 text-emerald-600" />}
                        Sonraki kontrol: {c.sonraki_kontrol_tarihi?.slice(0, 10)}
                      </div>
                    )}
                  </div>
                  <div className="flex gap-1">
                    <Button size="sm" variant="outline" aria-label={`${c.cihaz_adi} düzenle`} onClick={() => openEdit(c)} data-testid={`cz-edit-${c.id}`}><Edit2 className="h-3 w-3" /></Button>
                    <Button size="sm" variant="ghost" aria-label={`${c.cihaz_adi} sil`} onClick={() => del(c.id)}><Trash2 className="h-3 w-3" /></Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>

        {/* Modal */}
        <Dialog open={modalOpen} onOpenChange={setModalOpen}>
          <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
            <DialogHeader><DialogTitle>{draft?.id ? 'Cihaz Düzenle' : 'Yeni Cihaz'}</DialogTitle></DialogHeader>
            {draft && (
              <div className="space-y-3 text-sm">
                <div className="grid grid-cols-2 gap-3">
                  <div><Label>Tür</Label>
                    <Select value={draft.cihaz_turu} onValueChange={(v) => setDraft({ ...draft, cihaz_turu: v })}>
                      <SelectTrigger data-testid="cz-tur"><SelectValue /></SelectTrigger>
                      <SelectContent>{CIHAZ_TURLERI.map(t => <SelectItem key={t} value={t}>{t}</SelectItem>)}</SelectContent>
                    </Select>
                  </div>
                  <div><Label>Adet</Label><Input type="number" min={1} value={draft.adet} onChange={(e) => setDraft({ ...draft, adet: e.target.value })} /></div>
                </div>
                <div><Label>Cihaz Adı</Label><Input value={draft.cihaz_adi} onChange={(e) => setDraft({ ...draft, cihaz_adi: e.target.value })} data-testid="cz-adi" placeholder="ör. Bodrum Hidroforu" /></div>
                <div className="grid grid-cols-2 gap-3">
                  <div><Label>Marka</Label><Input value={draft.marka || ''} onChange={(e) => setDraft({ ...draft, marka: e.target.value })} /></div>
                  <div><Label>Model</Label><Input value={draft.model || ''} onChange={(e) => setDraft({ ...draft, model: e.target.value })} /></div>
                </div>
                <div><Label>Kapasite</Label><Input value={draft.kapasite_metni || ''} onChange={(e) => setDraft({ ...draft, kapasite_metni: e.target.value })} placeholder="V=2000 Lt, Q=10 m³/h vb." data-testid="cz-kapasite" /></div>
                <div className="grid grid-cols-2 gap-3">
                  <div><Label>Blok</Label>
                    <Select value={draft.blok_id || 'none'} onValueChange={(v) => setDraft({ ...draft, blok_id: v === 'none' ? '' : v })}>
                      <SelectTrigger><SelectValue placeholder="Blok seç..." /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">—</SelectItem>
                        {bloklar.map(b => <SelectItem key={b.id} value={b.id}>{b.ad || b.blok_adi || b.id}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div><Label>Mahal</Label><Input value={draft.mahal_adi || ''} onChange={(e) => setDraft({ ...draft, mahal_adi: e.target.value })} placeholder="ör. MEKANİK KAT" /></div>
                </div>
                <div><Label>Seri No</Label><Input value={draft.seri_no || ''} onChange={(e) => setDraft({ ...draft, seri_no: e.target.value })} /></div>

                <div className="p-3 rounded bg-orange-50 border border-orange-200 space-y-3">
                  <div className="flex items-center gap-3">
                    <Switch checked={!!draft.basincli_kap} onCheckedChange={(v) => setDraft({ ...draft, basincli_kap: v })} data-testid="cz-basincli" />
                    <Label className="!m-0 flex items-center gap-1"><Gauge className="h-4 w-4" />Basınçlı kap (periyodik kontrol gerekli)</Label>
                  </div>
                  {draft.basincli_kap && (
                    <div className="grid grid-cols-2 gap-3">
                      <div><Label className="text-xs">Son Kontrol</Label><Input type="date" value={draft.son_kontrol_tarihi || ''} onChange={(e) => setDraft({ ...draft, son_kontrol_tarihi: e.target.value })} /></div>
                      <div><Label className="text-xs">Sonraki Kontrol</Label><Input type="date" value={draft.sonraki_kontrol_tarihi || ''} onChange={(e) => setDraft({ ...draft, sonraki_kontrol_tarihi: e.target.value })} data-testid="cz-sonraki" /></div>
                      <p className="col-span-2 text-xs text-orange-700">Boş bırakılırsa bugünden 365 gün sonrası varsayılır.</p>
                    </div>
                  )}
                </div>

                <div><Label>Açıklama</Label><Textarea rows={2} value={draft.aciklama || ''} onChange={(e) => setDraft({ ...draft, aciklama: e.target.value })} /></div>
              </div>
            )}
            <DialogFooter>
              <Button variant="outline" onClick={() => setModalOpen(false)}>İptal</Button>
              <Button onClick={save} data-testid="btn-cz-kaydet">Kaydet</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </Layout>
  );
}

function StatCell({ label, value, color }) {
  return (
    <div className="p-2 bg-slate-50 rounded">
      <div className="text-slate-500">{label}</div>
      <div className={`text-xl font-bold ${color || ''}`}>{value ?? 0}</div>
    </div>
  );
}
