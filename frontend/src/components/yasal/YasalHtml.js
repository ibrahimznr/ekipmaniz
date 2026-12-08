import React, { useMemo } from 'react';
import DOMPurify from 'dompurify';

// Backend nh3 ile temizler; istemci tarafında DOMPurify ikinci savunma hattıdır.
const AYAR = {
  ALLOWED_TAGS: ['p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'h1', 'h2', 'h3', 'h4', 'ul', 'ol', 'li',
    'blockquote', 'a', 'hr', 'code', 'pre'],
  ALLOWED_ATTR: ['href', 'title', 'target', 'rel'],
};

export default function YasalHtml({ html, className = '' }) {
  const temiz = useMemo(() => DOMPurify.sanitize(html || '', AYAR), [html]);
  return (
    <div
      className={`yasal-icerik text-slate-700 leading-relaxed break-words ${className}`}
      // eslint-disable-next-line react/no-danger
      dangerouslySetInnerHTML={{ __html: temiz }}
    />
  );
}
