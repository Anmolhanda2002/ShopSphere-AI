import { useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Copy, Download, FileSpreadsheet, Plus, RotateCcw, Trash2, Upload } from 'lucide-react';
import { useApiQuery, useApiMutation } from '../../hooks/useApi';
import { useUrlState, cleanParams } from '../../hooks/useUrlState';
import { useDebounce } from '../../hooks/useDebounce';
import { del, download, patch, post, upload } from '../../services/api';
import { useQueryClient } from '@tanstack/react-query';
import { flattenTree } from '../../utils/tree';
import DataTable from '../../components/DataTable';
import { Badge, ConfirmModal, Modal, PageHeader, Spinner } from '../../components/ui';
import { assetUrl, errorMessage, formatINR } from '../../utils/format';
import { useAuthStore } from '../../store/authStore';
import { toast } from '../../store/toastStore';

export default function ProductsPage() {
  const perms = useAuthStore((s) => s.user?.permissions || []);
  const canWrite = perms.includes('products:write');
  const canDelete = perms.includes('products:delete');
  const navigate = useNavigate();
  const [f, setF] = useUrlState({ page: '1', status: '', stock: '', deleted: '', q: '', sort: 'newest', brand: '', category: '', featured: '' });
  const [search, setSearch] = useState(f.q);
  const q = useDebounce(search);
  const params = cleanParams({ ...f, q, limit: 25 });
  const query = useApiQuery('products', '/admin/products', params);
  const [confirm, setConfirm] = useState(null);
  const [importOpen, setImportOpen] = useState(false);
  const inv = ['products', 'dashboard', 'inventory'];
  const qc = useQueryClient();
  const cats = useApiQuery('categories', '/admin/categories');
  const brands = useApiQuery('brands', '/admin/brands', { limit: 200 });
  const flatCats = useMemo(() => flattenTree(cats.data?.data || []), [cats.data]);
  const [selected, setSelected] = useState(() => new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const rows = query.data?.data || [];
  const allSelected = rows.length > 0 && rows.every((p) => selected.has(p._id));
  const toggleOne = (id) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(rows.map((p) => p._id)));

  /** No bulk endpoint exists, so bulk actions run per product (each call is permission-checked and audited). */
  const runBulk = async (label, fn) => {
    const ids = [...selected];
    if (!ids.length) return;
    setBulkBusy(true);
    let ok = 0; const failed = [];
    for (const id of ids) {
      try { await fn(id); ok += 1; } catch (e) { failed.push(errorMessage(e)); } // eslint-disable-line no-await-in-loop
    }
    setBulkBusy(false);
    setSelected(new Set());
    inv.forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
    if (ok) toast.success(`${label}: ${ok} product(s) updated`);
    if (failed.length) toast.error(`${failed.length} failed: ${failed[0]}`);
  };

  const softDel = useApiMutation((id) => del(`/admin/products/${id}`), { invalidate: inv, onSuccess: () => setConfirm(null) });
  const hardDel = useApiMutation((id) => del(`/admin/products/${id}/permanent`), { invalidate: inv, onSuccess: () => setConfirm(null) });
  const restore = useApiMutation((id) => post(`/admin/products/${id}/restore`), { invalidate: inv });
  const duplicate = useApiMutation((id) => post(`/admin/products/${id}/duplicate`), { invalidate: inv, onSuccess: (r) => navigate(`/products/${r.data._id}`) });

  const columns = useMemo(() => [
    ...(canWrite || canDelete ? [{
      id: 'select',
      header: () => <input type="checkbox" aria-label="Select all on this page" checked={allSelected} onChange={toggleAll} />,
      cell: ({ row: { original: p } }) => <input type="checkbox" aria-label={`Select ${p.name}`} checked={selected.has(p._id)} onClick={(e) => e.stopPropagation()} onChange={() => toggleOne(p._id)} />,
    }] : []),
    { header: 'Product', cell: ({ row: { original: p } }) => (
      <div className="flex min-w-[240px] items-center gap-3">
        <img src={assetUrl(p.images?.[0]?.url)} alt="" className="h-10 w-10 rounded object-cover ring-1 ring-slate-200" />
        <div className="min-w-0">
          <Link to={`/products/${p._id}`} className="block truncate font-medium text-slate-800 hover:text-brand-700">{p.name}</Link>
          <p className="font-mono text-xs text-slate-400">{p.sku} · {p.brandName}</p>
        </div>
      </div>
    ) },
    { header: 'Category', cell: ({ row }) => <span className="text-slate-600">{row.original.category?.name || '—'}</span> },
    { header: 'Price', cell: ({ row: { original: p } }) => <div><span className="font-medium">{formatINR(p.price)}</span>{p.discountPercent > 0 && <span className="ml-1 text-xs text-emerald-600">-{p.discountPercent}%</span>}</div> },
    { header: 'Stock', cell: ({ row: { original: p } }) => <span className={p.totalStock === 0 ? 'font-medium text-red-600' : p.totalStock <= 10 ? 'font-medium text-amber-600' : ''}>{p.totalStock} <span className="text-xs text-slate-400">({p.variants?.length} var.)</span></span> },
    { header: 'Status', cell: ({ row: { original: p } }) => (
      <div className="flex flex-wrap gap-1">
        {p.deletedAt ? <Badge tone="red">Deleted</Badge> : <Badge status={p.status} />}
        {p.isFeatured && <Badge tone="violet">Featured</Badge>}
        {p.isBestseller && <Badge tone="amber">Bestseller</Badge>}
      </div>
    ) },
    { header: 'Sold', cell: ({ row }) => row.original.salesCount },
    { header: '', id: 'actions', cell: ({ row: { original: p } }) => (
      <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
        {p.deletedAt ? (
          <>
            {canDelete && <button type="button" className="btn-ghost p-1.5" title="Restore" aria-label={`Restore ${p.name}`} onClick={() => restore.mutate(p._id)}><RotateCcw className="h-4 w-4" /></button>}
            {canDelete && <button type="button" className="btn-ghost p-1.5 text-red-600" title="Delete permanently" aria-label={`Delete ${p.name} permanently`} onClick={() => setConfirm({ type: 'hard', p })}><Trash2 className="h-4 w-4" /></button>}
          </>
        ) : (
          <>
            {canWrite && <button type="button" className="btn-ghost p-1.5" title="Duplicate" aria-label={`Duplicate ${p.name}`} onClick={() => duplicate.mutate(p._id)}><Copy className="h-4 w-4" /></button>}
            {canDelete && <button type="button" className="btn-ghost p-1.5 text-red-600" title="Move to trash" aria-label={`Move ${p.name} to trash`} onClick={() => setConfirm({ type: 'soft', p })}><Trash2 className="h-4 w-4" /></button>}
          </>
        )}
      </div>
    ) },
  ], [canWrite, canDelete, restore, duplicate, selected, allSelected]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div>
      <PageHeader title="Products" description="Catalog management" actions={(
        <>
          <button type="button" className="btn-secondary" onClick={() => download('/admin/products/export.csv', cleanParams({ status: f.status }), `products-${new Date().toISOString().slice(0, 10)}.csv`).catch((e) => toast.error(errorMessage(e)))}><Download className="h-4 w-4" />Export</button>
          {canWrite && <button type="button" className="btn-secondary" onClick={() => setImportOpen(true)}><Upload className="h-4 w-4" />Import CSV</button>}
          {canWrite && <Link to="/products/new" className="btn-primary"><Plus className="h-4 w-4" />New product</Link>}
        </>
      )} />
      <div className="card">
        <div className="flex flex-wrap gap-2 border-b border-slate-100 p-3">
          <input className="input max-w-xs" placeholder="Search name, SKU, brand…" aria-label="Search products" value={search} onChange={(e) => { setSearch(e.target.value); setF({ q: e.target.value }); }} />
          <select className="input w-auto" aria-label="Status" value={f.status} onChange={(e) => setF({ status: e.target.value })}>
            <option value="">All statuses</option>{['active', 'draft', 'inactive', 'scheduled'].map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <select className="input w-auto" aria-label="Stock" value={f.stock} onChange={(e) => setF({ stock: e.target.value })}>
            <option value="">All stock</option><option value="low">Low stock (≤10)</option><option value="out">Out of stock</option>
          </select>
          <select className="input w-auto" aria-label="Sort" value={f.sort} onChange={(e) => setF({ sort: e.target.value })}>
            {[['newest', 'Newest'], ['name', 'Name'], ['price_asc', 'Price ↑'], ['price_desc', 'Price ↓'], ['stock', 'Stock ↑'], ['sales', 'Best selling']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <label className="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={f.deleted === 'true'} onChange={(e) => setF({ deleted: e.target.checked ? 'true' : '' })} />Trash</label>
          <select className="input w-auto max-w-[200px]" aria-label="Category" value={f.category} onChange={(e) => setF({ category: e.target.value })}>
            <option value="">All categories</option>{flatCats.map((c) => <option key={c._id} value={c._id}>{c.label}</option>)}
          </select>
          <select className="input w-auto max-w-[180px]" aria-label="Brand" value={f.brand} onChange={(e) => setF({ brand: e.target.value })}>
            <option value="">All brands</option>{(brands.data?.data || []).map((b) => <option key={b._id} value={b._id}>{b.name}</option>)}
          </select>
          <label className="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={f.featured === 'true'} onChange={(e) => setF({ featured: e.target.checked ? 'true' : '' })} />Featured</label>
        </div>
        {selected.size > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-brand-50/60 px-3 py-2 text-sm" role="region" aria-label="Bulk actions">
            <span className="font-medium">{selected.size} selected</span>
            {canWrite && f.deleted !== 'true' && (
              <>
                <button type="button" className="btn-secondary py-1 text-xs" disabled={bulkBusy} onClick={() => runBulk('Activated', (id) => patch(`/admin/products/${id}`, { status: 'active' }))}>Activate</button>
                <button type="button" className="btn-secondary py-1 text-xs" disabled={bulkBusy} onClick={() => runBulk('Deactivated', (id) => patch(`/admin/products/${id}`, { status: 'inactive' }))}>Deactivate</button>
                <button type="button" className="btn-secondary py-1 text-xs" disabled={bulkBusy} onClick={() => runBulk('Featured', (id) => patch(`/admin/products/${id}`, { isFeatured: true }))}>Feature</button>
                <button type="button" className="btn-secondary py-1 text-xs" disabled={bulkBusy} onClick={() => runBulk('Unfeatured', (id) => patch(`/admin/products/${id}`, { isFeatured: false }))}>Unfeature</button>
                <button type="button" className="btn-secondary py-1 text-xs" disabled={bulkBusy} onClick={() => runBulk('Marked bestseller', (id) => patch(`/admin/products/${id}`, { isBestseller: true }))}>Mark bestseller</button>
              </>
            )}
            {canDelete && f.deleted !== 'true' && <button type="button" className="btn-secondary py-1 text-xs text-red-600" disabled={bulkBusy} onClick={() => { if (window.confirm(`Move ${selected.size} product(s) to trash?`)) runBulk('Moved to trash', (id) => del(`/admin/products/${id}`)); }}>Move to trash</button>}
            {canDelete && f.deleted === 'true' && <button type="button" className="btn-secondary py-1 text-xs" disabled={bulkBusy} onClick={() => runBulk('Restored', (id) => post(`/admin/products/${id}/restore`))}>Restore</button>}
            {bulkBusy && <Spinner />}
            <button type="button" className="btn-ghost ml-auto py-1 text-xs" onClick={() => setSelected(new Set())}>Clear selection</button>
          </div>
        )}
        <DataTable columns={columns} query={query} onPage={(page) => setF({ page }, { resetPage: false })} onRowClick={(p) => navigate(`/products/${p._id}`)} emptyTitle="No products match these filters" />
      </div>

      <ConfirmModal open={confirm?.type === 'soft'} title="Move to trash?" message={`"${confirm?.p.name}" will be hidden from the store. You can restore it from Trash.`} confirmLabel="Move to trash" danger loading={softDel.isPending} onConfirm={() => softDel.mutate(confirm.p._id)} onClose={() => setConfirm(null)} />
      <ConfirmModal open={confirm?.type === 'hard'} title="Delete permanently?" message={`"${confirm?.p.name}" and its reviews will be deleted forever. Products that appear in orders cannot be deleted.`} confirmLabel="Delete forever" danger loading={hardDel.isPending} onConfirm={() => hardDel.mutate(confirm.p._id)} onClose={() => setConfirm(null)} />
      <ImportModal open={importOpen} onClose={() => setImportOpen(false)} />
    </div>
  );
}

function ImportModal({ open, onClose }) {
  const file = useRef(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const run = async () => {
    const f = file.current?.files?.[0];
    if (!f) return toast.error('Choose a CSV file');
    setBusy(true);
    try {
      const r = await upload('/admin/products/import', 'file', f);
      setResult(r.data);
      toast.success(`Import finished: ${r.data.created} created, ${r.data.updated} updated`);
    } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
    return undefined;
  };
  return (
    <Modal open={open} title="Import products from CSV" onClose={() => { setResult(null); onClose(); }} size="max-w-2xl" footer={(
      <>
        <button type="button" className="btn-secondary" onClick={() => download('/admin/products/import-template.csv', {}, 'products-template.csv')}><FileSpreadsheet className="h-4 w-4" />Template</button>
        <button type="button" className="btn-primary" disabled={busy} onClick={run}>{busy && <Spinner />}Import</button>
      </>
    )}>
      <p className="mb-3 text-sm text-slate-600">Rows are upserted by SKU. Prices are in rupees; sizes, colours, images and tags are pipe-separated; attributes are <code>key:value;key:value</code>. Invalid rows are skipped and reported below.</p>
      <input ref={file} type="file" accept=".csv,text/csv" aria-label="CSV file" className="text-sm" />
      {result && (
        <div className="mt-4">
          <p className="text-sm"><b>{result.totalRows}</b> rows · <span className="text-emerald-700">{result.created} created</span> · {result.updated} updated · <span className="text-red-600">{result.failed} failed</span></p>
          {result.errors.length > 0 && (
            <div className="mt-2 max-h-64 overflow-y-auto rounded-lg border border-red-100">
              <table className="min-w-full text-xs">
                <thead className="bg-red-50"><tr><th className="th">Row</th><th className="th">SKU</th><th className="th">Errors</th></tr></thead>
                <tbody>{result.errors.map((e, i) => <tr key={i} className="border-t border-red-50"><td className="td">{e.row ?? '—'}</td><td className="td font-mono">{e.sku}</td><td className="td text-red-700">{e.errors.join('; ')}</td></tr>)}</tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
