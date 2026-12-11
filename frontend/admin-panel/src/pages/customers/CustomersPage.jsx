import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApiQuery } from '../../hooks/useApi';
import { useUrlState, cleanParams } from '../../hooks/useUrlState';
import { useDebounce } from '../../hooks/useDebounce';
import DataTable from '../../components/DataTable';
import { Badge, PageHeader } from '../../components/ui';
import { formatDate, formatINR } from '../../utils/format';

export default function CustomersPage() {
  const navigate = useNavigate();
  const [f, setF] = useUrlState({ page: '1', status: '', sort: 'newest', q: '' });
  const [search, setSearch] = useState(f.q);
  const q = useDebounce(search);
  const query = useApiQuery('customers', '/admin/customers', cleanParams({ ...f, q, limit: 25 }));
  const columns = useMemo(() => [
    { header: 'Customer', cell: ({ row: { original: c } }) => <div><p className="font-medium">{c.name}</p><p className="text-xs text-slate-400">{c.email}</p></div> },
    { header: 'Phone', cell: ({ row }) => row.original.phone || '—' },
    { header: 'Orders', cell: ({ row }) => row.original.orderCount },
    { header: 'Total spent', cell: ({ row }) => formatINR(row.original.totalSpent) },
    { header: 'Joined', cell: ({ row }) => formatDate(row.original.createdAt) },
    { header: 'Last login', cell: ({ row }) => formatDate(row.original.lastLoginAt) },
    { header: 'Status', cell: ({ row: { original: c } }) => <div className="flex gap-1"><Badge status={c.status} />{!c.emailVerified && <Badge tone="amber">Unverified</Badge>}</div> },
  ], []);
  return (
    <div>
      <PageHeader title="Customers" />
      <div className="card">
        <div className="flex flex-wrap gap-2 border-b border-slate-100 p-3">
          <input className="input max-w-xs" aria-label="Search customers" placeholder="Name, email or phone…" value={search} onChange={(e) => { setSearch(e.target.value); setF({ q: e.target.value }); }} />
          <select className="input w-auto" aria-label="Status" value={f.status} onChange={(e) => setF({ status: e.target.value })}><option value="">All</option><option value="active">Active</option><option value="blocked">Blocked</option></select>
          <select className="input w-auto" aria-label="Sort" value={f.sort} onChange={(e) => setF({ sort: e.target.value })}><option value="newest">Newest</option><option value="spend">Top spenders</option><option value="orders">Most orders</option><option value="name">Name</option></select>
        </div>
        <DataTable columns={columns} query={query} onPage={(page) => setF({ page }, { resetPage: false })} onRowClick={(c) => navigate(`/customers/${c._id}`)} emptyTitle="No customers found" />
      </div>
    </div>
  );
}
