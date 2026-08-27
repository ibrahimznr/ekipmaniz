import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Facebook, Instagram } from 'lucide-react';

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;

/** X (Twitter) resmi ikonu — lucide'de bulunmadığı için inline SVG. */
const XIcon = ({ className = '' }) => (
  <svg viewBox="0 0 24 24" className={className} fill="currentColor" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path d="M18.244 2H21.5l-7.51 8.585L23 22h-6.803l-5.322-6.966L4.8 22H1.545l8.03-9.18L1 2h6.914l4.815 6.372L18.244 2Zm-1.191 18h1.884L7.05 4H5.03l12.023 16Z" />
  </svg>
);

const ITEMS = [
  { key: 'facebook',  label: 'Facebook',  Icon: Facebook,  hover: 'hover:text-[#1877F2]' },
  { key: 'instagram', label: 'Instagram', Icon: Instagram, hover: 'hover:text-[#E1306C]' },
  { key: 'x',         label: 'X (Twitter)', Icon: XIcon,   hover: 'hover:text-black' },
];

export default function SocialLinksBar() {
  const [links, setLinks] = useState({ facebook: '', instagram: '', x: '' });

  useEffect(() => {
    let mounted = true;
    axios.get(`${API}/ayarlar/social-links`)
      .then((r) => { if (mounted) setLinks(r.data || {}); })
      .catch(() => { /* sessiz geç — public endpoint hata verirse ikonları gizle */ });
    return () => { mounted = false; };
  }, []);

  const active = ITEMS.filter((it) => !!links?.[it.key]);
  if (active.length === 0) return null;

  return (
    <div className="w-full flex justify-center items-center py-4" data-testid="social-links-bar">
      <div className="flex items-center gap-6">
        {active.map(({ key, label, Icon, hover }) => (
          <a
            key={key}
            href={links[key]}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={label}
            title={label}
            className={`text-slate-500 ${hover} transition-colors`}
            data-testid={`social-${key}-link`}
          >
            <Icon className="h-6 w-6" />
          </a>
        ))}
      </div>
    </div>
  );
}
