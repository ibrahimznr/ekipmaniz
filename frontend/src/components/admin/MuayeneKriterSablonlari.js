/**
 * Yönetim Paneli › Muayene Kriter Şablonları (backend: /api/muayene-kriter-sablonlari).
 * Her kategori ve ekipman türü için hazır muayene kriteri listesi; ekipman formunda kategori/tür
 * seçilince otomatik gelir. Tür şablonu yoksa kategorinin genel şablonu kullanılır.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Loader2, ListChecks, Save, Trash2 } from 'lucide-react';
import api from '@/utils/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { ORNEK_KRITERLER } from '@/components/rapor/MuayeneFormu';

const GENEL = '';   // ekipman türü seçilmedi → kategorinin genel şablonu
const hata = (e, v) => {
  const d = e?.response?.data?.detail;
  return Array.isArray(d) ? (d[0]?.msg || v) : (d || v);
};
const secimSinifi = 'h-11 w-full rounded-md border border-input bg-background px-3 text-sm';

export default function MuayeneKriterSablonlari() {
  const [kategoriler, setKategoriler] = useState([]);       // [{isim, turler: []}]
  const [sablonlar, setSablonlar] = useState([]);
  const [kategori, setKategori] = useState('');
  const [tur, setTur] = useState(GENEL);
  const [metin, setMetin] = useState('');
  const [yukleniyor, setYukleniyor] = useState(true);
  const [kaydediliyor, setKaydediliyor] = useState(false);

  const yukle = useCallback(async () => {
    try {
      const [k, m, s] = await Promise.all([
        api.get('/kategoriler'), api.get('/kategori-alt-kategoriler').catch(() => ({ data: {} })),
        api.get('/muayene-kriter-sablonlari'),
      ]);
      const harita = m.data || {};
      const adlar = new Set([...(k.data || []).map((x) => x.isim), ...Object.keys(harita)]);
      setKategoriler([...adlar].sort((a, b) => a.localeCompare(b, 'tr')).map((isim) => {
        const db = (k.data || []).find((x) => x.isim === isim);
        const turler = new Set([...(harita[isim] || []), ...(db?.alt_kategoriler || [])]);
        return { isim, turler: [...turler].sort((a, b) => a.localeCompare(b, 'tr')) };
      }));
      setSablonlar(s.data || []);
    } catch (e) {
      toast.error(hata(e, 'Şablonlar yüklenemedi'));
    } finally {
      setYukleniyor(false);
    }
  }, []);
  useEffect(() => { yukle(); }, [yukle]);

  const mevcut = useMemo(() => sablonlar.find((s) => s.kategori === kategori && (s.alt_kategori || GENEL) === tur),
    [sablonlar, kategori, tur]);
  const turler = kategoriler.find((k) => k.isim === kategori)?.turler || [];
  const sablonSayisi = (isim, t) => sablonlar.find((s) => s.kategori === isim && (s.alt_kategori || GENEL) === t)?.kriterler.length;

  useEffect(() => { setMetin(mevcut ? mevcut.kriterler.join('\n') : ''); }, [mevcut, kategori, tur]);

  const kriterler = metin.split('\n').map((s) => s.trim()).filter(Boolean);
  const degisti = kriterler.join('\n') !== (mevcut?.kriterler || []).join('\n');

  const sec = (k, t = GENEL) => { setKategori(k); setTur(t); };

  const kaydet = async () => {
    setKaydediliyor(true);
    try {
      await api.put('/muayene-kriter-sablonlari', { kategori, alt_kategori: tur || null, kriterler });
      toast.success('Şablon kaydedildi');
      await yukle();
    } catch (e) {
      toast.error(hata(e, 'Kaydedilemedi'));
    } finally {
      setKaydediliyor(false);
    }
  };

  const sil = async () => {
    if (!mevcut || !window.confirm('Bu şablon silinsin mi?')) return;
    try {
      await api.delete(`/muayene-kriter-sablonlari/${mevcut.id}`);
      toast.success('Şablon silindi');
      await yukle();
    } catch (e) {
      toast.error(hata(e, 'Silinemedi'));
    }
  };

  if (yukleniyor) return <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-gray-400" /></div>;

  return (
    <div className="space-y-4" data-testid="muayene-kriter-sablonlari">
      <Card>
        <CardContent className="space-y-4 p-4 sm:p-6">
          <div>
            <h2 className="text-lg font-semibold text-gray-900">Muayene kriter şablonları</h2>
            <p className="text-sm text-gray-600">
              Kategori ve ekipman türü seçip kriterleri her satıra bir tane yazın. Sahada ekipman eklenirken aynı kategori ve tür
              seçilince bu liste "Muayene Kriterleri ve Testler" bölümüne otomatik gelir. Türe özel şablon yoksa kategorinin genel şablonu kullanılır.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="mks-kategori">Kategori</Label>
              <select id="mks-kategori" className={secimSinifi} value={kategori} onChange={(e) => sec(e.target.value)} data-testid="mks-kategori">
                <option value="">Kategori seçin…</option>
                {kategoriler.map((k) => <option key={k.isim} value={k.isim}>{k.isim}</option>)}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="mks-tur">Ekipman türü</Label>
              <select id="mks-tur" className={secimSinifi} value={tur} onChange={(e) => setTur(e.target.value)} disabled={!kategori} data-testid="mks-tur">
                <option value={GENEL}>Kategorinin genel şablonu (tüm türler){sablonSayisi(kategori, GENEL) ? ` · ${sablonSayisi(kategori, GENEL)} kriter` : ''}</option>
                {turler.map((t) => (
                  <option key={t} value={t}>{t}{sablonSayisi(kategori, t) ? ` · ${sablonSayisi(kategori, t)} kriter` : ''}</option>
                ))}
              </select>
            </div>
          </div>

          {kategori && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label htmlFor="mks-kriterler">Kriterler ({kriterler.length}){mevcut ? '' : ' — yeni şablon'}</Label>
                {!metin.trim() && (
                  <Button type="button" variant="ghost" size="sm" className="h-8 text-blue-700" onClick={() => setMetin(ORNEK_KRITERLER.join('\n'))}>
                    Örnek listeyle başla
                  </Button>
                )}
              </div>
              <Textarea id="mks-kriterler" rows={12} value={metin} onChange={(e) => setMetin(e.target.value)}
                placeholder={'Her satıra bir kriter\nÖr. Halat ve bağlantı elemanlarının kontrolü'} data-testid="mks-kriterler" />
              <div className="flex flex-wrap gap-2">
                <Button type="button" onClick={kaydet} disabled={kaydediliyor || !kriterler.length || !degisti} data-testid="mks-kaydet">
                  {kaydediliyor ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Save className="mr-1.5 h-4 w-4" />}Kaydet
                </Button>
                {mevcut && (
                  <Button type="button" variant="outline" className="text-red-600" onClick={sil}>
                    <Trash2 className="mr-1.5 h-4 w-4" />Şablonu sil
                  </Button>
                )}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-4 sm:p-6">
          <h3 className="mb-3 flex items-center gap-2 font-semibold text-gray-900"><ListChecks className="h-4 w-4" />Kayıtlı şablonlar ({sablonlar.length})</h3>
          {sablonlar.length === 0 ? (
            <p className="text-sm text-gray-500">Henüz şablon yok.</p>
          ) : (
            <ul className="divide-y rounded-md border">
              {sablonlar.map((s) => (
                <li key={s.id}>
                  <button type="button" onClick={() => sec(s.kategori, s.alt_kategori || GENEL)}
                    className={`flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left text-sm hover:bg-gray-50 ${mevcut?.id === s.id ? 'bg-blue-50' : ''}`}>
                    <span className="min-w-0">
                      <span className="font-medium text-gray-900">{s.kategori}</span>
                      <span className="text-gray-500"> › {s.alt_kategori || 'Genel (tüm türler)'}</span>
                    </span>
                    <span className="shrink-0 text-xs text-gray-500">{s.kriterler.length} kriter</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
