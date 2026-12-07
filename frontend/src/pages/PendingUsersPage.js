import React, { useEffect, useMemo, useState } from 'react';
import Layout from '@/components/Layout';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { toast } from 'sonner';
import {
  UserCheck, UserX, Loader2, Search, AlertTriangle, Shield,
  Building2, Mail, Phone, MapPin, Calendar,
} from 'lucide-react';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import api from '@/utils/api';
import SilmeTalepleriPanel from '@/components/admin/SilmeTalepleriPanel';

function formatDate(iso) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' });
  } catch { return iso; }
}

export default function PendingUsersPage() {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [rejectDialog, setRejectDialog] = useState(null); // user object
  const [confirmText, setConfirmText] = useState('');

  const load = async () => {
    try {
      setLoading(true);
      const res = await api.get('/auth/admin/pending-users');
      setUsers(res.data?.users || []);
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Bekleyen kullanıcılar yüklenemedi');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const filtered = useMemo(() => {
    const term = q.trim().toLocaleLowerCase('tr');
    if (!term) return users;
    return users.filter((u) => {
      const hay = `${u.username} ${u.email} ${u.firma_adi || ''} ${u.ad || ''} ${u.soyad || ''}`.toLocaleLowerCase('tr');
      return hay.includes(term);
    });
  }, [users, q]);

  const handleApprove = async (u) => {
    try {
      setBusyId(u.id);
      await api.post(`/auth/admin/pending-users/${u.id}/approve`);
      toast.success(`${u.username} onaylandı — kullanıcı artık giriş yapabilir`);
      setUsers((prev) => prev.filter((x) => x.id !== u.id));
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Onaylama başarısız');
    } finally {
      setBusyId(null);
    }
  };

  const openRejectDialog = (u) => {
    setConfirmText('');
    setRejectDialog(u);
  };

  const handleReject = async () => {
    if (!rejectDialog) return;
    if (confirmText.trim().toUpperCase() !== 'REDDET') {
      toast.error('Onay için "REDDET" yazmalısınız');
      return;
    }
    try {
      setBusyId(rejectDialog.id);
      const res = await api.delete(`/auth/admin/pending-users/${rejectDialog.id}/reject`);
      const rc = res.data?.reject_count || 0;
      const blocked = res.data?.auto_blocked;
      toast.success(
        blocked
          ? `${rejectDialog.email} 3 kez reddedildi — sonraki kayıt denemeleri otomatik engellenecek`
          : `${rejectDialog.username} reddedildi ve hesap silindi (ret sayısı: ${rc}/3)`
      );
      setUsers((prev) => prev.filter((x) => x.id !== rejectDialog.id));
      setRejectDialog(null);
      setConfirmText('');
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Reddetme başarısız');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Layout>
      <div className="space-y-6" data-testid="pending-users-page">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-800 flex items-center gap-2">
              <Shield className="h-7 w-7 text-amber-600" />
              Kullanıcı Onayları
            </h1>
            <p className="text-sm text-slate-500 mt-1">
              Yeni kayıt olan kullanıcıları onaylayın veya reddedin. Reddedilenler silinir; aynı email 3 kez reddedilirse ilerideki kayıt denemeleri otomatik engellenir.
            </p>
          </div>
          <Badge variant="secondary" className="text-sm px-3 py-1" data-testid="pending-users-count">
            {users.length} onay bekliyor
          </Badge>
        </div>

        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
          <Input
            placeholder="Kullanıcı adı, email veya firma ara…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="pl-9"
            data-testid="pending-search-input"
          />
        </div>

        <Card>
          <CardContent className="p-0">
            {loading ? (
              <div className="p-12 flex flex-col items-center justify-center text-slate-500 gap-2">
                <Loader2 className="h-6 w-6 animate-spin" />
                <span>Yükleniyor…</span>
              </div>
            ) : filtered.length === 0 ? (
              <div className="p-12 text-center text-slate-500 flex flex-col items-center gap-2" data-testid="pending-empty-state">
                <UserCheck className="h-10 w-10 text-slate-300" />
                <p className="font-medium">Onay bekleyen kullanıcı yok</p>
                <p className="text-sm">Şu anda tüm kayıt talepleri işleme alınmış durumda.</p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {filtered.map((u) => {
                  const busy = busyId === u.id;
                  const full = [u.ad, u.soyad].filter(Boolean).join(' ') || u.username;
                  return (
                    <div key={u.id} className="p-4 sm:p-5" data-testid={`pending-row-${u.id}`}>
                      <div className="flex flex-col md:flex-row md:items-start gap-4 md:gap-6">
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <div className="w-10 h-10 rounded-full bg-gradient-to-br from-blue-500 to-blue-700 flex items-center justify-center text-white font-bold shrink-0">
                              {(u.ad?.[0] || u.username?.[0] || '?').toUpperCase()}
                            </div>
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-800 truncate">{full}</div>
                              <div className="text-xs text-slate-500 truncate">@{u.username}</div>
                            </div>
                          </div>
                          <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
                            <div className="flex items-center gap-2 text-slate-600"><Mail className="h-3.5 w-3.5 text-slate-400" /><span className="truncate">{u.email}</span></div>
                            <div className="flex items-center gap-2 text-slate-600"><Building2 className="h-3.5 w-3.5 text-slate-400" /><span className="truncate">{u.firma_adi || '—'}</span></div>
                            {u.telefon && <div className="flex items-center gap-2 text-slate-600"><Phone className="h-3.5 w-3.5 text-slate-400" /><span>{u.telefon}</span></div>}
                            {u.sehir && <div className="flex items-center gap-2 text-slate-600"><MapPin className="h-3.5 w-3.5 text-slate-400" /><span>{u.sehir}</span></div>}
                            <div className="flex items-center gap-2 text-slate-600 sm:col-span-2"><Calendar className="h-3.5 w-3.5 text-slate-400" /><span>Talep: {formatDate(u.approval_requested_at || u.created_at)}</span></div>
                          </div>
                        </div>
                        <div className="flex gap-2 md:flex-col md:min-w-[10rem]">
                          <Button
                            onClick={() => handleApprove(u)}
                            disabled={busy}
                            className="bg-emerald-600 hover:bg-emerald-700 flex-1"
                            data-testid={`approve-btn-${u.id}`}
                          >
                            {busy ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <UserCheck className="h-4 w-4 mr-2" />}
                            Onayla
                          </Button>
                          <Button
                            onClick={() => openRejectDialog(u)}
                            disabled={busy}
                            variant="outline"
                            className="border-red-300 text-red-700 hover:bg-red-50 flex-1"
                            data-testid={`reject-btn-${u.id}`}
                          >
                            <UserX className="h-4 w-4 mr-2" />
                            Reddet
                          </Button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
        <SilmeTalepleriPanel />
      </div>

      {/* Reject Confirmation */}
      <AlertDialog open={!!rejectDialog} onOpenChange={(o) => { if (!o) { setRejectDialog(null); setConfirmText(''); } }}>
        <AlertDialogContent data-testid="reject-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-red-700">
              <AlertTriangle className="h-5 w-5" />
              Kayıt Talebini Reddet
            </AlertDialogTitle>
            <AlertDialogDescription>
              <span className="block mb-2">
                <strong className="text-slate-800">{rejectDialog?.username}</strong> ({rejectDialog?.email}) kullanıcısının kayıt talebi <strong>reddedilecek</strong> ve hesabı sistemden silinecek.
              </span>
              <span className="block mt-2 text-slate-600 text-sm">
                <strong>Not:</strong> Aynı email adresi 3 kez reddedilirse ilerideki kayıt denemeleri sistem tarafından otomatik olarak engellenir.
              </span>
              <span className="block mt-3 text-slate-700 text-sm">
                Onaylamak için aşağıya <strong>REDDET</strong> yazın:
              </span>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <Input
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            placeholder="REDDET"
            autoFocus
            data-testid="reject-confirm-input"
          />
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="reject-cancel">Vazgeç</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleReject}
              disabled={confirmText.trim().toUpperCase() !== 'REDDET'}
              className="bg-red-600 hover:bg-red-700"
              data-testid="reject-confirm-btn"
            >
              Reddet ve Sil
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Layout>
  );
}
