/**
 * AltSayfa — mobil için alttan açılan sayfa (bottom sheet).
 * Gezinme çubuğu (safe-area) payını bırakır, ekran yüksekliğini aşmaz, içeriği kendi içinde kayar.
 */
import React from 'react';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';

export default function AltSayfa({ acik, kapat, baslik, aciklama, children, className, testId }) {
  return (
    <Sheet open={acik} onOpenChange={(v) => { if (!v) kapat(); }}>
      <SheetContent
        side="bottom"
        data-alt-sayfa=""
        data-testid={testId}
        className={cn(
          'rounded-t-2xl p-0 gap-0 flex flex-col',
          'max-h-[calc(100dvh-var(--safe-ust)-24px)] pb-[var(--safe-alt)]',
          '[&>button]:right-2 [&>button]:top-2 [&>button]:flex [&>button]:h-12 [&>button]:w-12 [&>button]:items-center [&>button]:justify-center',
          className
        )}
      >
        <div aria-hidden="true" className="mx-auto mt-2 h-1.5 w-10 shrink-0 rounded-full bg-gray-300" />
        <SheetHeader className="px-4 pt-2 pb-3 pr-14 text-left space-y-0.5">
          <SheetTitle className="text-kart-baslik">{baslik}</SheetTitle>
          {aciklama ? (
            <SheetDescription className="text-ikincil">{aciklama}</SheetDescription>
          ) : (
            <SheetDescription className="sr-only">{baslik}</SheetDescription>
          )}
        </SheetHeader>
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 pb-4">{children}</div>
      </SheetContent>
    </Sheet>
  );
}
