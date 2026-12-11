import { Check, Circle, XCircle } from 'lucide-react';
import { ORDER_STATUS_LABELS } from '../../constants';
import { formatDateTime } from '../../utils/format';

/** Timeline from GET /orders/:id/tracking (real backend steps and history). */
export default function OrderTimeline({ tracking }) {
  if (!tracking) return null;
  const steps = tracking.steps || [];
  return (
    <div>
      {tracking.exception && (
        <p className="mb-4 flex items-center gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700"><XCircle className="h-4 w-4" aria-hidden="true" />{ORDER_STATUS_LABELS[tracking.exception.status] || tracking.exception.status || 'Exception'}{tracking.exception.reason ? ` — ${tracking.exception.reason}` : ''}{tracking.exception.at ? ` (${formatDateTime(tracking.exception.at)})` : ''}</p>
      )}
      <ol className="relative space-y-5 border-l-2 border-slate-200 pl-6">
        {steps.map((s) => (
          <li key={s.status} className="relative">
            <span className={`absolute -left-[33px] flex h-6 w-6 items-center justify-center rounded-full ${s.completed ? 'bg-emerald-600 text-white' : 'border-2 border-slate-300 bg-white text-slate-300'}`} aria-hidden="true">
              {s.completed ? <Check className="h-3.5 w-3.5" /> : <Circle className="h-2 w-2 fill-current" />}
            </span>
            <p className={`text-sm font-medium ${s.completed ? 'text-slate-900' : 'text-slate-400'}`}>{ORDER_STATUS_LABELS[s.status] || s.status}<span className="sr-only">{s.completed ? ' (completed)' : ' (pending)'}</span></p>
            {s.at && <p className="text-xs text-slate-500">{formatDateTime(s.at)}</p>}
          </li>
        ))}
      </ol>
      {(tracking.tracking?.carrier || tracking.estimatedDelivery) && (
        <div className="mt-5 rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
          {tracking.tracking?.carrier && <p>Courier: <strong>{tracking.tracking.carrier}</strong>{tracking.tracking.trackingNumber ? ` · Tracking no. ${tracking.tracking.trackingNumber}` : ''}</p>}
          {tracking.estimatedDelivery && <p>Estimated delivery: <strong>{new Date(tracking.estimatedDelivery).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}</strong></p>}
        </div>
      )}
    </div>
  );
}
