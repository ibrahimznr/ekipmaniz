import React, { useEffect, useState } from 'react';
import Layout from '@/components/Layout';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from 'sonner';
import { Facebook, Instagram, Save, Loader2, Share2, ExternalLink } from 'lucide-react';
import api from '@/utils/api';

const XIcon = ({ className = '' }) => (
  <svg viewBox="0 0 24 24" className={className} fill="currentColor" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path d="M18.244 2H21.5l-7.51 8.585L23 22h-6.803l-5.322-6.966L4.8 22H1.545l8.03-9.18L1 2h6.914l4.815 6.372L18.244 2Zm-1.191 18h1.884L7.05 4H5.03l12.023 16Z" />
  </svg>
);

const FIELDS = [
  { key: 'facebook',  label: 'Facebook',    Icon: Facebook,  hint: 'https://facebook.com/ekipmaniz' },
  { key: 'instagram', label: 'Instagram',   Icon: Instagram, hint: 'https://instagram.com/ekipmaniz' },
  { key: 'x',         label: 'X (Twitter)', Icon: XIcon,     hint: 'https://x.com/ekipmaniz' },
];

export default function SocialLinksAdminPage() {
  const [links, setLinks] = useState({ facebook: '', instagram: '', x: '' });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const r = await api.get('/ayarlar/social-links');
        setLinks({ facebook: r.data?.facebook || '', instagram: r.data?.instagram || '', x: r.data?.x || '' });
      } catch (e) {
        toast.error(e?.response?.data?.detail || 'Bağlantılar yüklenemedi');
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const handleSave = async () => {
    try {
      setSaving(true);
      const r = await api.put('/ayarlar/social-links', links);
      setLinks(r.data?.value || links);
      toast.success('Sosyal bağlantılar güncellendi');
    } catch (e) {
      toast.error(e?.response?.data?.detail || 'Kaydedilemedi');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Layout>
      <div className="max-w-2xl mx-auto space-y-6" data-testid="social-links-admin-page">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-800 flex items-center gap-2">
            <Share2 className="h-7 w-7 text-blue-600" />
            Sosyal Medya Bağlantıları
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Buraya girdiğiniz bağlantılar, giriş (login) sayfasında ziyaretçi mesaj kutusunun altında ikon olarak görünecek. Boş bırakılan platform ikonu gösterilmez.
          </p>
        </div>

        <Card>
          <CardContent className="p-5 space-y-5">
            {loading ? (
              <div className="flex items-center justify-center py-8 text-slate-400">
                <Loader2 className="h-6 w-6 animate-spin" />
              </div>
            ) : (
              <>
                {FIELDS.map(({ key, label, Icon, hint }) => (
                  <div key={key} className="space-y-2">
                    <Label htmlFor={`social-${key}`} className="flex items-center gap-2 font-medium text-slate-700">
                      <Icon className="h-4 w-4 text-blue-600" />
                      {label}
                      {links[key] && (
                        <a href={links[key]} target="_blank" rel="noopener noreferrer" className="ml-auto text-xs text-blue-600 hover:underline inline-flex items-center gap-1">
                          Önizle <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </Label>
                    <Input
                      id={`social-${key}`}
                      type="url"
                      placeholder={hint}
                      value={links[key]}
                      onChange={(e) => setLinks((l) => ({ ...l, [key]: e.target.value }))}
                      data-testid={`social-${key}-input`}
                    />
                    <p className="text-xs text-slate-400">Boş bırakırsanız bu ikon giriş sayfasında görünmez.</p>
                  </div>
                ))}

                <div className="flex justify-end pt-2">
                  <Button
                    onClick={handleSave}
                    disabled={saving}
                    className="bg-blue-600 hover:bg-blue-700"
                    data-testid="social-links-save-btn"
                  >
                    {saving ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Save className="h-4 w-4 mr-2" />}
                    Kaydet
                  </Button>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </Layout>
  );
}
