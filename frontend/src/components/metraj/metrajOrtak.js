/**
 * Metraj listeleri — ortak sabitler, biçimlendirme ve çevrimdışı kuyruk katmanı.
 *
 * Kuyruk işlemleri (services/offlineAwareApi → /api/sync/batch):
 *   metraj_kalemler  {id: işlem, liste_id, kalemler: [...]}      — hızlı/manuel kalem ekleme
 *   metraj_duzeltme  {id: işlem, kalem_id, liste_id, sebep, ...} — düzeltme (alan başına geçmiş kaydı)
 *   metraj_geri_al   {id: işlem, kalem_id, liste_id, sebep}      — düzeltmeyi geri alma
 * Her işlemin `id`'si tektir: sunucu aynı işlemi iki kez uygulamaz, kuyruk da işlemleri birleştirmez
 * (her düzeltme geçmişte ayrı kayıt olmalı).
 */
import { getPendingOps } from '@/services/offlineDB';
import { normalizeCap } from '@/utils/metrajCap';

export const METRAJ_ISLEMLERI = ['metraj_kalemler', 'metraj_duzeltme', 'metraj_geri_al'];
export const SISTEMLER = ['Isıtma', 'Temiz Su', 'Pis Su', 'Yağmur Suyu', 'Yangın', 'Doğalgaz', 'Havalandırma', 'Diğer'];
export const BIRIMLER = ['m', 'adet', 'kg', 'takım'];
export const GUVENLER = ['yüksek', 'orta', 'düşük', 'ölçülemez'];
export const DUZELTILEBILIR = ['duzeltilmis_miktar', 'cap', 'malzeme', 'bolum', 'birim', 'fire_orani', 'guven', 'not'];
export const SEBEP_EN_AZ = 5;

export const DURUM = {
  taslak: { etiket: 'Taslak', renk: 'bg-slate-100 text-slate-700 border-slate-200' },
  kontrolde: { etiket: 'Kontrolde', renk: 'bg-blue-100 text-blue-800 border-blue-200' },
  'onaylı': { etiket: 'Onaylı', renk: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
};
export const GUVEN_RENK = {
  'yüksek': 'bg-emerald-50 text-emerald-700',
  orta: 'bg-sky-50 text-sky-700',
  'düşük': 'bg-amber-50 text-amber-800',
  'ölçülemez': 'bg-orange-100 text-orange-800',
};
export const ALAN_ETIKET = {
  duzeltilmis_miktar: 'Düzeltilmiş miktar', cap: 'Çap', malzeme: 'Malzeme', bolum: 'Bölüm', birim: 'Birim',
  fire_orani: 'Fire %', guven: 'Güven', not: 'Not',
};

const SAYI = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 2 });
export const sayi = (v) => (v === null || v === undefined || v === '' ? '—' : SAYI.format(Number(v)));
export const tarih = (iso) => {
  if (!iso) return '';
  try { return new Date(iso).toLocaleDateString('tr-TR'); } catch { return ''; }
};
export const tarihSaat = (iso) => {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  } catch { return ''; }
};
export const degerGoster = (alan, v) => {
  if (v === null || v === undefined || v === '') return alan === 'duzeltilmis_miktar' ? 'yok (proje miktarı)' : '—';
  if (alan === 'duzeltilmis_miktar') return sayi(v);
  if (alan === 'fire_orani') return `%${sayi(v)}`;
  return String(v);
};

export const yeniId = () => (window.crypto?.randomUUID ? window.crypto.randomUUID()
  : `${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`);

/** Kalemin türetilmiş alanları — backend `kalem_hesapla` ile aynı. */
export function hesapla(k) {
  const d = k.duzeltilmis_miktar;
  const duzeltildi = d !== null && d !== undefined && d !== '';
  const p = k.proje_miktari;
  const gecerli = duzeltildi ? Number(d) : (p === null || p === undefined || p === '' ? null : Number(p));
  const fire = Number(k.fire_orani) || 0;
  return {
    ...k,
    cap: normalizeCap(k.cap),
    gecerli_miktar: gecerli,
    fire_dahil: gecerli === null ? null : Math.round(gecerli * (1 + fire / 100) * 1000) / 1000,
  };
}

export const duzeltilmisMi = (k) => k.duzeltilmis_miktar !== null && k.duzeltilmis_miktar !== undefined;

/** Bu listeye ait, kuyrukta bekleyen metraj işlemleri (oluşturulma sırasıyla). */
export async function bekleyenler(listeId) {
  try {
    return (await getPendingOps())
      .filter((o) => METRAJ_ISLEMLERI.includes(o.entity) && o.data?.liste_id === listeId)
      .sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
  } catch { return []; }
}

/**
 * Sunucudan (ya da önbellekten) gelen liste detayına kuyruktaki işlemleri uygular: çevrimdışı eklenen
 * kalemler ve düzeltmeler ekranda hemen görünür; `_bekliyor` / `_cakisma` işaretleriyle ayrılır.
 */
export function kuyrukUygula(veri, ops) {
  const liste = veri.liste;
  const kalemler = (veri.kalemler || []).map((k) => ({ ...k }));
  for (const op of ops) {
    const d = op.data || {};
    const cakisma = op.status === 'conflict';
    if (op.entity === 'metraj_kalemler') {
      for (const yeni of d.kalemler || []) {
        if (kalemler.some((k) => k.id === yeni.id)) continue;
        kalemler.push(hesapla({
          ...yeni, liste_id: liste.id, proje_miktari: yeni.proje_miktari ?? null, duzeltilmis_miktar: null,
          fire_orani: yeni.fire_orani ?? liste.varsayilan_fire_orani ?? 10, kaynak: 'manuel',
          guven: yeni.guven || 'yüksek', _yeni: true, _bekliyor: true, _cakisma: cakisma,
        }));
      }
      continue;
    }
    const i = kalemler.findIndex((k) => k.id === d.kalem_id);
    if (i < 0) continue;
    if (op.entity === 'metraj_duzeltme') {
      const degisen = {};
      for (const a of DUZELTILEBILIR) if (a in d) degisen[a] = d[a];
      kalemler[i] = hesapla({ ...kalemler[i], ...degisen, _bekliyor: true, _cakisma: cakisma || kalemler[i]._cakisma });
    } else if (op.entity === 'metraj_geri_al') {
      kalemler[i] = { ...kalemler[i], _bekliyor: true, _geriAlBekliyor: true, _cakisma: cakisma || kalemler[i]._cakisma };
    }
  }
  return {
    ...veri,
    kalemler,
    liste: {
      ...liste,
      kalem_sayisi: kalemler.length,
      duzeltilmis_sayisi: kalemler.filter(duzeltilmisMi).length,
      olculemez_sayisi: kalemler.filter((k) => k.guven === 'ölçülemez').length,
    },
    ozet: ozetHesapla(kalemler, liste.blok_adedi || 1),
  };
}

export function ozetHesapla(kalemler, blokAdedi) {
  const g = new Map();
  for (const k of kalemler) {
    if (k.gecerli_miktar === null || k.gecerli_miktar === undefined) continue;
    const anahtar = `${k.malzeme}|${k.cap}|${k.birim}`;
    const s = g.get(anahtar) || { malzeme: k.malzeme, cap: k.cap, birim: k.birim, gecerli: 0, fire_dahil: 0 };
    s.gecerli += Number(k.gecerli_miktar);
    s.fire_dahil += Number(k.fire_dahil) || 0;
    g.set(anahtar, s);
  }
  return [...g.values()]
    .sort((a, b) => `${a.malzeme}${a.cap}`.localeCompare(`${b.malzeme}${b.cap}`, 'tr'))
    .map((s) => ({ ...s, toplam_blok: s.fire_dahil * (blokAdedi || 1) }));
}

/** Kalem için kuyrukta bekleyen (eklenme ya da düzeltme) işlem var mı? */
export const kalemeBagli = (kalemId) => (o) => METRAJ_ISLEMLERI.includes(o.entity)
  && (o.data?.kalem_id === kalemId || (o.data?.kalemler || []).some((k) => k.id === kalemId));

/** API hata gövdesinden okunur metin (detail metin, liste ya da {message}). */
export const hataMetni = (e, yedek) => {
  const d = e?.response?.data?.detail;
  if (typeof d === 'string') return d;
  if (Array.isArray(d)) return d.map((x) => x?.msg).filter(Boolean).join(', ') || yedek;
  return d?.message || yedek;
};

/** Kalemin blok adediyle toplamı: geçerli × (1 + fire) × blok adedi. */
export const kalemToplami = (k, blokAdedi) => (k.fire_dahil === null || k.fire_dahil === undefined
  ? null : Math.round(k.fire_dahil * (blokAdedi || 1) * 1000) / 1000);

// Yuvarlama artığı (13,2/6 = 2,2000000001 gibi) bir boy fazla saydırmasın
const yukariYuvarla = (x) => Math.ceil(x - 1e-9);

/**
 * Boy hesabı (özet satırı için). toplamdan: yukarı yuvarla(genel toplam / boy).
 * blokBazinda: her blok tipinde yukarı yuvarla(blok başı / boy) × blok adedi — kısa parçalar bloklar arasında taşınmaz.
 */
export function boyHesapla(satir, boy) {
  const b = Number(boy);
  if (!b || b <= 0) return { toplamdan: null, blokBazinda: null };
  const bloklar = Object.values(satir.bloklar || {});
  return {
    toplamdan: yukariYuvarla((satir.genel_toplam || 0) / b),
    blokBazinda: bloklar.reduce((t, x) => t + yukariYuvarla((x.blok_basi || 0) / b) * (x.blok_adedi || 1), 0),
  };
}
