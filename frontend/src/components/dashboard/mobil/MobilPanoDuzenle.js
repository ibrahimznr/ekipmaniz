/**
 * MobilPanoDuzenle — mobil Ana Sayfa "Düzenle": panel sırası/görünürlüğü ve Hızlı İşlemler seçimi.
 * Masaüstü tercihlerinden ayrı kaydedilir (mobilPanoTercihleri.js).
 */
import React, { useEffect, useState } from 'react';
import { ArrowUp, ArrowDown } from 'lucide-react';
import { toast } from 'sonner';
import AltSayfa from '@/components/mobil/AltSayfa';
import { Switch } from '@/components/ui/switch';
import { Checkbox } from '@/components/ui/checkbox';
import { Button } from '@/components/ui/button';
import {
  MOBIL_PANELLER, HIZLI_EN_FAZLA, izinliHizliIslemler, tercihVarsayilan,
} from '@/components/dashboard/mobil/mobilPanoTercihleri';

export default function MobilPanoDuzenle({ acik, kapat, user, tercih, kaydet }) {
  const [yerel, setYerel] = useState(tercih);
  useEffect(() => { if (acik) setYerel(tercih); }, [acik, tercih]);

  const panelAdi = (k) => MOBIL_PANELLER.find((p) => p.key === k)?.label || k;
  const tasi = (i, yon) => {
    const p = [...yerel.paneller];
    const j = i + yon;
    if (j < 0 || j >= p.length) return;
    [p[i], p[j]] = [p[j], p[i]];
    setYerel({ ...yerel, paneller: p });
  };
  const gorunurluk = (i) => {
    const p = yerel.paneller.map((x, k) => (k === i ? { ...x, gorunur: !x.gorunur } : x));
    setYerel({ ...yerel, paneller: p });
  };
  const hizliDegistir = (key) => {
    const var_ = yerel.hizli.includes(key);
    if (!var_ && yerel.hizli.length >= HIZLI_EN_FAZLA) {
      toast.error(`En fazla ${HIZLI_EN_FAZLA} hızlı işlem seçebilirsiniz`);
      return;
    }
    setYerel({ ...yerel, hizli: var_ ? yerel.hizli.filter((k) => k !== key) : [...yerel.hizli, key] });
  };

  return (
    <AltSayfa acik={acik} kapat={kapat} baslik="Ana Sayfayı Düzenle" aciklama="Bu ayarlar yalnızca mobil görünüm için kaydedilir" testId="mobil-pano-duzenle">
      <h3 className="text-ikincil font-bold uppercase tracking-wider text-gray-500 mt-1 mb-1">Paneller</h3>
      <ul className="divide-y rounded-lg border">
        {yerel.paneller.map((p, i) => (
          <li key={p.key} className="flex items-center gap-1 pl-3 pr-1">
            <label htmlFor={`mp-${p.key}`} className="flex-1 min-w-0 text-govde text-gray-800 py-3 truncate">{panelAdi(p.key)}</label>
            <Switch id={`mp-${p.key}`} checked={p.gorunur} onCheckedChange={() => gorunurluk(i)} aria-label={`${panelAdi(p.key)} görünür`} />
            <button type="button" onClick={() => tasi(i, -1)} disabled={i === 0} className="w-12 h-12 flex items-center justify-center text-gray-600 disabled:opacity-30" aria-label={`${panelAdi(p.key)} yukarı taşı`}>
              <ArrowUp className="h-5 w-5" />
            </button>
            <button type="button" onClick={() => tasi(i, 1)} disabled={i === yerel.paneller.length - 1} className="w-12 h-12 flex items-center justify-center text-gray-600 disabled:opacity-30" aria-label={`${panelAdi(p.key)} aşağı taşı`}>
              <ArrowDown className="h-5 w-5" />
            </button>
          </li>
        ))}
      </ul>

      <h3 className="text-ikincil font-bold uppercase tracking-wider text-gray-500 mt-4 mb-1">
        Hızlı İşlemler ({yerel.hizli.length}/{HIZLI_EN_FAZLA})
      </h3>
      <ul className="divide-y rounded-lg border">
        {izinliHizliIslemler(user).map((it) => (
          <li key={it.key}>
            <label className="flex items-center gap-3 px-3 min-h-dokunma text-govde text-gray-800">
              <Checkbox checked={yerel.hizli.includes(it.key)} onCheckedChange={() => hizliDegistir(it.key)} />
              {it.label}
            </label>
          </li>
        ))}
      </ul>

      <div className="form-eylem-cubugu mt-4 flex gap-2 bg-white py-2 [&>*]:flex-1" style={{ bottom: 0 }}>
        <Button variant="outline" onClick={() => setYerel(tercihVarsayilan(user))}>Varsayılan</Button>
        <Button className="bg-blue-600 hover:bg-blue-700" onClick={() => { kaydet(yerel); kapat(); }} data-testid="mobil-pano-kaydet">Kaydet</Button>
      </div>
    </AltSayfa>
  );
}
