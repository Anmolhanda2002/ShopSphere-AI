import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Download } from 'lucide-react';
import { useApiQuery } from '../../hooks/useApi';
import { useUrlState, cleanParams } from '../../hooks/useUrlState';
import { useDebounce } from '../../hooks/useDebounce';
import { download } from '../../services/api';
import DataTable from '../../components/DataTable';
import { Badge, PageHeader } from '../../components/ui';
import { errorMessage, formatDate, formatINR, humanize } from '../../utils/format';
import { ORDER_STATUSES, PAYMENT_STATUSES } from '../../constants';
import { toast } from '../../store/toastStore';

export default function OrdersPage() {
  const navigate = useNavigate();
  const [f, setF] = useUrlState({ page: '1', status: '', paymentStatus: '', paymentMethod: '', from: '', to: '', q: '' });
  const [search, setSearch] = useState(f.q);
  const q = useDebounce(search);
  const params = cleanParams({ ...f, q, limit: 25, from: f.from ? new Date(f.from).toISOString() : '', to: f.to ? new Date(`${f.to}T23:59:59`).toISOString() : '' });
  const query = useApiQuery('orders', '/admin/orders', params);

  const columns = useMemo(() => [
    { header: 'Order', cell: ({ row: { original: o } }) => <span className="font-mono text-xs font-medium">{o.orderNumber}</span> },
    { header: 'Date', cell: ({ row }) => <span className="whitespace-nowrap text-slate-600">{formatDate(row.original.createdAt, true)}</span> },
    { header: 'Customer', cell: ({ row: { original: o } }) => <div className="min-w-[160px]"><p className="truncate">{o.user?.name || o.shippingAddress?.fullName}</p><p className="truncate text-xs text-slate-400">{o.user?.email || o.guestEmail}{!o.user && ' (guest)'}</p></div> },
    { header: 'Items', cell: ({ row }) => row.original.items?.reduce((s, i) => s + i.quantity, 0) },
    { header: 'Total', cell: ({ row }) => <span className="font-medium">{formatINR(row.original.pricing?.total)}</span> },
    { header: 'Payment', cell: ({ row: { original: o } }) => <div className="flex flex-col items-start gap-0.5"><Badge status={o.paymentStatus} /><span className="text-[11px] uppercase text-slate-400">{o.paymentMethod}</span></div> },
    { header: 'Status', cell: ({ row }) => <Badge status={row.original.status} /> },
  ], []);

  return (
    <div>
      <PageHeader title="Orders" actions={<button type="button" className="btn-secondary" onClick={() => download('/admin/orders/export.csv', params, 'orders.csv').catch((e) => toast.error(errorMessage(e)))}><Download className="h-4 w-4" />Export CSV</button>} />
      <div className="card">
        <div className="flex flex-wrap gap-2 border-b border-slate-100 p-3">
          <input className="input max-w-xs" aria-label="Search orders" placeholder="Order no., email, name, phone…" value={search} onChange={(e) => { setSearch(e.target.value); setF({ q: e.target.value }); }} />
          <select className="input w-auto" aria-label="Order status" value={f.status} onChange={(e) => setF({ status: e.target.value })}><option value="">All statuses</option>{ORDER_STATUSES.map((s) => <option key={s} value={s}>{humanize(s)}</option>)}</select>
          <select className="input w-auto" aria-label="Payment status" value={f.paymentStatus} onChange={(e) => setF({ paymentStatus: e.target.value })}><option value="">All payments</option>{PAYMENT_STATUSES.map((s) => <option key={s} value={s}>{humanize(s)}</option>)}</select>
          <select className="input w-auto" aria-label="Payment method" value={f.paymentMethod} onChange={(e) => setF({ paymentMethod: e.target.value })}><option value="">Any method</option><option value="online">Online</option><option value="cod">COD</option></select>
          <input type="date" className="input w-auto" aria-label="From date" value={f.from} onChange={(e) => setF({ from: e.target.value })} />
          <input type="date" className="input w-auto" aria-label="To date" value={f.to} onChange={(e) => setF({ to: e.target.value })} />
        </div>
        <DataTable columns={columns} query={query} onPage={(page) => setF({ page }, { resetPage: false })} onRowClick={(o) => navigate(`/orders/${o._id}`)} emptyTitle="No orders found" />
      </div>
    </div>
  );
}
