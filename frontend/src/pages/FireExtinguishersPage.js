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
import { Plus, Search, FileDown, Trash2, Flame, Eye } from 'lucide-react';

const API = `${process.env.REACT_APP_BACKEND_URL}/api/fire-extinguishers`;

export default function FireExtinguishersPage() {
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
    } catch { toast.error('Kayıtlar alınamadı'); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, []);

  const handleDelete = async (id) => {
    if (!window.confirm('Bu yangın tüpü kontrol kaydını silmek istediğinize emin misiniz?')) return;
    try { await axios.delete(`${API}/${id}`, { headers }); toast.success('Silindi'); load(); }
    catch { toast.error('Silme başarısız'); }
  };
  const handlePdf = async (id) => {
    try {
      const res = await axios.get(`${API}/${id}/pdf`, { headers, responseType: 'blob' });
      const url = URL.createObjectURL(new Blob([res.data], { type: 'application/pdf' }));
      const a = document.createElement('a'); a.href = url; a.download = `yangin-tupu-${id.slice(0,8)}.pdf`;
      document.body.appendChild(a); a.click();
      setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 500);
    } catch { toast.error('PDF indirilemedi'); }
  };

  return (
    <Layout>
      <div className="max-w-7xl mx-auto p-4 space-y-4 max-md:px-0 max-md:pt-0">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
              <Flame className="h-6 w-6 text-red-600" /> Yangın Tüpleri Kontrolleri
            </h1>
            <p className="text-sm text-gray-500">Periyodik yangın söndürme cihazı denetim raporları.</p>
          </div>
          <Button onClick={() => navigate('/yangin-tupu/yeni')} className="gap-2 bg-red-600 hover:bg-red-700 max-md:min-h-dokunma max-md:w-full" data-testid="new-fe-btn">
            <Plus className="h-4 w-4" /> Yeni Kontrol
          </Button>
        </div>

        <Card>
          <CardContent className="pt-4">
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                <Input value={q} onChange={(e) => setQ(e.target.value)} onKeyPress={(e) => e.key === 'Enter' && load()} placeholder="Firma / proje / kontrolör ara..." className="pl-10 h-11" data-testid="fe-search" />
              </div>
              <Button onClick={load} className="h-11">Ara</Button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-base">Kayıtlar ({items.length})</CardTitle></CardHeader>
          <CardContent>
            {loading ? <div className="py-10 text-center text-gray-500">Yükleniyor…</div> :
              items.length === 0 ? (
                <div className="py-16 text-center text-gray-500">
                  <Flame className="h-12 w-12 mx-auto mb-3 text-gray-300" />
                  <p>Henüz kayıt yok. "Yeni Kontrol" ile başlayın.</p>
                </div>
              ) : (
                <ResponsiveTable
                  satirlar={items}
                  satiraTikla={(it) => navigate(`/yangin-tupu/${it.id}`)}
                  kolonlar={[
                    { key: 'firma', baslik: 'Firma', mobil: 'baslik', render: (it) => it.firma_adi || it.project_adi || '-' },
                    { key: 'durum', baslik: 'Durum', mobil: 'rozet', render: (it) => (
                      <Badge className={it.status === 'Uygun Değil' ? 'bg-red-100 text-red-800' : 'bg-green-100 text-green-800'}>{it.status || 'Uygun'}</Badge>
                    ) },
                    { key: 'proje', baslik: 'Proje', mobil: 'alan', render: (it) => it.project_adi || '-' },
                    { key: 'tarih', baslik: 'Tarih', mobil: 'alan', render: (it) => `${it.inspection_date || '-'} · ${(it.items || []).length} tüp` },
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
                        <th className="text-left px-3 py-2">Kontrolör</th>
                        <th className="text-left px-3 py-2">Tarih</th>
                        <th className="text-center px-3 py-2">Tüp Sayısı</th>
                        <th className="text-left px-3 py-2">Durum</th>
                        <th className="text-right px-3 py-2">İşlem</th>
                      </tr>
                    </thead>
                    <tbody>
                      {items.map((it) => (
                        <tr key={it.id} className="border-b hover:bg-gray-50">
                          <td className="px-3 py-2 font-medium">{it.firma_adi || '-'}</td>
                          <td className="px-3 py-2">{it.project_adi || '-'}</td>
                          <td className="px-3 py-2">{it.inspector_adi || '-'}</td>
                          <td className="px-3 py-2">{it.inspection_date || '-'}</td>
                          <td className="px-3 py-2 text-center">{(it.items || []).length}</td>
                          <td className="px-3 py-2">
                            <Badge className={it.status === 'Uygun Değil' ? 'bg-red-100 text-red-800 hover:bg-red-200' : 'bg-green-100 text-green-800 hover:bg-green-200'}>
                              {it.status || 'Uygun'}
                            </Badge>
                          </td>
                          <td className="px-3 py-2 text-right">
                            <div className="inline-flex gap-1">
                              <Button size="sm" variant="ghost" aria-label="Görüntüle" onClick={() => navigate(`/yangin-tupu/${it.id}`)}><Eye className="h-4 w-4" /></Button>
                              <Button size="sm" variant="ghost" aria-label="PDF indir" onClick={() => handlePdf(it.id)}><FileDown className="h-4 w-4" /></Button>
                              <Button size="sm" variant="ghost" aria-label="Sil" onClick={() => handleDelete(it.id)}><Trash2 className="h-4 w-4 text-red-600" /></Button>
                            </div>
                          </td>
                        </tr>
                      ))}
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
