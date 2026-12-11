import React, { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Plus, Pencil, Trash2, Loader2, Eye, PenLine, Lock, Users, Star } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import api from '@/utils/api';

// Rol yönetimi (Yönetim Paneli → Roller). Backend: routers/roller.py, kurallar services/roller.py
// - Her rol, her modül için "Görüntüleyebilir" / "Yazabilir" seçenekleri taşır.
// - Rol düzenlenince o roldeki kullanıcıların izinleri yenilenir.
// - Kullanıcısı olan rol silinirken kullanıcılar seçilen role taşınır.

const bosTaslak = () => ({ id: null, ad: '', aciklama: '', permissions: {}, varsayilan: false, yetkili_bilgisi_zorunlu: false });

const hataMetni = (err, yedek) => {
  const d = err?.response?.data?.detail;
  if (typeof d === 'string') return d;
  if (d?.message) return d.message;
  return yedek;
};

function IzinDugmesi({ acik, onClick, simge: Simge, etiket, testId }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={acik}
      data-testid={testId}
      className={`inline-flex items-center justify-center gap-1.5 rounded-md border px-3 h-9 text-sm font-medium transition-colors max-md:min-h-dokunma max-md:flex-1 ${
        acik
          ? 'bg-blue-600 border-blue-600 text-white hover:bg-blue-700'
          : 'bg-white border-gray-300 text-gray-700 hover:bg-gray-50'
      }`}
    >
      <Simge className="h-4 w-4" aria-hidden="true" />
      {etiket}
    </button>
  );
}

export default function RolYonetimi({ onDegisti }) {
  const [roller, setRoller] = useState([]);
  const [gruplar, setGruplar] = useState([]);
  const [adminAdi, setAdminAdi] = useState('Platform Yöneticisi');
  const [yukleniyor, setYukleniyor] = useState(true);
  const [taslak, setTaslak] = useState(null);
  const [kaydediliyor, setKaydediliyor] = useState(false);
  const [silinecek, setSilinecek] = useState(null);
  const [hedefRol, setHedefRol] = useState('');
  const [siliniyor, setSiliniyor] = useState(false);

  const yukle = async () => {
    try {
      const { data } = await api.get('/roller');
      setRoller(data.roller || []);
      setGruplar(data.izin_gruplari || []);
      if (data.admin_rol_adi) setAdminAdi(data.admin_rol_adi);
    } catch (err) {
      toast.error(hataMetni(err, 'Roller yüklenemedi'));
    } finally {
      setYukleniyor(false);
    }
  };

  useEffect(() => { yukle(); }, []);

  const duzenlenen = useMemo(
    () => (taslak?.id ? roller.find((r) => r.id === taslak.id) : null),
    [taslak, roller],
  );

  const izinDegistir = (grup, tur) => {
    setTaslak((t) => {
      const p = { ...t.permissions };
      if (tur === 'view') {
        const yeni = !p[grup.view];
        p[grup.view] = yeni;
        if (!yeni) p[grup.create] = false; // görüntüleyemeyen yazamaz
      } else {
        const yeni = !p[grup.create];
        p[grup.create] = yeni;
        if (yeni) p[grup.view] = true; // yazabilen görüntüler
      }
      return { ...t, permissions: p };
    });
  };

  const topluAyarla = (tur) => {
    setTaslak((t) => {
      const p = {};
      gruplar.forEach((g) => {
        p[g.view] = tur !== 'temizle';
        p[g.create] = tur === 'yaz';
      });
      return { ...t, permissions: p };
    });
  };

  const kaydet = async () => {
    if ((taslak.ad || '').trim().length < 2) {
      toast.error('Rol adı en az 2 karakter olmalı');
      return;
    }
    setKaydediliyor(true);
    const govde = {
      ad: taslak.ad.trim(),
      aciklama: (taslak.aciklama || '').trim() || null,
      permissions: taslak.permissions,
      varsayilan: !!taslak.varsayilan,
      yetkili_bilgisi_zorunlu: !!taslak.yetkili_bilgisi_zorunlu,
    };
    try {
      if (taslak.id) {
        const { data } = await api.put(`/roller/${taslak.id}`, govde);
        toast.success(data.etkilenen_kullanici
          ? `Rol güncellendi; ${data.etkilenen_kullanici} kullanıcının izinleri yenilendi`
          : 'Rol güncellendi');
      } else {
        await api.post('/roller', govde);
        toast.success('Rol eklendi');
      }
      setTaslak(null);
      await yukle();
      onDegisti?.();
    } catch (err) {
      toast.error(hataMetni(err, 'Rol kaydedilemedi'));
    } finally {
      setKaydediliyor(false);
    }
  };

  const sil = async () => {
    if (!silinecek) return;
    if (silinecek.kullanici_sayisi > 0 && !hedefRol) {
      toast.error('Kullanıcıların taşınacağı rolü seçin');
      return;
    }
    setSiliniyor(true);
    try {
      const { data } = await api.delete(`/roller/${silinecek.id}`, {
        params: silinecek.kullanici_sayisi > 0 ? { hedef_rol_id: hedefRol } : {},
      });
      toast.success(data.tasinan_kullanici
        ? `Rol silindi; ${data.tasinan_kullanici} kullanıcı taşındı`
        : 'Rol silindi');
      setSilinecek(null);
      await yukle();
      onDegisti?.();
    } catch (err) {
      toast.error(hataMetni(err, 'Rol silinemedi'));
    } finally {
      setSiliniyor(false);
    }
  };

  const izinOzeti = (rol) => {
    const p = rol.permissions || {};
    const yaz = gruplar.filter((g) => p[g.create]).length;
    const gor = gruplar.filter((g) => p[g.view]).length;
    return `${gor}/${gruplar.length} modül görüntüleme · ${yaz} modül yazma`;
  };

  if (yukleniyor) {
    return (
      <div className="flex justify-center py-12" role="status" aria-label="Roller yükleniyor">
        <Loader2 className="h-6 w-6 animate-spin text-gray-500" aria-hidden="true" />
      </div>
    );
  }

  return (
    <div className="space-y-4" data-testid="rol-yonetimi">
      <div className="flex items-center justify-between gap-3 max-md:flex-col max-md:items-stretch">
        <p className="text-sm text-gray-600">
          Rolleri ekleyin, düzenleyin veya silin. Her rol, modül bazında görüntüleme ve yazma izni taşır;
          rol düzenlenince o roldeki kullanıcıların izinleri de güncellenir.
        </p>
        <Button onClick={() => setTaslak(bosTaslak())} className="gap-2 shrink-0 max-md:min-h-dokunma" data-testid="rol-yeni-btn">
          <Plus className="h-4 w-4" aria-hidden="true" /> Yeni Rol
        </Button>
      </div>

      <ul className="space-y-3">
        <li className="rounded-lg border border-purple-200 bg-purple-50/60 p-4" data-testid="rol-admin">
          <div className="flex items-start gap-3">
            <Lock className="h-5 w-5 text-purple-700 mt-0.5 shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <h3 className="font-semibold text-gray-800">{adminAdi}</h3>
              <p className="text-sm text-gray-600">Tüm firmalar ve tüm modüllerde tam yetki. Sistem rolüdür; düzenlenemez ve silinemez.</p>
            </div>
          </div>
        </li>
        {roller.map((rol) => (
          <li key={rol.id} className="rounded-lg border border-gray-200 bg-white p-4" data-testid={`rol-${rol.id}`}>
            <div className="flex items-start justify-between gap-3 max-md:flex-col">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-semibold text-gray-800 break-words">{rol.ad}</h3>
                  <span className={`text-xs px-2 py-0.5 rounded-full border ${rol.yazabilir ? 'bg-blue-50 text-blue-800 border-blue-200' : 'bg-gray-100 text-gray-700 border-gray-200'}`}>
                    {rol.yazabilir ? 'Yazabilir' : 'Yalnız görüntüleme'}
                  </span>
                  {rol.varsayilan && (
                    <span className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full border bg-amber-50 text-amber-800 border-amber-200">
                      <Star className="h-3 w-3" aria-hidden="true" /> Yeni kayıtlarda varsayılan
                    </span>
                  )}
                  {rol.yetkili_bilgisi_zorunlu && (
                    <span className="inline-flex items-center text-xs px-2 py-0.5 rounded-full border bg-blue-50 text-blue-800 border-blue-200">
                      Yetkili bilgisi zorunlu
                    </span>
                  )}
                </div>
                {rol.aciklama && <p className="text-sm text-gray-600 mt-1 break-words">{rol.aciklama}</p>}
                <p className="text-xs text-gray-600 mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="inline-flex items-center gap-1"><Users className="h-3.5 w-3.5" aria-hidden="true" />{rol.kullanici_sayisi} kullanıcı</span>
                  <span>{izinOzeti(rol)}</span>
                </p>
              </div>
              <div className="flex gap-2 shrink-0 max-md:w-full">
                <Button
                  variant="outline" size="sm"
                  className="gap-1.5 max-md:flex-1 max-md:min-h-dokunma"
                  onClick={() => setTaslak({ id: rol.id, ad: rol.ad, aciklama: rol.aciklama || '', permissions: { ...rol.permissions }, varsayilan: !!rol.varsayilan, yetkili_bilgisi_zorunlu: !!rol.yetkili_bilgisi_zorunlu })}
                  aria-label={`${rol.ad} rolünü düzenle`}
                  data-testid={`rol-duzenle-${rol.id}`}
                >
                  <Pencil className="h-4 w-4" aria-hidden="true" /> Düzenle
                </Button>
                <Button
                  variant="outline" size="sm"
                  className="gap-1.5 border-red-300 text-red-700 hover:bg-red-50 max-md:flex-1 max-md:min-h-dokunma"
                  onClick={() => { setSilinecek(rol); setHedefRol(''); }}
                  disabled={rol.varsayilan}
                  title={rol.varsayilan ? 'Varsayılan rol silinemez; önce başka bir rolü varsayılan yapın' : undefined}
                  aria-label={`${rol.ad} rolünü sil`}
                  data-testid={`rol-sil-${rol.id}`}
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" /> Sil
                </Button>
              </div>
            </div>
          </li>
        ))}
      </ul>

      {/* Ekle / düzenle */}
      <Dialog open={!!taslak} onOpenChange={(o) => { if (!o && !kaydediliyor) setTaslak(null); }}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto" data-testid="rol-form">
          <DialogHeader>
            <DialogTitle>{taslak?.id ? 'Rolü düzenle' : 'Yeni rol'}</DialogTitle>
            <DialogDescription>
              Rolün her modülde görüntüleme ve yazma (kayıt ekleme/düzenleme) iznini seçin.
            </DialogDescription>
          </DialogHeader>
          {taslak && (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="rol-ad">Rol adı *</Label>
                <Input
                  id="rol-ad" value={taslak.ad} maxLength={80}
                  onChange={(e) => setTaslak({ ...taslak, ad: e.target.value })}
                  placeholder="Örn. Mekanik Saha Mühendisi"
                  data-testid="rol-ad-input"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="rol-aciklama">Açıklama</Label>
                <Textarea
                  id="rol-aciklama" rows={2} maxLength={300} value={taslak.aciklama}
                  onChange={(e) => setTaslak({ ...taslak, aciklama: e.target.value })}
                />
              </div>
              <div className="flex items-start gap-3">
                <Checkbox
                  id="rol-varsayilan"
                  checked={!!taslak.varsayilan}
                  disabled={!!duzenlenen?.varsayilan}
                  onCheckedChange={(v) => setTaslak({ ...taslak, varsayilan: !!v })}
                  className="mt-0.5"
                />
                <Label htmlFor="rol-varsayilan" className="font-normal leading-snug">
                  Yeni kayıt olan kullanıcılara bu rol verilsin (varsayılan rol)
                  {duzenlenen?.varsayilan && (
                    <span className="block text-xs text-gray-600 mt-0.5">Varsayılanı değiştirmek için başka bir rolü varsayılan yapın.</span>
                  )}
                </Label>
              </div>

              <div className="flex items-start gap-3">
                <Checkbox
                  id="rol-yetkili"
                  checked={!!taslak.yetkili_bilgisi_zorunlu}
                  onCheckedChange={(v) => setTaslak({ ...taslak, yetkili_bilgisi_zorunlu: !!v })}
                  className="mt-0.5"
                  data-testid="rol-yetkili-zorunlu"
                />
                <Label htmlFor="rol-yetkili" className="font-normal leading-snug">
                  Periyodik kontrol yetkilisi rolü
                  <span className="block text-xs text-gray-600 mt-0.5">
                    Bu roldeki kullanıcılar için Oda sicil no, branş, diploma tarihi ve no, Bakanlık kayıt no zorunludur.
                    Rolü atarken siz girebilirsiniz; girmezseniz kullanıcı ilk açılışta girmek zorunda kalır.
                  </span>
                </Label>
              </div>

              <fieldset className="space-y-2">
                <legend className="text-sm font-medium text-gray-800 mb-1">İzinler</legend>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" size="sm" className="max-md:min-h-dokunma" onClick={() => topluAyarla('gor')}>Tümü görüntüleyebilir</Button>
                  <Button type="button" variant="outline" size="sm" className="max-md:min-h-dokunma" onClick={() => topluAyarla('yaz')}>Tümü yazabilir</Button>
                  <Button type="button" variant="ghost" size="sm" className="max-md:min-h-dokunma" onClick={() => topluAyarla('temizle')}>Temizle</Button>
                </div>
                <ul className="divide-y rounded-md border" data-testid="rol-izinler">
                  {gruplar.map((g) => (
                    <li key={g.view} className="flex items-center justify-between gap-3 px-3 py-2 max-md:flex-col max-md:items-stretch">
                      <span className="text-sm text-gray-800">{g.baslik}</span>
                      <div className="flex gap-2" role="group" aria-label={`${g.baslik} izinleri`}>
                        <IzinDugmesi
                          acik={!!taslak.permissions[g.view]} simge={Eye} etiket="Görüntüle"
                          onClick={() => izinDegistir(g, 'view')} testId={`izin-${g.view}`}
                        />
                        <IzinDugmesi
                          acik={!!taslak.permissions[g.create]} simge={PenLine} etiket="Yaz"
                          onClick={() => izinDegistir(g, 'create')} testId={`izin-${g.create}`}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              </fieldset>

              {duzenlenen?.kullanici_sayisi > 0 && (
                <p className="rounded-md bg-amber-50 border border-amber-200 px-3 py-2 text-sm text-amber-900">
                  Kaydedince bu roldeki {duzenlenen.kullanici_sayisi} kullanıcının izinleri bu seçimlerle değiştirilecek
                  (kullanıcıya özel yapılmış izin ayarları da dahil).
                </p>
              )}
            </div>
          )}
          <DialogFooter className="gap-2 max-md:flex-col-reverse">
            <Button variant="outline" onClick={() => setTaslak(null)} disabled={kaydediliyor} className="max-md:min-h-dokunma">İptal</Button>
            <Button onClick={kaydet} disabled={kaydediliyor} className="gap-2 max-md:min-h-dokunma" data-testid="rol-kaydet-btn">
              {kaydediliyor && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              Kaydet
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Silme */}
      <Dialog open={!!silinecek} onOpenChange={(o) => { if (!o && !siliniyor) setSilinecek(null); }}>
        <DialogContent className="max-w-md" data-testid="rol-sil-dialog">
          <DialogHeader>
            <DialogTitle>Rolü sil</DialogTitle>
            <DialogDescription>
              {silinecek?.kullanici_sayisi > 0
                ? `"${silinecek?.ad}" rolünde ${silinecek?.kullanici_sayisi} kullanıcı var. Silmeden önce bu kullanıcıların taşınacağı rolü seçin; izinleri yeni rolden alınır.`
                : `"${silinecek?.ad}" rolü silinecek. Bu rolde kullanıcı yok.`}
            </DialogDescription>
          </DialogHeader>
          {silinecek?.kullanici_sayisi > 0 && (
            <div className="space-y-1.5">
              <Label htmlFor="rol-hedef">Taşınacak rol *</Label>
              <Select value={hedefRol} onValueChange={setHedefRol}>
                <SelectTrigger id="rol-hedef" data-testid="rol-hedef-select">
                  <SelectValue placeholder="Rol seçin" />
                </SelectTrigger>
                <SelectContent>
                  {roller.filter((r) => r.id !== silinecek.id).map((r) => (
                    <SelectItem key={r.id} value={r.id}>{r.ad}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <DialogFooter className="gap-2 max-md:flex-col-reverse">
            <Button variant="outline" onClick={() => setSilinecek(null)} disabled={siliniyor} className="max-md:min-h-dokunma">İptal</Button>
            <Button
              onClick={sil}
              disabled={siliniyor || (silinecek?.kullanici_sayisi > 0 && !hedefRol)}
              className="gap-2 bg-red-700 hover:bg-red-800 max-md:min-h-dokunma"
              data-testid="rol-sil-onay-btn"
            >
              {siliniyor && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {silinecek?.kullanici_sayisi > 0 ? 'Taşı ve sil' : 'Sil'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
