import React, { useState, useRef, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { X, Upload, Image as ImageIcon, Camera, Loader2 } from 'lucide-react';
import { toast } from 'sonner';

// Görsel sıkıştırma: en büyük kenar 1280px, JPEG %80 kalite
const compressImage = (file) =>
  new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const MAX_DIM = 1280;
      let { width, height } = img;
      if (width > MAX_DIM || height > MAX_DIM) {
        const scale = MAX_DIM / Math.max(width, height);
        width = Math.round(width * scale);
        height = Math.round(height * scale);
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      canvas.getContext('2d').drawImage(img, 0, 0, width, height);
      URL.revokeObjectURL(objectUrl);
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            resolve(null);
            return;
          }
          const baseName = (file.name || 'foto').replace(/\.[^.]+$/, '');
          const compressedFile = new File([blob], `${baseName}.jpg`, { type: 'image/jpeg' });
          const reader = new FileReader();
          reader.onloadend = () => resolve({ file: compressedFile, dataUrl: reader.result });
          reader.readAsDataURL(blob);
        },
        'image/jpeg',
        0.8
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(null);
    };
    img.src = objectUrl;
  });

const DragDropImageUpload = ({ 
  images = [], 
  onChange, 
  maxImages = 3,
  label = "Görseller",
  onFilesChange // callback for actual (compressed) File objects
}) => {
  const [dragActive, setDragActive] = useState(false);
  const [processing, setProcessing] = useState(false);
  const fileInputRef = useRef(null);
  const cameraInputRef = useRef(null);

  // Handle paste event
  useEffect(() => {
    const handlePaste = (e) => {
      const items = e.clipboardData?.items;
      if (!items) return;

      const files = [];
      for (let i = 0; i < items.length; i++) {
        if (items[i].type.indexOf('image') !== -1) {
          const file = items[i].getAsFile();
          if (file) files.push(file);
        }
      }

      if (files.length > 0) {
        e.preventDefault();
        handleFiles(files);
        toast.success(`${files.length} görsel yapıştırıldı`);
      }
    };

    document.addEventListener('paste', handlePaste);
    return () => document.removeEventListener('paste', handlePaste);
  }, [images]);

  const handleFiles = async (fileList) => {
    const files = Array.from(fileList);
    
    if (images.length + files.length > maxImages) {
      toast.error(`Maksimum ${maxImages} görsel yükleyebilirsiniz`);
      return;
    }

    const validFiles = files.filter((file) => {
      if (!file.type.startsWith('image/')) {
        toast.error(`${file.name} bir görsel dosyası değil`);
        return false;
      }
      // Kamera fotoğrafları büyük olabilir; sıkıştırma öncesi 20MB sınırı
      if (file.size > 20 * 1024 * 1024) {
        toast.error(`${file.name} çok büyük (max 20MB)`);
        return false;
      }
      return true;
    });

    if (validFiles.length === 0) return;

    setProcessing(true);
    try {
      const results = await Promise.all(validFiles.map((f) => compressImage(f)));
      const succeeded = results.filter(Boolean);

      if (succeeded.length === 0) {
        toast.error('Görseller işlenemedi');
        return;
      }

      onChange([...images, ...succeeded.map((r) => r.dataUrl)]);
      if (onFilesChange) {
        onFilesChange(succeeded.map((r) => r.file));
      }
    } finally {
      setProcessing(false);
    }
  };

  const handleDrag = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "dragenter" || e.type === "dragover") {
      setDragActive(true);
    } else if (e.type === "dragleave") {
      setDragActive(false);
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);

    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFiles(e.dataTransfer.files);
    }
  };

  const handleChange = (e) => {
    if (e.target.files && e.target.files.length > 0) {
      handleFiles(e.target.files);
    }
    // Aynı dosya tekrar seçilebilsin diye input'u sıfırla
    e.target.value = '';
  };

  const removeImage = (index) => {
    const newImages = images.filter((_, i) => i !== index);
    onChange(newImages);
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <label className="text-sm font-medium">
          {label} {images.length > 0 && `(${images.length}/${maxImages})`}
        </label>
        <p className="text-xs text-gray-500">
          Sürükle-bırak veya Ctrl+V ile yapıştır
        </p>
      </div>

      {/* Image Preview Grid */}
      {images.length > 0 && (
        <div className="grid grid-cols-3 gap-3">
          {images.map((img, index) => (
            <div key={index} className="relative group">
              <img 
                src={img} 
                alt={`Görsel ${index + 1}`}
                className="w-full h-32 object-cover rounded-lg border-2 border-gray-200"
              />
              <button
                type="button"
                onClick={() => removeImage(index)}
                className="absolute top-1 right-1 bg-red-500 text-white rounded-full p-1.5 opacity-0 group-hover:opacity-100 transition-opacity shadow-lg hover:bg-red-600"
                title="Görseli sil"
              >
                <X className="h-3 w-3" />
              </button>
              <div className="absolute bottom-1 left-1 bg-black bg-opacity-60 text-white text-xs px-2 py-0.5 rounded">
                {index + 1}/{maxImages}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Upload Area */}
      {images.length < maxImages && (
        <>
          <div
            onDragEnter={handleDrag}
            onDragLeave={handleDrag}
            onDragOver={handleDrag}
            onDrop={handleDrop}
            className={`border-2 border-dashed rounded-lg p-6 text-center transition-all cursor-pointer ${
              dragActive 
                ? 'border-blue-500 bg-blue-50' 
                : 'border-gray-300 hover:border-blue-400 hover:bg-gray-50'
            }`}
            onClick={() => !processing && fileInputRef.current?.click()}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              onChange={handleChange}
              className="hidden"
              data-testid="image-file-input"
            />
            
            <div className="flex flex-col items-center gap-2">
              {processing ? (
                <>
                  <Loader2 className="h-10 w-10 text-blue-500 animate-spin" />
                  <p className="text-sm font-medium text-blue-600">
                    Görseller sıkıştırılıyor...
                  </p>
                </>
              ) : dragActive ? (
                <>
                  <Upload className="h-10 w-10 text-blue-500 animate-bounce" />
                  <p className="text-sm font-medium text-blue-600">
                    Bırak ve yükle
                  </p>
                </>
              ) : (
                <>
                  <ImageIcon className="h-10 w-10 text-gray-400" />
                  <div className="space-y-1">
                    <p className="text-sm font-medium text-gray-700">
                      Görselleri sürükle-bırak
                    </p>
                    <p className="text-xs text-gray-500">
                      veya tıklayarak seç ya da Ctrl+V ile yapıştır
                    </p>
                  </div>
                  <Button type="button" variant="outline" size="sm" className="mt-2">
                    <Upload className="h-4 w-4 mr-2" />
                    Dosya Seç
                  </Button>
                </>
              )}
            </div>
          </div>

          {/* Kamera ile Fotoğraf Çek */}
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={handleChange}
            className="hidden"
            data-testid="camera-file-input"
          />
          <Button
            type="button"
            variant="outline"
            disabled={processing}
            onClick={() => cameraInputRef.current?.click()}
            className="w-full border-blue-500 text-blue-700 hover:bg-blue-50"
            data-testid="camera-capture-button"
          >
            <Camera className="h-4 w-4 mr-2" />
            Fotoğraf Çek
          </Button>
        </>
      )}

      {images.length >= maxImages && (
        <div className="text-center p-4 bg-yellow-50 border border-yellow-200 rounded-lg">
          <p className="text-sm text-yellow-800">
            Maksimum {maxImages} görsel yüklendi
          </p>
        </div>
      )}
    </div>
  );
};

export default DragDropImageUpload;
