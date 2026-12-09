/**
 * ListeFormu — metraj listesi oluşturma / düzenleme (proje, blok tipi, blok adedi, sistem, başlık, fire).
 * Liste oluşturma çevrimiçi yapılır (kalem ekleme ve düzeltme çevrimdışı da çalışır).
 * Düzenlemede blok adedi değişirse sebep zorunludur (geçmişe yazılır); önceki blok adedi değişiklikleri altta listelenir.
 */
import React, { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import FormEylemCubugu from '@/components/mobil/FormEylemCubugu';
import { Loader2 } from 'lucide-react';
import { SEBEP_EN_AZ, SISTEMLER, tarihSaat } from './metrajOrtak';

const SECIM = 'flex h-12 md:h-10 w-full rounded-md border border-input bg-background px-3 text-base md:text-sm';

export default function ListeFormu({ projeler, blokTipleri = [], ilk, onKaydet, onIptal, kaydediliyor, blokGecmisi = [] }) {
  const [f, setF] = useState(() => ({
    proje_id: ilk?.proje_id || '', blok_tipi: ilk?.blok_tipi || '', blok_adedi: ilk?.blok_adedi ?? 1,
    sistem: ilk?.sistem || 'Isıtma', baslik: ilk?.baslik || '', aciklama: ilk?.aciklama || '',
    varsayilan_fire_orani: ilk?.varsayilan_fire_orani ?? 10, sebep: '',
  }));
  const [hata, setHata] = useState('');
  useEffect(() => {
    if (!f.proje_id && projeler.length === 1) setF((x) => ({ ...x, proje_id: projeler[0].id }));
  }, [projeler]); // eslint-disable-line

  const degis = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const adetDegisti = !!ilk && parseInt(f.blok_adedi, 10) !== (ilk.blok_adedi ?? 1);
  const gonder = (e) => {
    e.preventDefault();
    if (!f.proje_id) { setHata('Proje seçin'); return; }
    const adet = parseInt(f.blok_adedi, 10);
    if (!adet || adet < 1) { setHata('Blok adedi en az 1 olmalı'); return; }
    if (adetDegisti && f.sebep.trim().length < SEBEP_EN_AZ) {
      setHata(`Blok adedi değişikliği için sebep yazın (en az ${SEBEP_EN_AZ} karakter)`); return;
    }
    const fire = Number(String(f.varsayilan_fire_orani).replace(',', '.'));
    if (Number.isNaN(fire) || fire < 0 || fire > 100) { setHata('Fire oranı 0–100 arası olmalı'); return; }
    setHata('');
    onKaydet({ ...f, blok_tipi: f.blok_tipi.trim(), blok_adedi: adet, varsayilan_fire_orani: fire, sebep: f.sebep.trim() });
  };

  return (
    <form onSubmit={gonder} className="space-y-3" data-testid="metraj-liste-formu">
      <div>
        <Label htmlFor="ml-proje">Proje / şantiye</Label>
        <select id="ml-proje" className={SECIM} value={f.proje_id} onChange={degis('proje_id')} data-testid="ml-proje">
          <option value="">Seçin…</option>
          {projeler.map((p) => <option key={p.id} value={p.id}>{p.proje_adi}</option>)}
        </select>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <Label htmlFor="ml-blok">Blok tipi</Label>
          <Input id="ml-blok" list="ml-blok-onerileri" placeholder="A, A1, B…" value={f.blok_tipi}
            onChange={degis('blok_tipi')} maxLength={40} className="h-12 md:h-10" data-testid="ml-blok" />
          <datalist id="ml-blok-onerileri">{blokTipleri.map((b) => <option key={b} value={b} />)}</datalist>
        </div>
        <div>
          <Label htmlFor="ml-adet">Blok adedi</Label>
          <Input id="ml-adet" type="number" inputMode="numeric" min={1} value={f.blok_adedi}
            onChange={degis('blok_adedi')} className="h-12 md:h-10" data-testid="ml-adet" />
        </div>
      </div>
      {adetDegisti && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3">
          <Label htmlFor="ml-adet-sebep">
            Blok adedi {ilk.blok_adedi ?? 1} → {f.blok_adedi || '?'}: sebep <span className="text-red-600">*</span>
          </Label>
          <Input id="ml-adet-sebep" value={f.sebep} onChange={degis('sebep')} maxLength={500}
            placeholder="Ör. Vaziyet planı rev.3: B tipi 12 blok" className="mt-1 h-12 bg-white md:h-10" data-testid="ml-adet-sebep" />
          <p className="mt-1 text-ikincil text-amber-900">Bütün toplamlar değişir; değişiklik sebebiyle geçmişe yazılır.</p>
        </div>
      )}
      {blokGecmisi.length > 0 && (
        <details className="rounded-lg border px-3 py-2 text-ikincil text-gray-700">
          <summary className="cursor-pointer font-medium">Blok adedi geçmişi ({blokGecmisi.length})</summary>
          <ul className="mt-2 space-y-1.5">
            {blokGecmisi.map((g) => (
              <li key={g.id}>
                <b>{g.eski_deger} → {g.yeni_deger}</b> · {g.sebep} · {g.kullanici_adi} · {tarihSaat(g.tarih)}
              </li>
            ))}
          </ul>
        </details>
      )}
      <div className="grid grid-cols-2 gap-3">
        <div>
          <Label htmlFor="ml-sistem">Sistem</Label>
          <select id="ml-sistem" className={SECIM} value={f.sistem} onChange={degis('sistem')} data-testid="ml-sistem">
            {SISTEMLER.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
        <div>
          <Label htmlFor="ml-fire">Varsayılan fire %</Label>
          <Input id="ml-fire" inputMode="decimal" value={f.varsayilan_fire_orani}
            onChange={degis('varsayilan_fire_orani')} className="h-12 md:h-10" data-testid="ml-fire" />
        </div>
      </div>
      <div>
        <Label htmlFor="ml-baslik">Başlık <span className="text-ikincil text-gray-500">(boşsa sistem + blok)</span></Label>
        <Input id="ml-baslik" value={f.baslik} onChange={degis('baslik')} maxLength={200} className="h-12 md:h-10" />
      </div>
      <div>
        <Label htmlFor="ml-aciklama">Açıklama</Label>
        <Textarea id="ml-aciklama" rows={2} value={f.aciklama} onChange={degis('aciklama')} maxLength={2000} />
      </div>
      {hata && <p className="text-govde text-red-600" role="alert">{hata}</p>}
      <FormEylemCubugu>
        <Button type="button" variant="outline" onClick={onIptal} className="min-h-dokunma md:min-h-0">İptal</Button>
        <Button type="submit" disabled={kaydediliyor} className="min-h-dokunma md:min-h-0" data-testid="ml-kaydet">
          {kaydediliyor && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Kaydet
        </Button>
      </FormEylemCubugu>
    </form>
  );
}
