/**
 * Müşteri (firma) portalı — /portal/:token (backend: routers/portal.py).
 * Ana uygulamadan ayrı oturum: portal token'ı localStorage'da link token'ına göre ayrı anahtarda tutulur,
 * ana uygulamanın `token`/`user` anahtarlarına dokunulmaz. Oturum yoksa giriş, varsa onaylı raporlar.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import axios from 'axios';
import { toast } from 'sonner';
import { Building2, FileDown, Loader2, LogIn, LogOut, Search, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

const API = `${process.env.REACT_APP_BACKEND_URL}/api/portal`;
const LOGO_URL = '/ekipmaniz-logo.jpeg';
const anahtar = (t) => `portal_oturum_${t}`;
const tarih = (v) => {
  if (!v) return '—';
  const d = new Date(String(v).length === 10 ? `${v}T00:00:00` : v);
  return Number.isNaN(d.getTime()) ? v : d.toLocaleDateString('tr-TR');
};
const hata = (e, v) => {
  const d = e?.response?.data?.detail;
  return Array.isArray(d) ? (d[0]?.msg || v) : (d || v);
};

function Baslik({ firma, sag }) {
  return (
    <header className="border-b bg-white">
      <div className="mx-auto flex max-w-5xl items-center gap-3 px-4 py-3">
        <img src={LOGO_URL} alt="Ekipmanİz" className="h-10 w-auto shrink-0 object-contain" onError={(e) => { e.target.style.display = 'none'; }} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-bold text-cyan-800">Ekipmanİz Müşteri Portalı</p>
          {firma && <p className="flex items-center gap-1 truncate text-xs text-gray-600"><Building2 className="h-3 w-3 shrink-0" />{firma}</p>}
        </div>
        {sag}
      </div>
    </header>
  );
}

export default function MusteriPortalPage() {
  const { token } = useParams();
  const [bilgi, setBilgi] = useState(null);          // {firma_adi} | {hata}
  const [oturum, setOturum] = useState(() => {
    try { return JSON.parse(localStorage.getItem(anahtar(token)) || 'null'); } catch { return null; }
  });
  const [form, setForm] = useState({ email: '', password: '' });
  const [giriliyor, setGiriliyor] = useState(false);
  const [veri, setVeri] = useState(null);
  const [ara, setAra] = useState('');
  const [indirilen, setIndirilen] = useState(null);

  const istek = useMemo(() => axios.create({ baseURL: API, headers: oturum ? { Authorization: `Bearer ${oturum.access_token}` } : {} }), [oturum]);

  const kapat = useCallback((mesaj) => {
    localStorage.removeItem(anahtar(token));
    setOturum(null);
    setVeri(null);
    if (mesaj) toast.error(mesaj);
  }, [token]);

  useEffect(() => {
    axios.get(`${API}/giris/${token}`)
      .then((r) => setBilgi(r.data))
      .catch((e) => setBilgi({ hata: hata(e, 'Portal linki geçersiz') }));
  }, [token]);

  useEffect(() => {
    if (!oturum) return;
    istek.get('/raporlar')
      .then((r) => setVeri(r.data))
      .catch((e) => kapat(e.response?.status === 401 ? hata(e, 'Oturum süresi doldu') : hata(e, 'Raporlar alınamadı')));
  }, [oturum, istek, kapat]);

  const giris = async (e) => {
    e.preventDefault();
    setGiriliyor(true);
    try {
      const { data } = await axios.post(`${API}/giris/${token}`, form);
      localStorage.setItem(anahtar(token), JSON.stringify(data));
      setForm({ email: '', password: '' });
      setOturum(data);
    } catch (err) {
      toast.error(err.response?.status === 429 ? 'Çok fazla deneme; biraz sonra tekrar deneyin' : hata(err, 'Giriş yapılamadı'));
    } finally {
      setGiriliyor(false);
    }
  };

  const cikis = async () => {
    try { await istek.post('/cikis'); } catch { /* yoksay */ }
    kapat();
  };

  const pdf = async (r) => {
    setIndirilen(r.id);
    try {
      const res = await istek.get(`/raporlar/${r.id}/pdf`, { responseType: 'blob' });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${r.rapor_no || 'rapor'}.pdf`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (e) {
      if (e.response?.status === 401) kapat('Oturum süresi doldu');
      else toast.error('PDF indirilemedi');
    } finally {
      setIndirilen(null);
    }
  };

  const liste = useMemo(() => {
    const q = ara.trim().toLocaleLowerCase('tr');
    const r = veri?.raporlar || [];
    if (!q) return r;
    return r.filter((x) => [x.rapor_no, x.ekipman_adi, x.seri_no, x.alt_kategori, x.kategori, x.proje_adi, x.lokasyon]
      .some((v) => String(v || '').toLocaleLowerCase('tr').includes(q)));
  }, [veri, ara]);

  if (bilgi?.hata) {
    return (
      <div className="min-h-screen bg-slate-50">
        <Baslik />
        <p className="mx-auto mt-10 max-w-md rounded-xl border bg-white p-6 text-center text-sm text-gray-700" data-testid="portal-gecersiz">{bilgi.hata}</p>
      </div>
    );
  }

  if (!oturum) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-50 via-cyan-50/40 to-slate-100">
        <Baslik firma={bilgi?.firma_adi} />
        <main className="mx-auto max-w-md p-4 pt-8 sm:pt-14">
          <form onSubmit={giris} className="space-y-4 rounded-2xl border bg-white p-5 shadow-sm sm:p-7" data-testid="portal-giris-formu">
            <div className="flex items-start gap-3">
              <ShieldCheck className="mt-0.5 h-6 w-6 shrink-0 text-cyan-700" />
              <div>
                <h1 className="text-lg font-bold text-gray-900">Müşteri girişi</h1>
                <p className="text-sm text-gray-600">
                  {bilgi ? <>{bilgi.firma_adi} için onaylanmış periyodik kontrol raporlarınızı görüntüleyin.</> : 'Yükleniyor…'}
                </p>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="portal-email">E-posta</Label>
              <Input id="portal-email" type="email" autoComplete="username" required className="h-11"
                value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} data-testid="portal-email" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="portal-sifre">Şifre</Label>
              <Input id="portal-sifre" type="password" autoComplete="current-password" required className="h-11"
                value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} data-testid="portal-sifre" />
            </div>
            <Button type="submit" className="h-12 w-full text-white" disabled={giriliyor || !bilgi}
              style={{ background: 'linear-gradient(135deg, #0e7490 0%, #06b6d4 100%)' }} data-testid="portal-giris">
              {giriliyor ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <LogIn className="mr-2 h-4 w-4" />}Giriş yap
            </Button>
            <p className="text-center text-xs text-gray-500">Hesap bilgileriniz için Ekipmanİz yöneticinizle iletişime geçin.</p>
          </form>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <Baslik firma={veri?.firma_adi || oturum.hesap?.firma_adi} sag={
        <Button variant="ghost" size="sm" onClick={cikis} className="shrink-0" data-testid="portal-cikis"><LogOut className="mr-1.5 h-4 w-4" />Çıkış</Button>
      } />
      <main className="mx-auto max-w-5xl space-y-4 p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-xl font-bold text-gray-900">Periyodik kontrol raporları</h1>
            <p className="text-sm text-gray-600">Hoş geldiniz, {oturum.hesap?.ad}. Onaylanmış raporlar listelenir.</p>
          </div>
          <div className="relative sm:w-72">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <Input className="h-11 pl-9" placeholder="Rapor no, ekipman, seri no…" value={ara} onChange={(e) => setAra(e.target.value)} data-testid="portal-ara" />
          </div>
        </div>

        {!veri ? (
          <Loader2 className="mx-auto mt-10 h-7 w-7 animate-spin text-gray-400" />
        ) : liste.length === 0 ? (
          <p className="rounded-xl border bg-white p-6 text-center text-sm text-gray-600">
            {veri.raporlar.length ? 'Aramanızla eşleşen rapor yok.' : 'Henüz onaylanmış rapor yok.'}
          </p>
        ) : (
          <ul className="grid gap-3 md:grid-cols-2" data-testid="portal-raporlar">
            {liste.map((r) => (
              <li key={r.id} className="flex flex-col gap-2 rounded-xl border bg-white p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-mono text-xs text-gray-500">{r.rapor_no}</p>
                    <p className="truncate font-semibold text-gray-900">{r.ekipman_adi}</p>
                    <p className="truncate text-xs text-gray-600">{[r.kategori, r.alt_kategori].filter(Boolean).join(' › ')}</p>
                  </div>
                  {r.uygunluk && (
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${r.uygunluk === 'Uygun' ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'}`}>{r.uygunluk}</span>
                  )}
                </div>
                <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
                  <dt className="text-gray-500">Seri no</dt><dd className="truncate text-gray-800">{r.seri_no || '—'}</dd>
                  <dt className="text-gray-500">Proje / lokasyon</dt><dd className="truncate text-gray-800">{[r.proje_adi, r.lokasyon].filter(Boolean).join(' · ') || '—'}</dd>
                  <dt className="text-gray-500">Rapor tarihi</dt><dd className="text-gray-800">{tarih(r.rapor_tarihi || r.periyodik_onay?.onay_tarihi)}</dd>
                  <dt className="text-gray-500">Sonraki kontrol</dt><dd className="text-gray-800">{tarih(r.sonraki_kontrol_tarihi || r.gecerlilik_tarihi)}</dd>
                </dl>
                <Button variant="outline" className="mt-1 h-11" disabled={indirilen === r.id} onClick={() => pdf(r)}>
                  {indirilen === r.id ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileDown className="mr-2 h-4 w-4" />}PDF indir
                </Button>
              </li>
            ))}
          </ul>
        )}
      </main>
    </div>
  );
}
