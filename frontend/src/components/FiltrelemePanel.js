import React, { useState, useEffect, useMemo } from 'react';
import axios from 'axios';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Label } from '@/components/ui/label';
import { X } from 'lucide-react';
import { toast } from 'sonner';

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const API = `${BACKEND_URL}/api`;

const FiltrelemePanel = ({ filters, onFilterChange, raporlar = [] }) => {
  const [kategoriler, setKategoriler] = useState([]);
  const [firmalar, setFirmalar] = useState([]);
  const [localFilters, setLocalFilters] = useState(filters);
  const [seriNoInput, setSeriNoInput] = useState(filters.seri_no || '');

  useEffect(() => {
    fetchKategoriler();
  }, []);

  useEffect(() => {
    setLocalFilters(filters);
    setSeriNoInput(filters.seri_no || '');
  }, [filters]);

  // Debounced seri_no filter - user typing için 400ms bekle
  useEffect(() => {
    if (seriNoInput === (localFilters.seri_no || '')) return;
    const t = setTimeout(() => {
      const newFilters = { ...localFilters, seri_no: seriNoInput };
      setLocalFilters(newFilters);
      onFilterChange(newFilters);
    }, 400);
    return () => clearTimeout(t);
  }, [seriNoInput]); // eslint-disable-line

  useEffect(() => {
    // Extract unique firma names from raporlar
    if (raporlar && raporlar.length > 0) {
      const uniqueFirmalar = [...new Set(raporlar.map(r => r.firma).filter(Boolean))].sort();
      setFirmalar(uniqueFirmalar);
    }
  }, [raporlar]);

  const fetchKategoriler = async () => {
    try {
      const token = localStorage.getItem('token');
      const response = await axios.get(`${API}/kategoriler`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      setKategoriler(response.data);
    } catch (error) {
      toast.error('Kategoriler yüklenemedi');
    }
  };

  const handleFilterChange = (field, value) => {
    const newFilters = { ...localFilters, [field]: value };
    // Kategori değişince alt_kategori'yi resetle
    if (field === 'kategori') {
      newFilters.alt_kategori = '';
    }
    setLocalFilters(newFilters);
    onFilterChange(newFilters);
  };

  const handleClearFilters = () => {
    const clearedFilters = { kategori: '', alt_kategori: '', periyot: '', uygunluk: '', firma: '', seri_no: '' };
    setLocalFilters(clearedFilters);
    setSeriNoInput('');
    onFilterChange(clearedFilters);
  };

  const hasActiveFilters = localFilters.kategori || localFilters.alt_kategori || localFilters.periyot || localFilters.uygunluk || localFilters.firma || localFilters.seri_no;

  // Listeden kaldırılmış (eski) kategorilerle kayıtlı raporlar da filtrelenebilsin: değerleri raporlardan topla
  const tumKategoriler = useMemo(() => {
    const adlar = new Set(kategoriler.map((k) => k.isim));
    const eski = {};
    (raporlar || []).forEach((r) => {
      if (!r?.kategori || adlar.has(r.kategori)) return;
      if (!eski[r.kategori]) eski[r.kategori] = new Set();
      if (r.alt_kategori) eski[r.kategori].add(r.alt_kategori);
    });
    return [...kategoriler, ...Object.entries(eski).map(([isim, s]) => ({ id: `eski-${isim}`, isim, alt_kategoriler: [...s], eski: true }))];
  }, [kategoriler, raporlar]);

  // Seçili kategoriye ait ekipman türleri (alt kategoriler)
  const selectedKategoriObj = tumKategoriler.find((k) => k.isim === localFilters.kategori);
  const altKategoriler = selectedKategoriObj?.alt_kategoriler || [];

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <Label className="text-sm font-semibold text-gray-700">Filtreler</Label>
        {hasActiveFilters && (
          <Button
            variant="ghost"
            size="sm"
            onClick={handleClearFilters}
            className="text-red-600 hover:text-red-700 hover:bg-red-50"
            data-testid="clear-filters-button"
          >
            <X className="h-4 w-4 mr-1" />
            Filtreleri Temizle
          </Button>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
        {/* Kategori Filter */}
        <div className="space-y-1">
          <Label className="text-xs text-gray-600">Kategori</Label>
          <Select
            value={localFilters.kategori || "__all__"}
            onValueChange={(value) => handleFilterChange('kategori', value === "__all__" ? "" : value)}
          >
            <SelectTrigger aria-label="Kategori" data-testid="filter-kategori-select">
              <SelectValue placeholder="Tüm kategoriler" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__all__">Tüm kategoriler</SelectItem>
              {tumKategoriler.map((kat) => (
                <SelectItem key={kat.id} value={kat.isim}>
                  {kat.isim}{kat.eski ? ' (eski)' : ''}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* Alt Kategori Filter - sadece kategori seçili ve alt kategoriler varsa aktif */}
        <div className="space-y-1">
          <Label className="text-xs text-gray-600">Ekipman Türü</Label>
          <Select
            value={localFilters.alt_kategori || "__all__"}
            onValueChange={(value) => handleFilterChange('alt_kategori', value === "__all__" ? "" : value)}
            disabled={!localFilters.kategori || altKategoriler.length === 0}
          >
            <SelectTrigger aria-label="Ekipman türü" data-testid="filter-alt-kategori-select">
              <SelectValue placeholder={!localFilters.kategori ? 'Önce kategori seçin' : (altKategoriler.length === 0 ? 'Ekipman türü yok' : 'Tüm ekipman türleri')} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__all__">Tüm ekipman türleri</SelectItem>
              {altKategoriler.map((altKat) => (
                <SelectItem key={altKat} value={altKat}>
                  {altKat}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* Firma Filter */}
        <div className="space-y-1">
          <Label className="text-xs text-gray-600">Firma</Label>
          <Select
            value={localFilters.firma || "__all__"}
            onValueChange={(value) => handleFilterChange('firma', value === "__all__" ? "" : value)}
          >
            <SelectTrigger aria-label="Firma" data-testid="filter-firma-select">
              <SelectValue placeholder="Tüm firmalar" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__all__">Tüm firmalar</SelectItem>
              {firmalar.map((firma) => (
                <SelectItem key={firma} value={firma}>
                  {firma}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* Periyot Filter */}
        <div className="space-y-1">
          <Label className="text-xs text-gray-600">Periyot</Label>
          <Select
            value={localFilters.periyot || "__all__"}
            onValueChange={(value) => handleFilterChange('periyot', value === "__all__" ? "" : value)}
          >
            <SelectTrigger aria-label="Periyot" data-testid="filter-periyot-select">
              <SelectValue placeholder="Tüm periyotlar" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__all__">Tüm periyotlar</SelectItem>
              <SelectItem value="3 Aylık">3 Aylık</SelectItem>
              <SelectItem value="6 Aylık">6 Aylık</SelectItem>
              <SelectItem value="12 Aylık">12 Aylık</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {/* Uygunluk Filter */}
        <div className="space-y-1">
          <Label className="text-xs text-gray-600">Uygunluk</Label>
          <Select
            value={localFilters.uygunluk || "__all__"}
            onValueChange={(value) => handleFilterChange('uygunluk', value === "__all__" ? "" : value)}
          >
            <SelectTrigger aria-label="Uygunluk" data-testid="filter-uygunluk-select">
              <SelectValue placeholder="Tüm durumlar" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__all__">Tüm durumlar</SelectItem>
              <SelectItem value="Uygun">Uygun</SelectItem>
              <SelectItem value="Uygun Değil">Uygun Değil</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {/* Seri No Filter */}
        <div className="space-y-1">
          <Label className="text-xs text-gray-600">Seri No</Label>
          <Input
            type="text"
            value={seriNoInput}
            onChange={(e) => setSeriNoInput(e.target.value)}
            placeholder="Seri no ara..."
            className="h-10"
            data-testid="filter-seri-no-input"
          />
        </div>
      </div>
    </div>
  );
};

export default FiltrelemePanel;