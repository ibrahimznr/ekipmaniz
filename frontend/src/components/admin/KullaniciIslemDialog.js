import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;

// Kullanıcı yaşam döngüsü işlemleri: pasifleştir / aktifleştir / sil (anonimleştirerek) / silmeyi iptal et.
// Backend: routers/users.py (POST /users/{id}/pasiflestir | aktiflestir | sil | silme-iptal)
const METIN = {
  pasiflestir: {
    baslik: 'Kullanıcıyı pasifleştir',
    aciklama: 'Kullanıcı giriş yapamaz, açık oturumları kapanır. Verileri olduğu gibi durur; "Aktifleştir" ile geri açılabilir.',
    dugme: 'Pasifleştir',
  },
  aktiflestir: {
    baslik: 'Kullanıcıyı aktifleştir',
    aciklama: 'Kullanıcı yeniden giriş yapabilir. Bekleyen bir silme varsa iptal edilir.',
    dugme: 'Aktifleştir',
  },
  silme_iptal: {
    baslik: 'Planlanan silmeyi iptal et',
    aciklama: 'Kullanıcı silinmez, pasif olarak kalır. Gerekirse ardından aktifleştirebilirsiniz.',
    dugme: 'Silmeyi iptal et',
  },
  sil: {
    baslik: 'Kullanıcıyı sil (anonimleştir)',
    aciklama: 'Kişisel veriler (ad-soyad, e-posta, telefon, şehir, doğum tarihi, profil fotoğrafı) silinir. Kullanıcının oluşturduğu raporlar, NCR ve diğer iş kayıtları silinmez; yazar olarak "Silinmiş kullanıcı #…" görünür.',
    dugme: 'Kalıcı olarak sil',
  },
};

const KullaniciIslemDialog = ({ open, onOpenChange, hedef, islem, onDone }) => {
  const [gerekce, setGerekce] = useState('');
  const [emailTeyit, setEmailTeyit] = useState('');
  const [bekleme, setBekleme] = useState('hemen');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setGerekce('');
      setEmailTeyit('');
      setBekleme('hemen');
    }
  }, [open, islem, hedef?.id]);

  if (!hedef || !islem) return null;
  const m = METIN[islem];
  const silme = islem === 'sil';
  const emailUyuyor = emailTeyit.trim().toLowerCase() === (hedef.email || '').toLowerCase();
  const kalici = silme && bekleme === 'hemen';
  const gonderilebilir = !busy && (!silme || emailUyuyor);

  const gonder = async () => {
    setBusy(true);
    try {
      const token = localStorage.getItem('token');
      const body = { gerekce: gerekce.trim() || null };
      if (silme) {
        body.email_teyit = emailTeyit.trim();
        body.bekleme_gun = bekleme === '30' ? 30 : 0;
      }
      const yol = islem === 'silme_iptal' ? 'silme-iptal' : islem;
      const r = await axios.post(`${API}/users/${hedef.id}/${yol}`, body, {
        headers: { Authorization: `Bearer ${token}` },
      });
      toast.success(r.data?.message || 'İşlem tamamlandı');
      onOpenChange(false);
      onDone && onDone();
    } catch (e) {
      toast.error(e.response?.data?.detail || 'İşlem başarısız');
    } finally {
      setBusy(false);
    }
  };

  const ad = hedef.ad || hedef.soyad ? `${hedef.ad || ''} ${hedef.soyad || ''}`.trim() : `@${hedef.username}`;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100vw-2rem)] max-w-md" data-testid="kullanici-islem-dialog">
        <DialogHeader>
          <DialogTitle className={silme ? 'text-red-700' : undefined}>{m.baslik}</DialogTitle>
          <DialogDescription>
            <span className="block font-medium text-gray-800">{ad}</span>
            <span className="block text-xs break-all">{hedef.email}</span>
          </DialogDescription>
        </DialogHeader>

        <p className="text-sm text-gray-600">{m.aciklama}</p>

        {silme && (
          <div className="space-y-3">
            <div className="space-y-2" role="radiogroup" aria-label="Silme zamanı">
              <label className="flex items-start gap-2 text-sm cursor-pointer">
                <input
                  type="radio"
                  name="bekleme"
                  className="mt-1"
                  checked={bekleme === 'hemen'}
                  onChange={() => setBekleme('hemen')}
                  data-testid="silme-hemen"
                />
                <span><span className="font-medium">Hemen sil</span> — geri alınamaz.</span>
              </label>
              <label className="flex items-start gap-2 text-sm cursor-pointer">
                <input
                  type="radio"
                  name="bekleme"
                  className="mt-1"
                  checked={bekleme === '30'}
                  onChange={() => setBekleme('30')}
                  data-testid="silme-30-gun"
                />
                <span>
                  <span className="font-medium">30 gün sonra sil</span> — kullanıcı hemen pasifleşir; 30 gün içinde
                  iptal edilebilir, süre dolunca otomatik anonimleştirilir.
                </span>
              </label>
            </div>
            {kalici && (
              <p className="rounded-md border border-red-200 bg-red-50 p-2 text-xs text-red-700">
                Bu işlem geri alınamaz.
              </p>
            )}
            <div>
              <Label htmlFor="email-teyit" className="text-sm">
                Onaylamak için kullanıcının e-postasını yazın
              </Label>
              <Input
                id="email-teyit"
                value={emailTeyit}
                onChange={(e) => setEmailTeyit(e.target.value)}
                autoComplete="off"
                inputMode="email"
                placeholder={hedef.email}
                data-testid="silme-email-teyit"
              />
            </div>
          </div>
        )}

        <div>
          <Label htmlFor="islem-gerekce" className="text-sm">Gerekçe (denetim kaydına yazılır)</Label>
          <Textarea
            id="islem-gerekce"
            value={gerekce}
            onChange={(e) => setGerekce(e.target.value)}
            rows={2}
            maxLength={500}
            placeholder="Örn. işten ayrıldı"
            data-testid="islem-gerekce"
          />
        </div>

        <DialogFooter className="flex-col-reverse gap-2 sm:flex-row">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>Vazgeç</Button>
          <Button
            onClick={gonder}
            disabled={!gonderilebilir}
            className={silme ? 'bg-red-600 hover:bg-red-700 text-white' : 'bg-blue-700 hover:bg-blue-800 text-white'}
            data-testid="islem-onayla"
          >
            {busy ? 'İşleniyor…' : m.dugme}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default KullaniciIslemDialog;
