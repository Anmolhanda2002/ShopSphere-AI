import { CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { useToastStore } from '../store/toastStore';

const STYLE = { success: ['border-emerald-200', CheckCircle2, 'text-emerald-600'], error: ['border-red-200', XCircle, 'text-red-600'], info: ['border-sky-200', Info, 'text-sky-600'] };

export default function Toaster() {
  const { toasts, dismiss } = useToastStore();
  return (
    <div className="fixed bottom-4 right-4 z-[60] flex w-80 flex-col gap-2" aria-live="polite" role="status">
      {toasts.map((t) => {
        const [border, Icon, color] = STYLE[t.tone] || STYLE.info;
        return (
          <div key={t.id} className={`card flex items-start gap-2 border ${border} p-3 text-sm`}>
            <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${color}`} aria-hidden="true" />
            <p className="flex-1 text-slate-700">{t.message}</p>
            <button type="button" onClick={() => dismiss(t.id)} aria-label="Dismiss" className="text-slate-400 hover:text-slate-600"><X className="h-4 w-4" /></button>
          </div>
        );
      })}
    </div>
  );
}
