/**
 * CakismaCozucu — çevrimdışı düzenleme çakışması ekranı (O4).
 *
 * Senkronizasyon (ya da çevrimiçi kayıt) sırasında sunucu 409 dönerse işlem "Çakışma" olarak
 * bekletilir ve bu pencere kendiliğinden açılır: iki sürüm alan alan yan yana gösterilir,
 * kullanıcı "Benimkini kullan" ya da "Sunucudakini kullan" der. Seçim yapılana kadar o kaydın
 * işlemleri kuyrukta bekler; diğer kayıtlar gönderilmeye devam eder.
 * "Sonra karar ver" pencereyi kapatır; çakışma Bekleyen İşlemler ekranında durur.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import { AlertTriangle } from 'lucide-react';
import { getPendingOps, cakismayiCoz } from '@/services/offlineDB';
import { triggerSync } from '@/services/syncEngine';

export const KAYIT_TURU = {
  mek_ncr: 'Uygunsuzluk (NCR)',
  mek_imalat_kayit: 'İmalat ilerlemesi',
  mek_test_kayit: 'Test kaydı',
  raporlar: 'Rapor',
  rapor_medya: 'Rapor fotoğraf/belgeleri',
  metraj_satirlar: 'Metraj cetveli',
  metraj: 'Metraj cetveli',
  metraj_kalemler: 'Metraj kalemleri',
  metraj_duzeltme: 'Metraj kalemi düzeltmesi',
  metraj_geri_al: 'Metraj düzeltmesini geri alma',
};

const ALAN_ADI = {
  baslik: 'Başlık', aciklama: 'Açıklama', durum: 'Durum', onem: 'Önem', konum: 'Konum',
  termin_tarihi: 'Termin', sorumlu_firma: 'Sorumlu firma', sorumlu_kisi: 'Sorumlu kişi',
  kapanis_aciklamasi: 'Kapanış açıklaması', tespit_fotograflari: 'Tespit fotoğrafları',
  kapanis_fotograflari: 'Kapanış fotoğrafları', dayanak: 'Dayanak', yuzde: 'Yüzde',
  ekip_veya_taseron: 'Ekip / taşeron', not: 'Not', not_alan: 'Not', fotograflar: 'Fotoğraflar',
  tarih: 'Tarih', satirlar: 'Satırlar', ekipman_adi: 'Ekipman', kategori: 'Kategori',
  uygunluk: 'Uygunluk', periyot: 'Periyot', gecerlilik_tarihi: 'Geçerlilik', firma: 'Firma',
  proje_adi: 'Proje', lokasyon: 'Lokasyon', marka_model: 'Marka/model', seri_no: 'Seri no',
  duzeltilmis_miktar: 'Düzeltilmiş miktar', cap: 'Çap', malzeme: 'Malzeme', bolum: 'Bölüm', birim: 'Birim',
  fire_orani: 'Fire %', guven: 'Güven', islem: 'İşlem',
};

// Karşılaştırmada gösterilmeyen teknik alanlar
const GIZLI = new Set([
  'id', '_id', 'created_at', 'updated_at', 'created_by', 'updated_by', 'firma_adi', 'gecmis',
  'is_deleted', 'deleted_at', 'deleted_by', '_synced', '_localStatus', '_deleted', 'proje_id',
  'blok_id', 'is_kalemi_id', 'sablon_id', 'genel_toplam', 'genel_agirlik', 'rapor_no',
  'uygunsuzluk_no', 'kaynak', 'qr_token', 'sebep', 'kalem_id', 'liste_id',
]);

const DURUM_ADI = {
  Acik: 'Açık', Duzeltiliyor: 'Düzeltiliyor', KontrolBekliyor: 'Kontrol bekliyor', Kapandi: 'Kapandı',
  Dusuk: 'Düşük', Orta: 'Orta', Yuksek: 'Yüksek', IsGuvenligi: 'İş güvenliği',
  Baslanmadi: 'Başlanmadı', Devam: 'Devam ediyor', Tamamlandi: 'Tamamlandı',
  KontrolEdildi: 'Kontrol edildi', Uygunsuz: 'Uygunsuz',
};

function goster(alan, deger) {
  if (deger === undefined || deger === null || deger === '') return '—';
  if (Array.isArray(deger)) {
    if (alan === 'satirlar') {
      const toplam = deger.reduce((t, s) => t + (Number(s?.toplam ?? s?.miktar) || 0), 0);
      return `${deger.length} satır${toplam ? ` · toplam ${toplam.toLocaleString('tr-TR')}` : ''}`;
    }
    if (/foto/.test(alan)) return `${deger.length} fotoğraf`;
    return deger.map((x) => (typeof x === 'object' ? (x?.ad || x?.adi || JSON.stringify(x)) : String(x))).join(', ');
  }
  if (typeof deger === 'object') {
    return Object.entries(deger)
      .filter(([, v]) => v !== null && v !== undefined && v !== '')
      .map(([k, v]) => `${ALAN_ADI[k] || k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`)
      .join(' · ') || '—';
  }
  if (typeof deger === 'boolean') return deger ? 'Evet' : 'Hayır';
  return DURUM_ADI[deger] || String(deger);
}

// Boş değerler eşit sayılır: "", [], yalnızca tür bilgisi taşıyan boş nesne (ör. formun varsayılan dayanak'ı)
const bosMu = (v) => {
  if (v === null || v === undefined || v === '') return true;
  if (Array.isArray(v)) return v.length === 0;
  if (typeof v === 'object') return Object.entries(v).every(([k, x]) => k === 'tip' || bosMu(x));
  return false;
};
const esit = (a, b) => (bosMu(a) && bosMu(b)) || JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** İki sürüm arasında farklı olan alanlar: [{ alan, etiket, benim, sunucu }] */
export function farkliAlanlar(benim = {}, sunucu = {}) {
  const alanlar = new Set([...Object.keys(benim || {}), ...Object.keys(sunucu || {})]);
  const sonuc = [];
  for (const alan of alanlar) {
    if (GIZLI.has(alan) || alan.startsWith('_')) continue;
    if (!(alan in (benim || {}))) continue; // yalnızca benim düzenlediğim alanlar
    if (esit(benim[alan], sunucu?.[alan])) continue;
    sonuc.push({ alan, etiket: ALAN_ADI[alan] || alan, benim: goster(alan, benim[alan]), sunucu: goster(alan, sunucu?.[alan]) });
  }
  return sonuc;
}

export function CakismaFarklari({ op }) {
  const farklar = farkliAlanlar(op?.data, op?.server_doc);
  if (!op?.server_doc) {
    return <p className="text-govde text-slate-600">Sunucudaki sürüm alınamadı. Yine de seçim yapabilirsiniz.</p>;
  }
  if (farklar.length === 0) {
    return <p className="text-govde text-slate-600">Düzenlediğiniz alanlar sunucudakiyle aynı; hangisini seçerseniz seçin veri kaybolmaz.</p>;
  }
  return (
    <div data-testid="cakisma-farklar">
      {/* Masaüstü: üç sütunlu tablo */}
      <table className="hidden w-full text-sm md:table">
        <thead>
          <tr className="text-left text-slate-600">
            <th className="w-1/5 p-2 font-medium">Alan</th>
            <th className="p-2 font-medium bg-amber-50">Benim sürümüm (bu cihaz)</th>
            <th className="p-2 font-medium bg-sky-50">Sunucudaki sürüm</th>
          </tr>
        </thead>
        <tbody>
          {farklar.map((f) => (
            <tr key={f.alan} className="border-t align-top">
              <td className="p-2 font-medium">{f.etiket}</td>
              <td className="p-2 bg-amber-50/60 break-words whitespace-pre-wrap">{f.benim}</td>
              <td className="p-2 bg-sky-50/60 break-words whitespace-pre-wrap">{f.sunucu}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {/* Mobil: alan başına iki satır */}
      <ul className="space-y-2 md:hidden">
        {farklar.map((f) => (
          <li key={f.alan} className="rounded-lg border p-2 text-govde">
            <div className="font-semibold">{f.etiket}</div>
            <div className="mt-1 rounded bg-amber-50 px-2 py-1"><span className="text-slate-600">Benim: </span><span className="break-words whitespace-pre-wrap">{f.benim}</span></div>
            <div className="mt-1 rounded bg-sky-50 px-2 py-1"><span className="text-slate-600">Sunucu: </span><span className="break-words whitespace-pre-wrap">{f.sunucu}</span></div>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function CakismaCozucu() {
  const nav = useNavigate();
  const [cakismalar, setCakismalar] = useState([]);
  const [acik, setAcik] = useState(false);
  const [mesgul, setMesgul] = useState(false);

  const yukle = useCallback(async (ac) => {
    try {
      const liste = (await getPendingOps()).filter((o) => o.status === 'conflict')
        .sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
      setCakismalar(liste);
      if (ac && liste.length) setAcik(true);
      if (!liste.length) setAcik(false);
    } catch { /* giriş yok vb. */ }
  }, []);

  useEffect(() => {
    yukle(true);
    const olay = () => yukle(true);
    window.addEventListener('ekipmaniz:cakisma', olay);
    return () => window.removeEventListener('ekipmaniz:cakisma', olay);
  }, [yukle]);

  const op = cakismalar[0];
  const coz = async (secim) => {
    if (!op) return;
    setMesgul(true);
    try {
      await cakismayiCoz(op.op_id, secim);
      if (secim === 'benim') {
        toast.success('Sizin sürümünüz gönderiliyor');
        triggerSync();
      } else {
        toast.success('Sunucudaki sürüm kullanıldı; yerel değişiklik silindi');
      }
      window.dispatchEvent(new CustomEvent('ekipmaniz:cakisma-cozuldu', { detail: { entity: op.entity, id: op.data?.id, secim } }));
      await yukle(false);
    } finally { setMesgul(false); }
  };

  if (!op) return null;
  const baslik = op.server_doc?.baslik || op.data?.baslik || op.server_doc?.uygunsuzluk_no
    || op.data?.rapor_no || op.server_doc?.rapor_no || op.data?.ekipman_adi
    || [op.server_doc?.malzeme, op.server_doc?.cap].filter(Boolean).join(' ') || '';

  return (
    <Dialog open={acik} onOpenChange={(v) => { if (!v && !mesgul) setAcik(false); }}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto" data-testid="cakisma-cozucu">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 text-purple-700" aria-hidden="true" />
            Çakışma: {KAYIT_TURU[op.entity] || op.entity}
            {cakismalar.length > 1 && <span className="text-sm font-normal text-slate-500">(1/{cakismalar.length})</span>}
          </DialogTitle>
          <DialogDescription>
            {baslik ? <b className="text-slate-800">{baslik}</b> : null}
            {baslik ? ' — ' : ''}
            siz çevrimdışıyken bu kayıt başka bir yerde değiştirildi. Hangi sürümün geçerli olacağını seçin.
            Seçim yapılana kadar bu kaydın değişiklikleri cihazda bekler.
          </DialogDescription>
        </DialogHeader>
        <CakismaFarklari op={op} />
        {op.data?.sebep && (
          <p className="text-govde text-slate-600" data-testid="cakisma-sebep">
            Düzeltme sebebiniz: <span className="text-slate-800">{op.data.sebep}</span>
          </p>
        )}
        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="ghost" disabled={mesgul} onClick={() => { setAcik(false); nav('/bekleyen-islemler'); }} data-testid="cakisma-sonra">
            Sonra karar ver
          </Button>
          <Button variant="outline" disabled={mesgul} onClick={() => coz('sunucu')} data-testid="cakisma-sunucu">
            Sunucudakini kullan
          </Button>
          <Button disabled={mesgul} onClick={() => coz('benim')} data-testid="cakisma-benim">
            Benimkini kullan
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
