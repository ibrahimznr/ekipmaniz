import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { toast } from 'sonner';
import { Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;

// Kullanıcının kendi hesabı için silme talebi. Talep yöneticinin "Kullanıcı Onayları" ekranına düşer;
// silme işlemini yönetici yapar (backend: POST/DELETE /api/users/me/silme-talebi).
const HesapSilmeTalebi = () => {
  const [talep, setTalep] = useState(null);
  const [gerekce, setGerekce] = useState('');
  const [busy, setBusy] = useState(false);

  const auth = () => ({ headers: { Authorization: `Bearer ${localStorage.getItem('token')}` } });

  useEffect(() => {
    axios.get(`${API}/users/me/silme-talebi`, auth())
      .then((r) => setTalep(r.data?.talep || null))
      .catch(() => setTalep(null));
  }, []);

  const gonder = async () => {
    if (!window.confirm('Hesabınızın silinmesi için yöneticiye talep gönderilecek. Devam edilsin mi?')) return;
    setBusy(true);
    try {
      const r = await axios.post(`${API}/users/me/silme-talebi`, { gerekce: gerekce.trim() || null }, auth());
      setTalep(r.data?.talep || null);
      setGerekce('');
      toast.success('Silme talebiniz yöneticiye iletildi');
    } catch (e) {
      toast.error(e.response?.data?.detail || 'Talep gönderilemedi');
    } finally {
      setBusy(false);
    }
  };

  const geriAl = async () => {
    setBusy(true);
    try {
      await axios.delete(`${API}/users/me/silme-talebi`, auth());
      setTalep(null);
      toast.success('Silme talebiniz geri alındı');
    } catch (e) {
      toast.error(e.response?.data?.detail || 'İşlem başarısız');
    } finally {
      setBusy(false);
    }
  };

  const bekliyor = talep?.durum === 'bekliyor';

  return (
    <Card className="border-red-200" data-testid="hesap-silme-talebi">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-red-700">
          <Trash2 className="h-5 w-5" />
          Hesabımı silme talebi
        </CardTitle>
        <CardDescription>
          Talebiniz yöneticiye iletilir. Hesap silindiğinde kişisel bilgileriniz (ad-soyad, e-posta, telefon, şehir,
          profil fotoğrafı) silinir. Oluşturduğunuz raporlar ve diğer iş kayıtları firmanın belgesi olduğu için
          silinmez; bu kayıtlarda adınız yerine "Silinmiş kullanıcı" görünür.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {bekliyor ? (
          <>
            <p className="text-sm text-gray-700">
              Talebiniz {new Date(talep.tarih).toLocaleDateString('tr-TR')} tarihinde gönderildi ve yönetici onayı bekliyor.
            </p>
            <Button variant="outline" onClick={geriAl} disabled={busy} data-testid="silme-talebi-geri-al">
              Talebi geri al
            </Button>
          </>
        ) : (
          <>
            {talep?.durum === 'reddedildi' && (
              <p className="text-sm text-gray-600">Önceki talebiniz yönetici tarafından kapatıldı. Yeniden talep gönderebilirsiniz.</p>
            )}
            <div>
              <Label htmlFor="silme-gerekce" className="text-sm">Açıklama (isteğe bağlı)</Label>
              <Textarea
                id="silme-gerekce"
                value={gerekce}
                onChange={(e) => setGerekce(e.target.value)}
                rows={2}
                maxLength={500}
                data-testid="silme-talebi-gerekce"
              />
            </div>
            <Button
              onClick={gonder}
              disabled={busy}
              className="w-full sm:w-auto bg-red-600 hover:bg-red-700 text-white"
              data-testid="silme-talebi-gonder"
            >
              Silme talebi gönder
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  );
};

export default HesapSilmeTalebi;
