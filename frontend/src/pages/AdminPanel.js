import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import * as XLSX from 'xlsx';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import Layout from '@/components/Layout';
import FirmaSelect from '@/components/admin/FirmaSelect';
import KullaniciIslemDialog from '@/components/admin/KullaniciIslemDialog';
import RolYonetimi from '@/components/admin/RolYonetimi';
import MusteriPortali from '@/components/admin/MusteriPortali';
import PeriyodikKontrolFirmalari from '@/components/admin/PeriyodikKontrolFirmalari';
import KvkkOnaylariDialog from '@/components/yasal/KvkkOnaylariDialog';
import api from '@/utils/api';
import { toast } from 'sonner';
import { downloadExcel, downloadWithSaveDialog } from '@/utils/fileDownload';
import { Plus, Trash2, Users, FolderTree, Shield, AlertCircle, FolderKanban, X, Eye, EyeOff, Gauge, ChevronRight, ArrowLeft, Building2, FileText, Save, Download, Upload, FileSpreadsheet, Loader2, Send, Check, Archive, HardDrive, FolderArchive, Database, FileJson, Image, Clock, Ban, Scale, Inbox, UserCog, ClipboardCheck } from 'lucide-react';
import { Progress } from '@/components/ui/progress';
import YetkiliBilgiAlanlari, { yetkiliDoluMu, yetkiliHatasi, yetkiliYukle } from '@/components/YetkiliBilgiAlanlari';

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const API = `${BACKEND_URL}/api`;

const AdminPanel = () => {
  const navigate = useNavigate();
  const [user, setUser] = useState(null);
  const [users, setUsers] = useState([]);
  const [kategoriler, setKategoriler] = useState([]);
  const [projeler, setProjeler] = useState([]);
  const [iskeleBilesenAdlari, setIskeleBilesenAdlari] = useState([]);
  const [kalibrasyonCihazlari, setKalibrasyonCihazlari] = useState([]);
  const [portalFirmaEkle, setPortalFirmaEkle] = useState(false);
  const [activeSection, setActiveSection] = useState(null); // null = show cards, 'users' | 'kategoriler' | 'projeler' | 'bilesen-adlari' | 'kalibrasyon' | 'arsiv' = show section
  const [kvkkHedef, setKvkkHedef] = useState(null);
  const [kvkkOzet, setKvkkOzet] = useState(null);
  useEffect(() => {
    api.get('/kvkk-basvuru/admin/ozet').then((r) => setKvkkOzet(r.data)).catch(() => {});
  }, []);
  const [loading, setLoading] = useState(true);

  // Archive state
  const [archiveTaskId, setArchiveTaskId] = useState(null);
  const [archiveProgress, setArchiveProgress] = useState(0);
  const [archiveStatus, setArchiveStatus] = useState('idle'); // idle, processing, completed, error
  const [archiveMessage, setArchiveMessage] = useState('');
  const [archiveCurrentStep, setArchiveCurrentStep] = useState('');
  const [archivePollingInterval, setArchivePollingInterval] = useState(null);

  const [showUserDialog, setShowUserDialog] = useState(false);
  const [showKategoriDialog, setShowKategoriDialog] = useState(false);
  const [showProjeDialog, setShowProjeDialog] = useState(false);
  const [showBilesenAdiDialog, setShowBilesenAdiDialog] = useState(false);
  const [showBulkBilesenDialog, setShowBulkBilesenDialog] = useState(false);
  const [bulkBilesenFile, setBulkBilesenFile] = useState(null);
  const [bulkBilesenLoading, setBulkBilesenLoading] = useState(false);
  const [bulkBilesenResult, setBulkBilesenResult] = useState(null);
  const [bulkBilesenRows, setBulkBilesenRows] = useState([
    { bilesen_adi: '', seri_no: '', aciklama: '' },
  ]);
  const [showKalibrasyonDialog, setShowKalibrasyonDialog] = useState(false);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [deleteItem, setDeleteItem] = useState(null);
  const [deleteType, setDeleteType] = useState(''); // 'user', 'kategori', 'proje', or 'kalibrasyon'

  // Edit states
  const [editMode, setEditMode] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [editType, setEditType] = useState(''); // 'user', 'kategori', 'proje', or 'kalibrasyon'

  // newUser.role: rol seçimi — 'admin' (Platform Yöneticisi) ya da db.roller kaydının id'si (routers/roller.py)
  const [newUser, setNewUser] = useState({ username: '', email: '', password: '', password_confirm: '', role: 'viewer', firma_adi: '', yetkili_bilgileri: yetkiliYukle(null) });
  const [roller, setRoller] = useState([]);
  const [showPassword, setShowPassword] = useState(false);
  const [showPasswordConfirm, setShowPasswordConfirm] = useState(false);
  const [firmalar, setFirmalar] = useState([]);
  const [confirmFirmaChange, setConfirmFirmaChange] = useState(false);
  const [newKategori, setNewKategori] = useState({ isim: '', aciklama: '', alt_kategoriler: [] });
  const [altKategoriInput, setAltKategoriInput] = useState('');
  const [newProje, setNewProje] = useState({
    proje_adi: '',
    firma_adi: '',
    proje_kodu: '',
    lokasyon: '',
    baslangic_tarihi: '',
    bitis_tarihi: '',
    durum: 'Aktif',
    aciklama: ''
  });
  const [newBilesenAdi, setNewBilesenAdi] = useState({ bilesen_adi: '', aciklama: '' });
  const [newKalibrasyon, setNewKalibrasyon] = useState({ cihaz_adi: '', seri_no: '', kalibrasyon_tarihi: '' });

  // Bulk delete state
  const [selectedUsers, setSelectedUsers] = useState([]);
  // Kullanıcı yaşam döngüsü: filtre + işlem penceresi
  const [userFiltre, setUserFiltre] = useState('aktif');
  const [islemHedef, setIslemHedef] = useState(null);
  const [islemTur, setIslemTur] = useState(null);
  const [selectedKategoriler, setSelectedKategoriler] = useState([]);
  const [selectedProjeler, setSelectedProjeler] = useState([]);
  const [selectedBilesenAdlari, setSelectedBilesenAdlari] = useState([]);
  const [selectedKalibrasyonlar, setSelectedKalibrasyonlar] = useState([]);

  // Kategori Excel Import state
  const [showKategoriImportDialog, setShowKategoriImportDialog] = useState(false);
  const [kategoriImportFile, setKategoriImportFile] = useState(null);
  const [kategoriImporting, setKategoriImporting] = useState(false);

  // Admin Message state
  const [showMessageDialog, setShowMessageDialog] = useState(false);
  const [messageTitle, setMessageTitle] = useState('');
  const [messageContent, setMessageContent] = useState('');
  const [selectedRecipients, setSelectedRecipients] = useState([]);
  const [allUsersForMessage, setAllUsersForMessage] = useState([]);
  const [sendingMessage, setSendingMessage] = useState(false);

  useEffect(() => {
    const userData = localStorage.getItem('user');
    if (userData) {
      const parsedUser = JSON.parse(userData);
      setUser(parsedUser);

      if (parsedUser.role !== 'admin') {
        toast.error('Bu sayfaya erişim yetkiniz yok');
        navigate('/');
        return;
      }
    }

    fetchData();
  }, [navigate]);

  const fetchData = async () => {
    await Promise.all([fetchUsers(), fetchRoller(), fetchKategoriler(), fetchProjeler(), fetchIskeleBilesenAdlari(), fetchKalibrasyonCihazlari()]);
    setLoading(false);
  };

  const fetchRoller = async () => {
    try {
      const { data } = await api.get('/roller');
      setRoller(data.roller || []);
    } catch (_e) {
      setRoller([]);
    }
  };

  const varsayilanRolSecimi = () => roller.find((r) => r.varsayilan)?.id || 'viewer';

  // Seçim → API alanları: admin iç kodu ya da rol_id
  const rolGovdesi = (secim) => (secim === 'admin' ? { role: 'admin' } : { rol_id: secim });
  // Periyodik kontrol yetkilisi rolü: Oda sicil / branş / diploma / Bakanlık kayıt no istenir
  const yetkiliRolSecili = !!roller.find((r) => r.id === newUser.role)?.yetkili_bilgisi_zorunlu;
  const yetkiliGovdesi = () => (yetkiliRolSecili && yetkiliDoluMu(newUser.yetkili_bilgileri)
    ? { yetkili_bilgileri: newUser.yetkili_bilgileri } : {});

  const fetchUsers = async () => {
    try {
      const token = localStorage.getItem('token');
      const response = await axios.get(`${API}/users`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      setUsers(response.data);
    } catch (error) {
      toast.error('Kullanıcılar yüklenemedi');
    }
  };

  const fetchFirmalar = async () => {
    try {
      const token = localStorage.getItem('token');
      const response = await axios.get(`${API}/admin/firmalar`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      setFirmalar((response.data?.firmalar || []).map((f) => f.ad));
    } catch (error) {
      toast.error('Firma listesi yüklenemedi');
    }
  };

  useEffect(() => {
    if (showUserDialog) fetchFirmalar();
  }, [showUserDialog]);

  const fetchKategoriler = async () => {
    try {
      const token = localStorage.getItem('token');
      const response = await axios.get(`${API}/kategoriler`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      setKategoriler(response.data);
    } catch (error) {
      toast.error('Kategoriler yüklenemedi');
    }
  };

  const fetchProjeler = async () => {
    try {
      const token = localStorage.getItem('token');
      const response = await axios.get(`${API}/projeler`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      setProjeler(response.data);
    } catch (error) {
      toast.error('Projeler yüklenemedi');
    }
  };

  const fetchIskeleBilesenAdlari = async () => {
    try {
      const token = localStorage.getItem('token');
      const response = await axios.get(`${API}/iskele-bilesen-adlari`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      setIskeleBilesenAdlari(response.data);
    } catch (error) {
      toast.error('İskele bileşen adları yüklenemedi');
    }
  };

  const fetchKalibrasyonCihazlari = async () => {
    try {
      const token = localStorage.getItem('token');
      const response = await axios.get(`${API}/kalibrasyon`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      setKalibrasyonCihazlari(response.data);
    } catch (error) {
      console.error('Kalibrasyon cihazları yüklenemedi');
    }
  };

  const handleCreateKalibrasyon = async () => {
    try {
      const token = localStorage.getItem('token');

      if (!newKalibrasyon.cihaz_adi || !newKalibrasyon.seri_no || !newKalibrasyon.kalibrasyon_tarihi) {
        toast.error('Tüm alanları doldurun');
        return;
      }

      if (editMode && editingItem) {
        await axios.put(`${API}/kalibrasyon/${editingItem.id}`, newKalibrasyon, {
          headers: { Authorization: `Bearer ${token}` },
        });
        toast.success('Kalibrasyon cihazı güncellendi');
      } else {
        await axios.post(`${API}/kalibrasyon`, newKalibrasyon, {
          headers: { Authorization: `Bearer ${token}` },
        });
        toast.success('Kalibrasyon cihazı eklendi');
      }

      handleCloseDialog('kalibrasyon');
      fetchKalibrasyonCihazlari();
    } catch (error) {
      toast.error(error.response?.data?.detail || 'İşlem başarısız');
    }
  };

  const handleDeleteKalibrasyon = async (cihazId) => {
    try {
      const token = localStorage.getItem('token');
      await axios.delete(`${API}/kalibrasyon/${cihazId}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      toast.success('Kalibrasyon cihazı silindi');
      fetchKalibrasyonCihazlari();
    } catch (error) {
      toast.error('Silme işlemi başarısız');
    }
  };

  // 'admin' = Platform Yöneticisi (tüm firmalar); diğer rollerde firma zorunlu
  const userFirmaRequired = newUser.role !== 'admin';
  const userFirmaMissing = userFirmaRequired && !(newUser.firma_adi || '').trim();

  const handleCreateUser = () => {
    if (userFirmaMissing) {
      toast.error('Firma seçimi zorunludur');
      return;
    }
    // Yetkili bilgileri ya hiç girilmez (kullanıcı kendisi girer) ya da eksiksiz girilir
    if (yetkiliRolSecili && yetkiliDoluMu(newUser.yetkili_bilgileri) && yetkiliHatasi(newUser.yetkili_bilgileri)) {
      toast.error(yetkiliHatasi(newUser.yetkili_bilgileri));
      return;
    }
    const newFirma = (newUser.firma_adi || '').trim();
    if (editMode && editingItem && newFirma && newFirma !== (editingItem.firma_adi || '')) {
      setConfirmFirmaChange(true);
      return;
    }
    submitUser();
  };

  const submitUser = async () => {
    try {
      const token = localStorage.getItem('token');
      const firmaAdi = (newUser.firma_adi || '').trim();

      if (editMode && editingItem) {
        // Update existing user
        const updateData = {
          username: newUser.username,
          email: newUser.email,
          ...rolGovdesi(newUser.role),
          ...yetkiliGovdesi(),
          firma_adi: firmaAdi
        };

        // Only include password if it's provided
        if (newUser.password) {
          updateData.password = newUser.password;
          updateData.password_confirm = newUser.password_confirm;
        }

        await axios.put(`${API}/users/${editingItem.id}`, updateData, {
          headers: { Authorization: `Bearer ${token}` },
        });
        toast.success('Kullanıcı güncellendi');
      } else {
        // Create new user via admin endpoint
        const { role: secim, yetkili_bilgileri: _yb, ...digerAlanlar } = newUser;
        await axios.post(`${API}/users`, { ...digerAlanlar, ...rolGovdesi(secim), ...yetkiliGovdesi(), firma_adi: firmaAdi }, {
          headers: { Authorization: `Bearer ${token}` },
        });
        toast.success('Kullanıcı oluşturuldu');
      }

      handleCloseDialog('user');
      fetchUsers();
    } catch (error) {
      toast.error(error.response?.data?.detail || (editMode ? 'Kullanıcı güncellenemedi' : 'Kullanıcı oluşturulamadı'));
    }
  };

  const handleCreateKategori = async () => {
    try {
      const token = localStorage.getItem('token');

      if (editMode && editingItem) {
        // Update existing
        await axios.put(`${API}/kategoriler/${editingItem.id}`, newKategori, {
          headers: { Authorization: `Bearer ${token}` },
        });
        toast.success('Kategori güncellendi');
      } else {
        // Create new
        await axios.post(`${API}/kategoriler`, newKategori, {
          headers: { Authorization: `Bearer ${token}` },
        });
        toast.success('Kategori oluşturuldu');
      }

      handleCloseDialog('kategori');
      fetchKategoriler();
    } catch (error) {
      toast.error(error.response?.data?.detail || (editMode ? 'Kategori güncellenemedi' : 'Kategori oluşturulamadı'));
    }
  };

  // Kategori Excel şablonu indir
  const handleDownloadKategoriTemplate = async () => {
    try {
      const token = localStorage.getItem('token');
      const response = await axios.get(`${API}/kategoriler/excel/template`, {
        headers: { Authorization: `Bearer ${token}` },
        responseType: 'blob',
      });
      
      const saved = await downloadExcel(new Blob([response.data]), 'kategori_sablonu.xlsx');
      if (saved) {
        toast.success('Şablon indirildi');
      }
    } catch (error) {
      toast.error('Şablon indirilemedi');
    }
  };

  // Kategori Excel import
  const handleKategoriImport = async () => {
    if (!kategoriImportFile) {
      toast.error('Lütfen bir dosya seçin');
      return;
    }

    setKategoriImporting(true);
    try {
      const token = localStorage.getItem('token');
      const formData = new FormData();
      formData.append('file', kategoriImportFile);

      const response = await axios.post(`${API}/kategoriler/excel/import`, formData, {
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'multipart/form-data',
        },
      });

      const { imported_count, skipped_count, errors } = response.data;
      
      if (imported_count > 0) {
        toast.success(`${imported_count} kategori başarıyla eklendi`);
      }
      if (skipped_count > 0) {
        toast.info(`${skipped_count} kategori zaten mevcut (atlandı)`);
      }
      if (errors && errors.length > 0) {
        toast.warning(`${errors.length} satırda hata oluştu`);
      }

      setShowKategoriImportDialog(false);
      setKategoriImportFile(null);
      fetchKategoriler();
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Import başarısız');
    } finally {
      setKategoriImporting(false);
    }
  };

  // Fetch users for message dialog
  const fetchUsersForMessage = async () => {
    try {
      const token = localStorage.getItem('token');
      const response = await axios.get(`${API}/notifications/users-for-message`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      setAllUsersForMessage(response.data);
    } catch (error) {
      console.error('Failed to fetch users:', error);
    }
  };

  // Open message dialog
  const handleOpenMessageDialog = () => {
    fetchUsersForMessage();
    setShowMessageDialog(true);
  };

  // Toggle recipient selection
  const toggleRecipient = (userId) => {
    setSelectedRecipients(prev => 
      prev.includes(userId) 
        ? prev.filter(id => id !== userId)
        : [...prev, userId]
    );
  };

  // Select/Deselect all recipients
  const toggleAllRecipients = () => {
    if (selectedRecipients.length === allUsersForMessage.length) {
      setSelectedRecipients([]);
    } else {
      setSelectedRecipients(allUsersForMessage.map(u => u.id));
    }
  };

  // Send admin message
  const handleSendAdminMessage = async () => {
    if (!messageContent.trim()) {
      toast.error('Lütfen bir mesaj yazın');
      return;
    }
    if (selectedRecipients.length === 0) {
      toast.error('Lütfen en az bir alıcı seçin');
      return;
    }

    setSendingMessage(true);
    try {
      const token = localStorage.getItem('token');
      await axios.post(`${API}/notifications/admin-message`, {
        title: messageTitle || 'Yönetimden Mesaj',
        message: messageContent,
        recipient_ids: selectedRecipients
      }, {
        headers: { Authorization: `Bearer ${token}` },
      });

      toast.success(`${selectedRecipients.length} kullanıcıya mesaj gönderildi`);
      setShowMessageDialog(false);
      setMessageTitle('');
      setMessageContent('');
      setSelectedRecipients([]);
    } catch (error) {
      toast.error('Mesaj gönderilemedi');
    } finally {
      setSendingMessage(false);
    }
  };

  const handleCreateProje = async () => {
    try {
      const token = localStorage.getItem('token');

      if (editMode && editingItem) {
        // Update existing
        await axios.put(`${API}/projeler/${editingItem.id}`, newProje, {
          headers: { Authorization: `Bearer ${token}` },
        });
        toast.success('Proje güncellendi');
      } else {
        // Create new
        await axios.post(`${API}/projeler`, newProje, {
          headers: { Authorization: `Bearer ${token}` },
        });
        toast.success('Proje oluşturuldu');
      }

      handleCloseDialog('proje');
      fetchProjeler();
    } catch (error) {
      toast.error(error.response?.data?.detail || (editMode ? 'Proje güncellenemedi' : 'Proje oluşturulamadı'));
    }
  };

  const handleCreateBilesenAdi = async () => {
    try {
      const token = localStorage.getItem('token');

      if (editMode && editingItem) {
        // Update existing
        await axios.put(
          `${API}/iskele-bilesen-adlari/${editingItem.id}`,
          null,
          {
            headers: { Authorization: `Bearer ${token}` },
            params: {
              bilesen_adi: newBilesenAdi.bilesen_adi,
              aciklama: newBilesenAdi.aciklama || null
            }
          }
        );
        toast.success('Bileşen adı güncellendi');
      } else {
        // Create new
        await axios.post(
          `${API}/iskele-bilesen-adlari`,
          null,
          {
            headers: { Authorization: `Bearer ${token}` },
            params: {
              bilesen_adi: newBilesenAdi.bilesen_adi,
              aciklama: newBilesenAdi.aciklama || null
            }
          }
        );
        toast.success('Bileşen adı oluşturuldu');
      }

      handleCloseDialog('bilesen_adi');
      fetchIskeleBilesenAdlari();
    } catch (error) {
      toast.error(error.response?.data?.detail || (editMode ? 'Bileşen adı güncellenemedi' : 'Bileşen adı oluşturulamadı'));
    }
  };

  // Şablon Excel indir
  const handleDownloadBilesenTemplate = async () => {
    try {
      const token = localStorage.getItem('token');
      const response = await axios.get(`${API}/iskele-bilesen-adlari/template/excel`, {
        headers: { Authorization: `Bearer ${token}` },
        responseType: 'blob',
      });
      const blob = new Blob([response.data], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      await downloadExcel(blob, 'iskele_bilesen_adlari_sablon.xlsx');
      toast.success('Şablon indirildi');
    } catch (error) {
      toast.error('Şablon indirilemedi');
    }
  };

  // Excel yükle (toplu)
  const handleBulkBilesenUpload = async () => {
    if (!bulkBilesenFile) {
      toast.error('Lütfen bir Excel dosyası seçin');
      return;
    }
    setBulkBilesenLoading(true);
    setBulkBilesenResult(null);
    try {
      const token = localStorage.getItem('token');
      const formData = new FormData();
      formData.append('file', bulkBilesenFile);
      const res = await axios.post(`${API}/iskele-bilesen-adlari/bulk-upload`, formData, {
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'multipart/form-data',
        },
      });
      setBulkBilesenResult(res.data);
      toast.success(`${res.data.added} bileşen eklendi, ${res.data.skipped_existing} zaten mevcut`);
      fetchIskeleBilesenAdlari();
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Toplu yükleme başarısız');
    } finally {
      setBulkBilesenLoading(false);
    }
  };

  // Manuel toplu satır gönder
  const handleBulkBilesenManual = async () => {
    const validRows = bulkBilesenRows.filter((r) => (r.bilesen_adi || '').trim());
    if (validRows.length === 0) {
      toast.error('En az bir bileşen adı girin');
      return;
    }
    setBulkBilesenLoading(true);
    setBulkBilesenResult(null);
    try {
      const token = localStorage.getItem('token');
      const res = await axios.post(`${API}/iskele-bilesen-adlari/bulk-create`, validRows, {
        headers: { Authorization: `Bearer ${token}` },
      });
      setBulkBilesenResult(res.data);
      toast.success(`${res.data.added} bileşen eklendi`);
      fetchIskeleBilesenAdlari();
      // Reset rows
      setBulkBilesenRows([{ bilesen_adi: '', seri_no: '', aciklama: '' }]);
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Toplu ekleme başarısız');
    } finally {
      setBulkBilesenLoading(false);
    }
  };

  const addBulkRow = () => {
    setBulkBilesenRows([...bulkBilesenRows, { bilesen_adi: '', seri_no: '', aciklama: '' }]);
  };
  const removeBulkRow = (idx) => {
    setBulkBilesenRows(bulkBilesenRows.filter((_, i) => i !== idx));
  };
  const updateBulkRow = (idx, key, val) => {
    const next = [...bulkBilesenRows];
    next[idx] = { ...next[idx], [key]: val };
    setBulkBilesenRows(next);
  };

  const handleDeleteClick = (item, type) => {
    setDeleteItem(item);
    setDeleteType(type);
    setShowDeleteDialog(true);
  };

  const handleDeleteConfirm = async () => {
    try {
      const token = localStorage.getItem('token');

      if (deleteType === 'user') {
        await axios.delete(`${API}/users/${deleteItem.id}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        toast.success('Kullanıcı silindi');
        fetchUsers();
      } else if (deleteType === 'kategori') {
        await axios.delete(`${API}/kategoriler/${deleteItem.id}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        toast.success('Kategori silindi');
        fetchKategoriler();
      } else if (deleteType === 'proje') {
        await axios.delete(`${API}/projeler/${deleteItem.id}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        toast.success('Proje silindi');
        fetchProjeler();
      } else if (deleteType === 'bilesen_adi') {
        await axios.delete(`${API}/iskele-bilesen-adlari/${deleteItem.id}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        toast.success('Bileşen adı silindi');
        fetchIskeleBilesenAdlari();
      }

      setShowDeleteDialog(false);
      setDeleteItem(null);
      setDeleteType('');
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Silme işlemi başarısız');
    }
  };

  const HESAP_DURUMLARI = [
    { key: 'aktif', label: 'Aktif', cls: 'bg-green-100 text-green-800 border-green-300' },
    { key: 'pasif', label: 'Pasif', cls: 'bg-gray-200 text-gray-800 border-gray-400' },
    { key: 'silinmek_uzere', label: 'Silinmek üzere', cls: 'bg-amber-100 text-amber-800 border-amber-300' },
    { key: 'silindi', label: 'Silinmiş', cls: 'bg-red-100 text-red-800 border-red-300' },
  ];
  const hesapDurumu = (u) => u.hesap_durumu || 'aktif';
  const filtreliKullanicilar = users.filter((u) => hesapDurumu(u) === userFiltre);
  const secilebilirKullanicilar = filtreliKullanicilar.filter((u) => u.id !== user?.id && hesapDurumu(u) !== 'silindi');
  const islemAc = (u, tur) => { setIslemHedef(u); setIslemTur(tur); };

  const handleBulkPasiflestir = async () => {
    if (selectedUsers.length === 0) return;
    if (!window.confirm(`${selectedUsers.length} kullanıcı pasifleştirilecek. Giriş yapamayacaklar; verileri durur. Devam edilsin mi?`)) return;
    try {
      const token = localStorage.getItem('token');
      const r = await axios.post(`${API}/users/bulk-pasiflestir`, { user_ids: selectedUsers }, {
        headers: { Authorization: `Bearer ${token}` },
      });
      toast.success(r.data.message);
      setSelectedUsers([]);
      fetchUsers();
    } catch (error) {
      toast.error(error.response?.data?.detail || 'İşlem başarısız');
    }
  };

  const handleBulkDelete = async (type) => {
    const token = localStorage.getItem('token');
    let ids = [];
    let endpoint = '';

    if (type === 'user') {
      ids = selectedUsers;
      endpoint = `${API}/users/bulk-delete`;
    } else if (type === 'kategori') {
      ids = selectedKategoriler;
      endpoint = `${API}/kategoriler/bulk-delete`;
    } else if (type === 'proje') {
      ids = selectedProjeler;
      endpoint = `${API}/projeler/bulk-delete`;
    }

    if (ids.length === 0) {
      toast.error('Lütfen silmek için en az bir öğe seçin');
      return;
    }

    try {
      const response = await axios.post(endpoint, ids, {
        headers: { Authorization: `Bearer ${token}` },
      });
      toast.success(response.data.message);

      if (type === 'user') {
        setSelectedUsers([]);
        fetchUsers();
      } else if (type === 'kategori') {
        setSelectedKategoriler([]);
        fetchKategoriler();
      } else if (type === 'proje') {
        setSelectedProjeler([]);
        fetchProjeler();
      }
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Toplu silme işlemi başarısız');
    }
  };

  const handleSelectAll = (type) => {
    if (type === 'user') {
      if (selectedUsers.length === secilebilirKullanicilar.length) {
        setSelectedUsers([]);
      } else {
        setSelectedUsers(secilebilirKullanicilar.map(u => u.id));
      }
    } else if (type === 'kategori') {
      if (selectedKategoriler.length === kategoriler.length) {
        setSelectedKategoriler([]);
      } else {
        setSelectedKategoriler(kategoriler.map(k => k.id));
      }
    } else if (type === 'proje') {
      if (selectedProjeler.length === projeler.length) {
        setSelectedProjeler([]);
      } else {
        setSelectedProjeler(projeler.map(p => p.id));
      }
    }
  };

  const handleToggleSelect = (id, type) => {
    if (type === 'user') {
      setSelectedUsers(prev =>
        prev.includes(id) ? prev.filter(uid => uid !== id) : [...prev, id]
      );
    } else if (type === 'kategori') {
      setSelectedKategoriler(prev =>
        prev.includes(id) ? prev.filter(kid => kid !== id) : [...prev, id]
      );
    } else if (type === 'proje') {
      setSelectedProjeler(prev =>
        prev.includes(id) ? prev.filter(pid => pid !== id) : [...prev, id]
      );
    }
  };

  // Edit handlers
  const handleEditClick = (item, type) => {
    setEditingItem(item);
    setEditType(type);
    setEditMode(true);

    if (type === 'user') {
      setNewUser({
        username: item.username || '',
        email: item.email || '',
        password: '',
        password_confirm: '',
        role: item.role === 'admin' ? 'admin' : (item.rol_id || item.role || 'viewer'),
        firma_adi: item.firma_adi || '',
        yetkili_bilgileri: yetkiliYukle(item.yetkili_bilgileri),
      });
      setShowUserDialog(true);
    } else if (type === 'kategori') {
      setNewKategori({
        isim: item.isim || '',
        aciklama: item.aciklama || '',
        alt_kategoriler: item.alt_kategoriler || []
      });
      setShowKategoriDialog(true);
    } else if (type === 'proje') {
      setNewProje({
        proje_adi: item.proje_adi || '',
        firma_adi: item.firma_adi || '',
        proje_kodu: item.proje_kodu || '',
        lokasyon: item.lokasyon || '',
        baslangic_tarihi: item.baslangic_tarihi || '',
        bitis_tarihi: item.bitis_tarihi || '',
        durum: item.durum || 'Aktif',
        aciklama: item.aciklama || ''
      });
      setShowProjeDialog(true);
    } else if (type === 'bilesen_adi') {
      setNewBilesenAdi({
        bilesen_adi: item.bilesen_adi || '',
        aciklama: item.aciklama || ''
      });
      setShowBilesenAdiDialog(true);
    } else if (type === 'kalibrasyon') {
      setNewKalibrasyon({
        cihaz_adi: item.cihaz_adi || '',
        seri_no: item.seri_no || '',
        kalibrasyon_tarihi: item.kalibrasyon_tarihi || ''
      });
      setShowKalibrasyonDialog(true);
    }
  };

  const handleCloseDialog = (type) => {
    setEditMode(false);
    setEditingItem(null);
    setEditType('');

    if (type === 'user') {
      setShowUserDialog(false);
      setNewUser({ username: '', email: '', password: '', password_confirm: '', role: varsayilanRolSecimi(), firma_adi: '', yetkili_bilgileri: yetkiliYukle(null) });
      setShowPassword(false);
      setShowPasswordConfirm(false);
    } else if (type === 'kategori') {
      setShowKategoriDialog(false);
      setNewKategori({ isim: '', aciklama: '', alt_kategoriler: [] });
      setAltKategoriInput('');
    } else if (type === 'proje') {
      setShowProjeDialog(false);
      setNewProje({ proje_adi: '', firma_adi: '', proje_kodu: '', lokasyon: '', baslangic_tarihi: '', bitis_tarihi: '', durum: 'Aktif', aciklama: '' });
    } else if (type === 'bilesen_adi') {
      setShowBilesenAdiDialog(false);
      setNewBilesenAdi({ bilesen_adi: '', aciklama: '' });
    } else if (type === 'kalibrasyon') {
      setShowKalibrasyonDialog(false);
      setNewKalibrasyon({ cihaz_adi: '', seri_no: '', kalibrasyon_tarihi: '' });
    }
  };

  const getRoleBadgeColor = (role) => {
    switch (role) {
      case 'admin':
        return 'bg-purple-100 text-purple-800 border-purple-200';
      case 'inspector':
        return 'bg-blue-100 text-blue-800 border-blue-200';
      default:
        return 'bg-gray-100 text-gray-800 border-gray-200';
    }
  };

  const getRoleLabel = (role) => {
    switch (role) {
      case 'admin':
        return 'Platform Yöneticisi';
      case 'inspector':
        return 'Müfettiş';
      default:
        return 'Görüntüleyici';
    }
  };

  // Excel Export Function
  const exportUsersToExcel = () => {
    if (users.length === 0) {
      toast.error('Dışa aktarılacak kullanıcı bulunamadı');
      return;
    }

    // Prepare data for Excel
    const excelData = users.map(u => ({
      'Kullanıcı Adı': u.username || '',
      'Email': u.email || '',
      'Ad': u.ad || '',
      'Soyad': u.soyad || '',
      'Telefon': u.telefon || '',
      'Şehir': u.sehir || '',
      'Doğum Tarihi': u.dogum_tarihi || '',
      'Firma': u.firma_adi || '',
      'Rol': u.rol_adi || getRoleLabel(u.role),
      'Email Doğrulandı': u.email_verified ? 'Evet' : 'Hayır',
      'Kayıt Tarihi': u.created_at ? new Date(u.created_at).toLocaleDateString('tr-TR') : ''
    }));

    // Create workbook and worksheet
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(excelData);

    // Set column widths
    ws['!cols'] = [
      { wch: 15 }, // Kullanıcı Adı
      { wch: 25 }, // Email
      { wch: 12 }, // Ad
      { wch: 12 }, // Soyad
      { wch: 15 }, // Telefon
      { wch: 12 }, // Şehir
      { wch: 12 }, // Doğum Tarihi
      { wch: 15 }, // Firma
      { wch: 12 }, // Rol
      { wch: 15 }, // Email Doğrulandı
      { wch: 12 }, // Kayıt Tarihi
    ];

    XLSX.utils.book_append_sheet(wb, ws, 'Kullanıcılar');

    // Generate file and download
    XLSX.writeFile(wb, `kullanicilar_${new Date().toISOString().split('T')[0]}.xlsx`);

    toast.success('Kullanıcı listesi Excel formatında indirildi');
  };

  // Archive Functions
  const startArchiveGeneration = async () => {
    try {
      const token = localStorage.getItem('token');
      const response = await axios.post(`${API}/arsiv/start`, {}, {
        headers: { Authorization: `Bearer ${token}` }
      });
      
      const taskId = response.data.task_id;
      setArchiveTaskId(taskId);
      setArchiveStatus('processing');
      setArchiveProgress(0);
      setArchiveMessage('Arşiv hazırlanıyor...');
      
      // Start polling for progress
      const interval = setInterval(() => checkArchiveProgress(taskId), 1000);
      setArchivePollingInterval(interval);
      
      toast.info('Arşiv oluşturma işlemi başlatıldı');
    } catch (error) {
      toast.error('Arşiv oluşturma başlatılamadı');
      setArchiveStatus('error');
    }
  };

  const checkArchiveProgress = async (taskId) => {
    try {
      const token = localStorage.getItem('token');
      const response = await axios.get(`${API}/arsiv/progress/${taskId}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      
      const data = response.data;
      setArchiveProgress(data.progress || 0);
      setArchiveMessage(data.message || '');
      setArchiveCurrentStep(data.current_step || '');
      setArchiveStatus(data.status);
      
      if (data.status === 'completed') {
        clearInterval(archivePollingInterval);
        setArchivePollingInterval(null);
        toast.success('Arşiv başarıyla oluşturuldu!');
      } else if (data.status === 'error') {
        clearInterval(archivePollingInterval);
        setArchivePollingInterval(null);
        toast.error(data.message || 'Arşiv oluşturulurken hata oluştu');
      }
    } catch (error) {
      console.error('Progress check error:', error);
    }
  };

  const downloadArchive = async () => {
    if (!archiveTaskId || archiveStatus !== 'completed') {
      toast.error('İndirilecek arşiv bulunamadı');
      return;
    }
    
    try {
      const token = localStorage.getItem('token');
      const response = await axios.get(`${API}/arsiv/download/${archiveTaskId}`, {
        headers: { Authorization: `Bearer ${token}` },
        responseType: 'blob'
      });
      
      const filename = `Ekipmaniz_Arsiv_${new Date().toISOString().split('T')[0]}.zip`;
      await downloadWithSaveDialog(response.data, filename, 'application/zip');
      
      toast.success('Arşiv indirildi');
      
      // Reset state
      setArchiveTaskId(null);
      setArchiveStatus('idle');
      setArchiveProgress(0);
      setArchiveMessage('');
      setArchiveCurrentStep('');
    } catch (error) {
      toast.error('Arşiv indirilemedi');
    }
  };

  const resetArchive = () => {
    if (archivePollingInterval) {
      clearInterval(archivePollingInterval);
    }
    setArchiveTaskId(null);
    setArchiveStatus('idle');
    setArchiveProgress(0);
    setArchiveMessage('');
    setArchiveCurrentStep('');
    setArchivePollingInterval(null);
  };

  // Cleanup polling on unmount
  useEffect(() => {
    return () => {
      if (archivePollingInterval) {
        clearInterval(archivePollingInterval);
      }
    };
  }, [archivePollingInterval]);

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
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-3">
            {activeSection && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setActiveSection(null)}
                className="text-gray-600 hover:text-gray-800"
              >
                <ArrowLeft className="h-5 w-5" />
              </Button>
            )}
            <div>
              <h1 className="text-2xl sm:text-3xl font-bold text-gray-800 flex items-center gap-2">
                <Shield className="h-7 w-7 sm:h-8 sm:w-8 text-blue-700" />
                Yönetim Paneli
              </h1>
              <p className="text-sm text-gray-600">
                {activeSection ? (
                  activeSection === 'users' ? 'Kullanıcı Yönetimi' :
                  activeSection === 'roller' ? 'Rol Yönetimi' :
                  activeSection === 'portal' ? 'Müşteri Portalı' :
                  activeSection === 'pk-firmalari' ? 'Periyodik Kontrol Firmaları' :
                    activeSection === 'kategoriler' ? 'Kategori Yönetimi' :
                      activeSection === 'projeler' ? 'Proje Yönetimi' :
                        activeSection === 'bilesen-adlari' ? 'İskele Bileşen Adları Yönetimi' :
                          'Kalibrasyon Cihazları Yönetimi'
                ) : 'Sistem ayarlarını ve verileri yönetin'}
              </p>
            </div>
          </div>
          {activeSection === 'portal' && (
            <Button onClick={() => setPortalFirmaEkle(true)} className="h-11 shrink-0 bg-cyan-700 text-white hover:bg-cyan-800" data-testid="portal-firma-ekle">
              <Plus className="mr-1.5 h-4 w-4" />Firma ekle
            </Button>
          )}
        </div>

        {/* Navigation Cards - Show when no section is active */}
        {!activeSection && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {/* Kullanıcılar Card */}
            <Card
              className="cursor-pointer hover:shadow-lg transition-all duration-200 border-l-4 border-l-purple-500 hover:border-l-purple-600"
              onClick={() => setActiveSection('users')}
            >
              <CardContent className="p-6">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-4">
                    <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-purple-500 to-purple-600 flex items-center justify-center shadow-md">
                      <Users className="h-6 w-6 text-white" />
                    </div>
                    <div>
                      <h3 className="font-semibold text-gray-800 text-lg">Kullanıcılar</h3>
                      <p className="text-sm text-gray-500">{users.length} kullanıcı</p>
                    </div>
                  </div>
                  <ChevronRight className="h-5 w-5 text-gray-400" />
                </div>
              </CardContent>
            </Card>

            {/* Müşteri Portalı Card */}
            <Card
              className="cursor-pointer hover:shadow-lg transition-all duration-200 border-l-4 border-l-cyan-600 hover:border-l-cyan-700"
              onClick={() => setActiveSection('portal')}
              data-testid="admin-portal-kart"
            >
              <CardContent className="p-6">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-4">
                    <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-cyan-600 to-teal-600 flex items-center justify-center shadow-md">
                      <Building2 className="h-6 w-6 text-white" />
                    </div>
                    <div>
                      <h3 className="font-semibold text-gray-800 text-lg">Müşteri Portalı</h3>
                      <p className="text-sm text-gray-500">Firma linkleri ve hesapları</p>
                    </div>
                  </div>
                  <ChevronRight className="h-5 w-5 text-gray-400" />
                </div>
              </CardContent>
            </Card>

            {/* Roller Card */}
            <Card
              className="cursor-pointer hover:shadow-lg transition-all duration-200 border-l-4 border-l-sky-500 hover:border-l-sky-600"
              onClick={() => setActiveSection('roller')}
              data-testid="admin-roller-kart"
            >
              <CardContent className="p-6">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-4">
                    <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-sky-500 to-sky-600 flex items-center justify-center shadow-md">
                      <UserCog className="h-6 w-6 text-white" />
                    </div>
                    <div>
                      <h3 className="font-semibold text-gray-800 text-lg">Roller</h3>
                      <p className="text-sm text-gray-500">{roller.length + 1} rol</p>
                    </div>
                  </div>
                  <ChevronRight className="h-5 w-5 text-gray-400" />
                </div>
              </CardContent>
            </Card>

            {/* Projeler Card */}
            <Card
              className="cursor-pointer hover:shadow-lg transition-all duration-200 border-l-4 border-l-indigo-500 hover:border-l-indigo-600"
              onClick={() => setActiveSection('projeler')}
            >
              <CardContent className="p-6">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-4">
                    <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-indigo-500 to-indigo-600 flex items-center justify-center shadow-md">
                      <FolderKanban className="h-6 w-6 text-white" />
                    </div>
                    <div>
                      <h3 className="font-semibold text-gray-800 text-lg">Projeler</h3>
                      <p className="text-sm text-gray-500">{projeler.length} proje</p>
                    </div>
                  </div>
                  <ChevronRight className="h-5 w-5 text-gray-400" />
                </div>
              </CardContent>
            </Card>

            {/* Kategoriler Card */}
            <Card
              className="cursor-pointer hover:shadow-lg transition-all duration-200 border-l-4 border-l-green-500 hover:border-l-green-600"
              onClick={() => setActiveSection('kategoriler')}
            >
              <CardContent className="p-6">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-4">
                    <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-green-500 to-green-600 flex items-center justify-center shadow-md">
                      <FolderTree className="h-6 w-6 text-white" />
                    </div>
                    <div>
                      <h3 className="font-semibold text-gray-800 text-lg">Kategoriler</h3>
                      <p className="text-sm text-gray-500">{kategoriler.length} kategori</p>
                    </div>
                  </div>
                  <ChevronRight className="h-5 w-5 text-gray-400" />
                </div>
              </CardContent>
            </Card>

            {/* İskele Bileşen Adları Card */}
            <Card
              className="cursor-pointer hover:shadow-lg transition-all duration-200 border-l-4 border-l-teal-500 hover:border-l-teal-600"
              onClick={() => setActiveSection('bilesen-adlari')}
            >
              <CardContent className="p-6">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-4">
                    <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-teal-500 to-teal-600 flex items-center justify-center shadow-md">
                      <Building2 className="h-6 w-6 text-white" />
                    </div>
                    <div>
                      <h3 className="font-semibold text-gray-800 text-lg">İskele Bileşen Adları</h3>
                      <p className="text-sm text-gray-500">{iskeleBilesenAdlari.length} bileşen</p>
                    </div>
                  </div>
                  <ChevronRight className="h-5 w-5 text-gray-400" />
                </div>
              </CardContent>
            </Card>

            {/* Periyodik Kontrol Firmaları Card */}
            <Card
              className="cursor-pointer hover:shadow-lg transition-all duration-200 border-l-4 border-l-teal-600 hover:border-l-teal-700"
              onClick={() => setActiveSection('pk-firmalari')}
              data-testid="admin-pk-firmalari-kart"
            >
              <CardContent className="p-6">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-4">
                    <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-teal-600 to-emerald-600 flex items-center justify-center shadow-md">
                      <ClipboardCheck className="h-6 w-6 text-white" />
                    </div>
                    <div>
                      <h3 className="font-semibold text-gray-800 text-lg">Periyodik Kontrol Firmaları</h3>
                      <p className="text-sm text-gray-500">Akreditasyon, ölçü aletleri, belgeler</p>
                    </div>
                  </div>
                  <ChevronRight className="h-5 w-5 text-gray-400" />
                </div>
              </CardContent>
            </Card>

            {/* Kalibrasyon Card */}
            <Card
              className="cursor-pointer hover:shadow-lg transition-all duration-200 border-l-4 border-l-cyan-500 hover:border-l-cyan-600"
              onClick={() => setActiveSection('kalibrasyon')}
            >
              <CardContent className="p-6">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-4">
                    <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-cyan-500 to-cyan-600 flex items-center justify-center shadow-md">
                      <Gauge className="h-6 w-6 text-white" />
                    </div>
                    <div>
                      <h3 className="font-semibold text-gray-800 text-lg">Kalibrasyon</h3>
                      <p className="text-sm text-gray-500">{kalibrasyonCihazlari.length} cihaz</p>
                    </div>
                  </div>
                  <ChevronRight className="h-5 w-5 text-gray-400" />
                </div>
              </CardContent>
            </Card>

            {/* KVKK ve Yasal Metinler Card */}
            <Card
              className="cursor-pointer hover:shadow-lg transition-all duration-200 border-l-4 border-l-indigo-500 hover:border-l-indigo-600"
              onClick={() => navigate('/admin/yasal')}
              data-testid="kvkk-yasal-card"
            >
              <CardContent className="p-6">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-4">
                    <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-indigo-500 to-indigo-600 flex items-center justify-center shadow-md">
                      <Scale className="h-6 w-6 text-white" />
                    </div>
                    <div>
                      <h3 className="font-semibold text-gray-800 text-lg">KVKK ve Yasal Metinler</h3>
                      <p className="text-sm text-gray-500">Sürümler, yayın ve onay kayıtları</p>
                    </div>
                  </div>
                  <ChevronRight className="h-5 w-5 text-gray-400" />
                </div>
              </CardContent>
            </Card>

            {/* KVKK Başvuruları Card */}
            <Card
              className="cursor-pointer hover:shadow-lg transition-all duration-200 border-l-4 border-l-violet-500 hover:border-l-violet-600"
              onClick={() => navigate('/admin/kvkk-basvurulari')}
              data-testid="kvkk-basvurulari-card"
            >
              <CardContent className="p-6">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-4">
                    <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-violet-500 to-violet-600 flex items-center justify-center shadow-md">
                      <Inbox className="h-6 w-6 text-white" />
                    </div>
                    <div>
                      <h3 className="font-semibold text-gray-800 text-lg">KVKK Başvuruları</h3>
                      <p className="text-sm text-gray-500">{kvkkOzet ? `${kvkkOzet.acik} açık${kvkkOzet.uyari + kvkkOzet.gecikti ? ` · ${kvkkOzet.uyari + kvkkOzet.gecikti} süresi yaklaşan` : ''}` : 'İlgili kişi başvuruları'}</p>
                    </div>
                  </div>
                  <ChevronRight className="h-5 w-5 text-gray-400" />
                </div>
              </CardContent>
            </Card>

            {/* Saklama Süreleri Card */}
            <Card
              className="cursor-pointer hover:shadow-lg transition-all duration-200 border-l-4 border-l-slate-500 hover:border-l-slate-600"
              onClick={() => navigate('/admin/saklama')}
              data-testid="saklama-card"
            >
              <CardContent className="p-6">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-4">
                    <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-slate-500 to-slate-600 flex items-center justify-center shadow-md">
                      <Archive className="h-6 w-6 text-white" />
                    </div>
                    <div>
                      <h3 className="font-semibold text-gray-800 text-lg">Saklama Süreleri</h3>
                      <p className="text-sm text-gray-500">Otomatik imha ve imha kayıtları</p>
                    </div>
                  </div>
                  <ChevronRight className="h-5 w-5 text-gray-400" />
                </div>
              </CardContent>
            </Card>

            {/* İleti Oluştur Card */}
            <Card
              className="cursor-pointer hover:shadow-lg transition-all duration-200 border-l-4 border-l-blue-500 hover:border-l-blue-600"
              onClick={handleOpenMessageDialog}
              data-testid="create-message-card"
            >
              <CardContent className="p-6">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-4">
                    <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-blue-500 to-blue-600 flex items-center justify-center shadow-md">
                      <Send className="h-6 w-6 text-white" />
                    </div>
                    <div>
                      <h3 className="font-semibold text-gray-800 text-lg">İleti Oluştur</h3>
                      <p className="text-sm text-gray-500">Kullanıcılara mesaj gönder</p>
                    </div>
                  </div>
                  <ChevronRight className="h-5 w-5 text-gray-400" />
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        {/* Periyodik Kontrol Firmaları Section */}
        {activeSection === 'pk-firmalari' && (
          <PeriyodikKontrolFirmalari />
        )}

        {/* Müşteri Portalı Section */}
        {activeSection === 'portal' && (
          <MusteriPortali firmaEkleAcik={portalFirmaEkle} setFirmaEkleAcik={setPortalFirmaEkle} />
        )}

        {/* Roller Section */}
        {activeSection === 'roller' && (
          <RolYonetimi onDegisti={() => { fetchRoller(); fetchUsers(); }} />
        )}

        {/* Users Section */}
        {activeSection === 'users' && (
          <div className="space-y-4">
            <div className="flex justify-between items-center">
              <div className="flex items-center gap-3">
                <Checkbox
                  checked={secilebilirKullanicilar.length > 0 && selectedUsers.length === secilebilirKullanicilar.length}
                  onCheckedChange={() => handleSelectAll('user')}
                  disabled={secilebilirKullanicilar.length === 0}
                />
                <p className="text-gray-600">{filtreliKullanicilar.length} kullanıcı {selectedUsers.length > 0 && `(${selectedUsers.length} seçili)`}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {selectedUsers.length > 0 && userFiltre === 'aktif' && (
                  <Button
                    variant="outline"
                    onClick={handleBulkPasiflestir}
                    className="border-gray-500 text-gray-800"
                    data-testid="bulk-pasiflestir-users-button"
                  >
                    <Ban className="h-4 w-4 mr-2" />
                    Seçilenleri Pasifleştir ({selectedUsers.length})
                  </Button>
                )}
                <Button
                  variant="outline"
                  onClick={exportUsersToExcel}
                  className="border-green-600 text-green-700 hover:bg-green-50"
                  data-testid="export-users-button"
                >
                  <Download className="h-4 w-4 mr-2" />
                  Excel İndir
                </Button>
                <Button
                  onClick={() => { setNewUser((u) => ({ ...u, role: varsayilanRolSecimi() })); setShowUserDialog(true); }}
                  className="bg-gradient-to-r from-blue-700 to-blue-600 hover:from-blue-800 hover:to-blue-700 text-white"
                  data-testid="create-user-button"
                >
                  <Plus className="h-4 w-4 mr-2" />
                  Yeni Kullanıcı
                </Button>
              </div>
            </div>

            <div className="flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Hesap durumu" data-testid="user-durum-filtre">
              {HESAP_DURUMLARI.map((d) => {
                const sayi = users.filter((u) => hesapDurumu(u) === d.key).length;
                const secili = userFiltre === d.key;
                return (
                  <button
                    key={d.key}
                    type="button"
                    role="tab"
                    aria-selected={secili}
                    onClick={() => { setUserFiltre(d.key); setSelectedUsers([]); }}
                    className={`shrink-0 rounded-full border px-3 py-1.5 text-sm font-medium ${secili ? 'bg-blue-700 text-white border-blue-700' : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'}`}
                    data-testid={`user-filtre-${d.key}`}
                  >
                    {d.label} ({sayi})
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filtreliKullanicilar.length === 0 && (
                <p className="text-sm text-gray-500 col-span-full">Bu durumda kullanıcı yok.</p>
              )}
              {filtreliKullanicilar.map((u) => (
                <Card key={u.id} className="card-hover shadow-md" data-testid={`user-card-${u.id}`}>
                  <CardContent className="p-6">
                    <div className="flex items-start gap-3">
                      {u.id !== user?.id && hesapDurumu(u) !== 'silindi' && (
                        <Checkbox
                          checked={selectedUsers.includes(u.id)}
                          onCheckedChange={() => handleToggleSelect(u.id, 'user')}
                          className="mt-1"
                        />
                      )}
                      <div className="flex-1">
                        <div className="flex items-start justify-between mb-3">
                          <div className="flex-1">
                            <h3 className="font-semibold text-gray-800 mb-1">
                              {u.ad || u.soyad ? `${u.ad || ''} ${u.soyad || ''}`.trim() : `@${u.username}`}
                            </h3>
                            <p className="text-xs text-gray-600 mb-1">@{u.username}</p>
                            <p className="text-xs text-gray-500 mb-2">{u.email}</p>
                            <div className="flex flex-wrap items-center gap-1">
                              <span className={`inline-block px-3 py-1 rounded-full text-xs font-medium border ${getRoleBadgeColor(u.role)}`}>
                                {u.rol_adi || getRoleLabel(u.role)}
                              </span>
                              {u.yetkili_bekleyen && (
                                <span className="inline-block px-3 py-1 rounded-full text-xs font-medium border bg-amber-50 text-amber-800 border-amber-200" data-testid="yetkili-bekleniyor">
                                  Yetkili bilgisi bekleniyor
                                </span>
                              )}
                              {hesapDurumu(u) !== 'aktif' && (() => {
                                const d = HESAP_DURUMLARI.find((x) => x.key === hesapDurumu(u));
                                return (
                                  <span
                                    className={`inline-block px-3 py-1 rounded-full text-xs font-medium border ${d?.cls || ''}`}
                                    data-testid={`user-durum-${u.id}`}
                                  >
                                    {d?.label || hesapDurumu(u)}
                                  </span>
                                );
                              })()}
                              {u.silme_talebi?.durum === 'bekliyor' && (
                                <span className="inline-block px-3 py-1 rounded-full text-xs font-medium border bg-purple-100 text-purple-800 border-purple-300">
                                  Silme talebi
                                </span>
                              )}
                              {u.role !== 'admin' && !u.firma_adi && (
                                <span
                                  className="inline-block px-3 py-1 rounded-full text-xs font-medium border bg-orange-100 text-orange-800 border-orange-300"
                                  data-testid={`user-no-firma-${u.id}`}
                                >
                                  Firma atanmamış
                                </span>
                              )}
                            </div>
                            {u.firma_adi && (
                              <p className="mt-2 flex items-center gap-1 text-xs text-gray-600">
                                <Building2 className="h-3 w-3 shrink-0" />
                                <span className="truncate">{u.firma_adi}</span>
                              </p>
                            )}
                          </div>
                          <div className="flex flex-wrap justify-end gap-1">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setKvkkHedef(u)}
                              className="text-indigo-700 hover:bg-indigo-50"
                              title="KVKK onayları"
                              data-testid={`kvkk-user-${u.id}`}
                            >
                              <span className="text-xs">KVKK</span>
                            </Button>
                          {u.id !== user?.id && hesapDurumu(u) !== 'silindi' && (
                            <>
                              {hesapDurumu(u) === 'aktif' && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => handleEditClick(u, 'user')}
                                  className="text-blue-600 hover:text-blue-700 hover:bg-blue-50"
                                >
                                  <span className="text-xs">Düzenle</span>
                                </Button>
                              )}
                              {hesapDurumu(u) === 'aktif' ? (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => islemAc(u, 'pasiflestir')}
                                  className="text-gray-700 hover:bg-gray-100"
                                  title="Pasifleştir"
                                  data-testid={`pasiflestir-user-${u.id}`}
                                >
                                  <Ban className="h-4 w-4" />
                                </Button>
                              ) : (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => islemAc(u, 'aktiflestir')}
                                  className="text-green-700 hover:bg-green-50"
                                  data-testid={`aktiflestir-user-${u.id}`}
                                >
                                  <span className="text-xs">Aktifleştir</span>
                                </Button>
                              )}
                              {hesapDurumu(u) === 'silinmek_uzere' ? (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => islemAc(u, 'silme_iptal')}
                                  className="text-amber-700 hover:bg-amber-50"
                                  data-testid={`silme-iptal-user-${u.id}`}
                                >
                                  <span className="text-xs">Silmeyi iptal</span>
                                </Button>
                              ) : (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => islemAc(u, 'sil')}
                                  className="text-red-600 hover:text-red-700 hover:bg-red-50"
                                  title="Sil (anonimleştir)"
                                  data-testid={`delete-user-${u.id}`}
                                >
                                  <Trash2 className="h-4 w-4" />
                                </Button>
                              )}
                            </>
                          )}
                          </div>
                        </div>
                        {/* Profile Info */}
                        <div className="space-y-1 text-xs text-gray-500">
                          {u.firma_adi && (
                            <p><span className="font-medium">Firma:</span> {u.firma_adi}</p>
                          )}
                          {u.telefon && (
                            <p><span className="font-medium">Telefon:</span> {u.telefon}</p>
                          )}
                          {u.sehir && (
                            <p><span className="font-medium">Şehir:</span> {u.sehir}</p>
                          )}
                          {u.dogum_tarihi && (
                            <p><span className="font-medium">Doğum:</span> {new Date(u.dogum_tarihi).toLocaleDateString('tr-TR')}</p>
                          )}
                          <p><span className="font-medium">Kayıt:</span> {new Date(u.created_at).toLocaleDateString('tr-TR')}</p>
                          {hesapDurumu(u) === 'silinmek_uzere' && u.silme_tarihi && (
                            <p className="text-amber-700"><span className="font-medium">Silinecek:</span> {new Date(u.silme_tarihi).toLocaleDateString('tr-TR')}</p>
                          )}
                        </div>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
        )}

        {/* Kategoriler Section */}
        {activeSection === 'kategoriler' && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
              <div className="flex items-center gap-3">
                <Checkbox
                  checked={selectedKategoriler.length === kategoriler.length && kategoriler.length > 0}
                  onCheckedChange={() => handleSelectAll('kategori')}
                />
                <p className="text-gray-600">{kategoriler.length} kategori {selectedKategoriler.length > 0 && `(${selectedKategoriler.length} seçili)`}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {selectedKategoriler.length > 0 && (
                  <Button
                    variant="destructive"
                    onClick={() => handleBulkDelete('kategori')}
                    data-testid="bulk-delete-categories-button"
                  >
                    <Trash2 className="h-4 w-4 mr-2" />
                    Seçilenleri Sil ({selectedKategoriler.length})
                  </Button>
                )}
                <Button
                  variant="outline"
                  onClick={handleDownloadKategoriTemplate}
                  className="border-green-600 text-green-700 hover:bg-green-50"
                  data-testid="download-category-template-button"
                >
                  <Download className="h-4 w-4 mr-2" />
                  Şablon İndir
                </Button>
                <Button
                  variant="outline"
                  onClick={() => setShowKategoriImportDialog(true)}
                  className="border-emerald-600 text-emerald-700 hover:bg-emerald-50"
                  data-testid="import-categories-button"
                >
                  <Upload className="h-4 w-4 mr-2" />
                  Excel Import
                </Button>
                <Button
                  onClick={() => setShowKategoriDialog(true)}
                  className="bg-gradient-to-r from-blue-700 to-blue-600 hover:from-blue-800 hover:to-blue-700 text-white"
                  data-testid="create-category-button"
                >
                  <Plus className="h-4 w-4 mr-2" />
                  Yeni Kategori
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {kategoriler.map((kat) => (
                <Card key={kat.id} className="card-hover shadow-md" data-testid={`category-card-${kat.id}`}>
                  <CardContent className="p-6">
                    <div className="flex items-start gap-3">
                      <Checkbox
                        checked={selectedKategoriler.includes(kat.id)}
                        onCheckedChange={() => handleToggleSelect(kat.id, 'kategori')}
                        className="mt-1"
                      />
                      <div
                        className="flex-1 cursor-pointer"
                        onClick={() => handleEditClick(kat, 'kategori')}
                      >
                        <div className="flex items-start justify-between">
                          <div className="flex-1">
                            <h3 className="font-semibold text-gray-800 mb-2 hover:text-blue-600">{kat.isim}</h3>
                            {kat.aciklama && (
                              <p className="text-sm text-gray-600 mb-2">{kat.aciklama}</p>
                            )}
                            {kat.alt_kategoriler && kat.alt_kategoriler.length > 0 && (
                              <div className="mt-2">
                                <p className="text-xs text-gray-500 mb-1">Alt Kategoriler:</p>
                                <div className="flex flex-wrap gap-1">
                                  {kat.alt_kategoriler.map((altKat, idx) => (
                                    <span
                                      key={idx}
                                      className="inline-block bg-blue-50 text-blue-700 px-2 py-0.5 rounded text-xs"
                                    >
                                      {altKat}
                                    </span>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                          <div className="flex gap-1">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleEditClick(kat, 'kategori');
                              }}
                              className="text-blue-600 hover:text-blue-700 hover:bg-blue-50"
                            >
                              <span className="text-xs">Düzenle</span>
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteClick(kat, 'kategori');
                              }}
                              className="text-red-600 hover:text-red-700 hover:bg-red-50"
                              data-testid={`delete-category-${kat.id}`}
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
                        </div>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
        )}

        {/* Projeler Section */}
        {activeSection === 'projeler' && (
          <div className="space-y-4">
            <div className="flex justify-between items-center">
              <div className="flex items-center gap-3">
                <Checkbox
                  checked={selectedProjeler.length === projeler.length && projeler.length > 0}
                  onCheckedChange={() => handleSelectAll('proje')}
                />
                <p className="text-gray-600">{projeler.length} proje {selectedProjeler.length > 0 && `(${selectedProjeler.length} seçili)`}</p>
              </div>
              <div className="flex gap-2">
                {selectedProjeler.length > 0 && (
                  <Button
                    variant="destructive"
                    onClick={() => handleBulkDelete('proje')}
                    data-testid="bulk-delete-projects-button"
                  >
                    <Trash2 className="h-4 w-4 mr-2" />
                    Seçilenleri Sil ({selectedProjeler.length})
                  </Button>
                )}
                <Button
                  onClick={() => setShowProjeDialog(true)}
                  className="bg-gradient-to-r from-blue-700 to-blue-600 hover:from-blue-800 hover:to-blue-700 text-white"
                  data-testid="create-project-button"
                >
                  <Plus className="h-4 w-4 mr-2" />
                  Yeni Proje
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {projeler.map((proje) => (
                <Card key={proje.id} className="card-hover shadow-md" data-testid={`project-card-${proje.id}`}>
                  <CardContent className="p-6">
                    <div className="flex items-start gap-3">
                      <Checkbox
                        checked={selectedProjeler.includes(proje.id)}
                        onCheckedChange={() => handleToggleSelect(proje.id, 'proje')}
                        className="mt-1"
                      />
                      <div
                        className="flex-1 cursor-pointer"
                        onClick={() => handleEditClick(proje, 'proje')}
                      >
                        <div className="flex items-start justify-between">
                          <div className="flex-1">
                            <h3 className="font-semibold text-gray-800 mb-1 hover:text-blue-600">{proje.proje_adi}</h3>
                            {proje.firma_adi && (
                              <p className="text-sm text-indigo-600 font-medium mb-2">🏢 {proje.firma_adi}</p>
                            )}
                            {proje.proje_kodu && (
                              <p className="text-xs text-blue-600 mb-1 font-mono">{proje.proje_kodu}</p>
                            )}
                            {proje.durum && (
                              <span className={`inline-block px-2 py-0.5 rounded text-xs font-medium mb-2 ${proje.durum === 'Aktif' ? 'bg-green-100 text-green-800' :
                                proje.durum === 'Tamamlandı' ? 'bg-blue-100 text-blue-800' :
                                  proje.durum === 'Askıda' ? 'bg-yellow-100 text-yellow-800' :
                                    'bg-gray-100 text-gray-800'
                                }`}>
                                {proje.durum}
                              </span>
                            )}
                            {proje.lokasyon && (
                              <p className="text-xs text-gray-500 mb-1">📍 {proje.lokasyon}</p>
                            )}
                            {proje.aciklama && (
                              <p className="text-sm text-gray-600 mb-2">{proje.aciklama}</p>
                            )}
                            <p className="text-xs text-gray-500 mt-2">
                              {new Date(proje.created_at).toLocaleDateString('tr-TR')}
                            </p>
                          </div>
                          <div className="flex gap-1">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleEditClick(proje, 'proje');
                              }}
                              className="text-blue-600 hover:text-blue-700 hover:bg-blue-50"
                            >
                              <span className="text-xs">Düzenle</span>
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteClick(proje, 'proje');
                              }}
                              className="text-red-600 hover:text-red-700 hover:bg-red-50"
                              data-testid={`delete-project-${proje.id}`}
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
                        </div>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
        )}

        {/* İskele Bileşen Adları Section */}
        {activeSection === 'bilesen-adlari' && (
          <div className="space-y-4">
            <div className="flex justify-between items-center flex-wrap gap-2">
              <h2 className="text-xl font-semibold">İskele Bileşen Adları</h2>
              <div className="flex gap-2 flex-wrap">
                <Button
                  variant="outline"
                  onClick={handleDownloadBilesenTemplate}
                  className="border-emerald-500 text-emerald-700 hover:bg-emerald-50"
                >
                  <Download className="h-4 w-4 mr-2" />
                  Şablon İndir
                </Button>
                <Button
                  variant="outline"
                  onClick={() => {
                    setBulkBilesenFile(null);
                    setBulkBilesenResult(null);
                    setBulkBilesenRows([{ bilesen_adi: '', seri_no: '', aciklama: '' }]);
                    setShowBulkBilesenDialog(true);
                  }}
                  className="border-blue-500 text-blue-700 hover:bg-blue-50"
                >
                  <Upload className="h-4 w-4 mr-2" />
                  Toplu Bileşen Ekle
                </Button>
                <Button onClick={() => {
                  setEditMode(false);
                  setEditingItem(null);
                  setShowBilesenAdiDialog(true);
                }}>
                  <Plus className="h-4 w-4 mr-2" />
                  Yeni Bileşen Adı Ekle
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {iskeleBilesenAdlari.map((item) => (
                <Card key={item.id} className="hover:shadow-lg transition-shadow">
                  <CardContent className="pt-6">
                    <div className="flex items-start justify-between mb-4">
                      <div className="flex-1">
                        <h3 className="font-semibold text-lg text-gray-800">{item.bilesen_adi}</h3>
                        {item.seri_no && (
                          <p className="text-xs text-blue-700 font-mono mt-1">Seri No: {item.seri_no}</p>
                        )}
                        {item.aciklama && (
                          <p className="text-sm text-gray-600 mt-1">{item.aciklama}</p>
                        )}
                      </div>
                    </div>
                    <div className="flex gap-2 justify-end">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleEditClick(item, 'bilesen_adi')}
                        className="text-blue-600 hover:bg-blue-50"
                      >
                        Düzenle
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleDeleteClick(item, 'bilesen_adi')}
                        className="text-red-600 hover:bg-red-50"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
        )}

        {/* Kalibrasyon Section */}
        {activeSection === 'kalibrasyon' && (
          <div className="space-y-4">
            <div className="flex justify-between items-center">
              <p className="text-gray-600">{kalibrasyonCihazlari.length} ölçüm cihazı</p>
              <Button
                onClick={() => {
                  setEditMode(false);
                  setEditingItem(null);
                  setNewKalibrasyon({ cihaz_adi: '', seri_no: '', kalibrasyon_tarihi: '' });
                  setShowKalibrasyonDialog(true);
                }}
                className="bg-gradient-to-r from-teal-600 to-cyan-700 hover:from-teal-700 hover:to-cyan-800 text-white"
                data-testid="add-calibration-button"
              >
                <Plus className="h-4 w-4 mr-2" />
                Ölçüm Cihazı Ekle
              </Button>
            </div>

            <div className="grid gap-3">
              {kalibrasyonCihazlari.length === 0 ? (
                <div className="text-center py-8 text-gray-500">
                  <Gauge className="h-12 w-12 mx-auto mb-2 text-gray-300" />
                  <p>Henüz ölçüm cihazı eklenmemiş</p>
                </div>
              ) : (
                kalibrasyonCihazlari.map((cihaz) => (
                  <Card key={cihaz.id} className="hover:shadow-md transition-shadow">
                    <CardContent className="p-4">
                      <div className="flex items-center justify-between">
                        <div className="flex-1">
                          <div className="flex items-center gap-3">
                            <div className="h-10 w-10 rounded-lg bg-gradient-to-br from-teal-500 to-cyan-600 flex items-center justify-center">
                              <Gauge className="h-5 w-5 text-white" />
                            </div>
                            <div>
                              <h3 className="font-semibold text-gray-800">{cihaz.cihaz_adi}</h3>
                              <p className="text-sm text-gray-500">Seri No: {cihaz.seri_no}</p>
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-4">
                          <div className="text-right">
                            <p className="text-xs text-gray-500">Kalibrasyon Tarihi</p>
                            <p className="text-sm font-medium text-teal-600">{cihaz.kalibrasyon_tarihi}</p>
                          </div>
                          <div className="flex gap-1">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleEditClick(cihaz, 'kalibrasyon')}
                              className="text-blue-600 hover:text-blue-800 hover:bg-blue-50"
                            >
                              Düzenle
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleDeleteKalibrasyon(cihaz.id)}
                              className="text-red-600 hover:text-red-800 hover:bg-red-50"
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                ))
              )}
            </div>
          </div>
        )}
      </div>

      {/* Create User Dialog */}
      <Dialog open={showUserDialog} onOpenChange={(open) => !open && handleCloseDialog('user')}>
        <DialogContent data-testid="create-user-dialog">
          <DialogHeader>
            <DialogTitle>{editMode ? 'Kullanıcı Düzenle' : 'Yeni Kullanıcı Oluştur'}</DialogTitle>
            <DialogDescription>
              {editMode ? 'Kullanıcı bilgilerini güncelleyin' : 'Sisteme yeni bir kullanıcı ekleyin'}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="user-username">Kullanıcı Adı</Label>
              <Input
                id="user-username"
                type="text"
                placeholder="kullaniciadi"
                autoComplete="off"
                value={newUser.username}
                onChange={(e) => setNewUser({ ...newUser, username: e.target.value })}
                data-testid="user-username-input"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="user-email">Email</Label>
              <Input
                id="user-email"
                type="email"
                placeholder="kullanici@email.com"
                autoComplete="off"
                value={newUser.email}
                onChange={(e) => setNewUser({ ...newUser, email: e.target.value })}
                data-testid="user-email-input"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="user-password">
                Şifre {editMode && <span className="text-xs text-gray-500">(Değiştirmek istemiyorsanız boş bırakın)</span>}
              </Label>
              <div className="relative">
                <Input
                  id="user-password"
                  name="admin-user-new-password"
                  autoComplete="new-password"
                  type={showPassword ? "text" : "password"}
                  placeholder="••••••••"
                  value={newUser.password}
                  onChange={(e) => setNewUser({ ...newUser, password: e.target.value })}
                  data-testid="user-password-input"
                  className="pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-700"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="user-password-confirm">
                Şifre Tekrar {editMode && <span className="text-xs text-gray-500">(Şifre boşsa değişmez)</span>}
              </Label>
              <div className="relative">
                <Input
                  id="user-password-confirm"
                  name="admin-user-new-password-confirm"
                  autoComplete="new-password"
                  type={showPasswordConfirm ? "text" : "password"}
                  placeholder="••••••••"
                  value={newUser.password_confirm}
                  onChange={(e) => setNewUser({ ...newUser, password_confirm: e.target.value })}
                  data-testid="user-password-confirm-input"
                  className="pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowPasswordConfirm(!showPasswordConfirm)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-700"
                >
                  {showPasswordConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="user-role">Rol</Label>
              <Select value={newUser.role} onValueChange={(value) => setNewUser({ ...newUser, role: value })}>
                <SelectTrigger data-testid="user-role-select">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {roller.length === 0 && (
                    <>
                      <SelectItem value="viewer">Görüntüleyici</SelectItem>
                      <SelectItem value="inspector">Müfettiş</SelectItem>
                    </>
                  )}
                  {roller.map((r) => (
                    <SelectItem key={r.id} value={r.id}>{r.ad}</SelectItem>
                  ))}
                  <SelectItem value="admin">Platform Yöneticisi</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {yetkiliRolSecili && (
              <fieldset className="space-y-3 rounded-lg border border-blue-200 bg-blue-50/40 p-3" data-testid="user-yetkili-bilgileri">
                <legend className="px-1 text-sm font-semibold text-blue-900">Periyodik kontrol yetkilisi bilgileri</legend>
                <p className="text-xs text-gray-600">
                  {editingItem?.yetkili_bekleyen
                    ? 'Kullanıcı bu bilgileri henüz girmedi. Siz girebilir ya da boş bırakıp kullanıcının girmesini bekleyebilirsiniz.'
                    : 'Şimdi girebilirsiniz. Boş bırakırsanız kullanıcıya bildirim gider ve uygulamayı açtığında bu bilgileri girmesi zorunlu olur.'}
                </p>
                <YetkiliBilgiAlanlari deger={newUser.yetkili_bilgileri} onChange={(v) => setNewUser({ ...newUser, yetkili_bilgileri: v })} onek="admin-yb" />
              </fieldset>
            )}
            <div className="space-y-2">
              <Label htmlFor="user-firma">
                Firma {userFirmaRequired && <span className="text-red-600">*</span>}
              </Label>
              <FirmaSelect
                value={newUser.firma_adi || ''}
                onChange={(v) => setNewUser({ ...newUser, firma_adi: v })}
                firmalar={firmalar}
                required={userFirmaRequired}
              />
              {!userFirmaRequired && (
                <p className="text-xs text-gray-500">Platform Yöneticisi tüm firmaların verilerini görür; firma isteğe bağlıdır.</p>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => handleCloseDialog('user')} data-testid="cancel-user-button">
              İptal
            </Button>
            <Button onClick={handleCreateUser} disabled={userFirmaMissing} data-testid="submit-user-button">
              {editMode ? 'Güncelle' : 'Oluştur'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Create Kategori Dialog */}
      <Dialog open={showKategoriDialog} onOpenChange={setShowKategoriDialog}>
        <DialogContent data-testid="create-category-dialog">
          <DialogHeader>
            <DialogTitle>{editMode ? 'Kategori Düzenle' : 'Yeni Kategori Oluştur'}</DialogTitle>
            <DialogDescription>
              Raporlar için yeni bir kategori ekleyin
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="kategori-isim">Kategori Adı *</Label>
              <Input
                id="kategori-isim"
                placeholder="Örn: Vinç"
                value={newKategori.isim}
                onChange={(e) => setNewKategori({ ...newKategori, isim: e.target.value })}
                data-testid="category-name-input"
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="kategori-aciklama">Açıklama (Opsiyonel)</Label>
              <Input
                id="kategori-aciklama"
                placeholder="Kategori açıklaması"
                value={newKategori.aciklama}
                onChange={(e) => setNewKategori({ ...newKategori, aciklama: e.target.value })}
                data-testid="category-description-input"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="alt-kategoriler">Alt Kategoriler (Opsiyonel)</Label>
              <div className="flex gap-2">
                <Input
                  id="alt-kategoriler"
                  placeholder="Alt kategori girin"
                  value={altKategoriInput}
                  onChange={(e) => setAltKategoriInput(e.target.value)}
                  onKeyPress={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      if (altKategoriInput.trim()) {
                        setNewKategori({
                          ...newKategori,
                          alt_kategoriler: [...newKategori.alt_kategoriler, altKategoriInput.trim()]
                        });
                        setAltKategoriInput('');
                      }
                    }
                  }}
                  data-testid="alt-category-input"
                />
                <Button
                  type="button"
                  onClick={() => {
                    if (altKategoriInput.trim()) {
                      setNewKategori({
                        ...newKategori,
                        alt_kategoriler: [...newKategori.alt_kategoriler, altKategoriInput.trim()]
                      });
                      setAltKategoriInput('');
                    }
                  }}
                  data-testid="add-alt-category-button"
                >
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
              {newKategori.alt_kategoriler.length > 0 && (
                <div className="flex flex-wrap gap-2 mt-2">
                  {newKategori.alt_kategoriler.map((altKat, index) => (
                    <div
                      key={index}
                      className="flex items-center gap-1 bg-blue-100 text-blue-800 px-3 py-1 rounded-full text-sm"
                    >
                      <span>{altKat}</span>
                      <button
                        type="button"
                        onClick={() => {
                          setNewKategori({
                            ...newKategori,
                            alt_kategoriler: newKategori.alt_kategoriler.filter((_, i) => i !== index)
                          });
                        }}
                        className="hover:text-blue-900"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowKategoriDialog(false)} data-testid="cancel-category-button">
              İptal
            </Button>
            <Button onClick={handleCreateKategori} data-testid="submit-category-button">
              {editMode ? 'Güncelle' : 'Oluştur'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Kategori Excel Import Dialog */}
      <Dialog open={showKategoriImportDialog} onOpenChange={setShowKategoriImportDialog}>
        <DialogContent data-testid="import-category-dialog">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FileSpreadsheet className="h-5 w-5 text-emerald-600" />
              Kategorileri Excel'den İçe Aktar
            </DialogTitle>
            <DialogDescription>
              Excel dosyası ile toplu kategori ekleyin. Mevcut kategoriler güncellenmez, sadece yeniler eklenir.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
              <h4 className="font-medium text-blue-800 mb-2">Şablon Formatı</h4>
              <ul className="text-sm text-blue-700 space-y-1">
                <li>• <strong>Kategori Adı*</strong> - Zorunlu alan</li>
                <li>• <strong>Alt Kategoriler</strong> - Virgülle ayrılmış (Vinç, Forklift, Platform)</li>
                <li>• <strong>Açıklama</strong> - Opsiyonel</li>
              </ul>
              <Button
                variant="link"
                className="text-blue-600 p-0 h-auto mt-2"
                onClick={handleDownloadKategoriTemplate}
              >
                <Download className="h-4 w-4 mr-1" />
                Örnek şablonu indir
              </Button>
            </div>

            <div className="space-y-2">
              <Label htmlFor="kategori-file">Excel Dosyası Seçin</Label>
              <Input
                id="kategori-file"
                type="file"
                accept=".xlsx,.xls"
                onChange={(e) => setKategoriImportFile(e.target.files[0])}
                data-testid="category-import-file-input"
              />
              {kategoriImportFile && (
                <p className="text-sm text-gray-600">
                  Seçilen dosya: {kategoriImportFile.name}
                </p>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button 
              variant="outline" 
              onClick={() => {
                setShowKategoriImportDialog(false);
                setKategoriImportFile(null);
              }}
              disabled={kategoriImporting}
            >
              İptal
            </Button>
            <Button 
              onClick={handleKategoriImport}
              disabled={!kategoriImportFile || kategoriImporting}
              className="bg-emerald-600 hover:bg-emerald-700"
              data-testid="submit-category-import-button"
            >
              {kategoriImporting ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  İçe Aktarılıyor...
                </>
              ) : (
                <>
                  <Upload className="h-4 w-4 mr-2" />
                  İçe Aktar
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Create Proje Dialog */}
      <Dialog open={showProjeDialog} onOpenChange={setShowProjeDialog}>
        <DialogContent className="max-w-3xl" data-testid="create-project-dialog">
          <DialogHeader>
            <DialogTitle>{editMode ? 'Proje Düzenle' : 'Yeni Proje Oluştur'}</DialogTitle>
            <DialogDescription>
              Raporlar için yeni bir proje ekleyin
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="proje-adi">Proje Adı *</Label>
                <Input
                  id="proje-adi"
                  placeholder="Örn: Ankara Konut Projesi"
                  value={newProje.proje_adi}
                  onChange={(e) => setNewProje({ ...newProje, proje_adi: e.target.value })}
                  data-testid="project-name-input"
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="firma-adi">Firma Adı *</Label>
                <Input
                  id="firma-adi"
                  placeholder="Örn: ABC İnşaat Ltd."
                  value={newProje.firma_adi}
                  onChange={(e) => setNewProje({ ...newProje, firma_adi: e.target.value })}
                  data-testid="project-company-input"
                  required
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="proje-kodu">Proje Kodu *</Label>
                <Input
                  id="proje-kodu"
                  placeholder="Örn: PRJ-2025-001"
                  value={newProje.proje_kodu}
                  onChange={(e) => setNewProje({ ...newProje, proje_kodu: e.target.value })}
                  data-testid="project-code-input"
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="proje-lokasyon">Lokasyon</Label>
                <Input
                  id="proje-lokasyon"
                  placeholder="Proje lokasyonu"
                  value={newProje.lokasyon}
                  onChange={(e) => setNewProje({ ...newProje, lokasyon: e.target.value })}
                  data-testid="project-location-input"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="baslangic-tarihi">Başlangıç Tarihi</Label>
                <Input
                  id="baslangic-tarihi"
                  type="date"
                  value={newProje.baslangic_tarihi}
                  onChange={(e) => setNewProje({ ...newProje, baslangic_tarihi: e.target.value })}
                  data-testid="project-start-date-input"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="bitis-tarihi">Bitiş Tarihi</Label>
                <Input
                  id="bitis-tarihi"
                  type="date"
                  value={newProje.bitis_tarihi}
                  onChange={(e) => setNewProje({ ...newProje, bitis_tarihi: e.target.value })}
                  data-testid="project-end-date-input"
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="proje-durum">Durum</Label>
              <Select value={newProje.durum} onValueChange={(value) => setNewProje({ ...newProje, durum: value })}>
                <SelectTrigger data-testid="project-status-select">
                  <SelectValue placeholder="Durum seçin" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Aktif">Aktif</SelectItem>
                  <SelectItem value="Tamamlandı">Tamamlandı</SelectItem>
                  <SelectItem value="Askıda">Askıda</SelectItem>
                  <SelectItem value="İptal">İptal</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="proje-aciklama">Açıklama</Label>
              <Textarea
                id="proje-aciklama"
                placeholder="Proje hakkında detaylı açıklama"
                value={newProje.aciklama}
                onChange={(e) => setNewProje({ ...newProje, aciklama: e.target.value })}
                data-testid="project-description-input"
                rows={3}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowProjeDialog(false)} data-testid="cancel-project-button">
              İptal
            </Button>
            <Button onClick={handleCreateProje} data-testid="submit-project-button">
              {editMode ? 'Güncelle' : 'Oluştur'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* İskele Bileşen Adı Dialog */}
      <Dialog open={showBilesenAdiDialog} onOpenChange={() => handleCloseDialog('bilesen_adi')}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editMode ? 'Bileşen Adı Düzenle' : 'Yeni Bileşen Adı Ekle'}</DialogTitle>
            <DialogDescription>
              {editMode ? 'İskele bileşen adını güncelleyin.' : 'Yeni bir iskele bileşen adı oluşturun.'}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="bilesen_adi">Bileşen Adı *</Label>
              <Input
                id="bilesen_adi"
                placeholder="Örn: Çelik Direk, İskele Borusu, vb."
                value={newBilesenAdi.bilesen_adi}
                onChange={(e) => setNewBilesenAdi({ ...newBilesenAdi, bilesen_adi: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="aciklama">Açıklama</Label>
              <Textarea
                id="aciklama"
                placeholder="Bileşen hakkında açıklama (opsiyonel)"
                value={newBilesenAdi.aciklama}
                onChange={(e) => setNewBilesenAdi({ ...newBilesenAdi, aciklama: e.target.value })}
                rows={3}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => handleCloseDialog('bilesen_adi')}>
              İptal
            </Button>
            <Button onClick={handleCreateBilesenAdi}>
              {editMode ? 'Güncelle' : 'Oluştur'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Toplu Bileşen Adı Ekle Dialog */}
      <Dialog open={showBulkBilesenDialog} onOpenChange={setShowBulkBilesenDialog}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Upload className="h-5 w-5 text-blue-600" />
              Toplu Bileşen Adı Ekle
            </DialogTitle>
            <DialogDescription>
              Excel şablonu indirip doldurun veya aşağıdan elle satır satır ekleyin.
              Aynı bileşen adı varsa otomatik atlanır.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            {/* Şablon İndir & Excel Yükle */}
            <div className="bg-blue-50 border border-blue-200 rounded-lg p-4 space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2">
                  <FileSpreadsheet className="h-5 w-5 text-blue-700" />
                  <span className="font-semibold text-blue-900">1) Excel ile Toplu Yükleme</span>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={handleDownloadBilesenTemplate}
                  className="border-emerald-500 text-emerald-700 hover:bg-emerald-50"
                >
                  <Download className="h-4 w-4 mr-1" /> Şablon İndir
                </Button>
              </div>
              <p className="text-xs text-blue-800">
                Şablon sütunları: <b>Sıra No</b>, <b>Ekipman Adı</b> (zorunlu), <b>Seri No</b>, <b>Açıklama</b>.
              </p>
              <div className="flex items-center gap-2">
                <Input
                  type="file"
                  accept=".xlsx,.xls"
                  onChange={(e) => setBulkBilesenFile(e.target.files?.[0] || null)}
                  className="flex-1"
                />
                <Button
                  onClick={handleBulkBilesenUpload}
                  disabled={!bulkBilesenFile || bulkBilesenLoading}
                  className="bg-blue-600 hover:bg-blue-700"
                >
                  {bulkBilesenLoading ? (
                    <Loader2 className="h-4 w-4 animate-spin mr-1" />
                  ) : (
                    <Upload className="h-4 w-4 mr-1" />
                  )}
                  Yükle
                </Button>
              </div>
            </div>

            {/* Manuel Toplu Satır Girişi */}
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2">
                  <Plus className="h-5 w-5 text-slate-700" />
                  <span className="font-semibold text-slate-800">2) Manuel Satır Satır Ekle</span>
                </div>
                <Button size="sm" variant="outline" onClick={addBulkRow}>
                  <Plus className="h-4 w-4 mr-1" /> Satır Ekle
                </Button>
              </div>
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                <div className="grid grid-cols-12 gap-2 text-xs font-medium text-slate-600 px-1">
                  <div className="col-span-1">#</div>
                  <div className="col-span-5">Ekipman Adı *</div>
                  <div className="col-span-3">Seri No</div>
                  <div className="col-span-2">Açıklama</div>
                  <div className="col-span-1"></div>
                </div>
                {bulkBilesenRows.map((row, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                    <div className="col-span-1 text-sm text-slate-500 text-center">{idx + 1}</div>
                    <Input
                      className="col-span-5"
                      placeholder="Örn: AR DİKME LW 2.00 M"
                      value={row.bilesen_adi}
                      onChange={(e) => updateBulkRow(idx, 'bilesen_adi', e.target.value)}
                    />
                    <Input
                      className="col-span-3"
                      placeholder="2617200"
                      value={row.seri_no}
                      onChange={(e) => updateBulkRow(idx, 'seri_no', e.target.value)}
                    />
                    <Input
                      className="col-span-2"
                      placeholder="(opsiyonel)"
                      value={row.aciklama}
                      onChange={(e) => updateBulkRow(idx, 'aciklama', e.target.value)}
                    />
                    <Button
                      size="icon"
                      variant="ghost"
                      className="col-span-1 text-red-600 hover:bg-red-50"
                      onClick={() => removeBulkRow(idx)}
                      disabled={bulkBilesenRows.length === 1}
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  </div>
                ))}
              </div>
              <div className="flex justify-end">
                <Button
                  onClick={handleBulkBilesenManual}
                  disabled={bulkBilesenLoading}
                  className="bg-slate-700 hover:bg-slate-800"
                >
                  {bulkBilesenLoading ? (
                    <Loader2 className="h-4 w-4 animate-spin mr-1" />
                  ) : (
                    <Save className="h-4 w-4 mr-1" />
                  )}
                  Tümünü Kaydet
                </Button>
              </div>
            </div>

            {/* Sonuç */}
            {bulkBilesenResult && (
              <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-3">
                <div className="flex items-center gap-2 mb-2">
                  <Check className="h-5 w-5 text-emerald-700" />
                  <span className="font-semibold text-emerald-900">Sonuç</span>
                </div>
                <ul className="text-sm text-emerald-900 space-y-1">
                  <li><b>{bulkBilesenResult.added}</b> bileşen eklendi.</li>
                  <li>{bulkBilesenResult.skipped_existing ?? 0} kayıt zaten mevcut, atlandı.</li>
                  <li>{bulkBilesenResult.skipped_empty ?? 0} boş satır atlandı.</li>
                  {bulkBilesenResult.failed_rows && bulkBilesenResult.failed_rows.length > 0 && (
                    <li className="text-rose-700">
                      {bulkBilesenResult.failed_rows.length} satır hata verdi.
                    </li>
                  )}
                </ul>
              </div>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setShowBulkBilesenDialog(false)}>
              Kapat
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Kalibrasyon Cihazı Dialog */}
      <Dialog open={showKalibrasyonDialog} onOpenChange={() => handleCloseDialog('kalibrasyon')}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editMode ? 'Ölçüm Cihazı Düzenle' : 'Yeni Ölçüm Cihazı Ekle'}</DialogTitle>
            <DialogDescription>
              {editMode ? 'Ölçüm cihazı bilgilerini güncelleyin.' : 'Yeni bir ölçüm cihazı ekleyin.'}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="cihaz_adi">Cihaz Adı *</Label>
              <Input
                id="cihaz_adi"
                placeholder="Örn: Kumpas, Termometre, vb."
                value={newKalibrasyon.cihaz_adi}
                onChange={(e) => setNewKalibrasyon({ ...newKalibrasyon, cihaz_adi: e.target.value })}
                data-testid="calibration-name-input"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="seri_no">Seri No *</Label>
              <Input
                id="seri_no"
                placeholder="Cihaz seri numarası"
                value={newKalibrasyon.seri_no}
                onChange={(e) => setNewKalibrasyon({ ...newKalibrasyon, seri_no: e.target.value })}
                data-testid="calibration-serial-input"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="kalibrasyon_tarihi">Kalibrasyon Tarihi *</Label>
              <Input
                id="kalibrasyon_tarihi"
                type="date"
                value={newKalibrasyon.kalibrasyon_tarihi}
                onChange={(e) => setNewKalibrasyon({ ...newKalibrasyon, kalibrasyon_tarihi: e.target.value })}
                data-testid="calibration-date-input"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => handleCloseDialog('kalibrasyon')}>
              İptal
            </Button>
            <Button onClick={handleCreateKalibrasyon} className="bg-gradient-to-r from-teal-600 to-cyan-700 text-white">
              {editMode ? 'Güncelle' : 'Kaydet'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <AlertDialog open={confirmFirmaChange} onOpenChange={setConfirmFirmaChange}>
        <AlertDialogContent data-testid="confirm-firma-change-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <Building2 className="h-5 w-5 text-amber-600" />
              Firma Değişikliği
            </AlertDialogTitle>
            <AlertDialogDescription>
              Bu kullanıcı artık yalnızca <strong>{(newUser.firma_adi || '').trim()}</strong> verilerini görecek. Devam edilsin mi?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="cancel-firma-change-button">Vazgeç</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => { setConfirmFirmaChange(false); submitUser(); }}
              data-testid="confirm-firma-change-button"
            >
              Devam Et
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <KvkkOnaylariDialog kullanici={kvkkHedef} onKapat={() => setKvkkHedef(null)} />

      <KullaniciIslemDialog
        open={!!islemHedef}
        onOpenChange={(o) => { if (!o) { setIslemHedef(null); setIslemTur(null); } }}
        hedef={islemHedef}
        islem={islemTur}
        onDone={fetchUsers}
      />

      <AlertDialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <AlertCircle className="h-5 w-5 text-red-600" />
              {deleteType === 'user' ? 'Kullanıcıyı Sil' : deleteType === 'kategori' ? 'Kategoriyi Sil' : 'Projeyi Sil'}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {deleteType === 'user'
                ? `${deleteItem?.email} kullanıcısını silmek istediğinizden emin misiniz?`
                : deleteType === 'kategori'
                  ? `${deleteItem?.isim} kategorisini silmek istediğinizden emin misiniz? Bu kategoriye ait raporlar etkilenmeyecektir.`
                  : `${deleteItem?.proje_adi} projesini silmek istediğinizden emin misiniz?`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="cancel-delete-dialog-button">İptal</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteConfirm}
              className="bg-red-600 hover:bg-red-700"
              data-testid="confirm-delete-dialog-button"
            >
              Sil
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Admin Message Dialog */}
      <Dialog open={showMessageDialog} onOpenChange={setShowMessageDialog}>
        <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-hidden flex flex-col">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Send className="h-5 w-5 text-blue-600" />
              İleti Oluştur
            </DialogTitle>
            <DialogDescription>
              Seçtiğiniz kullanıcılara anlık bildirim gönderin
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4 overflow-y-auto flex-1">
            <div className="space-y-2">
              <Label htmlFor="message-title">Başlık</Label>
              <Input
                id="message-title"
                placeholder="Mesaj başlığı (opsiyonel)"
                value={messageTitle}
                onChange={(e) => setMessageTitle(e.target.value)}
              />
            </div>
            
            <div className="space-y-2">
              <Label htmlFor="message-content">Mesaj İçeriği *</Label>
              <Textarea
                id="message-content"
                placeholder="Mesajınızı buraya yazın..."
                value={messageContent}
                onChange={(e) => setMessageContent(e.target.value)}
                rows={4}
                className="resize-none"
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>Alıcılar * ({selectedRecipients.length} seçili)</Label>
                <Button
                  variant="link"
                  className="text-sm p-0 h-auto"
                  onClick={toggleAllRecipients}
                >
                  {selectedRecipients.length === allUsersForMessage.length ? 'Tümünü Kaldır' : 'Tümünü Seç'}
                </Button>
              </div>
              <div className="border rounded-lg max-h-40 overflow-y-auto">
                {allUsersForMessage.length === 0 ? (
                  <div className="p-4 text-center text-gray-500 text-sm">
                    Kullanıcı bulunamadı
                  </div>
                ) : (
                  allUsersForMessage.map((u) => (
                    <div
                      key={u.id}
                      onClick={() => toggleRecipient(u.id)}
                      className={`flex items-center gap-3 px-3 py-2 cursor-pointer hover:bg-gray-50 border-b last:border-b-0 ${
                        selectedRecipients.includes(u.id) ? 'bg-blue-50' : ''
                      }`}
                    >
                      <div className={`w-5 h-5 rounded border flex items-center justify-center ${
                        selectedRecipients.includes(u.id) 
                          ? 'bg-blue-600 border-blue-600' 
                          : 'border-gray-300'
                      }`}>
                        {selectedRecipients.includes(u.id) && (
                          <Check className="h-3 w-3 text-white" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-gray-800 truncate">
                          {u.username || u.email?.split('@')[0]}
                        </p>
                        <p className="text-xs text-gray-500 truncate">{u.email}</p>
                      </div>
                      <span className={`shrink-0 whitespace-nowrap text-xs px-2 py-0.5 rounded ${
                        u.role === 'admin' 
                          ? 'bg-purple-100 text-purple-700' 
                          : u.role === 'inspector' 
                            ? 'bg-blue-100 text-blue-700' 
                            : 'bg-gray-100 text-gray-700'
                      }`}>
                        {u.rol_adi || (u.role === 'admin' ? 'Platform Yöneticisi' : u.role === 'inspector' ? 'Müfettiş' : 'Görüntüleyici')}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setShowMessageDialog(false);
                setMessageTitle('');
                setMessageContent('');
                setSelectedRecipients([]);
              }}
              disabled={sendingMessage}
            >
              İptal
            </Button>
            <Button
              onClick={handleSendAdminMessage}
              disabled={sendingMessage || !messageContent.trim() || selectedRecipients.length === 0}
              className="bg-blue-600 hover:bg-blue-700"
            >
              {sendingMessage ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Gönderiliyor...
                </>
              ) : (
                <>
                  <Send className="h-4 w-4 mr-2" />
                  Gönder ({selectedRecipients.length})
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Layout >
  );
};

export default AdminPanel;