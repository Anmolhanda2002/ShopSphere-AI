import { useState } from 'react';
import { ImageOff } from 'lucide-react';
import { imageUrl } from '../../utils/format';

/** Consistent-aspect product image with lazy loading and a graceful fallback. */
export default function ProductImage({ src, alt, className = '', aspect = 'aspect-[4/5]', eager = false }) {
  const [failed, setFailed] = useState(false);
  const url = imageUrl(src);
  return (
    <div className={`relative overflow-hidden bg-slate-100 ${aspect} ${className}`}>
      {url && !failed ? (
        <img src={url} alt={alt || ''} loading={eager ? 'eager' : 'lazy'} decoding="async" onError={() => setFailed(true)} className="h-full w-full object-cover" />
      ) : (
        <div className="flex h-full w-full items-center justify-center text-slate-300"><ImageOff className="h-8 w-8" aria-hidden="true" /><span className="sr-only">{alt}</span></div>
      )}
    </div>
  );
}
