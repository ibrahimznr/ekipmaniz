import React, { useState, useEffect, useRef } from 'react';
import axios from 'axios';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { downloadAny } from '@/utils/fileDownload';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Card, CardContent } from '@/components/ui/card';
import FotoSec from '@/components/FotoSec';
import { toast } from 'sonner';
import { Upload, FileText, Download, Trash2, Calendar, Building, MapPin, Package, Eye, Image as ImageIcon, Edit, Clipboard, QrCode, Link, Copy, ExternalLink, Loader2, RefreshCw, Zap, ChevronLeft, ChevronRight } from 'lucide-react';
import { QRScanInput } from './QRScanInput';

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const API = `${BACKEND_URL}/api`;

const RaporDetailModal = ({ open, onClose, rapor, onEdit, onDelete, raporList = [], onNavigate }) => {
  const [dosyalar, setDosyalar] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [user, setUser] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const [showQrModal, setShowQrModal] = useState(false);
  const [shareInfo, setShareInfo] = useState(null);
  const [qrMode, setQrMode] = useState('direct'); // 'direct' | 'bridge' | 'bind'
  const [bridgeInfo, setBridgeInfo] = useState(null);
  const [bridgeLoading, setBridgeLoading] = useState(false);
  const [manualQrId, setManualQrId] = useState('');
  const [rebindLoading, setRebindLoading] = useState(false);
  const [showBindScanner, setShowBindScanner] = useState(false);
  const dropZoneRef = useRef(null);

  useEffect(() => {
    if (rapor && open) {
      fetchDosyalar();
    }
    const userData = localStorage.getItem('user');
    if (userData) {
      setUser(JSON.parse(userData));
    }
  }, [rapor, open]);

  // Paste event listener for clipboard images
  useEffect(() => {
    const handlePaste = async (e) => {
      if (!open || !rapor || !canEdit) return;
      
      const items = e.clipboardData?.items;
      if (!items) return;

      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.type.startsWith('image/')) {
          e.preventDefault();
          const file = item.getAsFile();
          if (file) {
            await uploadFile(file);
          }
          break;
        }
      }
    };

    if (open) {
      document.addEventListener('paste', handlePaste);
    }
    return () => document.removeEventListener('paste', handlePaste);
  }, [open, rapor, user]);

  // Navigation: prev/next rapor
  const currentIndex = React.useMemo(() => {
    if (!rapor || !Array.isArray(raporList) || raporList.length === 0) return -1;
    return raporList.findIndex((r) => r.id === rapor.id);
  }, [rapor, raporList]);
  const hasPrev = currentIndex > 0;
  const hasNext = currentIndex >= 0 && currentIndex < raporList.length - 1;

  const goPrev = React.useCallback(() => {
    if (hasPrev && onNavigate) onNavigate(raporList[currentIndex - 1]);
  }, [hasPrev, onNavigate, raporList, currentIndex]);

  const goNext = React.useCallback(() => {
    if (hasNext && onNavigate) onNavigate(raporList[currentIndex + 1]);
  }, [hasNext, onNavigate, raporList, currentIndex]);

  // Keyboard: ← / → arrows navigate. Input/textarea odaklıysa devre dışı.
  useEffect(() => {
    if (!open) return;
    const handler = (e) => {
      const tag = (e.target && e.target.tagName) || '';
      const isEditable = /^(INPUT|TEXTAREA|SELECT)$/.test(tag) || e.target?.isContentEditable;
      if (isEditable) return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goPrev();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        goNext();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [open, goPrev, goNext]);

  const getToken = () => localStorage.getItem('token');

  const fetchDosyalar = async () => {
    try {
      const response = await axios.get(`${API}/dosyalar/${rapor.id}`, {
        headers: { Authorization: `Bearer ${getToken()}` },
      });
      setDosyalar(response.data);
    } catch (error) {
      console.error('Dosyalar yüklenemedi:', error);
    }
  };

  const fetchShareInfo = async () => {
    try {
      const response = await axios.get(`${API}/raporlar/public/${rapor.id}/share-info`, {
        headers: { Authorization: `Bearer ${getToken()}` },
      });
      setShareInfo(response.data);
      setShowQrModal(true);
    } catch (error) {
      toast.error('Paylaşım bilgileri alınamadı');
    }
  };

  const copyToClipboard = async (text) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success('Link kopyalandı!');
    } catch (error) {
      toast.error('Link kopyalanamadı');
    }
  };

  const openPublicLink = () => {
    if (shareInfo?.public_url) {
      window.open(shareInfo.public_url, '_blank');
    }
  };

  const downloadQrCode = async () => {
    if (!shareInfo?.qr_code_url) return;
    try {
      // qr_code_url data:image/png;base64,... veya normal URL olabilir
      const res = await fetch(shareInfo.qr_code_url);
      const blob = await res.blob();
      await downloadAny(blob, `rapor_${rapor.rapor_no}_qr.png`);
    } catch (e) {
      toast.error('QR indirilemedi');
    }
  };

  const generateBridgeQr = async () => {
    if (!rapor?.id) return;
    setBridgeLoading(true);
    try {
      const response = await axios.post(
        `${API}/qr`,
        { hedef_tipi: 'rapor', hedef_id: rapor.id },
        { headers: { Authorization: `Bearer ${getToken()}` } }
      );
      setBridgeInfo(response.data);
      if (response.data.existing) {
        toast.info('Bu ekipman için mevcut bir bridge QR bulundu');
      } else {
        toast.success('Bridge QR üretildi');
      }
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Bridge QR üretilemedi');
    } finally {
      setBridgeLoading(false);
    }
  };

  const downloadBridgeQr = async () => {
    if (!bridgeInfo?.qr_id) return;
    try {
      const response = await axios.get(
        `${API}/qr/${bridgeInfo.qr_id}/image`,
        { responseType: 'blob' }
      );
      await downloadAny(response.data, `bridge_qr_${bridgeInfo.qr_id}.png`);
    } catch (error) {
      toast.error('QR indirilemedi');
    }
  };

  /**
   * Verilen değerden qr_id'yi çıkartır.
   * Kabul edilen formatlar:
   *   - "abc123def456" (12 hex char raw qr_id)
   *   - "https://.../api/qr/abc123def456" (bridge URL)
   *   - "https://.../qr/abc123def456"
   */
  const extractQrId = (raw) => {
    if (!raw) return null;
    const s = String(raw).trim();
    // URL içinden yakala
    const m = s.match(/\/qr\/([a-f0-9]{6,32})(?:\/|$|\?|#)/i);
    if (m) return m[1].toLowerCase();
    // Sadece hex string
    if (/^[a-f0-9]{6,32}$/i.test(s)) return s.toLowerCase();
    return null;
  };

  const handleRebindToRapor = async (rawInput) => {
    const qrId = extractQrId(rawInput);
    if (!qrId) {
      toast.error('Geçerli bir QR kimliği/URL değil');
      return;
    }
    setRebindLoading(true);
    try {
      // Önce mevcut QR'ı bul (info) — kullanıcı bilgilendirme için
      let priorTarget = null;
      try {
        const info = await axios.get(`${API}/qr/${qrId}/info`, {
          headers: { Authorization: `Bearer ${getToken()}` },
        });
        priorTarget = info.data;
      } catch (_e) {
        // yeni oluşturulacak — sunucu 404 dönüyorsa rebind da 404 verecek; önce oluştur
      }

      if (!priorTarget) {
        // qr_id sunucuda yok → önce yeni bir bind oluşturalım, sonra bu qr_id ile update edelim
        // Ancak yeni bir bind zaten unique qr_id üretiyor. Kullanıcının okuttuğu qr_id gerçek bir bind olmalı.
        toast.error('Bu QR sistemde kayıtlı değil. Önce bir yerde üretilmiş olmalı.');
        return;
      }

      // Rebind
      await axios.put(
        `${API}/qr/rebind`,
        { qr_id: qrId, hedef_tipi: 'rapor', hedef_id: rapor.id },
        { headers: { Authorization: `Bearer ${getToken()}` } }
      );
      toast.success(
        priorTarget && priorTarget.hedef_id !== rapor.id
          ? 'QR yeni hedefe (bu ekipmana) bağlandı'
          : 'QR bu ekipmana bağlandı'
      );
      setManualQrId('');
      setShowBindScanner(false);
      // Bridge info güncelle
      setBridgeInfo({
        qr_id: qrId,
        hedef_tipi: 'rapor',
        hedef_id: rapor.id,
        bridge_path: `/api/qr/${qrId}`,
        existing: true,
      });
      setQrMode('bridge');
    } catch (error) {
      toast.error(error.response?.data?.detail || 'QR bağlanamadı');
    } finally {
      setRebindLoading(false);
    }
  };

  const uploadFile = async (file) => {
    // Check file size (100MB limit for practical use)
    if (file.size > 100 * 1024 * 1024) {
      toast.error('Dosya boyutu 100MB\'dan büyük olamaz');
      return;
    }

    // Check file type
    const allowedTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/gif', 'image/webp', 'application/pdf'];
    if (!allowedTypes.includes(file.type)) {
      toast.error('Sadece JPG, PNG, GIF, WebP ve PDF formatları desteklenir');
      return;
    }

    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('file', file);

      await axios.post(`${API}/upload/${rapor.id}`, formData, {
        headers: {
          Authorization: `Bearer ${getToken()}`,
          'Content-Type': 'multipart/form-data',
        },
      });

      toast.success('Dosya yüklendi');
      fetchDosyalar();
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Dosya yüklenemedi');
    } finally {
      setUploading(false);
    }
  };

  const handleFileUpload = async (e) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    
    for (let i = 0; i < files.length; i++) {
      await uploadFile(files[i]);
    }
    e.target.value = '';
  };

  // Drag and drop handlers
  const handleDragEnter = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  };

  const handleDragLeave = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    e.stopPropagation();
  };

  const handleDrop = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);

    const files = e.dataTransfer.files;
    if (files.length > 0) {
      for (let i = 0; i < files.length; i++) {
        await uploadFile(files[i]);
      }
    }
  };

  const handleDeleteFile = async (dosyaId) => {
    if (!window.confirm('Bu dosyayı silmek istediğinizden emin misiniz?')) return;
    
    try {
      await axios.delete(`${API}/dosyalar/${dosyaId}`, {
        headers: { Authorization: `Bearer ${getToken()}` },
      });
      toast.success('Dosya silindi');
      fetchDosyalar();
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Dosya silinemedi');
    }
  };

  const handleDownloadFile = (dosya) => {
    // Kullanıcı isteği: HTML download attribute kullanılarak doğrudan indirme.
    // Cross-origin dosyalarda tarayıcılar download attribute'unu yok sayabildiğinden
    // önce blob olarak fetch edip aynı-origin object URL üzerinden tetikliyoruz.
    const url = buildFileUrl(dosya);
    if (!url) {
      toast.error('Dosya indirilemedi');
      return;
    }
    (async () => {
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const blob = await res.blob();
        const saved = await downloadAny(blob, dosya.dosya_adi || 'dosya');
        if (saved) toast.success('Dosya indirildi');
      } catch (err) {
        console.error('Download error:', err);
        toast.error('Dosya indirilemedi');
      }
    })();
  };

  const buildFileUrl = (dosya) => {
    // Backend GET /api/dosyalar/{rapor_id} artık her dosya için `url` alanı döner (/api/uploads/<uuid>.ext).
    // Backward-compat: eski kayıtlarda url alanı yoksa dosya_yolu basename'inden üret.
    if (dosya?.url) {
      return `${BACKEND_URL}${dosya.url}`;
    }
    const raw = (dosya?.dosya_yolu || '').replace(/\\/g, '/');
    const basename = raw.split('/').pop();
    return basename ? `${BACKEND_URL}/api/uploads/${basename}` : '';
  };

  const handlePreviewFile = (dosya) => {
    const url = buildFileUrl(dosya);
    if (!url) {
      toast.error('Dosya önizlenemiyor');
      return;
    }
    // Kullanıcı isteği: 'Göz' → yeni sekmede aç.
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const isImageFile = (filename) => {
    const ext = filename?.split('.').pop()?.toLowerCase() || '';
    return ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp'].includes(ext);
  };

  const isPdfFile = (filename) => {
    return filename?.toLowerCase().endsWith('.pdf');
  };

  const canEdit = user?.role === 'admin' || user?.role === 'inspector';

  if (!rapor) return null;

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent
        className="max-w-4xl max-h-[90vh] overflow-y-auto [&>button.absolute:not([data-testid='rapor-detail-close-btn'])]:hidden"
        data-testid="rapor-detail-modal"
      >
        {/* Custom Close Button - Red/White, positioned top-left to avoid header actions */}
        <button
          type="button"
          onClick={onClose}
          aria-label="Kapat"
          title="Kapat"
          className="absolute left-3 top-3 sm:left-4 sm:top-4 z-[60] w-9 h-9 rounded-full bg-red-600 hover:bg-red-700 active:bg-red-800 text-white shadow-lg border-2 border-white flex items-center justify-center transition-all hover:scale-110 active:scale-95 focus:outline-none focus:ring-2 focus:ring-red-400 focus:ring-offset-2"
          data-testid="rapor-detail-close-btn"
        >
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4">
            <line x1="18" y1="6" x2="6" y2="18"></line>
            <line x1="6" y1="6" x2="18" y2="18"></line>
          </svg>
        </button>
        {/* Prev/Next navigation floating buttons */}
        {raporList.length > 1 && (
          <>
            <button
              type="button"
              onClick={goPrev}
              disabled={!hasPrev}
              aria-label="Önceki ekipman (← tuşu)"
              title="Önceki ekipman (← tuşu)"
              className="fixed left-2 sm:left-4 top-1/2 -translate-y-1/2 z-50 w-10 h-10 sm:w-12 sm:h-12 rounded-full bg-white/95 hover:bg-white shadow-lg border border-slate-200 flex items-center justify-center text-slate-700 hover:text-blue-700 disabled:opacity-30 disabled:cursor-not-allowed transition-all hover:scale-110 active:scale-95"
              data-testid="detail-nav-prev"
            >
              <ChevronLeft className="h-5 w-5 sm:h-6 sm:w-6" />
            </button>
            <button
              type="button"
              onClick={goNext}
              disabled={!hasNext}
              aria-label="Sonraki ekipman (→ tuşu)"
              title="Sonraki ekipman (→ tuşu)"
              className="fixed right-2 sm:right-4 top-1/2 -translate-y-1/2 z-50 w-10 h-10 sm:w-12 sm:h-12 rounded-full bg-white/95 hover:bg-white shadow-lg border border-slate-200 flex items-center justify-center text-slate-700 hover:text-blue-700 disabled:opacity-30 disabled:cursor-not-allowed transition-all hover:scale-110 active:scale-95"
              data-testid="detail-nav-next"
            >
              <ChevronRight className="h-5 w-5 sm:h-6 sm:w-6" />
            </button>
            <div
              className="absolute top-3 left-1/2 -translate-x-1/2 text-[11px] font-medium text-slate-500 bg-slate-100/80 backdrop-blur-sm rounded-full px-2.5 py-0.5 pointer-events-none"
              data-testid="detail-nav-counter"
            >
              {currentIndex + 1} / {raporList.length}
            </div>
          </>
        )}
        <DialogHeader>
          <div className="flex items-center justify-between">
            <div>
              <DialogTitle className="text-2xl">Ekipman Detayları</DialogTitle>
              <DialogDescription>{rapor.rapor_no}</DialogDescription>
            </div>
            <div className="flex gap-2">
              {/* QR Kod ve Paylaşım Butonları */}
              <Button
                variant="outline"
                size="sm"
                onClick={fetchShareInfo}
                className="text-purple-600 border-purple-300 hover:bg-purple-50"
                data-testid="share-rapor-btn"
              >
                <QrCode className="h-4 w-4 mr-1" />
                Paylaş
              </Button>
              
              {canEdit && (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => onEdit && onEdit(rapor)}
                    className="text-amber-600 border-amber-300 hover:bg-amber-50"
                  >
                    <Edit className="h-4 w-4 mr-1" />
                    Düzenle
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      if (window.confirm('Bu raporu silmek istediğinizden emin misiniz?')) {
                        onDelete && onDelete(rapor.id);
                      }
                    }}
                    className="text-red-600 border-red-300 hover:bg-red-50"
                  >
                    <Trash2 className="h-4 w-4 mr-1" />
                    Sil
                  </Button>
                </>
              )}
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-6 py-4">
          {/* Header Info */}
          <Card className="border-l-4 border-l-blue-600">
            <CardContent className="pt-6">
              <div className="flex items-start justify-between mb-4">
                <div>
                  <h3 className="text-2xl font-bold text-gray-800 mb-1">{rapor.ekipman_adi}</h3>
                  <p className="text-gray-600">{rapor.rapor_no}</p>
                </div>
                {rapor.uygunluk && (
                  <span
                    className={rapor.uygunluk === 'Uygun' ? 'badge-success text-base' : 'badge-danger text-base'}
                    data-testid="detail-uygunluk-badge"
                  >
                    {rapor.uygunluk}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
                <div className="flex items-center gap-2">
                  <Package className="h-5 w-5 text-gray-500" />
                  <div>
                    <Label className="text-gray-500 text-xs">Kategori</Label>
                    <p className="font-medium text-gray-800">{rapor.kategori}</p>
                  </div>
                </div>
                
                <div className="flex items-center gap-2">
                  <Building className="h-5 w-5 text-gray-500" />
                  <div>
                    <Label className="text-gray-500 text-xs">Firma</Label>
                    <p className="font-medium text-gray-800">{rapor.firma}</p>
                  </div>
                </div>

                {rapor.lokasyon && (
                  <div className="flex items-center gap-2">
                    <MapPin className="h-5 w-5 text-gray-500" />
                    <div>
                      <Label className="text-gray-500 text-xs">Lokasyon</Label>
                      <p className="font-medium text-gray-800">{rapor.lokasyon}</p>
                    </div>
                  </div>
                )}

                {rapor.gecerlilik_tarihi && (
                  <div className="flex items-center gap-2">
                    <Calendar className="h-5 w-5 text-gray-500" />
                    <div>
                      <Label className="text-gray-500 text-xs">Geçerlilik Tarihi</Label>
                      <p className="font-medium text-gray-800">{rapor.gecerlilik_tarihi}</p>
                    </div>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Additional Details */}
          <Card>
            <CardContent className="pt-6">
              <h4 className="font-semibold text-gray-800 mb-4">Ek Bilgiler</h4>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
                {rapor.marka_model && (
                  <div>
                    <Label className="text-gray-500">Marka/Model</Label>
                    <p className="font-medium text-gray-800">{rapor.marka_model}</p>
                  </div>
                )}
                {rapor.seri_no && (
                  <div>
                    <Label className="text-gray-500">Seri No</Label>
                    <p className="font-medium text-gray-800">{rapor.seri_no}</p>
                  </div>
                )}
                {rapor.alt_kategori && (
                  <div>
                    <Label className="text-gray-500">Alt Kategori</Label>
                    <p className="font-medium text-gray-800">{rapor.alt_kategori}</p>
                  </div>
                )}
                {rapor.periyot && (
                  <div>
                    <Label className="text-gray-500">Periyot</Label>
                    <p className="font-medium text-gray-800">{rapor.periyot}</p>
                  </div>
                )}
              </div>

              {/* Teknik Özellikler */}
              {(rapor.uretim_yili || rapor.kapasite || rapor.kaldirma_yuksekligi || rapor.en_mm || rapor.boy_mm || rapor.yukseklik_mm ||
                rapor.halat_capi || rapor.zincir_bakla_capi || rapor.zincir_bakla_ic_genislik || rapor.zincir_bakla_ic_uzunluk ||
                rapor.kanca_tipi || rapor.kanca_sapi || rapor.kanca_agiz_acikligi || rapor.kanca_capi || rapor.kanca_s_kalinligi || rapor.kanca_et_kalinligi ||
                rapor.zincir_sapan_uzunlugu || rapor.zincir_sapan_kapasite || rapor.bez_sapan_uzunlugu || rapor.bez_sapan_kapasite || rapor.bez_sapan_emniyet_faktoru) && (
                <div className="mt-6 pt-4 border-t border-gray-200" data-testid="detail-teknik-ozellikler">
                  <h5 className="font-semibold text-gray-800 mb-3 text-sm">Teknik Özellikler</h5>
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-4 text-sm">
                    {rapor.uretim_yili && (<div><Label className="text-gray-500">Üretim Yılı</Label><p className="font-medium text-gray-800" data-testid="detail-uretim-yili">{rapor.uretim_yili}</p></div>)}
                    {rapor.kapasite && (<div><Label className="text-gray-500">Kapasite</Label><p className="font-medium text-gray-800" data-testid="detail-kapasite">{rapor.kapasite}</p></div>)}
                    {rapor.kaldirma_yuksekligi && (<div><Label className="text-gray-500">Kaldırma Yüksekliği</Label><p className="font-medium text-gray-800" data-testid="detail-kaldirma-yuksekligi">{rapor.kaldirma_yuksekligi}</p></div>)}
                    {rapor.en_mm && (<div><Label className="text-gray-500">En (mm)</Label><p className="font-medium text-gray-800" data-testid="detail-en-mm">{rapor.en_mm}</p></div>)}
                    {rapor.boy_mm && (<div><Label className="text-gray-500">Boy (mm)</Label><p className="font-medium text-gray-800" data-testid="detail-boy-mm">{rapor.boy_mm}</p></div>)}
                    {rapor.yukseklik_mm && (<div><Label className="text-gray-500">Yükseklik (mm)</Label><p className="font-medium text-gray-800" data-testid="detail-yukseklik-mm">{rapor.yukseklik_mm}</p></div>)}
                    {rapor.halat_capi && (<div><Label className="text-gray-500">Halat Çapı (mm)</Label><p className="font-medium text-gray-800">{rapor.halat_capi}</p></div>)}
                    {rapor.zincir_bakla_capi && (<div><Label className="text-gray-500">Zincir Bakla Çapı (mm)</Label><p className="font-medium text-gray-800">{rapor.zincir_bakla_capi}</p></div>)}
                    {rapor.zincir_bakla_ic_genislik && (<div><Label className="text-gray-500">Zincir Bakla İç Genişliği (mm)</Label><p className="font-medium text-gray-800">{rapor.zincir_bakla_ic_genislik}</p></div>)}
                    {rapor.zincir_bakla_ic_uzunluk && (<div><Label className="text-gray-500">Zincir Bakla İç Uzunluğu (mm)</Label><p className="font-medium text-gray-800">{rapor.zincir_bakla_ic_uzunluk}</p></div>)}
                    {rapor.kanca_tipi && (<div><Label className="text-gray-500">Kanca Tipi</Label><p className="font-medium text-gray-800">{rapor.kanca_tipi}</p></div>)}
                    {rapor.kanca_sapi && (<div><Label className="text-gray-500">Kanca Sapı (mm)</Label><p className="font-medium text-gray-800">{rapor.kanca_sapi}</p></div>)}
                    {rapor.kanca_agiz_acikligi && (<div><Label className="text-gray-500">Kanca Ağız Açıklığı (mm)</Label><p className="font-medium text-gray-800">{rapor.kanca_agiz_acikligi}</p></div>)}
                    {rapor.kanca_capi && (<div><Label className="text-gray-500">Kanca Çapı (mm)</Label><p className="font-medium text-gray-800">{rapor.kanca_capi}</p></div>)}
                    {rapor.kanca_s_kalinligi && (<div><Label className="text-gray-500">Kanca S Kalınlığı (mm)</Label><p className="font-medium text-gray-800">{rapor.kanca_s_kalinligi}</p></div>)}
                    {rapor.kanca_et_kalinligi && (<div><Label className="text-gray-500">Kanca Et Kalınlığı (mm)</Label><p className="font-medium text-gray-800">{rapor.kanca_et_kalinligi}</p></div>)}
                    {rapor.zincir_sapan_uzunlugu && (<div><Label className="text-gray-500">Zincir Sapan Uzunluğu (mm)</Label><p className="font-medium text-gray-800">{rapor.zincir_sapan_uzunlugu}</p></div>)}
                    {rapor.zincir_sapan_kapasite && (<div><Label className="text-gray-500">Zincir Sapan Kapasite (kg)</Label><p className="font-medium text-gray-800">{rapor.zincir_sapan_kapasite}</p></div>)}
                    {rapor.bez_sapan_uzunlugu && (<div><Label className="text-gray-500">Bez Sapan Uzunluğu (mm)</Label><p className="font-medium text-gray-800">{rapor.bez_sapan_uzunlugu}</p></div>)}
                    {rapor.bez_sapan_kapasite && (<div><Label className="text-gray-500">Bez Sapan Kapasite (kg)</Label><p className="font-medium text-gray-800">{rapor.bez_sapan_kapasite}</p></div>)}
                    {rapor.bez_sapan_emniyet_faktoru && (<div><Label className="text-gray-500">Bez Sapan Emniyet Faktörü</Label><p className="font-medium text-gray-800">{rapor.bez_sapan_emniyet_faktoru}</p></div>)}
                  </div>
                </div>
              )}

              {rapor.aciklama && (
                <div className="mt-4">
                  <Label className="text-gray-500">Açıklama</Label>
                  <p className="mt-1 text-gray-800 whitespace-pre-wrap">{rapor.aciklama}</p>
                </div>
              )}

              {rapor.fiziki_qr_linki && (
                <div className="mt-4 p-3 bg-teal-50 border border-teal-200 rounded-lg">
                  <Label className="text-teal-700 flex items-center gap-2 mb-2">
                    <QrCode className="h-4 w-4" />
                    Fiziki Rapor QR Bağlantısı
                  </Label>
                  <a
                    href={rapor.fiziki_qr_linki}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 text-sm font-medium text-teal-700 hover:text-teal-900 underline break-all"
                    data-testid="rapor-fiziki-qr-link"
                  >
                    <ExternalLink className="h-4 w-4 flex-shrink-0" />
                    <span>Ekipman Üzerindeki Orijinal Rapora Git</span>
                  </a>
                  <p className="mt-1 text-xs text-teal-600 break-all">{rapor.fiziki_qr_linki}</p>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Files */}
          <Card>
            <CardContent className="pt-6">
              <div className="flex items-center justify-between mb-4">
                <h4 className="font-semibold text-gray-800 flex items-center gap-2">
                  <FileText className="h-5 w-5" />
                  Dosyalar ({dosyalar.length})
                </h4>
                {canEdit && (
                  <div className="flex flex-wrap justify-end gap-2">
                    <FotoSec sadeceKamera disabled={uploading} testId="rapor-foto"
                      onFiles={(d) => handleFileUpload({ target: { files: d } })} />
                    <input
                      type="file"
                      id="file-upload"
                      className="hidden"
                      onChange={handleFileUpload}
                      accept=".jpg,.jpeg,.png,.gif,.webp,.pdf"
                      multiple
                      data-testid="file-upload-input"
                    />
                    <Button
                      onClick={() => document.getElementById('file-upload').click()}
                      size="sm"
                      disabled={uploading}
                      data-testid="upload-file-button"
                    >
                      <Upload className="h-4 w-4 mr-2" />
                      {uploading ? 'Yükleniyor...' : 'Dosya Yükle'}
                    </Button>
                  </div>
                )}
              </div>

              {/* Drag & Drop / Paste Zone */}
              {canEdit && (
                <div
                  ref={dropZoneRef}
                  onDragEnter={handleDragEnter}
                  onDragLeave={handleDragLeave}
                  onDragOver={handleDragOver}
                  onDrop={handleDrop}
                  className={`mb-4 p-6 border-2 border-dashed rounded-lg text-center transition-colors ${
                    isDragging 
                      ? 'border-blue-500 bg-blue-50' 
                      : 'border-gray-300 bg-gray-50 hover:border-gray-400'
                  }`}
                >
                  <div className="flex flex-col items-center gap-2 text-gray-500">
                    <div className="flex gap-4">
                      <Upload className={`h-8 w-8 ${isDragging ? 'text-blue-500' : 'text-gray-400'}`} />
                      <Clipboard className={`h-8 w-8 ${isDragging ? 'text-blue-500' : 'text-gray-400'}`} />
                    </div>
                    <p className="text-sm font-medium">
                      {isDragging ? 'Dosyayı bırakın...' : 'Dosyaları sürükleyip bırakın'}
                    </p>
                    <p className="text-xs text-gray-400">
                      veya <span className="text-blue-600 font-medium">Ctrl+V</span> ile kopyalanan resmi yapıştırın
                    </p>
                  </div>
                </div>
              )}

              {dosyalar.length === 0 ? (
                <div className="text-center py-8 text-gray-500">
                  <FileText className="h-12 w-12 mx-auto mb-2 text-gray-400" />
                  <p>Henüz dosya yüklenmemiş</p>
                </div>
              ) : (
                <div className="space-y-2">
                  {dosyalar.map((dosya) => (
                    <div
                      key={dosya.id}
                      className="flex items-center justify-between p-3 bg-gray-50 rounded-lg border border-gray-200"
                      data-testid={`file-item-${dosya.id}`}
                    >
                      <div className="flex items-center gap-3 flex-1">
                        {isImageFile(dosya.dosya_adi) ? (
                          <ImageIcon className="h-5 w-5 text-green-600" />
                        ) : (
                          <FileText className="h-5 w-5 text-blue-600" />
                        )}
                        <div>
                          <p className="font-medium text-gray-800 text-sm">{dosya.dosya_adi}</p>
                          <p className="text-xs text-gray-500">
                            {dosya.dosya_boyutu < 1024 * 1024 
                              ? `${(dosya.dosya_boyutu / 1024).toFixed(2)} KB`
                              : `${(dosya.dosya_boyutu / (1024 * 1024)).toFixed(2)} MB`
                            }
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        {(isImageFile(dosya.dosya_adi) || isPdfFile(dosya.dosya_adi)) && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handlePreviewFile(dosya)}
                            className="text-blue-600 hover:text-blue-700 hover:bg-blue-50"
                            data-testid={`preview-file-${dosya.id}`}
                            title="Önizle"
                          >
                            <Eye className="h-4 w-4" />
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleDownloadFile(dosya)}
                          className="text-green-600 hover:text-green-700 hover:bg-green-50"
                          data-testid={`download-file-${dosya.id}`}
                          title="İndir"
                        >
                          <Download className="h-4 w-4" />
                        </Button>
                        {canEdit && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleDeleteFile(dosya.id)}
                            className="text-red-600 hover:text-red-700 hover:bg-red-50"
                            data-testid={`delete-file-${dosya.id}`}
                            title="Sil"
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="mt-4 p-3 bg-blue-50 border border-blue-200 rounded-lg">
                <p className="text-xs text-blue-800">
                  <strong>Not:</strong> Maksimum dosya boyutu 4GB. Desteklenen formatlar: JPG, PNG, PDF
                </p>
              </div>
            </CardContent>
          </Card>
        </div>
      </DialogContent>

      {/* QR Code & Share Modal */}
      <Dialog open={showQrModal} onOpenChange={setShowQrModal}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <QrCode className="h-5 w-5 text-purple-600" />
              Rapor Paylaşım
            </DialogTitle>
            <DialogDescription>
              Bu bağlantı ile rapor önizlemesi ve medya dosyaları görüntülenebilir.
            </DialogDescription>
          </DialogHeader>
          
          {shareInfo && (
            <div className="space-y-4 py-4">
              {/* Mode Selector */}
              <div
                className="grid grid-cols-3 gap-1 bg-gray-100 p-1 rounded-lg"
                data-testid="qr-mode-selector"
              >
                {[
                  { v: 'direct', label: 'Direkt QR', icon: QrCode },
                  { v: 'bridge', label: 'Bridge QR', icon: Zap },
                  { v: 'bind', label: 'QR Bağla', icon: RefreshCw },
                ].map((m) => (
                  <button
                    key={m.v}
                    type="button"
                    onClick={() => {
                      setQrMode(m.v);
                      if (m.v === 'bridge' && !bridgeInfo) {
                        generateBridgeQr();
                      }
                    }}
                    className={`flex items-center justify-center gap-1 py-2 text-xs font-medium rounded-md transition-colors ${
                      qrMode === m.v
                        ? 'bg-white text-purple-700 shadow-sm'
                        : 'text-gray-600 hover:text-gray-900'
                    }`}
                    data-testid={`qr-mode-${m.v}-btn`}
                  >
                    <m.icon className="h-3.5 w-3.5" />
                    <span>{m.label}</span>
                  </button>
                ))}
              </div>

              {qrMode === 'direct' && (
                <div data-testid="qr-mode-direct-panel">
                  {/* QR Code */}
                  <div className="flex flex-col items-center">
                    <div className="bg-white p-4 rounded-lg border shadow-sm">
                      <img
                        src={shareInfo.qr_code_url}
                        alt="QR Kod"
                        className="w-48 h-48"
                        data-testid="direct-qr-image"
                      />
                    </div>
                    <p className="text-sm text-gray-500 mt-2">{shareInfo.rapor_no}</p>
                    <p className="text-xs text-gray-400 mt-1 text-center">
                      Bu QR raporun public URL&apos;ine sabit yönlendirir.
                    </p>
                  </div>

                  {/* Public URL */}
                  <div className="space-y-2 mt-3">
                    <Label className="text-sm font-medium">Paylaşım Linki</Label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={shareInfo.public_url}
                        readOnly
                        className="flex-1 px-3 py-2 text-sm bg-gray-50 border rounded-lg"
                      />
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => copyToClipboard(shareInfo.public_url)}
                        title="Kopyala"
                      >
                        <Copy className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={openPublicLink}
                        title="Aç"
                      >
                        <ExternalLink className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>

                  {/* Action Buttons */}
                  <div className="flex gap-2 pt-2">
                    <Button
                      variant="outline"
                      className="flex-1"
                      onClick={downloadQrCode}
                    >
                      <Download className="h-4 w-4 mr-2" />
                      QR Kodu İndir
                    </Button>
                    <Button
                      className="flex-1 bg-purple-600 hover:bg-purple-700"
                      onClick={() => copyToClipboard(shareInfo.public_url)}
                    >
                      <Copy className="h-4 w-4 mr-2" />
                      Linki Kopyala
                    </Button>
                  </div>
                </div>
              )}

              {qrMode === 'bridge' && (
                <div data-testid="qr-mode-bridge-panel">
                  {bridgeLoading && (
                    <div className="text-center py-10">
                      <Loader2 className="h-6 w-6 mx-auto animate-spin text-teal-600" />
                      <p className="text-sm text-gray-600 mt-2">Bridge QR üretiliyor...</p>
                    </div>
                  )}
                  {!bridgeLoading && bridgeInfo && (
                    <>
                      <div className="flex flex-col items-center">
                        <div className="bg-white p-4 rounded-lg border-2 border-teal-200 shadow-sm">
                          <img
                            src={`${API}/qr/${bridgeInfo.qr_id}/image`}
                            alt="Bridge QR"
                            className="w-48 h-48"
                            data-testid="bridge-qr-image"
                          />
                        </div>
                        <p className="text-sm text-teal-700 mt-2 font-mono font-semibold" data-testid="bridge-qr-id">
                          {bridgeInfo.qr_id}
                        </p>
                        <p className="text-xs text-gray-500 mt-1 text-center">
                          Bu köprü QR, hedefi sonradan değiştirilebilir (rebind).
                        </p>
                      </div>
                      <div className="space-y-2 mt-3">
                        <Label className="text-sm font-medium">Bridge URL</Label>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={`${BACKEND_URL}${bridgeInfo.bridge_path}`}
                            readOnly
                            className="flex-1 px-3 py-2 text-sm bg-gray-50 border rounded-lg"
                            data-testid="bridge-url-input"
                          />
                          <Button variant="outline" size="sm" onClick={() => copyToClipboard(`${BACKEND_URL}${bridgeInfo.bridge_path}`)} title="Kopyala">
                            <Copy className="h-4 w-4" />
                          </Button>
                        </div>
                      </div>
                      <div className="flex gap-2 pt-2">
                        <Button variant="outline" className="flex-1" onClick={downloadBridgeQr} data-testid="bridge-qr-download-btn">
                          <Download className="h-4 w-4 mr-2" />
                          Bridge QR İndir
                        </Button>
                        <Button className="flex-1 bg-teal-600 hover:bg-teal-700" onClick={() => copyToClipboard(`${BACKEND_URL}${bridgeInfo.bridge_path}`)}>
                          <Copy className="h-4 w-4 mr-2" />
                          URL Kopyala
                        </Button>
                      </div>
                    </>
                  )}
                  {!bridgeLoading && !bridgeInfo && (
                    <div className="text-center py-8">
                      <Button onClick={generateBridgeQr} className="bg-teal-600 hover:bg-teal-700" data-testid="generate-bridge-qr-btn">
                        <Zap className="h-4 w-4 mr-2" />
                        Bridge QR Üret
                      </Button>
                    </div>
                  )}
                </div>
              )}

              {qrMode === 'bind' && (
                <div className="space-y-4" data-testid="qr-mode-bind-panel">
                  <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg">
                    <p className="text-sm text-amber-800">
                      Sahadaki mevcut bir QR karekodunu okutup <b>bu rapora</b> bağlayın.
                      Eski hedef otomatik olarak değişir.
                    </p>
                  </div>

                  <QRScanInput
                    value=""
                    onChange={(decoded) => {
                      if (decoded) {
                        setManualQrId(decoded);
                        handleRebindToRapor(decoded);
                      }
                    }}
                    label="Kamera veya Galeriden QR Oku"
                    placeholder="QR kod otomatik doldurulur..."
                    helperText="Kamera açıp QR taratın veya galeriden görsel seçin. Okunan kod otomatik olarak bu rapora bağlanacaktır."
                    testIdPrefix="qr-bind-scan"
                  />

                  <div className="pt-2 border-t">
                    <Label className="text-sm font-medium">Veya Manuel Kod Gir</Label>
                    <div className="flex gap-2 mt-1">
                      <input
                        type="text"
                        value={manualQrId}
                        onChange={(e) => setManualQrId(e.target.value)}
                        placeholder="QR kimliği (12 karakter)"
                        className="flex-1 px-3 py-2 text-sm border rounded-lg font-mono"
                        data-testid="qr-bind-manual-input"
                      />
                      <Button
                        onClick={() => handleRebindToRapor(manualQrId)}
                        disabled={rebindLoading || !manualQrId.trim()}
                        className="bg-purple-600 hover:bg-purple-700"
                        data-testid="qr-bind-manual-submit"
                      >
                        {rebindLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : (<><Link className="h-4 w-4 mr-1" />Bağla</>)}
                      </Button>
                    </div>
                    <p className="text-xs text-gray-500 mt-1">
                      QR koddaki 12 karakterli hex kimliği ya da tam URL yapıştırabilirsiniz.
                    </p>
                  </div>
                </div>
              )}

              <p className="text-xs text-gray-500 text-center pt-2">
                {qrMode === 'direct' && 'Bu link ile herkes raporu görüntüleyebilir (düzenleme yapamaz).'}
                {qrMode === 'bridge' && 'Bridge QR sabit karekodtur; hedefi istediğiniz zaman değiştirebilirsiniz.'}
                {qrMode === 'bind' && 'Bağlama yapıldıktan sonra bu QR eskisi yerine artık bu raporu açacaktır.'}
              </p>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </Dialog>
  );
};

export default RaporDetailModal;