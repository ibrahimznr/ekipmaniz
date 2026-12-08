import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Loader2, MailCheck, XCircle } from 'lucide-react';
import api from '@/utils/api';
import BasvuruFormu from '@/components/yasal/BasvuruFormu';

function Kabuk({ children }) {
  const navigate = useNavigate();
  return (
    <div className="min-h-screen bg-slate-50">
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-2xl mx-auto px-4 h-14 flex items-center gap-3">
          <button type="button" onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/login'))}
            className="p-2 -ml-2 rounded-md hover:bg-slate-100" aria-label="Geri">
            <ArrowLeft className="h-5 w-5 text-slate-600" />
          </button>
          <Link to="/login" className="font-bold text-slate-800">Ekipmanİz</Link>
        </div>
      </header>
      <main className="max-w-2xl mx-auto px-4 py-6 sm:py-10">{children}</main>
    </div>
  );
}

/** Herkese açık KVKK ilgili kişi başvurusu — /kvkk-basvuru */
export default function KvkkBasvuruPage() {
  const [gonderildi, setGonderildi] = useState(null);
  useEffect(() => { document.title = 'KVKK Başvurusu — Ekipmanİz'; }, []);
  return (
    <Kabuk>
      <h1 className="text-2xl sm:text-3xl font-bold text-slate-800">KVKK başvurusu</h1>
      <p className="mt-2 text-sm text-slate-600">
        6698 sayılı Kanun'un 11. maddesindeki haklarınızı kullanmak için bu formu doldurabilirsiniz.
        Hesabınız varsa giriş yapıp <span className="font-medium">Ayarlar &gt; Gizlilik</span> bölümünden de başvurabilirsiniz.
        {' '}<Link to="/kvkk" className="text-blue-600 underline">Aydınlatma metni</Link>
      </p>
      <div className="mt-6 rounded-lg border border-slate-200 bg-white p-4 sm:p-6">
        {gonderildi ? (
          <div className="text-center py-6 space-y-2" data-testid="basvuru-gonderildi">
            <MailCheck className="h-10 w-10 mx-auto text-green-600" />
            <p className="font-medium text-slate-800">E-postanızı kontrol edin</p>
            <p className="text-sm text-slate-600">{gonderildi}</p>
          </div>
        ) : (
          <BasvuruFormu public gonder={async (g) => setGonderildi((await api.post('/kvkk-basvuru/public', g)).data.mesaj)} />
        )}
      </div>
    </Kabuk>
  );
}

/** E-posta doğrulama bağlantısı — /kvkk-basvuru/dogrula?t=… */
export function KvkkBasvuruDogrulaPage() {
  const [params] = useSearchParams();
  const [sonuc, setSonuc] = useState(null);
  const gonderildi = useRef(false);
  useEffect(() => {
    if (gonderildi.current) return;
    gonderildi.current = true;
    const t = params.get('t');
    if (!t) { setSonuc({ ok: false, mesaj: 'Doğrulama bağlantısı eksik.' }); return; }
    api.post('/kvkk-basvuru/public/dogrula', { token: t })
      .then((r) => setSonuc({ ok: true, mesaj: r.data.mesaj }))
      .catch((e) => setSonuc({ ok: false, mesaj: e?.response?.data?.detail || 'Doğrulama yapılamadı.' }));
  }, [params]);
  return (
    <Kabuk>
      <div className="rounded-lg border border-slate-200 bg-white p-6 text-center space-y-3" data-testid="basvuru-dogrulama">
        {!sonuc && <Loader2 className="h-8 w-8 mx-auto animate-spin text-slate-400" />}
        {sonuc?.ok && <CheckCircle2 className="h-10 w-10 mx-auto text-green-600" />}
        {sonuc && !sonuc.ok && <XCircle className="h-10 w-10 mx-auto text-red-600" />}
        {sonuc && <p className="text-slate-700">{sonuc.mesaj}</p>}
        {sonuc && !sonuc.ok && <Link to="/kvkk-basvuru" className="text-sm text-blue-600 underline">Yeniden başvur</Link>}
      </div>
    </Kabuk>
  );
}
