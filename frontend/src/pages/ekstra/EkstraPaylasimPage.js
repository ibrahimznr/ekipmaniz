/**
 * Ekstralar › Paylaşım ve giriş ekranı (/ekstralar/paylasim, yalnız admin).
 *  - Uygulama başına paylaşılabilir link: oluştur / yenile (eski link geçersiz olur) / iptal, isteğe bağlı son kullanma.
 *  - Giriş ekranında hangi uygulamaların görünüp giriş yapmadan kullanılabileceği.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { Brain, BookOpen, Calculator, Copy, Link2, Loader2, RefreshCw, Share2, Trophy, XCircle } from 'lucide-react';
import Layout from '@/components/Layout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import api from '@/utils/api';
import { toast } from 'sonner';

const SIMGE = { cekilis: Trophy, kelime: BookOpen, zeka: Brain, bir_islem: Calculator };
const ACIKLAMA = {
  cekilis: 'Ziyaretçi kendi çekilişini yapar; katılımcılar yalnızca kendi cihazında kalır, sizin çekilişleriniz görünmez.',
  kelime: 'Ziyaretçi kelime havuzunuzla quiz ve cümle pratiği yapar, listeyi görür; ekleme/silme yapamaz, istatistikleriniz değişmez.',
  zeka: 'Akıl okuyan sayı oyunu; tarayıcıda çalışır.',
  bir_islem: 'Sayılarla hedefe ulaşma oyunu; tarayıcıda çalışır.',
};
const linkAdresi = (token) => `${window.location.origin}/e/${token}`;
const hataMetni = (e, y) => (typeof e?.response?.data?.detail === 'string' ? e.response.data.detail : y);

export default function EkstraPaylasimPage() {
  const [veri, setVeri] = useState(null);
  const [isleniyor, setIsleniyor] = useState('');
  const [sonKullanma, setSonKullanma] = useState({});
  const [giris, setGiris] = useState([]);
  const [girisDegisti, setGirisDegisti] = useState(false);

  const yukle = useCallback(async () => {
    try {
      const r = await api.get('/ekstralar/paylasimlar');
      setVeri(r.data);
      setGiris(r.data.giris_ekrani || []);
      setGirisDegisti(false);
    } catch (e) { toast.error(hataMetni(e, 'Yüklenemedi')); }
  }, []);
  useEffect(() => { yukle(); }, [yukle]);

  const olustur = async (u) => {
    if (u.link && !window.confirm(`${u.ad} için yeni link oluşturulsun mu? Şu anki link çalışmaz hale gelir.`)) return;
    setIsleniyor(u.kod);
    try {
      const r = await api.post('/ekstralar/paylasimlar', { uygulama: u.kod, son_kullanma: sonKullanma[u.kod] || null });
      await yukle();
      try { await navigator.clipboard.writeText(linkAdresi(r.data.token)); toast.success('Link oluşturuldu ve kopyalandı'); } catch { toast.success('Link oluşturuldu'); }
    } catch (e) { toast.error(hataMetni(e, 'Link oluşturulamadı')); } finally { setIsleniyor(''); }
  };
  const iptal = async (u) => {
    if (!window.confirm(`${u.ad} linki iptal edilsin mi? Linke sahip olanlar artık açamaz.`)) return;
    setIsleniyor(u.kod);
    try { await api.delete(`/ekstralar/paylasimlar/${u.kod}`); toast.success('Link iptal edildi'); await yukle(); } catch (e) { toast.error(hataMetni(e, 'İptal edilemedi')); } finally { setIsleniyor(''); }
  };
  const kopyala = async (token) => {
    try { await navigator.clipboard.writeText(linkAdresi(token)); toast.success('Link kopyalandı'); } catch { toast.error('Kopyalanamadı'); }
  };
  const paylas = async (u) => {
    if (navigator.share) { try { await navigator.share({ title: `Ekipmanİz · ${u.ad}`, url: linkAdresi(u.link.token) }); } catch { /* vazgeçildi */ } } else kopyala(u.link.token);
  };
  const girisKaydet = async () => {
    setIsleniyor('giris');
    try { await api.put('/ekstralar/giris-ekrani', { uygulamalar: giris }); toast.success('Giriş ekranı ayarı kaydedildi'); await yukle(); } catch (e) { toast.error(hataMetni(e, 'Kaydedilemedi')); } finally { setIsleniyor(''); }
  };

  return (
    <Layout>
      <div className="space-y-4 pb-6" data-testid="ekstra-paylasim">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-gray-900 md:text-2xl"><Link2 className="h-6 w-6 text-purple-600" />Ekstralar: paylaşım ve giriş ekranı</h1>
          <p className="text-sm text-gray-600">Linke sahip olan herkes uygulamayı giriş yapmadan kullanabilir. Linki istediğiniz an iptal edebilir ya da yenileyebilirsiniz.</p>
        </div>
        {!veri ? <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-purple-600" /></div> : (
          <>
            <div className="grid gap-3 md:grid-cols-2">
              {veri.uygulamalar.map((u) => {
                const S = SIMGE[u.kod] || Link2;
                return (
                  <div key={u.kod} className="rounded-xl border bg-white p-4 shadow-sm" data-testid={`paylasim-${u.kod}`}>
                    <h2 className="flex items-center gap-2 font-semibold text-gray-900"><S className="h-5 w-5 text-purple-600" />{u.ad}</h2>
                    <p className="mt-1 text-sm text-gray-600">{ACIKLAMA[u.kod]}</p>
                    {u.link ? (
                      <div className="mt-3 space-y-2">
                        <div className="flex items-center gap-2 rounded-md border bg-slate-50 px-2 py-1">
                          <code className="min-w-0 flex-1 truncate text-xs text-slate-700" data-testid={`paylasim-link-${u.kod}`}>{linkAdresi(u.link.token)}</code>
                          <Button size="icon" variant="ghost" className="h-10 w-10 shrink-0 md:h-8 md:w-8" aria-label="Linki kopyala" onClick={() => kopyala(u.link.token)}><Copy className="h-4 w-4" /></Button>
                        </div>
                        <p className={`text-xs ${u.link.gecerli ? 'text-gray-500' : 'text-red-700'}`}>
                          {u.link.gecerli ? 'Etkin' : 'Süresi doldu'} · {u.link.son_kullanma ? `son kullanma ${new Date(`${u.link.son_kullanma}T00:00`).toLocaleDateString('tr-TR')}` : 'süresiz'}
                          {u.link.olusturan_adi ? ` · ${u.link.olusturan_adi}` : ''}
                        </p>
                      </div>
                    ) : <p className="mt-3 text-sm text-gray-500">Paylaşım linki yok.</p>}
                    <div className="mt-3 flex flex-wrap items-end gap-2">
                      <label className="block min-w-[9rem] flex-1"><span className="text-xs text-gray-600">Son kullanma (isteğe bağlı)</span>
                        <Input type="date" value={sonKullanma[u.kod] || ''} min={new Date().toISOString().slice(0, 10)}
                          onChange={(e) => setSonKullanma((s) => ({ ...s, [u.kod]: e.target.value }))} className="h-12 md:h-9" /></label>
                      <Button onClick={() => olustur(u)} disabled={isleniyor === u.kod} className="h-12 bg-purple-600 hover:bg-purple-700 md:h-9" data-testid={`paylasim-olustur-${u.kod}`}>
                        {isleniyor === u.kod ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : u.link ? <RefreshCw className="mr-1 h-4 w-4" /> : <Link2 className="mr-1 h-4 w-4" />}
                        {u.link ? 'Yenile' : 'Link oluştur'}
                      </Button>
                    </div>
                    {u.link && (
                      <div className="mt-2 flex flex-wrap gap-2">
                        <Button variant="outline" className="h-12 flex-1 md:h-9 md:flex-none" onClick={() => paylas(u)}><Share2 className="mr-1 h-4 w-4" />Paylaş</Button>
                        <Button variant="outline" className="h-12 flex-1 text-red-700 md:h-9 md:flex-none" onClick={() => iptal(u)} data-testid={`paylasim-iptal-${u.kod}`}><XCircle className="mr-1 h-4 w-4" />İptal et</Button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="rounded-xl border bg-white p-4 shadow-sm" data-testid="giris-ekrani-ayar">
              <h2 className="font-semibold text-gray-900">Giriş ekranında göster</h2>
              <p className="mt-1 text-sm text-gray-600">Seçilen uygulamalar giriş ekranında görünür ve link olmadan, giriş yapmadan kullanılabilir.
                Kelime uygulamasında ayarı kaydeden yöneticinin kelime havuzu kullanılır.</p>
              <div className="mt-3 grid gap-1 sm:grid-cols-2">
                {veri.uygulamalar.map((u) => (
                  <label key={u.kod} className="flex min-h-dokunma items-center gap-3 rounded-md px-2 hover:bg-slate-50 md:min-h-0 md:py-2">
                    <input type="checkbox" className="h-5 w-5" checked={giris.includes(u.kod)} data-testid={`giris-${u.kod}`}
                      onChange={(e) => { setGiris((g) => (e.target.checked ? [...g, u.kod] : g.filter((x) => x !== u.kod))); setGirisDegisti(true); }} />
                    <span>{u.ad}</span>
                  </label>
                ))}
              </div>
              <Button onClick={girisKaydet} disabled={!girisDegisti || isleniyor === 'giris'} className="mt-3 h-12 w-full md:h-9 md:w-auto" data-testid="giris-kaydet">
                {isleniyor === 'giris' && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}Kaydet
              </Button>
            </div>
          </>
        )}
      </div>
    </Layout>
  );
}
