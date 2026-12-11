/**
 * BirIslemPage — TRT "Bir Kelime Bir İşlem"in işlem bölümü.
 * Tamamen istemci tarafı, offline çalışır. Backend yok, skor yok.
 * Kurallar: 5× (1-9) + 1× {25,50,75,100}; hedef 101-999 (çözülebilir olduğu
 * doğrulanmış). Süre sabit 60 sn, zaman damgasından hesaplanır.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ArrowLeft, Calculator, Undo2, RefreshCw, Play, Eye } from 'lucide-react';

const BIG_POOL = [25, 50, 75, 100];
const OPS = ['+', '−', '×', '÷'];
const SURE_SN = 60;

// ---------------- Rastgele + Üretim ----------------
function rand(lo, hi) {
  return Math.floor(Math.random() * (hi - lo + 1)) + lo;
}

function genNumbers() {
  const nums = [];
  for (let i = 0; i < 5; i++) nums.push(rand(1, 9));
  nums.push(BIG_POOL[rand(0, 3)]);
  // Karıştır
  for (let i = nums.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [nums[i], nums[j]] = [nums[j], nums[i]];
  }
  return nums;
}

// ---------------- Çözücü (DFS) ----------------
function solve(nums, target) {
  if (nums.includes(target)) return [];
  const n = nums.length;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const a = nums[i], b = nums[j];
      const candidates = [];
      if (i < j) {
        candidates.push({ op: '+', r: a + b });
        if (a !== 1 && b !== 1) candidates.push({ op: '×', r: a * b });
      }
      if (a > b) candidates.push({ op: '−', r: a - b });
      if (b !== 0 && b !== 1 && a !== b && a % b === 0) {
        candidates.push({ op: '÷', r: a / b });
      }
      for (const { op, r } of candidates) {
        if (r === 0) continue;
        if (r === target) return [{ a, op, b, r }];
        const rest = nums.filter((_, k) => k !== i && k !== j);
        rest.push(r);
        const sub = solve(rest, target);
        if (sub) return [{ a, op, b, r }, ...sub];
      }
    }
  }
  return null;
}

/** Çözülebilir bir soru üretene kadar dene; UI'ı boğmasın diye await setTimeout(0). */
function nextTick() { return new Promise(res => setTimeout(res, 0)); }
async function genSolvableQuestion() {
  for (let tries = 0; tries < 400; tries++) {
    const nums = genNumbers();
    const target = rand(101, 999);
    const sol = solve(nums, target);
    if (sol && sol.length > 0) return { nums, target, solution: sol };
    if (tries % 20 === 0) await nextTick();
  }
  // Pratikte buraya ulaşılmaz; yine de güvenli fallback
  return genSolvableQuestion();
}

// ---------------- Bileşen ----------------
// onGeri: "Geri" düğmesinin davranışı (anonim linkte giriş ekranına döner); varsayılan tarayıcı geçmişi
export default function BirIslemPage({ onGeri }) {
  const nav = useNavigate();
  const [phase, setPhase] = useState('hazir');  // hazir | hazırlaniyor | oynaniyor | kazandi | sure_doldu
  const [question, setQuestion] = useState(null); // { nums, target, solution }
  const [boxes, setBoxes] = useState([]);       // [{id, value, used}]
  const [steps, setSteps] = useState([]);       // [{aId, aVal, op, bId, bVal, rId, rVal}]
  const [selA, setSelA] = useState(null);       // box id
  const [selOp, setSelOp] = useState(null);
  const [startedAt, setStartedAt] = useState(null);
  const [now, setNow] = useState(Date.now());
  const [toast, setToast] = useState(null);     // kısa uyarı
  const [showSol, setShowSol] = useState(false);
  const toastTimerRef = useRef(null);
  const confettiRef = useRef(null);

  // Tick her 200 ms (sadece gösterim; süre damgadan hesaplanıyor)
  useEffect(() => {
    if (phase !== 'oynaniyor') return;
    const i = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(i);
  }, [phase]);

  // Oyun devam ederken sekmeye geri dönünce anlık güncelle (kilit süresi kontrolü)
  useEffect(() => {
    const onVis = () => { if (phase === 'oynaniyor') setNow(Date.now()); };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [phase]);

  const kalanSn = phase === 'oynaniyor' && startedAt
    ? Math.max(0, SURE_SN - Math.floor((now - startedAt) / 1000))
    : (phase === 'kazandi' && startedAt ? Math.max(0, SURE_SN - Math.floor((now - startedAt) / 1000)) : SURE_SN);

  // Süre doldu → faz değişir
  useEffect(() => {
    if (phase === 'oynaniyor' && kalanSn === 0) {
      setPhase('sure_doldu');
    }
  }, [phase, kalanSn]);

  const flashToast = useCallback((msg) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 2000);
  }, []);

  const startWith = useCallback((q) => {
    setQuestion(q);
    setBoxes(q.nums.map((v, i) => ({ id: `s${i}`, value: v, used: false })));
    setSteps([]); setSelA(null); setSelOp(null); setShowSol(false);
    setStartedAt(Date.now()); setNow(Date.now());
    setPhase('oynaniyor');
  }, []);

  const yeniSoru = useCallback(async () => {
    setPhase('hazırlaniyor'); setQuestion(null); setBoxes([]); setSteps([]); setShowSol(false);
    await nextTick();
    const q = await genSolvableQuestion();
    startWith(q);
  }, [startWith]);

  const ayniSayilarla = useCallback(() => {
    if (!question) return;
    startWith(question);
  }, [question, startWith]);

  const oynBaslama = () => { yeniSoru(); };

  // Kutu seçimi
  const onBox = (b) => {
    if (phase !== 'oynaniyor' || b.used) return;
    // İlk seçim
    if (selA === null) { setSelA(b.id); return; }
    // Aynı kutuya tekrar dokunma → seçimi kaldır
    if (selA === b.id) { setSelA(null); setSelOp(null); return; }
    // İşlem henüz seçilmediyse ikinci kutu reddedilir (seçimi değiştir)
    if (selOp === null) { setSelA(b.id); return; }
    // İkinci kutu → işlemi gerçekleştir
    const a = boxes.find(x => x.id === selA);
    const bb = b;
    if (!a) { setSelA(null); setSelOp(null); return; }
    doOperation(a, selOp, bb);
  };

  const doOperation = (a, op, b) => {
    let r = null;
    if (op === '+') r = a.value + b.value;
    else if (op === '×') r = a.value * b.value;
    else if (op === '−') {
      if (a.value <= b.value) { flashToast('Sonuç sıfır veya eksi olamaz'); setSelA(null); setSelOp(null); return; }
      r = a.value - b.value;
    } else if (op === '÷') {
      if (b.value === 0 || a.value % b.value !== 0) { flashToast('Tam bölünmüyor'); setSelA(null); setSelOp(null); return; }
      r = a.value / b.value;
      if (r === 0) { flashToast('Sonuç sıfır veya eksi olamaz'); setSelA(null); setSelOp(null); return; }
    }
    if (r == null) return;
    const newId = `r${steps.length + 1}`;
    setBoxes(bs => {
      const next = bs.map(x => (x.id === a.id || x.id === b.id) ? { ...x, used: true } : x);
      next.push({ id: newId, value: r, used: false });
      return next;
    });
    setSteps(st => [...st, { aId: a.id, aVal: a.value, op, bId: b.id, bVal: b.value, rId: newId, rVal: r }]);
    setSelA(null); setSelOp(null);
    if (r === question.target) {
      setPhase('kazandi');
      triggerConfetti();
    }
  };

  const geriAl = () => {
    if (phase !== 'oynaniyor' || steps.length === 0) return;
    const last = steps[steps.length - 1];
    setSteps(st => st.slice(0, -1));
    setBoxes(bs => bs
      .filter(x => x.id !== last.rId)
      .map(x => (x.id === last.aId || x.id === last.bId) ? { ...x, used: false } : x)
    );
    setSelA(null); setSelOp(null);
  };

  const bastanBasla = () => {
    if (phase !== 'oynaniyor' || !question) return;
    setBoxes(question.nums.map((v, i) => ({ id: `s${i}`, value: v, used: false })));
    setSteps([]); setSelA(null); setSelOp(null);
    // Süre AYNI kalır (sıfırlanmaz)
  };

  // En yakın sonuç
  const enYakin = useMemo(() => {
    if (!question || steps.length === 0) return null;
    const all = boxes.map(b => b.value);
    const stepRs = steps.map(s => s.rVal);
    const pool = Array.from(new Set([...all, ...stepRs]));
    let best = null, bd = Infinity;
    for (const v of pool) {
      const d = Math.abs(v - question.target);
      if (d < bd) { bd = d; best = v; }
    }
    return best;
  }, [boxes, steps, question]);

  const triggerConfetti = () => {
    const root = confettiRef.current;
    if (!root) return;
    root.innerHTML = '';
    for (let i = 0; i < 60; i++) {
      const el = document.createElement('div');
      el.className = 'bir-islem-confetti';
      el.style.left = Math.random() * 100 + '%';
      el.style.background = ['#f59e0b', '#ec4899', '#8b5cf6', '#06b6d4', '#10b981'][Math.floor(Math.random() * 5)];
      el.style.animationDelay = (Math.random() * 0.4) + 's';
      el.style.animationDuration = (1.8 + Math.random() * 1.2) + 's';
      root.appendChild(el);
    }
    setTimeout(() => { if (root) root.innerHTML = ''; }, 3200);
  };

  const sureDoldu = phase === 'sure_doldu';
  const kazandi = phase === 'kazandi';
  const sonraSonuc = kazandi && startedAt ? Math.min(SURE_SN, Math.floor((now - startedAt) / 1000)) : null;
  const sonHakla = kalanSn <= 10 && phase === 'oynaniyor';
  const kilitli = kazandi || sureDoldu || phase !== 'oynaniyor';

  return (
    <div className="min-h-screen bg-gradient-to-br from-amber-50 via-orange-50 to-rose-50">
      {/* Konfeti katmanı */}
      <div ref={confettiRef} className="pointer-events-none fixed inset-0 overflow-hidden z-50" />
      <style>{`
        @keyframes confetti-fall {
          0% { transform: translateY(-20vh) rotate(0deg); opacity: 1; }
          100% { transform: translateY(110vh) rotate(720deg); opacity: 0; }
        }
        .bir-islem-confetti {
          position: absolute; top: 0; width: 10px; height: 14px; border-radius: 2px;
          animation-name: confetti-fall; animation-timing-function: ease-in;
        }
        @keyframes pulse-red {
          0%,100% { background-color: rgb(220 38 38); }
          50% { background-color: rgb(239 68 68); }
        }
        .timer-danger { animation: pulse-red 0.7s infinite; }
      `}</style>

      <header className="bg-white/80 backdrop-blur border-b sticky top-0 z-20">
        <div className="max-w-3xl mx-auto px-3 py-2 flex items-center gap-2">
          <Button variant="ghost" size="sm" onClick={onGeri || (() => nav(-1))} data-testid="bi-back">
            <ArrowLeft className="h-4 w-4 mr-1" />Geri
          </Button>
          <h1 className="font-bold text-base flex items-center gap-2">
            <Calculator className="h-5 w-5 text-amber-600" />Bir İşlem
          </h1>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-3 py-4 pb-24">
        {phase === 'hazir' && (
          <Card className="p-5 text-center space-y-4" data-testid="bi-hazir-ekrani">
            <div className="text-5xl">🧮</div>
            <h2 className="text-xl font-bold">Bir İşlem</h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Ekrandaki sayıları dört işlemle <b>birer kez</b> kullanarak <b>60 saniyede</b> hedef sayıya ulaşmaya çalış. Bütün sayıları kullanmak zorunda değilsin. Bölme yalnızca <b>tam bölünüyorsa</b> yapılabilir.
            </p>
            <Button size="lg" className="w-full h-14 text-lg" onClick={oynBaslama} data-testid="bi-basla">
              <Play className="h-5 w-5 mr-2" />Başla
            </Button>
          </Card>
        )}

        {phase === 'hazırlaniyor' && (
          <Card className="p-8 text-center" data-testid="bi-hazirlaniyor">
            <div className="animate-spin inline-block h-8 w-8 border-4 border-amber-500 border-t-transparent rounded-full mb-3" />
            <p className="text-sm text-slate-600">Soru hazırlanıyor…</p>
          </Card>
        )}

        {(phase === 'oynaniyor' || kazandi || sureDoldu) && question && (
          <div className="space-y-3">
            {/* Hedef */}
            <Card className="p-4 text-center bg-gradient-to-br from-amber-500 to-orange-500 text-white">
              <div className="text-xs uppercase tracking-wider opacity-90">Hedef</div>
              <div className="text-5xl font-bold" data-testid="bi-hedef">{question.target}</div>
            </Card>

            {/* Süre */}
            <div className={`rounded-lg px-4 py-2 flex items-center gap-3 text-white ${sonHakla ? 'timer-danger' : 'bg-slate-700'}`} data-testid="bi-sure">
              <div className="font-mono text-2xl font-bold tabular-nums w-14">{kalanSn}</div>
              <div className="flex-1 h-2 bg-white/30 rounded overflow-hidden">
                <div className="h-full bg-white transition-all" style={{ width: `${(kalanSn / SURE_SN) * 100}%` }} />
              </div>
              <div className="text-xs opacity-80">sn</div>
            </div>

            {/* Sayı kutuları */}
            <div className="grid grid-cols-3 gap-2" data-testid="bi-kutular">
              {boxes.map(b => {
                const selected = selA === b.id;
                return (
                  <button
                    key={b.id}
                    disabled={b.used || kilitli}
                    onClick={() => onBox(b)}
                    data-testid={`bi-kutu-${b.value}`}
                    className={`h-16 rounded-lg font-bold text-2xl border-2 transition-all tabular-nums
                      ${b.used ? 'bg-slate-100 text-slate-300 border-slate-200 line-through' :
                        selected ? 'bg-amber-500 text-white border-amber-600 scale-105 shadow-lg' :
                        'bg-white text-slate-800 border-slate-300 hover:border-amber-400 active:scale-95'}
                      ${kilitli && !b.used ? 'opacity-70' : ''}`}
                  >
                    {b.value}
                  </button>
                );
              })}
            </div>

            {/* İşlem düğmeleri */}
            <div className="grid grid-cols-4 gap-2" data-testid="bi-oplar">
              {OPS.map(op => (
                <button
                  key={op}
                  disabled={selA === null || kilitli}
                  onClick={() => setSelOp(op)}
                  data-testid={`bi-op-${op}`}
                  className={`h-14 rounded-lg font-bold text-2xl border-2 transition
                    ${selOp === op ? 'bg-orange-600 text-white border-orange-700 scale-105 shadow' :
                      'bg-white text-slate-800 border-slate-300 active:scale-95 disabled:opacity-40'}`}
                >
                  {op}
                </button>
              ))}
            </div>

            {/* Toast uyarısı */}
            {toast && (
              <div className="fixed bottom-24 left-1/2 -translate-x-1/2 z-40 bg-slate-900 text-white px-4 py-2 rounded-lg shadow-lg text-sm" data-testid="bi-uyari">
                {toast}
              </div>
            )}

            {/* Adımlar — tahta */}
            {steps.length > 0 && (
              <Card className="p-3 bg-slate-900 text-emerald-300 font-mono text-sm space-y-0.5" data-testid="bi-adimlar">
                {steps.map((s, i) => (
                  <div key={i}>{s.aVal} {s.op} {s.bVal} = <b className="text-amber-300">{s.rVal}</b></div>
                ))}
              </Card>
            )}

            {/* Alt düğmeler */}
            <div className="grid grid-cols-2 gap-2">
              <Button variant="outline" size="lg" className="h-12" disabled={kilitli || steps.length === 0} onClick={geriAl} data-testid="bi-geri-al">
                <Undo2 className="h-4 w-4 mr-1" />Geri al
              </Button>
              <Button variant="outline" size="lg" className="h-12" disabled={kilitli || steps.length === 0} onClick={bastanBasla} data-testid="bi-bastan-basla">
                <RefreshCw className="h-4 w-4 mr-1" />Baştan başla
              </Button>
            </div>

            {/* Bitiş */}
            {kazandi && (
              <Card className="p-5 text-center bg-emerald-500 text-white space-y-2" data-testid="bi-kazandi">
                <div className="text-3xl">🎉</div>
                <div className="font-bold text-lg">Tebrikler! {question.target}'e ulaştın</div>
                <div className="text-sm opacity-90">{sonraSonuc} saniyede bitirdin</div>
                <div className="grid grid-cols-2 gap-2 pt-2">
                  <Button variant="secondary" onClick={ayniSayilarla} data-testid="bi-ayni">Aynı sayılarla yeniden dene</Button>
                  <Button variant="secondary" onClick={yeniSoru} data-testid="bi-yeni">Yeni soru</Button>
                </div>
              </Card>
            )}

            {sureDoldu && (
              <Card className="p-5 text-center bg-red-500 text-white space-y-2" data-testid="bi-sure-doldu">
                <div className="text-3xl">⏱️</div>
                <div className="font-bold text-lg">Süre doldu! Hedefe ulaşamadın, yeniden dene.</div>
                {enYakin != null && <div className="text-sm opacity-90">En yakın sonucun: <b>{enYakin}</b></div>}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2">
                  <Button variant="secondary" onClick={ayniSayilarla} data-testid="bi-ayni-dolu">Aynı sayılarla yeniden dene</Button>
                  <Button variant="secondary" onClick={yeniSoru} data-testid="bi-yeni-dolu">Yeni soru</Button>
                  <Button variant="secondary" onClick={() => setShowSol(true)} data-testid="bi-cozum-goster">
                    <Eye className="h-4 w-4 mr-1" />Çözümü göster
                  </Button>
                </div>
                {showSol && question.solution && (
                  <Card className="p-3 bg-slate-900 text-emerald-300 font-mono text-sm space-y-0.5 text-left mt-3" data-testid="bi-cozum">
                    {question.solution.map((s, i) => (
                      <div key={i}>{s.a} {s.op} {s.b} = <b className="text-amber-300">{s.r}</b></div>
                    ))}
                  </Card>
                )}
              </Card>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
