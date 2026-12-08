import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, FileText, History, Loader2, Download } from 'lucide-react';
import api from '@/utils/api';
import YasalHtml from '@/components/yasal/YasalHtml';
import { BACKEND_URL, DURUM_ADI, DURUM_RENK, metinYolu, tarihTR } from '@/components/yasal/yasalYardim';

/**
 * Public yasal metin sayfası — giriş gerektirmez.
 *   /kvkk, /gizlilik, /kullanim-kosullari, /yasal/:yol            → yayındaki sürüm
 *   …/surumler                                                     → sürüm geçmişi
 *   …/v/:no                                                        → belirli (yayında/arşiv) sürüm
 */
export default function YasalMetinPage({ yol: sabitYol, gorunum = 'metin' }) {
  const params = useParams();
  const navigate = useNavigate();
  const yol = sabitYol || params.yol;
  const no = params.no;
  const [veri, setVeri] = useState(null);
  const [hata, setHata] = useState('');

  useEffect(() => {
    let iptal = false;
    setVeri(null);
    setHata('');
    const url = gorunum === 'surumler'
      ? `/yasal/public/${yol}/surumler`
      : no ? `/yasal/public/${yol}/v/${no}` : `/yasal/public/${yol}`;
    api.get(url)
      .then((r) => { if (!iptal) setVeri(r.data); })
      .catch((e) => { if (!iptal) setHata(e?.response?.data?.detail || 'Metin yüklenemedi'); });
    return () => { iptal = true; };
  }, [yol, no, gorunum]);

  useEffect(() => {
    if (veri?.ad) document.title = `${veri.ad} — Ekipmanİz`;
  }, [veri]);

  const kok = metinYolu(yol);
  const geri = () => (window.history.length > 1 ? navigate(-1) : navigate('/login'));

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-3xl mx-auto px-4 h-14 flex items-center gap-3">
          <button type="button" onClick={geri} className="p-2 -ml-2 rounded-md hover:bg-slate-100" aria-label="Geri">
            <ArrowLeft className="h-5 w-5 text-slate-600" />
          </button>
          <Link to="/login" className="font-bold text-slate-800">Ekipmanİz</Link>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 py-6 sm:py-10" data-testid="yasal-metin-sayfasi">
        {hata && (
          <div className="rounded-lg border border-slate-200 bg-white p-6 text-center text-slate-600">
            <FileText className="h-8 w-8 mx-auto mb-2 text-slate-400" />
            {hata}
          </div>
        )}
        {!hata && !veri && (
          <div className="flex justify-center py-16 text-slate-400"><Loader2 className="h-6 w-6 animate-spin" /></div>
        )}

        {veri && gorunum === 'surumler' && (
          <section className="space-y-4">
            <h1 className="text-2xl font-bold text-slate-800">{veri.ad} — Sürüm geçmişi</h1>
            <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
              {veri.surumler.map((s) => (
                <li key={s.id}>
                  <Link to={`${kok}/v/${s.surum_no}`} className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-4 p-4 hover:bg-slate-50">
                    <span className="font-semibold text-slate-800 w-12">v{s.surum_no}</span>
                    <span className={`self-start text-xs px-2 py-0.5 rounded-full border ${DURUM_RENK[s.durum]}`}>
                      {s.durum === 'yayinda' ? 'Güncel' : DURUM_ADI[s.durum]}
                    </span>
                    <span className="text-sm text-slate-600">Yürürlük: {tarihTR(s.yururluk_tarihi)}</span>
                    {s.degisiklik_ozeti && <span className="text-sm text-slate-500 sm:flex-1 sm:truncate">{s.degisiklik_ozeti}</span>}
                  </Link>
                </li>
              ))}
              {veri.surumler.length === 0 && <li className="p-4 text-slate-500">Yayımlanmış sürüm yok.</li>}
            </ul>
            <Link to={kok} className="text-sm text-blue-600 hover:underline">Güncel sürüme dön</Link>
          </section>
        )}

        {veri && gorunum === 'metin' && (
          <article className="space-y-5">
            <div>
              <h1 className="text-2xl sm:text-3xl font-bold text-slate-800">{veri.ad}</h1>
              <dl className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-slate-600" data-testid="yasal-metin-bilgi">
                <div><dt className="inline">Sürüm: </dt><dd className="inline font-medium text-slate-800">v{veri.surum_no}</dd></div>
                <div><dt className="inline">Son güncelleme: </dt><dd className="inline font-medium text-slate-800" data-testid="son-guncelleme">{tarihTR(veri.son_guncelleme)}</dd></div>
                <div><dt className="inline">Yürürlük: </dt><dd className="inline font-medium text-slate-800">{tarihTR(veri.yururluk_tarihi)}</dd></div>
              </dl>
              {veri.durum === 'arsiv' && (
                <p className="mt-3 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                  Bu sürüm artık geçerli değil. <Link to={kok} className="underline font-medium">Güncel sürümü görüntüle</Link>
                </p>
              )}
            </div>

            {veri.dosya && (
              <a
                href={`${BACKEND_URL}/api/yasal/dosya/${veri.id}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-4 w-4" /> {veri.dosya}
              </a>
            )}

            <div className="rounded-lg border border-slate-200 bg-white p-4 sm:p-6">
              <YasalHtml html={veri.icerik_html} />
            </div>

            <Link to={`${kok}/surumler`} className="inline-flex items-center gap-1.5 text-sm text-blue-600 hover:underline" data-testid="onceki-surumler">
              <History className="h-4 w-4" /> Önceki sürümler
            </Link>
          </article>
        )}
      </main>
    </div>
  );
}
