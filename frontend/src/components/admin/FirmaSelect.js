import React, { useMemo, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Building2, Check, Plus, X, AlertTriangle } from 'lucide-react';
import { normalizeFirma, findSimilarFirmalar } from '@/lib/firma';

/**
 * Firma seçimi: mevcut firmalar içinde arama + "Yeni firma ekle".
 * Yeni ad girildiğinde benzer bir firma varsa "Bunu mu demek istediniz?" uyarısı gösterir.
 *
 * props:
 *  - value: seçili firma adı ('' = seçilmedi)
 *  - onChange(name)
 *  - firmalar: string[] (GET /api/admin/firmalar → firmalar[].ad)
 *  - required: boolean — true ise boşken hata metni gösterilir
 */
export default function FirmaSelect({ value, onChange, firmalar = [], required = false, id = 'user-firma' }) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [pendingNew, setPendingNew] = useState(null); // { name, similar: [] }

  const q = normalizeFirma(query);
  const filtered = useMemo(
    () => (q ? firmalar.filter((f) => normalizeFirma(f).includes(q)) : firmalar),
    [firmalar, q],
  );
  const exactMatch = q && firmalar.some((f) => normalizeFirma(f) === q);

  const select = (name) => {
    onChange(name);
    setQuery('');
    setOpen(false);
    setPendingNew(null);
  };

  const tryAddNew = () => {
    const name = query.trim().replace(/\s+/g, ' ');
    if (!name) return;
    const similar = findSimilarFirmalar(name, firmalar);
    if (similar.length) {
      setPendingNew({ name, similar });
      setOpen(false);
    } else {
      select(name);
    }
  };

  return (
    <div className="space-y-2">
      {value ? (
        <div className="flex items-center justify-between gap-2 rounded-md border border-gray-200 bg-gray-50 px-3 py-2">
          <span className="flex min-w-0 items-center gap-2 text-sm font-medium text-gray-800">
            <Building2 className="h-4 w-4 shrink-0 text-gray-500" />
            <span className="truncate" data-testid="user-firma-selected">{value}</span>
            {!firmalar.includes(value) && (
              <span className="shrink-0 rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700">YENİ</span>
            )}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => { onChange(''); setOpen(true); }}
            className="h-8 shrink-0 px-2 text-xs"
            data-testid="user-firma-change"
          >
            <X className="mr-1 h-3 w-3" /> Değiştir
          </Button>
        </div>
      ) : (
        <div className="relative">
          <Input
            id={id}
            type="text"
            autoComplete="off"
            placeholder="Firma ara veya yeni firma yaz…"
            value={query}
            onChange={(e) => { setQuery(e.target.value); setOpen(true); setPendingNew(null); }}
            onFocus={() => setOpen(true)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                if (filtered.length === 1 && q) select(filtered[0]);
                else if (query.trim() && !exactMatch) tryAddNew();
              } else if (e.key === 'Escape') {
                setOpen(false);
              }
            }}
            data-testid="user-firma-input"
            aria-invalid={required && !value}
          />
          {open && (
            <div
              className="mt-1 max-h-48 overflow-y-auto rounded-md border border-gray-200 bg-white shadow-sm"
              role="listbox"
              data-testid="user-firma-list"
            >
              {filtered.map((f) => (
                <button
                  type="button"
                  key={f}
                  role="option"
                  aria-selected={false}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => select(f)}
                  className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm hover:bg-blue-50 sm:py-2"
                >
                  <Building2 className="h-4 w-4 shrink-0 text-gray-400" />
                  <span className="truncate">{f}</span>
                </button>
              ))}
              {filtered.length === 0 && !query.trim() && (
                <div className="px-3 py-2 text-sm text-gray-500">Henüz kayıtlı firma yok</div>
              )}
              {query.trim() && !exactMatch && (
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={tryAddNew}
                  className="flex w-full items-center gap-2 border-t border-gray-100 px-3 py-2.5 text-left text-sm font-medium text-blue-700 hover:bg-blue-50 sm:py-2"
                  data-testid="user-firma-add-new"
                >
                  <Plus className="h-4 w-4 shrink-0" />
                  <span className="truncate">Yeni firma ekle: “{query.trim()}”</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {pendingNew && (
        <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm" data-testid="user-firma-similar">
          <p className="mb-2 flex items-start gap-2 text-amber-800">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>Bunu mu demek istediniz?</span>
          </p>
          <div className="flex flex-wrap gap-2">
            {pendingNew.similar.map((s) => (
              <Button key={s} type="button" size="sm" variant="outline" className="h-8 bg-white" onClick={() => select(s)}>
                <Check className="mr-1 h-3 w-3" /> {s}
              </Button>
            ))}
            <Button type="button" size="sm" variant="ghost" className="h-8 text-amber-800" onClick={() => select(pendingNew.name)}>
              Hayır, “{pendingNew.name}” olarak ekle
            </Button>
          </div>
        </div>
      )}

      {required && !value && (
        <p className="text-xs font-medium text-red-600" data-testid="user-firma-required">Firma seçimi zorunludur</p>
      )}
    </div>
  );
}
