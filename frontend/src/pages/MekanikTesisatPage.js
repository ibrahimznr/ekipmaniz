import React, { useEffect, useState } from 'react';
import Layout from '@/components/Layout';
import axios from 'axios';
import { toast } from 'sonner';
import { useNavigate } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Plus, Search, FileDown, Trash2, Wrench, Eye } from 'lucide-react';

const API = `${process.env.REACT_APP_BACKEND_URL}/api/mekanik-tesisat`;

export default function MekanikTesisatPage() {
  const navigate = useNavigate();
  const [items, setItems] = useState([]);
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(false);
  const token = localStorage.getItem('token');
  const headers = { Authorization: `Bearer ${token}` };

  const load = async () => {
    setLoading(true);
    try {
      const res = await axios.get(API, { headers, params: q ? { q } : {} });
      setItems(res.data || []);
    } catch (e) {
      toast.error(e.response?.data?.detail || 'Kayıtlar alınamadı');
    } finally { setLoading(false); }
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, []);

  const handleDelete = async (id) => {
    if (!window.confirm('Bu mekanik tesisat kontrol kaydını silmek istediğinize emin misiniz?')) return;
    try { await axios.delete(`${API}/${id}`, { headers }); toast.success('Silindi'); load(); }
    catch (e) { toast.error(e.response?.data?.detail || 'Silme başarısız'); }
  };

  const handlePdf = async (id) => {
    try {
      const res = await axios.get(`${API}/${id}/pdf`, { headers, responseType: 'blob' });
      const url = URL.createObjectURL(new Blob([res.data], { type: 'application/pdf' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `mekanik-tesisat-${id.slice(0, 8)}.pdf`;
      document.body.appendChild(a); a.click();
      setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 500);
    } catch (e) { toast.error(e.response?.data?.detail || 'PDF indirilemedi'); }
  };

  return (
    <Layout>
      <div className="max-w-7xl mx-auto p-4 space-y-4" data-testid="mekanik-tesisat-page">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
              <Wrench className="h-6 w-6 text-cyan-700" /> Mekanik Tesisat Kontrolleri
            </h1>
            <p className="text-sm text-gray-500">
              Sıhhi, Isıtma, Havalandırma ve Yangın tesisatı için periyodik denetim kayıtları — Proje &gt; Blok &gt; Daire hiyerarşisinde.
            </p>
          </div>
          <Button onClick={() => navigate('/mekanik-tesisat/yeni')} className="gap-2 bg-cyan-700 hover:bg-cyan-800" data-testid="new-mek-btn">
            <Plus className="h-4 w-4" /> Yeni Kontrol
          </Button>
        </div>

        <Card>
          <CardContent className="pt-4">
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                <Input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  onKeyPress={(e) => e.key === 'Enter' && load()}
                  placeholder="Proje / blok / daire / kontrolör ara..."
                  className="pl-10 h-11"
                  data-testid="mek-search"
                />
              </div>
              <Button onClick={load} className="h-11" data-testid="mek-search-btn">Ara</Button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-base">Kayıtlar ({items.length})</CardTitle></CardHeader>
          <CardContent>
            {loading ? (
              <div className="py-10 text-center text-gray-500">Yükleniyor…</div>
            ) : items.length === 0 ? (
              <div className="py-16 text-center text-gray-500" data-testid="mek-empty">
                <Wrench className="h-12 w-12 mx-auto mb-3 text-gray-300" />
                <p>Henüz kayıt yok. "Yeni Kontrol" ile başlayın.</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-gray-50 border-y">
                    <tr>
                      <th className="text-left px-3 py-2">Proje</th>
                      <th className="text-left px-3 py-2">Blok</th>
                      <th className="text-left px-3 py-2">Daire</th>
                      <th className="text-left px-3 py-2">Kontrolör</th>
                      <th className="text-left px-3 py-2">Tarih</th>
                      <th className="text-center px-3 py-2">Madde</th>
                      <th className="text-center px-3 py-2">Eksik</th>
                      <th className="text-left px-3 py-2">Durum</th>
                      <th className="text-right px-3 py-2">İşlem</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((it) => (
                      <tr key={it.id} className="border-b hover:bg-gray-50" data-testid={`mek-row-${it.id}`}>
                        <td className="px-3 py-2 font-medium">{it.project_adi || '-'}</td>
                        <td className="px-3 py-2">{it.blok_adi || '-'}</td>
                        <td className="px-3 py-2">{it.daire_no || '-'}</td>
                        <td className="px-3 py-2">{it.inspector_adi || '-'}</td>
                        <td className="px-3 py-2">{it.inspection_date || '-'}</td>
                        <td className="px-3 py-2 text-center">{(it.items || []).length}</td>
                        <td className="px-3 py-2 text-center">{(it.defects || []).length}</td>
                        <td className="px-3 py-2">
                          <Badge className={
                            it.status === 'Uygun Değil' ? 'bg-red-100 text-red-800 hover:bg-red-200' :
                            it.status === 'Taslak' ? 'bg-gray-100 text-gray-800 hover:bg-gray-200' :
                            'bg-green-100 text-green-800 hover:bg-green-200'
                          }>
                            {it.status || 'Taslak'}
                          </Badge>
                        </td>
                        <td className="px-3 py-2 text-right">
                          <div className="inline-flex gap-1">
                            <Button size="sm" variant="ghost" onClick={() => navigate(`/mekanik-tesisat/${it.id}`)} data-testid={`mek-view-${it.id}`}>
                              <Eye className="h-4 w-4" />
                            </Button>
                            <Button size="sm" variant="ghost" onClick={() => handlePdf(it.id)} data-testid={`mek-pdf-${it.id}`}>
                              <FileDown className="h-4 w-4" />
                            </Button>
                            <Button size="sm" variant="ghost" onClick={() => handleDelete(it.id)} data-testid={`mek-del-${it.id}`}>
                              <Trash2 className="h-4 w-4 text-red-600" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </Layout>
  );
}
