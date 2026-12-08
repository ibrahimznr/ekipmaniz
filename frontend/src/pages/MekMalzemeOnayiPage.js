/**
 * MekMalzemeOnayiPage — Malzeme Onayı dosyaları listesi.
 * Her satır bir "TOKİ Malzeme Öneri ve Onay Formu" dosyasıdır.
 * - Proje seçici + durum filtresi + arama
 * - Yeni dosya oluşturma
 * - Dosya detayına git (/mek/onay/:id)
 */
import React, { useEffect, useState } from 'react';
import Layout from '@/components/Layout';
import axios from 'axios';
import { cachedGet } from '@/services/offlineReadApi';
import OnbellekRozeti from '@/components/OnbellekRozeti';
import OnlineOnlyButton from '@/components/OnlineOnlyButton';
import { toast } from 'sonner';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Plus, FileCheck2, Trash2, Eye, Search, ClipboardCheck } from 'lucide-react';

const API = process.env.REACT_APP_BACKEND_URL;
const authHeader = () => {
  const t = localStorage.getItem('token');
  return t ? { Authorization: `Bearer ${t}` } : {};
};

const DURUM_RENK = {
  'Hazırlanıyor': 'bg-slate-100 text-slate-700 border-slate-300',
  'Sunuldu': 'bg-blue-100 text-blue-700 border-blue-300',
  'Onaylandı': 'bg-emerald-100 text-emerald-700 border-emerald-300',
  'Kısmen onaylandı': 'bg-amber-100 text-amber-700 border-amber-300',
  'Reddedildi': 'bg-red-100 text-red-700 border-red-300',
};

export default function MekMalzemeOnayiPage() {
  const nav = useNavigate();
  const [projeler, setProjeler] = useState([]);
  const [projectId, setProjectId] = useState('');
  const [durum, setDurum] = useState('__all__');
  const [q, setQ] = useState('');
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({ dosya_adi: '', sunum_sayi: '', sunum_tarih: '', aciklama: '' });

  useEffect(() => { loadProjects(); }, []);
  useEffect(() => { if (projectId) load(); }, [projectId, durum, q]);

  const loadProjects = async () => {
    try {
      const { data } = await cachedGet('/api/projeler');
      setProjeler(data || []);
      if (data?.length && !projectId) setProjectId(data[0].id);
    } catch (e) { toast.error('Projeler alınamadı'); }
  };

  const load = async () => {
    setLoading(true);
    try {
      const params = { proje_id: projectId };
      if (durum !== '__all__') params.durum = durum;
      if (q) params.q = q;
      const { data } = await cachedGet('/api/mek/onay-dosyalari', { params: params });
      setItems(data || []);
    } catch (e) {
      toast.error(e.response?.data?.detail || 'Onay dosyaları alınamadı');
    } finally { setLoading(false); }
  };

  const handleCreate = async () => {
    if (!form.dosya_adi.trim()) { toast.error('Dosya adı boş olamaz'); return; }
    try {
      const body = {
        proje_id: projectId,
        dosya_adi: form.dosya_adi.trim(),
        sunum_yazisi: { sayi: form.sunum_sayi || null, tarih: form.sunum_tarih || null },
        aciklama: form.aciklama || null,
      };
      const { data } = await axios.post(`${API}/api/mek/onay-dosyalari`, body, { headers: authHeader() });
      setCreateOpen(false);
      setForm({ dosya_adi: '', sunum_sayi: '', sunum_tarih: '', aciklama: '' });
      toast.success('Onay dosyası oluşturuldu');
      nav(`/mek/onay/${data.id}`);
    } catch (e) {
      toast.error(e.response?.data?.detail || 'Oluşturulamadı');
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Bu onay dosyasını silmek istediğinize emin misiniz? Kalemleri de birlikte silinecek.')) return;
    try {
      await axios.delete(`${API}/api/mek/onay-dosyalari/${id}`, { headers: authHeader() });
      toast.success('Silindi');
      load();
    } catch (e) {
      toast.error(e.response?.data?.detail || 'Silinemedi');
    }
  };

  return (
    <Layout>
      <div className="max-w-7xl mx-auto px-3 sm:px-6 py-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-emerald-100">
              <ClipboardCheck className="h-6 w-6 text-emerald-700" />
            </div>
            <div>
              <h1 className="text-2xl sm:text-3xl font-bold text-gray-900">Malzeme Onayı</h1>
              <OnbellekRozeti />
              <p className="text-sm text-gray-500">TOKİ Malzeme Öneri ve Onay Formları — dosya listesi</p>
            </div>
          </div>
          <div className="flex items-center gap-2 max-md:w-full max-md:flex-col-reverse max-md:items-stretch">
            <Button variant="outline" onClick={() => nav('/mek/onay/belge-takibi')} data-testid="btn-belge-takibi">
              <FileCheck2 className="h-4 w-4 mr-2" />
              Belge Takibi
            </Button>
            <OnlineOnlyButton onClick={() => setCreateOpen(true)} data-testid="btn-yeni-onay-dosyasi">
              <Plus className="h-4 w-4 mr-2" />
              Yeni Onay Dosyası
            </OnlineOnlyButton>
          </div>
        </div>

        {/* Filtreler */}
        <Card>
          <CardContent className="p-4">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div>
                <Label>Proje</Label>
                <Select value={projectId} onValueChange={setProjectId}>
                  <SelectTrigger data-testid="select-proje"><SelectValue placeholder="Proje seçin" /></SelectTrigger>
                  <SelectContent>
                    {projeler.map(p => <SelectItem key={p.id} value={p.id}>{p.proje_adi}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Durum</Label>
                <Select value={durum} onValueChange={setDurum}>
                  <SelectTrigger data-testid="select-durum"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__all__">Tümü</SelectItem>
                    <SelectItem value="Hazırlanıyor">Hazırlanıyor</SelectItem>
                    <SelectItem value="Sunuldu">Sunuldu</SelectItem>
                    <SelectItem value="Onaylandı">Onaylandı</SelectItem>
                    <SelectItem value="Kısmen onaylandı">Kısmen onaylandı</SelectItem>
                    <SelectItem value="Reddedildi">Reddedildi</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="md:col-span-2">
                <Label>Ara</Label>
                <div className="relative">
                  <Search className="absolute left-2 top-2.5 h-4 w-4 text-gray-400" />
                  <Input className="pl-8" placeholder="Dosya adı veya sunum sayısı..." value={q} onChange={(e) => setQ(e.target.value)} data-testid="input-ara" />
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Liste */}
        {loading ? (
          <p className="text-gray-500 py-8 text-center">Yükleniyor...</p>
        ) : items.length === 0 ? (
          <Card><CardContent className="p-8 text-center text-gray-500">
            Bu projede henüz bir onay dosyası yok. &quot;Yeni Onay Dosyası&quot; ile başlayın.
          </CardContent></Card>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {items.map(it => (
              <Card key={it.id} className="hover:shadow-md transition-shadow" data-testid={`onay-dosya-${it.id}`}>
                <CardHeader className="pb-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <CardTitle className="text-base break-words">{it.dosya_adi}</CardTitle>
                      <p className="text-xs max-md:text-sm text-gray-500 mt-1">
                        {it.sunum_yazisi?.sayi ? `Sunum: ${it.sunum_yazisi.sayi}` : '—'}
                        {it.sunum_yazisi?.tarih ? ` · ${it.sunum_yazisi.tarih}` : ''}
                      </p>
                    </div>
                    <Badge className={`${DURUM_RENK[it.durum] || ''} border text-xs`}>{it.durum || 'Hazırlanıyor'}</Badge>
                  </div>
                </CardHeader>
                <CardContent className="pt-0">
                  <p className="text-sm text-gray-600 mb-3">{it.kalem_sayisi} kalem</p>
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" onClick={() => nav(`/mek/onay/${it.id}`)} className="flex-1" data-testid={`btn-detay-${it.id}`}>
                      <Eye className="h-4 w-4 mr-2" />Detay
                    </Button>
                    <OnlineOnlyButton size="sm" variant="outline" className="text-red-600 border-red-200 hover:bg-red-50" aria-label={`${it.dosya_adi} dosyasını sil`} onClick={() => handleDelete(it.id)} data-testid={`btn-sil-${it.id}`}>
                      <Trash2 className="h-4 w-4" />
                    </OnlineOnlyButton>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}

        {/* Create dialog */}
        <Dialog open={createOpen} onOpenChange={setCreateOpen}>
          <DialogContent>
            <DialogHeader><DialogTitle>Yeni Onay Dosyası</DialogTitle></DialogHeader>
            <div className="space-y-3">
              <div>
                <Label>Dosya Adı *</Label>
                <Input value={form.dosya_adi} onChange={(e) => setForm({ ...form, dosya_adi: e.target.value })} placeholder="ör. 2026-02 Sıhhi Tesisat Onay Dosyası" data-testid="input-dosya-adi" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label>Sunum Sayısı</Label>
                  <Input value={form.sunum_sayi} onChange={(e) => setForm({ ...form, sunum_sayi: e.target.value })} placeholder="ör. 123/45" data-testid="input-sunum-sayi" />
                </div>
                <div>
                  <Label>Sunum Tarihi</Label>
                  <Input type="date" value={form.sunum_tarih} onChange={(e) => setForm({ ...form, sunum_tarih: e.target.value })} data-testid="input-sunum-tarih" />
                </div>
              </div>
              <div>
                <Label>Açıklama</Label>
                <Input value={form.aciklama} onChange={(e) => setForm({ ...form, aciklama: e.target.value })} placeholder="İsteğe bağlı" />
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setCreateOpen(false)}>Vazgeç</Button>
              <OnlineOnlyButton onClick={handleCreate} data-testid="btn-olustur">Oluştur</OnlineOnlyButton>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </Layout>
  );
}
