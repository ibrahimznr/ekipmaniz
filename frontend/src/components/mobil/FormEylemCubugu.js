/**
 * FormEylemCubugu — formun Kaydet/İptal düğmeleri.
 * Mobilde ekranın altına yapışır (alt menünün ve açık klavyenin üstünde kalır; bkz. index.css
 * .form-eylem-cubugu). md ve üstünde normal akışta, verilen `masaustuClassName` ile durur.
 */
import React from 'react';
import { cn } from '@/lib/utils';

export default function FormEylemCubugu({ children, className, masaustuClassName = 'md:justify-end' }) {
  return (
    <div
      className={cn(
        'form-eylem-cubugu flex gap-2',
        // mobil: tam genişlik beyaz şerit, düğmeler eşit pay
        'max-md:-mx-4 max-md:border-t max-md:bg-white/95 max-md:px-4 max-md:py-3 max-md:backdrop-blur max-md:[&>*]:flex-1',
        masaustuClassName,
        className
      )}
      data-testid="form-eylem-cubugu"
      // Düğmeye basınca açık alan odağını kaybetmesin: odak kaybı klavye payını (--klavye-yuk) değiştirip
      // yapışkan çubuğu parmağın altından kaydırıyor, ilk dokunuş "tıklama" olmuyordu. Tıklama yine çalışır.
      onMouseDown={(e) => { if (e.target.closest('button')) e.preventDefault(); }}
    >
      {children}
    </div>
  );
}
