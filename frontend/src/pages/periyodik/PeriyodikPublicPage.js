/**
 * Müşteri sayfası (/pk/:token) — giriş gerektirmez. İş emrinin onaylı periyodik kontrol raporlarını
 * listeler ve PDF indirtir. Link iş emri yetkilisi tarafından iptal edilebilir.
 */
import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import axios from 'axios';
import { Download, FileText, Loader2, ShieldAlert } from 'lucide-react';

const API = `${process.env.REACT_APP_BACKEND_URL}/api/periyodik/public`;
const tarih = (s) => { try { return s ? new Date(s).toLocaleDateString('tr-TR') : ''; } catch { return ''; } };

export default function PeriyodikPublicPage() {
  const { token } = useParams();
  const [veri, setVeri] = useState(null);
  const [hata, setHata] = useState(null);

  useEffect(() => {
    axios.get(`${API}/${encodeURIComponent(token)}`)
      .then(({ data }) => setVeri(data))
      .catch((e) => setHata(e?.response?.status === 404 ? 'Bu bağlantı geçersiz ya da iptal edilmiş.' : 'Raporlar şu an yüklenemedi. Biraz sonra tekrar deneyin.'));
  }, [token]);

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="border-b bg-white">
        <div className="mx-auto flex max-w-4xl items-center gap-2 px-4 py-3">
          <FileText className="h-5 w-5 text-blue-600" />
          <span className="font-semibold text-gray-900">Ekipmanİz · Periyodik kontrol raporları</span>
        </div>
      </header>
      <main className="mx-auto max-w-4xl space-y-4 p-4" data-testid="pk-public">
        {hata ? (
          <div className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-red-800">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" /> {hata}
          </div>
        ) : !veri ? (
          <Loader2 className="mx-auto mt-16 h-7 w-7 animate-spin text-gray-400" />
        ) : (
          <>
            <section className="rounded-xl border bg-white p-4">
              <h1 className="text-lg font-bold text-gray-900">{veri.proje_adi}</h1>
              <p className="text-sm text-gray-600">
                {[veri.isyeri_unvani, veri.musteri_adi, veri.firma_adi && `Muayene: ${veri.firma_adi}`, veri.tarih && `Tarih: ${tarih(veri.tarih)}`, veri.is_emri_no].filter(Boolean).join(' · ')}
              </p>
            </section>
            {veri.raporlar.length === 0 ? (
              <p className="rounded-xl border bg-white p-4 text-sm text-gray-600">Henüz onaylanmış rapor yok.</p>
            ) : (
              <ul className="divide-y rounded-xl border bg-white">
                {veri.raporlar.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center gap-3 p-3 sm:flex-nowrap">
                    <div className="min-w-0 flex-1">
                      <div className="font-medium text-gray-900">{r.rapor_no} — {r.ekipman_adi}</div>
                      <div className="text-xs text-gray-500">
                        {[r.alt_kategori || r.kategori, r.marka_model, r.seri_no && `Seri: ${r.seri_no}`].filter(Boolean).join(' · ')}
                      </div>
                      <div className="text-xs">
                        {r.uygunluk && <span className={r.uygunluk === 'Uygun' ? 'text-green-700' : 'text-red-700'}>{r.uygunluk}</span>}
                        {r.gecerlilik_tarihi && <span className="text-gray-500"> · Geçerlilik: {tarih(r.gecerlilik_tarihi)}</span>}
                      </div>
                    </div>
                    <a href={`${API}/${encodeURIComponent(token)}/pdf/${r.id}`} target="_blank" rel="noopener noreferrer"
                      className="inline-flex h-11 w-full items-center justify-center gap-1 rounded-md bg-blue-600 px-4 text-sm font-medium text-white hover:bg-blue-700 sm:h-9 sm:w-auto">
                      <Download className="h-4 w-4" /> PDF
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </main>
    </div>
  );
}
