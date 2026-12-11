import React, { useEffect, useMemo, useState } from 'react';
import Layout from '@/components/Layout';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { toast } from 'sonner';
import {
  Search, Loader2, ShieldCheck, User as UserIcon, Save, ChevronRight, ChevronLeft,
} from 'lucide-react';
import api from '@/utils/api';

const PERMISSION_GROUPS = [
  { title: 'Ekipman',          view: 'rapor_view',   create: 'rapor_create'  },
  { title: 'İskele Bileşeni',  view: 'iskele_view',  create: 'iskele_create' },
  { title: 'Cephe İskelesi',   view: 'cephe_view',   create: 'cephe_create'  },
  { title: 'Metraj',           view: 'metraj_view',  create: 'metraj_create' },
  { title: 'Metraj Düzeltme ve Onay (proje mühendisi / şef)', view: 'metraj_onay_view', create: 'metraj_onay_create' },
  { title: 'G-Draft Röleve',   view: 'gdraft_view',  create: 'gdraft_create' },
  { title: 'Duyurular',        view: 'duyuru_view',  create: 'duyuru_create' },
  { title: 'Mekanik Tesisat',  view: 'mekanik_view', create: 'mekanik_create'},
  { title: 'Mek. Bloklar',     view: 'mek_blok_view', create: 'mek_blok_create'},
  { title: 'Mek. Paftalar',    view: 'mek_pafta_view', create: 'mek_pafta_create'},
  { title: 'Mek. İmalat',      view: 'mek_imalat_view', create: 'mek_imalat_create'},
  { title: 'Mek. Uygunsuzluk',  view: 'mek_ncr_view', create: 'mek_ncr_create'},
  { title: 'Mek. Testler',     view: 'mek_test_view', create: 'mek_test_create'},
  { title: 'Mek. Onaylar',     view: 'mek_onay_view', create: 'mek_onay_create'},
  { title: 'Mek. Mahal Listesi', view: 'mek_mahal_view', create: 'mek_mahal_create'},
  { title: 'Mek. Daire Malzeme', view: 'mek_malzeme_view', create: 'mek_malzeme_create'},
  { title: 'Mek. Sevkiyat/Numune', view: 'mek_sevkiyat_view', create: 'mek_sevkiyat_create'},
  { title: 'Mek. DXF Metraj ve Konum', view: 'mek_dxf_view', create: 'mek_dxf_create'},
  { title: 'Periyodik Kontrol İş Emri', view: 'periyodik_view', create: 'periyodik_create' },
  { title: 'Periyodik Kontrol Muayene Onayı', view: 'periyodik_onay_view', create: 'periyodik_onay_create' },
];

export default function UserPermissionsPage() {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [selectedId, setSelectedId] = useState(null);
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    try {
      setLoading(true);
      const res = await api.get('/auth/admin/users');
      setUsers(res.data?.users || []);
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Kullanıcılar yüklenemedi');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const filtered = useMemo(() => {
    const term = q.trim().toLocaleLowerCase('tr');
    const rows = users.filter((u) => u.role !== 'admin'); // Admin listede gösterilmez
    if (!term) return rows;
    return rows.filter((u) => {
      const hay = `${u.username} ${u.email} ${u.firma_adi || ''} ${u.ad || ''} ${u.soyad || ''}`.toLocaleLowerCase('tr');
      return hay.includes(term);
    });
  }, [users, q]);

  const selectedUser = users.find((u) => u.id === selectedId);

  const openUser = (u) => {
    setSelectedId(u.id);
    setDraft({ ...(u.permissions || {}) });
  };

  const toggle = (key, val) => setDraft((d) => ({ ...d, [key]: val }));

  const handleSave = async () => {
    if (!selectedUser || !draft) return;
    try {
      setSaving(true);
      await api.put(`/auth/admin/users/${selectedUser.id}/permissions`, { permissions: draft });
      toast.success(`${selectedUser.username} için yetkiler güncellendi`);
      setUsers((prev) => prev.map((u) => (u.id === selectedUser.id ? { ...u, permissions: { ...(u.permissions || {}), ...draft } } : u)));
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Kaydedilemedi');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Layout>
      <div className="space-y-6" data-testid="user-permissions-page">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-800 flex items-center gap-2">
            <ShieldCheck className="h-7 w-7 text-blue-600" />
            Kullanıcı Yetkileri
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Her kullanıcı için altı ana modülde görüntüleme ve oluşturma yetkilerini aç-kapa yaparak yönetin. Değişiklikler kullanıcının bir sonraki isteğinden itibaren geçerlidir.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {/* Sol: Kullanıcı listesi */}
          <Card className="md:col-span-1" data-testid="user-list-card">
            <CardContent className="p-3">
              <div className="relative mb-3">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <Input
                  placeholder="Kullanıcı ara…"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  className="pl-9 h-9"
                  data-testid="perm-search-input"
                />
              </div>
              {loading ? (
                <div className="flex items-center justify-center py-10 text-slate-400">
                  <Loader2 className="h-5 w-5 animate-spin" />
                </div>
              ) : filtered.length === 0 ? (
                <div className="text-center text-sm text-slate-500 py-8">Kullanıcı bulunamadı</div>
              ) : (
                <ul className="divide-y divide-slate-100 max-h-[70vh] overflow-y-auto">
                  {filtered.map((u) => {
                    const active = u.id === selectedId;
                    const full = [u.ad, u.soyad].filter(Boolean).join(' ') || u.username;
                    return (
                      <li key={u.id}>
                        <button
                          onClick={() => openUser(u)}
                          className={`w-full flex items-center gap-3 px-3 py-2.5 text-left transition-colors ${active ? 'bg-blue-50 border-l-4 border-blue-600' : 'hover:bg-slate-50 border-l-4 border-transparent'}`}
                          data-testid={`user-row-${u.id}`}
                        >
                          <div className="w-9 h-9 rounded-full bg-gradient-to-br from-blue-500 to-blue-700 text-white text-sm font-bold flex items-center justify-center shrink-0">
                            {(u.ad?.[0] || u.username?.[0] || '?').toUpperCase()}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="text-sm font-medium text-slate-800 truncate">{full}</div>
                            <div className="text-xs text-slate-500 truncate">{u.email}</div>
                            <div className="text-[11px] text-blue-600 truncate">{u.firma_adi || '—'}</div>
                          </div>
                          <ChevronRight className="h-4 w-4 text-slate-400 shrink-0" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </CardContent>
          </Card>

          {/* Sağ: Seçili kullanıcının yetkileri */}
          <Card className="md:col-span-2" data-testid="permissions-panel">
            <CardContent className="p-5">
              {!selectedUser ? (
                <div className="text-center py-16 text-slate-500">
                  <UserIcon className="h-10 w-10 mx-auto text-slate-300 mb-2" />
                  <p className="font-medium">Bir kullanıcı seçin</p>
                  <p className="text-sm">Soldaki listeden bir kullanıcıya tıklayarak yetkilerini düzenleyin.</p>
                </div>
              ) : (
                <div>
                  <div className="flex items-start justify-between gap-3 flex-wrap">
                    <div>
                      <div className="text-lg font-semibold text-slate-800">
                        {[selectedUser.ad, selectedUser.soyad].filter(Boolean).join(' ') || selectedUser.username}
                      </div>
                      <div className="text-sm text-slate-500">{selectedUser.email}</div>
                      <div className="mt-1 flex flex-wrap gap-2">
                        <Badge variant="secondary" className="text-xs">Rol: {selectedUser.rol_adi || selectedUser.role}</Badge>
                        {selectedUser.firma_adi && <Badge variant="secondary" className="text-xs">Firma: {selectedUser.firma_adi}</Badge>}
                      </div>
                    </div>
                    <div className="md:hidden">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setSelectedId(null)}
                        data-testid="perm-back-btn"
                      >
                        <ChevronLeft className="h-4 w-4 mr-1" />
                        Listeye Dön
                      </Button>
                    </div>
                  </div>

                  <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {PERMISSION_GROUPS.map((g) => (
                      <div key={g.title} className="rounded-lg border border-slate-200 p-3">
                        <div className="text-sm font-semibold text-slate-800 mb-2">{g.title}</div>
                        <div className="flex items-center justify-between py-1.5">
                          <span className="text-sm text-slate-600">Görüntüleme</span>
                          <Switch
                            checked={!!draft?.[g.view]}
                            onCheckedChange={(v) => toggle(g.view, v)}
                            data-testid={`switch-${g.view}`}
                          />
                        </div>
                        <div className="flex items-center justify-between py-1.5 border-t border-slate-100 mt-1 pt-2">
                          <span className="text-sm text-slate-600">Oluşturma/Ekleme</span>
                          <Switch
                            checked={!!draft?.[g.create]}
                            onCheckedChange={(v) => toggle(g.create, v)}
                            data-testid={`switch-${g.create}`}
                          />
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="mt-6 flex justify-end gap-2">
                    <Button
                      variant="outline"
                      onClick={() => setDraft({ ...(selectedUser.permissions || {}) })}
                      disabled={saving}
                      data-testid="perm-reset-btn"
                    >
                      Değişiklikleri Geri Al
                    </Button>
                    <Button
                      onClick={handleSave}
                      disabled={saving}
                      className="bg-blue-600 hover:bg-blue-700"
                      data-testid="perm-save-btn"
                    >
                      {saving ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Save className="h-4 w-4 mr-2" />}
                      Kaydet
                    </Button>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </Layout>
  );
}
