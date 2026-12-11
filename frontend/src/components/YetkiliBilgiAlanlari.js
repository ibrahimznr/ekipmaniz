/**
 * Periyodik kontrol yetkilisi bilgileri — alanlar backend `services/yetkili.py` → YetkiliBilgileri ile aynı.
 * Hem kullanıcının zorunlu giriş ekranı hem de admin kullanıcı formu kullanır.
 */
import React from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export const YETKILI_ALANLAR = ['oda_sicil_no', 'brans', 'diploma_tarihi', 'diploma_no', 'bakanlik_kayit_no'];
export const yetkiliBos = () => Object.fromEntries(YETKILI_ALANLAR.map((k) => [k, '']));
export const yetkiliYukle = (b) => Object.fromEntries(YETKILI_ALANLAR.map((k) => [k, b?.[k] || '']));
export const yetkiliDoluMu = (b) => YETKILI_ALANLAR.some((k) => String(b?.[k] || '').trim());

const BRANSLAR = [
  'Makine Mühendisi', 'Elektrik Mühendisi', 'Elektrik-Elektronik Mühendisi', 'Elektronik Mühendisi',
  'Makine Teknikeri', 'Elektrik Teknikeri', 'Elektronik Teknikeri',
];

/** Eksik / hatalı alan için ilk hata metni; geçerliyse null. */
export function yetkiliHatasi(b) {
  const bos = { oda_sicil_no: 'Oda sicil no', brans: 'Branş', diploma_tarihi: 'Diploma tarihi', diploma_no: 'Diploma no', bakanlik_kayit_no: 'Bakanlık kayıt no' };
  const eksik = YETKILI_ALANLAR.find((k) => !String(b?.[k] || '').trim());
  if (eksik) return `${bos[eksik]} zorunludur`;
  if (!/^K[0-9A-Z./-]+$/.test(String(b.bakanlik_kayit_no).replace(/\s+/g, '').toUpperCase())) {
    return 'Bakanlık kayıt numarası K harfiyle başlamalıdır (ör. K12345)';
  }
  if (b.diploma_tarihi > new Date().toISOString().slice(0, 10)) return 'Diploma tarihi gelecekte olamaz';
  return null;
}

export default function YetkiliBilgiAlanlari({ deger, onChange, onek = 'yb' }) {
  const d = deger || yetkiliBos();
  const set = (k, v) => onChange({ ...d, [k]: v });
  const alan = (k, etiket, props = {}) => (
    <div className="space-y-1.5">
      <Label htmlFor={`${onek}-${k}`}>{etiket} <span className="text-red-600">*</span></Label>
      <Input id={`${onek}-${k}`} className="h-11" value={d[k]} onChange={(e) => set(k, e.target.value)}
        data-testid={`${onek}-${k}`} {...props} />
    </div>
  );
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {alan('oda_sicil_no', 'Oda Sicil No', { maxLength: 50 })}
      {alan('brans', 'Branşı', { maxLength: 120, list: `${onek}-branslar`, placeholder: 'Örn: Makine Mühendisi' })}
      <datalist id={`${onek}-branslar`}>{BRANSLAR.map((b) => <option key={b} value={b} />)}</datalist>
      {alan('diploma_tarihi', 'Diploma Tarihi', { type: 'date', max: new Date().toISOString().slice(0, 10) })}
      {alan('diploma_no', 'Diploma No', { maxLength: 50 })}
      <div className="sm:col-span-2">
        {alan('bakanlik_kayit_no', 'Bakanlık Kayıt No', {
          maxLength: 50, placeholder: 'K ile başlar, ör. K12345', autoCapitalize: 'characters',
          onChange: (e) => set('bakanlik_kayit_no', e.target.value.toUpperCase()),
        })}
      </div>
    </div>
  );
}
