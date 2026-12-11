import { useEffect, useRef } from 'react';
import { AlertTriangle, ChevronLeft, ChevronRight, Loader2, Minus, PackageOpen, Plus, Star, X } from 'lucide-react';
import { formatPrice } from '../../utils/format';

export function Spinner({ className = 'h-5 w-5' }) {
  return <Loader2 className={`animate-spin text-brand-600 ${className}`} aria-hidden="true" />;
}

export function PageLoader({ label = 'Loading…' }) {
  return (
    <div className="flex min-h-[40vh] items-center justify-center gap-2 text-sm text-slate-500" role="status">
      <Spinner /> {label}
    </div>
  );
}

export function Skeleton({ className = '' }) {
  return <div className={`animate-pulse rounded-lg bg-slate-200/70 ${className}`} aria-hidden="true" />;
}

export function ProductCardSkeleton() {
  return (
    <div className="space-y-3">
      <Skeleton className="aspect-[4/5] w-full rounded-xl" />
      <Skeleton className="h-3 w-1/3" />
      <Skeleton className="h-4 w-4/5" />
      <Skeleton className="h-4 w-1/2" />
    </div>
  );
}

export function EmptyState({ icon: Icon = PackageOpen, title, description, action }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-slate-50/60 px-6 py-14 text-center">
      <Icon className="h-10 w-10 text-slate-400" aria-hidden="true" />
      <h3 className="mt-3 text-base font-semibold text-slate-800">{title}</h3>
      {description && <p className="mt-1 max-w-md text-sm text-slate-500">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function ErrorState({ title = 'Something went wrong', message, onRetry }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-red-200 bg-red-50 px-6 py-10 text-center" role="alert">
      <AlertTriangle className="h-8 w-8 text-red-500" aria-hidden="true" />
      <h3 className="mt-2 font-semibold text-red-800">{title}</h3>
      {message && <p className="mt-1 text-sm text-red-700">{message}</p>}
      {onRetry && <button type="button" className="btn-secondary mt-4" onClick={onRetry}>Try again</button>}
    </div>
  );
}

const TONES = {
  slate: 'bg-slate-100 text-slate-700', green: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20', red: 'bg-red-50 text-red-700',
  amber: 'bg-amber-50 text-amber-800', blue: 'bg-sky-50 text-sky-700', indigo: 'bg-brand-50 text-brand-700', orange: 'bg-orange-50 text-orange-700',
};
export function Badge({ tone = 'slate', children, className = '' }) {
  return <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${TONES[tone] || TONES.slate} ${className}`}>{children}</span>;
}

export function Stars({ value = 0, size = 'h-4 w-4', className = '' }) {
  const rounded = Math.round(Number(value) * 2) / 2;
  return (
    <span className={`inline-flex items-center ${className}`} aria-label={`${Number(value).toFixed(1)} out of 5 stars`} role="img">
      {[1, 2, 3, 4, 5].map((i) => (
        <Star key={i} aria-hidden="true" className={`${size} ${i <= rounded ? 'fill-amber-400 text-amber-400' : i - 0.5 === rounded ? 'fill-amber-200 text-amber-400' : 'fill-slate-200 text-slate-200'}`} />
      ))}
    </span>
  );
}

export function RatingPill({ rating, count }) {
  if (!count) return <span className="text-xs text-slate-400">No ratings yet</span>;
  return (
    <span className="inline-flex items-center gap-1 text-xs text-slate-600">
      <span className="inline-flex items-center gap-0.5 rounded bg-emerald-600 px-1.5 py-0.5 font-semibold text-white">
        {Number(rating).toFixed(1)} <Star className="h-3 w-3 fill-white" aria-hidden="true" />
      </span>
      <span>({count.toLocaleString('en-IN')})</span>
    </span>
  );
}

export function Price({ price, compareAtPrice, discountPercent, size = 'md' }) {
  const big = size === 'lg';
  const showMrp = compareAtPrice && compareAtPrice > price;
  return (
    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
      <span className={`font-semibold text-slate-900 ${big ? 'text-3xl' : 'text-base'}`}>{formatPrice(price)}</span>
      {showMrp && <span className={`text-slate-400 line-through ${big ? 'text-lg' : 'text-sm'}`}><span className="sr-only">MRP </span>{formatPrice(compareAtPrice)}</span>}
      {showMrp && discountPercent > 0 && <span className={`font-semibold text-accent-600 ${big ? 'text-lg' : 'text-sm'}`}>{discountPercent}% off</span>}
    </div>
  );
}

export function QuantityStepper({ value, min = 1, max = 10, onChange, disabled, label = 'Quantity' }) {
  return (
    <div className="inline-flex items-center rounded-lg border border-slate-300 bg-white" role="group" aria-label={label}>
      <button type="button" className="p-2 text-slate-600 hover:bg-slate-50 disabled:opacity-40" onClick={() => onChange(value - 1)} disabled={disabled || value <= min} aria-label="Decrease quantity"><Minus className="h-4 w-4" /></button>
      <span className="w-9 text-center text-sm font-medium" aria-live="polite">{value}</span>
      <button type="button" className="p-2 text-slate-600 hover:bg-slate-50 disabled:opacity-40" onClick={() => onChange(value + 1)} disabled={disabled || value >= max} aria-label="Increase quantity"><Plus className="h-4 w-4" /></button>
    </div>
  );
}

export function Pagination({ page, totalPages, onChange }) {
  if (!totalPages || totalPages <= 1) return null;
  const pages = [];
  const start = Math.max(1, page - 2);
  const end = Math.min(totalPages, page + 2);
  for (let i = start; i <= end; i += 1) pages.push(i);
  const btn = 'inline-flex h-9 min-w-9 items-center justify-center rounded-lg border px-3 text-sm';
  return (
    <nav className="flex flex-wrap items-center justify-center gap-1.5" aria-label="Pagination">
      <button type="button" className={`${btn} border-slate-300 bg-white disabled:opacity-40`} disabled={page <= 1} onClick={() => onChange(page - 1)} aria-label="Previous page"><ChevronLeft className="h-4 w-4" /></button>
      {start > 1 && <><button type="button" className={`${btn} border-slate-300 bg-white`} onClick={() => onChange(1)}>1</button>{start > 2 && <span className="px-1 text-slate-400">…</span>}</>}
      {pages.map((p) => (
        <button key={p} type="button" aria-current={p === page ? 'page' : undefined} className={`${btn} ${p === page ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-300 bg-white hover:bg-slate-50'}`} onClick={() => onChange(p)}>{p}</button>
      ))}
      {end < totalPages && <>{end < totalPages - 1 && <span className="px-1 text-slate-400">…</span>}<button type="button" className={`${btn} border-slate-300 bg-white`} onClick={() => onChange(totalPages)}>{totalPages}</button></>}
      <button type="button" className={`${btn} border-slate-300 bg-white disabled:opacity-40`} disabled={page >= totalPages} onClick={() => onChange(page + 1)} aria-label="Next page"><ChevronRight className="h-4 w-4" /></button>
    </nav>
  );
}

/** Accessible modal dialog: focus moves in, Escape closes, focus is restored on close. */
export function Modal({ open, onClose, title, children, size = 'max-w-lg', labelledBy }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const prev = document.activeElement;
    const onKey = (e) => { if (e.key === 'Escape') onClose?.(); };
    document.addEventListener('keydown', onKey);
    const t = setTimeout(() => ref.current?.querySelector('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')?.focus(), 30);
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); clearTimeout(t); document.body.style.overflow = ''; prev?.focus?.(); };
  }, [open, onClose]);
  if (!open) return null;
  const titleId = labelledBy || 'modal-title';
  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-slate-900/50 p-0 sm:items-center sm:p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={title ? titleId : undefined} className={`max-h-[92vh] w-full ${size} animate-fadeIn overflow-y-auto rounded-t-2xl bg-white shadow-xl sm:rounded-2xl`}>
        {title && (
          <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-100 bg-white px-5 py-3.5">
            <h2 id={titleId} className="text-base font-semibold text-slate-900">{title}</h2>
            <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100" aria-label="Close dialog"><X className="h-5 w-5" /></button>
          </div>
        )}
        {children}
      </div>
    </div>
  );
}

export function ConfirmDialog({ open, title = 'Are you sure?', message, confirmLabel = 'Confirm', cancelLabel = 'Cancel', danger, busy, onConfirm, onCancel, children }) {
  return (
    <Modal open={open} onClose={onCancel} title={title} size="max-w-md">
      <div className="space-y-4 p-5">
        {message && <p className="text-sm text-slate-600">{message}</p>}
        {children}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onCancel} disabled={busy}>{cancelLabel}</button>
          <button type="button" className={danger ? 'btn-danger' : 'btn-primary'} onClick={onConfirm} disabled={busy}>{busy && <Spinner className="h-4 w-4 text-white" />}{confirmLabel}</button>
        </div>
      </div>
    </Modal>
  );
}

export function SectionHeading({ title, subtitle, action }) {
  return (
    <div className="mb-5 flex items-end justify-between gap-4">
      <div>
        <h2 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">{title}</h2>
        {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

export function Field({ label, error, children, hint, id }) {
  return (
    <div>
      {label && <label htmlFor={id} className="label">{label}</label>}
      {children}
      {hint && !error && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
      {error && <p className="mt-1 text-xs text-red-600" role="alert">{error}</p>}
    </div>
  );
}
