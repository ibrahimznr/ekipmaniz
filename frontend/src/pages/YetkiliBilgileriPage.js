import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { BadgeCheck, LogOut, Loader2 } from 'lucide-react';
import api from '@/utils/api';
import { Button } from '@/components/ui/button';
import YetkiliBilgiAlanlari, { yetkiliDoluMu, yetkiliHatasi, yetkiliYukle } from '@/components/YetkiliBilgiAlanlari';
import { yetkiliBekleyenAyarla } from '@/utils/yasalKapi';

/**
 * Periyodik kontrol yetkilisi bilgileri. Rolü bu bilgileri zorunlu kılan kullanıcı, bilgiler girilene kadar
 * uygulamanın geri kalanını kullanamaz (backend 403 YETKILI_BILGI_GEREKLI). Bilgisi tam olan kullanıcı da
 * buradan güncelleyebilir.
 */
export default function YetkiliBilgileriPage() {
  const navigate = useNavigate();
  const [deger, setDeger] = useState(null);
  const [bekleyen, setBekleyen] = useState(true);
  const [kayitli, setKayitli] = useState(false);
  const [kaydediliyor, setKaydediliyor] = useState(false);

  useEffect(() => {
    if (!localStorage.getItem('token')) { navigate('/login', { replace: true }); return; }
    api.get('/auth/me')
      .then(({ data }) => { setDeger(yetkiliYukle(data.yetkili_bilgileri)); setBekleyen(!!data.yetkili_bekleyen);
        setKayitli(yetkiliDoluMu(data.yetkili_bilgileri)); })
      .catch(() => setDeger(yetkiliYukle(null)));
  }, []);

  const kaydet = async (e) => {
    e.preventDefault();
    const hata = yetkiliHatasi(deger);
    if (hata) { toast.error(hata); return; }
    setKaydediliyor(true);
    try {
      const { data } = await api.put('/auth/me/yetkili-bilgileri', deger);
      yetkiliBekleyenAyarla(data.yetkili_bekleyen, data.yetkili_bilgileri);
      toast.success('Yetkili bilgileriniz kaydedildi');
      navigate('/', { replace: true });
    } catch (err) {
      const d = err.response?.data?.detail;
      toast.error(Array.isArray(d) ? (d[0]?.msg || '').replace('Value error, ', '') : (d || 'Kaydedilemedi'));
    } finally {
      setKaydediliyor(false);
    }
  };

  const cikis = async () => {
    try { await api.post('/auth/logout'); } catch { /* yoksay */ }
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    navigate('/login', { replace: true });
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="flex items-center justify-between border-b bg-white px-4 py-3">
        <span className="font-semibold text-gray-900">Ekipmanİz</span>
        <Button variant="ghost" size="sm" onClick={cikis}><LogOut className="mr-1.5 h-4 w-4" />Çıkış</Button>
      </header>
      <main className="mx-auto max-w-xl p-4 sm:p-6">
        <form onSubmit={kaydet} className="space-y-4 rounded-xl border bg-white p-4 sm:p-6" data-testid="yetkili-bilgileri-formu">
          <div className="flex items-start gap-3">
            <BadgeCheck className="mt-0.5 h-6 w-6 shrink-0 text-blue-700" />
            <div>
              <h1 className="text-lg font-bold text-gray-900">Periyodik Kontrol Yetkilisi Bilgileri</h1>
              <p className="mt-1 text-sm text-gray-600">
                {bekleyen
                  ? 'Rolünüz periyodik kontrol yetkilisi olarak tanımlandı. Devam etmek için aşağıdaki bilgileri girmeniz zorunludur.'
                  : kayitli ? 'Bilgileriniz kayıtlı. Gerekirse güncelleyebilirsiniz.'
                    : 'Bu bilgiler rolünüz için zorunlu değil; periyodik kontrol raporlarında kullanılmak üzere girebilirsiniz.'}
              </p>
            </div>
          </div>
          {!deger ? (
            <Loader2 className="mx-auto h-6 w-6 animate-spin text-gray-400" />
          ) : (
            <YetkiliBilgiAlanlari deger={deger} onChange={setDeger} />
          )}
          <Button type="submit" className="h-12 w-full" disabled={!deger || kaydediliyor} data-testid="yetkili-kaydet">
            {kaydediliyor && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{bekleyen ? 'Kaydet ve devam et' : 'Kaydet'}
          </Button>
        </form>
      </main>
    </div>
  );
}
