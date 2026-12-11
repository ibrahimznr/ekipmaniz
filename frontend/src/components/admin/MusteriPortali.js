/**
 * Yönetim › Müşteri Portalı — firmaya süresiz portal linki ve portal hesapları (backend: routers/portal.py).
 * Portal hesabı yalnız /portal/{link} sayfasından girer; kendi firmasının onaylı raporlarını görür.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Copy, Link2, Loader2, Plus, RefreshCw, Share2, Trash2, UserPlus, Wand2, XCircle } from 'lucide-react';
import api from '@/utils/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent } from '@/components/ui/card';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';

const hata = (e, v) => {
  const d = e?.response?.data?.detail;
  return Array.isArray(d) ? (d[0]?.msg || v) : (d || v);
};
const linkAdresi = (token) => `${window.location.origin}/portal/${token}`;
const sifreUret = () => {
  const harf = 'ABCDEFGHJKLMNPRSTUVYZabcdefghijkmnprstuvyz23456789';
  const a = new Uint32Array(12);
  window.crypto.getRandomValues(a);
  return Array.from(a, (x) => harf[x % harf.length]).join('');
};
const tarih = (v) => (v ? new Date(v).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' }) : '—');
const BOS = { ad: '', email: '', password: '' };

export default function MusteriPortali() {
  const [firma, setFirma] = useState('');
  const [firmalar, setFirmalar] = useState([]);
  const [linkler, setLinkler] = useState([]);
  const [hesaplar, setHesaplar] = useState([]);
  const [yukleniyor, setYukleniyor] = useState(true);
  const [yeni, setYeni] = useState(BOS);
  const [islem, setIslem] = useState(false);
  const [onay, setOnay] = useState(null); // {tur: 'link'|'sil', kayit}

  const yukle = useCallback(async () => {
    try {
      const [l, h, f] = await Promise.all([api.get('/portal/admin/linkler'), api.get('/portal/admin/hesaplar'), api.get('/admin/firmalar')]);
      setFirmalar((f.data?.firmalar || []).map((x) => x.ad).filter(Boolean));
      setLinkler(l.data || []);
      setHesaplar(h.data || []);
    } catch (e) {
      toast.error(hata(e, 'Portal bilgileri alınamadı'));
    } finally {
      setYukleniyor(false);
    }
  }, []);
  useEffect(() => { yukle(); }, [yukle]);

  const link = useMemo(() => linkler.find((l) => l.firma_adi === firma), [linkler, firma]);
  const firmaHesaplari = useMemo(() => hesaplar.filter((h) => h.firma_adi === firma), [hesaplar, firma]);
  const sayilar = useMemo(() => {
    const m = {};
    hesaplar.forEach((h) => { m[h.firma_adi] = (m[h.firma_adi] || 0) + 1; });
    return m;
  }, [hesaplar]);

  const calistir = async (fn, basari) => {
    setIslem(true);
    try { await fn(); if (basari) toast.success(basari); await yukle(); return true; } catch (e) { toast.error(hata(e, 'İşlem başarısız')); return false; } finally { setIslem(false); }
  };

  const kopyala = async (metin) => {
    try { await navigator.clipboard.writeText(metin); toast.success('Link kopyalandı'); } catch { toast.error('Kopyalanamadı'); }
  };
  const paylas = async () => {
    const url = linkAdresi(link.token);
    if (navigator.share) {
      try { await navigator.share({ title: `${firma} — Ekipmanİz Müşteri Portalı`, url }); } catch { /* vazgeçildi */ }
    } else kopyala(url);
  };

  const hesapEkle = async (e) => {
    e.preventDefault();
    if (yeni.password.length < 8) { toast.error('Şifre en az 8 karakter olmalı'); return; }
    const ok = await calistir(() => api.post('/portal/admin/hesaplar', { ...yeni, firma_adi: firma }), 'Portal hesabı oluşturuldu');
    if (ok) setYeni(BOS);
  };

  return (
    <div className="space-y-4" data-testid="musteri-portali">
      <Card>
        <CardContent className="space-y-3 p-4 sm:p-6">
          <div>
            <h2 className="text-lg font-semibold text-gray-900">Müşteri (firma) portalı</h2>
            <p className="text-sm text-gray-600">
              Firma seçin, süresiz portal linkini oluşturup müşteriye gönderin ve portal hesaplarını açın. Müşteri yalnız
              kendi firmasının onaylanmış periyodik kontrol raporlarını görür ve PDF indirir.
            </p>
          </div>
          <div className="max-w-md space-y-1.5">
            <Label htmlFor="portal-firma">Firma</Label>
            <select id="portal-firma" className="h-11 w-full rounded-md border border-input bg-background px-3 text-sm"
              value={firma} onChange={(e) => setFirma(e.target.value)} data-testid="portal-firma-select">
              <option value="">Firma seçin…</option>
              {firmalar.map((f) => (
                <option key={f} value={f}>
                  {f}{linkler.some((l) => l.firma_adi === f) ? ' · link var' : ''}{sayilar[f] ? ` · ${sayilar[f]} hesap` : ''}
                </option>
              ))}
            </select>
          </div>
        </CardContent>
      </Card>

      {yukleniyor && <Loader2 className="mx-auto h-6 w-6 animate-spin text-gray-400" />}

      {firma && !yukleniyor && (
        <>
          <Card>
            <CardContent className="space-y-3 p-4 sm:p-6" data-testid="portal-link-karti">
              <h3 className="flex items-center gap-2 font-semibold text-gray-900"><Link2 className="h-4 w-4" /> Portal linki</h3>
              {link ? (
                <>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <Input readOnly value={linkAdresi(link.token)} className="h-11 font-mono text-xs" onFocus={(e) => e.target.select()} data-testid="portal-link" />
                    <div className="flex gap-2">
                      <Button type="button" variant="outline" className="h-11" onClick={() => kopyala(linkAdresi(link.token))}><Copy className="mr-1.5 h-4 w-4" />Kopyala</Button>
                      <Button type="button" variant="outline" className="h-11" onClick={paylas}><Share2 className="mr-1.5 h-4 w-4" />Paylaş</Button>
                    </div>
                  </div>
                  <p className="text-xs text-gray-500">Süresiz · oluşturma: {tarih(link.created_at)}. İptal edilirse bu link ve açık portal oturumları kapanır.</p>
                  <Button type="button" variant="ghost" size="sm" className="text-red-600" onClick={() => setOnay({ tur: 'link', kayit: link })} data-testid="portal-link-iptal">
                    <XCircle className="mr-1.5 h-4 w-4" />Linki iptal et
                  </Button>
                </>
              ) : (
                <div className="flex flex-col items-start gap-2">
                  <p className="text-sm text-gray-600">Bu firma için henüz portal linki yok.</p>
                  <Button type="button" disabled={islem} onClick={() => calistir(() => api.post('/portal/admin/linkler', { firma_adi: firma }), 'Portal linki oluşturuldu')} data-testid="portal-link-olustur">
                    {islem ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Plus className="mr-1.5 h-4 w-4" />}Süresiz link oluştur
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardContent className="space-y-4 p-4 sm:p-6" data-testid="portal-hesaplar">
              <h3 className="flex items-center gap-2 font-semibold text-gray-900"><UserPlus className="h-4 w-4" /> Portal hesapları</h3>
              {firmaHesaplari.length === 0 ? (
                <p className="text-sm text-gray-500">Bu firmanın portal hesabı yok.</p>
              ) : (
                <ul className="divide-y rounded-lg border">
                  {firmaHesaplari.map((h) => (
                    <li key={h.id} className="flex flex-wrap items-center gap-2 p-3">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-gray-900">{h.ad}
                          {!h.aktif && <span className="ml-2 rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-600">Pasif</span>}
                        </p>
                        <p className="truncate text-xs text-gray-500">{h.email} · son giriş: {tarih(h.last_login)}</p>
                      </div>
                      <div className="flex flex-wrap gap-1">
                        <Button type="button" variant="outline" size="sm" disabled={islem} title="Yeni şifre üretir ve panoya kopyalar"
                          onClick={async () => {
                            const pw = sifreUret();
                            if (await calistir(() => api.put(`/portal/admin/hesaplar/${h.id}`, { password: pw }))) {
                              try { await navigator.clipboard.writeText(pw); } catch { /* yoksay */ }
                              toast.success('Yeni şifre panoya kopyalandı; müşteriye iletin', { duration: 6000 });
                            }
                          }}>
                          <RefreshCw className="mr-1 h-3.5 w-3.5" />Şifre yenile
                        </Button>
                        <Button type="button" variant="outline" size="sm" disabled={islem}
                          onClick={() => calistir(() => api.put(`/portal/admin/hesaplar/${h.id}`, { aktif: !h.aktif }), h.aktif ? 'Hesap pasifleştirildi' : 'Hesap etkinleştirildi')}>
                          {h.aktif ? 'Pasifleştir' : 'Etkinleştir'}
                        </Button>
                        <Button type="button" variant="ghost" size="sm" className="text-red-600" aria-label={`${h.ad} hesabını sil`} onClick={() => setOnay({ tur: 'sil', kayit: h })}>
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}

              <form onSubmit={hesapEkle} className="space-y-3 rounded-lg border border-dashed p-3" data-testid="portal-hesap-formu">
                <p className="text-sm font-medium text-gray-800">Yeni portal hesabı</p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="ph-ad">Ad Soyad</Label>
                    <Input id="ph-ad" className="h-11" required minLength={2} maxLength={120} value={yeni.ad} onChange={(e) => setYeni({ ...yeni, ad: e.target.value })} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="ph-email">E-posta</Label>
                    <Input id="ph-email" type="email" className="h-11" required value={yeni.email} onChange={(e) => setYeni({ ...yeni, email: e.target.value })} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="ph-sifre">Şifre (en az 8)</Label>
                    <div className="flex gap-1">
                      <Input id="ph-sifre" className="h-11 font-mono" required minLength={8} maxLength={128} autoComplete="new-password"
                        value={yeni.password} onChange={(e) => setYeni({ ...yeni, password: e.target.value })} />
                      <Button type="button" variant="outline" className="h-11 px-3" title="Güçlü şifre üret" aria-label="Güçlü şifre üret"
                        onClick={() => setYeni({ ...yeni, password: sifreUret() })}><Wand2 className="h-4 w-4" /></Button>
                    </div>
                  </div>
                </div>
                <p className="text-xs text-gray-500">Şifreyi müşteriye siz iletin; sistem e-posta göndermez. Müşteri portal linkinden bu e-posta ve şifreyle girer.</p>
                <Button type="submit" disabled={islem} data-testid="portal-hesap-ekle">
                  {islem ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Plus className="mr-1.5 h-4 w-4" />}Hesap oluştur
                </Button>
              </form>
            </CardContent>
          </Card>
        </>
      )}

      <AlertDialog open={!!onay} onOpenChange={(o) => !o && setOnay(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{onay?.tur === 'link' ? 'Portal linki iptal edilsin mi?' : 'Portal hesabı silinsin mi?'}</AlertDialogTitle>
            <AlertDialogDescription>
              {onay?.tur === 'link'
                ? `${onay?.kayit.firma_adi} firmasının portal linki ve açık portal oturumları kapanır. Daha sonra yeni bir link oluşturabilirsiniz.`
                : `${onay?.kayit.ad} (${onay?.kayit.email}) kalıcı olarak silinir.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Vazgeç</AlertDialogCancel>
            <AlertDialogAction className="bg-red-600 hover:bg-red-700" onClick={() => {
              const o = onay; setOnay(null);
              if (o.tur === 'link') calistir(() => api.delete(`/portal/admin/linkler/${o.kayit.id}`), 'Link iptal edildi');
              else calistir(() => api.delete(`/portal/admin/hesaplar/${o.kayit.id}`), 'Hesap silindi');
            }}>
              {onay?.tur === 'link' ? 'İptal et' : 'Sil'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
