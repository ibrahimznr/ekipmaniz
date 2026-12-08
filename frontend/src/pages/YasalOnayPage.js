import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Loader2, ShieldCheck, LogOut, ExternalLink } from 'lucide-react';
import api from '@/utils/api';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import YasalHtml from '@/components/yasal/YasalHtml';
import { BACKEND_URL, metinYolu, tarihTR } from '@/components/yasal/yasalYardim';
import { yasalBekleyenAyarla } from '@/utils/yasalKapi';

const NEDEN = {
  ilk: 'Devam etmeden önce bu metni okuyup onaylamanız gerekiyor.',
  yeni: 'Bu metnin yeni bir sürümü yayımlandı.',
  geri_cekildi: 'Bu metne verdiğiniz onayı geri çektiniz. Uygulamayı kullanmaya devam etmek için yeniden onaylamanız gerekiyor.',
};

/** Onay kapısı: yayımlanmış zorunlu metinler onaylanmadan uygulamaya devam edilemez. */
export default function YasalOnayPage() {
  const navigate = useNavigate();
  const [kalemler, setKalemler] = useState(null);
  const [isaret, setIsaret] = useState({});
  const [gonderiliyor, setGonderiliyor] = useState(false);

  const devam = () => {
    yasalBekleyenAyarla(false);
    navigate('/', { replace: true });
  };

  useEffect(() => {
    if (!localStorage.getItem('token')) { navigate('/login', { replace: true }); return; }
    api.get('/yasal/bekleyen')
      .then((r) => {
        if (!r.data.kalemler.length) devam();
        else setKalemler(r.data.kalemler);
      })
      .catch(() => setKalemler([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const hepsi = kalemler?.length > 0 && kalemler.every((k) => isaret[k.surum_id]);

  const onayla = async () => {
    setGonderiliyor(true);
    try {
      const r = await api.post('/yasal/onay', {
        kanal: 'yeniden_onay',
        kalemler: kalemler.map((k) => ({ surum_id: k.surum_id, islem: k.onay_tipi === 'okundu' ? 'okundu' : 'onay' })),
      });
      if (r.data.kalemler.length) {
        setKalemler(r.data.kalemler);
        setIsaret({});
        toast.info('Yeni yayımlanan bir metin daha var, lütfen onu da inceleyin.');
      } else {
        toast.success('Teşekkürler, onayınız kaydedildi.');
        devam();
      }
    } catch (e) {
      toast.error(e?.response?.data?.detail || 'Onay kaydedilemedi');
    } finally {
      setGonderiliyor(false);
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
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-3xl mx-auto px-4 h-14 flex items-center justify-between">
          <span className="font-bold text-slate-800">Ekipmanİz</span>
          <Button variant="ghost" size="sm" onClick={cikis}><LogOut className="h-4 w-4 mr-1.5" />Çıkış</Button>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 py-6 pb-32 space-y-5" data-testid="yasal-onay-sayfasi">
        <div className="flex items-start gap-3">
          <ShieldCheck className="h-7 w-7 text-blue-600 shrink-0 mt-0.5" />
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-800">Yasal metinler güncellendi</h1>
            <p className="text-sm text-slate-600 mt-1">Uygulamaya devam etmek için aşağıdaki metinleri inceleyin.</p>
          </div>
        </div>

        {!kalemler && <div className="flex justify-center py-16 text-slate-400"><Loader2 className="h-6 w-6 animate-spin" /></div>}
        {kalemler && kalemler.length === 0 && (
          <p className="rounded-lg border bg-white p-4 text-slate-600">Bekleyen metinler yüklenemedi. Sayfayı yenileyin ya da çıkış yapıp tekrar girin.</p>
        )}

        {kalemler?.map((k) => (
          <section key={k.surum_id} className="rounded-lg border border-slate-200 bg-white" data-testid={`onay-kalemi-${k.tur}`}>
            <div className="p-4 border-b border-slate-100 space-y-1">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="font-semibold text-slate-800">{k.ad}</h2>
                <span className="text-xs text-slate-500">v{k.surum_no} · yürürlük {tarihTR(k.yururluk_tarihi)}</span>
              </div>
              <p className="text-sm text-slate-600">{NEDEN[k.neden] || NEDEN.ilk}</p>
              {k.neden === 'yeni' && k.degisiklik_ozeti && (
                <div className="mt-2 rounded-md bg-blue-50 border border-blue-200 px-3 py-2 text-sm text-blue-900">
                  <span className="font-medium">Değişiklik özeti: </span>{k.degisiklik_ozeti}
                </div>
              )}
            </div>
            <div className="max-h-[45vh] overflow-y-auto p-4 text-sm">
              <YasalHtml html={k.icerik_html} />
              {k.dosya && (
                <a href={`${BACKEND_URL}/api/yasal/dosya/${k.surum_id}`} target="_blank" rel="noopener noreferrer"
                  className="mt-3 inline-flex items-center gap-1 text-blue-600 underline">
                  {k.dosya} <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </div>
            <label className="flex items-start gap-3 p-4 border-t border-slate-100 bg-slate-50 rounded-b-lg cursor-pointer">
              <Checkbox
                checked={!!isaret[k.surum_id]}
                onCheckedChange={(v) => setIsaret((s) => ({ ...s, [k.surum_id]: !!v }))}
                className="mt-0.5 h-5 w-5"
                data-testid={`onay-kutusu-${k.tur}`}
              />
              <span className="text-sm text-slate-700">
                <Link to={metinYolu(k.public_yol)} target="_blank" className="underline font-medium">{k.ad}</Link>
                {k.onay_tipi === 'okundu' ? ' — okudum, bilgilendirildim.' : ' — okudum ve onaylıyorum.'}
              </span>
            </label>
          </section>
        ))}
      </main>

      {kalemler?.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 border-t border-slate-200 bg-white/95 backdrop-blur p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <div className="max-w-3xl mx-auto flex flex-col sm:flex-row sm:items-center gap-2">
            <p className="text-xs text-slate-500 sm:flex-1">Onaylamazsanız uygulamayı kullanamazsınız; dilerseniz çıkış yapabilirsiniz.</p>
            <Button onClick={onayla} disabled={!hepsi || gonderiliyor} className="h-11 sm:h-10" data-testid="onayla-devam">
              {gonderiliyor && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}Onayla ve devam et
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
