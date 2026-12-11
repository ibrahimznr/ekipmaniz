/**
 * Giriş ekranında, admin'in açık bıraktığı ekstra uygulamaların kartları (giriş yapmadan kullanılır).
 * Açık uygulama yoksa hiçbir şey çizmez.
 */
import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { BookOpen, Brain, Calculator, ChevronRight, Trophy } from 'lucide-react';

const SIMGE = { cekilis: Trophy, kelime: BookOpen, zeka: Brain, bir_islem: Calculator };

export default function GirisEkstralari() {
  const [liste, setListe] = useState([]);
  useEffect(() => {
    axios.get(`${process.env.REACT_APP_BACKEND_URL}/api/ekstralar/public/giris-ekrani`)
      .then((r) => setListe(r.data?.uygulamalar || [])).catch(() => setListe([]));
  }, []);
  if (!liste.length) return null;
  return (
    <section className="mx-auto w-full max-w-7xl px-4 pb-6 sm:px-6 lg:px-8" data-testid="giris-ekstralari">
      <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-500">Giriş yapmadan deneyin</h2>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {liste.map((u) => {
          const S = SIMGE[u.kod] || Trophy;
          return (
            <Link key={u.kod} to={`/ekstra/${u.kod}`} data-testid={`giris-ekstra-${u.kod}`}
              className="flex min-h-[56px] items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm transition hover:border-purple-300 hover:shadow">
              <S className="h-6 w-6 shrink-0 text-purple-600" />
              <span className="flex-1 font-medium text-slate-800">{u.ad}</span>
              <ChevronRight className="h-4 w-4 text-slate-400" />
            </Link>
          );
        })}
      </div>
    </section>
  );
}
