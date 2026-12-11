import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Package } from 'lucide-react';
import { orderApi } from '../../services/api';
import { ORDER_STATUS_LABELS, ORDER_STATUS_TONE } from '../../constants';
import { errorMessage, formatDate, formatPrice, imageUrl } from '../../utils/format';
import { Badge, EmptyState, ErrorState, Pagination, Skeleton } from '../../components/common/ui';

export default function OrdersPage() {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const params = { page, limit: 10, ...(status ? { status } : {}) };
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['account', 'orders', params], queryFn: () => orderApi.list(params), placeholderData: (p) => p });
  useEffect(() => { document.title = 'My orders — ShopSphere'; }, []);
  const orders = data?.data || [];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-slate-900">My orders</h2>
        <label className="flex items-center gap-2 text-sm text-slate-600">Status
          <select className="input w-auto py-1.5" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            <option value="">All</option>
            {Object.entries(ORDER_STATUS_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </label>
      </div>
      {isLoading && Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-28" />)}
      {error && <ErrorState message={errorMessage(error)} onRetry={refetch} />}
      {!isLoading && !error && !orders.length && <EmptyState icon={Package} title={status ? 'No orders with this status' : 'No orders yet'} action={<Link to="/products" className="btn-primary">Start shopping</Link>} />}
      <ul className="space-y-3">
        {orders.map((o) => (
          <li key={o._id}>
            <Link to={`/account/orders/${o._id}`} className="card block p-4 hover:border-brand-300">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div><p className="font-semibold text-slate-900">Order {o.orderNumber}</p><p className="text-xs text-slate-500">Placed {formatDate(o.createdAt)} · {o.items.length} item{o.items.length > 1 ? 's' : ''}</p></div>
                <div className="flex items-center gap-3"><Badge tone={ORDER_STATUS_TONE[o.status]}>{ORDER_STATUS_LABELS[o.status] || o.status}</Badge><span className="font-semibold">{formatPrice(o.pricing.total)}</span></div>
              </div>
              <div className="mt-3 flex gap-2">
                {o.items.slice(0, 5).map((it) => <img key={it._id} src={imageUrl(it.image)} alt={it.name} className="h-14 w-12 rounded-md bg-slate-100 object-cover" loading="lazy" />)}
                {o.items.length > 5 && <span className="self-center text-xs text-slate-500">+{o.items.length - 5}</span>}
              </div>
            </Link>
          </li>
        ))}
      </ul>
      <Pagination page={page} totalPages={data?.pagination?.totalPages} onChange={setPage} />
    </div>
  );
}
