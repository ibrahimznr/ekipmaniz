/**
 * FotoSec — fotoğraf ekleme düğmeleri: "Fotoğraf çek" (arka kamerayı doğrudan açar) + "Galeriden seç".
 *
 * Dokunmatik cihazda iki düğme çıkar; fare/klavye ile kullanılan masaüstünde kamera düğmesi gizlenir
 * (capture özelliği masaüstünde yok sayılır, iki düğme aynı dosya penceresini açardı).
 *
 *   <FotoSec onFiles={(dosyalar) => ...} multiple />
 *   accept: galeri seçicisinin kabul ettiği türler (ör. "image/*,application/pdf"); kamera her zaman image/*.
 *   kucuk: liste satırları için sıkı düğmeler.
 *   sadeceKamera: yalnız kamera düğmesi (alanın kendi dosya seçme düğmesi varsa); masaüstünde hiçbir şey çizmez.
 */
import React, { useRef } from 'react';
import { Camera, ImagePlus } from 'lucide-react';

const dokunmatik = () => typeof window !== 'undefined' && !!window.matchMedia
  && window.matchMedia('(pointer: coarse)').matches;

export default function FotoSec({
  onFiles, multiple = false, accept = 'image/*', disabled = false, kucuk = false,
  kameraEtiketi = 'Fotoğraf çek', galeriEtiketi, className = '', testId = 'foto-sec', sadeceKamera = false,
}) {
  const kamera = useRef(null);
  const galeri = useRef(null);
  const kameraVar = dokunmatik();
  const galeriYazi = galeriEtiketi || (kameraVar ? 'Galeriden seç' : (accept === 'image/*' ? 'Fotoğraf seç' : 'Dosya seç'));

  if (sadeceKamera && !kameraVar) return null;
  const sec = (e) => {
    const dosyalar = Array.from(e.target.files || []);
    e.target.value = '';
    if (dosyalar.length) onFiles(dosyalar);
  };
  const dugme = `inline-flex items-center justify-center gap-1.5 rounded-md border font-medium transition-colors disabled:pointer-events-none disabled:opacity-50 ${
    kucuk ? 'min-h-dokunma px-3 text-sm md:min-h-0 md:px-2 md:py-1 md:text-xs' : 'min-h-dokunma px-3 text-sm md:min-h-0 md:h-9'}`;

  return (
    <div className={`flex flex-wrap gap-2 ${className}`} data-testid={testId}>
      {kameraVar && (
        <button type="button" disabled={disabled} onClick={() => kamera.current?.click()} data-testid={`${testId}-kamera`}
          className={`${dugme} border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700`}>
          <Camera className={kucuk ? 'h-4 w-4 md:h-3 md:w-3' : 'h-4 w-4'} />{kameraEtiketi}
        </button>
      )}
      {!sadeceKamera && (
        <button type="button" disabled={disabled} onClick={() => galeri.current?.click()} data-testid={`${testId}-galeri`}
          className={`${dugme} border-slate-300 bg-white text-slate-700 hover:bg-slate-50`}>
          <ImagePlus className={kucuk ? 'h-4 w-4 md:h-3 md:w-3' : 'h-4 w-4'} />{galeriYazi}
        </button>
      )}
      <input ref={kamera} type="file" accept="image/*" capture="environment" className="hidden" onChange={sec} />
      <input ref={galeri} type="file" accept={accept} multiple={multiple} className="hidden" onChange={sec} data-testid={`${testId}-input`} />
    </div>
  );
}
