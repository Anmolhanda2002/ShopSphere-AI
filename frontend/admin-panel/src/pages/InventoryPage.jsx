import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Settings2, SlidersHorizontal } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useApiQuery, useApiMutation } from '../hooks/useApi';
import { useUrlState, cleanParams } from '../hooks/useUrlState';
import { useDebounce } from '../hooks/useDebounce';
import { post, put } from '../services/api';
import { getSocket } from '../services/socket';
import DataTable from '../components/DataTable';
import { Badge, Card, ErrorState, Field, Modal, PageHeader, Spinner, Stat, Tabs } from '../components/ui';
import { assetUrl, compact, formatDate, formatINR, formatNumber, humanize, toPaise } from '../utils/format';
import { useAuthStore } from '../store/authStore';

export default function InventoryPage() {
  const [tab, setTab] = useState('stock');
  return (
    <div>
      <PageHeader title="Inventory" description="Stock by variant, adjustments, history and reports" />
      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'stock', label: 'Stock' }, { value: 'alerts', label: 'Low / out of stock' }, { value: 'movements', label: 'Stock movements' }, { value: 'report', label: 'Report' }]} />
      {tab === 'stock' && <StockTab />}
      {tab === 'alerts' && <AlertsTab />}
      {tab === 'movements' && <MovementsTab />}
      {tab === 'report' && <ReportTab />}
    </div>
  );
}

function StockTab() {
  const canWrite = useAuthStore((s) => s.user?.permissions?.includes('inventory:write'));
  const [f, setF] = useUrlState({ page: '1', status: '', q: '' });
  const [search, setSearch] = useState(f.q);
  const q = useDebounce(search);
  const query = useApiQuery('inventory', '/admin/inventory', cleanParams({ ...f, q, limit: 50 }));
  const [adjusting, setAdjusting] = useState(null);
  const [meta, setMeta] = useState(null);
  const qc = useQueryClient();

  useEffect(() => {
    const s = getSocket();
    if (!s) return undefined;
    const onLow = () => qc.invalidateQueries({ queryKey: ['inventory'] });
    s.on('inventory:low-stock', onLow);
    return () => s.off('inventory:low-stock', onLow);
  }, [qc]);

  const columns = useMemo(() => [
    { header: 'Product / variant', cell: ({ row: { original: v } }) => (
      <div className="flex min-w-[220px] items-center gap-3">
        <img src={assetUrl(v.image)} alt="" className="h-9 w-9 rounded object-cover" />
        <div className="min-w-0"><Link to={`/products/${v.productId}`} className="block truncate font-medium hover:text-brand-700">{v.name}</Link>
          <p className="text-xs text-slate-500"><span className="font-mono">{v.variantSku}</span> {[v.size, v.color].filter(Boolean).join(' · ')}</p></div>
      </div>
    ) },
    { header: 'Stock', cell: ({ row: { original: v } }) => <span className={`text-base font-semibold ${v.stock === 0 ? 'text-red-600' : v.stock <= v.threshold ? 'text-amber-600' : ''}`}>{v.stock}</span> },
    { header: 'Status', cell: ({ row: { original: v } }) => (v.stock === 0 ? <Badge tone="red">Out of stock</Badge> : v.stock <= v.threshold ? <Badge tone="amber">Low</Badge> : <Badge tone="green">OK</Badge>) },
    { header: 'Threshold', cell: ({ row }) => row.original.threshold },
    { header: 'Warehouse', cell: ({ row }) => row.original.warehouse },
    { header: 'Supplier', cell: ({ row }) => <span className="text-slate-600">{row.original.supplier?.name || '—'}</span> },
    { header: 'Last restock', cell: ({ row }) => formatDate(row.original.lastRestockedAt) },
    { header: '', id: 'a', cell: ({ row: { original: v } }) => canWrite && (
      <div className="flex justify-end gap-1">
        <button type="button" className="btn-secondary text-xs" onClick={() => setAdjusting(v)}><SlidersHorizontal className="h-3.5 w-3.5" />Adjust</button>
        <button type="button" className="btn-ghost p-1.5" aria-label="Variant settings" onClick={() => setMeta(v)}><Settings2 className="h-4 w-4" /></button>
      </div>
    ) },
  ], [canWrite]);

  return (
    <div className="card">
      <div className="flex flex-wrap gap-2 border-b border-slate-100 p-3">
        <input className="input max-w-xs" aria-label="Search inventory" placeholder="Search product or SKU…" value={search} onChange={(e) => { setSearch(e.target.value); setF({ q: e.target.value }); }} />
        <select className="input w-auto" aria-label="Stock status" value={f.status} onChange={(e) => setF({ status: e.target.value })}><option value="">All variants</option><option value="low">Low stock</option><option value="out">Out of stock</option></select>
      </div>
      <DataTable columns={columns} query={query} onPage={(page) => setF({ page }, { resetPage: false })} emptyTitle="No variants match" />
      {adjusting && <AdjustModal v={adjusting} onClose={() => setAdjusting(null)} />}
      {meta && <MetaModal v={meta} onClose={() => setMeta(null)} />}
    </div>
  );
}

function AdjustModal({ v, onClose }) {
  const [form, setForm] = useState({ type: 'restock', delta: '', reason: '', reference: '', unitCost: '' });
  const save = useApiMutation((b) => post('/admin/inventory/adjust', b), { invalidate: ['inventory', 'products', 'movements'], onSuccess: onClose });
  const delta = Number(form.delta);
  const valid = Number.isInteger(delta) && delta !== 0 && form.reason.trim().length >= 3 && v.stock + delta >= 0;
  return (
    <Modal open title={`Adjust stock · ${v.variantSku}`} onClose={onClose} footer={<><button type="button" className="btn-secondary" onClick={onClose}>Cancel</button><button type="button" className="btn-primary" disabled={!valid || save.isPending} onClick={() => save.mutate(compact({ productId: v.productId, variantSku: v.variantSku, delta, type: form.type, reason: form.reason.trim(), reference: form.reference, unitCost: form.unitCost ? toPaise(form.unitCost) : undefined }))}>{save.isPending && <Spinner />}Apply</button></>}>
      <p className="mb-3 text-sm text-slate-600">Current stock: <b>{v.stock}</b>{Number.isInteger(delta) && delta !== 0 && <> → <b className={v.stock + delta < 0 ? 'text-red-600' : ''}>{v.stock + delta}</b></>}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Type">{(i) => <select id={i} className="input" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}><option value="restock">Restock</option><option value="purchase">Purchase (PO)</option><option value="adjustment">Adjustment</option></select>}</Field>
        <Field label="Quantity change" hint="Negative to reduce (e.g. -2 damaged)">{(i) => <input id={i} type="number" step="1" className="input" value={form.delta} onChange={(e) => setForm({ ...form, delta: e.target.value })} />}</Field>
        <Field label="Reason *" className="sm:col-span-2">{(i) => <input id={i} className="input" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />}</Field>
        <Field label="Reference (PO / invoice)">{(i) => <input id={i} className="input" value={form.reference} onChange={(e) => setForm({ ...form, reference: e.target.value })} />}</Field>
        <Field label="Unit cost (₹)">{(i) => <input id={i} type="number" step="0.01" className="input" value={form.unitCost} onChange={(e) => setForm({ ...form, unitCost: e.target.value })} />}</Field>
      </div>
    </Modal>
  );
}

function MetaModal({ v, onClose }) {
  const [form, setForm] = useState({ lowStockThreshold: v.threshold, warehouse: v.warehouse || 'MAIN-BLR', supplierName: v.supplier?.name || '', supplierContact: v.supplier?.contact || '', supplierEmail: v.supplier?.email || '', leadTimeDays: v.supplier?.leadTimeDays ?? '' });
  const save = useApiMutation((b) => put(`/admin/inventory/variants/${encodeURIComponent(v.variantSku)}`, b), { invalidate: ['inventory'], onSuccess: onClose });
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  return (
    <Modal open title={`Inventory settings · ${v.variantSku}`} onClose={onClose} footer={<><button type="button" className="btn-secondary" onClick={onClose}>Cancel</button><button type="button" className="btn-primary" disabled={save.isPending} onClick={() => save.mutate(compact({ lowStockThreshold: Number(form.lowStockThreshold), warehouse: form.warehouse, supplier: compact({ name: form.supplierName, contact: form.supplierContact, email: form.supplierEmail, leadTimeDays: form.leadTimeDays === '' ? undefined : Number(form.leadTimeDays) }) }))}>{save.isPending && <Spinner />}Save</button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Low-stock threshold">{(i) => <input id={i} type="number" min="0" className="input" value={form.lowStockThreshold} onChange={set('lowStockThreshold')} />}</Field>
        <Field label="Warehouse">{(i) => <input id={i} className="input" value={form.warehouse} onChange={set('warehouse')} />}</Field>
        <Field label="Supplier name">{(i) => <input id={i} className="input" value={form.supplierName} onChange={set('supplierName')} />}</Field>
        <Field label="Supplier contact">{(i) => <input id={i} className="input" value={form.supplierContact} onChange={set('supplierContact')} />}</Field>
        <Field label="Supplier email">{(i) => <input id={i} type="email" className="input" value={form.supplierEmail} onChange={set('supplierEmail')} />}</Field>
        <Field label="Lead time (days)">{(i) => <input id={i} type="number" min="0" className="input" value={form.leadTimeDays} onChange={set('leadTimeDays')} />}</Field>
      </div>
    </Modal>
  );
}

function MovementsTab() {
  const [f, setF] = useState({ type: '', variantSku: '', page: 1 });
  const sku = useDebounce(f.variantSku);
  const query = useApiQuery('movements', '/admin/inventory/movements', cleanParams({ type: f.type, variantSku: sku.toUpperCase(), page: f.page, limit: 50 }));
  const columns = useMemo(() => [
    { header: 'Date', cell: ({ row }) => formatDate(row.original.createdAt, true) },
    { header: 'Product', cell: ({ row }) => <span>{row.original.product?.name}<span className="block font-mono text-xs text-slate-400">{row.original.variantSku}</span></span> },
    { header: 'Type', cell: ({ row }) => <Badge tone={row.original.quantity > 0 ? 'green' : 'amber'}>{humanize(row.original.type)}</Badge> },
    { header: 'Change', cell: ({ row }) => <span className={row.original.quantity > 0 ? 'text-emerald-700' : 'text-red-600'}>{row.original.quantity > 0 ? '+' : ''}{row.original.quantity}</span> },
    { header: 'After', cell: ({ row }) => row.original.stockAfter ?? '—' },
    { header: 'Reason / ref', cell: ({ row }) => <span className="text-slate-600">{row.original.reason || '—'}{row.original.reference && <span className="block font-mono text-xs text-slate-400">{row.original.reference}</span>}</span> },
    { header: 'By', cell: ({ row }) => row.original.actor?.name || 'System' },
  ], []);
  return (
    <div className="card">
      <div className="flex flex-wrap gap-2 border-b border-slate-100 p-3">
        <input className="input max-w-xs" aria-label="Variant SKU" placeholder="Exact variant SKU" value={f.variantSku} onChange={(e) => setF({ ...f, variantSku: e.target.value, page: 1 })} />
        <select className="input w-auto" aria-label="Movement type" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value, page: 1 })}><option value="">All types</option>{['restock', 'purchase', 'adjustment', 'sale', 'cancellation', 'return', 'initial'].map((t) => <option key={t} value={t}>{humanize(t)}</option>)}</select>
      </div>
      <DataTable columns={columns} query={query} onPage={(page) => setF({ ...f, page })} emptyTitle="No stock movements" />
    </div>
  );
}

function ReportTab() {
  const [range, setRange] = useState({ from: '', to: '' });
  const q = useApiQuery('inv-report', '/admin/reports/inventory', cleanParams(range));
  const d = q.data?.data;
  return (
    <div className="space-y-4">
      <div className="flex gap-2"><input type="date" aria-label="From" className="input w-auto" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} /><input type="date" aria-label="To" className="input w-auto" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} /></div>
      {q.isLoading && <Spinner />}
      {d && (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Stat label="Units on hand" value={formatNumber(d.stockOnHand.units)} />
            <Stat label="Stock value (at min price)" value={formatINR(d.stockOnHand.value)} />
            <Stat label="Products out of stock" value={formatNumber(d.stockOnHand.outOfStock)} />
          </div>
          <Card title="Movements by type" bodyClass="p-0">
            <table className="min-w-full"><thead className="bg-slate-50"><tr><th className="th">Type</th><th className="th">Net units</th><th className="th">Movements</th></tr></thead>
              <tbody>{d.byType.map((t) => <tr key={t._id} className="border-t border-slate-100"><td className="td">{humanize(t._id)}</td><td className="td">{t.units}</td><td className="td">{t.movements}</td></tr>)}</tbody></table>
          </Card>
        </>
      )}
    </div>
  );
}

/** GET /admin/inventory/low-stock → { low: [...], out: [...] } (variants at/below their threshold). */
function AlertsTab() {
  const q = useApiQuery('inventory', '/admin/inventory/low-stock');
  const d = q.data?.data;
  const Section = ({ title, rows, tone }) => (
    <Card title={`${title} (${rows.length}${rows.length >= 500 ? '+' : ''})`} bodyClass="p-0">
      {rows.length ? (
        <div className="max-h-[60vh] overflow-y-auto">
          <table className="min-w-full">
            <thead className="sticky top-0 bg-slate-50"><tr><th className="th">Variant</th><th className="th">Stock</th><th className="th">Threshold</th><th className="th">Supplier</th></tr></thead>
            <tbody>
              {rows.map((v) => (
                <tr key={v.variantSku} className="border-t border-slate-100">
                  <td className="td"><Link to={`/products/${v.productId}`} className="font-medium hover:text-brand-700">{v.name}</Link><span className="block font-mono text-xs text-slate-400">{v.variantSku} {[v.size, v.color].filter(Boolean).join(' · ')}</span></td>
                  <td className="td"><Badge tone={tone}>{v.stock}</Badge></td>
                  <td className="td">{v.threshold}</td>
                  <td className="td text-xs text-slate-600">{v.supplier?.name || '—'}{v.supplier?.leadTimeDays != null && ` · ${v.supplier.leadTimeDays}d lead`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <p className="p-4 text-sm text-slate-500">None</p>}
    </Card>
  );
  if (q.isLoading) return <Spinner />;
  if (q.isError) return <ErrorState error={q.error} onRetry={q.refetch} />;
  if (!d) return null;
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Section title="Out of stock" rows={d.out} tone="red" />
      <Section title="Low stock" rows={d.low} tone="amber" />
    </div>
  );
}
