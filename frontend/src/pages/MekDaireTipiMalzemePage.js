/**
 * MekDaireTipiMalzemePage — Daire tiplerine göre otomatik oluşturulan malzeme listesi.
 * Backend `/api/mek/daire-tipi-malzeme` çağrısıyla matris çıkarılır,
 * Excel dışa aktarım buton ile indirilir.
 */
import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { cachedGet } from '@/services/offlineReadApi';
import OnbellekRozeti from '@/components/OnbellekRozeti';
import OnlineOnlyButton from '@/components/OnlineOnlyButton';
import Layout from '@/components/Layout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Download, LayoutGrid, FolderOpen, AlertTriangle } from 'lucide-react';
import { toast } from 'sonner';

const API = process.env.REACT_APP_BACKEND_URL;
const authHeader = () => {
  const t = localStorage.getItem('token');
  return t ? { Authorization: `Bearer ${t}` } : {};
};

const DURUM_COLOR = {
  Onaylandı: 'bg-emerald-100 text-emerald-900 border-emerald-300',
  Önerildi: 'bg-amber-100 text-amber-900 border-amber-300',
  Reddedildi: 'bg-red-100 text-red-900 border-red-300',
};

export default function MekDaireTipiMalzemePage() {
  const [projeler, setProjeler] = useState([]);
  const [projeId, setProjeId] = useState('');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [adetByTip, setAdetByTip] = useState({});  // {A: 20, B: 10}

  useEffect(() => {
    (async () => {
      try {
        const r = await cachedGet('/api/projeler');
        const list = Array.isArray(r.data) ? r.data : [];
        setProjeler(list);
        if (list.length) setProjeId(list[0].id);
      } catch {}
    })();
  }, []);

  const adetParam = () => {
    const parts = Object.entries(adetByTip)
      .filter(([, v]) => Number(v) > 0)
      .map(([k, v]) => `${k}:${Number(v)}`);
    return parts.length ? parts.join(',') : '';
  };

  const load = useCallback(async () => {
    if (!projeId) return;
    setLoading(true);
    try {
      const qp = new URLSearchParams({ proje_id: projeId });
      const ap = adetParam();
      if (ap) qp.append('daire_adedi', ap);
      const r = await cachedGet(`/api/mek/daire-tipi-malzeme?${qp.toString()}`);
      setData(r.data);
      // Backend'den gelen tip_adet'i ilk yüklemede UI'a yansıt
      if (!Object.keys(adetByTip).length && r.data?.tip_adet) setAdetByTip(r.data.tip_adet);
    } catch (e) {
      toast.error(e.response?.data?.detail || 'Veri alınamadı');
    } finally { setLoading(false); }
  }, [projeId, adetByTip]);  // eslint-disable-line
  useEffect(() => { load(); }, [projeId]);  // eslint-disable-line

  const downloadExcel = async () => {
    try {
      const qp = new URLSearchParams({ proje_id: projeId });
      const ap = adetParam();
      if (ap) qp.append('daire_adedi', ap);
      const r = await fetch(`${API}/api/mek/daire-tipi-malzeme/excel?${qp.toString()}`, { headers: authHeader() });
      if (!r.ok) throw new Error('indirilemedi');
      const b = await r.blob();
      const url = URL.createObjectURL(b);
      const a = document.createElement('a');
      a.href = url; a.download = `daire-tipi-malzeme-${projeId.slice(0, 8)}.xlsx`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch { toast.error('Excel indirilemedi'); }
  };

  const tipler = data?.tipler || [];
  const satirlar = data?.satirlar || [];
  const eksik = data?.eksik_onay_mahaller || [];

  return (
    <Layout>
      <div className="max-w-7xl mx-auto p-4 space-y-4" data-testid="daire-tipi-page">
        <div className="flex items-center gap-3 flex-wrap">
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <LayoutGrid className="h-6 w-6 text-emerald-700" />
            Daire Tipi Malzeme Listesi
          </h1>
          <OnbellekRozeti />
          <div className="flex-1" />
          <Select value={projeId} onValueChange={setProjeId}>
            <SelectTrigger className="w-64" data-testid="dt-proje-select"><SelectValue placeholder="Proje seçin" /></SelectTrigger>
            <SelectContent>
              {projeler.map(p => <SelectItem key={p.id} value={p.id}>{p.proje_adi || p.name || p.id}</SelectItem>)}
            </SelectContent>
          </Select>
          <Link to="/mek/mahal-listesi">
            <Button variant="outline" size="sm" data-testid="dt-goto-mahal">
              <FolderOpen className="h-4 w-4 mr-1" />Mahal Listesi
            </Button>
          </Link>
          <OnlineOnlyButton onClick={downloadExcel} size="sm" disabled={!tipler.length} data-testid="dt-excel">
            <Download className="h-4 w-4 mr-1" />Excel İndir
          </OnlineOnlyButton>
        </div>

        {loading && <p className="text-center text-sm text-slate-500">Yükleniyor…</p>}

        {tipler.length > 0 && (
          <Card data-testid="dt-adet-card">
            <CardHeader className="pb-2"><CardTitle className="text-sm">Daire Adedi (Blok Toplamı için)</CardTitle></CardHeader>
            <CardContent>
              <div className="flex items-end gap-3 flex-wrap">
                {tipler.map(t => (
                  <div key={t} className="flex flex-col gap-1">
                    <Label className="text-xs">Tip {t}</Label>
                    <Input type="number" min={0} className="w-24 h-9"
                      value={adetByTip[t] ?? ''}
                      onChange={(e) => setAdetByTip({ ...adetByTip, [t]: e.target.value })}
                      data-testid={`dt-adet-${t}`} />
                  </div>
                ))}
                <Button size="sm" onClick={load} data-testid="dt-adet-uygula">Blok Toplamını Hesapla</Button>
                <p className="text-xs text-slate-500">Adetler Excel'de "Blok Toplamı" sütununda ve "Daire Adedi" satırında görünür.</p>
              </div>
            </CardContent>
          </Card>
        )}

        {data && (
          <>
            <Card>
              <CardContent className="pt-5">
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
                  <SummaryCell label="Daire Tipi" value={tipler.length} />
                  <SummaryCell label="Malzeme Satırı" value={satirlar.length} />
                  <SummaryCell label="Toplam Mahal" value={data.toplam_mahal} />
                  <SummaryCell label="Onay Bağlanmamış Mahal" value={eksik.length} color={eksik.length ? 'text-amber-600' : ''} />
                </div>
              </CardContent>
            </Card>

            {tipler.length === 0 && (
              <Card>
                <CardContent className="py-8 text-center text-sm text-slate-500">
                  Daire tipi bulunamadı. Önce <Link to="/mek/mahal-listesi" className="text-emerald-700 underline">Mahal Listesi</Link> yükleyin.
                </CardContent>
              </Card>
            )}

            {satirlar.length > 0 && (
              <Card>
                <CardHeader className="pb-2"><CardTitle className="text-sm">Daire Tipi × Malzeme Matrisi</CardTitle></CardHeader>
                <CardContent className="overflow-x-auto max-md:px-3">
                  {/* Mobil: her malzeme bir kart, daire tipleri alt alta */}
                  <ul className="md:hidden space-y-3" data-testid="dt-kartlar">
                    {satirlar.map((row, i) => (
                      <li key={i} className="rounded-xl border bg-white p-3 shadow-sm">
                        <div className="font-semibold text-kart-baslik break-words">{row.malzeme_cinsi}</div>
                        {row.mahaller.length > 0 && <div className="text-govde text-slate-600 break-words">{row.mahaller.join(', ')}</div>}
                        <dl className="mt-2 divide-y">
                          {tipler.map((t) => {
                            const c = row.tipler[t];
                            return (
                              <div key={t} className="flex items-start gap-2 py-1.5 text-govde">
                                <dt className="w-16 shrink-0 font-medium text-slate-700">Tip {t}</dt>
                                <dd className="min-w-0 flex-1">
                                  {!c ? <span className="text-slate-400">—</span> : (
                                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                      <span className={`rounded border px-2 py-0.5 text-xs ${DURUM_COLOR[c.durum] || ''}`}>{c.durum}</span>
                                      {(c.durum === 'Reddedildi' || !c.marka)
                                        ? <span className="font-semibold text-red-700">Onaylı marka yok</span>
                                        : <span className="break-words"><b>{c.marka}</b>{c.firma ? ` · ${c.firma}` : ''}</span>}
                                    </div>
                                  )}
                                </dd>
                              </div>
                            );
                          })}
                        </dl>
                      </li>
                    ))}
                  </ul>
                  <table className="w-full text-xs border-collapse max-md:hidden" data-testid="dt-matrix">
                    <thead>
                      <tr className="bg-slate-100">
                        <th className="border p-2 text-left w-64">Malzeme Cinsi</th>
                        <th className="border p-2 text-left w-40">Mahaller</th>
                        {tipler.map(t => (
                          <th key={t} className="border p-2 text-center min-w-[160px]">
                            Tip {t}
                            {adetByTip[t] > 0 && <div className="text-[10px] font-normal text-slate-500">{adetByTip[t]} daire</div>}
                          </th>
                        ))}
                        {Object.values(adetByTip).some(v => Number(v) > 0) && (
                          <th className="border p-2 text-center w-28 bg-emerald-50">Blok Toplamı</th>
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {satirlar.map((row, i) => {
                        const hasAdet = Object.values(adetByTip).some(v => Number(v) > 0);
                        let satirToplam = 0;
                        tipler.forEach(t => {
                          if (row.tipler[t] && Number(adetByTip[t]) > 0) satirToplam += Number(adetByTip[t]);
                        });
                        return (
                        <tr key={i} data-testid={`dt-row-${i}`}>
                          <td className="border p-2 align-top font-medium">{row.malzeme_cinsi}</td>
                          <td className="border p-2 align-top text-slate-600">{row.mahaller.join(', ')}</td>
                          {tipler.map(t => {
                            const c = row.tipler[t];
                            if (!c) return <td key={t} className="border p-2 text-center text-slate-300">—</td>;
                            const isOnayliYok = c.durum === 'Reddedildi' || !c.marka;
                            return (
                              <td key={t} className="border p-2 align-top">
                                <div className={`inline-block px-2 py-0.5 rounded border text-[11px] mb-1 ${DURUM_COLOR[c.durum] || ''}`}>
                                  {c.durum}
                                </div>
                                {isOnayliYok ? (
                                  <div className="font-semibold text-red-700">Onaylı marka yok</div>
                                ) : (
                                  <>
                                    <div className="font-semibold">{c.marka || '—'}</div>
                                    <div className="text-slate-500">{c.firma || '—'}</div>
                                  </>
                                )}
                              </td>
                            );
                          })}
                          {hasAdet && (
                            <td className="border p-2 text-center font-bold bg-emerald-50" data-testid={`dt-toplam-${i}`}>{satirToplam || '—'}</td>
                          )}
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </CardContent>
              </Card>
            )}

            {eksik.length > 0 && (
              <Card className="border-amber-300">
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm flex items-center gap-2 text-amber-700">
                    <AlertTriangle className="h-4 w-4" />Onay Kalemiyle Eşleşmemiş Mahaller ({eksik.length})
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="flex flex-wrap gap-1.5">
                    {eksik.slice(0, 50).map(m => (
                      <Badge key={m.id} variant="outline" className="text-xs border-amber-300">
                        {m.daire_tipi ? `[${m.daire_tipi}] ` : ''}{m.mahal_adi}
                      </Badge>
                    ))}
                    {eksik.length > 50 && <span className="text-xs text-slate-500">+{eksik.length - 50} daha…</span>}
                  </div>
                  <p className="text-xs text-slate-500 mt-2">
                    Bu mahaller Malzeme Onayı'ndaki herhangi bir kaleme bağlanmamış; onay kaleminde "Mahal Maddeleri" seçerek eşleyin.
                  </p>
                </CardContent>
              </Card>
            )}
          </>
        )}
      </div>
    </Layout>
  );
}

function SummaryCell({ label, value, color }) {
  return (
    <div className="border rounded p-3 bg-slate-50">
      <div className="text-xs text-slate-500">{label}</div>
      <div className={`text-2xl font-bold ${color || 'text-slate-800'}`}>{value ?? 0}</div>
    </div>
  );
}
