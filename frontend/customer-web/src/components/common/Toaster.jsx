import { CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { useUiStore } from '../../store/uiStore';

const ICON = { success: CheckCircle2, error: XCircle, info: Info };
const TONE = { success: 'text-emerald-600', error: 'text-red-600', info: 'text-brand-600' };

export default function Toaster() {
  const toasts = useUiStore((s) => s.toasts);
  const dismiss = useUiStore((s) => s.dismissToast);
  return (
    <div className="pointer-events-none fixed inset-x-0 top-3 z-[90] flex flex-col items-center gap-2 px-3 sm:items-end sm:pr-5" aria-live="polite" aria-atomic="false">
      {toasts.map((t) => {
        const Icon = ICON[t.type] || Info;
        return (
          <div key={t.id} role={t.type === 'error' ? 'alert' : 'status'} className="pointer-events-auto flex w-full max-w-sm animate-fadeIn items-start gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm shadow-lg">
            <Icon className={`mt-0.5 h-5 w-5 shrink-0 ${TONE[t.type]}`} aria-hidden="true" />
            <p className="flex-1 text-slate-700">{t.message}</p>
            <button type="button" onClick={() => dismiss(t.id)} className="text-slate-400 hover:text-slate-600" aria-label="Dismiss notification"><X className="h-4 w-4" /></button>
          </div>
        );
      })}
    </div>
  );
}
