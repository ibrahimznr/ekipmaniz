/**
 * Ekstra uygulamaların giriş yapmadan kullanımı.
 *   /e/:token          → admin'in paylaştığı link
 *   /ekstra/:uygulama  → giriş ekranında açık bırakılan uygulama
 * Erişim her açılışta sunucudan doğrulanır (iptal / süre dolması anında etkili). Bu sayfa oturum belirteci
 * göndermez; kelime havuzu yalnızca salt-okunur ziyaretçi uçlarından okunur.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import axios from 'axios';
import { BookOpen, Lightbulb, Loader2, LogIn, Search, Trophy } from 'lucide-react';
import MindReaderGame from '@/pages/cekilis/MindReaderGame';
import BirIslemPage from '@/pages/cekilis/BirIslemPage';
import AnonimCekilis from '@/pages/ekstra/AnonimCekilis';
import WordList from '@/components/vocabulary/WordList';
import WordSearch from '@/components/vocabulary/WordSearch';
import QuizMode from '@/components/vocabulary/QuizMode';
import PracticeMode from '@/components/vocabulary/PracticeMode';

const API = `${process.env.REACT_APP_BACKEND_URL}/api/ekstralar/public`;
const TEAL = '#0e7490';

function hata(e) {
  const d = e?.response?.data?.detail;
  return typeof d === 'string' ? d : 'Bağlantı kurulamadı. İnternetinizi kontrol edip tekrar deneyin.';
}

export function EkstraKabuk({ baslik, children }) {
  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-cyan-50/40 to-slate-100">
      <header className="sticky top-0 z-30 border-b bg-white/90 backdrop-blur print:hidden">
        <div className="mx-auto flex h-14 max-w-4xl items-center gap-3 px-4">
          <Link to="/login" className="font-bold" style={{ color: TEAL }}>Ekipmanİz</Link>
          {baslik && <span className="truncate text-sm text-slate-600">· {baslik}</span>}
          <Link to="/login" className="ml-auto inline-flex min-h-dokunma items-center gap-1 text-sm font-medium md:min-h-0" style={{ color: TEAL }}>
            <LogIn className="h-4 w-4" />Giriş yap
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-4xl px-4 py-4 pb-16">{children}</main>
    </div>
  );
}

const ZekaKabuk = ({ children }) => <EkstraKabuk baslik="Zeka oyunu">{children}</EkstraKabuk>;

function AnonimKelime({ erisim, kelimeSayisi }) {
  const [sekme, setSekme] = useState('quiz');
  const [kelimeler, setKelimeler] = useState(null);
  const istek = useMemo(() => ({
    get: (yol, params = {}) => axios.get(`${API}/kelime/${yol}`, { params: { ...erisim, ...params } }).then((r) => r.data),
    post: (yol, govde) => axios.post(`${API}/kelime/${yol}`, govde, { params: erisim }).then((r) => r.data),
  }), [erisim]);
  useEffect(() => {
    if (sekme === 'list' && kelimeler === null) istek.get('kelimeler').then(setKelimeler).catch(() => setKelimeler([]));
  }, [sekme, kelimeler, istek]);
  const sekmeler = [
    { id: 'quiz', ad: 'Quiz', simge: Trophy },
    { id: 'practice', ad: 'Cümle pratiği', simge: Lightbulb },
    { id: 'search', ad: 'Ara', simge: Search },
    { id: 'list', ad: 'Kelimeler', simge: BookOpen },
  ];
  return (
    <div className="space-y-4" data-testid="anonim-kelime">
      <div className="rounded-xl border bg-white p-4 shadow-sm">
        <h2 className="flex items-center gap-2 text-lg font-bold text-gray-900"><BookOpen className="h-5 w-5 text-blue-600" />İngilizce kelime</h2>
        <p className="mt-1 text-sm text-gray-600">Havuzda {kelimeSayisi} kelime var. Quiz çözün, kelimelerle cümle kurun.</p>
      </div>
      <div className="flex rounded-lg bg-white p-1 shadow-sm" role="tablist">
        {sekmeler.map(({ id, ad, simge: S }) => (
          <button key={id} type="button" role="tab" aria-selected={sekme === id} onClick={() => setSekme(id)} data-testid={`kelime-sekme-${id}`}
            className={`flex min-h-dokunma flex-1 items-center justify-center gap-1 rounded-md px-1 text-sm md:min-h-0 md:py-2 ${sekme === id ? 'bg-blue-50 font-semibold text-blue-700' : 'text-gray-600'}`}>
            <S className="h-4 w-4 shrink-0" /><span className="truncate">{ad}</span>
          </button>
        ))}
      </div>
      {sekme === 'quiz' && <QuizMode onGenerateQuiz={() => istek.get('quiz')} onSubmitQuiz={(answers) => istek.post('quiz/kontrol', { answers })} />}
      {sekme === 'practice' && <PracticeMode onPracticeSentence={(sentence) => istek.post('pratik', { sentence })} />}
      {sekme === 'search' && <WordSearch onSearch={(q) => istek.get('arama', { q })} />}
      {sekme === 'list' && (kelimeler === null
        ? <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-blue-600" /></div>
        : <WordList words={kelimeler} />)}
    </div>
  );
}

export default function EkstraPublicPage() {
  const { token, uygulama } = useParams();
  const nav = useNavigate();
  const erisim = useMemo(() => (token ? { token } : { uygulama }), [token, uygulama]);
  const [durum, setDurum] = useState({ yukleniyor: true });

  useEffect(() => {
    let iptal = false;
    setDurum({ yukleniyor: true });
    axios.get(`${API}/erisim`, { params: erisim })
      .then((r) => { if (!iptal) setDurum({ veri: r.data }); })
      .catch((e) => { if (!iptal) setDurum({ hata: hata(e) }); });
    return () => { iptal = true; };
  }, [erisim]);

  if (durum.yukleniyor) {
    return <EkstraKabuk><div className="flex justify-center py-20"><Loader2 className="h-8 w-8 animate-spin" style={{ color: TEAL }} /></div></EkstraKabuk>;
  }
  if (durum.hata) {
    return (
      <EkstraKabuk>
        <div className="mx-auto mt-10 max-w-md rounded-xl border bg-white p-6 text-center shadow-sm" data-testid="ekstra-hata">
          <p className="font-semibold text-gray-900">{durum.hata}</p>
          <p className="mt-2 text-sm text-gray-600">Bağlantıyı paylaşan kişiden yeni bir bağlantı isteyebilirsiniz.</p>
          <Link to="/login" className="mt-4 inline-block font-medium" style={{ color: TEAL }}>Giriş ekranına git</Link>
        </div>
      </EkstraKabuk>
    );
  }
  const v = durum.veri;
  if (v.uygulama === 'bir_islem') return <BirIslemPage onGeri={() => nav('/login')} />;
  if (v.uygulama === 'zeka') return <MindReaderGame kabuk={ZekaKabuk} />;
  return (
    <EkstraKabuk baslik={v.ad}>
      {v.uygulama === 'cekilis' && <AnonimCekilis />}
      {v.uygulama === 'kelime' && <AnonimKelime erisim={erisim} kelimeSayisi={v.kelime_sayisi} />}
    </EkstraKabuk>
  );
}
