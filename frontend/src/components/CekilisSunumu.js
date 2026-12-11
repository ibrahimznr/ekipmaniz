/**
 * Çekiliş sunumu — tam ekran: önce dönen kum saati (süre ekranda yazmaz), sonra talihliler slayt geçişiyle tek tek.
 *
 *   <CekilisSunumu baslik="Yılbaşı" sonuc={null | {asil: [{ad, alt?}], yedek: [...]}} bekleme={30000}
 *                  onBitti={() => ...} />
 * sonuc gelene kadar (ör. sunucu isteği sürerken) kum saati dönmeye devam eder; bekleme süresi dolmadan
 * sonuç gelse de slaytlara geçilmez. Slaytlar kendiliğinden ilerler; "Geri" / "İleri" ve "Tümünü göster" ile yönetilir.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Trophy } from 'lucide-react';

const SLAYT_SURE = 3500;
const MESAJLAR = ['Katılımcılar karıştırılıyor…', 'Talihliler belirleniyor…', 'Kura çekiliyor…', 'Az kaldı…'];

function KumSaati() {
  return (
    <svg viewBox="0 0 100 140" className="cs-kum h-40 w-28 drop-shadow-xl md:h-56 md:w-40" aria-hidden="true">
      <rect x="10" y="4" width="80" height="10" rx="4" fill="#7c3aed" />
      <rect x="10" y="126" width="80" height="10" rx="4" fill="#7c3aed" />
      <path d="M20 14 H80 C80 46 56 58 52 70 C56 82 80 94 80 126 H20 C20 94 44 82 48 70 C44 58 20 46 20 14 Z"
        fill="rgba(255,255,255,0.18)" stroke="#e9d5ff" strokeWidth="3" />
      <clipPath id="cs-ust"><path d="M24 18 H76 C76 46 54 58 50 68 C46 58 24 46 24 18 Z" /></clipPath>
      <clipPath id="cs-alt"><path d="M50 72 C54 82 76 94 76 122 H24 C24 94 46 82 50 72 Z" /></clipPath>
      <g clipPath="url(#cs-ust)"><rect className="cs-ust" x="20" y="18" width="60" height="52" fill="#fbbf24" /></g>
      <g clipPath="url(#cs-alt)"><rect className="cs-alt" x="20" y="72" width="60" height="52" fill="#fbbf24" /></g>
      <rect className="cs-akis" x="49" y="66" width="2" height="56" fill="#fbbf24" />
    </svg>
  );
}

export default function CekilisSunumu({ baslik, sonuc, bekleme = 30000, onBitti }) {
  const [sureDoldu, setSureDoldu] = useState(false);
  const [sira, setSira] = useState(0);
  const [mesaj, setMesaj] = useState(0);

  useEffect(() => {
    const t = setTimeout(() => setSureDoldu(true), bekleme);
    return () => clearTimeout(t);
  }, [bekleme]);
  useEffect(() => {
    const t = setInterval(() => setMesaj((m) => (m + 1) % MESAJLAR.length), 4000);
    return () => clearInterval(t);
  }, []);

  const slaytlar = useMemo(() => (sonuc ? [
    ...sonuc.asil.map((k, i) => ({ ...k, tur: 'asil', no: i + 1 })),
    ...sonuc.yedek.map((k, i) => ({ ...k, tur: 'yedek', no: i + 1 })),
  ] : []), [sonuc]);
  const slaytta = sureDoldu && !!sonuc;
  const bitti = slaytta && sira >= slaytlar.length;

  useEffect(() => {
    if (!slaytta || bitti) return undefined;
    const t = setTimeout(() => setSira((s) => s + 1), SLAYT_SURE);
    return () => clearTimeout(t);
  }, [slaytta, sira, bitti]);
  useEffect(() => { if (bitti) onBitti?.(); }, [bitti]); // eslint-disable-line

  const s = slaytlar[Math.min(sira, slaytlar.length - 1)];
  const asil = s?.tur === 'asil';

  return (
    <div className="fixed inset-0 z-[100] flex flex-col items-center justify-center overflow-hidden bg-gradient-to-br from-purple-900 via-indigo-900 to-slate-900 px-4 text-white"
      role="dialog" aria-modal="true" aria-label="Çekiliş" data-testid="cekilis-sunumu">
      <style>{`
        .cs-kum { animation: cs-don 3s ease-in-out infinite; }
        .cs-ust { transform-origin: 50% 100%; animation: cs-bosal 3s linear infinite; }
        .cs-alt { transform-origin: 50% 100%; animation: cs-dol 3s linear infinite; }
        .cs-akis { animation: cs-akis 3s linear infinite; }
        @keyframes cs-don { 0%, 80% { transform: rotate(0deg); } 100% { transform: rotate(180deg); } }
        @keyframes cs-bosal { 0% { transform: scaleY(1); } 80%, 100% { transform: scaleY(0); } }
        @keyframes cs-dol { 0% { transform: scaleY(0); } 80%, 100% { transform: scaleY(1); } }
        @keyframes cs-akis { 0%, 78% { opacity: 1; } 80%, 100% { opacity: 0; } }
        .cs-slayt { animation: cs-gir 0.7s cubic-bezier(.2,.8,.2,1) both; }
        @keyframes cs-gir { from { transform: translateX(60%) scale(.9); opacity: 0; } to { transform: none; opacity: 1; } }
        @media (prefers-reduced-motion: reduce) { .cs-kum, .cs-ust, .cs-alt, .cs-akis, .cs-slayt { animation: none; } }
      `}</style>
      {baslik && <p className="absolute top-6 max-w-[90%] truncate text-center text-lg font-semibold text-purple-200 md:text-2xl">{baslik}</p>}

      {!slaytta ? (
        <div className="flex flex-col items-center gap-8" data-testid="cekilis-kum-saati">
          <KumSaati />
          <p className="text-xl font-medium text-purple-100 md:text-2xl" aria-live="polite">{MESAJLAR[mesaj]}</p>
        </div>
      ) : s && (
        <div className="flex w-full max-w-xl flex-col items-center">
          <div key={sira} className={`cs-slayt w-full rounded-3xl p-8 text-center shadow-2xl md:p-12 ${asil ? 'bg-gradient-to-br from-amber-300 to-amber-500 text-amber-950' : 'bg-gradient-to-br from-slate-100 to-slate-300 text-slate-900'}`}
            data-testid="cekilis-slayt">
            <Trophy className="mx-auto h-14 w-14 md:h-20 md:w-20" />
            <p className="mt-3 text-sm font-bold uppercase tracking-widest md:text-base">{asil ? `${s.no}. asil talihli` : `${s.no}. yedek talihli`}</p>
            <p className="mt-3 break-words text-3xl font-extrabold md:text-5xl">{s.ad}</p>
            {s.alt && <p className="mt-2 text-base opacity-80 md:text-lg">{s.alt}</p>}
          </div>
          <div className="mt-6 flex items-center gap-2" aria-hidden="true">
            {slaytlar.map((x, i) => (
              <span key={i} className={`h-2 rounded-full transition-all ${i === sira ? 'w-6 bg-white' : `w-2 ${x.tur === 'asil' ? 'bg-amber-300/60' : 'bg-white/40'}`}`} />
            ))}
          </div>
          <div className="mt-6 flex w-full gap-2 sm:w-auto">
            <button type="button" onClick={() => setSira((v) => Math.max(0, v - 1))} disabled={sira === 0}
              className="flex h-12 flex-1 items-center justify-center rounded-lg bg-white/10 px-4 hover:bg-white/20 disabled:opacity-40 sm:flex-none" aria-label="Önceki">
              <ChevronLeft className="h-5 w-5" />
            </button>
            <button type="button" onClick={() => setSira((v) => v + 1)} className="flex h-12 flex-1 items-center justify-center rounded-lg bg-white/10 px-4 hover:bg-white/20 sm:flex-none" aria-label="Sonraki" data-testid="cekilis-sonraki">
              <ChevronRight className="h-5 w-5" />
            </button>
            <button type="button" onClick={() => setSira(slaytlar.length)} className="h-12 flex-[2] rounded-lg bg-white px-4 font-semibold text-purple-900 hover:bg-purple-50 sm:flex-none" data-testid="cekilis-tumu">
              Tümünü göster
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Kimlik numarasını sunumda maskeler: 12345678901 → 123******01 */
export const maskele = (v) => {
  const s = String(v || '');
  return s.length <= 4 ? '*'.repeat(s.length) : `${s.slice(0, 3)}${'*'.repeat(Math.max(1, s.length - 5))}${s.slice(-2)}`;
};
