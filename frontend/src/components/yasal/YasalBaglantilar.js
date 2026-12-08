import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '@/utils/api';
import { metinYolu } from '@/components/yasal/yasalYardim';

/** Giriş/kayıt ekranlarının altındaki yayındaki yasal metin bağlantıları. */
export default function YasalBaglantilar({ className = '' }) {
  const [metinler, setMetinler] = useState([]);
  useEffect(() => {
    api.get('/yasal/public/metinler').then((r) => setMetinler(r.data || [])).catch(() => {});
  }, []);
  return (
    <nav aria-label="Yasal metinler" className={`flex flex-wrap justify-center gap-x-3 gap-y-1 text-xs text-slate-500 ${className}`} data-testid="yasal-baglantilar">
      {metinler.map((m) => (
        <Link key={m.id} to={metinYolu(m.public_yol)} className="hover:text-slate-700 hover:underline">{m.ad}</Link>
      ))}
      <Link to="/kvkk-basvuru" className="hover:text-slate-700 hover:underline">KVKK Başvurusu</Link>
    </nav>
  );
}
