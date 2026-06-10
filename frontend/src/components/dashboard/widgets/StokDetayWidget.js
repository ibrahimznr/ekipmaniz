/**
 * StokDetayWidget - Bileşen Stok Detay Tablosu
 * iskele_bilesenleri koleksiyonunu bileşen adına göre gruplayıp
 * kalem bazlı toplam stok adetlerini aranabilir tabloda gösterir.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Boxes, Search, Loader2 } from 'lucide-react';
import api from '@/utils/api';

export default function StokDetayWidget() {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  useEffect(() => {
    (async () => {
      try {
        const res = await api.get('/iskele-bilesenleri/stats/stok-detay');
        setRows(Array.isArray(res.data) ? res.data : []);
      } catch (e) {
        setRows([]);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        (r.bilesen_adi || '').toLowerCase().includes(q) ||
        (r.malzeme_kodu || '').toLowerCase().includes(q) ||
        (r.firma_adi || '').toLowerCase().includes(q)
    );
  }, [rows, search]);

  const filteredTotal = useMemo(
    () => filtered.reduce((s, r) => s + (Number(r.toplam_stok) || 0), 0),
    [filtered]
  );

  return (
    <Card className="p-5 border-l-4 border-l-cyan-600 shadow-sm" data-testid="stok-detay-widget">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
        <div className="flex items-center gap-2">
          <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-cyan-600 to-teal-700 flex items-center justify-center text-white">
            <Boxes className="h-5 w-5" />
          </div>
          <div>
            <h3 className="font-semibold text-gray-800">Bileşen Stok Detay Tablosu</h3>
            <p className="text-xs text-gray-500">Kalem bazlı toplam stok adetleri</p>
          </div>
        </div>

        {/* Search */}
        <div className="relative w-full sm:w-72">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Bileşen, kod veya firma ara..."
            className="pl-9 h-10 border-gray-300 focus:border-cyan-600 focus:ring-2 focus:ring-cyan-100"
            data-testid="stok-detay-search-input"
          />
        </div>
      </div>

      {loading ? (
        <div className="py-12 flex items-center justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-gray-400" />
        </div>
      ) : rows.length === 0 ? (
        <p className="py-10 text-center text-sm text-gray-500">Henüz stok kaydı yok</p>
      ) : (
        <>
          {/* Anlık toplam */}
          <div
            className="flex items-center justify-between bg-cyan-50 border border-cyan-200 rounded-lg px-4 py-2 mb-3"
            data-testid="stok-detay-toplam"
          >
            <span className="text-sm font-medium text-cyan-800">
              {search ? `"${search}" için ${filtered.length} kalem` : `${filtered.length} kalem`}
            </span>
            <span className="text-sm text-cyan-800">
              Toplam Adet: <b className="text-lg text-cyan-900">{filteredTotal.toLocaleString('tr-TR')}</b>
            </span>
          </div>

          {/* Responsive / scrollable tablo */}
          <div className="overflow-x-auto -mx-1 px-1">
            <div className="max-h-96 overflow-y-auto rounded-lg border border-gray-200 min-w-[560px]">
              <Table data-testid="stok-detay-table">
                <TableHeader className="sticky top-0 bg-gray-50 z-10">
                  <TableRow>
                    <TableHead className="font-semibold text-gray-700">Bileşen Adı</TableHead>
                    <TableHead className="font-semibold text-gray-700">Malzeme Kodu</TableHead>
                    <TableHead className="font-semibold text-gray-700 text-right">Toplam Stok Adedi</TableHead>
                    <TableHead className="font-semibold text-gray-700">Firma</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={4} className="text-center text-sm text-gray-500 py-8">
                        "{search}" ile eşleşen bileşen bulunamadı
                      </TableCell>
                    </TableRow>
                  ) : (
                    filtered.map((r, i) => (
                      <TableRow key={`${r.bilesen_adi}-${i}`} className="hover:bg-cyan-50/50" data-testid="stok-detay-row">
                        <TableCell className="font-medium text-gray-800">{r.bilesen_adi}</TableCell>
                        <TableCell className="text-gray-600 font-mono text-xs">{r.malzeme_kodu}</TableCell>
                        <TableCell className="text-right">
                          <span className="inline-block min-w-[3rem] bg-cyan-100 text-cyan-900 font-bold rounded px-2 py-0.5">
                            {Number(r.toplam_stok).toLocaleString('tr-TR')}
                          </span>
                        </TableCell>
                        <TableCell className="text-gray-600">{r.firma_adi}</TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          </div>
        </>
      )}
    </Card>
  );
}
