/**
 * Ekipman muayene formu — 9 ana başlığın ortak parçaları (RaporModal kullanır).
 *
 * 1 Genel Bilgiler · 1.1 Periyodik Kontrol Metodu · 2 Ekipman Bilgileri · 2.1 Ekipman Etiket Bilgileri ·
 * 2.2 Tespit Edilen Bilgiler · 3 Test Değerleri · 4 Ölçüm Aletleri Bilgileri · 5 Muayene Kriterleri ve Testler ·
 * 6 Kusur Açıklamaları · 7 Notlar · 8 Sonuç ve Kanaat · 9 Yetkili Kişi Bilgileri ve Onay
 * Alan adları backend `models/rapor.py` → `FormAlanlari` ile aynıdır.
 */
import React from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Plus, Trash2 } from 'lucide-react';

export const KONTROL_TURLERI = ['İlk kontrol', 'Periyodik kontrol', 'Tekrar kontrol'];
export const KRITER_SONUCLARI = ['Uygun', 'Uygun Değil', 'Uygulanamaz'];
export const KUSUR_DERECELERI = ['Hafif', 'Ağır'];

/** Düzenlenebilir başlangıç listesi — kullanıcı ekipmana göre değiştirir. */
export const ORNEK_KRITERLER = [
  'Ekipman etiketi / kapasite levhası mevcut ve okunaklı',
  'Taşıyıcı yapı, şasi ve bağlantı elemanları',
  'Kumanda, acil durdurma ve uyarı düzenleri',
  'Emniyet ve limit tertibatları',
  'Elektrik tesisatı ve topraklama',
  'Hidrolik / pnömatik sistem ve sızdırmazlık',
  'Kullanma kılavuzu ve bakım kayıtları',
  'Fonksiyon (yüksüz çalışma) testi',
  'Yük / basınç testi',
];

export const LISTE_ALANLARI = {
  test_degerleri: { bos: { ad: '', deger: '', birim: '', sonuc: '' } },
  olcum_aletleri: { bos: { alet: '', marka_seri: '', kalibrasyon_tarihi: '', gecerlilik_tarihi: '' } },
  muayene_kriterleri: { bos: { kriter: '', sonuc: '', kusur_nedeni: '' } },
  kusurlar: { bos: { aciklama: '', derece: '', oneri: '' } },
};

export const UYGUN_DEGIL = 'Uygun Değil';
const kriterAdi = (k) => (k || '').trim().replace(/[\s,;:.]+$/, '');

/**
 * "Uygun Değil" işaretlenen kriterlerden kusur satırları: aciklama = "Kriter: kusur nedeni", `kriter` alanı
 * satırı kritere bağlar (otomatik satır). Elle eklenen kusurlar (kriter alanı yok) korunur; otomatik satırın
 * derece/öneri değerleri kriter aynı kaldıkça saklanır.
 */
export const kusurlariEsitle = (kriterler, kusurlar) => {
  const eski = kusurlar || [];
  const oto = (kriterler || []).filter((k) => k.sonuc === UYGUN_DEGIL && (k.kriter || '').trim()).map((k) => {
    const ad = kriterAdi(k.kriter);
    const onceki = eski.find((x) => x.kriter === ad) || {};
    const neden = (k.kusur_nedeni || '').trim();
    return { kriter: ad, aciklama: neden ? `${ad}: ${neden}` : ad, derece: onceki.derece || '', oneri: onceki.oneri || '' };
  });
  return [...oto, ...eski.filter((x) => !x.kriter)];
};

/** Kriter listesini değiştirir ve kusurları eşitler (Uygun Değil dışındaki kriterlerin kusur nedeni silinir). */
export const kriterleriAyarla = (prev, kriterler) => {
  const temiz = (kriterler || []).map((k) => (k.sonuc === UYGUN_DEGIL ? k : { ...k, kusur_nedeni: '' }));
  return { ...prev, muayene_kriterleri: temiz, kusurlar: kusurlariEsitle(temiz, prev.kusurlar) };
};

/** "Uygun Değil" olup kusur nedeni yazılmamış kriter varsa hata metni. */
export const kusurNedeniHatasi = (f) => {
  const eksik = (f.muayene_kriterleri || []).findIndex((k) => k.sonuc === UYGUN_DEGIL && (k.kriter || '').trim() && !(k.kusur_nedeni || '').trim());
  return eksik >= 0 ? `Muayene kriteri ${eksik + 1}: "Uygun Değil" için kusur nedenini yazın` : null;
};

const METIN_ALANLARI = [
  'muayene_tarihi', 'kontrol_baslangic', 'kontrol_bitis', 'kontrol_turu', 'kontrol_standardi', 'kontrol_metodu', 'uretici', 'kanaat',
  'sonraki_kontrol_tarihi', 'yetkili_adi', 'yetkili_unvan', 'yetkili_belge_no', 'yetkili_diploma_no', 'yetkili_bakanlik_kayit_no',
];

/** Yeni formun boş değerleri. */
export const formBos = () => ({
  ...Object.fromEntries(METIN_ALANLARI.map((k) => [k, ''])),
  ...Object.fromEntries(Object.keys(LISTE_ALANLARI).map((k) => [k, []])),
});

/** Kayıtlı rapordan form değerleri (eski kayıtlarda alanlar yok → boş). */
export const formdanYukle = (rapor) => ({
  ...Object.fromEntries(METIN_ALANLARI.map((k) => [k, rapor?.[k] || ''])),
  ...Object.fromEntries(Object.keys(LISTE_ALANLARI).map((k) => [k, Array.isArray(rapor?.[k]) ? rapor[k] : []])),
});

/** "Kaydet ve devam et"te bir sonraki ekipmana taşınmayacak (ekipmana özgü) alanlar. */
export const ekipmanaOzguBos = () => ({
  uretici: '', kanaat: '', sonraki_kontrol_tarihi: '', kontrol_baslangic: '', kontrol_bitis: '',
  test_degerleri: [], kusurlar: [],
});

/** Kontrol bitişi başlangıçtan önceyse hata metni (datetime-local değerleri metin olarak karşılaştırılabilir). */
export const kontrolSuresiHatasi = (f) => (f.kontrol_baslangic && f.kontrol_bitis && f.kontrol_bitis < f.kontrol_baslangic
  ? 'Periyodik kontrol bitişi başlangıçtan önce olamaz' : null);

/** Kayıttan önce tamamen boş liste satırlarını at. */
export const bosSatirlariAt = (data) => {
  const out = { ...data };
  Object.keys(LISTE_ALANLARI).forEach((k) => {
    out[k] = (out[k] || []).filter((s) => Object.values(s || {}).some((v) => String(v || '').trim()));
  });
  return out;
};

export function Bolum({ no, baslik, aciklama, children, testId }) {
  return (
    <section className="space-y-3 rounded-lg border border-gray-200 bg-white p-3 sm:p-4" data-testid={testId || `bolum-${no}`}>
      <div>
        <h3 className="text-base font-semibold text-gray-900 sm:text-lg">
          <span className="text-blue-700">{no}</span> {baslik}
        </h3>
        {aciklama && <p className="mt-0.5 text-xs text-gray-500">{aciklama}</p>}
      </div>
      {children}
    </section>
  );
}

const SECIM = 'h-10 w-full rounded-md border border-input bg-background px-2 text-sm';

/**
 * Satır ekle/sil listesi. sutunlar: [{alan, etiket, tip: 'metin'|'tarih'|'secim', secenekler, genis}]
 * Mobilde her satır kart, sm ve üstünde ızgara.
 */
export function ListeEditor({ alan, deger, onChange, sutunlar, ekleEtiketi, bosMetin, testId, altSatir, kilitli, silinemez }) {
  const satirlar = deger || [];
  const degistir = (i, k, v) => onChange(satirlar.map((s, j) => (j === i ? { ...s, [k]: v } : s)));
  const ekle = () => onChange([...satirlar, { ...LISTE_ALANLARI[alan].bos }]);
  const sil = (i) => onChange(satirlar.filter((_, j) => j !== i));
  const izgara = sutunlar.map((c) => (c.genis ? '2fr' : '1fr')).join(' ');
  return (
    <div className="space-y-2" data-testid={testId || `liste-${alan}`}>
      {satirlar.length === 0 && <p className="text-sm text-gray-500">{bosMetin || 'Kayıt yok.'}</p>}
      {satirlar.map((s, i) => (
        <div key={i} className="flex items-start gap-2 rounded-md border border-gray-200 bg-gray-50 p-2">
          <span className="mt-2 w-5 shrink-0 text-right text-xs font-semibold text-gray-500">{i + 1}</span>
          <div className="grid min-w-0 flex-1 grid-cols-1 gap-2 sm:[grid-template-columns:var(--izgara)]" style={{ '--izgara': izgara }}>
            {sutunlar.map((c) => (
              <label key={c.alan} className="block min-w-0">
                <span className="text-[11px] font-medium text-gray-600 sm:sr-only">{c.etiket}</span>
                {kilitli?.(s, c.alan) ? (
                  <div className="min-h-10 rounded-md border border-gray-200 bg-gray-100 px-3 py-2 text-sm text-gray-800" aria-label={c.etiket}>{s[c.alan]}</div>
                ) : c.tip === 'secim' ? (
                  <select className={SECIM} value={s[c.alan] || ''} aria-label={c.etiket} onChange={(e) => degistir(i, c.alan, e.target.value)}>
                    <option value="">{c.etiket}</option>
                    {c.secenekler.map((o) => <option key={o} value={o}>{o}</option>)}
                  </select>
                ) : (
                  <Input
                    type={c.tip === 'tarih' ? 'date' : 'text'}
                    className="h-10 bg-white text-sm"
                    placeholder={c.etiket}
                    aria-label={c.etiket}
                    maxLength={c.uzun ? 1000 : 300}
                    value={s[c.alan] || ''}
                    onChange={(e) => degistir(i, c.alan, e.target.value)}
                  />
                )}
              </label>
            ))}
            {altSatir && <div className="sm:col-span-full">{altSatir(s, i, (k, v) => degistir(i, k, v))}</div>}
          </div>
          {silinemez?.(s) ? <span className="w-10 shrink-0" /> : (
            <Button type="button" variant="ghost" size="sm" className="h-10 shrink-0 px-2 text-red-600" onClick={() => sil(i)} aria-label={`${i + 1}. satırı sil`}>
              <Trash2 className="h-4 w-4" />
            </Button>
          )}
        </div>
      ))}
      <Button type="button" variant="outline" size="sm" onClick={ekle} data-testid={`${testId || `liste-${alan}`}-ekle`}>
        <Plus className="mr-1 h-4 w-4" /> {ekleEtiketi}
      </Button>
    </div>
  );
}

/** Etiketli metin/tarih girişi — id ve data-testid eski formla aynı kalıpta (alan_adi → alan-adi-input). */
export function Alan({ alan, etiket, formData, onChange, tip = 'text', placeholder, inputMode, required, maxLength = 300 }) {
  return (
    <div className="space-y-2">
      <Label htmlFor={alan}>{etiket}{required ? ' *' : ''}</Label>
      <Input
        id={alan}
        type={tip}
        inputMode={inputMode}
        value={formData[alan] || ''}
        onChange={(e) => onChange(alan, e.target.value)}
        placeholder={placeholder}
        required={required}
        maxLength={maxLength}
        data-testid={`${alan.replace(/_/g, '-')}-input`}
      />
    </div>
  );
}
