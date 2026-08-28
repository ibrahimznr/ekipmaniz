import React, { useState, useRef, useEffect } from 'react';
import { Camera, X, QrCode } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import { Html5Qrcode } from 'html5-qrcode';

/**
 * QRScanButton
 * Kompakt buton: tıklanınca kamera overlay'i açar, QR okuduğunda
 * onDetected(decodedText) çağırır. Search barlar için ideal.
 */
export const QRScanButton = ({
  onDetected,
  className = '',
  buttonSize = 'default',
  title = 'QR/Karekod okut',
  testIdPrefix = 'qr-scan-btn',
}) => {
  const [scannerOpen, setScannerOpen] = useState(false);
  const scannerInstanceRef = useRef(null);
  const scannerRegionId = `qr-scan-region-${testIdPrefix}`;

  useEffect(() => {
    return () => {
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
  };

  const handleOpen = () => {
    setScannerOpen(true);
    setTimeout(async () => {
      try {
        const html5QrCode = new Html5Qrcode(scannerRegionId);
        scannerInstanceRef.current = html5QrCode;
        await html5QrCode.start(
          { facingMode: 'environment' },
          { fps: 10, qrbox: { width: 250, height: 250 } },
          (decodedText) => {
            onDetected?.(decodedText);
            toast.success('QR başarıyla okundu');
            stopScanner();
          },
          () => {
            // yut normal "not found" hataları
          }
        );
      } catch (err) {
        console.error('Kamera başlatılamadı:', err);
        toast.error('Kamera açılamadı. Tarayıcı izni verildi mi?');
        stopScanner();
      }
    }, 250);
  };

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size={buttonSize}
        onClick={handleOpen}
        className={`border-teal-200 text-teal-700 hover:bg-teal-50 ${className}`}
        data-testid={testIdPrefix}
        title={title}
      >
        <QrCode className="h-4 w-4" />
      </Button>

      {scannerOpen && (
        <div
          className="fixed inset-0 z-[100] bg-black/80 flex items-center justify-center p-4"
          data-testid={`${testIdPrefix}-overlay`}
        >
          <div className="bg-white rounded-lg p-4 max-w-md w-full">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-semibold text-gray-800 flex items-center gap-2">
                <Camera className="h-4 w-4 text-teal-600" />
                Ekipman QR'ını Okut
              </h3>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={stopScanner}
                data-testid={`${testIdPrefix}-close-btn`}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
            <div
              id={scannerRegionId}
              className="w-full bg-black rounded overflow-hidden"
              style={{ minHeight: 300 }}
            />
            <p className="text-xs text-gray-500 mt-2 text-center">
              Karekodu kameraya doğru tutun. Otomatik olarak okunacaktır.
            </p>
          </div>
        </div>
      )}
    </>
  );
};

export default QRScanButton;
