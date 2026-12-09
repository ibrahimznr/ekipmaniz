import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { cachedGet } from '@/services/offlineReadApi';
import FromCacheNote from '@/components/FromCacheNote';
import useOnlineStatus from '@/hooks/useOnlineStatus';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import Layout from '@/components/Layout';
import RaporModal from '@/components/RaporModal';
import RaporDetailModal from '@/components/RaporDetailModal';
import ExcelImportModal from '@/components/ExcelImportModal';
import IskeleBileseniModal from '@/components/IskeleBileseniModal';
import IskeleBileseniExcelImportModal from '@/components/IskeleBileseniExcelImportModal';
import FiltrelemePanel from '@/components/FiltrelemePanel';
import NotificationModal from '@/components/NotificationModal';
import QRScanButton from '@/components/QRScanButton';
import { enqueueOp } from '@/services/offlineDB';
import { refreshPendingCount } from '@/services/syncEngine';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { toast } from 'sonner';
import { Plus, Search, Download, Upload, Eye, Edit, Trash2, FileText, AlertCircle, ArrowUpDown, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, ChevronDown, Building2, Archive, Loader2, CheckSquare, Square, XSquare, FileDown, Copy, Package, Flame, Wrench, Truck } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { downloadExcel, downloadZip, downloadPdf, downloadAny } from '@/utils/fileDownload';

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const API = `${BACKEND_URL}/api`;

const Raporlar = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const [raporlar, setRaporlar] = useState([]);
  const [raporlarFromCache, setRaporlarFromCache] = useState(false);
  const [raporlarFetchedAt, setRaporlarFetchedAt] = useState(null);
  const online = useOnlineStatus();
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [filters, setFilters] = useState({
    kategori: '',
    alt_kategori: '',
    periyot: '',
    uygunluk: '',
    firma: '',
    seri_no: '',
  });
  const [sortOrder, setSortOrder] = useState('newest'); // 'newest' or 'oldest'
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage] = useState(20);
  const [pageInput, setPageInput] = useState('');
  
  const [showRaporModal, setShowRaporModal] = useState(false);
  const [showIskeleBileseniModal, setShowIskeleBileseniModal] = useState(false);
  const [showDetailModal, setShowDetailModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showIskeleBileseniExcelModal, setShowIskeleBileseniExcelModal] = useState(false);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  
  const [selectedRapor, setSelectedRapor] = useState(null);
  const [deleteRaporId, setDeleteRaporId] = useState(null);
  const [selectedRaporlar, setSelectedRaporlar] = useState([]);
  const [excelExportDialog, setExcelExportDialog] = useState({ open: false, exporting: false });
  const [user, setUser] = useState(null);
  const [zipLoading, setZipLoading] = useState(false);
  const [bulkPdfLoading, setBulkPdfLoading] = useState(false);
  const [duplicatingId, setDuplicatingId] = useState(null);
  
  // Notification Modal state
  const [notification, setNotification] = useState({
    open: false,
    type: 'success',
    title: '',
    message: ''
  });

  const showNotification = (type, message, title = '') => {
    setNotification({ open: true, type, message, title });
  };

  const closeNotification = () => {
    setNotification(prev => ({ ...prev, open: false }));
  };

  useEffect(() => {
    const userData = localStorage.getItem('user');
    if (userData) {
      setUser(JSON.parse(userData));
    }
    
    // Check if we have filtered reports from Dashboard
    if (location.state?.filteredReports) {
      setRaporlar(location.state.filteredReports);
      setLoading(false);
      toast.success(`${location.state.filterType}: ${location.state.filteredReports.length} rapor`);
    } else if (location.state?.filterProjeId) {
      fetchRaporlarByProje(location.state.filterProjeId);
    } else {
      fetchRaporlar();
    }
  }, []);

  // Separate useEffect for handling FAB button click (openNewRaporModal)
  useEffect(() => {
    if (location.state?.openNewRaporModal) {
      setShowRaporModal(true);
      // Clear the state to prevent modal reopening on refresh
      window.history.replaceState({}, document.title);
    }
  }, [location.state?.openNewRaporModal]);

  const fetchRaporlar = async (customFilters = {}, retryCount = 0, searchOverride = null) => {
    try {
      const token = localStorage.getItem('token');
      if (!token) {
        navigate('/login');
        return;
      }
      
      const params = new URLSearchParams();
      // Effective filter set: explicit customFilters override current state (empty string
      // clears the filter). Without customFilters, current filters state is used.
      const hasCustom = customFilters && Object.keys(customFilters).length > 0;
      const eff = hasCustom ? { ...filters, ...customFilters } : filters;
      
      const effectiveSearch = searchOverride !== null ? searchOverride : searchTerm;
      if (effectiveSearch) params.append('arama', effectiveSearch);
      if (eff.kategori) params.append('kategori', eff.kategori);
      if (eff.alt_kategori) params.append('alt_kategori', eff.alt_kategori);
      if (eff.periyot) params.append('periyot', eff.periyot);
      if (eff.uygunluk) params.append('uygunluk', eff.uygunluk);
      if (eff.firma) params.append('firma', eff.firma);
      if (eff.seri_no) params.append('seri_no', eff.seri_no);
      
      // Add limit for better performance
      params.append('limit', '500');
      
      const paramsObj = {};
      for (const [k, v] of params.entries()) paramsObj[k] = v;
      const result = await cachedGet('/api/raporlar', { params: paramsObj });
      // Merge with pending local records (çevrimdışı oluşturulanlar listede görünsün)
      let merged = Array.isArray(result.data) ? [...result.data] : [];
      try {
        const { getLocalRecordsFor } = await import('@/services/offlineDB');
        const locals = (await getLocalRecordsFor('raporlar')).filter((lr) => lr.status !== 'synced');
        for (const lr of (locals || [])) {
          if (lr.data?._deleted) {
            merged = merged.filter((r) => r.id !== lr.id);
          } else {
            const idx = merged.findIndex((r) => r.id === lr.id);
            const stamped = { ...lr.data, id: lr.id, _localStatus: lr.status || 'pending' };
            if (idx >= 0) merged[idx] = { ...merged[idx], ...stamped };
            else merged.unshift(stamped);
          }
        }
      } catch { /* noop */ }
      setRaporlar(merged);
      setRaporlarFromCache(!!result.fromCache);
      setRaporlarFetchedAt(result.fetched_at || null);
    } catch (error) {
      if (error.response?.status === 401) {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        navigate('/login');
      } else if (retryCount < 2) {
        setTimeout(() => fetchRaporlar(customFilters, retryCount + 1), 1000);
      } else {
        // sessiz: cachedGet zaten fallback yapıyor
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSearch = () => {
    setCurrentPage(1);
    fetchRaporlar();
  };

  const handleQRDetected = (decodedText) => {
    if (!decodedText) return;
    // Backend fiziki_qr_linki'de substring/case-insensitive regex arıyor,
    // dolayısıyla hem tam URL hem de sadece benzersiz kod eşleşir.
    // Yine de kullanıcı görsün diye searchTerm'i güncelliyoruz.
    setSearchTerm(decodedText);
    setCurrentPage(1);
    fetchRaporlar({}, 0, decodedText);
  };

  const handleFilterChange = (newFilters) => {
    setCurrentPage(1);
    setFilters(newFilters);
    fetchRaporlar(newFilters);
  };

  const handleCreateRapor = () => {
    setSelectedRapor(null);
    setShowRaporModal(true);
  };

  const handleEditRapor = (rapor) => {
    setSelectedRapor(rapor);
    setShowRaporModal(true);
  };

  const handleViewRapor = (rapor) => {
    setSelectedRapor(rapor);
    setShowDetailModal(true);
  };

  const handleDeleteClick = (raporId) => {
    setDeleteRaporId(raporId);
    setShowDeleteDialog(true);
  };

  const handleDuplicateRapor = async (rapor) => {
    if (duplicatingId) return;
    setDuplicatingId(rapor.id);
    try {
      const token = localStorage.getItem('token');
      const response = await axios.post(
        `${API}/raporlar/${rapor.id}/duplicate`,
        {},
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const newRaporNo = response.data?.rapor_no || 'yeni';
      showNotification('success', `Rapor kopyalandı: ${newRaporNo}`);
      fetchRaporlar();
    } catch (error) {
      showNotification('error', error.response?.data?.detail || 'Ekipman kopyalanamadı');
    } finally {
      setDuplicatingId(null);
    }
  };

  const handleDeleteConfirm = async () => {
    try {
      const token = localStorage.getItem('token');
      try {
        await axios.delete(`${API}/raporlar/${deleteRaporId}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        showNotification('success', 'Ekipman başarıyla silindi');
      } catch (err) {
        if (!err.response || err.code === 'ERR_NETWORK') {
          await enqueueOp({
            entity: 'raporlar',
            action: 'delete',
            data: { id: deleteRaporId },
          });
          await refreshPendingCount();
          showNotification('info', 'Çevrimdışısınız — silme işlemi cihazda kuyruğa alındı.');
        } else {
          throw err;
        }
      }
      fetchRaporlar();
    } catch (error) {
      showNotification('error', error.response?.data?.detail || 'Ekipman silinemedi');
    } finally {
      setShowDeleteDialog(false);
      setDeleteRaporId(null);
    }
  };

  const handleBulkDelete = async () => {
    if (selectedRaporlar.length === 0) {
      showNotification('warning', 'Lütfen silmek için en az bir ekipman seçin');
      return;
    }

    try {
      const token = localStorage.getItem('token');
      const response = await axios.post(`${API}/raporlar/bulk-delete`, selectedRaporlar, {
        headers: { Authorization: `Bearer ${token}` },
      });
      showNotification('success', response.data.message);
      setSelectedRaporlar([]);
      fetchRaporlar();
    } catch (error) {
      showNotification('error', error.response?.data?.detail || 'Toplu silme işlemi başarısız');
    }
  };

  const handleZipDownload = async () => {
    if (selectedRaporlar.length === 0) {
      showNotification('warning', 'Lütfen indirmek için en az bir ekipman seçin');
      return;
    }

    if (selectedRaporlar.length > 100) {
      showNotification('warning', 'En fazla 100 ekipman seçilebilir');
      return;
    }

    setZipLoading(true);
    toast.loading(`${selectedRaporlar.length} ekipman hazırlanıyor...`);

    try {
      const token = localStorage.getItem('token');
      const response = await axios.post(
        `${API}/raporlar/zip-export`,
        { rapor_ids: selectedRaporlar },
        {
          headers: { 
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json'
          },
          responseType: 'blob',
          timeout: 120000, // 2 dakika timeout (büyük dosyalar için)
        }
      );
      
      // Dosya adını response header'dan al veya varsayılan kullan
      const contentDisposition = response.headers['content-disposition'];
      let filename = `Raporlar_${new Date().toISOString().slice(0,10).replace(/-/g,'')}_${new Date().toTimeString().slice(0,5).replace(':','')}.zip`;
      
      if (contentDisposition) {
        const filenameMatch = contentDisposition.match(/filename[^;=\n]*=((['"]).*?\2|[^;\n]*)/);
        if (filenameMatch && filenameMatch[1]) {
          filename = filenameMatch[1].replace(/['"]/g, '');
        }
      }
      
      // Download with Save As dialog
      const saved = await downloadZip(new Blob([response.data]), filename);
      
      toast.dismiss();
      if (saved) {
        showNotification('success', `${selectedRaporlar.length} rapor başarıyla indirildi`);
      }
      
    } catch (error) {
      toast.dismiss();
      if (error.code === 'ECONNABORTED') {
        showNotification('error', 'İndirme zaman aşımına uğradı. Daha az ekipman seçmeyi deneyin.');
      } else {
        showNotification('error', error.response?.data?.detail || 'ZIP indirme başarısız oldu');
      }
    } finally {
      setZipLoading(false);
    }
  };

  const handleClearSelection = () => {
    setSelectedRaporlar([]);
    showNotification('info', 'Seçim temizlendi');
  };

  const handleBulkPdf = async () => {
    if (selectedRaporlar.length === 0) {
      showNotification('warning', 'Lütfen en az bir ekipman seçin');
      return;
    }
    if (selectedRaporlar.length > 100) {
      showNotification('warning', 'En fazla 100 ekipman seçilebilir');
      return;
    }

    setBulkPdfLoading(true);
    const willBeZip = selectedRaporlar.length > 5;
    toast.loading(
      willBeZip
        ? `${selectedRaporlar.length} rapor için ZIP hazırlanıyor...`
        : `${selectedRaporlar.length} rapor için PDF hazırlanıyor...`
    );

    try {
      const token = localStorage.getItem('token');
      const response = await axios.post(
        `${API}/raporlar/bulk-pdf`,
        { rapor_ids: selectedRaporlar },
        {
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          responseType: 'blob',
          timeout: 180000,
        }
      );

      // Dosya adını response header'dan çek
      const cd = response.headers['content-disposition'] || '';
      const ct = response.headers['content-type'] || '';
      const match = cd.match(/filename="?([^";]+)"?/i);
      const fallback = ct.includes('zip') ? 'ekipmaniz_raporlari.zip' : 'toplu_raporlar.pdf';
      const filename = match ? match[1] : fallback;

      const blob = new Blob([response.data], { type: ct || 'application/octet-stream' });
      const saved = ct.includes('zip')
        ? await downloadZip(blob, filename)
        : await downloadPdf(blob, filename);

      toast.dismiss();
      if (saved) {
        showNotification('success', `${selectedRaporlar.length} rapor başarıyla indirildi (${filename})`);
      }
    } catch (error) {
      toast.dismiss();
      if (error.code === 'ECONNABORTED') {
        showNotification('error', 'PDF üretimi zaman aşımına uğradı. Daha az ekipman seçmeyi deneyin.');
      } else {
        // Blob dönerse detail yerine text okumak lazım
        let msg = 'Toplu PDF oluşturulamadı';
        try {
          const errText = await error.response?.data?.text?.();
          if (errText) {
            const parsed = JSON.parse(errText);
            msg = parsed.detail || msg;
          }
        } catch (_) {
          // ignore
        }
        showNotification('error', msg);
      }
    } finally {
      setBulkPdfLoading(false);
    }
  };

  const handleSelectAll = useCallback(() => {
    if (selectedRaporlar.length === raporlar.length) {
      setSelectedRaporlar([]);
    } else {
      setSelectedRaporlar(raporlar.map(r => r.id));
    }
  }, [selectedRaporlar.length, raporlar]);

  const handleToggleSelect = (raporId) => {
    setSelectedRaporlar(prev => 
      prev.includes(raporId) ? prev.filter(id => id !== raporId) : [...prev, raporId]
    );
  };

  const fetchRaporlarByProje = async (projeId) => {
    try {
      const token = localStorage.getItem('token');
      const response = await axios.get(`${API}/raporlar`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      
      const filtered = response.data.filter(r => r.proje_id === projeId);
      setRaporlar(filtered);
      setLoading(false);
      
      if (filtered.length > 0) {
        showNotification('success', `Proje raporları: ${filtered.length} ekipman bulundu`);
      } else {
        showNotification('info', 'Bu proje için henüz ekipman eklenmemiş');
      }
    } catch (error) {
      showNotification('error', 'Raporlar yüklenemedi');
      setLoading(false);
    }
  };

  const handleToggleDurum = async (raporId, currentDurum) => {
    try {
      const token = localStorage.getItem('token');
      
      // Optimistic update
      setRaporlar(prev => prev.map(r => 
        r.id === raporId 
          ? { ...r, durum: currentDurum === 'Aktif' ? 'Pasif' : 'Aktif' }
          : r
      ));
      
      const response = await axios.patch(`${API}/raporlar/${raporId}/durum`, {}, {
        headers: { Authorization: `Bearer ${token}` },
      });
      
      showNotification('success', response.data.message);
    } catch (error) {
      // Revert on error
      setRaporlar(prev => prev.map(r => 
        r.id === raporId 
          ? { ...r, durum: currentDurum }
          : r
      ));
      showNotification('error', error.response?.data?.detail || 'Durum güncellenemedi');
    }
  };

  const handleExportExcel = async () => {
    // Rapor seçilmediyse profesyonel onay dialogu göster
    if (selectedRaporlar.length === 0) {
      setExcelExportDialog({ open: true, exporting: false });
      return;
    }
    // Seçili raporları export et
    await performExcelExport(selectedRaporlar);
  };

  const performExcelExport = async (raporIds) => {
    try {
      const token = localStorage.getItem('token');
      const isAll = !raporIds || raporIds.length === 0;
      const url = isAll ? `${API}/excel/export-all` : `${API}/excel/export`;
      const config = {
        headers: { Authorization: `Bearer ${token}` },
        responseType: 'blob',
      };
      const response = isAll
        ? await axios.get(url, config)
        : await axios.post(url, { rapor_ids: raporIds }, config);

      const label = isAll ? 'tum_raporlar' : `secili_${raporIds.length}_rapor`;
      const filename = `${label}_${new Date().toISOString().split('T')[0]}.xlsx`;
      const saved = await downloadExcel(new Blob([response.data]), filename);

      if (saved) {
        showNotification(
          'success',
          isAll
            ? 'Tüm raporlar Excel dosyasına aktarıldı'
            : `${raporIds.length} seçili rapor Excel dosyasına aktarıldı`
        );
      }
    } catch (error) {
      showNotification('error', error?.response?.data?.detail || 'Excel export başarısız');
    }
  };

  const canEdit = user?.role === 'admin' || user?.role === 'inspector';

  // Sort reports based on sortOrder
  const sortedRaporlar = useMemo(() => {
    const sorted = [...raporlar];
    sorted.sort((a, b) => {
      const dateA = new Date(a.created_at || a.tarih || 0);
      const dateB = new Date(b.created_at || b.tarih || 0);
      
      if (sortOrder === 'newest') {
        return dateB - dateA; // Yeniden eskiye
      } else {
        return dateA - dateB; // Eskiden yeniye
      }
    });
    return sorted;
  }, [raporlar, sortOrder]);

  // Paginate sorted reports
  const paginatedRaporlar = useMemo(() => {
    const startIndex = (currentPage - 1) * itemsPerPage;
    const endIndex = startIndex + itemsPerPage;
    return sortedRaporlar.slice(startIndex, endIndex);
  }, [sortedRaporlar, currentPage, itemsPerPage]);

  const totalPages = Math.ceil(sortedRaporlar.length / itemsPerPage);

  if (loading) {
    return (
      <Layout>
        <div className="flex items-center justify-center h-64">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-700"></div>
        </div>
      </Layout>
    );
  }

  return (
    <Layout>
      <div className="space-y-6 animate-fade-in">
        {/* Header */}
        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <Checkbox
              checked={selectedRaporlar.length === raporlar.length && raporlar.length > 0}
              onCheckedChange={handleSelectAll}
              aria-label="Tüm ekipmanları seç"
            />
            <div className="flex-1">
              <h1 className="text-2xl sm:text-3xl font-bold text-gray-800 mb-1">Ekipmanlar</h1>
              <p className="text-sm sm:text-base text-gray-600">
                {raporlar.length} ekipman bulundu 
                {selectedRaporlar.length > 0 && ` (${selectedRaporlar.length} seçili)`}
              </p>
              {raporlarFromCache && <FromCacheNote fetchedAt={raporlarFetchedAt} />}
            </div>
          </div>

          {/* Toplu İşlemler Bölümü */}
          {selectedRaporlar.length > 0 && (
            <Card className="border-blue-200 bg-blue-50/50">
              <CardContent className="py-3 px-3 sm:px-4">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <CheckSquare className="h-5 w-5 text-blue-600 flex-shrink-0" />
                    <span className="font-medium text-blue-800 text-sm sm:text-base">
                      {selectedRaporlar.length} rapor seçildi
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {/* Tümünü Seç / Seçimi Temizle */}
                    {selectedRaporlar.length < raporlar.length ? (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={handleSelectAll}
                        className="border-blue-600 text-blue-700 hover:bg-blue-100 flex-1 sm:flex-none h-10"
                      >
                        <Square className="h-4 w-4 mr-1 sm:mr-2" />
                        <span className="hidden xs:inline">Tümünü Seç</span>
                        <span className="xs:hidden">Tümü</span>
                      </Button>
                    ) : (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={handleClearSelection}
                        className="border-gray-400 text-gray-600 hover:bg-gray-100 flex-1 sm:flex-none h-10"
                      >
                        <XSquare className="h-4 w-4 mr-1 sm:mr-2" />
                        <span className="hidden xs:inline">Seçimi Temizle</span>
                        <span className="xs:hidden">Temizle</span>
                      </Button>
                    )}
                    
                    {/* Toplu PDF Butonu */}
                    <Button
                      onClick={online ? handleBulkPdf : () => toast.info('Toplu PDF için internet gerekli')}
                      disabled={bulkPdfLoading}
                      className={`bg-gradient-to-r from-teal-600 to-cyan-700 hover:from-teal-700 hover:to-cyan-800 text-white flex-1 sm:flex-none h-10 ${!online ? 'opacity-50' : ''}`}
                      data-testid="bulk-pdf-button"
                      title={!online ? 'İnternet gerekli' : (selectedRaporlar.length > 5
                        ? `${selectedRaporlar.length} rapor → ZIP olarak inecek`
                        : `${selectedRaporlar.length} rapor → tek birleşik PDF olarak inecek`)}
                    >
                      {bulkPdfLoading ? (
                        <>
                          <Loader2 className="h-4 w-4 mr-1 sm:mr-2 animate-spin" />
                          <span className="hidden sm:inline">Üretiliyor...</span>
                          <span className="sm:hidden">...</span>
                        </>
                      ) : (
                        <>
                          <FileDown className="h-4 w-4 mr-1 sm:mr-2" />
                          <span className="hidden sm:inline">Toplu PDF Yap</span>
                          <span className="sm:hidden">PDF</span>
                        </>
                      )}
                    </Button>

                    {/* ZIP İndir Butonu */}
                    <Button
                      onClick={online ? handleZipDownload : () => toast.info('ZIP indirme için internet gerekli')}
                      disabled={zipLoading}
                      className={`bg-gradient-to-r from-purple-600 to-purple-700 hover:from-purple-700 hover:to-purple-800 text-white flex-1 sm:flex-none h-10 ${!online ? 'opacity-50' : ''}`}
                      data-testid="zip-download-button"
                      title={!online ? 'İnternet gerekli' : ''}
                    >
                      {zipLoading ? (
                        <>
                          <Loader2 className="h-4 w-4 mr-1 sm:mr-2 animate-spin" />
                          <span className="hidden sm:inline">İşleniyor...</span>
                          <span className="sm:hidden">...</span>
                        </>
                      ) : (
                        <>
                          <Archive className="h-4 w-4 mr-1 sm:mr-2" />
                          <span className="hidden sm:inline">ZIP İndir</span>
                          <span className="sm:hidden">ZIP</span>
                        </>
                      )}
                    </Button>
                    
                    {/* Toplu Sil Butonu */}
                    {canEdit && (
                      <Button
                        variant="destructive"
                        size="sm"
                        onClick={handleBulkDelete}
                        className="flex-1 sm:flex-none h-10"
                        data-testid="bulk-delete-reports-button"
                      >
                        <Trash2 className="h-4 w-4 mr-1 sm:mr-2" />
                        <span className="hidden sm:inline">Sil</span>
                      </Button>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>
          )}

          <div className="flex flex-wrap gap-2">
            {canEdit && (
              <>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      className="bg-gradient-to-r from-blue-700 to-blue-600 hover:from-blue-800 hover:to-blue-700 text-white shadow-sm"
                      data-testid="new-report-button"
                    >
                      <Plus className="h-4 w-4 mr-2" />
                      Yeni Ekipman
                      <ChevronDown className="h-4 w-4 ml-2" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-56">
                    <DropdownMenuItem
                      onClick={() => setShowRaporModal(true)}
                      className="cursor-pointer"
                    >
                      <FileText className="h-4 w-4 mr-2" />
                      Normal Ekipman Ekle
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={() => setShowIskeleBileseniModal(true)}
                      className="cursor-pointer"
                    >
                      <Building2 className="h-4 w-4 mr-2" />
                      İskele Bileşeni Ekle
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="outline"
                      disabled={!online}
                      className={`border-blue-600 text-blue-700 hover:bg-blue-50 ${!online ? 'opacity-50' : ''}`}
                      title={!online ? 'İnternet gerekli' : ''}
                      data-testid="import-excel-button"
                    >
                      <Upload className="h-4 w-4 mr-2" />
                      Excel İçe Aktar
                      <ChevronDown className="h-4 w-4 ml-2" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-56">
                    <DropdownMenuItem
                      onClick={() => setShowImportModal(true)}
                      className="cursor-pointer"
                    >
                      <FileText className="h-4 w-4 mr-2" />
                      Normal Rapor İçe Aktar
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={() => setShowIskeleBileseniExcelModal(true)}
                      className="cursor-pointer"
                    >
                      <Building2 className="h-4 w-4 mr-2" />
                      İskele Bileşenleri İçe Aktar
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </>
            )}
            <Button
              onClick={online ? handleExportExcel : () => toast.info('Excel indirme için internet gerekli')}
              variant="outline"
              className={`border-green-600 text-green-700 hover:bg-green-50 text-sm sm:text-base ${!online ? 'opacity-50' : ''}`}
              title={!online ? 'İnternet gerekli' : ''}
              data-testid="export-excel-button"
            >
              <Download className="h-4 w-4 mr-1 sm:mr-2" />
              <span className="hidden sm:inline">Excel </span>İndir
            </Button>
            <Button
              onClick={() => navigate('/raf-kontrol')}
              variant="outline"
              className="border-orange-500 text-orange-700 hover:bg-orange-50 text-sm sm:text-base"
              data-testid="raf-kontrol-shortcut-btn"
            >
              <Package className="h-4 w-4 mr-1 sm:mr-2" />
              <span className="hidden xs:inline">Raf Kontrol</span>
              <span className="xs:hidden">Raf</span>
            </Button>
            <Button
              onClick={() => navigate('/yangin-tupu')}
              variant="outline"
              className="border-red-600 text-red-700 hover:bg-red-50 text-sm sm:text-base"
              data-testid="fire-ext-shortcut-btn"
            >
              <Flame className="h-4 w-4 mr-1 sm:mr-2" />
              <span className="hidden xs:inline">Yangın Tüpleri Kontrolü</span>
              <span className="xs:hidden">Yangın</span>
            </Button>
            <Button
              onClick={() => navigate('/mekanik-tesisat')}
              variant="outline"
              className="border-cyan-700 text-cyan-800 hover:bg-cyan-50 text-sm sm:text-base"
              data-testid="mekanik-tesisat-shortcut-btn"
            >
              <Wrench className="h-4 w-4 mr-1 sm:mr-2" />
              <span className="hidden xs:inline">Mekanik Tesisat</span>
              <span className="xs:hidden">Mekanik</span>
            </Button>
          </div>
        </div>

        {/* Alt Dashboard: Ekipman Kategorileri — sidebar'dan kaldırıldı */}
        {(canEdit) && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3" data-testid="ekipman-kategori-dashboard">
            <button
              type="button"
              onClick={() => navigate('/iskele-bilesenleri')}
              className="group text-left p-4 rounded-xl border border-blue-200 bg-gradient-to-br from-blue-50 to-blue-100/50 hover:border-blue-400 hover:shadow-md transition-all"
              data-testid="kategori-iskele-card"
            >
              <div className="flex items-center justify-between mb-2">
                <div className="p-2 rounded-lg bg-blue-600/10"><Building2 className="h-5 w-5 text-blue-700" /></div>
                <ChevronRight className="h-4 w-4 text-blue-600 opacity-0 group-hover:opacity-100 transition-opacity" />
              </div>
              <h3 className="font-semibold text-gray-800">İskele Bileşenleri</h3>
              <p className="text-xs text-gray-600 mt-1">Dikme, yatay, köşe, krikot, tabla, ara tabla envanteri</p>
            </button>

            <button
              type="button"
              onClick={() => navigate('/makineler')}
              className="group text-left p-4 rounded-xl border border-amber-200 bg-gradient-to-br from-amber-50 to-amber-100/50 hover:border-amber-400 hover:shadow-md transition-all"
              data-testid="kategori-makine-card"
            >
              <div className="flex items-center justify-between mb-2">
                <div className="p-2 rounded-lg bg-amber-600/10"><Truck className="h-5 w-5 text-amber-700" /></div>
                <ChevronRight className="h-4 w-4 text-amber-600 opacity-0 group-hover:opacity-100 transition-opacity" />
              </div>
              <h3 className="font-semibold text-gray-800">Makineler</h3>
              <p className="text-xs text-gray-600 mt-1">Vinç, forklift, iş makinesi takip ve bakım</p>
            </button>

            <button
              type="button"
              onClick={() => navigate('/cephe-iskeleleri')}
              className="group text-left p-4 rounded-xl border border-indigo-200 bg-gradient-to-br from-indigo-50 to-indigo-100/50 hover:border-indigo-400 hover:shadow-md transition-all"
              data-testid="kategori-cephe-card"
            >
              <div className="flex items-center justify-between mb-2">
                <div className="p-2 rounded-lg bg-indigo-600/10"><Building2 className="h-5 w-5 text-indigo-700" /></div>
                <ChevronRight className="h-4 w-4 text-indigo-600 opacity-0 group-hover:opacity-100 transition-opacity" />
              </div>
              <h3 className="font-semibold text-gray-800">Cephe İskeleleri</h3>
              <p className="text-xs text-gray-600 mt-1">Proje-blok bazlı cephe iskelesi kontrolleri</p>
            </button>
          </div>
        )}

        {/* Search and Filter */}
        <Card className="shadow-md">
          <CardContent className="pt-4 sm:pt-6 px-3 sm:px-6">
            <div className="space-y-3 sm:space-y-4">
              {/* Search and Sort - Stack on mobile */}
              <div className="flex flex-col sm:flex-row gap-2">
                <div className="relative flex-1">
                  <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-gray-400" />
                  <Input
                    placeholder="Ekipman kodu, adı, firma veya QR/link ile ara..."
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    onKeyPress={(e) => e.key === 'Enter' && handleSearch()}
                    className="pl-10 h-11"
                    data-testid="search-input"
                  />
                </div>
                <div className="flex gap-2">
                  <Select value={sortOrder} onValueChange={setSortOrder}>
                    <SelectTrigger className="w-full sm:w-[160px] h-11" aria-label="Sıralama">
                      <ArrowUpDown className="h-4 w-4 mr-2 flex-shrink-0" />
                      <SelectValue placeholder="Sıralama" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="newest">Yeniden Eskiye</SelectItem>
                      <SelectItem value="oldest">Eskiden Yeniye</SelectItem>
                    </SelectContent>
                  </Select>
                  <QRScanButton
                    onDetected={handleQRDetected}
                    className="h-11 px-3"
                    testIdPrefix="raporlar-qr-search-btn"
                    title="QR/Karekod okutarak ekipman ara"
                  />
                  <Button onClick={handleSearch} className="h-11 px-4" aria-label="Ara" data-testid="search-button">
                    <Search className="h-4 w-4" />
                  </Button>
                </div>
              </div>
              
              {/* Filters */}
              <FiltrelemePanel filters={filters} onFilterChange={handleFilterChange} raporlar={raporlar} />
            </div>
          </CardContent>
        </Card>

        {/* Reports List */}
        {raporlar.length === 0 ? (
          <Card className="shadow-md">
            <CardContent className="py-16">
              <div className="text-center text-gray-500">
                <FileText className="h-16 w-16 mx-auto mb-4 text-gray-400" />
                <p className="text-lg font-medium mb-2">Ekipman bulunamadı</p>
                <p className="text-sm">Yeni bir ekipman ekleyerek başlayabilirsiniz</p>
              </div>
            </CardContent>
          </Card>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-3 sm:gap-4">
              {paginatedRaporlar.map((rapor) => (
                <Card key={rapor.id} className={`card-hover shadow-md overflow-hidden ${rapor._localStatus ? 'ring-2 ring-amber-300' : ''}`} data-testid={`report-card-${rapor.id}`}>
                <CardContent className="p-3 sm:p-4 md:p-6">
                  {rapor._localStatus && (
                    <div className="mb-2 flex items-center gap-2">
                      <span className={`inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium rounded-full ${rapor._localStatus === 'failed' ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-800'}`} data-testid={`local-badge-${rapor.id}`}>
                        {rapor._localStatus === 'failed' ? 'Gönderilemedi' : 'Gönderilmeyi bekliyor'}
                      </span>
                    </div>
                  )}
                  <div className="flex gap-2 sm:gap-3">
                    <Checkbox
                      checked={selectedRaporlar.includes(rapor.id)}
                      onCheckedChange={() => handleToggleSelect(rapor.id)}
                      className="mt-1 flex-shrink-0"
                      aria-label={`Seç: ${rapor.ekipman_adi || rapor.rapor_no || 'ekipman'}`}
                    />
                    <div className="flex-1 min-w-0">
                      {/* Mobile-first header */}
                      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2 mb-3">
                        <div className="min-w-0 flex-1">
                          <h3 className="text-base sm:text-lg md:text-xl font-bold text-gray-800 break-words leading-tight">{rapor.ekipman_adi}</h3>
                          <div className="flex items-center gap-2 flex-wrap mt-1">
                            <p className="text-xs sm:text-sm text-gray-500 font-medium">{rapor.rapor_no}</p>
                            {rapor.created_by_username && (
                              <span className="text-xs text-gray-500 bg-gray-100 px-1.5 py-0.5 rounded break-words max-md:text-gray-700">
                                {rapor.created_by_username}
                              </span>
                            )}
                          </div>
                        </div>
                        {/* Status badges - row on mobile */}
                        <div className="flex items-center gap-2 flex-shrink-0">
                          {canEdit && (
                            <Button
                              onClick={() => handleToggleDurum(rapor.id, rapor.durum || 'Aktif')}
                              size="sm"
                              className={`
                                ${(rapor.durum || 'Aktif') === 'Aktif' 
                                  ? 'bg-green-600 hover:bg-green-700 text-white max-md:bg-green-700'
                                  : 'bg-gray-400 hover:bg-gray-500 text-white max-md:bg-gray-600'
                                }
                                text-xs px-2 py-1 h-7 sm:h-8
                              `}
                              data-testid={`toggle-status-${rapor.id}`}
                            >
                              {(rapor.durum || 'Aktif') === 'Aktif' ? '✓ Aktif' : '⏸ Pasif'}
                            </Button>
                          )}
                          {rapor.uygunluk && (
                            <span
                              className={`${rapor.uygunluk === 'Uygun' ? 'badge-success' : 'badge-danger'} text-xs px-2 py-1`}
                              data-testid={`uygunluk-badge-${rapor.id}`}
                            >
                              {rapor.uygunluk}
                            </span>
                          )}
                        </div>
                      </div>
                      
                      {/* Info Grid - 2 cols on mobile, 3 on larger */}
                      <div className="grid grid-cols-2 md:grid-cols-3 gap-x-3 gap-y-1.5 text-xs sm:text-sm mb-3">
                        <div className="break-words">
                          <span className="text-gray-500">Kategori: </span>
                          <span className="font-medium text-gray-800">{rapor.kategori}</span>
                        </div>
                        <div className="break-words">
                          <span className="text-gray-500">Firma: </span>
                          <span className="font-medium text-gray-800">{rapor.firma}</span>
                        </div>
                        {rapor.lokasyon && (
                          <div className="break-words">
                            <span className="text-gray-500">Lokasyon: </span>
                            <span className="font-medium text-gray-800">{rapor.lokasyon}</span>
                          </div>
                        )}
                        {rapor.periyot && (
                          <div className="break-words">
                            <span className="text-gray-500">Periyot: </span>
                            <span className="font-medium text-gray-800">{rapor.periyot}</span>
                          </div>
                        )}
                        {rapor.gecerlilik_tarihi && (
                          <div className="break-words">
                            <span className="text-gray-500">Geçerlilik: </span>
                            <span className="font-medium text-gray-800">{rapor.gecerlilik_tarihi}</span>
                          </div>
                        )}
                        {rapor.marka_model && (
                          <div className="break-words">
                            <span className="text-gray-500">Marka: </span>
                            <span className="font-medium text-gray-800">{rapor.marka_model}</span>
                          </div>
                        )}
                        {rapor.seri_no && (
                          <div className="break-words" data-testid={`card-seri-no-${rapor.id}`}>
                            <span className="text-gray-500">Seri No: </span>
                            <span className="font-medium text-gray-800">{rapor.seri_no}</span>
                          </div>
                        )}
                      </div>
                    
                      {/* Actions - Horizontal on mobile, stacked on larger screens */}
                      <div className="flex flex-wrap gap-2 pt-2 border-t border-gray-100">
                        <Button
                          onClick={() => handleViewRapor(rapor)}
                          variant="outline"
                          size="sm"
                          className="flex-1 sm:flex-none h-9"
                          data-testid={`view-report-${rapor.id}`}
                        >
                          <Eye className="h-4 w-4 mr-1 sm:mr-2" />
                          <span className="hidden xs:inline">Görüntüle</span>
                          <span className="xs:hidden">Göster</span>
                        </Button>
                        {canEdit && (
                          <>
                            <Button
                              onClick={() => handleEditRapor(rapor)}
                              variant="outline"
                              size="sm"
                              className="flex-1 sm:flex-none h-9 border-blue-600 text-blue-700 hover:bg-blue-50"
                              data-testid={`edit-report-${rapor.id}`}
                            >
                              <Edit className="h-4 w-4 mr-1 sm:mr-2" />
                              <span className="hidden xs:inline">Düzenle</span>
                              <span className="xs:hidden">Düzen</span>
                            </Button>
                            <Button
                              onClick={() => handleDuplicateRapor(rapor)}
                              variant="outline"
                              size="sm"
                              disabled={duplicatingId === rapor.id}
                              className="flex-1 sm:flex-none h-9 border-emerald-600 text-emerald-700 hover:bg-emerald-50 disabled:opacity-60"
                              data-testid={`duplicate-report-${rapor.id}`}
                              title="Bu ekipmanı tüm alanlarıyla kopyala ve yeni bir ekipman kodu ata"
                            >
                              {duplicatingId === rapor.id ? (
                                <Loader2 className="h-4 w-4 mr-1 sm:mr-2 animate-spin" />
                              ) : (
                                <Copy className="h-4 w-4 mr-1 sm:mr-2" />
                              )}
                              <span className="hidden xs:inline">Kopyala</span>
                              <span className="xs:hidden">Kopya</span>
                            </Button>
                            <Button
                              onClick={() => handleDeleteClick(rapor.id)}
                              variant="outline"
                              size="sm"
                              className="w-9 h-9 p-0 sm:w-auto sm:h-9 sm:px-3 sm:flex-none border-red-600 text-red-700 hover:bg-red-50 shrink-0 max-md:min-w-dokunma"
                              data-testid={`delete-report-${rapor.id}`}
                              title="Ekipmanı sil"
                              aria-label="Ekipmanı sil"
                            >
                              <Trash2 className="h-4 w-4 sm:mr-2" />
                              <span className="hidden sm:inline">Sil</span>
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>

          {/* Pagination - Google-style */}
          {totalPages > 1 && (
            <Card className="shadow-md mt-4 sm:mt-6" data-testid="pagination-card">
              <CardContent className="py-3 px-3 sm:py-4 sm:px-6">
                <div className="flex flex-col gap-3">
                  <div className="text-xs sm:text-sm text-gray-600 text-center sm:text-left">
                    <span className="font-medium" data-testid="pagination-current-info">Sayfa {currentPage} / {totalPages}</span>
                    <span className="text-gray-400 ml-1">
                      ({((currentPage - 1) * itemsPerPage) + 1}-{Math.min(currentPage * itemsPerPage, sortedRaporlar.length)} / {sortedRaporlar.length})
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-center gap-1 sm:gap-2">
                    <Button
                      onClick={() => setCurrentPage(1)}
                      disabled={currentPage === 1}
                      variant="outline"
                      size="sm"
                      className="h-9 px-2 sm:px-3"
                      title="İlk sayfa"
                      data-testid="pagination-first-btn"
                    >
                      <ChevronsLeft className="h-4 w-4" />
                    </Button>
                    <Button
                      onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))}
                      disabled={currentPage === 1}
                      variant="outline"
                      size="sm"
                      className="h-9 px-2 sm:px-3"
                      title="Önceki sayfa"
                      data-testid="pagination-prev-btn"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </Button>

                    {(() => {
                      const pages = [];
                      const delta = 1; // neighbours on each side of current
                      const range = [];
                      const rangeWithDots = [];
                      let last;

                      for (let i = 1; i <= totalPages; i++) {
                        if (
                          i === 1 ||
                          i === totalPages ||
                          (i >= currentPage - delta && i <= currentPage + delta)
                        ) {
                          range.push(i);
                        }
                      }

                      for (const i of range) {
                        if (last) {
                          if (i - last === 2) {
                            rangeWithDots.push(last + 1);
                          } else if (i - last !== 1) {
                            rangeWithDots.push('...');
                          }
                        }
                        rangeWithDots.push(i);
                        last = i;
                      }

                      rangeWithDots.forEach((p, idx) => {
                        if (p === '...') {
                          pages.push(
                            <span
                              key={`dots-${idx}`}
                              className="px-2 text-gray-500 select-none"
                              data-testid={`pagination-ellipsis-${idx}`}
                            >
                              …
                            </span>
                          );
                        } else {
                          const isActive = p === currentPage;
                          pages.push(
                            <Button
                              key={p}
                              onClick={() => setCurrentPage(p)}
                              variant={isActive ? 'default' : 'outline'}
                              size="sm"
                              className={`h-9 min-w-[36px] px-2 sm:px-3 ${isActive ? 'bg-blue-600 hover:bg-blue-700 text-white' : ''}`}
                              data-testid={`pagination-page-${p}`}
                              aria-current={isActive ? 'page' : undefined}
                            >
                              {p}
                            </Button>
                          );
                        }
                      });
                      return pages;
                    })()}

                    <Button
                      onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))}
                      disabled={currentPage === totalPages}
                      variant="outline"
                      size="sm"
                      className="h-9 px-2 sm:px-3"
                      title="Sonraki sayfa"
                      data-testid="pagination-next-btn"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </Button>
                    <Button
                      onClick={() => setCurrentPage(totalPages)}
                      disabled={currentPage === totalPages}
                      variant="outline"
                      size="sm"
                      className="h-9 px-2 sm:px-3"
                      title="Son sayfa"
                      data-testid="pagination-last-btn"
                    >
                      <ChevronsRight className="h-4 w-4" />
                    </Button>
                  </div>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const num = parseInt(pageInput, 10);
                      if (Number.isNaN(num) || num < 1 || num > totalPages) {
                        toast.error(`Lütfen 1 ile ${totalPages} arasında geçerli bir sayfa numarası girin.`);
                        return;
                      }
                      setCurrentPage(num);
                      setPageInput('');
                    }}
                    className="flex items-center justify-center gap-2"
                    data-testid="pagination-goto-form"
                  >
                    <label htmlFor="pagination-goto-input" className="text-xs sm:text-sm text-gray-600">
                      Sayfaya git:
                    </label>
                    <Input
                      id="pagination-goto-input"
                      type="number"
                      min={1}
                      max={totalPages}
                      value={pageInput}
                      onChange={(e) => setPageInput(e.target.value)}
                      placeholder={`1-${totalPages}`}
                      className="h-9 w-20 sm:w-24 text-center"
                      data-testid="pagination-goto-input"
                    />
                    <Button
                      type="submit"
                      variant="outline"
                      size="sm"
                      className="h-9 px-3"
                      data-testid="pagination-goto-btn"
                    >
                      Git
                    </Button>
                  </form>
                </div>
              </CardContent>
            </Card>
          )}
          </>
        )}
      </div>

      {/* Modals */}
      {showRaporModal && (
        <RaporModal
          open={showRaporModal}
          onClose={() => {
            setShowRaporModal(false);
            setSelectedRapor(null);
          }}
          rapor={selectedRapor}
          onSuccess={fetchRaporlar}
        />
      )}

      {showDetailModal && (
        <RaporDetailModal
          open={showDetailModal}
          onClose={() => {
            setShowDetailModal(false);
            setSelectedRapor(null);
          }}
          rapor={selectedRapor}
          raporList={sortedRaporlar}
          onNavigate={(nextRapor) => setSelectedRapor(nextRapor)}
          onEdit={(rapor) => {
            setShowDetailModal(false);
            handleEditRapor(rapor);
          }}
          onDelete={(raporId) => {
            setShowDetailModal(false);
            handleDeleteClick(raporId);
          }}
        />
      )}

      {showImportModal && (
        <ExcelImportModal
          open={showImportModal}
          onClose={() => setShowImportModal(false)}
          onSuccess={fetchRaporlar}
        />
      )}

      {showIskeleBileseniExcelModal && (
        <IskeleBileseniExcelImportModal
          open={showIskeleBileseniExcelModal}
          onClose={() => setShowIskeleBileseniExcelModal(false)}
          onSuccess={fetchRaporlar}
        />
      )}

      {showIskeleBileseniModal && (
        <IskeleBileseniModal
          open={showIskeleBileseniModal}
          onClose={() => setShowIskeleBileseniModal(false)}
          onSuccess={fetchRaporlar}
        />
      )}

      {/* İskele Bileşeni Modal */}
      <IskeleBileseniModal
        open={showIskeleBileseniModal}
        onClose={() => setShowIskeleBileseniModal(false)}
        onSuccess={fetchRaporlar}
      />

      {/* İskele Bileşeni Excel Import Modal */}
      <IskeleBileseniExcelImportModal
        open={showIskeleBileseniExcelModal}
        onClose={() => setShowIskeleBileseniExcelModal(false)}
        onSuccess={fetchRaporlar}
      />

      {/* Delete Confirmation Dialog */}
      <AlertDialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <AlertCircle className="h-5 w-5 text-red-600" />
              Ekipmanı Sil
            </AlertDialogTitle>
            <AlertDialogDescription>
              Bu rapor <strong>Geri Dönüşüm Kutusuna</strong> taşınacak. 30 gün içinde geri yükleyebilir veya kalıcı olarak silebilirsiniz.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="cancel-delete-button">İptal</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteConfirm}
              className="bg-red-600 hover:bg-red-700"
              data-testid="confirm-delete-button"
            >
              Sil
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Excel Export Confirmation Dialog (when nothing selected) */}
      <AlertDialog
        open={excelExportDialog.open}
        onOpenChange={(o) => !excelExportDialog.exporting && setExcelExportDialog({ open: o, exporting: false })}
      >
        <AlertDialogContent data-testid="excel-export-confirm-dialog">
          <AlertDialogHeader>
            <div className="mx-auto sm:mx-0 mb-2 flex h-11 w-11 items-center justify-center rounded-full bg-emerald-100">
              <FileDown className="h-6 w-6 text-emerald-700" />
            </div>
            <AlertDialogTitle className="text-center sm:text-left">Excel Aktarımı</AlertDialogTitle>
            <AlertDialogDescription className="text-center sm:text-left">
              <span className="block text-slate-700">
                Henüz aktarılacak bir <strong>ekipman seçmediniz</strong>.
              </span>
              <span className="mt-2 block text-slate-600 text-sm">
                Şu anda listelenmekte olan <strong>{raporlar.length}</strong> raporun tamamını
                Excel dosyasına aktararak indirmemi ister misiniz?
              </span>
              <span className="mt-3 block rounded-md bg-slate-50 border border-slate-200 px-3 py-2 text-xs text-slate-600">
                <strong>İpucu:</strong> Yalnızca belirli raporları dışa aktarmak için önce sol taraftaki
                onay kutularından raporları seçin, ardından "Excel'e Aktar"a tekrar tıklayın.
              </span>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={excelExportDialog.exporting} data-testid="excel-export-cancel-btn">
              Vazgeç
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={excelExportDialog.exporting}
              onClick={async () => {
                setExcelExportDialog({ open: true, exporting: true });
                await performExcelExport(null);
                setExcelExportDialog({ open: false, exporting: false });
              }}
              className="bg-emerald-600 hover:bg-emerald-700"
              data-testid="excel-export-confirm-btn"
            >
              {excelExportDialog.exporting ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Hazırlanıyor…
                </>
              ) : (
                <>
                  <FileDown className="h-4 w-4 mr-2" />
                  Evet, Tümünü Aktar
                </>
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Notification Modal */}
      <NotificationModal
        open={notification.open}
        onClose={closeNotification}
        type={notification.type}
        title={notification.title}
        message={notification.message}
      />
    </Layout>
  );
};

export default Raporlar;