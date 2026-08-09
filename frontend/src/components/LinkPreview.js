import React from 'react';
import { Link as LinkIcon, ExternalLink } from 'lucide-react';

/**
 * Basit link önizleme kutusu — favicon + hostname + gerçek URL.
 * Server-side unfurl olmadığı için görsel/başlık scrapelenmez;
 * uygulama içi minimal, güvenli ve tıklanabilir bir preview kartı gösterir.
 */
export default function LinkPreview({ url, className = '' }) {
  if (!url) return null;
  let host = url;
  let path = '';
  try {
    const u = new URL(url);
    host = u.hostname.replace(/^www\./, '');
    path = (u.pathname + (u.search || '')).replace(/\/$/, '');
  } catch (_) {
    // ignore parse errors — göster olduğu gibi
  }
  const favicon = `https://www.google.com/s2/favicons?domain=${host}&sz=64`;

  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className={`group flex items-center gap-3 rounded-lg border border-slate-200 bg-white hover:border-blue-400 hover:shadow-sm transition-all px-3 py-2.5 ${className}`}
      data-testid="link-preview-card"
    >
      <div className="shrink-0 w-10 h-10 rounded-md bg-slate-50 border border-slate-100 flex items-center justify-center overflow-hidden">
        <img
          src={favicon}
          alt=""
          className="w-6 h-6 object-contain"
          onError={(e) => { e.currentTarget.style.display = 'none'; }}
        />
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-xs text-slate-500 flex items-center gap-1">
          <LinkIcon className="h-3 w-3" />
          <span className="truncate">{host}</span>
        </div>
        <div className="text-sm font-medium text-blue-700 group-hover:text-blue-800 truncate">
          {path || url}
        </div>
      </div>
      <ExternalLink className="h-4 w-4 text-slate-400 group-hover:text-blue-600 shrink-0" />
    </a>
  );
}
