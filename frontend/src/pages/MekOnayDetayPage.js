/**
 * MekOnayDetayPage — Tek bir Malzeme Onay Dosyası detayı.
 * - Üst başlık: dosya adı, sunum/onay yazısı, durum
 * - Aksiyonlar: Excel şablon indir, Excel içe aktar, Excel dışa aktar, Onay PDF yükle/görüntüle
 * - Kalemler tablosu (satır başına 1+ marka); marka durum toggle + belge yükle/indir
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { cachedGet } from '@/services/offlineReadApi';
import OnbellekRozeti from '@/components/OnbellekRozeti';
import OnlineOnlyButton from '@/components/OnlineOnlyButton';
import { toast } from 'sonner';
import Layout from '@/components/Layout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import FotoSec from '@/components/FotoSec';
import {
  ArrowLeft, Download, Upload, FileSpreadsheet, FileText as FileTextIco, FileUp,
  Plus, Trash2, CheckCircle2, XCircle, Clock, Save, RefreshCw, Paperclip,
} from 'lucide-react';

const API = process.env.REACT_APP_BACKEND_URL;
const authHeader = () => {
  const t = localStorage.getItem('token');
  return t ? { Authorization: `Bearer ${t}` } : {};
};

const DURUM_LIST = ['Hazırlanıyor', 'Sunuldu', 'Onaylandı', 'Kısmen onaylandı', 'Reddedildi'];
const DURUM_RENK = {
  'Hazırlanıyor': 'bg-slate-100 text-slate-700 border-slate-300',
  'Sunuldu': 'bg-blue-100 text-blue-700 border-blue-300',
  'Onaylandı': 'bg-emerald-100 text-emerald-700 border-emerald-300',
  'Kısmen onaylandı': 'bg-amber-100 text-amber-700 border-amber-300',
  'Reddedildi': 'bg-red-100 text-red-700 border-red-300',
};

const MARKA_DURUM_RENK = {
  'Önerildi': 'bg-sky-100 text-sky-700 border-sky-300',
  'Onaylandı': 'bg-emerald-100 text-emerald-700 border-emerald-300',
  'Reddedildi': 'bg-red-100 text-red-700 border-red-300 line-through',
};

const BELGE_STATU_RENK = {
  'Geçerli': 'bg-emerald-50 text-emerald-700 border-emerald-200',
  '60 gün içinde': 'bg-amber-50 text-amber-700 border-amber-200',
  '30 gün içinde': 'bg-orange-50 text-orange-700 border-orange-200',
  'Süresi dolmuş': 'bg-red-50 text-red-700 border-red-200',
  'Bilinmiyor': 'bg-slate-50 text-slate-600 border-slate-200',
};

export default function MekOnayDetayPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const [dosya, setDosya] = useState(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editHeader, setEditHeader] = useState(false);
  const [header, setHeader] = useState({ dosya_adi: '', sunum_sayi: '', sunum_tarih: '', onay_sayi: '', onay_tarih: '', durum: 'Hazırlanıyor', aciklama: '' });
  const excelFileRef = useRef(null);
  const onayPdfRef = useRef(null);
  const belgeFileRef = useRef(null);
  const [belgeTarget, setBelgeTarget] = useState(null); // {kalem_id, sira, mevcut}
  const [belgeForm, setBelgeForm] = useState({ belge_no: '', gecerlilik: '' });
  const [newKalemOpen, setNewKalemOpen] = useState(false);
  const [newKalem, setNewKalem] = useState({ malzeme_cinsi: '', firma_unvani: '', marka: '', standart: '', belge_no: '', gecerlilik: '' });

  const load = async () => {
    setLoading(true);
    try {
      const { data } = await cachedGet(`/api/mek/onay-dosyalari/${id}`, { tekil: true });
      setDosya(data);
      setHeader({
        dosya_adi: data.dosya_adi || '',
        sunum_sayi: data.sunum_yazisi?.sayi || '',
        sunum_tarih: data.sunum_yazisi?.tarih || '',
        onay_sayi: data.onay_yazisi?.sayi || '',
        onay_tarih: data.onay_yazisi?.tarih || '',
        durum: data.durum || 'Hazırlanıyor',
        aciklama: data.aciklama || '',
      });
    } catch (e) {
      toast.error(e.response?.data?.detail || 'Dosya yüklenemedi');
    } finally { setLoading(false); }
  };

  useEffect(() => { if (id) load(); }, [id]);

  const saveHeader = async () => {
    setSaving(true);
    try {
      const body = {
        dosya_adi: header.dosya_adi.trim(),
        sunum_yazisi: { sayi: header.sunum_sayi || null, tarih: header.sunum_tarih || null },
        onay_yazisi: {
          ...(dosya.onay_yazisi || {}),
          sayi: header.onay_sayi || null,
          tarih: header.onay_tarih || null,
        },
        durum: header.durum,
        aciklama: header.aciklama || null,
      };
      await axios.put(`${API}/api/mek/onay-dosyalari/${id}`, body, { headers: authHeader() });
      toast.success('Dosya bilgileri güncellendi');
      setEditHeader(false);
      load();
    } catch (e) {
      toast.error(e.response?.data?.detail || 'Güncellenemedi');
    } finally { setSaving(false); }
  };

  // Excel şablon indir
  const downloadTemplate = async () => {
    try {
      const resp = await axios.get(`${API}/api/mek/onay/excel/template`, {
        headers: authHeader(),
        responseType: 'blob',
      });
      const url = URL.createObjectURL(resp.data);
      const a = document.createElement('a'); a.href = url; a.download = 'malzeme_onay_sablon.xlsx'; a.click();
      URL.revokeObjectURL(url);
    } catch (e) { toast.error('Şablon indirilemedi'); }
  };

  const exportExcel = async () => {
    try {
      const resp = await axios.get(`${API}/api/mek/onay-dosyalari/${id}/excel/export`, {
        headers: authHeader(),
        responseType: 'blob',
      });
      const url = URL.createObjectURL(resp.data);
      const a = document.createElement('a'); a.href = url; a.download = `${(dosya?.dosya_adi || 'onay').replace(/\s+/g, '_')}.xlsx`; a.click();
      URL.revokeObjectURL(url);
    } catch (e) { toast.error('Excel dışa aktarılamadı'); }
  };

  const importExcel = async (file, replace) => {
    if (!file) return;
    try {
      const fd = new FormData();
      fd.append('file', file);
      const { data } = await axios.post(
        `${API}/api/mek/onay-dosyalari/${id}/excel/import?replace=${replace ? 'true' : 'false'}`,
        fd,
        { headers: { ...authHeader(), 'Content-Type': 'multipart/form-data' } },
      );
      toast.success(`${data.eklenen} kalem eklendi${data.uyarilar?.length ? ` · ${data.uyarilar.length} uyarı` : ''}`);
      if (data.uyarilar?.length) console.warn('Excel import uyarıları:', data.uyarilar);
      load();
    } catch (e) {
      toast.error(e.response?.data?.detail || 'İçe aktarma başarısız');
    }
  };

  const uploadOnayPdf = async (file) => {
    if (!file) return;
    try {
      const fd = new FormData();
      fd.append('file', file);
      await axios.post(`${API}/api/mek/onay-dosyalari/${id}/onay-pdf`, fd, {
        headers: { ...authHeader(), 'Content-Type': 'multipart/form-data' },
      });
      toast.success('Onay yazısı PDF yüklendi');
      load();
    } catch (e) { toast.error(e.response?.data?.detail || 'PDF yüklenemedi'); }
  };

  const viewOnayPdf = async () => {
    try {
      const resp = await axios.get(`${API}/api/mek/onay-dosyalari/${id}/onay-pdf`, {
        headers: authHeader(), responseType: 'blob',
      });
      const url = URL.createObjectURL(resp.data);
      window.open(url, '_blank');
    } catch (e) { toast.error('Onay PDF açılamadı'); }
  };

  const setMarkaDurum = async (kalemId, sira, newDurum) => {
    try {
      await axios.put(
        `${API}/api/mek/onay-kalemleri/${kalemId}/markalar/${sira}/durum?durum=${encodeURIComponent(newDurum)}`,
        null,
        { headers: authHeader() },
      );
      toast.success('Marka durumu güncellendi');
      load();
    } catch (e) { toast.error(e.response?.data?.detail || 'Güncellenemedi'); }
  };

  const openBelgeDialog = (kalemId, sira, mevcut) => {
    setBelgeTarget({ kalem_id: kalemId, sira, mevcut });
    setBelgeForm({ belge_no: mevcut?.belge_no || '', gecerlilik: mevcut?.belge_gecerlilik_tarihi || '' });
  };

  const uploadMarkaBelgesi = async (file) => {
    if (!file || !belgeTarget) return;
    try {
      const fd = new FormData();
      fd.append('file', file);
      if (belgeForm.belge_no) fd.append('yeni_belge_no', belgeForm.belge_no);
      if (belgeForm.gecerlilik) fd.append('yeni_gecerlilik', belgeForm.gecerlilik);
      await axios.post(
        `${API}/api/mek/onay-kalemleri/${belgeTarget.kalem_id}/markalar/${belgeTarget.sira}/belge`,
        fd,
        { headers: { ...authHeader(), 'Content-Type': 'multipart/form-data' } },
      );
      toast.success('Belge yüklendi');
      setBelgeTarget(null);
      load();
    } catch (e) { toast.error(e.response?.data?.detail || 'Belge yüklenemedi'); }
  };

  const viewMarkaBelgesi = async (kalemId, sira) => {
    try {
      const resp = await axios.get(
        `${API}/api/mek/onay-kalemleri/${kalemId}/markalar/${sira}/belge`,
        { headers: authHeader(), responseType: 'blob' },
      );
      const url = URL.createObjectURL(resp.data);
      window.open(url, '_blank');
    } catch (e) { toast.error('Belge açılamadı'); }
  };

  const deleteKalem = async (kalemId) => {
    if (!window.confirm('Bu kalemi silmek istediğinize emin misiniz?')) return;
    try {
      await axios.delete(`${API}/api/mek/onay-kalemleri/${kalemId}`, { headers: authHeader() });
      toast.success('Kalem silindi');
      load();
    } catch (e) { toast.error(e.response?.data?.detail || 'Silinemedi'); }
  };

  const createKalem = async () => {
    if (!newKalem.malzeme_cinsi.trim() || !newKalem.marka.trim()) {
      toast.error('Malzeme cinsi ve marka zorunludur'); return;
    }
    try {
      const nextSira = (dosya?.kalemler?.length || 0) + 1;
      const body = {
        dosya_id: id,
        sira_no: nextSira,
        malzeme_cinsi: newKalem.malzeme_cinsi.trim(),
        mahal_maddesi_idleri: [],
        markalar: [{
          sira: 1,
          firma_unvani: newKalem.firma_unvani || null,
          marka: newKalem.marka.trim(),
          standart: newKalem.standart || null,
          belge_no: newKalem.belge_no || null,
          belge_gecerlilik_tarihi: newKalem.gecerlilik || null,
          durum: 'Önerildi',
        }],
      };
      await axios.post(`${API}/api/mek/onay-kalemleri`, body, { headers: authHeader() });
      toast.success('Kalem eklendi');
      setNewKalemOpen(false);
      setNewKalem({ malzeme_cinsi: '', firma_unvani: '', marka: '', standart: '', belge_no: '', gecerlilik: '' });
      load();
    } catch (e) { toast.error(e.response?.data?.detail || 'Oluşturulamadı'); }
  };

  const toplamOzet = useMemo(() => {
    if (!dosya?.kalemler) return { toplam: 0, onayli: 0, bekleyen: 0 };
    let onayli = 0, bekleyen = 0;
    for (const k of dosya.kalemler) {
      if (k.kullanilacak_marka) onayli++;
      else bekleyen++;
    }
    return { toplam: dosya.kalemler.length, onayli, bekleyen };
  }, [dosya]);

  if (loading && !dosya) return <Layout><div className="max-w-7xl mx-auto px-4 py-10 text-center text-gray-500">Yükleniyor...</div></Layout>;
  if (!dosya) return <Layout><div className="max-w-7xl mx-auto px-4 py-10 text-center text-gray-500">Dosya bulunamadı</div></Layout>;

  return (
    <Layout>
      <div className="max-w-7xl mx-auto px-3 sm:px-6 py-6 space-y-4">
        {/* Üst başlık */}
        <div className="flex items-center gap-3">
          <Button variant="outline" size="sm" onClick={() => nav('/mek/onay')} data-testid="btn-geri">
            <ArrowLeft className="h-4 w-4 mr-1" />Geri
          </Button>
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-bold text-gray-900 break-words">{dosya.dosya_adi}</h1>
            <OnbellekRozeti />
            <p className="text-xs text-gray-500">
              {dosya.sunum_yazisi?.sayi ? `Sunum: ${dosya.sunum_yazisi.sayi}` : '—'}
              {dosya.sunum_yazisi?.tarih ? ` · ${dosya.sunum_yazisi.tarih}` : ''}
              {dosya.onay_yazisi?.sayi ? ` · Onay: ${dosya.onay_yazisi.sayi}` : ''}
            </p>
          </div>
          <div className="ml-auto flex items-center gap-2 flex-wrap">
            <Badge className={`${DURUM_RENK[dosya.durum] || ''} border`}>{dosya.durum}</Badge>
            <OnlineOnlyButton size="sm" variant="outline" onClick={() => setEditHeader(true)} data-testid="btn-duzenle">
              <Save className="h-4 w-4 mr-1" />Bilgileri Düzenle
            </OnlineOnlyButton>
          </div>
        </div>

        {/* Özet */}
        <div className="grid grid-cols-3 gap-3">
          <Card><CardContent className="p-4"><p className="text-xs text-gray-500">Toplam Kalem</p><p className="text-2xl font-bold text-gray-900" data-testid="ozet-toplam">{toplamOzet.toplam}</p></CardContent></Card>
          <Card><CardContent className="p-4"><p className="text-xs text-gray-500">Kullanılacak Markası Olan</p><p className="text-2xl font-bold text-emerald-700" data-testid="ozet-onayli">{toplamOzet.onayli}</p></CardContent></Card>
          <Card><CardContent className="p-4"><p className="text-xs text-gray-500">Onay Bekleyen</p><p className="text-2xl font-bold text-amber-700" data-testid="ozet-bekleyen">{toplamOzet.bekleyen}</p></CardContent></Card>
        </div>

        {/* Aksiyon çubuğu */}
        <Card>
          <CardContent className="p-3 flex flex-wrap gap-2 items-center">
            <OnlineOnlyButton size="sm" variant="outline" onClick={downloadTemplate} data-testid="btn-sablon">
              <Download className="h-4 w-4 mr-1" />Şablon İndir
            </OnlineOnlyButton>
            <input ref={excelFileRef} type="file" accept=".xlsx,.xls" className="hidden" onChange={(e) => {
              const f = e.target.files?.[0]; if (!f) return;
              const replace = window.confirm('Mevcut kalemleri silip baştan içeri aktarmak için "Tamam". Eklemeye devam etmek için "Vazgeç".');
              importExcel(f, replace);
              e.target.value = '';
            }} />
            <OnlineOnlyButton size="sm" onClick={() => excelFileRef.current?.click()} data-testid="btn-import-excel">
              <Upload className="h-4 w-4 mr-1" />Excel İçe Aktar
            </OnlineOnlyButton>
            <OnlineOnlyButton size="sm" variant="outline" onClick={exportExcel} data-testid="btn-export-excel">
              <FileSpreadsheet className="h-4 w-4 mr-1" />Excel Dışa Aktar
            </OnlineOnlyButton>
            <div className="h-6 w-px bg-gray-200 mx-1" />
            <input ref={onayPdfRef} type="file" accept="application/pdf" className="hidden" onChange={(e) => {
              const f = e.target.files?.[0]; uploadOnayPdf(f); e.target.value = '';
            }} />
            <OnlineOnlyButton size="sm" variant="outline" onClick={() => onayPdfRef.current?.click()} data-testid="btn-upload-onay-pdf">
              <FileUp className="h-4 w-4 mr-1" />Onay Yazısı PDF Yükle
            </OnlineOnlyButton>
            {dosya.onay_yazisi?.pdf_storage_path && (
              <OnlineOnlyButton size="sm" variant="outline" onClick={viewOnayPdf} data-testid="btn-view-onay-pdf">
                <FileTextIco className="h-4 w-4 mr-1" />Onay PDF Görüntüle
              </OnlineOnlyButton>
            )}
            <div className="ml-auto flex items-center gap-2">
              <Button size="sm" variant="ghost" onClick={load}><RefreshCw className="h-4 w-4 mr-1" />Yenile</Button>
              <OnlineOnlyButton size="sm" onClick={() => setNewKalemOpen(true)} data-testid="btn-yeni-kalem">
                <Plus className="h-4 w-4 mr-1" />Kalem Ekle
              </OnlineOnlyButton>
            </div>
          </CardContent>
        </Card>

        {/* Kalemler */}
        {(dosya.kalemler || []).length === 0 ? (
          <Card><CardContent className="p-8 text-center text-gray-500">
            Henüz kalem yok. &quot;Şablon İndir&quot; ile şablonu alıp &quot;Excel İçe Aktar&quot; ile yükleyebilir ya da &quot;Kalem Ekle&quot; ile tek tek girebilirsiniz.
          </CardContent></Card>
        ) : (
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-base">Kalemler ({dosya.kalemler.length})</CardTitle></CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 border-b sticky top-0">
                  <tr>
                    <th className="px-2 py-2 text-left font-semibold w-12">#</th>
                    <th className="px-2 py-2 text-left font-semibold">Malzeme Cinsi</th>
                    <th className="px-2 py-2 text-left font-semibold">Firma / Marka</th>
                    <th className="px-2 py-2 text-left font-semibold">Standart</th>
                    <th className="px-2 py-2 text-left font-semibold">TSE Belge</th>
                    <th className="px-2 py-2 text-left font-semibold">Geçerlilik</th>
                    <th className="px-2 py-2 text-left font-semibold w-44">Durum</th>
                    <th className="px-2 py-2 text-left font-semibold w-28"></th>
                  </tr>
                </thead>
                <tbody>
                  {dosya.kalemler.map((k) => {
                    const markalar = (k.markalar || []).slice().sort((a, b) => (a.sira || 0) - (b.sira || 0));
                    const kmSira = k.kullanilacak_marka?.sira;
                    return markalar.map((m, idx) => (
                      <tr key={`${k.id}-${m.sira}`} className={`border-b ${idx === 0 ? 'bg-white' : 'bg-gray-50/50'}`} data-testid={`kalem-${k.id}-marka-${m.sira}`}>
                        {idx === 0 && (
                          <>
                            <td className="px-2 py-2 align-top font-semibold text-gray-700" rowSpan={markalar.length}>{k.sira_no}</td>
                            <td className="px-2 py-2 align-top text-gray-900" rowSpan={markalar.length}>
                              <div className="break-words min-w-[220px]">{k.malzeme_cinsi}</div>
                              {k.aciklama && <div className="text-xs text-gray-500 mt-1">{k.aciklama}</div>}
                            </td>
                          </>
                        )}
                        <td className="px-2 py-2">
                          <div className="flex items-center gap-1">
                            {kmSira === m.sira && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" title="Kullanılacak marka" />}
                            <span className="font-medium text-gray-900">{m.marka}</span>
                          </div>
                          {m.firma_unvani && <div className="text-xs text-gray-500">{m.firma_unvani}</div>}
                        </td>
                        <td className="px-2 py-2 text-gray-700 text-xs">{m.standart || '—'}</td>
                        <td className="px-2 py-2 text-gray-700 text-xs">{m.belge_no || '—'}</td>
                        <td className="px-2 py-2 text-xs">
                          <div className="text-gray-700">{m.belge_gecerlilik_tarihi || '—'}</div>
                          {m.belge_statusu && (
                            <Badge className={`${BELGE_STATU_RENK[m.belge_statusu] || ''} border text-[10px] mt-0.5`}>
                              <Clock className="h-3 w-3 mr-0.5" />
                              {m.belge_statusu}{typeof m.kalan_gun === 'number' ? ` · ${m.kalan_gun}g` : ''}
                            </Badge>
                          )}
                        </td>
                        <td className="px-2 py-2">
                          <Select value={m.durum} onValueChange={(v) => setMarkaDurum(k.id, m.sira, v)}>
                            <SelectTrigger className={`h-7 text-xs ${MARKA_DURUM_RENK[m.durum] || ''}`} data-testid={`select-marka-durum-${k.id}-${m.sira}`}>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="Önerildi">Önerildi</SelectItem>
                              <SelectItem value="Onaylandı">Onaylandı</SelectItem>
                              <SelectItem value="Reddedildi">Reddedildi</SelectItem>
                            </SelectContent>
                          </Select>
                        </td>
                        <td className="px-2 py-2">
                          <div className="flex items-center gap-1">
                            {m.belge_pdf_storage_path && (
                              <OnlineOnlyButton size="icon" variant="ghost" className="h-7 w-7" title="Belgeyi görüntüle" onClick={() => viewMarkaBelgesi(k.id, m.sira)} data-testid={`btn-view-belge-${k.id}-${m.sira}`}>
                                <FileTextIco className="h-4 w-4" />
                              </OnlineOnlyButton>
                            )}
                            <OnlineOnlyButton size="icon" variant="ghost" className="h-7 w-7" title="Belge yükle/yenile" onClick={() => openBelgeDialog(k.id, m.sira, m)} data-testid={`btn-upload-belge-${k.id}-${m.sira}`}>
                              <Paperclip className="h-4 w-4" />
                            </OnlineOnlyButton>
                            {idx === 0 && (
                              <OnlineOnlyButton size="icon" variant="ghost" className="h-7 w-7 text-red-600 hover:bg-red-50" title="Kalemi sil" onClick={() => deleteKalem(k.id)} data-testid={`btn-sil-kalem-${k.id}`}>
                                <Trash2 className="h-4 w-4" />
                              </OnlineOnlyButton>
                            )}
                          </div>
                        </td>
                      </tr>
                    ));
                  })}
                </tbody>
              </table>
            </CardContent>
          </Card>
        )}
      </div>

      {/* Header düzenle dialog */}
      <Dialog open={editHeader} onOpenChange={setEditHeader}>
        <DialogContent className="max-w-2xl">
          <DialogHeader><DialogTitle>Dosya Bilgilerini Düzenle</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div>
              <Label>Dosya Adı</Label>
              <Input value={header.dosya_adi} onChange={(e) => setHeader({ ...header, dosya_adi: e.target.value })} data-testid="input-dosya-adi" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Sunum Yazısı Sayısı</Label>
                <Input value={header.sunum_sayi} onChange={(e) => setHeader({ ...header, sunum_sayi: e.target.value })} />
              </div>
              <div>
                <Label>Sunum Tarihi</Label>
                <Input type="date" value={header.sunum_tarih} onChange={(e) => setHeader({ ...header, sunum_tarih: e.target.value })} />
              </div>
              <div>
                <Label>Onay Yazısı Sayısı</Label>
                <Input value={header.onay_sayi} onChange={(e) => setHeader({ ...header, onay_sayi: e.target.value })} />
              </div>
              <div>
                <Label>Onay Tarihi</Label>
                <Input type="date" value={header.onay_tarih} onChange={(e) => setHeader({ ...header, onay_tarih: e.target.value })} />
              </div>
            </div>
            <div>
              <Label>Durum</Label>
              <Select value={header.durum} onValueChange={(v) => setHeader({ ...header, durum: v })}>
                <SelectTrigger data-testid="select-dosya-durum"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {DURUM_LIST.map(d => <SelectItem key={d} value={d}>{d}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Açıklama</Label>
              <Input value={header.aciklama} onChange={(e) => setHeader({ ...header, aciklama: e.target.value })} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditHeader(false)}>Vazgeç</Button>
            <OnlineOnlyButton onClick={saveHeader} disabled={saving} data-testid="btn-dosya-kaydet">{saving ? 'Kaydediliyor...' : 'Kaydet'}</OnlineOnlyButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Belge yükleme dialog */}
      <Dialog open={!!belgeTarget} onOpenChange={(v) => !v && setBelgeTarget(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Belge Yükle / Yenile</DialogTitle></DialogHeader>
          <p className="text-xs text-gray-500">Yeni dosya yüklendiğinde mevcut belge geçmişe taşınır.</p>
          <div className="space-y-3">
            <div>
              <Label>Yeni Belge No</Label>
              <Input value={belgeForm.belge_no} onChange={(e) => setBelgeForm({ ...belgeForm, belge_no: e.target.value })} placeholder="İsteğe bağlı" data-testid="input-belge-no" />
            </div>
            <div>
              <Label>Yeni Geçerlilik Tarihi</Label>
              <Input type="date" value={belgeForm.gecerlilik} onChange={(e) => setBelgeForm({ ...belgeForm, gecerlilik: e.target.value })} data-testid="input-belge-gecerlilik" />
            </div>
            <input ref={belgeFileRef} type="file" accept="application/pdf,image/*" className="hidden" onChange={(e) => {
              const f = e.target.files?.[0]; uploadMarkaBelgesi(f); e.target.value = '';
            }} />
            <OnlineOnlyButton className="w-full" onClick={() => belgeFileRef.current?.click()} data-testid="btn-belge-sec">
              <Upload className="h-4 w-4 mr-1" />PDF/Resim Seç ve Yükle
            </OnlineOnlyButton>
            <FotoSec sadeceKamera className="[&>button]:w-full" kameraEtiketi="Belgenin fotoğrafını çek" testId="belge-foto" onFiles={(d) => uploadMarkaBelgesi(d[0])} />
          </div>
        </DialogContent>
      </Dialog>

      {/* Yeni kalem dialog */}
      <Dialog open={newKalemOpen} onOpenChange={setNewKalemOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Yeni Kalem</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div>
              <Label>Malzeme Cinsi *</Label>
              <Input value={newKalem.malzeme_cinsi} onChange={(e) => setNewKalem({ ...newKalem, malzeme_cinsi: e.target.value })} data-testid="input-yeni-malzeme" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Firma Unvanı</Label>
                <Input value={newKalem.firma_unvani} onChange={(e) => setNewKalem({ ...newKalem, firma_unvani: e.target.value })} />
              </div>
              <div>
                <Label>Marka *</Label>
                <Input value={newKalem.marka} onChange={(e) => setNewKalem({ ...newKalem, marka: e.target.value })} data-testid="input-yeni-marka" />
              </div>
            </div>
            <div>
              <Label>Standart</Label>
              <Input value={newKalem.standart} onChange={(e) => setNewKalem({ ...newKalem, standart: e.target.value })} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Belge No</Label>
                <Input value={newKalem.belge_no} onChange={(e) => setNewKalem({ ...newKalem, belge_no: e.target.value })} />
              </div>
              <div>
                <Label>Geçerlilik</Label>
                <Input type="date" value={newKalem.gecerlilik} onChange={(e) => setNewKalem({ ...newKalem, gecerlilik: e.target.value })} />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setNewKalemOpen(false)}>Vazgeç</Button>
            <OnlineOnlyButton onClick={createKalem} data-testid="btn-kalem-ekle">Ekle</OnlineOnlyButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Layout>
  );
}
