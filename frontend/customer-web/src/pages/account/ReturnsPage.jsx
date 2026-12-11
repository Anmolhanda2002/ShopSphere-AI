import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { RotateCcw } from 'lucide-react';
import { orderApi } from '../../services/api';
import { errorMessage, formatDate, formatPrice, titleCase } from '../../utils/format';
import { Badge, EmptyState, ErrorState, PageLoader } from '../../components/common/ui';

const orderRef = (o) => (o && typeof o === 'object' ? o : { _id: o });

export default function ReturnsPage({ initialTab = 'returns' }) {
  const [tab, setTab] = useState(initialTab);
  const returns = useQuery({ queryKey: ['account', 'returns'], queryFn: orderApi.returns, enabled: tab === 'returns' });
  const refunds = useQuery({ queryKey: ['account', 'refunds'], queryFn: orderApi.refunds, enabled: tab === 'refunds' });
  useEffect(() => { setTab(initialTab); }, [initialTab]);
  useEffect(() => { document.title = 'Returns & refunds — ShopSphere'; }, []);
  const q = tab === 'returns' ? returns : refunds;
  return (
    <div className="space-y-4">
      <div className="flex gap-1 border-b border-slate-200" role="tablist">
        {[['returns', 'Returns'], ['refunds', 'Refunds']].map(([k, l]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`border-b-2 px-4 py-2.5 text-sm font-semibold ${tab === k ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500'}`}>{l}</button>
        ))}
      </div>
      {q.isLoading && <PageLoader />}
      {q.error && <ErrorState message={errorMessage(q.error)} onRetry={q.refetch} />}
      {q.data && !q.data.length && <EmptyState icon={RotateCcw} title={tab === 'returns' ? 'No return requests' : 'No refunds'} description={tab === 'returns' ? 'You can request a return from a delivered order within its return window.' : 'Refunds for cancelled or returned orders appear here.'} />}
      <ul className="space-y-3">
        {(q.data || []).map((r) => {
          const o = orderRef(r.order);
          return (
            <li key={r._id} className="card flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
              <div>
                <p className="font-semibold text-slate-900">{tab === 'returns' ? `Return — ${titleCase(r.reason)}` : `Refund of ${formatPrice(r.amount)}`}</p>
                <p className="text-slate-500">
                  {o.orderNumber ? <>Order <Link to={`/account/orders/${o._id}`} className="text-brand-600 hover:underline">{o.orderNumber}</Link> · </> : o._id ? <><Link to={`/account/orders/${o._id}`} className="text-brand-600 hover:underline">View order</Link> · </> : null}
                  {formatDate(r.createdAt)}{tab === 'returns' && r.refundAmount ? ` · Refund ${formatPrice(r.refundAmount)}` : ''}{tab === 'refunds' && r.method ? ` · ${titleCase(r.method)}` : ''}
                </p>
                {r.reason && tab === 'refunds' && <p className="text-xs text-slate-500">{r.reason}</p>}
              </div>
              <Badge tone={['rejected', 'failed'].includes(r.status) ? 'red' : ['processed', 'refunded', 'approved', 'received'].includes(r.status) ? 'green' : 'amber'}>{titleCase(r.status)}</Badge>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
