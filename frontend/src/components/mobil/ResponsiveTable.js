/**
 * ResponsiveTable — masaüstünde tablo, mobilde (< md) kart listesi.
 *
 * Sütun tanımı:
 *   { key, baslik, render?(satir), className?, mobil?: 'baslik' | 'alan' | 'rozet' | 'gizli' }
 *   - mobil: 'baslik' → kartın başlığı (ilk 'baslik' sütunu)
 *   - mobil: 'rozet'  → sağ üstte durum rozeti
 *   - mobil: 'alan'   → kartta "etiket: değer" satırı (en fazla `mobilAlanSayisi`, varsayılan 3)
 *   - mobil: 'gizli' veya belirtilmemiş → kartta gösterilmez
 *
 * Mevcut bir tablonun masaüstü görünümünü birebir korumak için `children` verilebilir:
 * o durumda md ve üstünde `children` olduğu gibi çizilir, sütun tanımları yalnızca mobil kartlar için kullanılır.
 */
import React from 'react';
import { ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import BosDurum from '@/components/mobil/BosDurum';

const hucre = (kolon, satir) => (kolon.render ? kolon.render(satir) : satir[kolon.key]);

export default function ResponsiveTable({
  kolonlar = [],
  satirlar = [],
  satirAnahtari = (s, i) => s.id ?? i,
  satiraTikla,
  kartEylemleri,
  bosMetin = 'Kayıt yok.',
  bosSimge,
  mobilAlanSayisi = 3,
  className,
  children,
}) {
  const baslikKolon = kolonlar.find((k) => k.mobil === 'baslik') || kolonlar[0];
  const rozetKolon = kolonlar.find((k) => k.mobil === 'rozet');
  const alanKolonlari = kolonlar.filter((k) => k.mobil === 'alan').slice(0, mobilAlanSayisi);

  return (
    <div className={className}>
      {/* Masaüstü */}
      <div className="hidden md:block">
        {children || (
          satirlar.length === 0 ? (
            <BosDurum metin={bosMetin} simge={bosSimge} />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 text-left">
                  <tr>
                    {kolonlar.map((k) => (
                      <th key={k.key} className={cn('p-2 font-medium text-gray-600', k.className)}>{k.baslik}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {satirlar.map((s, i) => (
                    <tr
                      key={satirAnahtari(s, i)}
                      className={cn('border-t', satiraTikla && 'cursor-pointer hover:bg-gray-50')}
                      onClick={satiraTikla ? () => satiraTikla(s) : undefined}
                    >
                      {kolonlar.map((k) => (
                        <td key={k.key} className={cn('p-2', k.className)}>{hucre(k, s)}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        )}
      </div>

      {/* Mobil: her satır bir kart */}
      <div className="md:hidden">
        {satirlar.length === 0 ? (
          <BosDurum metin={bosMetin} simge={bosSimge} />
        ) : (
          <ul className="space-y-3" data-testid="responsive-table-kartlar">
            {satirlar.map((s, i) => {
              const tiklanir = !!satiraTikla;
              const Kok = tiklanir ? 'button' : 'div';
              return (
                <li key={satirAnahtari(s, i)} className="rounded-xl border bg-white shadow-sm">
                  <Kok
                    type={tiklanir ? 'button' : undefined}
                    onClick={tiklanir ? () => satiraTikla(s) : undefined}
                    className="w-full min-h-dokunma text-left p-3 flex items-start gap-2"
                  >
                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <div className="text-kart-baslik font-semibold text-gray-900 min-w-0 break-words">
                          {baslikKolon ? hucre(baslikKolon, s) : null}
                        </div>
                        {rozetKolon && <div className="shrink-0">{hucre(rozetKolon, s)}</div>}
                      </div>
                      {alanKolonlari.length > 0 && (
                        <dl className="mt-1.5 space-y-0.5">
                          {alanKolonlari.map((k) => (
                            <div key={k.key} className="flex gap-1.5 text-govde">
                              <dt className="text-gray-500 shrink-0">{k.baslik}:</dt>
                              <dd className="text-gray-800 min-w-0 break-words">{hucre(k, s) ?? '—'}</dd>
                            </div>
                          ))}
                        </dl>
                      )}
                    </div>
                    {tiklanir && <ChevronRight className="h-5 w-5 text-gray-400 mt-0.5 shrink-0" aria-hidden="true" />}
                  </Kok>
                  {kartEylemleri && (
                    <div className="flex flex-wrap justify-end gap-2 border-t px-3 py-2">{kartEylemleri(s)}</div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
