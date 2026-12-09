/**
 * HizliGiris — aynı malzemeden birden çok çapı tek seferde girme (çap satırı ekle/çıkar).
 * Girilen miktar kalemin proje miktarı olur (sonradan yalnızca sebepli düzeltmeyle değişir).
 * Çevrimdışıyken kuyruğa girer; internet gelince gönderilir.
 */
import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import FormEylemCubugu from '@/components/mobil/FormEylemCubugu';
import { Loader2, Minus, Plus } from 'lucide-react';
import { normalizeCap } from '@/utils/metrajCap';
import { BIRIMLER, GUVENLER } from './metrajOrtak';

const SECIM = 'flex h-12 md:h-10 w-full rounded-md border border-input bg-background px-3 text-base md:text-sm';
const bosSatir = () => ({ anahtar: Math.random().toString(36).slice(2), cap: '', miktar: '' });
const sayiOku = (v) => {
  const s = String(v ?? '').trim().replace(/\s/g, '').replace(',', '.');
  if (s === '') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
};

export default function HizliGiris({ oneri, varsayilanFire, onKaydet, onIptal, kaydediliyor }) {
  const [ortak, setOrtak] = useState({ bolum: '', malzeme: '', birim: 'm', guven: 'yüksek', fire_orani: String(varsayilanFire ?? 10), not: '' });
  const [satirlar, setSatirlar] = useState([bosSatir()]);
  const [hata, setHata] = useState('');

  const ortakDegis = (k) => (e) => setOrtak((x) => ({ ...x, [k]: e.target.value }));
  const satirDegis = (i, k) => (e) => setSatirlar((s) => s.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)));

  const gonder = (e) => {
    e.preventDefault();
    if (!ortak.malzeme.trim()) { setHata('Malzeme zorunlu'); return; }
    const fire = sayiOku(ortak.fire_orani);
    if (fire === null || Number.isNaN(fire) || fire < 0 || fire > 100) { setHata('Fire oranı 0–100 arası olmalı'); return; }
    let dolu = satirlar.filter((s) => s.cap.trim() || String(s.miktar).trim());
    // Ölçülemez kalem (ör. kollektör) çapsız ve miktarsız tek kalem olarak girilebilir
    if (!dolu.length && ortak.guven === 'ölçülemez') dolu = [satirlar[0]];
    if (!dolu.length) { setHata('En az bir satıra miktar girin'); return; }
    const kalemler = [];
    for (const s of dolu) {
      const m = sayiOku(s.miktar);
      if (Number.isNaN(m) || (m !== null && m < 0)) { setHata(`Geçersiz miktar: "${s.miktar}"`); return; }
      if (m === null && ortak.guven !== 'ölçülemez') { setHata('Miktar boş bırakılamaz (yalnızca "ölçülemez" kalemlerde boş olabilir)'); return; }
      kalemler.push({
        bolum: ortak.bolum.trim(), malzeme: ortak.malzeme.trim(), cap: normalizeCap(s.cap), birim: ortak.birim,
        proje_miktari: m, fire_orani: fire, guven: ortak.guven, not: ortak.not.trim(),
      });
    }
    setHata('');
    onKaydet(kalemler);
  };

  return (
    <form onSubmit={gonder} className="space-y-3" data-testid="hizli-giris">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <Label htmlFor="hg-malzeme">Malzeme</Label>
          <Input id="hg-malzeme" list="hg-malzemeler" value={ortak.malzeme} onChange={ortakDegis('malzeme')}
            placeholder="Siyah çelik boru…" maxLength={200} className="h-12 md:h-10" data-testid="hg-malzeme" />
          <datalist id="hg-malzemeler">{(oneri?.malzemeler || []).map((m) => <option key={m} value={m} />)}</datalist>
        </div>
        <div>
          <Label htmlFor="hg-bolum">Bölüm</Label>
          <Input id="hg-bolum" list="hg-bolumler" value={ortak.bolum} onChange={ortakDegis('bolum')}
            placeholder="Kazan dairesi, Kolonlar…" maxLength={120} className="h-12 md:h-10" data-testid="hg-bolum" />
          <datalist id="hg-bolumler">{(oneri?.bolumler || []).map((m) => <option key={m} value={m} />)}</datalist>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <div>
          <Label htmlFor="hg-birim">Birim</Label>
          <select id="hg-birim" className={SECIM} value={ortak.birim} onChange={ortakDegis('birim')} data-testid="hg-birim">
            {BIRIMLER.map((b) => <option key={b} value={b}>{b}</option>)}
          </select>
        </div>
        <div>
          <Label htmlFor="hg-fire">Fire %</Label>
          <Input id="hg-fire" inputMode="decimal" value={ortak.fire_orani} onChange={ortakDegis('fire_orani')} className="h-12 md:h-10" />
        </div>
        <div>
          <Label htmlFor="hg-guven">Güven</Label>
          <select id="hg-guven" className={SECIM} value={ortak.guven} onChange={ortakDegis('guven')} data-testid="hg-guven">
            {GUVENLER.map((g) => <option key={g} value={g}>{g}</option>)}
          </select>
        </div>
      </div>
      {ortak.guven === 'ölçülemez' && (
        <p className="rounded-md border border-orange-200 bg-orange-50 px-3 py-2 text-govde text-orange-800">
          Ölçülemez kalem: projede sembolle çizilmiş, gerçek boyu imalata bağlı. Miktar boş kalabilir; imalat ölçüsü sonra düzeltme olarak girilir.
        </p>
      )}

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Çap ve miktarlar</legend>
        {satirlar.map((s, i) => {
          const norm = normalizeCap(s.cap);
          return (
            <div key={s.anahtar} className="flex items-start gap-2" data-testid="hg-satir">
              <div className="flex-1">
                <Label htmlFor={`hg-cap-${i}`} className="sr-only">Çap</Label>
                <Input id={`hg-cap-${i}`} value={s.cap} onChange={satirDegis(i, 'cap')} placeholder={'Çap (1¼", DN50, Ø110)'}
                  maxLength={40} className="h-12 md:h-10" data-testid="hg-cap" />
                {norm && norm !== s.cap.trim() && <span className="text-ikincil text-gray-500">→ {norm}</span>}
              </div>
              <div className="w-28">
                <Label htmlFor={`hg-miktar-${i}`} className="sr-only">Miktar</Label>
                <Input id={`hg-miktar-${i}`} inputMode="decimal" value={s.miktar} onChange={satirDegis(i, 'miktar')}
                  placeholder={`Miktar (${ortak.birim})`} className="h-12 md:h-10" data-testid="hg-miktar" />
              </div>
              <Button type="button" variant="ghost" size="icon" className="h-12 w-12 md:h-10 md:w-10 shrink-0"
                aria-label="Çap satırını çıkar" disabled={satirlar.length === 1}
                onClick={() => setSatirlar((x) => x.filter((_, j) => j !== i))}>
                <Minus className="h-4 w-4" />
              </Button>
            </div>
          );
        })}
        <Button type="button" variant="outline" size="sm" className="min-h-dokunma md:min-h-0"
          onClick={() => setSatirlar((x) => [...x, bosSatir()])} data-testid="hg-satir-ekle">
          <Plus className="mr-1 h-4 w-4" />Çap satırı ekle
        </Button>
      </fieldset>

      <div>
        <Label htmlFor="hg-not">Not</Label>
        <Input id="hg-not" value={ortak.not} onChange={ortakDegis('not')} maxLength={1000} className="h-12 md:h-10" />
      </div>
      {hata && <p className="text-govde text-red-600" role="alert" data-testid="hg-hata">{hata}</p>}
      <FormEylemCubugu>
        <Button type="button" variant="outline" onClick={onIptal} className="min-h-dokunma md:min-h-0">İptal</Button>
        <Button type="submit" disabled={kaydediliyor} className="min-h-dokunma md:min-h-0" data-testid="hg-kaydet">
          {kaydediliyor && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Kalemleri ekle
        </Button>
      </FormEylemCubugu>
    </form>
  );
}
