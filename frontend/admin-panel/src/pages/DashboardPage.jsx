import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AlertTriangle, Download, IndianRupee, Mail, Package, ShoppingBag, Users } from 'lucide-react';
import { useApiQuery, useApiMutation } from '../hooks/useApi';
import { download, post } from '../services/api';
import { Badge, Card, EmptyState, ErrorState, PageHeader, Skeleton, Stat } from '../components/ui';
import { assetUrl, formatDate, formatINR, formatNumber, humanize } from '../utils/format';
import { useAuthStore } from '../store/authStore';
import { toast } from '../store/toastStore';

const RANGES = [['today', 'Today'], ['yesterday', 'Yesterday'], ['7d', 'Last 7 days'], ['30d', 'Last 30 days'], ['90d', 'Last 90 days'], ['custom', 'Custom']];
const BAR_COLORS = ['#4f46e5', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#14b8a6', '#64748b'];
const pct = (n) => `${(n * 100).toFixed(1)}%`;

export default function DashboardPage() {
  const user = useAuthStore((s) => s.user);
  const [range, setRange] = useState('30d');
  const [custom, setCustom] = useState({ from: '', to: '' });
  const params = range === 'custom' ? { range, ...custom } : { range };
  const enabled = range !== 'custom' || Boolean(custom.from && custom.to);
  const q = useApiQuery('dashboard', '/admin/dashboard', params, { enabled });
  const canReports = user?.permissions?.includes('reports:read');
  const emailReport = useApiMutation(() => post('/admin/reports/sales/email', params), { success: 'Report is being generated and will be emailed to you' });

  const d = q.data?.data;
  const k = d?.kpis;
  return (
    <div>
      <PageHeader title="Dashboard" description={d ? `${d.range.label} · ${formatDate(d.range.from)} – ${formatDate(d.range.to)}` : 'Store performance'} actions={(
        <>
          <label className="sr-only" htmlFor="range">Date range</label>
          <select id="range" className="input w-auto" value={range} onChange={(e) => setRange(e.target.value)}>
            {RANGES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          {range === 'custom' && (
            <>
              <input type="date" aria-label="From" className="input w-auto" value={custom.from} onChange={(e) => setCustom({ ...custom, from: e.target.value })} />
              <input type="date" aria-label="To" className="input w-auto" value={custom.to} onChange={(e) => setCustom({ ...custom, to: e.target.value })} />
            </>
          )}
          {canReports && (
            <>
              <button type="button" className="btn-secondary" onClick={() => download('/admin/reports/sales.csv', params, `sales-${range}.csv`).catch(() => toast.error('Download failed'))}><Download className="h-4 w-4" />CSV</button>
              <button type="button" className="btn-secondary" disabled={emailReport.isPending} onClick={() => emailReport.mutate()}><Mail className="h-4 w-4" />Email report</button>
            </>
          )}
        </>
      )} />

      {!enabled && <EmptyState title="Pick a date range" description="Choose both start and end dates for a custom range." />}
      {q.isError && <ErrorState error={q.error} onRetry={q.refetch} />}
      {q.isLoading && enabled && <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">{Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-24" />)}</div>}

      {d && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Stat label="Revenue" value={formatINR(k.revenue)} sub={`Net ${formatINR(k.netRevenue)} · refunds ${formatINR(k.refunds)}`} icon={IndianRupee} />
            <Stat label="Orders" value={formatNumber(k.totalOrders)} sub={`${formatNumber(k.paidOrders)} paid / COD`} icon={ShoppingBag} />
            <Stat label="Avg. order value" value={formatINR(k.averageOrderValue)} icon={IndianRupee} />
            <Stat label="Customers" value={formatNumber(k.totalCustomers)} sub={`${formatNumber(k.newCustomers)} new in range`} icon={Users} />
            <Stat label="Products" value={formatNumber(k.totalProducts)} sub={`${formatNumber(k.activeProducts)} active`} icon={Package} />
            <Stat label="Low stock" value={formatNumber(k.lowStockProducts)} sub={`${formatNumber(k.outOfStockProducts)} out of stock`} icon={AlertTriangle} />
            <Stat label="Pending fulfilment" value={formatNumber(k.pendingOrders)} sub="pending → packed" />
            <Stat label="Cancelled / returned" value={`${formatNumber(k.cancelledOrders)} / ${formatNumber(k.returnedOrders)}`} />
          </div>

          <div className="grid gap-5 lg:grid-cols-3">
            <Card title="Revenue by date" className="lg:col-span-2">
              {d.revenueByDate.some((r) => r.revenue > 0) ? (
                <div className="h-72" role="img" aria-label="Revenue by date chart">
                  <ResponsiveContainer>
                    <AreaChart data={d.revenueByDate.map((r) => ({ ...r, rupees: r.revenue / 100 }))} margin={{ left: 8, right: 8 }}>
                      <defs><linearGradient id="rev" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#6366f1" stopOpacity={0.35} /><stop offset="1" stopColor="#6366f1" stopOpacity={0} /></linearGradient></defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="date" tick={{ fontSize: 11 }} tickFormatter={(v) => v.slice(5)} />
                      <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => `₹${v >= 1000 ? `${Math.round(v / 1000)}k` : v}`} width={56} />
                      <Tooltip formatter={(v, n) => (n === 'rupees' ? [`₹${Number(v).toLocaleString('en-IN')}`, 'Revenue'] : [v, 'Orders'])} />
                      <Area type="monotone" dataKey="rupees" stroke="#4f46e5" fill="url(#rev)" strokeWidth={2} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              ) : <EmptyState title="No revenue in this range" />}
            </Card>
            <Card title="Orders by status">
              {d.ordersByStatus.length ? (
                <div className="h-72">
                  <ResponsiveContainer>
                    <BarChart data={d.ordersByStatus} layout="vertical" margin={{ left: 24 }}>
                      <XAxis type="number" hide />
                      <YAxis type="category" dataKey="status" tickFormatter={humanize} tick={{ fontSize: 11 }} width={110} />
                      <Tooltip labelFormatter={humanize} />
                      <Bar dataKey="count" radius={[0, 4, 4, 0]}>{d.ordersByStatus.map((_, i) => <Cell key={i} fill={BAR_COLORS[i % BAR_COLORS.length]} />)}</Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : <EmptyState title="No orders in this range" />}
            </Card>
          </div>

          {d.conversion && (
            <Card title="Conversion (first-party tracking)">
              <div className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
                <div><p className="text-slate-500">Sessions viewing products</p><p className="text-lg font-semibold">{formatNumber(d.conversion.sessionsViewingProducts)}</p></div>
                <div><p className="text-slate-500">View → cart</p><p className="text-lg font-semibold">{pct(d.conversion.viewToCartRate)}</p></div>
                <div><p className="text-slate-500">Cart → purchase</p><p className="text-lg font-semibold">{pct(d.conversion.cartToPurchaseRate)}</p></div>
                <div><p className="text-slate-500">Searches · voice · AI chats</p><p className="text-lg font-semibold">{formatNumber(d.conversion.searches)} · {formatNumber(d.conversion.voiceCommands)} · {formatNumber(d.conversion.aiConversations)}</p></div>
              </div>
            </Card>
          )}

          <div className="grid gap-5 lg:grid-cols-2">
            <Card title="Best-selling products" bodyClass="p-0">
              {d.bestSellers.length ? (
                <ul className="divide-y divide-slate-100">
                  {d.bestSellers.map((b) => (
                    <li key={b.productId} className="flex items-center gap-3 px-4 py-2.5">
                      <img src={assetUrl(b.image)} alt="" className="h-10 w-10 rounded object-cover" />
                      <span className="flex-1 truncate text-sm">{b.name}</span>
                      <span className="text-sm text-slate-500">{b.units} sold</span>
                      <span className="w-24 text-right text-sm font-medium">{formatINR(b.revenue)}</span>
                    </li>
                  ))}
                </ul>
              ) : <EmptyState title="No sales yet" />}
            </Card>
            <Card title="Top categories">
              {d.topCategories.length ? (
                <div className="h-64">
                  <ResponsiveContainer>
                    <BarChart data={d.topCategories.map((c) => ({ ...c, rupees: c.revenue / 100 }))}>
                      <XAxis dataKey="name" tick={{ fontSize: 10 }} interval={0} angle={-15} textAnchor="end" height={50} />
                      <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => `₹${Math.round(v / 1000)}k`} />
                      <Tooltip formatter={(v) => [`₹${Number(v).toLocaleString('en-IN')}`, 'Revenue']} />
                      <Bar dataKey="rupees" fill="#4f46e5" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : <EmptyState title="No category sales yet" />}
            </Card>
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <Card title="Recent orders" bodyClass="p-0" actions={<Link to="/orders" className="text-sm text-brand-600 hover:underline">View all</Link>}>
              <ul className="divide-y divide-slate-100">
                {d.recentOrders.map((o) => (
                  <li key={o._id}><Link to={`/orders/${o._id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-slate-50">
                    <span className="font-mono text-xs">{o.orderNumber}</span>
                    <span className="flex-1 truncate text-sm text-slate-500">{o.user?.name || o.guestEmail || 'Guest'}</span>
                    <Badge status={o.status} />
                    <span className="w-20 text-right text-sm font-medium">{formatINR(o.pricing?.total)}</span>
                  </Link></li>
                ))}
              </ul>
            </Card>
            <Card title="Recent customers" bodyClass="p-0" actions={<Link to="/customers" className="text-sm text-brand-600 hover:underline">View all</Link>}>
              <ul className="divide-y divide-slate-100">
                {d.recentCustomers.map((c) => (
                  <li key={c._id}><Link to={`/customers/${c._id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-slate-50">
                    <span className="flex-1 truncate text-sm">{c.name}<span className="block text-xs text-slate-400">{c.email}</span></span>
                    <span className="text-xs text-slate-500">{formatDate(c.createdAt)}</span>
                    <span className="w-20 text-right text-sm">{formatINR(c.totalSpent)}</span>
                  </Link></li>
                ))}
              </ul>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
