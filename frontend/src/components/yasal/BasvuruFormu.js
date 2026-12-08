import React, { useState } from 'react';
import { toast } from 'sonner';
import { Loader2, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { BASVURU_TURLERI } from '@/components/yasal/basvuruYardim';

/**
 * KVKK md. 11 başvuru formu.
 * public=true → ad-soyad ve e-posta istenir (e-posta doğrulaması gönderilir); aksi halde giriş yapmış kullanıcı.
 * gonder(govde) → Promise; başarıda form sıfırlanır.
 */
export default function BasvuruFormu({ public: acik = false, gonder, varsayilanTur = '' }) {
  const [tur, setTur] = useState(varsayilanTur);
  const [aciklama, setAciklama] = useState('');
  const [adSoyad, setAdSoyad] = useState('');
  const [email, setEmail] = useState('');
  const [telefon, setTelefon] = useState('');
  const [bekle, setBekle] = useState(false);

  const gecerli = tur && aciklama.trim().length >= 3 && (!acik || (adSoyad.trim().length >= 2 && /\S+@\S+\.\S+/.test(email)));

  const submit = async (e) => {
    e.preventDefault();
    if (!gecerli) return;
    setBekle(true);
    try {
      const govde = { tur, aciklama, telefon: telefon || null };
      if (acik) Object.assign(govde, { ad_soyad: adSoyad, email });
      await gonder(govde);
      setTur(varsayilanTur); setAciklama(''); setTelefon('');
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Başvuru gönderilemedi');
    } finally {
      setBekle(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4" data-testid="kvkk-basvuru-formu">
      <div className="space-y-1.5">
        <Label>Talep türü</Label>
        <Select value={tur} onValueChange={setTur}>
          <SelectTrigger data-testid="basvuru-tur"><SelectValue placeholder="Seçin" /></SelectTrigger>
          <SelectContent>{BASVURU_TURLERI.map((t) => <SelectItem key={t.deger} value={t.deger}>{t.ad}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="basvuru-aciklama">Açıklama</Label>
        <Textarea id="basvuru-aciklama" rows={4} maxLength={3000} value={aciklama} onChange={(e) => setAciklama(e.target.value)}
          placeholder="Talebinizi kısaca açıklayın" />
      </div>
      {acik && (
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="basvuru-ad">Ad soyad</Label>
            <Input id="basvuru-ad" value={adSoyad} onChange={(e) => setAdSoyad(e.target.value)} maxLength={120} autoComplete="name" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="basvuru-email">E-posta</Label>
            <Input id="basvuru-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
          </div>
        </div>
      )}
      <div className="space-y-1.5">
        <Label htmlFor="basvuru-tel">Telefon (isteğe bağlı)</Label>
        <Input id="basvuru-tel" type="tel" value={telefon} onChange={(e) => setTelefon(e.target.value)} maxLength={30} autoComplete="tel" />
      </div>
      {acik && (
        <p className="text-xs text-slate-500">Kimliğinizi doğrulamak için e-posta adresinize bir onay bağlantısı gönderilir.
          Başvurunuz bağlantıyı onayladığınızda alınır ve en geç 30 gün içinde yanıtlanır.</p>
      )}
      <Button type="submit" disabled={!gecerli || bekle} className="w-full sm:w-auto h-11 sm:h-10" data-testid="basvuru-gonder">
        {bekle ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Send className="h-4 w-4 mr-2" />}Başvuruyu gönder
      </Button>
    </form>
  );
}
