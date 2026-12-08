/**
 * MekBelgeTakibiPage — Malzeme Onay belgelerinin süresi/durum takibi dashboard'ı.
 * - Proje seçici
 * - Özet kartları (toplam, onaylı yok, dolmuş, 30 gün, 60 gün, geçerli)
 * - Kullanılacak Markalar tablosu (en kritik en üstte)
 * - Haftalık e-posta özeti yer tutucusu (Cuma 17:00)
 */
import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { cachedGet } from '@/services/offlineReadApi';
import OnbellekRozeti from '@/components/OnbellekRozeti';
import ResponsiveTable from '@/components/mobil/ResponsiveTable';
import { toast } from 'sonner';
import Layout from '@/components/Layout';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { Input } from '@/components/ui/input';
import { ArrowLeft, AlertTriangle, CheckCircle2, Clock, Mail, Eye, RefreshCw } from 'lucide-react';


const BELGE_STATU_RENK = {
  'Geçerli': 'bg-emerald-100 text-emerald-700 border-emerald-300',
  '60 gün içinde': 'bg-amber-100 text-amber-700 border-amber-300',
  '30 gün içinde': 'bg-orange-100 text-orange-700 border-orange-300',
  'Süresi dolmuş': 'bg-red-100 text-red-700 border-red-300',
  'Bilinmiyor': 'bg-slate-100 text-slate-600 border-slate-200',
};

export default function MekBelgeTakibiPage() {
  const nav = useNavigate();
  const [projeler, setProjeler] = useState([]);
  const [projectId, setProjectId] = useState('');
  const [ozet, setOzet] = useState(null);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState('__all__');
  const [email, setEmail] = useState(() => {
    try { return JSON.parse(localStorage.getItem('mekBelgeEmail') || 'null') || { aktif: false, adres: '' }; }
    catch { return { aktif: false, adres: '' }; }
  });

  useEffect(() => {
    (async () => {
      try {
        const { data } = await cachedGet('/api/projeler');
        setProjeler(data || []);
        if (data?.length) setProjectId(data[0].id);
      } catch { toast.error('Projeler alınamadı'); }
    })();
  }, []);

  useEffect(() => { if (projectId) load(); }, [projectId]);

  const load = async () => {
    setLoading(true);
    try {
      const [o, r] = await Promise.all([
        cachedGet('/api/mek/onay/belge-ozet', { params: { proje_id: projectId } }),
        cachedGet('/api/mek/onay/kullanilacak-markalar', { params: { proje_id: projectId } }),
      ]);
      setOzet(o.data);
      setRows(r.data || []);
    } catch (e) {
      toast.error(e.response?.data?.detail || 'Veriler alınamadı');
    } finally { setLoading(false); }
  };

  const saveEmail = (next) => {
    setEmail(next);
    localStorage.setItem('mekBelgeEmail', JSON.stringify(next));
    toast.success('Ayar kaydedildi');
  };

  const filtered = useMemo(() => {
    if (filter === '__all__') return rows;
    if (filter === 'onayli_yok') return rows.filter(r => !r.onayli_var_mi);
    return rows.filter(r => r.kullanilacak_marka?.belge_statusu === filter);
  }, [rows, filter]);

  return (
    <Layout>
      <div className="max-w-7xl mx-auto px-3 sm:px-6 py-6 space-y-4">
        {/* Üst */}
        <div className="flex items-center gap-3 flex-wrap">
          <Button variant="outline" size="sm" onClick={() => nav('/mek/onay')} data-testid="btn-geri">
            <ArrowLeft className="h-4 w-4 mr-1" />Geri
          </Button>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-gray-900">Belge Süresi Takibi</h1>
            <OnbellekRozeti />
            <p className="text-xs text-gray-500">TSE belgeleri · geçerlilik ve kritik uyarılar</p>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <Button size="sm" variant="ghost" onClick={load} disabled={loading}>
              <RefreshCw className={`h-4 w-4 mr-1 ${loading ? 'animate-spin' : ''}`} />Yenile
            </Button>
          </div>
        </div>

        {/* Proje seçici */}
        <Card>
          <CardContent className="p-4 grid grid-cols-1 md:grid-cols-3 gap-3">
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
              <Label>Filtre</Label>
              <Select value={filter} onValueChange={setFilter}>
                <SelectTrigger data-testid="select-filter"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__all__">Tümü</SelectItem>
                  <SelectItem value="onayli_yok">Onaylı Marka Yok</SelectItem>
                  <SelectItem value="Süresi dolmuş">Süresi Dolmuş</SelectItem>
                  <SelectItem value="30 gün içinde">30 Gün İçinde</SelectItem>
                  <SelectItem value="60 gün içinde">60 Gün İçinde</SelectItem>
                  <SelectItem value="Geçerli">Geçerli</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </CardContent>
        </Card>

        {/* Özet kartları */}
        {ozet && (
          <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
            <SummaryCard label="Toplam Kalem" value={ozet.toplam_kalem} icon={Clock} color="text-slate-700" bg="bg-slate-50" testId="ozet-toplam" />
            <SummaryCard label="Onaylı Yok" value={ozet.onayli_yok} icon={AlertTriangle} color="text-red-700" bg="bg-red-50" testId="ozet-onayli-yok" />
            <SummaryCard label="Süresi Dolmuş" value={ozet.belge_dolmus} icon={AlertTriangle} color="text-red-700" bg="bg-red-50" testId="ozet-dolmus" />
            <SummaryCard label="30 Gün İçinde" value={ozet.belge_30_gun} icon={Clock} color="text-orange-700" bg="bg-orange-50" testId="ozet-30" />
            <SummaryCard label="60 Gün İçinde" value={ozet.belge_60_gun} icon={Clock} color="text-amber-700" bg="bg-amber-50" testId="ozet-60" />
            <SummaryCard label="Geçerli" value={ozet.belge_gecerli} icon={CheckCircle2} color="text-emerald-700" bg="bg-emerald-50" testId="ozet-gecerli" />
          </div>
        )}

        {/* Haftalık e-posta özeti placeholder */}
        <Card className="border-dashed border-amber-200 bg-amber-50/40">
          <CardHeader className="pb-2">
            <CardTitle className="text-base flex items-center gap-2">
              <Mail className="h-4 w-4 text-amber-700" />Haftalık E-Posta Özeti
              <Badge className="ml-2 border bg-white text-amber-700 border-amber-300 text-[10px]">Yakında — Önizleme</Badge>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-xs text-gray-600">
              Her <b>Cuma 17:00</b>'de bu özet (toplam, dolmuş, 30 gün ve 60 gün içinde) seçtiğiniz e-posta adresine
              otomatik gönderilecek. Şu an bu bir yer tutucudur; gerçek gönderim altyapısı bir sonraki fazda eklenecek.
            </p>
            <div className="flex items-center gap-3 flex-wrap">
              <label className="flex items-center gap-2 text-sm max-md:min-h-dokunma max-md:w-full">
                <Switch checked={email.aktif} onCheckedChange={(v) => saveEmail({ ...email, aktif: v })} data-testid="switch-email-aktif" />
                Haftalık özet gönderimi
              </label>
              <Input
                className="max-w-sm"
                type="email"
                placeholder="ornek@firma.com"
                value={email.adres}
                onChange={(e) => setEmail({ ...email, adres: e.target.value })}
                onBlur={() => saveEmail(email)}
                data-testid="input-email"
              />
              <span className="text-xs text-gray-500">Zamanlama: Cuma 17:00 (TR)</span>
            </div>
          </CardContent>
        </Card>

        {/* Kullanılacak markalar listesi */}
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-base">Kullanılacak Markalar ({filtered.length})</CardTitle></CardHeader>
          <CardContent className="p-0 overflow-x-auto max-md:px-3 max-md:pb-3">
            {loading ? (
              <p className="text-center text-gray-500 py-8">Yükleniyor...</p>
            ) : filtered.length === 0 ? (
              <p className="text-center text-gray-500 py-8">Bu filtreye uygun kayıt yok.</p>
            ) : (
              <ResponsiveTable
                satirlar={filtered}
                satirAnahtari={(r) => r.kalem_id}
                satiraTikla={(r) => nav(`/mek/onay/${r.dosya_id}`)}
                mobilAlanSayisi={4}
                kolonlar={[
                  { key: 'malzeme', baslik: 'Malzeme', mobil: 'baslik', render: (r) => `${r.sira_no}. ${r.malzeme_cinsi}` },
                  { key: 'durum', baslik: 'Durum', mobil: 'rozet', render: (r) => {
                    const statu = r.kullanilacak_marka?.belge_statusu || (r.onayli_var_mi ? 'Bilinmiyor' : 'Onaylı Yok');
                    return <Badge className={`${BELGE_STATU_RENK[statu] || 'bg-red-100 text-red-700 border-red-300'} border text-xs`}>{statu}</Badge>;
                  } },
                  { key: 'marka', baslik: 'Marka', mobil: 'alan', render: (r) => r.kullanilacak_marka
                    ? `${r.kullanilacak_marka.marka}${r.kullanilacak_marka.firma_unvani ? ` (${r.kullanilacak_marka.firma_unvani})` : ''}`
                    : <span className="text-red-600 font-semibold">Onaylı marka yok</span> },
                  { key: 'belge', baslik: 'Belge No', mobil: 'alan', render: (r) => r.kullanilacak_marka?.belge_no || '—' },
                  { key: 'gecerlilik', baslik: 'Geçerlilik', mobil: 'alan', render: (r) => {
                    const km = r.kullanilacak_marka;
                    return `${km?.belge_gecerlilik_tarihi || '—'}${typeof km?.kalan_gun === 'number' ? ` (${km.kalan_gun} gün)` : ''}`;
                  } },
                  { key: 'yedek', baslik: 'Yedek', mobil: 'alan', render: (r) => (r.yedekler?.length ? `${r.yedekler.length} yedek` : '—') },
                ]}
              >
              <table className="w-full text-sm">
                <thead className="bg-gray-50 border-b">
                  <tr>
                    <th className="px-2 py-2 text-left font-semibold w-12">#</th>
                    <th className="px-2 py-2 text-left font-semibold">Malzeme Cinsi</th>
                    <th className="px-2 py-2 text-left font-semibold">Kullanılacak Marka</th>
                    <th className="px-2 py-2 text-left font-semibold">Belge No</th>
                    <th className="px-2 py-2 text-left font-semibold">Geçerlilik</th>
                    <th className="px-2 py-2 text-left font-semibold">Durum</th>
                    <th className="px-2 py-2 text-left font-semibold">Yedek</th>
                    <th className="px-2 py-2 text-left font-semibold w-16"></th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((r) => {
                    const km = r.kullanilacak_marka;
                    const statu = km?.belge_statusu || (r.onayli_var_mi ? 'Bilinmiyor' : 'Onaylı Yok');
                    return (
                      <tr key={r.kalem_id} className="border-b hover:bg-gray-50" data-testid={`belge-row-${r.kalem_id}`}>
                        <td className="px-2 py-2 font-semibold text-gray-700">{r.sira_no}</td>
                        <td className="px-2 py-2 min-w-[240px]">{r.malzeme_cinsi}</td>
                        <td className="px-2 py-2">
                          {km ? (
                            <>
                              <div className="font-medium text-gray-900">{km.marka}</div>
                              {km.firma_unvani && <div className="text-xs text-gray-500">{km.firma_unvani}</div>}
                            </>
                          ) : <span className="text-red-600 text-xs font-semibold">— Onaylı Marka Yok</span>}
                        </td>
                        <td className="px-2 py-2 text-xs text-gray-700">{km?.belge_no || '—'}</td>
                        <td className="px-2 py-2 text-xs text-gray-700">
                          {km?.belge_gecerlilik_tarihi || '—'}
                          {typeof km?.kalan_gun === 'number' && <span className="text-gray-500 ml-1">({km.kalan_gun}g)</span>}
                        </td>
                        <td className="px-2 py-2">
                          <Badge className={`${BELGE_STATU_RENK[statu] || 'bg-red-100 text-red-700 border-red-300'} border text-[10px]`}>
                            {statu}
                          </Badge>
                        </td>
                        <td className="px-2 py-2 text-xs text-gray-600">
                          {r.yedekler?.length ? `${r.yedekler.length} yedek` : '—'}
                        </td>
                        <td className="px-2 py-2">
                          <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => nav(`/mek/onay/${r.dosya_id}`)} title="Dosyayı aç" aria-label="Dosyayı aç">
                            <Eye className="h-4 w-4" />
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              </ResponsiveTable>
            )}
          </CardContent>
        </Card>
      </div>
    </Layout>
  );
}

function SummaryCard({ label, value, icon: Icon, color, bg, testId }) {
  return (
    <Card>
      <CardContent className="p-3 flex items-center gap-3" data-testid={testId}>
        <div className={`p-2 rounded-lg ${bg}`}>
          <Icon className={`h-5 w-5 ${color}`} />
        </div>
        <div>
          <p className="text-[10px] max-md:text-xs uppercase tracking-wide text-gray-500">{label}</p>
          <p className={`text-xl font-bold ${color}`}>{value ?? 0}</p>
        </div>
      </CardContent>
    </Card>
  );
}
