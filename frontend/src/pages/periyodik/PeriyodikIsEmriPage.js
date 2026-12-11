/**
 * Periyodik kontrol iş emri detayı (/periyodik/:id)
 *
 * Aşama şeridinde iş emrinin bulunduğu aşama vurgulanır. Role göre:
 *  - Atanmış personel: kabul / red; muayene gir (ekipman formu iş emrinden doldurulur) ya da mevcut ekipmanı bağla;
 *    taslak/iade muayeneleri seçip onaya gönder; iade edileni düzelt.
 *  - Onay yetkilisi: onayla / iade (kendi muayenesi hariç).
 *  - İş emri yetkilisi: gönderim (iptal edilebilir müşteri linki + e-posta), boş iş emrini silme.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import Layout from '@/components/Layout';
import RaporModal from '@/components/RaporModal';
import BosDurum from '@/components/mobil/BosDurum';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import api from '@/utils/api';
import { aktifKullanici, izinVar } from '@/utils/izinler';
import { hataMetni, tarih, tarihSaat } from '@/components/metraj/metrajOrtak';
import { toast } from 'sonner';
import {
  BadgeCheck, Check, ChevronLeft, ClipboardCheck, Copy, FileText, Link2, Link2Off, Loader2, Mail, Pencil, PenLine,
  Plus, RotateCcw, Send, Share2, Trash2, X,
} from 'lucide-react';
import {
  AsamaSeridi, DurumRozeti, IS_EMRI_DURUM, MUAYENE_DURUM, aktifAsama, raporPdfAc,
} from '@/pages/periyodik/periyodikOrtak';
import { IadeDialog } from '@/pages/periyodik/PeriyodikKontrolPage';

const GIRDI = 'h-12 text-base md:h-10 md:text-sm';
const pdfAc = (id) => raporPdfAc(id).catch((e) => toast.error(hataMetni(e, 'PDF açılamadı')));

function Bilgi({ etiket, children }) {
  return (
    <div className="min-w-0">
      <div className="text-xs text-gray-500">{etiket}</div>
      <div className="break-words text-sm font-medium text-gray-900">{children || '—'}</div>
    </div>
  );
}

function RedDialog({ acik, onKapat, onGonder }) {
  const [sebep, setSebep] = useState('');
  useEffect(() => { if (acik) setSebep(''); }, [acik]);
  return (
    <Dialog open={acik} onOpenChange={(v) => !v && onKapat()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Görevi reddet</DialogTitle>
          <DialogDescription>İş emrini oluşturan kişi gerekçeyi görecek.</DialogDescription>
        </DialogHeader>
        <Textarea rows={3} value={sebep} maxLength={1000} placeholder="Gerekçe (en az 5 karakter)" onChange={(e) => setSebep(e.target.value)} />
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onKapat}>Vazgeç</Button>
          <Button variant="destructive" disabled={sebep.trim().length < 5} onClick={() => onGonder(sebep)}>Reddet</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EkipmanBagla({ ie, acik, onKapat, onBagla }) {
  const [liste, setListe] = useState(null);
  const [ara, setAra] = useState('');
  useEffect(() => {
    if (!acik) return;
    setListe(null); setAra('');
    api.get('/raporlar', { params: { proje_id: ie.proje_id, limit: 500 } })
      .then(({ data }) => setListe(data.filter((r) => !r.periyodik_is_emri_id)))
      .catch((e) => { setListe([]); toast.error(hataMetni(e, 'Ekipmanlar alınamadı')); });
  }, [acik, ie.proje_id]);
  const gorunen = useMemo(() => {
    const q = ara.trim().toLocaleLowerCase('tr');
    return (liste || []).filter((r) => !q || [r.rapor_no, r.ekipman_adi, r.seri_no, r.alt_kategori]
      .some((v) => (v || '').toLocaleLowerCase('tr').includes(q))).slice(0, 100);
  }, [liste, ara]);
  return (
    <Dialog open={acik} onOpenChange={(v) => !v && onKapat()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Mevcut ekipmanı bağla</DialogTitle>
          <DialogDescription>{ie.proje_adi} projesindeki, başka iş emrine bağlı olmayan ekipman kayıtları.</DialogDescription>
        </DialogHeader>
        <Input className={GIRDI} placeholder="Rapor no, ekipman, seri no ara" value={ara} onChange={(e) => setAra(e.target.value)} />
        {liste === null ? <Loader2 className="mx-auto my-6 h-6 w-6 animate-spin text-gray-400" /> : gorunen.length === 0 ? (
          <BosDurum metin="Bağlanabilecek ekipman yok." />
        ) : (
          <ul className="divide-y rounded-lg border">
            {gorunen.map((r) => (
              <li key={r.id} className="flex items-center gap-2 p-2.5">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{r.rapor_no} — {r.ekipman_adi}</div>
                  <div className="truncate text-xs text-gray-500">{[r.alt_kategori || r.kategori, r.seri_no].filter(Boolean).join(' · ')}</div>
                </div>
                <Button size="sm" variant="outline" className="h-10 md:h-9" onClick={() => onBagla(r.id)}>Bağla</Button>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Gonderim({ ie, yenile }) {
  const [eposta, setEposta] = useState(ie.musteri_eposta || '');
  const [isleniyor, setIsleniyor] = useState(null);
  const link = ie.paylasim ? `${window.location.origin}/pk/${ie.paylasim.token}` : null;
  const calistir = async (kod, fn) => {
    setIsleniyor(kod);
    try { await fn(); } catch (e) { toast.error(hataMetni(e, 'İşlem yapılamadı')); } finally { setIsleniyor(null); }
  };
  const kopyala = async () => {
    try { await navigator.clipboard.writeText(link); toast.success('Link kopyalandı'); } catch { toast.error('Kopyalanamadı'); }
  };
  const paylas = async () => {
    if (navigator.share) {
      try { await navigator.share({ title: `Periyodik kontrol raporları — ${ie.is_emri_no}`, url: link }); } catch { /* vazgeçildi */ }
    } else kopyala();
  };
  return (
    <section className="space-y-3 rounded-xl border bg-white p-4" data-testid="pk-gonderim">
      <h2 className="flex items-center gap-2 font-semibold"><Mail className="h-4 w-4 text-blue-600" /> 6) Raporların gönderimi</h2>
      <p className="text-sm text-gray-600">
        Müşteri, giriş yapmadan yalnız bu iş emrinin <b>onaylı</b> raporlarını görür ve PDF indirir. Link istediğiniz an iptal edilebilir.
      </p>
      {link ? (
        <div className="space-y-2">
          <div className="break-all rounded-md border bg-gray-50 p-2 font-mono text-xs" data-testid="pk-link">{link}</div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" className="h-10 md:h-9" onClick={kopyala}><Copy className="mr-1 h-4 w-4" /> Kopyala</Button>
            <Button size="sm" variant="outline" className="h-10 md:h-9" onClick={paylas}><Share2 className="mr-1 h-4 w-4" /> Paylaş</Button>
            <Button size="sm" variant="outline" className="h-10 border-red-200 text-red-700 md:h-9" disabled={isleniyor === 'iptal'}
              onClick={() => calistir('iptal', async () => { await api.delete(`/periyodik/is-emirleri/${ie.id}/paylasim`); toast.success('Link iptal edildi'); yenile(); })}>
              <Link2Off className="mr-1 h-4 w-4" /> Linki iptal et
            </Button>
          </div>
        </div>
      ) : (
        <Button className="h-11 md:h-10" disabled={isleniyor === 'link'} data-testid="pk-link-olustur"
          onClick={() => calistir('link', async () => { await api.post(`/periyodik/is-emirleri/${ie.id}/paylasim`); toast.success('Müşteri linki oluşturuldu'); yenile(); })}>
          {isleniyor === 'link' ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Link2 className="mr-1 h-4 w-4" />} Müşteri linki oluştur
        </Button>
      )}
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input type="email" className={GIRDI} placeholder="musteri@ornek.com" value={eposta} onChange={(e) => setEposta(e.target.value)} />
        <Button className="h-12 shrink-0 md:h-10" variant="secondary" disabled={!eposta || isleniyor === 'eposta'} data-testid="pk-eposta-gonder"
          onClick={() => calistir('eposta', async () => {
            const { data } = await api.post(`/periyodik/is-emirleri/${ie.id}/eposta`, { eposta });
            toast.success(`Rapor linki ${data.eposta} adresine gönderildi`); yenile();
          })}>
          {isleniyor === 'eposta' ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Send className="mr-1 h-4 w-4" />} E-postayla gönder
        </Button>
      </div>
      {ie.gonderimler?.length > 0 && (
        <ul className="space-y-0.5 text-xs text-gray-600">
          {ie.gonderimler.slice().reverse().map((g, i) => (
            <li key={i}>{tarihSaat(g.tarih)} · {g.eposta} · {g.rapor_sayisi} rapor · {g.gonderen}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default function PeriyodikIsEmriPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const kullanici = aktifKullanici();
  const [ie, setIe] = useState(null);
  const [hata, setHata] = useState(null);
  const [secili, setSecili] = useState([]);
  const [rapor, setRapor] = useState({ acik: false, kayit: null, baslangic: null });
  const [baglaAcik, setBaglaAcik] = useState(false);
  const [redAcik, setRedAcik] = useState(false);
  const [iade, setIade] = useState(null);
  const [isleniyor, setIsleniyor] = useState(null);

  const yukle = useCallback(() => {
    api.get(`/periyodik/is-emirleri/${id}`)
      .then(({ data }) => { setIe(data); setSecili((s) => s.filter((x) => data.muayeneler.some((m) => m.id === x && ['Taslak', 'Iade'].includes(m.durum)))); })
      .catch((e) => setHata(hataMetni(e, 'İş emri açılamadı')));
  }, [id]);
  useEffect(() => { yukle(); }, [yukle]);

  const calistir = async (kod, fn) => {
    setIsleniyor(kod);
    try { await fn(); yukle(); } catch (e) { toast.error(hataMetni(e, 'İşlem yapılamadı')); } finally { setIsleniyor(null); }
  };

  if (hata) {
    return <Layout><div className="mx-auto max-w-3xl p-4"><BosDurum metin={hata} /><Button className="mt-3" variant="outline" onClick={() => nav('/periyodik')}>Geri</Button></div></Layout>;
  }
  if (!ie) return <Layout><div className="py-16 text-center"><Loader2 className="mx-auto h-6 w-6 animate-spin text-gray-400" /></div></Layout>;

  const personelim = ie.personel_id === kullanici.id;
  const onaylayabilir = izinVar(kullanici, 'periyodik_onay_create');
  const yonetir = izinVar(kullanici, 'periyodik_create');
  const kabulde = ie.durum === 'Kabul';
  const gonderilebilir = ie.muayeneler.filter((m) => ['Taslak', 'Iade'].includes(m.durum));
  const muayeneGir = (h) => setRapor({ acik: true, kayit: null, baslangic: {
    kategori: h?.kategori || '', alt_kategori: h?.alt_kategori || '', ...(ie.sehir ? { sehir: ie.sehir } : {}),
    ...(ie.kontrol_standardi ? { kontrol_standardi: ie.kontrol_standardi } : {}),
    ...(ie.kontrol_metodu ? { kontrol_metodu: ie.kontrol_metodu } : {}),
  } });
  const bagla = async (raporId) => {
    await api.post(`/periyodik/is-emirleri/${ie.id}/muayeneler`, { rapor_id: raporId });
  };

  return (
    <Layout>
      <div className="mx-auto max-w-7xl space-y-4 p-4 md:p-6" data-testid="pk-is-emri-sayfa">
        <button type="button" onClick={() => nav('/periyodik')} className="flex items-center gap-1 text-sm text-blue-700 hover:underline">
          <ChevronLeft className="h-4 w-4" /> Periyodik Kontrol Raporu Oluştur
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-bold text-gray-900 md:text-2xl">{ie.is_emri_no}</h1>
          <DurumRozeti durum={ie.durum} tablo={IS_EMRI_DURUM} />
          {yonetir && ie.muayeneler.length === 0 && (
            <Button size="sm" variant="ghost" className="ml-auto text-red-700" disabled={isleniyor === 'sil'}
              onClick={() => { if (window.confirm('İş emri silinsin mi?')) calistir('sil', async () => { await api.delete(`/periyodik/is-emirleri/${ie.id}`); toast.success('İş emri silindi'); nav('/periyodik'); }); }}>
              <Trash2 className="mr-1 h-4 w-4" /> Sil
            </Button>
          )}
        </div>

        <AsamaSeridi aktif={aktifAsama(ie)} kucuk />

        <section className="grid grid-cols-2 gap-3 rounded-xl border bg-white p-4 md:grid-cols-4">
          <Bilgi etiket="Proje">{ie.proje_adi}</Bilgi>
          <Bilgi etiket="Müşteri">{[ie.musteri_adi, ie.musteri_eposta].filter(Boolean).join(' · ')}</Bilgi>
          <Bilgi etiket="Muayene tarihi">{tarih(ie.tarih)}</Bilgi>
          <Bilgi etiket="Muayene personeli">{ie.personel_adi}</Bilgi>
          <div className="col-span-2"><Bilgi etiket="İşyeri unvanı">{ie.isyeri_unvani}</Bilgi></div>
          <Bilgi etiket="SGK sicil numarası">{ie.sgk_sicil_no}</Bilgi>
          <Bilgi etiket="İSG Katip sözleşme ID">{ie.isg_katip_sozlesme_id}</Bilgi>
          <div className="col-span-2 md:col-span-4"><Bilgi etiket="İşyerinin adresi">{ie.isyeri_adresi}</Bilgi></div>
          <div className="col-span-2"><Bilgi etiket="Kontrol standardı / mevzuat">{ie.kontrol_standardi}</Bilgi></div>
          <div className="col-span-2"><Bilgi etiket="Kontrol metodu">{ie.kontrol_metodu}</Bilgi></div>
          <div className="col-span-2 md:col-span-4">
            <div className="text-xs text-gray-500">Muayene hizmetleri</div>
            <ul className="mt-1 flex flex-wrap gap-2">
              {ie.hizmetler.map((h, i) => (
                <li key={i} className="flex items-center gap-2 rounded-lg border bg-gray-50 px-2.5 py-1.5 text-sm">
                  <span><b>{h.adet}×</b> {h.alt_kategori || h.kategori}{h.alt_kategori && <span className="text-gray-500"> ({h.kategori})</span>}</span>
                  {personelim && kabulde && (
                    <Button size="sm" variant="ghost" className="h-8 px-2 text-blue-700" onClick={() => muayeneGir(h)} data-testid={`pk-muayene-gir-${i}`}>
                      <Plus className="h-4 w-4" /> Muayene gir
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </div>
          {ie.aciklama && <div className="col-span-2 md:col-span-4"><Bilgi etiket="Açıklama">{ie.aciklama}</Bilgi></div>}
          {ie.durum === 'Reddedildi' && <div className="col-span-2 rounded-md bg-red-50 p-2 text-sm text-red-800 md:col-span-4">Red gerekçesi: {ie.red_sebebi}</div>}
        </section>

        {personelim && ['Atandi', 'Reddedildi'].includes(ie.durum) && (
          <section className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 p-4">
            <p className="w-full text-sm text-amber-900 sm:w-auto sm:flex-1">Bu iş emri size atandı. Muayene girebilmek için görevi kabul edin.</p>
            <Button className="h-11 md:h-10" disabled={isleniyor === 'kabul'} data-testid="pk-kabul"
              onClick={() => calistir('kabul', async () => { await api.post(`/periyodik/is-emirleri/${ie.id}/kabul`); toast.success('Görev kabul edildi'); })}>
              <Check className="mr-1 h-4 w-4" /> Görevi kabul et
            </Button>
            {ie.durum === 'Atandi' && (
              <Button variant="outline" className="h-11 md:h-10" onClick={() => setRedAcik(true)}><X className="mr-1 h-4 w-4" /> Reddet</Button>
            )}
          </section>
        )}

        <section className="space-y-3 rounded-xl border bg-white p-4">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="flex items-center gap-2 font-semibold"><ClipboardCheck className="h-4 w-4 text-blue-600" /> Muayeneler</h2>
            <span className="text-sm text-gray-500">({ie.muayeneler.length})</span>
            {personelim && kabulde && (
              <div className="ml-auto flex flex-wrap gap-2">
                <Button size="sm" className="h-10 md:h-9" onClick={() => muayeneGir(ie.hizmetler[0])} data-testid="pk-muayene-ekle"><Plus className="mr-1 h-4 w-4" /> Muayene gir</Button>
                <Button size="sm" variant="outline" className="h-10 md:h-9" onClick={() => setBaglaAcik(true)}>Mevcut ekipmanı bağla</Button>
              </div>
            )}
          </div>

          {ie.muayeneler.length === 0 ? (
            <BosDurum metin={personelim && kabulde ? 'Henüz muayene girilmedi. "Muayene gir" ile başlayın.' : 'Henüz muayene girilmedi.'} />
          ) : (
            <ul className="divide-y rounded-lg border">
              {ie.muayeneler.map((m) => {
                const r = m.rapor || {};
                const secilebilir = personelim && ['Taslak', 'Iade'].includes(m.durum);
                const kendi = m.personel_id === kullanici.id || r.created_by === kullanici.id;
                return (
                  <li key={m.id} className="flex gap-3 p-3" data-testid={`pk-muayene-${m.id}`}>
                    {personelim && (
                      <input type="checkbox" className="mt-1 h-5 w-5 shrink-0" disabled={!secilebilir} aria-label={`${r.rapor_no} seç`}
                        checked={secili.includes(m.id)} onChange={(e) => setSecili((s) => (e.target.checked ? [...s, m.id] : s.filter((x) => x !== m.id)))} />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{r.rapor_no || '—'}</span>
                        <DurumRozeti durum={m.durum} tablo={MUAYENE_DURUM} />
                        {m.durum === 'Onaylandi' && (
                          <span className="inline-flex items-center gap-1 text-xs text-gray-500"><PenLine className="h-3 w-3" /> E-imza: yakında</span>
                        )}
                      </div>
                      <div className="truncate text-sm text-gray-800">{r.ekipman_adi || (r.is_deleted ? 'Silinmiş kayıt' : '')}</div>
                      <div className="text-xs text-gray-500">{[r.alt_kategori || r.kategori, r.seri_no && `Seri: ${r.seri_no}`, r.uygunluk].filter(Boolean).join(' · ')}</div>
                      {m.durum === 'Iade' && m.iade_sebebi && <div className="mt-1 rounded bg-red-50 px-2 py-1 text-xs text-red-800">İade gerekçesi: {m.iade_sebebi}</div>}
                      {m.durum === 'Onaylandi' && <div className="mt-0.5 text-xs text-green-700">Onaylayan: {m.onaylayan_adi} · {tarihSaat(m.onay_tarihi)}</div>}
                      <div className="mt-2 flex flex-wrap gap-2">
                        <Button size="sm" variant="outline" className="h-9" onClick={() => pdfAc(m.rapor_id)}><FileText className="mr-1 h-4 w-4" /> PDF</Button>
                        {secilebilir && (
                          <>
                            <Button size="sm" variant="outline" className="h-9" onClick={async () => {
                              try { const { data } = await api.get(`/raporlar/${m.rapor_id}`); setRapor({ acik: true, kayit: data, baslangic: null }); } catch (e) { toast.error(hataMetni(e, 'Kayıt açılamadı')); }
                            }}><Pencil className="mr-1 h-4 w-4" /> Düzenle</Button>
                            <Button size="sm" variant="ghost" className="h-9 text-red-700" disabled={isleniyor === m.id}
                              onClick={() => calistir(m.id, async () => { await api.delete(`/periyodik/is-emirleri/${ie.id}/muayeneler/${m.id}`); toast.success('Muayene iş emrinden çıkarıldı (ekipman kaydı silinmedi)'); })}>
                              <Trash2 className="mr-1 h-4 w-4" /> Çıkar
                            </Button>
                          </>
                        )}
                        {m.durum === 'OnayBekliyor' && onaylayabilir && !kendi && (
                          <>
                            <Button size="sm" className="h-9 bg-green-600 hover:bg-green-700" disabled={isleniyor === m.id} data-testid={`pk-onayla-${m.id}`}
                              onClick={() => calistir(m.id, async () => { await api.post(`/periyodik/muayeneler/${m.id}/onayla`); toast.success('Onaylandı'); })}>
                              <BadgeCheck className="mr-1 h-4 w-4" /> Onayla
                            </Button>
                            <Button size="sm" variant="outline" className="h-9 border-red-200 text-red-700" onClick={() => setIade(m)}>
                              <RotateCcw className="mr-1 h-4 w-4" /> İade et
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {personelim && gonderilebilir.length > 0 && (
            <div className="sticky bottom-20 z-10 flex flex-wrap items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 p-3 md:bottom-4">
              <button type="button" className="text-sm text-blue-700 underline" onClick={() => setSecili(secili.length === gonderilebilir.length ? [] : gonderilebilir.map((m) => m.id))}>
                {secili.length === gonderilebilir.length ? 'Seçimi kaldır' : `Tümünü seç (${gonderilebilir.length})`}
              </button>
              <Button className="ml-auto h-11 md:h-10" disabled={secili.length === 0 || isleniyor === 'gonder'} data-testid="pk-onaya-gonder"
                onClick={() => calistir('gonder', async () => {
                  const { data } = await api.post('/periyodik/muayeneler/onaya-gonder', { muayene_ids: secili });
                  toast.success(`${data.gonderilen} muayene onaya gönderildi`); setSecili([]);
                })}>
                <Send className="mr-1 h-4 w-4" /> Onaya gönder ({secili.length})
              </Button>
            </div>
          )}
        </section>

        <section className="flex items-start gap-3 rounded-xl border border-dashed bg-white p-4 text-sm text-gray-600">
          <PenLine className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <div><b className="text-gray-800">5) E-imza işlemi — yakında.</b> E-imza entegrasyonu henüz yapılmadı; onaylanan muayeneler şimdilik doğrudan gönderime hazırdır.</div>
        </section>

        {yonetir && ie.ozet?.Onaylandi > 0 && <Gonderim ie={ie} yenile={yukle} />}
      </div>

      <RaporModal
        open={rapor.acik}
        rapor={rapor.kayit}
        defaultProjeId={rapor.kayit ? undefined : ie.proje_id}
        baslangic={rapor.baslangic}
        onClose={() => setRapor({ acik: false, kayit: null, baslangic: null })}
        onSuccess={yukle}
        onCreated={rapor.kayit ? undefined : async (r) => {
          try { await bagla(r.id); toast.success(`${r.rapor_no} iş emrine eklendi`); } catch (e) { toast.error(hataMetni(e, 'Ekipman iş emrine bağlanamadı')); }
          yukle();
        }}
      />
      <EkipmanBagla ie={ie} acik={baglaAcik} onKapat={() => setBaglaAcik(false)}
        onBagla={(rid) => calistir('bagla', async () => { await bagla(rid); toast.success('Ekipman iş emrine bağlandı'); setBaglaAcik(false); })} />
      <RedDialog acik={redAcik} onKapat={() => setRedAcik(false)}
        onGonder={(sebep) => calistir('red', async () => { await api.post(`/periyodik/is-emirleri/${ie.id}/red`, { sebep }); toast.success('Görev reddedildi'); setRedAcik(false); })} />
      <IadeDialog muayene={iade ? { ...iade, rapor: iade.rapor } : null} onKapat={() => setIade(null)} onTamam={() => { setIade(null); yukle(); }} />
    </Layout>
  );
}
