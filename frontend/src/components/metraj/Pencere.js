/**
 * Pencere — telefonda alttan açılan sayfa (AltSayfa), md ve üstünde ortada diyalog.
 */
import React from 'react';
import AltSayfa from '@/components/mobil/AltSayfa';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useMasaustu } from '@/hooks/useMedya';
import { cn } from '@/lib/utils';

export default function Pencere({ acik, kapat, baslik, aciklama, children, testId, genis = false }) {
  const masaustu = useMasaustu();
  if (!masaustu) {
    return (
      <AltSayfa acik={acik} kapat={kapat} baslik={baslik} aciklama={aciklama} testId={testId}>
        {children}
      </AltSayfa>
    );
  }
  return (
    <Dialog open={acik} onOpenChange={(v) => { if (!v) kapat(); }}>
      <DialogContent className={cn('max-h-[90vh] overflow-y-auto', genis ? 'max-w-3xl' : 'max-w-lg')} data-testid={testId}>
        <DialogHeader>
          <DialogTitle>{baslik}</DialogTitle>
          <DialogDescription className={aciklama ? '' : 'sr-only'}>{aciklama || baslik}</DialogDescription>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}
