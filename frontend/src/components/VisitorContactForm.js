/**
 * VisitorContactForm - Landing/Login sayfası alt bölümünde ziyaretçi iletişim formu.
 * Ad Soyad + Email + Mesaj (max 250 char, canlı sayaç). POST /api/public/mesaj.
 */
import React, { useState } from 'react';
import axios from 'axios';
import { toast } from 'sonner';
import { Send, Loader2, MessageCircle, User, Mail, ChevronDown } from 'lucide-react';

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;
const MAX_MSG = 250;

const isValidEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);

export default function VisitorContactForm() {
  const [adSoyad, setAdSoyad] = useState('');
  const [email, setEmail] = useState('');
  const [mesaj, setMesaj] = useState('');
  const [loading, setLoading] = useState(false);
  // Başlığa tıklanınca açılır; kapalıyken yalnız ince bir başlık çubuğu görünür
  const [acik, setAcik] = useState(false);

  const remaining = MAX_MSG - mesaj.length;

  const handleSubmit = async (e) => {
    e.preventDefault();
    const ad = adSoyad.trim();
    const em = email.trim();
    const ms = mesaj.trim();
    if (!ad || ad.length < 2) return toast.error('Lütfen adınızı ve soyadınızı girin.');
    if (!isValidEmail(em)) return toast.error('Geçerli bir e-posta adresi girin.');
    if (!ms) return toast.error('Lütfen bir mesaj yazın.');
    if (ms.length > MAX_MSG) return toast.error(`Mesaj en fazla ${MAX_MSG} karakter olabilir.`);

    setLoading(true);
    try {
      await axios.post(`${API}/public/mesaj`, { ad_soyad: ad, email: em, mesaj: ms });
      toast.success('İletiniz başarıyla alındı, teşekkür ederiz!');
      setAdSoyad(''); setEmail(''); setMesaj('');
    } catch (err) {
      if (err.response?.status === 429) {
        toast.error(err.response.data?.detail || 'Çok sık mesaj gönderdiniz.');
      } else {
        const detail = err.response?.data?.detail;
        const first = Array.isArray(detail) ? detail[0]?.msg : detail;
        toast.error(first || 'İleti gönderilemedi. Lütfen tekrar deneyin.');
      }
    } finally {
      setLoading(false);
    }
  };

  const overLimit = mesaj.length > MAX_MSG;

  const GIRDI = 'w-full h-10 rounded-lg bg-white text-slate-800 placeholder-slate-400 border-0 focus:outline-none focus:ring-2 focus:ring-white/70 text-sm';

  return (
    <section
      className="w-full bg-gradient-to-br from-cyan-700 via-teal-700 to-emerald-700 py-3 px-4 sm:px-8"
      data-testid="visitor-contact-form-section"
    >
      <div className="max-w-2xl mx-auto">
        <button
          type="button"
          onClick={() => setAcik((v) => !v)}
          aria-expanded={acik}
          aria-controls="ziyaretci-iletisim-formu"
          className="w-full flex items-center gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70 transition-colors"
          data-testid="visitor-contact-toggle"
        >
          <span className="w-8 h-8 shrink-0 rounded-lg bg-white/15 flex items-center justify-center">
            <MessageCircle className="h-4 w-4 text-white" />
          </span>
          <span className="flex-1 min-w-0">
            <span className="block text-white text-base font-bold">İletişime Geçin</span>
            <span className="block text-teal-100 text-xs truncate">Görüşleriniz, demo talepleriniz için bize yazın</span>
          </span>
          <ChevronDown className={`h-5 w-5 shrink-0 text-white transition-transform duration-200 ${acik ? 'rotate-180' : ''}`} aria-hidden="true" />
        </button>

        {acik && (
          <div id="ziyaretci-iletisim-formu" className="pt-3 pb-1">
            <form
              onSubmit={handleSubmit}
              className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 bg-white/10 backdrop-blur-sm rounded-xl p-3 border border-white/20"
              data-testid="visitor-contact-form"
            >
              <div className="relative">
                <User className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={adSoyad}
                  onChange={(e) => setAdSoyad(e.target.value)}
                  placeholder="Ad Soyad"
                  maxLength={100}
                  required
                  autoFocus
                  className={`${GIRDI} pl-9 pr-3`}
                  data-testid="visitor-contact-adsoyad"
                />
              </div>
              <div className="relative">
                <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="E-posta"
                  required
                  className={`${GIRDI} pl-9 pr-3`}
                  data-testid="visitor-contact-email"
                />
              </div>
              <div className="sm:col-span-2">
                <textarea
                  value={mesaj}
                  onChange={(e) => setMesaj(e.target.value.slice(0, MAX_MSG + 20))}
                  placeholder="Görüş veya iletiniz"
                  rows={3}
                  className={`${GIRDI} h-auto px-3 py-2 resize-none`}
                  data-testid="visitor-contact-mesaj"
                />
              </div>
              <div className="sm:col-span-2 flex items-center justify-between gap-3">
                <span
                  className={`text-xs font-medium ${overLimit ? 'text-red-200' : 'text-teal-100'}`}
                  data-testid="visitor-contact-counter"
                >
                  {mesaj.length}/{MAX_MSG}
                </span>
                <button
                  type="submit"
                  disabled={loading || overLimit}
                  className="h-10 px-5 flex items-center justify-center gap-2 rounded-lg bg-white text-teal-700 font-semibold text-sm hover:bg-slate-50 hover:shadow-md active:scale-[0.98] transition-all disabled:opacity-60 disabled:cursor-not-allowed"
                  data-testid="visitor-contact-submit"
                >
                  {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : (<><Send className="h-4 w-4" />Gönder</>)}
                </button>
              </div>
            </form>
            <p className="text-teal-100 text-xs mt-2 opacity-80">
              İletiniz doğrudan Ekipmanİz yönetimine ulaşır. En kısa sürede size dönüş yapılır.
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
