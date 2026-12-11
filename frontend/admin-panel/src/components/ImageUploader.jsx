import { useRef, useState } from 'react';
import { ImagePlus, Trash2, ArrowLeft, ArrowRight } from 'lucide-react';
import { upload } from '../services/api';
import { toast } from '../store/toastStore';
import { assetUrl, errorMessage } from '../utils/format';
import { Spinner } from './ui';

/**
 * Multi-image uploader. Uploads to the admin upload endpoint (multipart field "images") and
 * returns stored URLs. `value` is [{ url, alt }].
 */
export default function ImageUploader({ value = [], onChange, endpoint = '/admin/uploads/images', folder = 'products', multiple = true, max = 15 }) {
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  const onFiles = async (files) => {
    if (!files.length) return;
    setBusy(true);
    try {
      const res = await upload(`${endpoint}?folder=${folder}`, 'images', [...files].slice(0, max - value.length));
      const added = res.data.map((f) => ({ url: f.url, alt: '' }));
      onChange(multiple ? [...value, ...added] : added.slice(0, 1));
      toast.success(`${added.length} image(s) uploaded`);
    } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); if (input.current) input.current.value = ''; }
  };
  const move = (i, d) => { const a = [...value]; [a[i], a[i + d]] = [a[i + d], a[i]]; onChange(a); };
  return (
    <div>
      <div className="flex flex-wrap gap-3">
        {value.map((img, i) => (
          <figure key={`${img.url}-${i}`} className="group relative h-24 w-24 overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
            <img src={assetUrl(img.url)} alt={img.alt || `Image ${i + 1}`} className="h-full w-full object-cover" />
            {i === 0 && multiple && <span className="absolute left-1 top-1 rounded bg-brand-600 px-1 text-[10px] text-white">Main</span>}
            <div className="absolute inset-x-0 bottom-0 flex justify-between bg-white/90 p-0.5 opacity-0 transition group-hover:opacity-100 group-focus-within:opacity-100">
              <button type="button" aria-label="Move left" disabled={i === 0} onClick={() => move(i, -1)} className="p-0.5 disabled:opacity-30"><ArrowLeft className="h-3.5 w-3.5" /></button>
              <button type="button" aria-label="Remove image" onClick={() => onChange(value.filter((_, j) => j !== i))} className="p-0.5 text-red-600"><Trash2 className="h-3.5 w-3.5" /></button>
              <button type="button" aria-label="Move right" disabled={i === value.length - 1} onClick={() => move(i, 1)} className="p-0.5 disabled:opacity-30"><ArrowRight className="h-3.5 w-3.5" /></button>
            </div>
          </figure>
        ))}
        {(multiple || !value.length) && value.length < max && (
          <button type="button" onClick={() => input.current?.click()} disabled={busy}
            className="flex h-24 w-24 flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed border-slate-300 text-xs text-slate-500 hover:border-brand-500 hover:text-brand-600">
            {busy ? <Spinner /> : <ImagePlus className="h-5 w-5" aria-hidden="true" />}
            {busy ? 'Uploading' : 'Upload'}
          </button>
        )}
      </div>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp,image/gif" multiple={multiple} className="hidden" aria-label="Upload images" onChange={(e) => onFiles(e.target.files)} />
      <p className="mt-1 text-xs text-slate-400">JPG, PNG, WebP or GIF up to 5 MB each.</p>
    </div>
  );
}
