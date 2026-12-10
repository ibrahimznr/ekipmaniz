/**
 * DuzeltmeFormu — kalemi düzeltme: yeni miktar (ve isteğe bağlı diğer alanlar) + ZORUNLU sebep.
 * Proje miktarı değiştirilemez; boş bırakılan "yeni miktar" düzeltmeyi kaldırır (proje miktarı geçerli olur).
 * Sebep 5 karakterden kısaysa form gönderilmez, hata formda gösterilir.
 * ilkSebep: sebep alanının ön dolgusu (ör. saha uyarısından gelince "Saha tüketimine göre…").
 * benzerGetir(): verilirse yeni miktar girildiğinde "aynı blok tipindeki diğer listelere de uygula" seçeneği çıkar;
 *   seçilen kalem kimlikleri onKaydet'in ikinci argümanıdır (her liste için ayrı düzeltme kaydı oluşur).
 */
import React, { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import FormEylemCubugu from '@/components/mobil/FormEylemCubugu';
import { ChevronDown, Loader2 } from 'lucide-react';
import { normalizeCap } from '@/utils/metrajCap';
import { BIRIMLER, GUVENLER, SEBEP_EN_AZ, sayi } from './metrajOrtak';

const SECIM = 'flex h-12 md:h-10 w-full rounded-md border border-input bg-background px-3 text-base md:text-sm';
const sayiOku = (v) => {
  const s = String(v ?? '').trim().replace(/\s/g, '').replace(',', '.');
  if (s === '') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
};

const SEBEP_ONERILERI = ['Saha tüketimine göre', 'İmalat ölçüsüne göre', 'Proje revizyonu'];

export default function DuzeltmeFormu({ kalem, oneri, onKaydet, onIptal, kaydediliyor, sunucuHatasi, ilkSebep, benzerGetir }) {
  const [miktar, setMiktar] = useState(kalem.duzeltilmis_miktar ?? '');
  const [diger, setDiger] = useState({
    cap: kalem.cap || '', malzeme: kalem.malzeme || '', bolum: kalem.bolum || '', birim: kalem.birim || 'm',
    fire_orani: kalem.fire_orani ?? 0, guven: kalem.guven || 'yüksek', not: kalem.not || '',
  });
  const [digerAcik, setDigerAcik] = useState(false);
  const [sebep, setSebep] = useState(ilkSebep || '');
  const [hata, setHata] = useState('');
  const [benzerAcik, setBenzerAcik] = useState(false);
  const [benzerler, setBenzerler] = useState(null);
  const [secili, setSecili] = useState(() => new Set());
  useEffect(() => {
    if (!benzerAcik || benzerler || !benzerGetir) return;
    benzerGetir().then((b) => { setBenzerler(b); setSecili(new Set(b.map((x) => x.kalem_id))); }).catch(() => setBenzerler([]));
  }, [benzerAcik, benzerler, benzerGetir]);
  const yeniMiktar = sayiOku(miktar);
  const benzerUygun = !!benzerGetir && yeniMiktar !== null && !Number.isNaN(yeniMiktar);
  const dg = (k) => (e) => setDiger((x) => ({ ...x, [k]: e.target.value }));

  const gonder = (e) => {
    e.preventDefault();
    const degisen = {};
    const m = sayiOku(miktar);
    if (Number.isNaN(m) || (m !== null && m < 0)) { setHata('Yeni miktar 0 veya daha büyük bir sayı olmalı'); return; }
    if (m !== (kalem.duzeltilmis_miktar ?? null)) degisen.duzeltilmis_miktar = m;
    if (digerAcik) {
      const cap = normalizeCap(diger.cap);
      if (cap !== (kalem.cap || '')) degisen.cap = cap;
      if (!diger.malzeme.trim()) { setHata('Malzeme boş olamaz'); return; }
      if (diger.malzeme.trim() !== kalem.malzeme) degisen.malzeme = diger.malzeme.trim();
      if (diger.bolum.trim() !== (kalem.bolum || '')) degisen.bolum = diger.bolum.trim();
      if (diger.birim !== kalem.birim && BIRIMLER.includes(diger.birim)) degisen.birim = diger.birim;
      const fire = sayiOku(diger.fire_orani);
      if (fire === null || Number.isNaN(fire) || fire < 0 || fire > 100) { setHata('Fire oranı 0–100 arası olmalı'); return; }
      if (fire !== Number(kalem.fire_orani)) degisen.fire_orani = fire;
      if (diger.guven !== kalem.guven) degisen.guven = diger.guven;
      if (diger.not.trim() !== (kalem.not || '')) degisen.not = diger.not.trim();
    }
    if (!Object.keys(degisen).length) { setHata('Değişiklik yok'); return; }
    if (sebep.trim().length < SEBEP_EN_AZ) {
      setHata(`Düzeltme sebebi zorunlu (en az ${SEBEP_EN_AZ} karakter). Ör. "Kollektör sahada 2,40 m imal edildi"`);
      return;
    }
    setHata('');
    const benzerIdler = benzerAcik && benzerUygun && 'duzeltilmis_miktar' in degisen ? [...secili] : [];
    onKaydet({ ...degisen, sebep: sebep.trim() }, benzerIdler);
  };

  const gosterilenHata = hata || sunucuHatasi;
  return (
    <form onSubmit={gonder} className="space-y-3" data-testid="duzeltme-formu" noValidate>
      <div className="grid grid-cols-2 gap-3 rounded-lg bg-slate-50 p-3 text-govde">
        <div>
          <div className="text-ikincil text-gray-500">Proje miktarı (değiştirilemez)</div>
          <div className="font-semibold" data-testid="df-proje">{sayi(kalem.proje_miktari)} {kalem.birim}</div>
        </div>
        <div>
          <div className="text-ikincil text-gray-500">Şu an geçerli</div>
          <div className="font-semibold">{sayi(kalem.gecerli_miktar)} {kalem.birim}</div>
        </div>
      </div>
      {kalem.guven === 'ölçülemez' && (
        <p className="rounded-md border border-orange-200 bg-orange-50 px-3 py-2 text-govde text-orange-800">
          Ölçülemez kalem — imalat ölçüsünü girin.
        </p>
      )}
      <div>
        <Label htmlFor="df-miktar">Yeni miktar ({kalem.birim})</Label>
        <Input id="df-miktar" inputMode="decimal" autoFocus value={miktar} onChange={(e) => setMiktar(e.target.value)}
          placeholder="Boş = düzeltme yok, proje miktarı geçerli" className="h-12 text-lg md:h-10 md:text-base" data-testid="df-miktar" />
      </div>

      <button type="button" className="flex min-h-dokunma items-center gap-1 text-govde font-medium text-emerald-700 md:min-h-0"
        onClick={() => setDigerAcik((x) => !x)} aria-expanded={digerAcik}>
        <ChevronDown className={`h-4 w-4 transition ${digerAcik ? 'rotate-180' : ''}`} />Çap, malzeme, fire ve diğer alanlar
      </button>
      {digerAcik && (
        <div className="grid grid-cols-2 gap-3" data-testid="df-diger">
          <div>
            <Label htmlFor="df-cap">Çap</Label>
            <Input id="df-cap" value={diger.cap} onChange={dg('cap')} maxLength={40} className="h-12 md:h-10" />
          </div>
          <div>
            <Label htmlFor="df-fire">Fire %</Label>
            <Input id="df-fire" inputMode="decimal" value={diger.fire_orani} onChange={dg('fire_orani')} className="h-12 md:h-10" />
          </div>
          <div className="col-span-2">
            <Label htmlFor="df-malzeme">Malzeme</Label>
            <Input id="df-malzeme" list="df-malzemeler" value={diger.malzeme} onChange={dg('malzeme')} maxLength={200} className="h-12 md:h-10" />
            <datalist id="df-malzemeler">{(oneri?.malzemeler || []).map((m) => <option key={m} value={m} />)}</datalist>
          </div>
          <div className="col-span-2">
            <Label htmlFor="df-bolum">Bölüm</Label>
            <Input id="df-bolum" list="df-bolumler" value={diger.bolum} onChange={dg('bolum')} maxLength={120} className="h-12 md:h-10" />
            <datalist id="df-bolumler">{(oneri?.bolumler || []).map((m) => <option key={m} value={m} />)}</datalist>
          </div>
          <div>
            <Label htmlFor="df-birim">Birim</Label>
            <select id="df-birim" className={SECIM} value={diger.birim} onChange={dg('birim')}>
              {!BIRIMLER.includes(diger.birim) && <option value={diger.birim}>{diger.birim}</option>}
              {BIRIMLER.map((b) => <option key={b} value={b}>{b}</option>)}
            </select>
          </div>
          <div>
            <Label htmlFor="df-guven">Güven</Label>
            <select id="df-guven" className={SECIM} value={diger.guven} onChange={dg('guven')}>
              {GUVENLER.map((g) => <option key={g} value={g}>{g}</option>)}
            </select>
          </div>
          <div className="col-span-2">
            <Label htmlFor="df-not">Not</Label>
            <Input id="df-not" value={diger.not} onChange={dg('not')} maxLength={1000} className="h-12 md:h-10" />
          </div>
        </div>
      )}

      {benzerUygun && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-3" data-testid="df-benzer">
          <label className="flex min-h-dokunma items-start gap-2 text-govde md:min-h-0">
            <input type="checkbox" className="mt-0.5 h-5 w-5" checked={benzerAcik} onChange={(e) => setBenzerAcik(e.target.checked)} data-testid="df-benzer-ac" />
            <span>Bu ölçüyü aynı blok tipindeki diğer listelere de uygula <span className="text-gray-600">(her liste için ayrı düzeltme kaydı)</span></span>
          </label>
          {benzerAcik && (
            benzerler === null ? <p className="mt-2 flex items-center gap-1 text-govde text-gray-600"><Loader2 className="h-4 w-4 animate-spin" />Aranıyor…</p>
              : !benzerler.length ? <p className="mt-2 text-govde text-gray-600">Aynı blok tipinde aynı malzeme/çap/bölümde başka kalem yok.</p>
                : (
                  <ul className="mt-2 space-y-1">
                    {benzerler.map((b) => (
                      <li key={b.kalem_id}>
                        <label className="flex min-h-dokunma items-center gap-2 text-govde md:min-h-0">
                          <input type="checkbox" className="h-5 w-5" checked={secili.has(b.kalem_id)}
                            onChange={(e) => setSecili((s) => { const y = new Set(s); if (e.target.checked) y.add(b.kalem_id); else y.delete(b.kalem_id); return y; })} />
                          <span className="min-w-0 flex-1">{b.proje_adi || 'Projesiz'} · {b.liste_baslik}
                            <span className="text-gray-500"> · şu an {sayi(b.gecerli_miktar)} {kalem.birim}{b.durum === 'onaylı' ? ' · onaylı liste kontrole döner' : ''}</span></span>
                        </label>
                      </li>
                    ))}
                  </ul>
                )
          )}
        </div>
      )}

      <div>
        <Label htmlFor="df-sebep">Sebep <span className="text-red-600">*</span></Label>
        <div className="mb-1 flex flex-wrap gap-1">
          {SEBEP_ONERILERI.map((o) => (
            <button key={o} type="button" onClick={() => setSebep((s) => (s.trim() ? (s.startsWith(o) ? s : `${o}: ${s}`) : `${o}: `))}
              className="min-h-dokunma rounded-full border bg-white px-3 text-ikincil text-gray-700 md:min-h-0 md:py-0.5">{o}</button>
          ))}
        </div>
        <Textarea id="df-sebep" rows={2} value={sebep} onChange={(e) => setSebep(e.target.value)} maxLength={500}
          placeholder="Ör. Kollektör sahada 2,40 m imal edildi" aria-invalid={!!gosterilenHata && sebep.trim().length < SEBEP_EN_AZ}
          className="text-base md:text-sm" data-testid="df-sebep" />
      </div>
      {gosterilenHata && <p className="text-govde text-red-600" role="alert" data-testid="df-hata">{gosterilenHata}</p>}
      <FormEylemCubugu>
        <Button type="button" variant="outline" onClick={onIptal} className="min-h-dokunma md:min-h-0">İptal</Button>
        <Button type="submit" disabled={kaydediliyor} className="min-h-dokunma md:min-h-0" data-testid="df-kaydet">
          {kaydediliyor && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Düzeltmeyi kaydet
        </Button>
      </FormEylemCubugu>
    </form>
  );
}
