import React, { useState, useEffect, useRef } from 'react';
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
import {
  Alan, Bolum, KONTROL_TURLERI, KRITER_SONUCLARI, KUSUR_DERECELERI, ListeEditor, ORNEK_KRITERLER,
  bosSatirlariAt, ekipmanaOzguBos, formBos, formdanYukle, kontrolSuresiHatasi, kriterleriAyarla, kusurNedeniHatasi, UYGUN_DEGIL,
} from './rapor/MuayeneFormu';

// 2.2 Tespit edilen: halat / zincir / kanca / sapan alanları [alan, etiket, örnek, sayısal]
const TESPIT_HALAT = [
  ['halat_capi', 'Halat Çapı (mm)', '12', true], ['zincir_bakla_capi', 'Zincir Bakla Çapı (mm)', '10', true],
  ['zincir_bakla_ic_genislik', 'Zincir Bakla İç Genişliği (mm)', '14', true], ['zincir_bakla_ic_uzunluk', 'Zincir Bakla İç Uzunluğu (mm)', '35', true],
  ['kanca_tipi', 'Kanca Tipi', 'C kanca / S kanca / Emniyet kancası', false], ['kanca_sapi', 'Kanca Sapı (mm)', '25', true],
  ['kanca_agiz_acikligi', 'Kanca Ağız Açıklığı (mm)', '20', true], ['kanca_capi', 'Kanca Çapı (mm)', '18', true],
  ['kanca_s_kalinligi', 'Kanca S Kalınlığı (mm)', '8', true], ['kanca_et_kalinligi', 'Kanca Et Kalınlığı (mm)', '10', true],
  ['zincir_sapan_uzunlugu', 'Zincir Sapan Uzunluğu (mm)', '2000', true], ['zincir_sapan_kapasite', 'Zincir Sapan Kapasite (kg)', '2500', true],
  ['bez_sapan_uzunlugu', 'Bez Sapan Uzunluğu (mm)', '2500', true], ['bez_sapan_kapasite', 'Bez Sapan Kapasite (kg)', '1000', true],
  ['bez_sapan_emniyet_faktoru', 'Bez Sapan Emniyet Faktörü', '7:1', false],
];

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const API = `${BACKEND_URL}/api`;

// baslangic: yeni kayıtta önceden doldurulacak alanlar (ör. periyodik kontrol iş emrinden kategori/tür/şehir)
// onCreated(rapor): sunucuda oluşan her yeni kayıt için çağrılır (iş emrine bağlamak için)
const gecerliAletler = (d) => (d?.aletler || []).filter((a) => !a.suresi_dolmus).map((a) => ({
  alet: a.alet || '', marka_seri: a.marka_seri || '', kalibrasyon_tarihi: a.kalibrasyon_tarihi || '', gecerlilik_tarihi: a.gecerlilik_tarihi || '',
}));
const olcumListesiBos = (l) => !(l || []).some((x) => Object.values(x || {}).some((v) => String(v || '').trim()));

const RaporModal = ({ open, onClose, rapor, onSuccess, defaultProjeId, defaultProjeName, baslangic, onCreated }) => {
  const [loading, setLoading] = useState(false);
  const [projeler, setProjeler] = useState([]);
  // Projenin firmasının (Yönetim › Periyodik Kontrol Firmaları) ölçü aletleri: {firma, aletler}
  const [firmaAletleri, setFirmaAletleri] = useState(null);
  // Kategori / ekipman türüne göre muayene kriteri şablonu (Yönetim › Muayene Kriter Şablonları)
  const [kriterSablonu, setKriterSablonu] = useState(null);
  const otoKriterler = useRef('');   // en son şablondan doldurulan liste (elle değiştirilmediyse yenisiyle değişir)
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
    ...formBos(),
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
        ...formdanYukle(rapor),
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

  // 9. bölüm: yeni muayenede yetkili kişi giriş yapan kullanıcıdır. Bilgiler kullanıcının periyodik kontrol
  // yetkilisi bilgilerinden (Kullanıcılar › rol "Periyodik Kontrol … Yetkilisi") gelir: branş → unvan,
  // oda sicil → belge no, diploma no, bakanlık kayıt no. Güncel olması için /auth/me'den okunur
  // (çevrimdışıysa localStorage'daki kullanıcı). Yetkili bilgisi olmayan kullanıcı periyodik kontrol
  // yetkilisi değildir: alanlar boş kalır (sunucu da aynı kuralı uygular).
  const [yetkiliDegil, setYetkiliDegil] = useState(false);
  useEffect(() => {
    if (!open || rapor) return undefined;
    let iptal = false;
    const uygula = (u) => {
      if (iptal || !u) return;
      const ad = [u.ad, u.soyad].filter(Boolean).join(' ') || u.username || '';
      const yb = u.yetkili_bilgileri || null;
      setYetkiliDegil(!yb);
      setFormData((prev) => ({
        ...prev,
        yetkili_adi: yb ? ad : '',
        yetkili_unvan: yb?.brans || '',
        yetkili_belge_no: yb?.oda_sicil_no || '',
        yetkili_diploma_no: yb?.diploma_no || '',
        yetkili_bakanlik_kayit_no: yb?.bakanlik_kayit_no || '',
      }));
    };
    let yerel = null;
    try { yerel = JSON.parse(localStorage.getItem('user') || 'null'); } catch { yerel = null; }
    uygula(yerel);
    axios.get(`${API}/auth/me`, { headers: { Authorization: `Bearer ${localStorage.getItem('token')}` } })
      .then(({ data }) => uygula(data))
      .catch(() => {});
    return () => { iptal = true; };
  }, [open, rapor]);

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

  // Ölçü aletleri projenin firmasından: proje değişince alınır; yeni ekipmanda bölüm boşsa
  // kalibrasyonu geçerli aletlerle otomatik doldurulur (elle düzenlenebilir).
  useEffect(() => {
    if (!open || !formData.proje_id) { setFirmaAletleri(null); return undefined; }
    let iptal = false;
    cachedGet('/api/pk-firmalari/olcu-aletleri', { params: { proje_id: formData.proje_id } })
      .then(({ data }) => {
        if (iptal) return;
        setFirmaAletleri(data);
        const gecerli = gecerliAletler(data);
        if (!rapor && gecerli.length) {
          setFormData((prev) => (olcumListesiBos(prev.olcum_aletleri) ? { ...prev, olcum_aletleri: gecerli } : prev));
        }
      })
      .catch(() => { if (!iptal) setFirmaAletleri(null); });
    return () => { iptal = true; };
  }, [open, formData.proje_id, rapor]);

  // Kategori / ekipman türü değişince şablon alınır; yeni ekipmanda kriterler boşsa ya da hâlâ önceki
  // şablonun aynısıysa (elle değiştirilmemişse) şablonla doldurulur.
  useEffect(() => {
    if (!open || !formData.kategori) { setKriterSablonu(null); return undefined; }
    let iptal = false;
    cachedGet('/api/muayene-kriter-sablonlari/bul', { params: { kategori: formData.kategori, alt_kategori: formData.alt_kategori || undefined } })
      .then(({ data }) => {
        if (iptal) return;
        const sb = data?.sablon || null;
        setKriterSablonu(sb);
        if (rapor || !sb) return;
        setFormData((prev) => {
          const simdiki = JSON.stringify((prev.muayene_kriterleri || []).map((k) => k.kriter || ''));
          const bos = !(prev.muayene_kriterleri || []).some((k) => (k.kriter || '').trim() || k.sonuc);
          if (!bos && simdiki !== otoKriterler.current) return prev;
          otoKriterler.current = JSON.stringify(sb.kriterler);
          return kriterleriAyarla(prev, sb.kriterler.map((kriter) => ({ kriter, sonuc: '', kusur_nedeni: '' })));
        });
      })
      .catch(() => { if (!iptal) setKriterSablonu(null); });
    return () => { iptal = true; };
  }, [open, formData.kategori, formData.alt_kategori, rapor]);

  const sablondanKriterDoldur = () => {
    otoKriterler.current = JSON.stringify(kriterSablonu.kriterler);
    setFormData((prev) => kriterleriAyarla(prev, kriterSablonu.kriterler.map((kriter) => ({ kriter, sonuc: '', kusur_nedeni: '' }))));
    toast.success(`${kriterSablonu.kriterler.length} kriter şablondan alındı`);
  };

  const firmaAletleriniDoldur = () => {
    const gecerli = gecerliAletler(firmaAletleri);
    setFormData((prev) => ({ ...prev, olcum_aletleri: gecerli }));
    toast.success(`${gecerli.length} ölçü aleti ${firmaAletleri.firma} kayıtlarından alındı`);
  };

  const fetchProjeler = async () => {
    try {
      const { data } = await cachedGet('/api/projeler');
      setProjeler(data);
    } catch (error) {
      // sessiz: cachedGet zaten fallback yapıyor
    }
  };

  // Proje seçilince firma (projenin firması) ve şehir (lokasyon) otomatik dolar
  const handleProjeChange = (projeId) => {
    const selectedProje = projeler.find(p => p.id === projeId);
    setFormData(prev => ({ ...prev, proje_id: projeId, ...(selectedProje?.firma_adi ? { firma: selectedProje.firma_adi } : {}) }));
    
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

  const projeFirmasi = projeler.find(p => p.id === formData.proje_id)?.firma_adi || '';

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
    if (kontrolSuresiHatasi(formData)) { toast.error(kontrolSuresiHatasi(formData)); return; }
    if (kusurNedeniHatasi(formData)) { toast.error(kusurNedeniHatasi(formData)); return; }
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
          data: { ...bosSatirlariAt(formData), id: rapor.id },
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
        const { rapor_no: _rn, ...createPayload } = bosSatirlariAt(formData);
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
      bez_sapan_emniyet_faktoru: '',
      ...ekipmanaOzguBos(),
      // kriter listesi sonraki ekipmana kalır, sonuçlar ve kusur nedenleri ekipmana özgüdür
      muayene_kriterleri: (prev.muayene_kriterleri || []).map((k) => ({ ...k, sonuc: '', kusur_nedeni: '' })),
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
    if (kontrolSuresiHatasi(formData)) { toast.error(kontrolSuresiHatasi(formData)); return; }
    if (kusurNedeniHatasi(formData)) { toast.error(kusurNedeniHatasi(formData)); return; }
    setLoading(true);

    try {
      const token = localStorage.getItem('token');
      
      // Create new report
      const response = await axios.post(`${API}/raporlar`, bosSatirlariAt(formData), {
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
                1. Genel Bilgiler (Proje, Firma, Kategori)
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

              {/* Firma: projenin firması varsa ondan gelir ve değiştirilemez */}
              <div className="space-y-2">
                <Label htmlFor="firma">Firma Adı *</Label>
                <Input
                  id="firma"
                  value={formData.firma}
                  onChange={(e) => handleChange('firma', e.target.value)}
                  placeholder={formData.proje_id ? 'Firma adı' : 'Önce proje seçin'}
                  required
                  disabled={isHeaderLocked}
                  readOnly={!!projeFirmasi}
                  className={projeFirmasi ? 'bg-slate-50' : undefined}
                  data-testid="firma-input"
                />
                {projeFirmasi && !isHeaderLocked && <p className="text-xs text-gray-500">Seçilen projenin firması.</p>}
              </div>

              {/* Periyodik kontrol firması: Müşteri Portalı'nda bu müşteriye atanmış firma */}
              {formData.proje_id && firmaAletleri && (
                <div className={`rounded-md border px-3 py-2 text-sm md:col-span-2 ${firmaAletleri.firma ? 'border-blue-300 bg-white text-blue-900' : 'border-amber-200 bg-amber-50 text-amber-900'}`}
                  data-testid="pk-firma-bilgi">
                  {firmaAletleri.firma ? (
                    <>
                      <span className="text-xs text-blue-700">Periyodik kontrol firması</span>
                      <div className="font-semibold">{firmaAletleri.firma}</div>
                      {firmaAletleri.kaynak === 'yetkili' && (
                        <div className="text-xs text-blue-700">Bağlı olduğunuz periyodik kontrol firması.</div>
                      )}
                      {firmaAletleri.kaynak === 'proje' && (
                        <div className="text-xs text-blue-700">Projenin firması bu periyodik kontrol firması.</div>
                      )}
                      {firmaAletleri.kaynak === 'kullanici' && (
                        <div className="text-xs text-blue-700">Müşteri Portalı'nda bu müşteriye atanmamış; sizin firmanız kullanıldı.</div>
                      )}
                    </>
                  ) : (
                    <span>Bu müşteriye periyodik kontrol firması atanmamış (Yönetim Paneli › Müşteri Portalı › Firma bilgileri).</span>
                  )}
                </div>
              )}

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

          {/* ==================== MUAYENE FORMU: 9 ANA BAŞLIK ==================== */}
          {(isHeaderLocked || rapor) && (
            <div className="space-y-4" data-testid="muayene-formu">
              <Bolum no="" testId="bolum-1-muayene" baslik="Kontrol ve Rapor Bilgileri" aciklama="1. Genel Bilgiler (devam)">
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <Alan alan="lokasyon" etiket="Lokasyon" formData={formData} onChange={handleChange} placeholder="Örn: Depo, Şantiye, Kat 2" />
                  <div className="space-y-2">
                    <Label htmlFor="kontrol_turu">Kontrol Türü</Label>
                    <Select value={formData.kontrol_turu} onValueChange={(v) => handleChange('kontrol_turu', v)}>
                      <SelectTrigger id="kontrol_turu" data-testid="kontrol-turu-select"><SelectValue placeholder="Seçin" /></SelectTrigger>
                      <SelectContent>
                        {KONTROL_TURLERI.map((k) => <SelectItem key={k} value={k}>{k}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <Alan alan="sonraki_kontrol_tarihi" etiket="Bir Sonraki Periyodik Kontrol Tarihi" tip="date" formData={formData} onChange={handleChange} />
                  <Alan alan="kontrol_baslangic" etiket="Periyodik Kontrol Başlangıç Tarihi ve Saati" tip="datetime-local" formData={formData} onChange={handleChange} />
                  <div className="space-y-1">
                    <Alan alan="kontrol_bitis" etiket="Periyodik Kontrol Bitiş Tarihi ve Saati" tip="datetime-local" formData={formData} onChange={handleChange} />
                    {kontrolSuresiHatasi(formData) && <p className="text-xs text-red-600" role="alert" data-testid="kontrol-suresi-hata">{kontrolSuresiHatasi(formData)}</p>}
                  </div>
                  <div className="space-y-2">
                    <Label>Rapor Tarihi</Label>
                    <div className="flex h-10 items-center rounded-md border bg-gray-50 px-3 text-sm text-gray-700" data-testid="rapor-tarihi-gosterge">
                      {rapor?.rapor_tarihi ? new Date(`${rapor.rapor_tarihi}T00:00:00`).toLocaleDateString('tr-TR') : 'Rapor imzalandığında otomatik yazılır'}
                    </div>
                  </div>
                  <div className="space-y-2">
                    <Label>Rapor No</Label>
                    <div className="flex h-10 items-center rounded-md border bg-gray-50 px-3 font-mono text-sm text-gray-700" data-testid="rapor-no-gosterge">
                      {rapor?.rapor_no || 'Kayıtta sistem tarafından otomatik atanır'}
                    </div>
                  </div>
                </div>
              </Bolum>

              <Bolum no="1.1" baslik="Periyodik Kontrol Metodu" aciklama="Periyodik kontrol iş emrinden otomatik gelir; iş emri dışındaki kayıtlarda buradan girilebilir.">
                <Alan alan="kontrol_standardi" etiket="Uygulanan Standart / Mevzuat" formData={formData} onChange={handleChange} placeholder="Örn: TS EN 12999, İSG Yönetmeliği" />
                <div className="space-y-2">
                  <Label htmlFor="kontrol_metodu">Metot Açıklaması</Label>
                  <Textarea id="kontrol_metodu" rows={2} maxLength={4000} value={formData.kontrol_metodu} onChange={(e) => handleChange('kontrol_metodu', e.target.value)}
                    placeholder="Örn: Gözle muayene, fonksiyon testi ve yük testi" data-testid="kontrol-metodu-input" />
                </div>
              </Bolum>

              <Bolum no="2." baslik="Ekipman Bilgileri" aciklama={[formData.kategori, formData.alt_kategori].filter(Boolean).join(' › ') || undefined}>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <Alan alan="ekipman_adi" etiket="Ekipman Adı" required formData={formData} onChange={handleChange} placeholder="Örn: Forklift, Vinç, İskele" />
                  <div className="space-y-2">
                    <Label htmlFor="periyot">Periyot</Label>
                    <Select value={formData.periyot} onValueChange={(value) => handleChange('periyot', value)}>
                      <SelectTrigger id="periyot" data-testid="periyot-select"><SelectValue placeholder="Periyot seçin" /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="3 Aylık">3 Aylık</SelectItem>
                        <SelectItem value="6 Aylık">6 Aylık</SelectItem>
                        <SelectItem value="12 Aylık">12 Aylık</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </Bolum>

              <Bolum no="2.1" baslik="Ekipman Etiket Bilgileri">
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                  <Alan alan="marka_model" etiket="Marka/Model" formData={formData} onChange={handleChange} />
                  <Alan alan="seri_no" etiket="Seri No" formData={formData} onChange={handleChange} />
                  <Alan alan="uretici" etiket="Üretici" formData={formData} onChange={handleChange} />
                  <Alan alan="uretim_yili" etiket="Üretim Yılı" inputMode="numeric" formData={formData} onChange={handleChange} placeholder="2020" />
                  <Alan alan="kapasite" etiket="Kapasite" formData={formData} onChange={handleChange} placeholder="1000 kg, 500 L" />
                </div>
              </Bolum>

              <Bolum no="2.2" baslik="Tespit Edilen Bilgiler" aciklama="Muayenede ölçülen boyutlar; halat, zincir, kanca ve sapan bilgileri yalnız ilgili ekipmanlar için.">
                <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3">
                  <Alan alan="kaldirma_yuksekligi" etiket="Kaldırma Yüksekliği" formData={formData} onChange={handleChange} placeholder="3 m, 5.5 m" />
                  <Alan alan="en_mm" etiket="En (mm)" inputMode="numeric" formData={formData} onChange={handleChange} placeholder="1200" />
                  <Alan alan="boy_mm" etiket="Boy (mm)" inputMode="numeric" formData={formData} onChange={handleChange} placeholder="2000" />
                  <Alan alan="yukseklik_mm" etiket="Yükseklik (mm)" inputMode="numeric" formData={formData} onChange={handleChange} placeholder="2200" />
                </div>
                <details className="rounded-md border border-dashed border-gray-300 p-3" open={TESPIT_HALAT.some(([a]) => formData[a])}>
                  <summary className="cursor-pointer text-sm font-medium text-gray-700">Halat / zincir / kanca / sapan</summary>
                  <div className="mt-3 grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3">
                    {TESPIT_HALAT.map(([a, etiket, ph, sayisal]) => (
                      <Alan key={a} alan={a} etiket={etiket} placeholder={ph} inputMode={sayisal ? 'numeric' : undefined} formData={formData} onChange={handleChange} />
                    ))}
                  </div>
                </details>
              </Bolum>

              <Bolum no="3." baslik="Test Değerleri">
                <ListeEditor alan="test_degerleri" deger={formData.test_degerleri} onChange={(v) => handleChange('test_degerleri', v)} ekleEtiketi="Test ekle"
                  sutunlar={[{ alan: 'ad', etiket: 'Test', genis: true }, { alan: 'deger', etiket: 'Değer' }, { alan: 'birim', etiket: 'Birim' },
                    { alan: 'sonuc', etiket: 'Sonuç', tip: 'secim', secenekler: KRITER_SONUCLARI }]} />
              </Bolum>

              <Bolum no="4." baslik="Ölçüm Aletleri Bilgileri">
                <ListeEditor alan="olcum_aletleri" deger={formData.olcum_aletleri} onChange={(v) => handleChange('olcum_aletleri', v)} ekleEtiketi="Ölçüm aleti ekle"
                  sutunlar={[{ alan: 'alet', etiket: 'Ölçüm aleti', genis: true }, { alan: 'marka_seri', etiket: 'Marka / seri no' },
                    { alan: 'kalibrasyon_tarihi', etiket: 'Kalibrasyon tarihi', tip: 'tarih' }, { alan: 'gecerlilik_tarihi', etiket: 'Kalibrasyon geçerliliği', tip: 'tarih' }]} />
                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-gray-600" data-testid="olcum-kaynak">
                  {firmaAletleri?.firma ? (
                    <>
                      <span>Kaynak: <b>{firmaAletleri.firma}</b> ölçü aletleri ({firmaAletleri.aletler.length})</span>
                      {firmaAletleri.aletler.some((a) => a.suresi_dolmus) && (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-800">
                          {firmaAletleri.aletler.filter((a) => a.suresi_dolmus).length} aletin kalibrasyonu dolmuş, eklenmedi
                        </span>
                      )}
                      {gecerliAletler(firmaAletleri).length > 0 && (
                        <Button type="button" variant="ghost" size="sm" className="h-8 text-blue-700" onClick={firmaAletleriniDoldur} data-testid="olcum-firmadan-doldur">
                          Firmanın ölçü aletlerinden yeniden doldur
                        </Button>
                      )}
                    </>
                  ) : formData.proje_id && firmaAletleri ? (
                    <span>Bu projenin firması için kayıtlı ölçü aleti yok (Yönetim › Periyodik Kontrol Firmaları).</span>
                  ) : null}
                </div>
              </Bolum>

              <Bolum no="5." baslik="Muayene Kriterleri ve Testler">
                <ListeEditor alan="muayene_kriterleri" deger={formData.muayene_kriterleri} onChange={(v) => setFormData((prev) => kriterleriAyarla(prev, v))} ekleEtiketi="Kriter ekle"
                  sutunlar={[{ alan: 'kriter', etiket: 'Kriter', genis: true }, { alan: 'sonuc', etiket: 'Sonuç', tip: 'secim', secenekler: KRITER_SONUCLARI }]}
                  altSatir={(s, i, degistir) => s.sonuc === UYGUN_DEGIL && (
                    <label className="block">
                      <span className="text-xs font-medium text-red-700">Kusur nedeni *</span>
                      <Textarea rows={2} maxLength={1000} required value={s.kusur_nedeni || ''} onChange={(e) => degistir('kusur_nedeni', e.target.value)}
                        placeholder="Uygunsuzluğun nedenini açıklayın (Kusur Açıklamaları'na aktarılır)"
                        className={`mt-1 bg-white text-sm ${(s.kusur_nedeni || '').trim() ? '' : 'border-red-400 focus-visible:ring-red-400'}`}
                        data-testid={`kusur-nedeni-${i}`} aria-label={`${i + 1}. kriterin kusur nedeni`} />
                    </label>
                  )} />
                {kriterSablonu ? (
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-gray-600" data-testid="kriter-sablon-kaynak">
                    <span>Şablon: <b>{kriterSablonu.kategori} › {kriterSablonu.alt_kategori || 'Genel'}</b> ({kriterSablonu.kriterler.length} kriter)</span>
                    <Button type="button" variant="ghost" size="sm" className="h-8 text-blue-700" onClick={sablondanKriterDoldur} data-testid="kriter-sablondan-doldur">
                      Şablondan yeniden doldur
                    </Button>
                  </div>
                ) : (formData.muayene_kriterleri || []).length === 0 && (
                  <Button type="button" variant="ghost" size="sm" className="text-blue-700" data-testid="ornek-kriterler"
                    onClick={() => handleChange('muayene_kriterleri', ORNEK_KRITERLER.map((kriter) => ({ kriter, sonuc: '' })))}>
                    Örnek kriter listesini ekle (düzenlenebilir)
                  </Button>
                )}
              </Bolum>

              <Bolum no="6." baslik="Kusur Açıklamaları" aciklama={'"Uygun Değil" işaretlenen muayene kriterleri kusur nedeniyle birlikte buraya otomatik eklenir; derece ve öneriyi siz girin.'}>
                <ListeEditor alan="kusurlar" deger={formData.kusurlar} onChange={(v) => handleChange('kusurlar', v)} ekleEtiketi="Kusur ekle" bosMetin="Kusur yok."
                  kilitli={(s, alan) => !!s.kriter && alan === 'aciklama'} silinemez={(s) => !!s.kriter}
                  sutunlar={[{ alan: 'aciklama', etiket: 'Kusur', genis: true, uzun: true }, { alan: 'derece', etiket: 'Derece', tip: 'secim', secenekler: KUSUR_DERECELERI },
                    { alan: 'oneri', etiket: 'Öneri', genis: true, uzun: true }]} />
              </Bolum>

              <Bolum no="7." baslik="Notlar">
                <Textarea id="aciklama" value={formData.aciklama} onChange={(e) => handleChange('aciklama', e.target.value)} rows={3} data-testid="aciklama-input" aria-label="Notlar" />
              </Bolum>

              <Bolum no="8." baslik="Sonuç ve Kanaat">
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="uygunluk">Uygunluk Durumu</Label>
                    <Select value={formData.uygunluk} onValueChange={(value) => handleChange('uygunluk', value)}>
                      <SelectTrigger id="uygunluk" data-testid="uygunluk-select"><SelectValue placeholder="Seçin" /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Uygun">Uygun</SelectItem>
                        <SelectItem value="Uygun Değil">Uygun Değil</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <Alan alan="gecerlilik_tarihi" etiket="Geçerlilik Tarihi" tip="date" formData={formData} onChange={handleChange} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="kanaat">Kanaat</Label>
                  <Textarea id="kanaat" rows={2} maxLength={4000} value={formData.kanaat} onChange={(e) => handleChange('kanaat', e.target.value)}
                    placeholder="Örn: Ekipman kullanıma uygundur." data-testid="kanaat-input" />
                </div>
              </Bolum>

              <Bolum no="9." baslik="Periyodik Kontrolleri Yapmaya Yetkili Kişi Bilgileri ve Onay">
                {/* Değiştirilemez: yeni muayenede giriş yapan yetkilinin hesabındaki bilgiler, kayıtlı raporda raporun bilgileri */}
                <dl className="grid grid-cols-1 gap-x-4 gap-y-3 rounded-md border border-gray-200 bg-gray-50 p-3 sm:grid-cols-2 md:grid-cols-3" data-testid="yetkili-bilgileri-sabit">
                  {[
                    ['Adı Soyadı', 'yetkili_adi'], ['Unvan / Meslek (Branş)', 'yetkili_unvan'], ['Oda Sicil No', 'yetkili_belge_no'],
                    ['Diploma No', 'yetkili_diploma_no'], ['Bakanlık Kayıt No', 'yetkili_bakanlik_kayit_no'],
                  ].map(([etiket, alan]) => (
                    <div key={alan} className="min-w-0">
                      <dt className="text-xs font-medium text-gray-500">{etiket}</dt>
                      <dd className="text-sm font-semibold text-gray-900 [overflow-wrap:anywhere]" data-testid={`sabit-${alan}`}>
                        {formData[alan] || <span className="font-normal text-gray-400">—</span>}
                      </dd>
                    </div>
                  ))}
                </dl>
                {!rapor && yetkiliDegil && (
                  <p className="rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900" data-testid="yetkili-degil-uyari">
                    Hesabınız bir periyodik kontrol yetkilisi değil; bu bölüm boş kalır. Muayeneyi, periyodik kontrol firmasının yetkilisi kendi hesabıyla girmelidir.
                  </p>
                )}
                {!rapor && !yetkiliDegil && (
                  <p className="text-xs text-gray-500">
                    Hesabınızdaki periyodik kontrol yetkilisi bilgilerinden otomatik yazılır ve formda değiştirilemez.
                    {!(formData.yetkili_belge_no && formData.yetkili_diploma_no && formData.yetkili_bakanlik_kayit_no) && ' Eksik bilgileri Profil › Yetkili bilgileri sayfasından girin.'}
                  </p>
                )}
                <p className="rounded-md bg-gray-50 p-2 text-xs text-gray-600" data-testid="onay-bilgisi">
                  {rapor?.periyodik_onay?.onaylayan_adi
                    ? `Onaylayan: ${rapor.periyodik_onay.onaylayan_adi} · ${new Date(rapor.periyodik_onay.onay_tarihi).toLocaleDateString('tr-TR')} · E-imza: entegrasyon bekleniyor`
                    : 'Onay, Periyodik Kontrol Raporu Oluştur akışındaki onay aşamasında eklenir; e-imza entegrasyonu yakında.'}
                </p>
              </Bolum>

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