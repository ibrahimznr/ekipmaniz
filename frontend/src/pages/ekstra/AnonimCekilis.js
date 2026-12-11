/**
 * Anonim çekiliş — tamamen ziyaretçinin tarayıcısında çalışır; katılımcılar sunucuya gönderilmez,
 * yalnızca bu cihazda (localStorage) tutulur. Kura `crypto.getRandomValues` ile karıştırılır (Fisher–Yates).
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Copy, Printer, RotateCcw, Shuffle, Trophy, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { toast } from 'sonner';
import CekilisSunumu from '@/components/CekilisSunumu';

const ANAHTAR = 'ekipmaniz_anonim_cekilis';
const GIRDI = 'h-12 text-base md:h-10 md:text-sm';

function rastgele(n) {
  const a = new Uint32Array(1);
  window.crypto.getRandomValues(a);
  return a[0] % n;
}

function karistir(dizi) {
  const d = [...dizi];
  for (let i = d.length - 1; i > 0; i -= 1) {
    const j = rastgele(i + 1);
    [d[i], d[j]] = [d[j], d[i]];
  }
  return d;
}

const ilk = () => {
  try { return JSON.parse(localStorage.getItem(ANAHTAR)) || null; } catch { return null; }
};

export default function AnonimCekilis() {
  const kayitli = ilk();
  const [ad, setAd] = useState(kayitli?.ad || '');
  const [asil, setAsil] = useState(String(kayitli?.asil ?? 1));
  const [yedek, setYedek] = useState(String(kayitli?.yedek ?? 0));
  const [metin, setMetin] = useState(kayitli?.metin || '');
  const [sonuc, setSonuc] = useState(kayitli?.sonuc || null);
  const [bekleyen, setBekleyen] = useState(null);   // kum saati + slayt sürerken çekilen sonuç

  useEffect(() => {
    localStorage.setItem(ANAHTAR, JSON.stringify({ ad, asil, yedek, metin, sonuc }));
  }, [ad, asil, yedek, metin, sonuc]);

  const katilimcilar = useMemo(() => {
    const goruldu = new Set();
    return metin.split(/\r?\n/).map((s) => s.replace(/\t/g, ' ').replace(/\s+/g, ' ').trim()).filter((s) => {
      if (!s || goruldu.has(s.toLocaleLowerCase('tr'))) return false;
      goruldu.add(s.toLocaleLowerCase('tr'));
      return true;
    });
  }, [metin]);
  const tekrarSayisi = metin.split(/\r?\n/).filter((s) => s.trim()).length - katilimcilar.length;
  const nAsil = Math.max(0, parseInt(asil, 10) || 0);
  const nYedek = Math.max(0, parseInt(yedek, 10) || 0);

  const cek = () => {
    if (nAsil < 1) { toast.error('Asil kazanan sayısı en az 1 olmalı'); return; }
    if (katilimcilar.length < nAsil + nYedek) {
      toast.error(`Yetersiz katılımcı: gerekli ${nAsil + nYedek}, mevcut ${katilimcilar.length}`);
      return;
    }
    const k = karistir(katilimcilar);
    setSonuc(null);
    setBekleyen({ asil: k.slice(0, nAsil), yedek: k.slice(nAsil, nAsil + nYedek), tarih: new Date().toISOString(),
      katilimci: katilimcilar.length });
  };

  const metinSonuc = () => [
    `${ad || 'Çekiliş'} — ${new Date(sonuc.tarih).toLocaleString('tr-TR')} (${sonuc.katilimci} katılımcı)`,
    'Asil kazananlar:', ...sonuc.asil.map((x, i) => `${i + 1}. ${x}`),
    ...(sonuc.yedek.length ? ['Yedekler:', ...sonuc.yedek.map((x, i) => `${i + 1}. ${x}`)] : []),
  ].join('\n');

  const kopyala = async () => {
    try { await navigator.clipboard.writeText(metinSonuc()); toast.success('Sonuç kopyalandı'); } catch { toast.error('Kopyalanamadı'); }
  };

  return (
    <div className="space-y-4" data-testid="anonim-cekilis">
      <div className="rounded-xl border bg-white p-4 shadow-sm">
        <h2 className="flex items-center gap-2 text-lg font-bold text-gray-900"><Trophy className="h-5 w-5 text-purple-600" />Kendi çekilişini yap</h2>
        <p className="mt-1 text-sm text-gray-600">Katılımcı listesi yalnızca bu cihazda kalır; hiçbir yere gönderilmez.</p>
        <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
          <label className="col-span-2 block"><span className="text-sm text-gray-600">Çekiliş adı</span>
            <Input value={ad} onChange={(e) => setAd(e.target.value)} maxLength={200} className={GIRDI} placeholder="Ör. Yılbaşı çekilişi" /></label>
          <label className="block"><span className="text-sm text-gray-600">Asil kazanan</span>
            <Input inputMode="numeric" value={asil} onChange={(e) => setAsil(e.target.value.replace(/\D/g, ''))} className={GIRDI} data-testid="cekilis-asil" /></label>
          <label className="block"><span className="text-sm text-gray-600">Yedek</span>
            <Input inputMode="numeric" value={yedek} onChange={(e) => setYedek(e.target.value.replace(/\D/g, ''))} className={GIRDI} data-testid="cekilis-yedek" /></label>
        </div>
        <label className="mt-3 block"><span className="text-sm text-gray-600">Katılımcılar (her satıra bir kişi; Excel'den sütunu kopyalayıp yapıştırabilirsiniz)</span>
          <textarea value={metin} onChange={(e) => setMetin(e.target.value)} rows={8} data-testid="cekilis-katilimcilar"
            className="mt-1 w-full rounded-md border border-input bg-background p-3 text-base md:text-sm" placeholder={'Ayşe Yılmaz\nMehmet Demir\n…'} />
        </label>
        <p className="text-sm text-gray-600">{katilimcilar.length} katılımcı{tekrarSayisi > 0 ? ` · ${tekrarSayisi} tekrar eden satır sayılmadı` : ''}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button onClick={cek} className="h-12 flex-1 bg-purple-600 hover:bg-purple-700 md:h-10 md:flex-none" data-testid="cekilis-cek">
            <Shuffle className="mr-2 h-4 w-4" />{sonuc ? 'Yeniden çek' : 'Çekilişi yap'}
          </Button>
          <Button variant="outline" className="h-12 md:h-10" onClick={() => { if (window.confirm('Liste ve sonuç bu cihazdan silinsin mi?')) { setMetin(''); setSonuc(null); setAd(''); } }}>
            <Trash2 className="mr-2 h-4 w-4" />Temizle
          </Button>
        </div>
      </div>

      {bekleyen && (
        <CekilisSunumu baslik={ad || 'Çekiliş'}
          sonuc={{ asil: bekleyen.asil.map((x) => ({ ad: x })), yedek: bekleyen.yedek.map((x) => ({ ad: x })) }}
          onBitti={() => { setSonuc(bekleyen); setBekleyen(null); }} />
      )}
      {sonuc && (
        <div className="rounded-xl border border-purple-200 bg-purple-50 p-4 shadow-sm print:border-0 print:bg-white" data-testid="cekilis-sonuc">
          <h3 className="font-bold text-purple-900">{ad || 'Çekiliş'} sonucu</h3>
          <p className="text-sm text-purple-800">{new Date(sonuc.tarih).toLocaleString('tr-TR')} · {sonuc.katilimci} katılımcı</p>
          <p className="mt-3 text-sm font-semibold text-gray-700">Asil kazananlar</p>
          <ol className="mt-1 space-y-1">
            {sonuc.asil.map((x, i) => <li key={x} className="rounded-md bg-white px-3 py-2 font-semibold text-gray-900">{i + 1}. {x}</li>)}
          </ol>
          {sonuc.yedek.length > 0 && (
            <>
              <p className="mt-3 text-sm font-semibold text-gray-700">Yedekler</p>
              <ol className="mt-1 space-y-1">
                {sonuc.yedek.map((x, i) => <li key={x} className="rounded-md bg-white/70 px-3 py-2 text-gray-800">{i + 1}. {x}</li>)}
              </ol>
            </>
          )}
          <div className="mt-3 flex flex-wrap gap-2 print:hidden">
            <Button variant="outline" className="h-12 md:h-10" onClick={kopyala}><Copy className="mr-2 h-4 w-4" />Kopyala</Button>
            <Button variant="outline" className="h-12 md:h-10" onClick={() => window.print()}><Printer className="mr-2 h-4 w-4" />Yazdır</Button>
            <Button variant="ghost" className="h-12 md:h-10" onClick={() => setSonuc(null)}><RotateCcw className="mr-2 h-4 w-4" />Sonucu kapat</Button>
          </div>
        </div>
      )}
    </div>
  );
}
