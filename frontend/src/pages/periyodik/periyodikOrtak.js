/**
 * Periyodik Kontrol Raporu Oluştur — ortak sabitler ve aşama şeridi.
 */
import React, { useEffect, useRef } from 'react';
import {
  ClipboardList, ClipboardCheck, Send, BadgeCheck, PenLine, Mail, ChevronRight,
} from 'lucide-react';
import api from '@/utils/api';

export const BASLIK = 'Periyodik Kontrol Raporu Oluştur';

export const ASAMALAR = [
  { no: 1, kod: 'is_emri', baslik: 'İş emrinin oluşturulması', simge: ClipboardList,
    metin: 'Proje, tarih, muayene hizmetleri (ekipman) ve muayene personeli seçilerek iş emri oluşturulur.' },
  { no: 2, kod: 'muayene', baslik: 'Muayene girişi', simge: ClipboardCheck,
    metin: 'Muayene personeli iş emrini kabul eder ve muayeneleri ekipman formuyla girer.' },
  { no: 3, kod: 'onaya', baslik: 'Muayenelerin onaya gönderilmesi', simge: Send,
    metin: 'Personel hazırladığı muayeneleri seçip onaya gönderir.' },
  { no: 4, kod: 'onay', baslik: 'Muayene onayı', simge: BadgeCheck,
    metin: 'Onay yetkilisi gönderilen muayeneleri inceler; onaylar ya da gerekçeyle iade eder.' },
  { no: 5, kod: 'imza', baslik: 'E-imza işlemi', simge: PenLine, yakinda: true,
    metin: 'E-imza entegrasyonu yakında. Şimdilik onaylanan muayene doğrudan gönderime hazırdır.' },
  { no: 6, kod: 'gonderim', baslik: 'Raporların gönderimi', simge: Mail,
    metin: 'Onaylı raporlar müşteriye e-posta ya da giriş gerektirmeyen bir linkle tek tuşla gönderilir.' },
];

export const IS_EMRI_DURUM = {
  Atandi: { ad: 'Kabul bekliyor', renk: 'bg-amber-100 text-amber-800 border-amber-200' },
  Kabul: { ad: 'Muayenede', renk: 'bg-blue-100 text-blue-800 border-blue-200' },
  Reddedildi: { ad: 'Reddedildi', renk: 'bg-red-100 text-red-800 border-red-200' },
};

export const MUAYENE_DURUM = {
  Taslak: { ad: 'Taslak', renk: 'bg-gray-100 text-gray-700 border-gray-200' },
  Iade: { ad: 'İade edildi', renk: 'bg-red-100 text-red-800 border-red-200' },
  OnayBekliyor: { ad: 'Onay bekliyor', renk: 'bg-amber-100 text-amber-800 border-amber-200' },
  Onaylandi: { ad: 'Onaylandı', renk: 'bg-green-100 text-green-800 border-green-200' },
};

export function DurumRozeti({ durum, tablo }) {
  const d = tablo[durum] || { ad: durum, renk: 'bg-gray-100 text-gray-700 border-gray-200' };
  return (
    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap ${d.renk}`}>
      {d.ad}
    </span>
  );
}

/** İş emrinin bulunduğu aşama (1–6) — şeritte vurgulanır. */
export const aktifAsama = (ie) => {
  if (!ie) return null;
  const s = ie.ozet || ie.muayene_sayilari || {};
  if (ie.durum === 'Atandi' || ie.durum === 'Reddedildi') return 2;
  if ((s.Onaylandi || 0) > 0 && !(s.Taslak || s.Iade || s.OnayBekliyor)) return 6;
  if ((s.OnayBekliyor || 0) > 0) return 4;
  if ((s.Taslak || 0) + (s.Iade || 0) > 0) return 3;
  return 2;
};

/**
 * 6 aşama şeridi. Mobilde yatay kaydırmalı kartlar, masaüstünde tek satır.
 * onSec(asama) verilirse kartlar tıklanabilir; aktif verilirse o aşama vurgulanır.
 */
export function AsamaSeridi({ onSec, aktif, kucuk = false }) {
  const kap = useRef(null);
  // Mobilde yatay şeritte etkin aşamayı görünür yap (sayfayı kaydırmadan)
  useEffect(() => {
    const ol = kap.current;
    const li = ol?.querySelector('[aria-current="step"]')?.parentElement;
    if (ol && li && ol.scrollWidth > ol.clientWidth) ol.scrollTo({ left: li.offsetLeft - 16, behavior: 'smooth' });
  }, [aktif]);
  return (
    <ol
      ref={kap}
      className="-mx-4 flex snap-x snap-mandatory gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:grid md:grid-cols-6 md:overflow-visible md:px-0"
      aria-label="Periyodik kontrol aşamaları"
      data-testid="pk-asama-seridi"
    >
      {ASAMALAR.map((a) => {
        const Simge = a.simge;
        const vurgulu = aktif === a.no;
        const gecti = aktif && a.no < aktif && !a.yakinda;
        const Kap = onSec ? 'button' : 'div';
        return (
          <li key={a.kod} className="relative w-[78%] shrink-0 snap-start sm:w-[45%] md:w-auto">
            <Kap
              type={onSec ? 'button' : undefined}
              onClick={onSec ? () => onSec(a) : undefined}
              className={`flex h-full w-full flex-col items-start gap-1.5 rounded-xl border p-3 text-left transition ${
                vurgulu ? 'border-blue-500 bg-blue-50 ring-1 ring-blue-500'
                  : gecti ? 'border-green-200 bg-green-50/60'
                    : 'border-gray-200 bg-white'
              } ${onSec ? 'hover:border-blue-400 hover:shadow-sm active:scale-[0.99]' : ''}`}
              data-testid={`pk-asama-${a.no}`}
              aria-current={vurgulu ? 'step' : undefined}
            >
              <span className="flex w-full items-center gap-2">
                <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                  vurgulu ? 'bg-blue-600 text-white' : gecti ? 'bg-green-600 text-white' : 'bg-gray-100 text-gray-700'}`}>
                  {a.no}
                </span>
                <Simge className={`h-4 w-4 ${vurgulu ? 'text-blue-600' : 'text-gray-400'}`} aria-hidden="true" />
                {a.yakinda && (
                  <span className="ml-auto rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">Yakında</span>
                )}
              </span>
              <span className="text-sm font-semibold leading-tight text-gray-900">{a.baslik}</span>
              {!kucuk && <span className="text-xs leading-snug text-gray-600">{a.metin}</span>}
            </Kap>
            {a.no < 6 && (
              <ChevronRight className="absolute -right-2.5 top-1/2 z-10 hidden h-4 w-4 -translate-y-1/2 text-gray-300 md:block" aria-hidden="true" />
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** Raporu PDF olarak yeni sekmede açar (mevcut toplu PDF ucu, tek rapor). */
export async function raporPdfAc(raporId) {
  const sekme = window.open('', '_blank');
  try {
    const { data } = await api.post('/raporlar/bulk-pdf', { rapor_ids: [raporId] }, { responseType: 'blob' });
    const url = URL.createObjectURL(new Blob([data], { type: 'application/pdf' }));
    if (sekme) sekme.location.href = url; else window.open(url, '_blank');
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (e) {
    if (sekme) sekme.close();
    throw e;
  }
}
