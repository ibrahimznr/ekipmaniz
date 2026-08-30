import React, { useState, useCallback, useRef, useEffect } from 'react';
import Cropper from 'react-easy-crop';
import axios from 'axios';
import { toast } from 'sonner';
import Layout from '@/components/Layout';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import { Upload, Image as ImageIcon, Save, Trash2, RotateCw } from 'lucide-react';

const API = process.env.REACT_APP_BACKEND_URL;

/**
 * Cropped canvas'ı base64 data URL'e çevirir.
 */
async function getCroppedImg(imageSrc, pixelCrop, outputSize = 512) {
  const image = await new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = imageSrc;
  });

  const canvas = document.createElement('canvas');
  canvas.width = outputSize;
  canvas.height = outputSize;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(
    image,
    pixelCrop.x,
    pixelCrop.y,
    pixelCrop.width,
    pixelCrop.height,
    0,
    0,
    outputSize,
    outputSize
  );
  return canvas.toDataURL('image/png');
}

const SystemLogoAdminPage = () => {
  const [imageSrc, setImageSrc] = useState(null);
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [croppedAreaPixels, setCroppedAreaPixels] = useState(null);
  const [preview, setPreview] = useState(null);
  const [saving, setSaving] = useState(false);
  const [currentLogo, setCurrentLogo] = useState('');
  const fileInputRef = useRef(null);

  useEffect(() => {
    const load = async () => {
      try {
        const res = await axios.get(`${API}/api/ayarlar/system-logo`);
        setCurrentLogo(res.data?.logo_data_url || '');
      } catch (_e) {
        // sessiz geç
      }
    };
    load();
  }, []);

  const onFilePick = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast.error('Lütfen bir görsel dosyası seçin (PNG/JPG)');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error('Dosya çok büyük (maks 5MB)');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setImageSrc(reader.result);
      setPreview(null);
      setZoom(1);
      setCrop({ x: 0, y: 0 });
    };
    reader.readAsDataURL(file);
  };

  const onCropComplete = useCallback((_, pixels) => {
    setCroppedAreaPixels(pixels);
  }, []);

  const handleGeneratePreview = async () => {
    if (!imageSrc || !croppedAreaPixels) return;
    const dataUrl = await getCroppedImg(imageSrc, croppedAreaPixels);
    setPreview(dataUrl);
    toast.success('Önizleme oluşturuldu');
  };

  const handlePublish = async () => {
    if (!preview) {
      toast.error('Önce kırpıp önizleme oluşturmalısınız');
      return;
    }
    setSaving(true);
    try {
      const token = localStorage.getItem('token');
      await axios.put(
        `${API}/api/ayarlar/system-logo`,
        { logo_data_url: preview },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      setCurrentLogo(preview);
      toast.success('Sistem logosu yayınlandı!');
      // Layout'un logoyu tekrar çekmesi için event dispatch
      window.dispatchEvent(new Event('system-logo-updated'));
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Logo yüklenemedi');
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    if (!window.confirm('Sistem logosu varsayılana (EK) döndürülsün mü?')) return;
    try {
      const token = localStorage.getItem('token');
      await axios.delete(`${API}/api/ayarlar/system-logo`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      setCurrentLogo('');
      setPreview(null);
      setImageSrc(null);
      toast.success('Sistem logosu sıfırlandı');
      window.dispatchEvent(new Event('system-logo-updated'));
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Sıfırlanamadı');
    }
  };

  return (
    <Layout>
    <div className="max-w-5xl mx-auto p-4 space-y-4">
      <div className="flex items-center gap-3">
        <ImageIcon className="h-6 w-6 text-blue-700" />
        <h1 className="text-2xl font-bold text-gray-800">Sistem Logosu Yönetimi</h1>
      </div>
      <p className="text-sm text-gray-600">
        Sol menüdeki <strong>&quot;EK&quot;</strong> sembolünü değiştirmek için sistem logosu yükleyin.
        Görseli kırpıp yayınladığınızda tüm kullanıcılar için değişecektir.
      </p>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Current logo card */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Mevcut Logo</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex items-center gap-4">
              <div className="w-24 h-24 rounded-lg border-2 border-dashed border-gray-300 flex items-center justify-center bg-gray-50 overflow-hidden">
                {currentLogo ? (
                  <img
                    src={currentLogo}
                    alt="Current logo"
                    className="w-full h-full object-contain"
                    data-testid="current-system-logo"
                  />
                ) : (
                  <div className="w-16 h-16 bg-gradient-to-br from-blue-700 to-blue-600 rounded-lg flex items-center justify-center">
                    <span className="text-white font-bold text-lg">EK</span>
                  </div>
                )}
              </div>
              <div className="flex-1 space-y-2">
                <p className="text-sm text-gray-600">
                  {currentLogo ? 'Özel logo aktif' : 'Varsayılan "EK" sembolü'}
                </p>
                {currentLogo && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleReset}
                    className="border-red-200 text-red-700 hover:bg-red-50"
                    data-testid="reset-logo-btn"
                  >
                    <Trash2 className="h-4 w-4 mr-1" />
                    Varsayılana Dön
                  </Button>
                )}
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Upload card */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Yeni Logo Yükle</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={onFilePick}
              className="hidden"
              data-testid="logo-file-input"
            />
            <Button
              onClick={() => fileInputRef.current?.click()}
              className="w-full bg-blue-600 hover:bg-blue-700"
              data-testid="pick-logo-btn"
            >
              <Upload className="h-4 w-4 mr-2" />
              Bilgisayardan Seç
            </Button>
            <p className="text-xs text-gray-500">
              PNG veya JPG. Maks 5MB. Kırpma penceresi açılacaktır.
            </p>
          </CardContent>
        </Card>
      </div>

      {imageSrc && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Logoyu Kırp</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="relative w-full bg-gray-900 rounded-lg overflow-hidden" style={{ height: 400 }}>
              <Cropper
                image={imageSrc}
                crop={crop}
                zoom={zoom}
                aspect={1}
                cropShape="rect"
                showGrid={true}
                onCropChange={setCrop}
                onZoomChange={setZoom}
                onCropComplete={onCropComplete}
              />
            </div>
            <div className="space-y-2">
              <Label className="text-sm">Yakınlaştır ({zoom.toFixed(1)}x)</Label>
              <Slider
                value={[zoom]}
                onValueChange={(v) => setZoom(v[0])}
                min={1}
                max={4}
                step={0.1}
                data-testid="logo-zoom-slider"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                onClick={handleGeneratePreview}
                variant="outline"
                data-testid="generate-preview-btn"
              >
                <RotateCw className="h-4 w-4 mr-2" />
                Önizleme Oluştur
              </Button>
              {preview && (
                <Button
                  onClick={handlePublish}
                  disabled={saving}
                  className="bg-green-600 hover:bg-green-700"
                  data-testid="publish-logo-btn"
                >
                  <Save className="h-4 w-4 mr-2" />
                  {saving ? 'Yayınlanıyor...' : 'Yayınla'}
                </Button>
              )}
            </div>
            {preview && (
              <div className="flex items-center gap-4 p-3 bg-green-50 border border-green-200 rounded-lg">
                <div className="w-20 h-20 rounded-lg overflow-hidden bg-white border">
                  <img src={preview} alt="Preview" className="w-full h-full object-contain" data-testid="logo-preview-img" />
                </div>
                <div className="flex-1">
                  <p className="text-sm font-medium text-green-800">Önizleme hazır</p>
                  <p className="text-xs text-green-700">
                    Sol taraftaki görsel yayına alınacak logodur. Beğendiyseniz <strong>Yayınla</strong>&apos;ya tıklayın.
                  </p>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
    </Layout>
  );
};

export default SystemLogoAdminPage;
