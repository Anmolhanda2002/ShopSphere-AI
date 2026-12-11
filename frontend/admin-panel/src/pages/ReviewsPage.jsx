import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Flag, Star, X } from 'lucide-react';
import { useApiQuery, useApiMutation } from '../hooks/useApi';
import { patch } from '../services/api';
import { Badge, EmptyState, PageHeader, Pagination, QueryState, Tabs } from '../components/ui';
import { assetUrl, compact, formatDate } from '../utils/format';

export default function ReviewsPage() {
  const [status, setStatus] = useState('pending');
  const [reported, setReported] = useState(false);
  const [page, setPage] = useState(1);
  const q = useApiQuery('reviews', '/admin/reviews', compact({ status, reported: reported ? 'true' : undefined, page }));
  const moderate = useApiMutation(({ id, status: s }) => patch(`/admin/reviews/${id}`, { status: s }), { invalidate: ['reviews'] });
  return (
    <div>
      <PageHeader title="Reviews" description="Approved reviews update product ratings immediately" actions={<label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={reported} onChange={(e) => { setReported(e.target.checked); setPage(1); }} />Reported only</label>} />
      <Tabs value={status} onChange={(v) => { setStatus(v); setPage(1); }} tabs={[{ value: 'pending', label: 'Pending' }, { value: 'approved', label: 'Approved' }, { value: 'rejected', label: 'Rejected' }, { value: 'all', label: 'All' }]} />
      <div className="card">
        <QueryState query={q} isEmpty={(d) => !d.data.length} empty={<EmptyState title="No reviews to show" />}>
          {(d) => (
            <>
              <ul className="divide-y divide-slate-100">
                {d.data.map((r) => (
                  <li key={r._id} className="flex flex-col gap-2 p-4 sm:flex-row">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="flex" aria-label={`${r.rating} out of 5 stars`}>{Array.from({ length: 5 }).map((_, i) => <Star key={i} className={`h-4 w-4 ${i < r.rating ? 'fill-amber-400 text-amber-400' : 'text-slate-300'}`} aria-hidden="true" />)}</span>
                        <span className="font-medium">{r.title}</span>
                        <Badge status={r.status} />
                        {r.isVerifiedPurchase && <Badge tone="green">Verified purchase</Badge>}
                        {r.reportCount > 0 && <Badge tone="red"><Flag className="mr-1 h-3 w-3" />{r.reportCount} report(s)</Badge>}
                      </div>
                      <p className="mt-1 text-sm text-slate-700">{r.body}</p>
                      {r.images?.length > 0 && <div className="mt-2 flex gap-2">{r.images.map((src) => <img key={src} src={assetUrl(src)} alt="Review" className="h-14 w-14 rounded object-cover" />)}</div>}
                      {r.reports?.length > 0 && <p className="mt-1 text-xs text-red-600">Reasons: {r.reports.map((x) => x.reason).join('; ')}</p>}
                      <p className="mt-1 text-xs text-slate-400">{r.user?.name} · {formatDate(r.createdAt)} · on <Link className="text-brand-600 hover:underline" to={`/products/${r.product?._id}`}>{r.product?.name}</Link></p>
                    </div>
                    <div className="flex gap-2 sm:flex-col">
                      {r.status !== 'approved' && <button type="button" className="btn-secondary text-xs" onClick={() => moderate.mutate({ id: r._id, status: 'approved' })}><Check className="h-3.5 w-3.5" />Approve</button>}
                      {r.status !== 'rejected' && <button type="button" className="btn-secondary text-xs text-red-600" onClick={() => moderate.mutate({ id: r._id, status: 'rejected' })}><X className="h-3.5 w-3.5" />Reject</button>}
                    </div>
                  </li>
                ))}
              </ul>
              <Pagination pagination={d.pagination} onPage={setPage} />
            </>
          )}
        </QueryState>
      </div>
    </div>
  );
}
