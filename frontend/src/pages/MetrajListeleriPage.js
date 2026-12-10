/**
 * Metraj Listeleri (/metraj) — proje > blok tipi > sistem filtreleri; her listede kalem, düzeltilmiş ve
 * "ölçülemez" kalem sayıları ile durum rozeti. Liste çevrimdışıyken önbellekten açılır.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import Layout from '@/components/Layout';
import OnbellekRozeti from '@/components/OnbellekRozeti';
import OnlineOnlyButton from '@/components/OnlineOnlyButton';
import BosDurum from '@/components/mobil/BosDurum';
import { Badge } from '@/components/ui/badge';
import { cachedGet } from '@/services/offlineReadApi';
import api from '@/utils/api';
import { aktifKullanici, izinVar } from '@/utils/izinler';
import { toast } from 'sonner';
import { AlertTriangle, Calculator, ChevronRight, Loader2, Pencil, Plus, Sigma, Truck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import Pencere from '@/components/metraj/Pencere';
import ListeFormu from '@/components/metraj/ListeFormu';
import { DURUM, SISTEMLER, tarih } from '@/components/metraj/metrajOrtak';

const SECIM = 'h-12 md:h-10 w-full rounded-md border border-input bg-background px-2 text-base md:text-sm';

export default function MetrajListeleriPage() {
  const nav = useNavigate();
  const [ara, setAra] = useSearchParams();
  const [listeler, setListeler] = useState([]);
  const [projeler, setProjeler] = useState([]);
  const [oneri, setOneri] = useState(null);
  const [yukleniyor, setYukleniyor] = useState(true);
  const [yeniAcik, setYeniAcik] = useState(false);
  const [kaydediliyor, setKaydediliyor] = useState(false);

  const filtre = {
    proje: ara.get('proje') || '', blok: ara.get('blok') || '', sistem: ara.get('sistem') || '', durum: ara.get('durum') || '',
  };
  const filtreYaz = (k, v) => {
    const yeni = new URLSearchParams(ara);
    if (v) yeni.set(k, v); else yeni.delete(k);
    if (k === 'proje') yeni.delete('blok');
    setAra(yeni, { replace: true });
  };

  const yukle = useCallback(async () => {
    setYukleniyor(true);
    try {
      // Tüm listeler tek okumada; filtreler istemcide (çevrimdışı önbellek her filtrede çalışsın)
      const [l, p, o] = await Promise.all([
        cachedGet('/api/metraj/listeler'), cachedGet('/api/projeler'), cachedGet('/api/metraj/oneriler', { tekil: true }).catch(() => ({ data: null })),
      ]);
      setListeler(Array.isArray(l.data) ? l.data : []);
      setProjeler(Array.isArray(p.data) ? p.data : []);
      setOneri(o.data && !Array.isArray(o.data) ? o.data : null);
    } catch (e) {
      toast.error(e?.response?.data?.detail || 'Metraj listeleri yüklenemedi');
    } finally { setYukleniyor(false); }
  }, []);
  useEffect(() => { yukle(); }, [yukle]);

  const kullanici = aktifKullanici();
  const eklemeYetkisi = oneri ? oneri.ekleme_yetkisi : izinVar(kullanici, 'metraj_create');

  const projeListeleri = useMemo(() => listeler.filter((l) => (
    !filtre.proje || (filtre.proje === '__projesiz__' ? !l.proje_id : l.proje_id === filtre.proje))), [listeler, filtre.proje]);
  const blokTipleri = useMemo(() => [...new Set(projeListeleri.map((l) => l.blok_tipi).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, 'tr')), [projeListeleri]);
  const gorunen = projeListeleri.filter((l) => (!filtre.blok || l.blok_tipi === filtre.blok)
    && (!filtre.sistem || l.sistem === filtre.sistem) && (!filtre.durum || l.durum === filtre.durum));
  const projesizVar = listeler.some((l) => !l.proje_id);

  const olustur = async (veri) => {
    setKaydediliyor(true);
    try {
      const r = await api.post('/metraj/listeler', veri);
      toast.success('Metraj listesi oluşturuldu');
      setYeniAcik(false);
      nav(`/metraj/${r.data.id}`);
    } catch (e) {
      toast.error(e?.response?.data?.detail || 'Liste oluşturulamadı');
    } finally { setKaydediliyor(false); }
  };

  return (
    <Layout>
      <div className="space-y-4" data-testid="metraj-listeleri">
        <div className="flex flex-wrap items-center gap-2">
          <Calculator className="h-6 w-6 text-emerald-600" aria-hidden="true" />
          <h1 className="text-xl font-bold text-gray-900 md:text-2xl">Metraj Listeleri</h1>
          <OnbellekRozeti />
          <Button variant="outline" className="ml-auto min-h-dokunma md:min-h-0" data-testid="metraj-ozet-dugmesi"
            onClick={() => nav(`/metraj/ozet?${new URLSearchParams({
              ...(filtre.proje && filtre.proje !== '__projesiz__' ? { proje: filtre.proje } : {}),
              ...(filtre.sistem ? { sistem: filtre.sistem } : {}),
            })}`)}>
            <Sigma className="mr-1 h-4 w-4" />Proje özeti
          </Button>
          <Button variant="outline" className="min-h-dokunma md:min-h-0" data-testid="metraj-saha-dugmesi"
            onClick={() => nav(`/metraj/saha${filtre.proje && filtre.proje !== '__projesiz__' ? `?proje=${filtre.proje}` : ''}`)}>
            <Truck className="mr-1 h-4 w-4" />Saha takibi
          </Button>
          {eklemeYetkisi && (
            <OnlineOnlyButton onClick={() => setYeniAcik(true)} className="min-h-dokunma md:min-h-0"
              reason="Liste oluşturmak için internet gerekli (kalem ekleme ve düzeltme çevrimdışı da çalışır)"
              data-testid="metraj-yeni-liste">
              <Plus className="mr-1 h-4 w-4" />Yeni liste
            </OnlineOnlyButton>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2 md:grid-cols-4" data-testid="metraj-filtreler">
          <label className="col-span-2 md:col-span-1">
            <span className="sr-only">Proje</span>
            <select className={SECIM} value={filtre.proje} onChange={(e) => filtreYaz('proje', e.target.value)} data-testid="filtre-proje">
              <option value="">Tüm projeler</option>
              {projeler.map((p) => <option key={p.id} value={p.id}>{p.proje_adi}</option>)}
              {projesizVar && <option value="__projesiz__">Projesiz (eski cetveller)</option>}
            </select>
          </label>
          <label>
            <span className="sr-only">Blok tipi</span>
            <select className={SECIM} value={filtre.blok} onChange={(e) => filtreYaz('blok', e.target.value)} data-testid="filtre-blok">
              <option value="">Tüm bloklar</option>
              {blokTipleri.map((b) => <option key={b} value={b}>{b} Blok</option>)}
            </select>
          </label>
          <label>
            <span className="sr-only">Sistem</span>
            <select className={SECIM} value={filtre.sistem} onChange={(e) => filtreYaz('sistem', e.target.value)} data-testid="filtre-sistem">
              <option value="">Tüm sistemler</option>
              {SISTEMLER.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>
          <label className="col-span-2 md:col-span-1">
            <span className="sr-only">Durum</span>
            <select className={SECIM} value={filtre.durum} onChange={(e) => filtreYaz('durum', e.target.value)} data-testid="filtre-durum">
              <option value="">Tüm durumlar</option>
              {Object.entries(DURUM).map(([k, v]) => <option key={k} value={k}>{v.etiket}</option>)}
            </select>
          </label>
        </div>

        {yukleniyor ? (
          <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-gray-400" /></div>
        ) : gorunen.length === 0 ? (
          <BosDurum metin={listeler.length ? 'Bu filtrelere uyan metraj listesi yok.' : 'Henüz metraj listesi yok.'} simge={Calculator} />
        ) : (
          <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {gorunen.map((l) => (
              <li key={l.id}>
                <button type="button" onClick={() => nav(`/metraj/${l.id}`)}
                  className="w-full rounded-xl border bg-white p-4 text-left shadow-sm transition hover:border-emerald-300 hover:shadow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                  data-testid={`metraj-liste-${l.id}`}>
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-kart-baslik font-semibold text-gray-900">{l.baslik}</div>
                      <div className="truncate text-ikincil text-gray-500">
                        {l.proje_adi || 'Projesiz'}{l.blok_tipi ? ` · ${l.blok_tipi} Blok${l.blok_adedi > 1 ? ` ×${l.blok_adedi}` : ''}` : ''} · {l.sistem}
                      </div>
                    </div>
                    <ChevronRight className="mt-1 h-5 w-5 shrink-0 text-gray-300" aria-hidden="true" />
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-1.5">
                    <Badge variant="outline" className={DURUM[l.durum]?.renk} data-testid="liste-durum">{DURUM[l.durum]?.etiket || l.durum}</Badge>
                    {l.revizyon > 0 && <Badge variant="outline" className="border-slate-200 text-slate-600">Rev.{l.revizyon}</Badge>}
                    <span className="ml-auto text-ikincil text-gray-400">{tarih(l.guncelleme_tarihi)}</span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-govde" data-testid="liste-sayaclar">
                    <span><b>{l.kalem_sayisi}</b> kalem</span>
                    <span className={l.duzeltilmis_sayisi ? 'text-amber-700' : 'text-gray-500'}>
                      <Pencil className="mr-0.5 inline h-3.5 w-3.5" aria-hidden="true" /><b>{l.duzeltilmis_sayisi}</b> düzeltilmiş
                    </span>
                    <span className={l.olculemez_sayisi ? 'font-medium text-orange-700' : 'text-gray-500'}>
                      <AlertTriangle className="mr-0.5 inline h-3.5 w-3.5" aria-hidden="true" /><b>{l.olculemez_sayisi}</b> ölçülemez
                    </span>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <Pencere acik={yeniAcik} kapat={() => setYeniAcik(false)} baslik="Yeni metraj listesi"
        aciklama="Proje, blok tipi ve sistem başına bir liste." testId="metraj-yeni-pencere">
        <ListeFormu projeler={projeler} blokTipleri={oneri?.blok_tipleri || []} kaydediliyor={kaydediliyor}
          ilk={{ proje_id: filtre.proje && filtre.proje !== '__projesiz__' ? filtre.proje : '', sistem: filtre.sistem || 'Isıtma', blok_tipi: filtre.blok }}
          onKaydet={olustur} onIptal={() => setYeniAcik(false)} />
      </Pencere>
    </Layout>
  );
}
