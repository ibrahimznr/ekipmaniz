/**
 * ExcelIceAktar — indirilen metraj Excel'inde "Düzeltilmiş" sütununa yazılan değerleri geri yükler.
 * 1) Dosya seçilir → sunucu farkları çıkarır (hiçbir şey kaydedilmez)
 * 2) Önizleme: her satır eski → yeni; her satıra sebep (ya da toplu sebep) zorunlu
 * 3) Onay → her satır normal düzeltme akışıyla (geçmiş + revizyon) kaydedilir
 * Proje miktarı sütunundaki değişiklikler sunucuda yok sayılır ve burada uyarı olarak gösterilir.
 * Çevrimiçi çalışır (dosya sunucuda okunur).
 */
import React, { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import FormEylemCubugu from '@/components/mobil/FormEylemCubugu';
import api from '@/utils/api';
import { toast } from 'sonner';
import { AlertTriangle, FileSpreadsheet, Loader2, Upload } from 'lucide-react';
import Pencere from './Pencere';
import { SEBEP_EN_AZ, hataMetni, sayi } from './metrajOrtak';

const yeterli = (s) => (s || '').trim().length >= SEBEP_EN_AZ;

export default function ExcelIceAktar({ acik, kapat, onBitti }) {
  const dosyaRef = useRef(null);
  const [onizleme, setOnizleme] = useState(null);
  const [sebepler, setSebepler] = useState({});
  const [toplu, setToplu] = useState('');
  const [mesgul, setMesgul] = useState(false);
  const [denendi, setDenendi] = useState(false);
  const [sonuc, setSonuc] = useState(null);

  const sifirla = () => {
    setOnizleme(null); setSebepler({}); setToplu(''); setDenendi(false); setSonuc(null);
    if (dosyaRef.current) dosyaRef.current.value = '';
  };
  const kapatVeSifirla = () => { sifirla(); kapat(); };

  const dosyaSec = async (e) => {
    const dosya = e.target.files?.[0];
    if (!dosya) return;
    setMesgul(true);
    try {
      const fd = new FormData();
      fd.append('dosya', dosya);
      const r = await api.post('/metraj/excel-ice-aktar/onizle', fd);
      setOnizleme(r.data);
      setSebepler({});
      setDenendi(false);
    } catch (err) {
      toast.error(hataMetni(err, 'Dosya okunamadı'));
      if (dosyaRef.current) dosyaRef.current.value = '';
    } finally { setMesgul(false); }
  };

  const satirlar = onizleme?.degisiklikler || [];
  const eksikler = satirlar.filter((d) => !yeterli(sebepler[d.kalem_id]) && !yeterli(toplu));

  const kaydet = async (e) => {
    e.preventDefault();
    setDenendi(true);
    if (eksikler.length) return;
    setMesgul(true);
    try {
      const r = await api.post('/metraj/excel-ice-aktar/uygula', {
        toplu_sebep: toplu.trim(),
        satirlar: satirlar.map((d) => ({
          kalem_id: d.kalem_id, yeni: d.yeni, sebep: (sebepler[d.kalem_id] || '').trim(),
          guncelleme_tarihi: d.guncelleme_tarihi,
        })),
      });
      setSonuc(r.data);
      if (r.data.uygulanan) toast.success(`${r.data.uygulanan} düzeltme kaydedildi`);
      if (!r.data.cakisma.length && !r.data.atlanan.length) { onBitti?.(); kapatVeSifirla(); return; }
      onBitti?.();
    } catch (err) {
      toast.error(hataMetni(err, 'Düzeltmeler kaydedilemedi'));
    } finally { setMesgul(false); }
  };

  return (
    <Pencere acik={acik} kapat={kapatVeSifirla} baslik="Excel'den düzeltme yükle" genis testId="excel-ice-aktar"
      aciklama="Ekipmanİz'den indirdiğiniz metraj Excel'inde Düzeltilmiş sütununa yazdığınız değerler önce önizlenir; her değişiklik sebebiyle kaydedilir.">
      {!onizleme ? (
        <div className="space-y-3">
          <label className="flex min-h-[120px] cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-gray-300 p-4 text-center text-govde text-gray-600 hover:border-emerald-400">
            {mesgul ? <Loader2 className="h-6 w-6 animate-spin" /> : <FileSpreadsheet className="h-7 w-7 text-emerald-600" />}
            <span>{mesgul ? 'Dosya okunuyor…' : '.xlsx dosyası seçin'}</span>
            <input ref={dosyaRef} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              className="sr-only" onChange={dosyaSec} disabled={mesgul} data-testid="excel-dosya" />
          </label>
          <p className="text-ikincil text-gray-500">
            Yalnızca “Düzeltilmiş” sütunu okunur. Hücreyi boşaltmak düzeltmeyi kaldırır (proje miktarı geçerli olur).
            “Proje” sütunu değiştirilemez.
          </p>
        </div>
      ) : (
        <form onSubmit={kaydet} className="space-y-3" noValidate>
          {onizleme.uyarilar.length > 0 && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-ikincil text-amber-900" role="status" data-testid="excel-uyarilar">
              <p className="mb-1 flex items-center gap-1 font-semibold"><AlertTriangle className="h-4 w-4" />Uyarılar</p>
              <ul className="list-disc space-y-0.5 pl-5">{onizleme.uyarilar.map((u) => <li key={u}>{u}</li>)}</ul>
            </div>
          )}
          {onizleme.hatalar.length > 0 && (
            <div className="rounded-lg border border-red-300 bg-red-50 p-3 text-ikincil text-red-800" role="alert">
              <p className="mb-1 font-semibold">Okunamayan satırlar (atlanacak)</p>
              <ul className="list-disc space-y-0.5 pl-5">{onizleme.hatalar.map((u) => <li key={u}>{u}</li>)}</ul>
            </div>
          )}
          {satirlar.length === 0 ? (
            <p className="rounded-lg bg-gray-50 p-4 text-center text-govde text-gray-600">
              Dosyada kaydedilecek düzeltme farkı yok ({onizleme.satir_sayisi} satır okundu).
            </p>
          ) : (
            <>
              <div>
                <Label htmlFor="ei-toplu">Toplu sebep <span className="text-gray-500">(sebebi boş satırlar için)</span></Label>
                <Input id="ei-toplu" value={toplu} onChange={(e) => setToplu(e.target.value)} maxLength={500}
                  placeholder="Ör. Saha ölçüm kontrolü 21.11" className="h-12 md:h-10" data-testid="ei-toplu" />
              </div>
              <p className="text-ikincil text-gray-600">{satirlar.length} değişiklik · {onizleme.satir_sayisi} satır okundu</p>
              <ul className="space-y-2" data-testid="ei-satirlar">
                {satirlar.map((d) => {
                  const eksik = denendi && !yeterli(sebepler[d.kalem_id]) && !yeterli(toplu);
                  return (
                    <li key={d.kalem_id} className="rounded-lg border p-3">
                      <div className="flex flex-wrap items-baseline gap-x-2">
                        <span className="font-medium text-gray-900">{d.malzeme} {d.cap}</span>
                        <span className="text-ikincil text-gray-500">{d.blok ? `${d.blok} Blok · ` : ''}{d.bolum || '—'} · {d.sayfa} satır {d.satir}</span>
                      </div>
                      <p className="mt-1 text-govde tabular-nums">
                        <span className="text-gray-500">Proje {sayi(d.proje_miktari)} · </span>
                        <span className={d.eski === null ? 'text-gray-400' : 'text-gray-500 line-through'}>
                          {d.eski === null ? 'düzeltme yok' : sayi(d.eski)}
                        </span>
                        {' → '}
                        <b className="text-amber-700">{d.yeni === null ? 'düzeltme kaldırılır' : sayi(d.yeni)}</b> {d.birim}
                        {d.liste_durum === 'onaylı' && <span className="ml-2 text-ikincil text-blue-700">(onaylı liste → kontrole döner)</span>}
                      </p>
                      <Input value={sebepler[d.kalem_id] || ''} maxLength={500}
                        onChange={(e) => setSebepler((x) => ({ ...x, [d.kalem_id]: e.target.value }))}
                        placeholder={toplu.trim() ? `Toplu sebep: ${toplu.trim()}` : 'Sebep (en az 5 karakter)'}
                        aria-label={`${d.malzeme} ${d.cap} sebep`} aria-invalid={eksik}
                        className={`mt-2 h-12 md:h-10 ${eksik ? 'border-red-500' : ''}`} />
                      {eksik && <p className="mt-1 text-ikincil text-red-600">Sebep zorunlu (en az {SEBEP_EN_AZ} karakter)</p>}
                    </li>
                  );
                })}
              </ul>
            </>
          )}
          {denendi && eksikler.length > 0 && (
            <p className="text-govde text-red-600" role="alert" data-testid="ei-sebep-hatasi">
              {eksikler.length} satırda sebep eksik. Her satıra sebep yazın ya da toplu sebep girin.
            </p>
          )}
          {sonuc && (sonuc.cakisma.length > 0 || sonuc.atlanan.length > 0) && (
            <div className="rounded-lg border border-purple-300 bg-purple-50 p-3 text-ikincil text-purple-900" role="status">
              {sonuc.uygulanan} kaydedildi. {sonuc.cakisma.length} satır önizlemeden sonra başka biri tarafından değiştirildiği için
              kaydedilmedi{sonuc.atlanan.length ? `, ${sonuc.atlanan.length} satır atlandı` : ''}. Dosyayı yeniden indirip tekrar deneyin.
            </div>
          )}
          <FormEylemCubugu>
            <Button type="button" variant="outline" onClick={sifirla} className="min-h-dokunma md:min-h-0">
              <Upload className="mr-1 h-4 w-4" />Başka dosya
            </Button>
            {satirlar.length > 0 && !sonuc && (
              <Button type="submit" disabled={mesgul} className="min-h-dokunma md:min-h-0" data-testid="ei-kaydet">
                {mesgul && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{satirlar.length} düzeltmeyi kaydet
              </Button>
            )}
          </FormEylemCubugu>
        </form>
      )}
    </Pencere>
  );
}
