// KVKK md. 11 başvuruları — ortak etiketler
export const BASVURU_TURLERI = [
  { deger: 'ogrenme', ad: 'Verilerimi öğrenmek istiyorum' },
  { deger: 'duzeltme', ad: 'Verilerimin düzeltilmesini istiyorum' },
  { deger: 'silme', ad: 'Verilerimin silinmesini istiyorum' },
  { deger: 'riza_geri_cekme', ad: 'Onayımı geri çekiyorum' },
  { deger: 'diger', ad: 'Diğer' },
];
export const BASVURU_TUR_ADI = Object.fromEntries(BASVURU_TURLERI.map((t) => [t.deger, t.ad]));
export const BASVURU_DURUM = {
  yeni: { ad: 'Yeni', renk: 'bg-blue-50 text-blue-700 border-blue-200' },
  islemde: { ad: 'İşlemde', renk: 'bg-amber-50 text-amber-800 border-amber-200' },
  sonuclandi: { ad: 'Sonuçlandı', renk: 'bg-green-50 text-green-700 border-green-200' },
  reddedildi: { ad: 'Reddedildi', renk: 'bg-red-50 text-red-700 border-red-200' },
};
