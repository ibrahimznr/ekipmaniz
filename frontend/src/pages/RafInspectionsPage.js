import React, { useEffect, useState } from 'react';
import Layout from '@/components/Layout';
import axios from 'axios';
import { toast } from 'sonner';
import { useNavigate } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import ResponsiveTable from '@/components/mobil/ResponsiveTable';
import { Plus, Search, FileDown, Trash2, Package, Eye } from 'lucide-react';

const API = `${process.env.REACT_APP_BACKEND_URL}/api/raf-inspections`;

const RISK_COLORS = ['bg-green-100 text-green-800', 'bg-orange-100 text-orange-800', 'bg-red-100 text-red-800'];
const RISK_LABELS = ['Yeşil', 'Turuncu', 'Kırmızı'];

export default function RafInspectionsPage() {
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
      toast.error('Kayıtlar alınamadı');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); /* eslint-disable-next-line */ }, []);

  const handleDelete = async (id) => {
    if (!window.confirm('Bu raf kontrolünü silmek istediğinize emin misiniz?')) return;
    try {
      await axios.delete(`${API}/${id}`, { headers });
      toast.success('Silindi');
      load();
    } catch (e) {
      toast.error('Silme başarısız');
    }
  };

  const handlePdf = async (id) => {
    try {
      const res = await axios.get(`${API}/${id}/pdf`, { headers, responseType: 'blob' });
      const url = URL.createObjectURL(new Blob([res.data], { type: 'application/pdf' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `raf-kontrol-${id.slice(0, 8)}.pdf`;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 500);
    } catch (e) {
      toast.error('PDF indirilemedi');
    }
  };

  const maxRisk = (entries) => Math.max(0, ...(entries || []).map((e) => e.risk_level || 0));

  return (
    <Layout>
      <div className="max-w-7xl mx-auto p-4 space-y-4 max-md:px-0 max-md:pt-0">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
              <Package className="h-6 w-6 text-blue-700" /> Endüstriyel Raf Kontrolleri
            </h1>
            <p className="text-sm text-gray-500">Periyodik kontrol raporları — kroki, teknik özellikler ve risk takibi.</p>
          </div>
          <Button onClick={() => navigate('/raf-kontrol/yeni')} data-testid="new-raf-btn" className="gap-2 max-md:min-h-dokunma max-md:w-full">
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
                  placeholder="Firma / proje / bölüm / kontrolör ara..."
                  className="pl-10 h-11"
                  data-testid="raf-search"
                />
              </div>
              <Button onClick={load} className="h-11">Ara</Button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Kayıtlar ({items.length})</CardTitle>
          </CardHeader>
          <CardContent>
            {loading ? (
              <div className="py-10 text-center text-gray-500">Yükleniyor…</div>
            ) : items.length === 0 ? (
              <div className="py-16 text-center text-gray-500">
                <Package className="h-12 w-12 mx-auto mb-3 text-gray-300" />
                <p>Henüz kayıt yok. "Yeni Kontrol" ile başlayın.</p>
              </div>
            ) : (
              <ResponsiveTable
                satirlar={items}
                satiraTikla={(it) => navigate(`/raf-kontrol/${it.id}`)}
                kolonlar={[
                  { key: 'firma', baslik: 'Firma', mobil: 'baslik', render: (it) => it.firma_adi || it.project_adi || '-' },
                  { key: 'risk', baslik: 'Risk', mobil: 'rozet', render: (it) => {
                    const r = maxRisk(it.entries);
                    return <span className={`px-2 py-0.5 rounded text-ikincil font-medium ${RISK_COLORS[r]}`}>{RISK_LABELS[r]}</span>;
                  } },
                  { key: 'proje', baslik: 'Proje', mobil: 'alan', render: (it) => `${it.project_adi || '-'}${it.technical_specs?.section ? ` · ${it.technical_specs.section}` : ''}` },
                  { key: 'tarih', baslik: 'Tarih', mobil: 'alan', render: (it) => `${it.inspection_date || '-'} · ${it.status || 'Uygun'}` },
                  { key: 'kontrolor', baslik: 'Kontrolör', mobil: 'alan', render: (it) => it.inspector_adi || '-' },
                ]}
                kartEylemleri={(it) => (
                  <>
                    <Button variant="outline" onClick={() => handlePdf(it.id)}><FileDown className="h-4 w-4 mr-1" />PDF</Button>
                    <Button variant="outline" className="text-red-600" onClick={() => handleDelete(it.id)}><Trash2 className="h-4 w-4 mr-1" />Sil</Button>
                  </>
                )}
              >
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-gray-50 border-y">
                    <tr>
                      <th className="text-left px-3 py-2">Firma</th>
                      <th className="text-left px-3 py-2">Proje</th>
                      <th className="text-left px-3 py-2">Bölüm</th>
                      <th className="text-left px-3 py-2">Kontrolör</th>
                      <th className="text-left px-3 py-2">Tarih</th>
                      <th className="text-left px-3 py-2">Durum</th>
                      <th className="text-left px-3 py-2">Risk</th>
                      <th className="text-right px-3 py-2">İşlem</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((it) => {
                      const r = maxRisk(it.entries);
                      return (
                        <tr key={it.id} className="border-b hover:bg-gray-50">
                          <td className="px-3 py-2 font-medium">{it.firma_adi || '-'}</td>
                          <td className="px-3 py-2">{it.project_adi || '-'}</td>
                          <td className="px-3 py-2">{it.technical_specs?.section || '-'}</td>
                          <td className="px-3 py-2">{it.inspector_adi || '-'}</td>
                          <td className="px-3 py-2">{it.inspection_date || '-'}</td>
                          <td className="px-3 py-2">
                            <Badge
                              className={
                                it.status === 'Uygun Değil'
                                  ? 'bg-red-100 text-red-800 hover:bg-red-200'
                                  : 'bg-green-100 text-green-800 hover:bg-green-200'
                              }
                            >
                              {it.status || 'Uygun'}
                            </Badge>
                          </td>
                          <td className="px-3 py-2">
                            <span className={`px-2 py-0.5 rounded text-xs font-medium ${RISK_COLORS[r]}`}>{RISK_LABELS[r]}</span>
                          </td>
                          <td className="px-3 py-2 text-right">
                            <div className="inline-flex gap-1">
                              <Button size="sm" variant="ghost" aria-label="Görüntüle" onClick={() => navigate(`/raf-kontrol/${it.id}`)} data-testid={`view-raf-${it.id}`}><Eye className="h-4 w-4" /></Button>
                              <Button size="sm" variant="ghost" aria-label="PDF indir" onClick={() => handlePdf(it.id)} data-testid={`pdf-raf-${it.id}`}><FileDown className="h-4 w-4" /></Button>
                              <Button size="sm" variant="ghost" aria-label="Sil" onClick={() => handleDelete(it.id)} data-testid={`del-raf-${it.id}`}><Trash2 className="h-4 w-4 text-red-600" /></Button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              </ResponsiveTable>
            )}
          </CardContent>
        </Card>
      </div>
    </Layout>
  );
}
