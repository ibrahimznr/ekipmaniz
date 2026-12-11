import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { cachedGet } from '@/services/offlineReadApi';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { toast } from 'sonner';
import { Upload, X, FileText } from 'lucide-react';
import { enqueueOp } from '@/services/offlineDB';
import { refreshPendingCount } from '@/services/syncEngine';
import DragDropImageUpload from './DragDropImageUpload';
import { QRScanInput } from './QRScanInput';

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const API = `${BACKEND_URL}/api`;

// baslangic: yeni kayıtta önceden doldurulacak alanlar (ör. periyodik kontrol iş emrinden kategori/tür/şehir)
// onCreated(rapor): sunucuda oluşan her yeni kayıt için çağrılır (iş emrine bağlamak için)
const RaporModal = ({ open, onClose, rapor, onSuccess, defaultProjeId, defaultProjeName, baslangic, onCreated }) => {
  const [loading, setLoading] = useState(false);
  const [projeler, setProjeler] = useState([]);
  const [sehirler, setSehirler] = useState([]);
  const [kategoriler, setKategoriler] = useState([]);
  const [altKategoriler, setAltKategoriler] = useState([]);
  const [kategoriAltKategoriMap, setKategoriAltKategoriMap] = useState({});
  const [selectedFiles, setSelectedFiles] = useState([]);
  const [selectedImages, setSelectedImages] = useState([]); // base64 for preview
  const [selectedImageFiles, setSelectedImageFiles] = useState([]); // actual File objects
  const [isHeaderLocked, setIsHeaderLocked] = useState(false); // NEW: Track if header is locked
  const [formData, setFormData] = useState({
    proje_id: '',
    sehir: '',
    ekipman_adi: '',
    kategori: '',
    alt_kategori: '',
    firma: '',
    lokasyon: '',
    marka_model: '',
    seri_no: '',
    periyot: '',
    gecerlilik_tarihi: '',
    uygunluk: '',
    aciklama: '',
    fiziki_qr_linki: '',
    pdf_qr_boyutu: 'orta',
    rapor_no: '',
    uretim_yili: '',
    kapasite: '',
    kaldirma_yuksekligi: '',
    en_mm: '',
    boy_mm: '',
    yukseklik_mm: '',
    halat_capi: '',
    zincir_bakla_capi: '',
    zincir_bakla_ic_genislik: '',
    zincir_bakla_ic_uzunluk: '',
    kanca_tipi: '',
    kanca_sapi: '',
    kanca_agiz_acikligi: '',
    kanca_capi: '',
    kanca_s_kalinligi: '',
    kanca_et_kalinligi: '',
    zincir_sapan_uzunlugu: '',
    zincir_sapan_kapasite: '',
    bez_sapan_uzunlugu: '',
    bez_sapan_kapasite: '',
    bez_sapan_emniyet_faktoru: '',
  });

  useEffect(() => {
    if (open) {
      fetchProjeler();
      fetchSehirler();
      fetchKategoriler();
      fetchKategoriAltKategoriMap();
    }
    if (rapor) {
      setFormData({
        proje_id: rapor.proje_id || '',
        sehir: rapor.sehir || '',
        ekipman_adi: rapor.ekipman_adi || '',
        kategori: rapor.kategori || '',
        alt_kategori: rapor.alt_kategori || '',
        firma: rapor.firma || '',
        lokasyon: rapor.lokasyon || '',
        marka_model: rapor.marka_model || '',
        seri_no: rapor.seri_no || '',
        periyot: rapor.periyot || '',
        gecerlilik_tarihi: rapor.gecerlilik_tarihi || '',
        uygunluk: rapor.uygunluk || '',
        aciklama: rapor.aciklama || '',
        fiziki_qr_linki: rapor.fiziki_qr_linki || '',
        pdf_qr_boyutu: rapor.pdf_qr_boyutu || 'orta',
        rapor_no: rapor.rapor_no || '',
        uretim_yili: rapor.uretim_yili || '',
        kapasite: rapor.kapasite || '',
        kaldirma_yuksekligi: rapor.kaldirma_yuksekligi || '',
        en_mm: rapor.en_mm || '',
        boy_mm: rapor.boy_mm || '',
        yukseklik_mm: rapor.yukseklik_mm || '',
        halat_capi: rapor.halat_capi || '',
        zincir_bakla_capi: rapor.zincir_bakla_capi || '',
        zincir_bakla_ic_genislik: rapor.zincir_bakla_ic_genislik || '',
        zincir_bakla_ic_uzunluk: rapor.zincir_bakla_ic_uzunluk || '',
        kanca_tipi: rapor.kanca_tipi || '',
        kanca_sapi: rapor.kanca_sapi || '',
        kanca_agiz_acikligi: rapor.kanca_agiz_acikligi || '',
        kanca_capi: rapor.kanca_capi || '',
        kanca_s_kalinligi: rapor.kanca_s_kalinligi || '',
        kanca_et_kalinligi: rapor.kanca_et_kalinligi || '',
        zincir_sapan_uzunlugu: rapor.zincir_sapan_uzunlugu || '',
        zincir_sapan_kapasite: rapor.zincir_sapan_kapasite || '',
        bez_sapan_uzunlugu: rapor.bez_sapan_uzunlugu || '',
        bez_sapan_kapasite: rapor.bez_sapan_kapasite || '',
        bez_sapan_emniyet_faktoru: rapor.bez_sapan_emniyet_faktoru || '',
      });
      
      // Load alt kategoriler if kategori exists
      if (rapor.kategori && kategoriAltKategoriMap[rapor.kategori]) {
        setAltKategoriler(kategoriAltKategoriMap[rapor.kategori]);
      }
    } else if (defaultProjeId && !rapor) {
      // Set default project for new reports from project page
      // Will be filled after projeler are fetched
      setFormData(prev => ({ ...prev, proje_id: defaultProjeId }));
    }
  }, [open, rapor, defaultProjeId]);

  useEffect(() => {
    if (open && !rapor && baslangic) setFormData((prev) => ({ ...prev, ...baslangic }));
  }, [open, rapor, baslangic]);

  // Önceden doldurulan kategorinin ekipman türleri, kategori listesi gelince gösterilir
  useEffect(() => {
    if (formData.kategori && kategoriAltKategoriMap[formData.kategori]) {
      setAltKategoriler(kategoriAltKategoriMap[formData.kategori]);
    }
  }, [formData.kategori, kategoriAltKategoriMap]);

  // Auto-fill project data when defaultProjeId is set and projects are loaded
  useEffect(() => {
    if (defaultProjeId && projeler.length > 0 && !rapor && open) {
      const selectedProje = projeler.find(p => p.id === defaultProjeId);
      if (selectedProje) {
        setFormData(prev => ({ 
          ...prev, 
          proje_id: defaultProjeId,
          firma: selectedProje.firma_adi || prev.firma,
        }));
        
        // Auto-fill city from project location
        if (selectedProje.lokasyon && sehirler.length > 0) {
          const matchingCity = sehirler.find(s => 
            s.isim.toLowerCase().includes(selectedProje.lokasyon.toLowerCase()) ||
            selectedProje.lokasyon.toLowerCase().includes(s.isim.toLowerCase())
          );
          if (matchingCity) {
            setFormData(prev => ({ ...prev, sehir: matchingCity.isim }));
          }
        }
      }
    }
  }, [defaultProjeId, projeler, sehirler, rapor, open]);

  const fetchProjeler = async () => {
    try {
      const { data } = await cachedGet('/api/projeler');
      setProjeler(data);
    } catch (error) {
      // sessiz: cachedGet zaten fallback yapıyor
    }
  };

  // When project is selected, auto-fill city (lokasyon)
  const handleProjeChange = (projeId) => {
    setFormData(prev => ({ ...prev, proje_id: projeId }));
    
    // Find selected project and auto-fill city
    const selectedProje = projeler.find(p => p.id === projeId);
    if (selectedProje && selectedProje.lokasyon) {
      // Try to match project location with city list
      const matchingCity = sehirler.find(s => 
        s.isim.toLowerCase().includes(selectedProje.lokasyon.toLowerCase()) ||
        selectedProje.lokasyon.toLowerCase().includes(s.isim.toLowerCase())
      );
      
      if (matchingCity) {
        setFormData(prev => ({ ...prev, proje_id: projeId, sehir: matchingCity.isim }));
        toast.success(`Şehir otomatik dolduruldu: ${matchingCity.isim}`);
      } else {
        setFormData(prev => ({ ...prev, proje_id: projeId }));
      }
    }
  };

  const fetchSehirler = async () => {
    try {
      const { data } = await cachedGet('/api/sehirler');
      setSehirler(data);
    } catch (error) {
      // sessiz
    }
  };

  const fetchKategoriler = async () => {
    try {
      const { data } = await cachedGet('/api/kategoriler');
      // Get unique kategoriler by isim
      const uniqueKategoriler = [];
      const seenNames = new Set();
      
      data.forEach(kat => {
        if (!seenNames.has(kat.isim)) {
          seenNames.add(kat.isim);
          uniqueKategoriler.push(kat);
        }
      });
      
      setKategoriler(uniqueKategoriler);
      
      // Build category-subcategory map from kategoriler data
      const categoryMap = {};
      data.forEach(kategori => {
        if (kategori.alt_kategoriler && kategori.alt_kategoriler.length > 0) {
          categoryMap[kategori.isim] = kategori.alt_kategoriler;
        }
      });
      setKategoriAltKategoriMap(categoryMap);
    } catch (error) {
      // sessiz
    }
  };

  const fetchKategoriAltKategoriMap = async () => {
    try {
      const { data } = await cachedGet('/api/kategori-alt-kategoriler');
      setKategoriAltKategoriMap(prev => ({ ...prev, ...data }));
    } catch (error) {
      // backward compat; no-op
    }
  };

  const handleFileChange = (e) => {
    const files = Array.from(e.target.files);
    const validFiles = [];
    
    for (const file of files) {
      if (file.size > 4 * 1024 * 1024 * 1024) {
        toast.error(`${file.name}: Dosya boyutu 4GB'dan büyük olamaz`);
        continue;
      }
      
      const allowedTypes = [
        'application/pdf',
        'application/msword',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      ];
      if (!allowedTypes.includes(file.type)) {
        toast.error(`${file.name}: Sadece PDF, DOC ve DOCX formatları desteklenir`);
        continue;
      }
      
      validFiles.push(file);
    }
    
    setSelectedFiles([...selectedFiles, ...validFiles]);
  };

  const handleRemoveFile = (index) => {
    setSelectedFiles(selectedFiles.filter((_, i) => i !== index));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);

    try {
      let raporId = rapor?.id;
      let raporKuyrukta = false; // rapor sunucuya henüz gitmedi → dosyalar da kuyruğa
      const { offlineAwareRequest } = await import('@/services/offlineAwareApi');

      if (rapor) {
        // Update — base_updated_at ekle
        const result = await offlineAwareRequest({
          method: 'PUT',
          url: `/raporlar/${rapor.id}`,
          data: { ...formData, id: rapor.id },
          entity: 'raporlar',
          action: 'update',
          base_updated_at: rapor.updated_at || null,
        });
        raporKuyrukta = !!result.queued;
        if (result.conflict) toast.warning('Rapor başka yerde değiştirilmiş — hangi sürümün geçerli olacağını seçin');
        else if (result.queued) toast.info('Kaydedildi – internet gelince gönderilecek.');
        else toast.success('Rapor güncellendi');
      } else {
        // Create — client-side UUID her zaman
        const { rapor_no: _rn, ...createPayload } = formData;
        const clientId = (typeof crypto !== 'undefined' && crypto.randomUUID)
          ? crypto.randomUUID() : `local-${Date.now()}`;
        const payload = { ...createPayload, id: clientId, rapor_no: `OFFLINE-${clientId.slice(0, 8)}` };
        const result = await offlineAwareRequest({
          method: 'POST', url: '/raporlar', data: payload,
          entity: 'raporlar', action: 'create',
        });
        if (result.queued) {
          raporId = clientId;
          raporKuyrukta = true;
          toast.info('Kaydedildi – internet gelince gönderilecek.');
          if (onCreated) toast.warning('Çevrimdışı kaydedildi: internet gelince ekipmanı iş emrine "Mevcut ekipmanı bağla" ile ekleyin.');
        } else {
          raporId = result.data?.id || clientId;
          toast.success('Rapor oluşturuldu');
          if (onCreated && result.data?.id) await onCreated(result.data);
        }
      }
      
      // Fotoğraf ve belgeler: rapor sunucudaysa hemen yüklenir; rapor kuyruktaysa, cihaz çevrimdışıysa
      // ya da yükleme ağ hatası verirse cihazda saklanır ve rapor gönderildikten sonra yüklenir.
      const tumDosyalar = [...selectedImageFiles, ...selectedFiles];
      if (tumDosyalar.length > 0 && raporId) {
        const bekleyecek = [];
        let yuklenen = 0;
        if (raporKuyrukta || !navigator.onLine) {
          bekleyecek.push(...tumDosyalar);
        } else {
          const token = localStorage.getItem('token');
          for (const dosya of tumDosyalar) {
            const fd = new FormData();
            fd.append('file', dosya);
            try {
              await axios.post(`${API}/upload/${raporId}`, fd, {
                headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'multipart/form-data' },
              });
              yuklenen += 1;
            } catch (yuklemeHatasi) {
              if (!yuklemeHatasi?.response) bekleyecek.push(dosya); // ağ hatası → kuyruğa
              else toast.error(`${dosya.name} yüklenemedi: ${yuklemeHatasi.response?.data?.detail || yuklemeHatasi.response.status}`);
            }
          }
        }
        if (bekleyecek.length > 0) {
          const { enqueueOp, addPendingFile, refreshPendingCount } = await import('@/services/offlineDB');
          const op = await enqueueOp({
            entity: 'rapor_medya', action: 'upload',
            data: { rapor_id: raporId, rapor_no: formData.rapor_no || null, dosya_sayisi: bekleyecek.length },
          });
          for (const dosya of bekleyecek) {
            await addPendingFile({
              op_id: op.op_id, blob: dosya, name: dosya.name, type: dosya.type,
              upload_url: `/upload/${raporId}`, field: 'yuklenenler',
            });
          }
          await refreshPendingCount();
          toast.info(`${bekleyecek.length} dosya cihazda saklandı — internet gelince rapora yüklenecek`);
        }
        if (yuklenen > 0) toast.success(`${yuklenen} dosya yüklendi`);
      }
      
      onSuccess();
      onClose();
      setSelectedFiles([]);
      setSelectedImages([]);
      setSelectedImageFiles([]);
      setIsHeaderLocked(false); // Reset lock state
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Rapor kaydedilemedi');
    } finally {
      setLoading(false);
    }
  };

  const resetOnlyEquipmentFields = () => {
    setFormData(prev => ({
      ...prev, // Keep: proje_id, sehir, firma, kategori, alt_kategori
      ekipman_adi: '',
      lokasyon: '', // User requested this to be cleared (optional per equipment)
      marka_model: '',
      seri_no: '',
      periyot: '',
      gecerlilik_tarihi: '',
      uygunluk: '',
      aciklama: '',
      fiziki_qr_linki: '',
      pdf_qr_boyutu: 'orta',
      uretim_yili: '',
      kapasite: '',
      kaldirma_yuksekligi: '',
      en_mm: '',
      boy_mm: '',
      yukseklik_mm: '',
      halat_capi: '',
      zincir_bakla_capi: '',
      zincir_bakla_ic_genislik: '',
      zincir_bakla_ic_uzunluk: '',
      kanca_tipi: '',
      kanca_sapi: '',
      kanca_agiz_acikligi: '',
      kanca_capi: '',
      kanca_s_kalinligi: '',
      kanca_et_kalinligi: '',
      zincir_sapan_uzunlugu: '',
      zincir_sapan_kapasite: '',
      bez_sapan_uzunlugu: '',
      bez_sapan_kapasite: '',
      bez_sapan_emniyet_faktoru: ''
    }));
    setSelectedImages([]);
    setSelectedImageFiles([]);
    setSelectedFiles([]);
  };

  const handleLockHeader = () => {
    // Validate header fields before locking
    if (!formData.proje_id || !formData.sehir || !formData.firma || !formData.kategori) {
      toast.error('Lütfen üst bilgileri (Proje, Şehir, Firma, Kategori) doldurun');
      return;
    }
    setIsHeaderLocked(true);
    toast.success('Üst bilgiler kilitlendi! Artık ekipman ekleyebilirsiniz.');
    
    // Focus on first equipment field
    setTimeout(() => {
      const ekipmanInput = document.querySelector('input[placeholder*="Ekipman" i]');
      if (ekipmanInput) {
        ekipmanInput.focus();
      }
    }, 100);
  };

  const handleUnlockHeader = () => {
    setIsHeaderLocked(false);
    toast.info('Üst bilgiler kilidi açıldı. Düzenleyebilirsiniz.');
  };

  const handleSaveAndAddNew = async (e) => {
    e.preventDefault();
    setLoading(true);

    try {
      const token = localStorage.getItem('token');
      
      // Create new report
      const response = await axios.post(`${API}/raporlar`, formData, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const raporId = response.data.id;
      if (onCreated && raporId) await onCreated(response.data);
      
      // Upload images if any
      if (selectedImageFiles.length > 0 && raporId) {
        for (const image of selectedImageFiles) {
          const imageFormData = new FormData();
          imageFormData.append('file', image);
          
          try {
            await axios.post(`${API}/upload/${raporId}`, imageFormData, {
              headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': 'multipart/form-data',
              },
            });
          } catch (imageError) {
            toast.error(`${image.name} yüklenemedi`);
          }
        }
      }

      // Upload files if any
      if (selectedFiles.length > 0 && raporId) {
        for (const file of selectedFiles) {
          const fileFormData = new FormData();
          fileFormData.append('file', file);
          
          try {
            await axios.post(`${API}/upload/${raporId}`, fileFormData, {
              headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': 'multipart/form-data',
              },
            });
          } catch (fileError) {
            toast.error(`${file.name} yüklenemedi`);
          }
        }
      }
      
      const totalUploaded = selectedImageFiles.length + selectedFiles.length;
      if (totalUploaded > 0) {
        toast.success(`Rapor kaydedildi! ${totalUploaded} dosya yüklendi. Yeni ekipman ekleyebilirsiniz.`);
      } else {
        toast.success('Rapor kaydedildi! Yeni ekipman ekleyebilirsiniz.');
      }
      
      // DON'T call onSuccess here - it causes modal to close
      // Parent will handle list refresh when modal finally closes
      
      resetOnlyEquipmentFields();
      
      // Scroll to equipment section
      setTimeout(() => {
        const modalContent = document.querySelector('[role="dialog"]');
        if (modalContent) {
          // Scroll to equipment section (not top, but to equipment fields)
          const ekipmanSection = document.querySelector('input[placeholder*="Ekipman" i]');
          if (ekipmanSection) {
            ekipmanSection.scrollIntoView({ behavior: 'smooth', block: 'center' });
            ekipmanSection.focus();
          }
        }
      }, 200);
      
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Rapor kaydedilemedi');
    } finally {
      setLoading(false);
    }
  };

  const handleChange = (field, value) => {
    setFormData({ ...formData, [field]: value });
    
    // When kategori changes, update alt kategoriler
    if (field === 'kategori') {
      const altKats = kategoriAltKategoriMap[value] || [];
      setAltKategoriler(altKats);
      setFormData({ ...formData, kategori: value, alt_kategori: '' });
    }
  };

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto" data-testid="rapor-modal">
        <DialogHeader>
          <DialogTitle>{rapor ? 'Ekipman Düzenle' : 'Yeni Ekipman Ekle'}</DialogTitle>
          <DialogDescription>
            Ekipman muayene raporu bilgilerini girin. * işareti zorunlu alanları belirtir.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-6 py-4">
          {/* Rapor No — sadece düzenleme modunda görünür + düzenlenebilir */}
          {rapor && (
            <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg space-y-2">
              <Label htmlFor="rapor_no" className="text-blue-900 font-medium">
                Ekipman Kodu
              </Label>
              <div className="flex gap-2">
                <Input
                  id="rapor_no"
                  data-testid="rapor-no-input"
                  value={formData.rapor_no}
                  onChange={(e) => handleChange('rapor_no', e.target.value)}
                  className="font-mono bg-white"
                  placeholder="Örn: PK2026-IST001"
                />
              </div>
              <p className="text-xs text-blue-700">
                Rapor numarası sistem tarafından otomatik atanır ancak burada özelleştirebilirsiniz.
                Benzersiz olmalıdır.
              </p>
            </div>
          )}

          {/* ==================== ÜST BİLGİLER (SABİT) ==================== */}
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-blue-700 flex items-center gap-2">
                {isHeaderLocked && <span>🔒</span>}
                Üst Bilgiler (Proje, Firma, Kategori)
              </h3>
              {isHeaderLocked && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleUnlockHeader}
                  className="text-amber-600 border-amber-600 hover:bg-amber-50"
                >
                  🔓 Kilidi Aç
                </Button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 bg-blue-50 p-4 rounded-lg border border-blue-200">
              {/* Proje */}
              <div className="space-y-2">
                <Label htmlFor="proje_id">Proje *</Label>
                <Select 
                  value={formData.proje_id} 
                  onValueChange={handleProjeChange} 
                  required
                  disabled={isHeaderLocked}
                >
                  <SelectTrigger data-testid="proje-select">
                    <SelectValue placeholder="Proje seçin" />
                  </SelectTrigger>
                  <SelectContent>
                    {projeler.map((proje) => (
                      <SelectItem key={proje.id} value={proje.id}>
                        {proje.proje_adi}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Şehir */}
              <div className="space-y-2">
                <Label htmlFor="sehir">Şehir *</Label>
                <Select 
                  value={formData.sehir} 
                  onValueChange={(value) => handleChange('sehir', value)} 
                  required
                  disabled={isHeaderLocked}
                >
                  <SelectTrigger data-testid="sehir-select">
                    <SelectValue placeholder="Şehir seçin" />
                  </SelectTrigger>
                  <SelectContent className="max-h-60">
                    {sehirler.map((sehir) => (
                      <SelectItem key={`${sehir.kod}-${sehir.isim}`} value={sehir.isim}>
                        {sehir.isim}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Firma */}
              <div className="space-y-2">
                <Label htmlFor="firma">Firma Adı *</Label>
                <Input
                  id="firma"
                  value={formData.firma}
                  onChange={(e) => handleChange('firma', e.target.value)}
                  placeholder="Firma adı"
                  required
                  disabled={isHeaderLocked}
                />
              </div>

              {/* Kategori */}
              <div className="space-y-2">
                <Label htmlFor="kategori">Kategori *</Label>
                <Select 
                  value={formData.kategori} 
                  onValueChange={(value) => handleChange('kategori', value)} 
                  required
                  disabled={isHeaderLocked}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Kategori seçin" />
                  </SelectTrigger>
                  <SelectContent>
                    {kategoriler.map((kat) => (
                      <SelectItem key={kat.id} value={kat.isim}>
                        {kat.isim}
                      </SelectItem>
                    ))}
                    {/* Düzenlenen rapor listeden kaldırılmış bir kategoride ise değeri korunur */}
                    {formData.kategori && !kategoriler.some((k) => k.isim === formData.kategori) && (
                      <SelectItem value={formData.kategori}>{formData.kategori} (eski)</SelectItem>
                    )}
                  </SelectContent>
                </Select>
              </div>

              {/* Alt Kategori */}
              {(altKategoriler.length > 0 || formData.alt_kategori) && (
                <div className="space-y-2">
                  <Label htmlFor="alt_kategori">Ekipman Türü</Label>
                  <Select 
                    value={formData.alt_kategori} 
                    onValueChange={(value) => handleChange('alt_kategori', value)}
                    disabled={isHeaderLocked}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Ekipman türü seçin" />
                    </SelectTrigger>
                    <SelectContent>
                      {altKategoriler.map((altKat) => (
                        <SelectItem key={altKat} value={altKat}>
                          {altKat}
                        </SelectItem>
                      ))}
                      {formData.alt_kategori && !altKategoriler.includes(formData.alt_kategori) && (
                        <SelectItem value={formData.alt_kategori}>{formData.alt_kategori} (eski)</SelectItem>
                      )}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>

            {!isHeaderLocked && !rapor && (
              <Button
                type="button"
                onClick={handleLockHeader}
                className="w-full bg-gradient-to-r from-blue-600 to-blue-700 hover:from-blue-700 hover:to-blue-800 text-white font-semibold py-3"
              >
                🔒 Kilitle ve Ekipman Ekle →
              </Button>
            )}
          </div>

          {/* Divider */}
          {isHeaderLocked && (
            <div className="border-t-2 border-dashed border-blue-300 my-6"></div>
          )}

          {/* ==================== EKIPMAN BİLGİLERİ ==================== */}
          {(isHeaderLocked || rapor) && (
            <div className="space-y-4">
              <h3 className="text-lg font-semibold text-gray-800">Ekipman Bilgileri</h3>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Ekipman Adı */}
                <div className="space-y-2">
                  <Label htmlFor="ekipman_adi">Ekipman Adı *</Label>
                  <Input
                        id="ekipman_adi"
                    value={formData.ekipman_adi}
                    onChange={(e) => handleChange('ekipman_adi', e.target.value)}
                    placeholder="Örn: Forklift, Vinç, İskele"
                    required
                    data-testid="ekipman-adi-input"
                  />
                </div>

                {/* Lokasyon */}
                <div className="space-y-2">
                  <Label htmlFor="lokasyon">Lokasyon</Label>
                  <Input
                    id="lokasyon"
                    value={formData.lokasyon}
                    onChange={(e) => handleChange('lokasyon', e.target.value)}
                    placeholder="Örn: Depo, Şantiye, Kat 2"
                    data-testid="lokasyon-input"
                  />
                </div>

                {/* Marka/Model */}
                <div className="space-y-2">
                  <Label htmlFor="marka_model">Marka/Model</Label>
                  <Input
                    id="marka_model"
                    value={formData.marka_model}
                onChange={(e) => handleChange('marka_model', e.target.value)}
                data-testid="marka-model-input"
              />
            </div>

            {/* Seri No */}
            <div className="space-y-2">
              <Label htmlFor="seri_no">Seri No</Label>
              <Input
                id="seri_no"
                value={formData.seri_no}
                onChange={(e) => handleChange('seri_no', e.target.value)}
                data-testid="seri-no-input"
              />
            </div>

            {/* Periyot */}
            <div className="space-y-2">
              <Label htmlFor="periyot">Periyot</Label>
              <Select value={formData.periyot} onValueChange={(value) => handleChange('periyot', value)}>
                <SelectTrigger data-testid="periyot-select">
                  <SelectValue placeholder="Periyot seçin" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="3 Aylık">3 Aylık</SelectItem>
                  <SelectItem value="6 Aylık">6 Aylık</SelectItem>
                  <SelectItem value="12 Aylık">12 Aylık</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* Geçerlilik Tarihi */}
            <div className="space-y-2">
              <Label htmlFor="gecerlilik_tarihi">Geçerlilik Tarihi</Label>
              <Input
                id="gecerlilik_tarihi"
                type="date"
                value={formData.gecerlilik_tarihi}
                onChange={(e) => handleChange('gecerlilik_tarihi', e.target.value)}
                data-testid="gecerlilik-tarihi-input"
              />
            </div>

            {/* Uygunluk */}
            <div className="space-y-2">
              <Label htmlFor="uygunluk">Uygunluk Durumu</Label>
              <Select value={formData.uygunluk} onValueChange={(value) => handleChange('uygunluk', value)}>
                <SelectTrigger data-testid="uygunluk-select">
                  <SelectValue placeholder="Seçin" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Uygun">Uygun</SelectItem>
                  <SelectItem value="Uygun Değil">Uygun Değil</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Teknik Özellikler */}
          <div className="border-t pt-4">
            <div className="mb-3">
              <Label className="text-sm font-semibold text-gray-700">Teknik Özellikler</Label>
              <p className="text-xs text-gray-500 mt-0.5">Ekipmanın üretim ve boyut bilgileri (opsiyonel)</p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
              <div className="space-y-2">
                <Label htmlFor="uretim_yili">Üretim Yılı</Label>
                <Input
                  id="uretim_yili"
                  type="text"
                  inputMode="numeric"
                  value={formData.uretim_yili}
                  onChange={(e) => handleChange('uretim_yili', e.target.value)}
                  placeholder="2020"
                  data-testid="uretim-yili-input"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="kapasite">Kapasite</Label>
                <Input
                  id="kapasite"
                  type="text"
                  value={formData.kapasite}
                  onChange={(e) => handleChange('kapasite', e.target.value)}
                  placeholder="1000 kg, 500 L"
                  data-testid="kapasite-input"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="kaldirma_yuksekligi">Kaldırma Yüksekliği</Label>
                <Input
                  id="kaldirma_yuksekligi"
                  type="text"
                  value={formData.kaldirma_yuksekligi}
                  onChange={(e) => handleChange('kaldirma_yuksekligi', e.target.value)}
                  placeholder="3 m, 5.5 m"
                  data-testid="kaldirma-yuksekligi-input"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="en_mm">En (mm)</Label>
                <Input
                  id="en_mm"
                  type="text"
                  inputMode="numeric"
                  value={formData.en_mm}
                  onChange={(e) => handleChange('en_mm', e.target.value)}
                  placeholder="1200"
                  data-testid="en-mm-input"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="boy_mm">Boy (mm)</Label>
                <Input
                  id="boy_mm"
                  type="text"
                  inputMode="numeric"
                  value={formData.boy_mm}
                  onChange={(e) => handleChange('boy_mm', e.target.value)}
                  placeholder="2000"
                  data-testid="boy-mm-input"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="yukseklik_mm">Yükseklik (mm)</Label>
                <Input
                  id="yukseklik_mm"
                  type="text"
                  inputMode="numeric"
                  value={formData.yukseklik_mm}
                  onChange={(e) => handleChange('yukseklik_mm', e.target.value)}
                  placeholder="2200"
                  data-testid="yukseklik-mm-input"
                />
              </div>
            </div>

            {/* Halat / Zincir / Kanca / Sapan */}
            <div className="mt-4 pt-4 border-t border-dashed border-gray-200">
              <p className="text-xs text-gray-500 mb-3">Halat, zincir, kanca ve sapan bilgileri (opsiyonel — sadece ilgili ekipmanlar için doldurun).</p>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="halat_capi">Halat Çapı (mm)</Label>
                  <Input id="halat_capi" type="text" inputMode="numeric" value={formData.halat_capi} onChange={(e) => handleChange('halat_capi', e.target.value)} placeholder="12" data-testid="halat-capi-input" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="zincir_bakla_capi">Zincir Bakla Çapı (mm)</Label>
                  <Input id="zincir_bakla_capi" type="text" inputMode="numeric" value={formData.zincir_bakla_capi} onChange={(e) => handleChange('zincir_bakla_capi', e.target.value)} placeholder="10" data-testid="zincir-bakla-capi-input" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="zincir_bakla_ic_genislik">Zincir Bakla İç Genişliği (mm)</Label>
                  <Input id="zincir_bakla_ic_genislik" type="text" inputMode="numeric" value={formData.zincir_bakla_ic_genislik} onChange={(e) => handleChange('zincir_bakla_ic_genislik', e.target.value)} placeholder="14" data-testid="zincir-bakla-ic-genislik-input" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="zincir_bakla_ic_uzunluk">Zincir Bakla İç Uzunluğu (mm)</Label>
                  <Input id="zincir_bakla_ic_uzunluk" type="text" inputMode="numeric" value={formData.zincir_bakla_ic_uzunluk} onChange={(e) => handleChange('zincir_bakla_ic_uzunluk', e.target.value)} placeholder="35" data-testid="zincir-bakla-ic-uzunluk-input" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="kanca_tipi">Kanca Tipi</Label>
                  <Input id="kanca_tipi" type="text" value={formData.kanca_tipi} onChange={(e) => handleChange('kanca_tipi', e.target.value)} placeholder="C kanca / S kanca / Emniyet kancası" data-testid="kanca-tipi-input" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="kanca_sapi">Kanca Sapı (mm)</Label>
                  <Input id="kanca_sapi" type="text" inputMode="numeric" value={formData.kanca_sapi} onChange={(e) => handleChange('kanca_sapi', e.target.value)} placeholder="25" data-testid="kanca-sapi-input" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="kanca_agiz_acikligi">Kanca Ağız Açıklığı (mm)</Label>
                  <Input id="kanca_agiz_acikligi" type="text" inputMode="numeric" value={formData.kanca_agiz_acikligi} onChange={(e) => handleChange('kanca_agiz_acikligi', e.target.value)} placeholder="20" data-testid="kanca-agiz-acikligi-input" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="kanca_capi">Kanca Çapı (mm)</Label>
                  <Input id="kanca_capi" type="text" inputMode="numeric" value={formData.kanca_capi} onChange={(e) => handleChange('kanca_capi', e.target.value)} placeholder="18" data-testid="kanca-capi-input" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="kanca_s_kalinligi">Kanca S Kalınlığı (mm)</Label>
                  <Input id="kanca_s_kalinligi" type="text" inputMode="numeric" value={formData.kanca_s_kalinligi} onChange={(e) => handleChange('kanca_s_kalinligi', e.target.value)} placeholder="8" data-testid="kanca-s-kalinligi-input" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="kanca_et_kalinligi">Kanca Et Kalınlığı (mm)</Label>
                  <Input id="kanca_et_kalinligi" type="text" inputMode="numeric" value={formData.kanca_et_kalinligi} onChange={(e) => handleChange('kanca_et_kalinligi', e.target.value)} placeholder="10" data-testid="kanca-et-kalinligi-input" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="zincir_sapan_uzunlugu">Zincir Sapan Uzunluğu (mm)</Label>
                  <Input id="zincir_sapan_uzunlugu" type="text" inputMode="numeric" value={formData.zincir_sapan_uzunlugu} onChange={(e) => handleChange('zincir_sapan_uzunlugu', e.target.value)} placeholder="2000" data-testid="zincir-sapan-uzunlugu-input" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="zincir_sapan_kapasite">Zincir Sapan Kapasite (kg)</Label>
                  <Input id="zincir_sapan_kapasite" type="text" inputMode="numeric" value={formData.zincir_sapan_kapasite} onChange={(e) => handleChange('zincir_sapan_kapasite', e.target.value)} placeholder="2500" data-testid="zincir-sapan-kapasite-input" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="bez_sapan_uzunlugu">Bez Sapan Uzunluğu (mm)</Label>
                  <Input id="bez_sapan_uzunlugu" type="text" inputMode="numeric" value={formData.bez_sapan_uzunlugu} onChange={(e) => handleChange('bez_sapan_uzunlugu', e.target.value)} placeholder="2500" data-testid="bez-sapan-uzunlugu-input" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="bez_sapan_kapasite">Bez Sapan Kapasite (kg)</Label>
                  <Input id="bez_sapan_kapasite" type="text" inputMode="numeric" value={formData.bez_sapan_kapasite} onChange={(e) => handleChange('bez_sapan_kapasite', e.target.value)} placeholder="1000" data-testid="bez-sapan-kapasite-input" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="bez_sapan_emniyet_faktoru">Bez Sapan Emniyet Faktörü</Label>
                  <Input id="bez_sapan_emniyet_faktoru" type="text" value={formData.bez_sapan_emniyet_faktoru} onChange={(e) => handleChange('bez_sapan_emniyet_faktoru', e.target.value)} placeholder="7:1" data-testid="bez-sapan-emniyet-faktoru-input" />
                </div>
              </div>
            </div>
          </div>

          {/* Açıklama */}
          <div className="space-y-2">
            <Label htmlFor="aciklama">Açıklama</Label>
            <Textarea
              id="aciklama"
              value={formData.aciklama}
              onChange={(e) => handleChange('aciklama', e.target.value)}
              rows={3}
              data-testid="aciklama-input"
            />
          </div>

          {/* Fiziki QR / Link */}
          <div className="border-t pt-4 space-y-3">
            <QRScanInput
              value={formData.fiziki_qr_linki}
              onChange={(v) => handleChange('fiziki_qr_linki', v)}
              label="Fiziki Rapor QR Kodu / Linki"
              helperText="Ekipman üzerindeki fiziki karekodu kamera ile okutun, galeriden yükleyin veya manuel yapıştırın. Yalnızca URL kaydedilir."
              testIdPrefix="rapor-fiziki-qr"
            />

            {formData.fiziki_qr_linki && (
              <div
                className="p-3 bg-teal-50 border border-teal-200 rounded-md"
                data-testid="rapor-pdf-qr-boyut-container"
              >
                <Label className="text-teal-800 mb-2 block text-sm font-medium">
                  PDF QR Baskı Boyutu
                </Label>
                <div className="flex flex-wrap gap-3">
                  {[
                    { v: 'kucuk', label: 'Küçük', hint: '2.5 × 2.5 cm — El aletleri' },
                    { v: 'orta', label: 'Orta', hint: '3.5 × 3.5 cm — Standart' },
                    { v: 'buyuk', label: 'Büyük', hint: '5.0 × 5.0 cm — Vinç / iskele' },
                  ].map((opt) => (
                    <label
                      key={opt.v}
                      className={`flex-1 min-w-[140px] cursor-pointer rounded-md border-2 p-2 transition-colors ${
                        formData.pdf_qr_boyutu === opt.v
                          ? 'border-teal-600 bg-white shadow-sm'
                          : 'border-teal-200 bg-white/60 hover:border-teal-400'
                      }`}
                      data-testid={`rapor-pdf-qr-boyut-${opt.v}`}
                    >
                      <div className="flex items-center gap-2">
                        <input
                          type="radio"
                          name="pdf_qr_boyutu"
                          value={opt.v}
                          checked={formData.pdf_qr_boyutu === opt.v}
                          onChange={() => handleChange('pdf_qr_boyutu', opt.v)}
                          className="accent-teal-600"
                        />
                        <span className="font-semibold text-sm text-gray-800">
                          {opt.label}
                        </span>
                      </div>
                      <p className="text-[11px] text-gray-500 mt-1 ml-6">{opt.hint}</p>
                    </label>
                  ))}
                </div>
              </div>
            )}
          </div>
            </div>
          )}

          {/* Medya Dosyaları - Only when header is locked */}
          {!rapor && isHeaderLocked && (
            <div className="space-y-6 border-t pt-4">
              {/* Görseller - Drag & Drop + Paste */}
              <div className="space-y-3">
                <Label className="text-base font-semibold">Rapor Görselleri</Label>
                <DragDropImageUpload
                  images={selectedImages}
                  onChange={setSelectedImages}
                  onFilesChange={(newFiles) => {
                    setSelectedImageFiles([...selectedImageFiles, ...newFiles]);
                  }}
                  maxImages={5}
                  label="Görseller"
                />
              </div>

              {/* Diğer Dosyalar (PDF vb) */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <Label className="text-base font-semibold">Diğer Dosyalar (PDF vb)</Label>
                  <div>
                    <input
                      type="file"
                      id="rapor-file-upload"
                      className="hidden"
                      onChange={handleFileChange}
                      accept=".pdf,.doc,.docx"
                      multiple
                      data-testid="rapor-file-input"
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => document.getElementById('rapor-file-upload').click()}
                      data-testid="add-file-button"
                    >
                      <Upload className="h-4 w-4 mr-2" />
                      Dosya Ekle
                    </Button>
                  </div>
                </div>

                {selectedFiles.length > 0 && (
                  <div className="space-y-2">
                    {selectedFiles.map((file, index) => (
                      <div
                        key={index}
                        className="flex items-center justify-between p-3 bg-gray-50 rounded-lg border border-gray-200"
                        data-testid={`selected-file-${index}`}
                      >
                        <div className="flex items-center gap-3 flex-1">
                          <FileText className="h-5 w-5 text-blue-600" />
                          <div className="flex-1">
                            <p className="font-medium text-gray-800 text-sm">{file.name}</p>
                            <p className="text-xs text-gray-500">
                              {(file.size / 1024 / 1024).toFixed(2)} MB
                            </p>
                          </div>
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => handleRemoveFile(index)}
                          className="text-red-600 hover:text-red-700 hover:bg-red-50"
                          data-testid={`remove-file-${index}`}
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={onClose} data-testid="cancel-button">
              İptal
            </Button>
            
            {!rapor && isHeaderLocked && (
              <Button 
                type="button" 
                variant="secondary"
                onClick={handleSaveAndAddNew}
                disabled={loading}
                className="bg-blue-600 text-white hover:bg-blue-700"
                data-testid="save-and-add-new-button"
              >
                {loading ? 'Kaydediliyor...' : '💾 Kaydet ve Devam Et'}
              </Button>
            )}
            
            {(rapor || isHeaderLocked) && (
              <Button type="submit" disabled={loading} data-testid="submit-button">
                {loading ? 'Kaydediliyor...' : rapor ? 'Güncelle' : 'Ekipman Ekle'}
              </Button>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export default RaporModal;