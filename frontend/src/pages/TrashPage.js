import React, { useEffect, useMemo, useState } from 'react';
import Layout from '@/components/Layout';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { toast } from 'sonner';
import {
  Trash2, RotateCcw, Loader2, Search, AlertTriangle,
  FileText, Truck, Building2, Mail, Info,
} from 'lucide-react';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import api from '@/utils/api';

const TYPE_META = {
  rapor:  { label: 'Ekipman',          icon: FileText,   color: 'text-blue-700   bg-blue-50   border-blue-200' },
  makine: { label: 'Makine',           icon: Truck,      color: 'text-amber-700  bg-amber-50  border-amber-200' },
  iskele: { label: 'İskele',           icon: Building2,  color: 'text-teal-700   bg-teal-50   border-teal-200' },
  cephe:  { label: 'Cephe İskelesi',   icon: Building2,  color: 'text-purple-700 bg-purple-50 border-purple-200' },
  mesaj:  { label: 'Ziyaretçi Mesajı', icon: Mail,       color: 'text-slate-700  bg-slate-50  border-slate-200' },
};

const TAB_FILTERS = {
  all:       null,
  rapor:     ['rapor'],
  ekipman:   ['makine', 'iskele', 'cephe'],
  mesaj:     ['mesaj'],
};

function formatDate(iso) {
  if (!iso) return '—';
  try {
    const d = new Date(iso);
    return d.toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' });
  } catch { return iso; }
}

function daysUntilPurge(deletedAt, purgeDays) {
  if (!deletedAt || !purgeDays) return null;
  try {
    const d = new Date(deletedAt).getTime();
    const now = Date.now();
    const remaining = purgeDays - Math.floor((now - d) / (1000 * 60 * 60 * 24));
    return Math.max(0, remaining);
  } catch { return null; }
}

export default function TrashPage() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('all');
  const [q, setQ] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [autoPurgeDays, setAutoPurgeDays] = useState(30);

  // Kalıcı silme (single) — çift onay
  const [confirmDelete, setConfirmDelete] = useState(null); // { item_type, id, name }
  const [confirmText, setConfirmText] = useState('');

  // Empty trash — çift onay
  const [emptyOpen, setEmptyOpen] = useState(false);
  const [emptyConfirmText, setEmptyConfirmText] = useState('');
  const [emptying, setEmptying] = useState(false);

  const loadItems = async () => {
    try {
      setLoading(true);
      const res = await api.get('/admin/trash');
      setItems(res.data?.items || []);
      setAutoPurgeDays(res.data?.auto_purge_days || 30);
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Geri dönüşüm kutusu yüklenemedi');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadItems(); }, []);

  const filteredItems = useMemo(() => {
    const allowedTypes = TAB_FILTERS[tab];
    const term = q.trim().toLocaleLowerCase('tr');
    return items.filter((it) => {
      if (allowedTypes && !allowedTypes.includes(it.item_type)) return false;
      if (!term) return true;
      const hay = `${it.name} ${it.code} ${it.type_label} ${it.deleted_by_username}`.toLocaleLowerCase('tr');
      return hay.includes(term);
    });
  }, [items, tab, q]);

  const counts = useMemo(() => {
    const c = { all: items.length, rapor: 0, ekipman: 0, mesaj: 0 };
    for (const it of items) {
      if (it.item_type === 'rapor') c.rapor += 1;
      else if (['makine', 'iskele', 'cephe'].includes(it.item_type)) c.ekipman += 1;
      else if (it.item_type === 'mesaj') c.mesaj += 1;
    }
    return c;
  }, [items]);

  const handleRestore = async (it) => {
    try {
      setBusyId(it.id);
      await api.post(`/admin/trash/restore/${it.item_type}/${it.id}`);
      toast.success(`${TYPE_META[it.item_type]?.label || 'Öge'} geri yüklendi`);
      setItems((prev) => prev.filter((x) => !(x.id === it.id && x.item_type === it.item_type)));
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Geri yükleme başarısız');
    } finally {
      setBusyId(null);
    }
  };

  const openPermanentDelete = (it) => {
    setConfirmText('');
    setConfirmDelete(it);
  };

  const handlePermanentDelete = async () => {
    if (!confirmDelete) return;
    if (confirmText.trim().toUpperCase() !== 'SİL') {
      toast.error('Onay için "SİL" yazmalısınız');
      return;
    }
    try {
      setBusyId(confirmDelete.id);
      await api.delete(`/admin/trash/permanent/${confirmDelete.item_type}/${confirmDelete.id}`);
      toast.success('Öge kalıcı olarak silindi');
      setItems((prev) => prev.filter((x) => !(x.id === confirmDelete.id && x.item_type === confirmDelete.item_type)));
      setConfirmDelete(null);
      setConfirmText('');
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Kalıcı silme başarısız');
    } finally {
      setBusyId(null);
    }
  };

  const handleEmptyTrash = async () => {
    if (emptyConfirmText.trim().toUpperCase() !== 'BOŞALT') {
      toast.error('Onay için "BOŞALT" yazmalısınız');
      return;
    }
    try {
      setEmptying(true);
      const res = await api.delete('/admin/trash/empty');
      toast.success(`Çöp kutusu boşaltıldı (${res.data?.total_purged || 0} öge silindi)`);
      setItems([]);
      setEmptyOpen(false);
      setEmptyConfirmText('');
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Çöp kutusu boşaltılamadı');
    } finally {
      setEmptying(false);
    }
  };

  return (
    <Layout>
      <div className="space-y-6" data-testid="trash-page">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-800 flex items-center gap-2">
              <Trash2 className="h-7 w-7 text-red-600" />
              Geri Dönüşüm Kutusu
            </h1>
            <p className="text-sm text-slate-500 mt-1">
              Silinen kayıtlar burada 30 gün süreyle saklanır. Geri yükleyebilir veya kalıcı olarak silebilirsiniz.
            </p>
          </div>
          <Button
            variant="outline"
            className="border-red-300 text-red-700 hover:bg-red-50 shrink-0"
            onClick={() => { setEmptyConfirmText(''); setEmptyOpen(true); }}
            disabled={items.length === 0}
            data-testid="empty-trash-btn"
          >
            <Trash2 className="h-4 w-4 mr-2" />
            Çöp Kutusunu Boşalt
          </Button>
        </div>

        {/* Info banner */}
        <div className="rounded-md border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-800 flex items-start gap-2" data-testid="trash-info-banner">
          <Info className="h-4 w-4 mt-0.5 shrink-0" />
          <span>
            <strong>Otomatik Temizlik:</strong> Çöp kutusundaki ögeler {autoPurgeDays} günden sonra kalıcı olarak silinir.
          </span>
        </div>

        {/* Search & Tabs */}
        <div className="flex flex-col sm:flex-row gap-3 sm:items-center">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <Input
              placeholder="Ad, kod veya silen kullanıcıya göre ara…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              className="pl-9"
              data-testid="trash-search-input"
            />
          </div>
        </div>

        <Tabs value={tab} onValueChange={setTab} className="w-full">
          <TabsList className="grid w-full grid-cols-4">
            <TabsTrigger value="all"     data-testid="trash-tab-all">Tümü <span className="ml-1 text-xs opacity-70">({counts.all})</span></TabsTrigger>
            <TabsTrigger value="rapor"   data-testid="trash-tab-rapor">Ekipmanlar <span className="ml-1 text-xs opacity-70">({counts.rapor})</span></TabsTrigger>
            <TabsTrigger value="ekipman" data-testid="trash-tab-ekipman">Ekipman <span className="ml-1 text-xs opacity-70">({counts.ekipman})</span></TabsTrigger>
            <TabsTrigger value="mesaj"   data-testid="trash-tab-mesaj">Mesajlar <span className="ml-1 text-xs opacity-70">({counts.mesaj})</span></TabsTrigger>
          </TabsList>
        </Tabs>

        {/* List */}
        <Card>
          <CardContent className="p-0">
            {loading ? (
              <div className="p-12 flex flex-col items-center justify-center text-slate-500 gap-2">
                <Loader2 className="h-6 w-6 animate-spin" />
                <span>Yükleniyor…</span>
              </div>
            ) : filteredItems.length === 0 ? (
              <div className="p-12 text-center text-slate-500 flex flex-col items-center gap-2" data-testid="trash-empty-state">
                <Trash2 className="h-10 w-10 text-slate-300" />
                <p className="font-medium">Geri dönüşüm kutusu boş</p>
                <p className="text-sm">Bu sekmeye ait silinmiş öge bulunmuyor.</p>
              </div>
            ) : (
              <>
                {/* Desktop Table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 text-left">
                      <tr>
                        <th className="px-4 py-3 font-medium">Öge</th>
                        <th className="px-4 py-3 font-medium">Kod</th>
                        <th className="px-4 py-3 font-medium">Türü</th>
                        <th className="px-4 py-3 font-medium">Silinme</th>
                        <th className="px-4 py-3 font-medium">Silen</th>
                        <th className="px-4 py-3 font-medium">Kalan</th>
                        <th className="px-4 py-3 font-medium text-right">Aksiyon</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredItems.map((it) => {
                        const TypeIcon = TYPE_META[it.item_type]?.icon || Trash2;
                        const remaining = daysUntilPurge(it.deleted_at, autoPurgeDays);
                        const busy = busyId === it.id;
                        return (
                          <tr key={`${it.item_type}-${it.id}`} data-testid={`trash-row-${it.item_type}-${it.id}`}>
                            <td className="px-4 py-3 font-medium text-slate-800">{it.name}</td>
                            <td className="px-4 py-3 text-slate-600">{it.code || '—'}</td>
                            <td className="px-4 py-3">
                              <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium ${TYPE_META[it.item_type]?.color || 'text-slate-700 bg-slate-50 border-slate-200'}`}>
                                <TypeIcon className="h-3.5 w-3.5" />
                                {it.type_label}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-slate-600">{formatDate(it.deleted_at)}</td>
                            <td className="px-4 py-3 text-slate-600">{it.deleted_by_username}</td>
                            <td className="px-4 py-3">
                              {remaining !== null ? (
                                <Badge variant={remaining <= 3 ? 'destructive' : 'secondary'}>{remaining} gün</Badge>
                              ) : '—'}
                            </td>
                            <td className="px-4 py-3">
                              <div className="flex items-center justify-end gap-2">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="border-emerald-600 text-emerald-700 hover:bg-emerald-50"
                                  disabled={busy}
                                  onClick={() => handleRestore(it)}
                                  data-testid={`restore-${it.item_type}-${it.id}`}
                                >
                                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />}
                                  <span className="ml-1 hidden lg:inline">Geri Yükle</span>
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="border-red-600 text-red-700 hover:bg-red-50"
                                  disabled={busy}
                                  onClick={() => openPermanentDelete(it)}
                                  data-testid={`permanent-delete-${it.item_type}-${it.id}`}
                                >
                                  <Trash2 className="h-4 w-4" />
                                  <span className="ml-1 hidden lg:inline">Kalıcı Sil</span>
                                </Button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Cards */}
                <div className="md:hidden divide-y divide-slate-100">
                  {filteredItems.map((it) => {
                    const TypeIcon = TYPE_META[it.item_type]?.icon || Trash2;
                    const remaining = daysUntilPurge(it.deleted_at, autoPurgeDays);
                    const busy = busyId === it.id;
                    return (
                      <div key={`m-${it.item_type}-${it.id}`} className="p-4 space-y-2" data-testid={`trash-card-${it.item_type}-${it.id}`}>
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <div className="font-medium text-slate-800 break-words">{it.name}</div>
                            {it.code && <div className="text-xs text-slate-500 mt-0.5">{it.code}</div>}
                          </div>
                          <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium shrink-0 ${TYPE_META[it.item_type]?.color}`}>
                            <TypeIcon className="h-3 w-3" />
                            {it.type_label}
                          </span>
                        </div>
                        <div className="text-xs text-slate-500 flex flex-wrap gap-x-4 gap-y-1">
                          <span>Silinme: {formatDate(it.deleted_at)}</span>
                          <span>Silen: {it.deleted_by_username}</span>
                          {remaining !== null && (
                            <span className={remaining <= 3 ? 'text-red-600 font-medium' : ''}>Kalan: {remaining} gün</span>
                          )}
                        </div>
                        <div className="flex gap-2 pt-1">
                          <Button
                            size="sm"
                            variant="outline"
                            className="flex-1 border-emerald-600 text-emerald-700 hover:bg-emerald-50"
                            disabled={busy}
                            onClick={() => handleRestore(it)}
                            data-testid={`m-restore-${it.item_type}-${it.id}`}
                          >
                            {busy ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <RotateCcw className="h-4 w-4 mr-1" />}
                            Geri Yükle
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="w-9 h-9 p-0 border-red-600 text-red-700 hover:bg-red-50 shrink-0"
                            disabled={busy}
                            onClick={() => openPermanentDelete(it)}
                            title="Kalıcı Sil"
                            aria-label="Kalıcı Sil"
                            data-testid={`m-permanent-delete-${it.item_type}-${it.id}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Permanent Delete Confirm */}
      <AlertDialog open={!!confirmDelete} onOpenChange={(o) => { if (!o) { setConfirmDelete(null); setConfirmText(''); } }}>
        <AlertDialogContent data-testid="permanent-delete-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-red-700">
              <AlertTriangle className="h-5 w-5" />
              Kalıcı olarak silmek üzeresiniz
            </AlertDialogTitle>
            <AlertDialogDescription>
              <span className="block mb-2">
                <strong className="text-slate-800">{confirmDelete?.name}</strong> ögesini veritabanından kalıcı olarak sileceksiniz.
                Bu işlem <strong className="text-red-700">geri alınamaz</strong>.
              </span>
              <span className="block mt-3 text-slate-700 text-sm">
                Onaylamak için aşağıya <strong>SİL</strong> yazın:
              </span>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <Input
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            placeholder="SİL"
            autoFocus
            data-testid="permanent-delete-confirm-input"
          />
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="permanent-delete-cancel">İptal</AlertDialogCancel>
            <AlertDialogAction
              onClick={handlePermanentDelete}
              disabled={confirmText.trim().toUpperCase() !== 'SİL'}
              className="bg-red-600 hover:bg-red-700"
              data-testid="permanent-delete-confirm-btn"
            >
              Kalıcı Olarak Sil
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Empty Trash Confirm */}
      <AlertDialog open={emptyOpen} onOpenChange={(o) => { if (!o) { setEmptyOpen(false); setEmptyConfirmText(''); } }}>
        <AlertDialogContent data-testid="empty-trash-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-red-700">
              <AlertTriangle className="h-5 w-5" />
              Çöp kutusunu tamamen boşaltmak üzeresiniz
            </AlertDialogTitle>
            <AlertDialogDescription>
              <span className="block mb-2">
                Bu işlem sonucunda geri dönüşüm kutusundaki tüm ({items.length}) öge veritabanından kalıcı olarak silinecek.
                Bu işlem <strong className="text-red-700">geri alınamaz</strong>.
              </span>
              <span className="block mt-3 text-slate-700 text-sm">
                Onaylamak için aşağıya <strong>BOŞALT</strong> yazın:
              </span>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <Input
            value={emptyConfirmText}
            onChange={(e) => setEmptyConfirmText(e.target.value)}
            placeholder="BOŞALT"
            autoFocus
            data-testid="empty-trash-confirm-input"
          />
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="empty-trash-cancel">İptal</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleEmptyTrash}
              disabled={emptying || emptyConfirmText.trim().toUpperCase() !== 'BOŞALT'}
              className="bg-red-600 hover:bg-red-700"
              data-testid="empty-trash-confirm-btn"
            >
              {emptying && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Çöp Kutusunu Boşalt
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Layout>
  );
}
