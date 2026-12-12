/**
 * Müşteri Portalı › Firma ekle / düzenle (backend: POST/PUT /api/portal/admin/firmalar).
 * Firma adı raporlardaki `firma` alanıyla eşleşir; düzenlemede değişmez.
 */
import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Loader2 } from 'lucide-react';
import api from '@/utils/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';

export const KART_BOS = {
  firma_adi: '', isyeri_unvani: '', sube: '', adres: '', vergi_dairesi: '', vergi_no: '',
  yetkili_ad: '', yetkili_unvan: '', yetkili_email: '', yetkili_telefon: '', sabit_telefon: '', notlar: '', pk_firma_id: '',
};

const hata = (e, v) => {
  const d = e?.response?.data?.detail;
  return Array.isArray(d) ? (d[0]?.msg || v) : (d || v);
};

function Alan({ id, etiket, zorunlu, ipucu, className = '', children }) {
  return (
    <div className={`space-y-1.5 ${className}`}>
      <Label htmlFor={id}>{etiket}{zorunlu && <span className="text-red-600"> *</span>}</Label>
      {children}
      {ipucu && <p className="text-xs text-gray-500">{ipucu}</p>}
    </div>
  );
}

export default function FirmaKartiDialog({ open, onOpenChange, kart, firmaAdlari = [], onKaydedildi }) {
  const duzenle = !!kart?.id;
  const [f, setF] = useState(KART_BOS);
  const [kaydediliyor, setKaydediliyor] = useState(false);
  const [pkFirmalari, setPkFirmalari] = useState([]);

  useEffect(() => {
    if (!open) return;
    api.get('/pk-firmalari').then(({ data }) => setPkFirmalari(data || [])).catch(() => setPkFirmalari([]));
  }, [open]);

  useEffect(() => {
    if (open) {
      const v = { ...KART_BOS };
      Object.keys(v).forEach((k) => { if (kart?.[k]) v[k] = kart[k]; });
      setF(v);
    }
  }, [open, kart]);

  const d = (k) => ({ id: `fk-${k}`, value: f[k], onChange: (e) => setF((o) => ({ ...o, [k]: e.target.value })), className: 'h-11' });

  const kaydet = async (e) => {
    e.preventDefault();
    setKaydediliyor(true);
    try {
      const govde = { ...f };
      const { data } = duzenle
        ? await api.put(`/portal/admin/firmalar/${kart.id}`, govde)
        : await api.post('/portal/admin/firmalar', govde);
      toast.success(duzenle ? 'Firma bilgileri güncellendi' : 'Firma eklendi');
      onKaydedildi?.(data);
      onOpenChange(false);
    } catch (err) {
      toast.error(hata(err, 'Kaydedilemedi'));
    } finally {
      setKaydediliyor(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-uzun-icerik className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl" data-testid="firma-karti-dialog">
        <DialogHeader>
          <DialogTitle>{duzenle ? 'Firma bilgilerini düzenle' : 'Firma ekle'}</DialogTitle>
          <DialogDescription>
            {duzenle
              ? kart.firma_adi
              : 'Müşteri firmanın işyeri ve yetkili bilgilerini girin. Ardından portal linki ve hesap açabilirsiniz.'}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={kaydet} className="space-y-5" id="firma-karti-formu">
          <fieldset className="space-y-3">
            <legend className="mb-1 text-sm font-semibold text-gray-800">İşyeri</legend>
            <Alan id="fk-firma_adi" etiket="Firma adı (sistemde)" zorunlu
              ipucu={duzenle ? 'Raporlar, link ve hesaplar bu ada bağlı olduğu için değiştirilemez.'
                : 'Raporlarda geçen firma adıyla aynı olmalı; mevcut bir firmayı listeden seçebilirsiniz.'}>
              <Input {...d('firma_adi')} list="fk-firma-adlari" required minLength={2} maxLength={120} disabled={duzenle} autoComplete="off" />
              <datalist id="fk-firma-adlari">{firmaAdlari.map((a) => <option key={a} value={a} />)}</datalist>
            </Alan>
            <Alan id="fk-isyeri_unvani" etiket="İşyeri unvanı" zorunlu>
              <Input {...d('isyeri_unvani')} required minLength={2} maxLength={250} placeholder="Ör. … İnşaat San. ve Tic. A.Ş." />
            </Alan>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Alan id="fk-sube" etiket="İşyeri şubesi (varsa)">
                <Input {...d('sube')} maxLength={120} />
              </Alan>
              <Alan id="fk-sabit_telefon" etiket="İşyeri telefonu">
                <Input {...d('sabit_telefon')} type="tel" inputMode="tel" maxLength={20} />
              </Alan>
            </div>
            <Alan id="fk-adres" etiket="İşyeri adresi" zorunlu>
              <Textarea id="fk-adres" value={f.adres} onChange={(e) => setF((o) => ({ ...o, adres: e.target.value }))} required minLength={5} maxLength={500} rows={2} />
            </Alan>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Alan id="fk-vergi_dairesi" etiket="Vergi dairesi">
                <Input {...d('vergi_dairesi')} maxLength={120} />
              </Alan>
              <Alan id="fk-vergi_no" etiket="Vergi / TC kimlik no">
                <Input {...d('vergi_no')} inputMode="numeric" maxLength={11} pattern="\d{10,11}" title="10 ya da 11 hane"
                  onChange={(e) => setF((o) => ({ ...o, vergi_no: e.target.value.replace(/\D/g, '') }))} />
              </Alan>
            </div>
          </fieldset>

          <fieldset className="space-y-3">
            <legend className="mb-1 text-sm font-semibold text-gray-800">Periyodik kontrol</legend>
            <Alan id="fk-pk_firma_id" etiket="Periyodik kontrolü yapan firma"
              ipucu="Sahada bu firmanın projelerinde ekipman eklenirken muayene bu firma adına yapılır; ölçüm aletleri bu firmanın kayıtlarından gelir.">
              <select id="fk-pk_firma_id" value={f.pk_firma_id} onChange={(e) => setF((o) => ({ ...o, pk_firma_id: e.target.value }))}
                className="h-11 w-full rounded-md border border-input bg-background px-3 text-sm" data-testid="fk-pk-firma">
                <option value="">— Seçilmedi —</option>
                {pkFirmalari.filter((p) => p.aktif !== false || p.id === f.pk_firma_id).map((p) => (
                  <option key={p.id} value={p.id}>{p.kisa_ad ? `${p.kisa_ad} — ${p.unvan}` : p.unvan}</option>
                ))}
              </select>
            </Alan>
          </fieldset>

          <fieldset className="space-y-3">
            <legend className="mb-1 text-sm font-semibold text-gray-800">Firma yetkilisi</legend>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Alan id="fk-yetkili_ad" etiket="Adı soyadı" zorunlu>
                <Input {...d('yetkili_ad')} required minLength={3} maxLength={120} autoComplete="off" />
              </Alan>
              <Alan id="fk-yetkili_unvan" etiket="Görevi / unvanı">
                <Input {...d('yetkili_unvan')} maxLength={120} />
              </Alan>
              <Alan id="fk-yetkili_email" etiket="E-posta adresi" zorunlu>
                <Input {...d('yetkili_email')} type="email" required maxLength={254} autoComplete="off" />
              </Alan>
              <Alan id="fk-yetkili_telefon" etiket="Cep telefonu" zorunlu>
                <Input {...d('yetkili_telefon')} type="tel" inputMode="tel" required maxLength={20} placeholder="05xx xxx xx xx" />
              </Alan>
            </div>
          </fieldset>

          <Alan id="fk-notlar" etiket="Notlar">
            <Textarea id="fk-notlar" value={f.notlar} onChange={(e) => setF((o) => ({ ...o, notlar: e.target.value }))} maxLength={1000} rows={2} />
          </Alan>
        </form>
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Vazgeç</Button>
          <Button type="submit" form="firma-karti-formu" disabled={kaydediliyor} data-testid="firma-karti-kaydet">
            {kaydediliyor && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}{duzenle ? 'Kaydet' : 'Firmayı ekle'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
