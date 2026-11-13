import React, { useState, useEffect, useRef } from 'react';
import { cachedGet } from '@/services/offlineReadApi';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardContent } from '@/components/ui/card';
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
import Layout from '@/components/Layout';
import DragDropImageUpload from '@/components/DragDropImageUpload';
import { toast } from 'sonner';
import api from '@/utils/api';
import { Megaphone, Plus, Edit, Trash2, Loader2, User, Calendar, Link as LinkIcon, ExternalLink } from 'lucide-react';
import LinkPreview from '@/components/LinkPreview';

const formatDate = (dateStr) => {
  if (!dateStr) return '';
  const date = new Date(dateStr);
  return date.toLocaleDateString('tr-TR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const DuyuruModal = ({ open, onClose, onSuccess, editData }) => {
  const [saving, setSaving] = useState(false);
  const [baslik, setBaslik] = useState('');
  const [metin, setMetin] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [medya, setMedya] = useState([]);

  useEffect(() => {
    if (open) {
      setBaslik(editData?.baslik || '');
      setMetin(editData?.metin || '');
      setLinkUrl(editData?.link || '');
      setMedya(editData?.medya || []);
    }
  }, [open, editData]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!baslik.trim() || !metin.trim()) {
      toast.error('Başlık ve metin alanları zorunludur');
      return;
    }
    // Basit URL doğrulaması (opsiyonel alan)
    const cleanedLink = (linkUrl || '').trim();
    if (cleanedLink && !/^https?:\/\//i.test(cleanedLink)) {
      toast.error("Bağlantı 'http://' veya 'https://' ile başlamalı");
      return;
    }

    setSaving(true);
    try {
      const payload = { baslik, metin, link: cleanedLink || null, medya };
      if (editData) {
        await api.put(`/duyurular/${editData.id}`, payload);
        toast.success('Duyuru güncellendi');
      } else {
        await api.post('/duyurular', payload);
        toast.success('Duyuru yayınlandı');
      }
      onSuccess();
      onClose();
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Duyuru kaydedilemedi');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Megaphone className="h-6 w-6 text-orange-600" />
            {editData ? 'Duyuruyu Düzenle' : 'Yeni Duyuru'}
          </DialogTitle>
          <DialogDescription>
            {editData
              ? 'Duyuru içeriğini güncelleyin.'
              : 'Tüm kullanıcıların göreceği yeni bir duyuru yayınlayın.'}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="duyuru-baslik">
              Başlık <span className="text-red-500">*</span>
            </Label>
            <Input
              id="duyuru-baslik"
              value={baslik}
              onChange={(e) => setBaslik(e.target.value)}
              placeholder="Duyuru başlığı"
              data-testid="duyuru-baslik-input"
              required
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="duyuru-metin">
              Metin <span className="text-red-500">*</span>
            </Label>
            <Textarea
              id="duyuru-metin"
              value={metin}
              onChange={(e) => setMetin(e.target.value)}
              placeholder="Duyuru içeriğini yazın..."
              rows={6}
              data-testid="duyuru-metin-input"
              required
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="duyuru-link" className="flex items-center gap-1.5">
              <LinkIcon className="h-4 w-4 text-blue-600" />
              Bağlantı (URL) <span className="text-xs text-gray-400 font-normal">— opsiyonel</span>
            </Label>
            <Input
              id="duyuru-link"
              type="url"
              value={linkUrl}
              onChange={(e) => setLinkUrl(e.target.value)}
              placeholder="https://ornek.com/detay"
              data-testid="duyuru-link-input"
            />
            <p className="text-xs text-gray-500">Duyuru kartında bir önizleme kutusu olarak gösterilecek.</p>
          </div>

          <DragDropImageUpload
            images={medya}
            onChange={setMedya}
            maxImages={5}
            label="Duyuru Görselleri"
          />

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
              İptal
            </Button>
            <Button
              type="submit"
              disabled={saving}
              className="bg-orange-600 hover:bg-orange-700"
              data-testid="duyuru-submit-button"
            >
              {saving ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Kaydediliyor...
                </>
              ) : editData ? (
                'Güncelle'
              ) : (
                'Yayınla'
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

const Duyurular = () => {
  const [duyurular, setDuyurular] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editData, setEditData] = useState(null);
  const [deleteDialog, setDeleteDialog] = useState({ open: false, duyuru: null });
  const [lightboxImage, setLightboxImage] = useState(null);
  const user = useRef(JSON.parse(localStorage.getItem('user') || '{}')).current;
  const isAdmin = user.role === 'admin';

  const fetchDuyurular = async () => {
    try {
      const result = await cachedGet('/api/duyurular');
      setDuyurular(result.data);
    } catch (error) {
      // sessiz: cachedGet fallback
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDuyurular();
  }, []);

  const handleDelete = async () => {
    try {
      await api.delete(`/duyurular/${deleteDialog.duyuru.id}`);
      toast.success('Duyuru silindi');
      setDeleteDialog({ open: false, duyuru: null });
      fetchDuyurular();
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Duyuru silinemedi');
    }
  };

  return (
    <Layout>
      <div className="max-w-3xl mx-auto space-y-6 animate-fade-in" data-testid="duyurular-page">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 bg-gradient-to-br from-orange-500 to-amber-600 rounded-xl flex items-center justify-center shadow-md">
              <Megaphone className="h-6 w-6 text-white" />
            </div>
            <div>
              <h1 className="text-2xl sm:text-3xl font-bold text-gray-800">Duyurular</h1>
              <p className="text-sm text-gray-600">{duyurular.length} duyuru</p>
            </div>
          </div>
          {isAdmin && (
            <Button
              onClick={() => {
                setEditData(null);
                setShowModal(true);
              }}
              className="bg-gradient-to-r from-orange-600 to-amber-600 hover:from-orange-700 hover:to-amber-700 text-white"
              data-testid="duyuru-ekle-button"
            >
              <Plus className="h-4 w-4 mr-2" />
              Duyuru Ekle
            </Button>
          )}
        </div>

        {/* Feed */}
        {loading ? (
          <div className="flex items-center justify-center h-64">
            <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-orange-600"></div>
          </div>
        ) : duyurular.length === 0 ? (
          <Card className="shadow-md">
            <CardContent className="py-16 text-center">
              <Megaphone className="h-12 w-12 mx-auto mb-3 text-gray-300" />
              <p className="text-gray-500">Henüz duyuru yok</p>
              {isAdmin && (
                <p className="text-sm text-gray-400 mt-1">
                  İlk duyuruyu "Duyuru Ekle" butonu ile yayınlayabilirsiniz.
                </p>
              )}
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-6">
            {duyurular.map((duyuru) => (
              <Card
                key={duyuru.id}
                className="shadow-md hover:shadow-lg transition-shadow overflow-hidden border-l-4 border-l-orange-500"
                data-testid="duyuru-card"
              >
                <CardContent className="p-6 space-y-4">
                  {/* Card Header */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex-1 min-w-0">
                      <h2 className="text-xl font-bold text-gray-800" data-testid="duyuru-card-baslik">
                        {duyuru.baslik}
                      </h2>
                      <div className="flex flex-wrap items-center gap-4 mt-2 text-xs text-gray-500">
                        <span className="flex items-center gap-1">
                          <User className="h-3.5 w-3.5" />
                          {duyuru.created_by_username || 'Yönetim'}
                        </span>
                        <span className="flex items-center gap-1">
                          <Calendar className="h-3.5 w-3.5" />
                          {formatDate(duyuru.created_at)}
                        </span>
                      </div>
                    </div>
                    {isAdmin && (
                      <div className="flex gap-1 flex-shrink-0">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setEditData(duyuru);
                            setShowModal(true);
                          }}
                          className="text-green-600 hover:bg-green-50"
                          title="Düzenle"
                          data-testid="duyuru-edit-button"
                        >
                          <Edit className="h-4 w-4" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setDeleteDialog({ open: true, duyuru })}
                          className="text-red-600 hover:bg-red-50"
                          title="Sil"
                          data-testid="duyuru-delete-button"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    )}
                  </div>

                  {/* Metin */}
                  <p className="text-gray-700 whitespace-pre-wrap leading-relaxed" data-testid="duyuru-card-metin">
                    {duyuru.metin}
                  </p>

                  {/* Link önizleme */}
                  {duyuru.link && (
                    <LinkPreview url={duyuru.link} />
                  )}

                  {/* Medya */}
                  {duyuru.medya && duyuru.medya.length > 0 && (
                    <div
                      className={`grid gap-3 ${
                        duyuru.medya.length === 1 ? 'grid-cols-1' : 'grid-cols-2 sm:grid-cols-3'
                      }`}
                    >
                      {duyuru.medya.map((img, idx) => (
                        <img
                          key={idx}
                          src={img}
                          alt={`${duyuru.baslik} - görsel ${idx + 1}`}
                          onClick={() => setLightboxImage(img)}
                          className={`w-full object-cover rounded-lg border border-gray-200 cursor-pointer hover:opacity-90 transition-opacity ${
                            duyuru.medya.length === 1 ? 'max-h-96' : 'h-40'
                          }`}
                          data-testid="duyuru-card-image"
                        />
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>

      {/* Add / Edit Modal */}
      <DuyuruModal
        open={showModal}
        onClose={() => {
          setShowModal(false);
          setEditData(null);
        }}
        onSuccess={fetchDuyurular}
        editData={editData}
      />

      {/* Lightbox */}
      <Dialog open={!!lightboxImage} onOpenChange={() => setLightboxImage(null)}>
        <DialogContent className="max-w-4xl p-2">
          <DialogHeader className="sr-only">
            <DialogTitle>Görsel Önizleme</DialogTitle>
          </DialogHeader>
          {lightboxImage && (
            <img src={lightboxImage} alt="Duyuru görseli" className="w-full max-h-[80vh] object-contain rounded" />
          )}
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation */}
      <AlertDialog
        open={deleteDialog.open}
        onOpenChange={(open) => setDeleteDialog({ open, duyuru: open ? deleteDialog.duyuru : null })}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Duyuruyu Sil</AlertDialogTitle>
            <AlertDialogDescription>
              <strong>{deleteDialog.duyuru?.baslik}</strong> başlıklı duyuruyu silmek istediğinizden emin misiniz?
              Bu işlem geri alınamaz.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>İptal</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} className="bg-red-600 hover:bg-red-700">
              Sil
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Layout>
  );
};

export default Duyurular;
