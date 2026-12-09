/**
 * AdminZiyaretciMesajlari — Landing sayfasından gelen ziyaretçi iletilerinin
 * yönetim paneli. Liste, Okundu işaretle, Sil.
 */
import React, { useEffect, useState, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import Layout from '@/components/Layout';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { toast } from 'sonner';
import {
  Mail, User, Clock, Check, Trash2, Search, MessageSquare, Loader2, Inbox, ExternalLink, Send, Reply, ChevronDown, CheckCircle2
} from 'lucide-react';
import api from '@/utils/api';

const formatDT = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric' })
       + ' ' + d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
};

export default function AdminZiyaretciMesajlari() {
  const [mesajlar, setMesajlar] = useState([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [filter, setFilter] = useState('all'); // all / unread / read / replied
  const [replyOpenId, setReplyOpenId] = useState(null);
  const [replyText, setReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [mailConfigured, setMailConfigured] = useState(true);
  const [expandedHistory, setExpandedHistory] = useState({});
  const [highlightId, setHighlightId] = useState(null);
  const cardRefs = useRef({});
  const location = useLocation();

  const load = async () => {
    setLoading(true);
    try {
      const r = await api.get('/admin/mesajlar');
      setMesajlar(Array.isArray(r.data) ? r.data : []);
    } catch (e) {
      toast.error(e.response?.data?.detail || 'Mesajlar yüklenemedi');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    api.get('/admin/mesajlar/mail-config')
      .then((r) => setMailConfigured(!!r.data?.configured))
      .catch(() => setMailConfigured(false));
  }, []);

  // Deep-link: bell'den ?mesaj=<id> geldiyse ilgili karta scroll + highlight
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const mid = params.get('mesaj');
    if (!mid || loading) return;
    setHighlightId(mid);
    setFilter('all');
    setQ('');
    const timer = setTimeout(() => {
      const el = cardRefs.current[mid];
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 150);
    const clearTimer = setTimeout(() => setHighlightId(null), 4000);
    return () => { clearTimeout(timer); clearTimeout(clearTimer); };
  }, [location.search, loading, mesajlar.length]);

  const openReply = (m) => {
    setReplyOpenId(m.id);
    setReplyText('');
  };

  const closeReply = () => {
    setReplyOpenId(null);
    setReplyText('');
  };

  const sendReply = async (m) => {
    const text = replyText.trim();
    if (!text) return toast.error('Lütfen bir yanıt metni yazın.');
    setSendingReply(true);
    try {
      await api.post(`/admin/mesajlar/${m.id}/yanitla`, { yanit: text });
      toast.success(`Yanıt ${m.email} adresine gönderildi.`);
      closeReply();
      await load();
    } catch (err) {
      const status = err.response?.status;
      const detail = err.response?.data?.detail || 'Yanıt gönderilemedi.';
      if (status === 503) {
        toast.error(detail);
        setMailConfigured(false);
      } else {
        toast.error(detail);
      }
    } finally {
      setSendingReply(false);
    }
  };

  const markRead = async (id) => {
    setBusyId(id);
    try {
      await api.put(`/admin/mesajlar/${id}/okundu`);
      setMesajlar((prev) => prev.map((m) => (m.id === id ? { ...m, okundu: true } : m)));
      toast.success('Okundu olarak işaretlendi');
    } catch (e) {
      toast.error('İşaretlenemedi');
    } finally {
      setBusyId(null);
    }
  };

  const del = async (id) => {
    if (!window.confirm('Bu iletiyi silmek istediğinize emin misiniz?')) return;
    setBusyId(id);
    try {
      await api.delete(`/admin/mesajlar/${id}`);
      setMesajlar((prev) => prev.filter((m) => m.id !== id));
      toast.success('İleti silindi');
    } catch (e) {
      toast.error('Silinemedi');
    } finally {
      setBusyId(null);
    }
  };

  const filtered = mesajlar
    .filter((m) => {
      if (filter === 'unread') return !m.okundu;
      if (filter === 'read') return m.okundu;
      if (filter === 'replied') return m.yanitlandi;
      return true;
    })
    .filter((m) => {
      if (!q.trim()) return true;
      const s = q.toLowerCase();
      return (
        (m.ad_soyad || '').toLowerCase().includes(s) ||
        (m.email || '').toLowerCase().includes(s) ||
        (m.mesaj || '').toLowerCase().includes(s)
      );
    });

  const unreadCount = mesajlar.filter((m) => !m.okundu).length;
  const repliedCount = mesajlar.filter((m) => m.yanitlandi).length;

  return (
    <Layout>
      <div className="px-4 py-6 max-w-6xl mx-auto">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-teal-500 to-cyan-600 flex items-center justify-center text-white shadow-md">
              <Inbox className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-slate-800">Ziyaretçi Mesajları</h1>
              <p className="text-sm text-slate-500">
                Landing sayfasından gelen iletiler
                {unreadCount > 0 && (
                  <span className="ml-2 inline-flex items-center gap-1 text-red-600 font-medium">
                    · {unreadCount} okunmamış
                  </span>
                )}
              </p>
            </div>
          </div>
        </div>

        {/* Filters */}
        <Card className="mb-4 shadow-sm">
          <CardContent className="p-4 flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <Input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Ad, e-posta veya mesajda ara..."
                className="pl-9 h-10"
                data-testid="mesaj-search-input"
              />
            </div>
            <div className="flex gap-2 max-md:flex-wrap">
              {[
                { key: 'all', label: 'Tümü' },
                { key: 'unread', label: `Okunmamış${unreadCount > 0 ? ` (${unreadCount})` : ''}` },
                { key: 'read', label: 'Okunmuş' },
                { key: 'replied', label: `Yanıtlanan${repliedCount > 0 ? ` (${repliedCount})` : ''}` },
              ].map((opt) => (
                <Button
                  key={opt.key}
                  size="sm"
                  variant={filter === opt.key ? 'default' : 'outline'}
                  onClick={() => setFilter(opt.key)}
                  className={filter === opt.key ? 'bg-teal-600 hover:bg-teal-700' : ''}
                  data-testid={`mesaj-filter-${opt.key}`}
                >
                  {opt.label}
                </Button>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* List */}
        {loading ? (
          <div className="flex items-center justify-center py-16 text-slate-500">
            <Loader2 className="h-6 w-6 animate-spin mr-2" /> Yükleniyor…
          </div>
        ) : filtered.length === 0 ? (
          <Card className="shadow-sm">
            <CardContent className="py-16 flex flex-col items-center text-slate-500">
              <MessageSquare className="h-10 w-10 mb-2 text-slate-300" />
              <p>{mesajlar.length === 0 ? 'Henüz ileti bulunmuyor.' : 'Filtreye uygun ileti yok.'}</p>
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-3" data-testid="mesajlar-list">
            {filtered.map((m) => (
              <Card
                key={m.id}
                ref={(el) => { if (el) cardRefs.current[m.id] = el; }}
                className={`shadow-sm border-l-4 transition-all ${
                  highlightId === m.id ? 'ring-2 ring-teal-400 ring-offset-2' : ''
                } ${m.yanitlandi ? 'border-l-emerald-500 bg-emerald-50/30' : m.okundu ? 'border-l-slate-300' : 'border-l-teal-500 bg-teal-50/30'}`}
                data-testid={`mesaj-card-${m.id}`}
              >
                <CardContent className="p-4">
                  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 mb-1.5">
                        <div className="flex items-center gap-1.5 text-slate-800 font-semibold">
                          <User className="h-4 w-4 text-slate-500" />
                          <span data-testid={`mesaj-adsoyad-${m.id}`}>{m.ad_soyad}</span>
                        </div>
                        {/* Durum etiketi */}
                        {!m.okundu && (
                          <Badge className="bg-red-500 hover:bg-red-500 text-white text-[10px] py-0 px-1.5" data-testid={`mesaj-status-unread-${m.id}`}>
                            OKUNMADI
                          </Badge>
                        )}
                        {m.okundu && !m.yanitlandi && (
                          <Badge className="bg-slate-500 hover:bg-slate-500 text-white text-[10px] py-0 px-1.5" data-testid={`mesaj-status-read-${m.id}`}>
                            OKUNDU
                          </Badge>
                        )}
                        {m.yanitlandi && (
                          <Badge className="bg-emerald-600 hover:bg-emerald-600 text-white text-[10px] py-0 px-1.5" data-testid={`mesaj-status-replied-${m.id}`}>
                            <CheckCircle2 className="h-3 w-3 mr-0.5" /> YANITLANDI
                          </Badge>
                        )}
                        <a
                          href={`mailto:${m.email}`}
                          className="flex items-center gap-1 text-sm text-teal-700 hover:underline"
                          data-testid={`mesaj-email-${m.id}`}
                        >
                          <Mail className="h-3.5 w-3.5" /> {m.email}
                          <ExternalLink className="h-3 w-3 opacity-60" />
                        </a>
                        <div className="flex items-center gap-1 text-xs text-slate-500 ml-auto" data-testid={`mesaj-date-${m.id}`}>
                          <Clock className="h-3.5 w-3.5" />
                          {formatDT(m.created_at)}
                        </div>
                      </div>
                      <p className="text-slate-700 whitespace-pre-wrap leading-relaxed text-sm">
                        {m.mesaj}
                      </p>

                      {/* Reply history */}
                      {Array.isArray(m.yanitlar) && m.yanitlar.length > 0 && (
                        <div className="mt-3">
                          <button
                            type="button"
                            className="flex items-center gap-1 text-xs font-medium text-emerald-700 hover:text-emerald-800"
                            onClick={() =>
                              setExpandedHistory((prev) => ({ ...prev, [m.id]: !prev[m.id] }))
                            }
                            data-testid={`mesaj-history-toggle-${m.id}`}
                          >
                            <ChevronDown
                              className={`h-3.5 w-3.5 transition-transform ${expandedHistory[m.id] ? 'rotate-180' : ''}`}
                            />
                            {m.yanitlar.length} yanıt gönderildi
                          </button>
                          {expandedHistory[m.id] && (
                            <div className="mt-2 space-y-2" data-testid={`mesaj-history-${m.id}`}>
                              {m.yanitlar.map((y, idx) => (
                                <div
                                  key={idx}
                                  className="bg-emerald-50 border-l-2 border-emerald-400 rounded p-2.5 text-xs"
                                >
                                  <div className="flex items-center justify-between text-emerald-900 font-semibold mb-1">
                                    <span>{y.gonderen_username || 'Admin'}</span>
                                    <span className="font-normal text-emerald-700">{formatDT(y.sent_at)}</span>
                                  </div>
                                  <div className="text-slate-700 whitespace-pre-wrap">{y.yanit_metni}</div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Inline reply composer */}
                      {replyOpenId === m.id && (
                        <div className="mt-3 border border-teal-200 rounded-lg bg-white p-3" data-testid={`mesaj-reply-composer-${m.id}`}>
                          <div className="text-xs text-slate-600 mb-1.5">
                            <strong>{m.email}</strong> adresine e-posta ile yanıt gönderilecek.
                          </div>
                          <textarea
                            value={replyText}
                            onChange={(e) => setReplyText(e.target.value)}
                            placeholder="Yanıt metninizi yazın..."
                            rows={4}
                            maxLength={4000}
                            className="w-full rounded-md border border-slate-300 focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-200 p-2.5 text-sm resize-y"
                            data-testid={`mesaj-reply-textarea-${m.id}`}
                          />
                          <div className="flex items-center justify-between mt-2">
                            <span className="text-[11px] text-slate-500">{replyText.length}/4000</span>
                            <div className="flex gap-2">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={closeReply}
                                disabled={sendingReply}
                              >
                                İptal
                              </Button>
                              <Button
                                size="sm"
                                onClick={() => sendReply(m)}
                                disabled={sendingReply || !replyText.trim()}
                                className="bg-teal-600 hover:bg-teal-700 text-white"
                                data-testid={`mesaj-reply-send-${m.id}`}
                              >
                                {sendingReply ? (
                                  <Loader2 className="h-4 w-4 animate-spin mr-1" />
                                ) : (
                                  <Send className="h-4 w-4 mr-1" />
                                )}
                                Yanıtı Gönder
                              </Button>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                    <div className="flex sm:flex-col gap-2 sm:min-w-[140px]">
                      <Button
                        size="sm"
                        onClick={() => (replyOpenId === m.id ? closeReply() : openReply(m))}
                        disabled={!mailConfigured}
                        title={mailConfigured ? 'E-posta ile yanıtla' : 'SMTP yapılandırılmamış — .env dosyasına SMTP bilgilerini girin.'}
                        className="bg-teal-600 hover:bg-teal-700 text-white flex-1 disabled:opacity-60"
                        data-testid={`mesaj-reply-toggle-${m.id}`}
                      >
                        <Reply className="h-4 w-4 mr-1" />
                        {replyOpenId === m.id ? 'Kapat' : 'Yanıtla'}
                      </Button>
                      {!m.okundu && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => markRead(m.id)}
                          disabled={busyId === m.id}
                          className="border-emerald-500 text-emerald-700 hover:bg-emerald-50 flex-1"
                          data-testid={`mesaj-mark-read-${m.id}`}
                        >
                          {busyId === m.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4 mr-1" />}
                          Okundu
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => del(m.id)}
                        disabled={busyId === m.id}
                        className="border-red-500 text-red-700 hover:bg-red-50 flex-1"
                        data-testid={`mesaj-delete-${m.id}`}
                      >
                        <Trash2 className="h-4 w-4 mr-1" />
                        Sil
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>
    </Layout>
  );
}
