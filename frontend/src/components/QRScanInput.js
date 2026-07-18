import React, { useState, useRef, useEffect } from 'react';
import { Camera, Image as ImageIcon, X, QrCode, ExternalLink, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from 'sonner';
import { Html5Qrcode } from 'html5-qrcode';

/**
 * QRScanInput
 * Reusable input that lets user:
 *  - manuel URL/kod yaz
 *  - kameradan QR tara (mobil/masaüstü kamera)
 *  - galeriden QR resmi seçip decode et
 * Yalnızca string URL kaydedilir; resim dosyası sisteme yüklenmez.
 */
export const QRScanInput = ({
  value,
  onChange,
  label = 'Fiziki QR Kodu / Linki',
  placeholder = 'Örn: https://...',
  helperText = 'Ekipman üzerindeki fiziki karekodu kameradan okutun, galeriden yükleyin veya URL\'yi manuel yapıştırın.',
  testIdPrefix = 'fiziki-qr',
}) => {
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [decoding, setDecoding] = useState(false);
  const scannerRef = useRef(null);
  const scannerInstanceRef = useRef(null);
  const fileInputRef = useRef(null);
  const scannerRegionId = 'qr-scan-region';

  useEffect(() => {
    return () => {
      // Cleanup camera on unmount
      if (scannerInstanceRef.current) {
        try {
          scannerInstanceRef.current.stop().catch(() => {});
          scannerInstanceRef.current.clear();
        } catch (_e) {
          // ignore
        }
        scannerInstanceRef.current = null;
      }
    };
  }, []);

  const stopScanner = async () => {
    if (scannerInstanceRef.current) {
      try {
        await scannerInstanceRef.current.stop();
        scannerInstanceRef.current.clear();
      } catch (_e) {
        // ignore
      }
      scannerInstanceRef.current = null;
    }
    setScannerOpen(false);
    setScanning(false);
  };

  const handleCameraScan = async () => {
    setScannerOpen(true);
    setScanning(true);
    // Kısa gecikme — DOM'un render olmasını bekle
    setTimeout(async () => {
      try {
        const html5QrCode = new Html5Qrcode(scannerRegionId);
        scannerInstanceRef.current = html5QrCode;
        await html5QrCode.start(
          { facingMode: 'environment' },
          { fps: 10, qrbox: { width: 250, height: 250 } },
          (decodedText) => {
            // Başarılı okuma
            onChange(decodedText);
            toast.success('QR başarıyla okundu');
            stopScanner();
          },
          (_errorMessage) => {
            // Frame başına gelen normal "not found" hatalarını yut
          }
        );
      } catch (err) {
        console.error('Kamera başlatılamadı:', err);
        toast.error('Kamera açılamadı. Tarayıcı izni verildi mi?');
        stopScanner();
      }
    }, 250);
  };

  const handleFileSelect = () => {
    fileInputRef.current?.click();
  };

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setDecoding(true);
    try {
      const html5QrCode = new Html5Qrcode(scannerRegionId, { verbose: false });
      const decodedText = await html5QrCode.scanFile(file, false);
      onChange(decodedText);
      toast.success('QR başarıyla çözüldü');
    } catch (err) {
      console.error('QR çözülemedi:', err);
      toast.error('Bu görüntüde QR kod bulunamadı');
    } finally {
      setDecoding(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleClear = () => {
    onChange('');
  };

  const openLink = () => {
    if (value) {
      window.open(value, '_blank', 'noopener,noreferrer');
    }
  };

  return (
    <div className="space-y-2" data-testid={`${testIdPrefix}-container`}>
      <Label htmlFor={`${testIdPrefix}-input`} className="flex items-center gap-2">
        <QrCode className="h-4 w-4 text-teal-600" />
        {label}
      </Label>

      <div className="flex flex-col sm:flex-row gap-2">
        <Input
          id={`${testIdPrefix}-input`}
          data-testid={`${testIdPrefix}-input`}
          type="url"
          value={value || ''}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className="flex-1"
        />
        <div className="flex gap-1">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleCameraScan}
            disabled={scanning || decoding}
            className="border-teal-200 text-teal-700 hover:bg-teal-50 h-10"
            data-testid={`${testIdPrefix}-camera-btn`}
            title="Kameradan QR oku"
          >
            <Camera className="h-4 w-4" />
            <span className="ml-1 hidden sm:inline">Kamera</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleFileSelect}
            disabled={scanning || decoding}
            className="border-teal-200 text-teal-700 hover:bg-teal-50 h-10"
            data-testid={`${testIdPrefix}-file-btn`}
            title="Galeriden QR görseli seç"
          >
            {decoding ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImageIcon className="h-4 w-4" />}
            <span className="ml-1 hidden sm:inline">Galeri</span>
          </Button>
          {value && (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={openLink}
                className="border-blue-200 text-blue-700 hover:bg-blue-50 h-10"
                data-testid={`${testIdPrefix}-open-btn`}
                title="Linki yeni sekmede aç"
              >
                <ExternalLink className="h-4 w-4" />
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleClear}
                className="border-red-200 text-red-700 hover:bg-red-50 h-10"
                data-testid={`${testIdPrefix}-clear-btn`}
                title="Temizle"
              >
                <X className="h-4 w-4" />
              </Button>
            </>
          )}
        </div>
      </div>

      {helperText && (
        <p className="text-xs text-gray-500">{helperText}</p>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={handleFileChange}
        className="hidden"
        data-testid={`${testIdPrefix}-file-input`}
      />

      {/* Kamera Scanner Overlay */}
      {scannerOpen && (
        <div
          className="fixed inset-0 z-[100] bg-black/80 flex items-center justify-center p-4"
          data-testid={`${testIdPrefix}-scanner-overlay`}
        >
          <div className="bg-white rounded-lg p-4 max-w-md w-full">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-semibold text-gray-800 flex items-center gap-2">
                <Camera className="h-4 w-4 text-teal-600" />
                QR Kod Tara
              </h3>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={stopScanner}
                data-testid={`${testIdPrefix}-scanner-close-btn`}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
            <div
              id={scannerRegionId}
              ref={scannerRef}
              className="w-full bg-black rounded overflow-hidden"
              style={{ minHeight: 300 }}
            />
            <p className="text-xs text-gray-500 mt-2 text-center">
              Karekodu kameraya doğru tutun. Otomatik olarak okunacaktır.
            </p>
          </div>
        </div>
      )}

      {/* File decode için gizli region */}
      <div id="qr-scan-region-hidden" style={{ display: 'none' }} />
    </div>
  );
};

export default QRScanInput;
