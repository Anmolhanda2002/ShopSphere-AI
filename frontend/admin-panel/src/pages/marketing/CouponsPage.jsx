import { useMemo, useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useApiQuery, useApiMutation } from '../../hooks/useApi';
import { useDebounce } from '../../hooks/useDebounce';
import { del, patch, post } from '../../services/api';
import DataTable from '../../components/DataTable';
import { BrandMultiSelect, CategoryMultiSelect, ProductPicker } from '../../components/Pickers';
import { Badge, ConfirmModal, Field, Modal, PageHeader, Spinner, Tabs, Toggle } from '../../components/ui';
import { compact, formatDate, formatINR, toDateTimeInput, toPaise, toRupees } from '../../utils/format';

const describe = (c) => (c.type === 'percentage' ? `${c.value}% off${c.maxDiscount ? ` (max ${formatINR(c.maxDiscount)})` : ''}` : `${formatINR(c.value)} off`);
const couponState = (c) => {
  if (!c.isActive) return ['inactive', 'Inactive'];
  if (c.expiresAt && new Date(c.expiresAt) < new Date()) return ['cancelled', 'Expired'];
  if (c.startsAt && new Date(c.startsAt) > new Date()) return ['scheduled', 'Scheduled'];
  if (c.usageLimit && c.usedCount >= c.usageLimit) return ['ended', 'Used up'];
  return ['active', 'Active'];
};

export default function CouponsPage() {
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const q = useDebounce(search);
  const query = useApiQuery('coupons', '/admin/coupons', compact({ status, q, page }));
  const [editing, setEditing] = useState(null);
  const [removing, setRemoving] = useState(null);
  const remove = useApiMutation((id) => del(`/admin/coupons/${id}`), { invalidate: ['coupons'], onSuccess: () => setRemoving(null) });
  const toggle = useApiMutation(({ id, isActive }) => patch(`/admin/coupons/${id}`, { isActive }), { invalidate: ['coupons'] });

  const columns = useMemo(() => [
    { header: 'Code', cell: ({ row: { original: c } }) => <div><p className="font-mono font-semibold">{c.code}</p><p className="text-xs text-slate-500">{c.description}</p></div> },
    { header: 'Discount', cell: ({ row }) => describe(row.original) },
    { header: 'Rules', cell: ({ row: { original: c } }) => (
      <div className="flex max-w-xs flex-wrap gap-1 text-xs">
        {c.minOrderAmount > 0 && <Badge tone="slate">Min {formatINR(c.minOrderAmount)}</Badge>}
        {c.firstOrderOnly && <Badge tone="violet">First order</Badge>}
        {c.applicableCategories?.length > 0 && <Badge tone="blue">{c.applicableCategories.length} categories</Badge>}
        {c.applicableBrands?.length > 0 && <Badge tone="blue">{c.applicableBrands.length} brands</Badge>}
        {c.applicableProducts?.length > 0 && <Badge tone="blue">{c.applicableProducts.length} products</Badge>}
        {!c.isPublic && <Badge tone="slate">Hidden</Badge>}
      </div>
    ) },
    { header: 'Usage', cell: ({ row: { original: c } }) => `${c.usedCount}${c.usageLimit ? ` / ${c.usageLimit}` : ''} · ${c.perUserLimit || '∞'}/user` },
    { header: 'Validity', cell: ({ row: { original: c } }) => <span className="whitespace-nowrap text-xs text-slate-600">{formatDate(c.startsAt)} → {c.expiresAt ? formatDate(c.expiresAt) : 'no expiry'}</span> },
    { header: 'Status', cell: ({ row: { original: c } }) => { const [s, l] = couponState(c); return <Badge status={s}>{l}</Badge>; } },
    { header: '', id: 'a', cell: ({ row: { original: c } }) => (
      <div className="flex items-center justify-end gap-1">
        <Toggle checked={c.isActive} onChange={(v) => toggle.mutate({ id: c._id, isActive: v })} />
        <button type="button" className="btn-ghost p-1.5" aria-label={`Edit ${c.code}`} onClick={() => setEditing(c)}><Pencil className="h-4 w-4" /></button>
        <button type="button" className="btn-ghost p-1.5 text-red-600" aria-label={`Delete ${c.code}`} onClick={() => setRemoving(c)}><Trash2 className="h-4 w-4" /></button>
      </div>
    ) },
  ], [toggle]);

  return (
    <div>
      <PageHeader title="Coupons" description="All rules are validated on the server at checkout" actions={<button type="button" className="btn-primary" onClick={() => setEditing({})}><Plus className="h-4 w-4" />New coupon</button>} />
      <Tabs value={status} onChange={(v) => { setStatus(v); setPage(1); }} tabs={[{ value: '', label: 'All' }, { value: 'active', label: 'Active' }, { value: 'expired', label: 'Expired' }, { value: 'inactive', label: 'Inactive' }]} />
      <div className="card">
        <div className="border-b border-slate-100 p-3"><input className="input max-w-xs" aria-label="Search coupons" placeholder="Search code…" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} /></div>
        <DataTable columns={columns} query={query} onPage={setPage} emptyTitle="No coupons" />
      </div>
      {editing && <CouponModal initial={editing} onClose={() => setEditing(null)} />}
      <ConfirmModal open={Boolean(removing)} title="Delete coupon?" message={`Coupons that were already used are deactivated instead of deleted. Continue with ${removing?.code}?`} danger confirmLabel="Delete" loading={remove.isPending} onConfirm={() => remove.mutate(removing._id)} onClose={() => setRemoving(null)} />
    </div>
  );
}

function CouponModal({ initial, onClose }) {
  const isEdit = Boolean(initial._id);
  const [v, setV] = useState({
    code: initial.code || '', description: initial.description || '', type: initial.type || 'percentage',
    value: initial.type === 'fixed' ? toRupees(initial.value) : (initial.value ?? ''), maxDiscount: toRupees(initial.maxDiscount), minOrderAmount: toRupees(initial.minOrderAmount) || '',
    applicableCategories: (initial.applicableCategories || []).map(String), applicableBrands: (initial.applicableBrands || []).map(String),
    applicableProducts: (initial.applicableProducts || []).map((p) => ({ _id: String(p._id || p), name: p.name })),
    firstOrderOnly: Boolean(initial.firstOrderOnly), startsAt: toDateTimeInput(initial.startsAt || new Date()), expiresAt: toDateTimeInput(initial.expiresAt),
    usageLimit: initial.usageLimit ?? '', perUserLimit: initial.perUserLimit ?? 1, isActive: initial.isActive ?? true, isPublic: initial.isPublic ?? true,
  });
  const set = (k) => (e) => setV({ ...v, [k]: e?.target ? e.target.value : e });
  const save = useApiMutation((b) => (isEdit ? patch(`/admin/coupons/${initial._id}`, b) : post('/admin/coupons', b)), { invalidate: ['coupons'], onSuccess: onClose });
  const submit = (e) => {
    e.preventDefault();
    save.mutate(compact({
      code: v.code.trim().toUpperCase(), description: v.description, type: v.type,
      value: v.type === 'fixed' ? toPaise(v.value) : Number(v.value),
      maxDiscount: v.type === 'percentage' && v.maxDiscount !== '' ? toPaise(v.maxDiscount) : null,
      minOrderAmount: v.minOrderAmount === '' ? 0 : toPaise(v.minOrderAmount),
      applicableCategories: v.applicableCategories, applicableBrands: v.applicableBrands, applicableProducts: v.applicableProducts.map((p) => p._id),
      firstOrderOnly: v.firstOrderOnly, startsAt: v.startsAt ? new Date(v.startsAt).toISOString() : undefined, expiresAt: v.expiresAt ? new Date(v.expiresAt).toISOString() : null,
      usageLimit: v.usageLimit === '' ? null : Number(v.usageLimit), perUserLimit: Number(v.perUserLimit), isActive: v.isActive, isPublic: v.isPublic,
    }));
  };
  return (
    <Modal open size="max-w-2xl" title={isEdit ? `Edit ${initial.code}` : 'New coupon'} onClose={onClose} footer={<><button type="button" className="btn-secondary" onClick={onClose}>Cancel</button><button type="submit" form="coupon-form" className="btn-primary" disabled={save.isPending}>{save.isPending && <Spinner />}Save</button></>}>
      <form id="coupon-form" onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
        <Field label="Code *" hint="A-Z, 0-9, _ or -">{(i) => <input id={i} required className="input font-mono uppercase" value={v.code} onChange={set('code')} />}</Field>
        <Field label="Description">{(i) => <input id={i} className="input" value={v.description} onChange={set('description')} />}</Field>
        <Field label="Type">{(i) => <select id={i} className="input" value={v.type} onChange={set('type')}><option value="percentage">Percentage</option><option value="fixed">Fixed amount</option></select>}</Field>
        <Field label={v.type === 'percentage' ? 'Percent off *' : 'Amount off (₹) *'}>{(i) => <input id={i} required type="number" step="0.01" min="0" className="input" value={v.value} onChange={set('value')} />}</Field>
        {v.type === 'percentage' && <Field label="Maximum discount (₹)">{(i) => <input id={i} type="number" step="0.01" className="input" value={v.maxDiscount} onChange={set('maxDiscount')} />}</Field>}
        <Field label="Minimum order (₹)">{(i) => <input id={i} type="number" step="0.01" className="input" value={v.minOrderAmount} onChange={set('minOrderAmount')} />}</Field>
        <Field label="Starts">{(i) => <input id={i} type="datetime-local" className="input" value={v.startsAt} onChange={set('startsAt')} />}</Field>
        <Field label="Expires">{(i) => <input id={i} type="datetime-local" className="input" value={v.expiresAt} onChange={set('expiresAt')} />}</Field>
        <Field label="Total usage limit" hint="Blank = unlimited">{(i) => <input id={i} type="number" min="1" className="input" value={v.usageLimit} onChange={set('usageLimit')} />}</Field>
        <Field label="Uses per customer" hint="0 = unlimited">{(i) => <input id={i} type="number" min="0" className="input" value={v.perUserLimit} onChange={set('perUserLimit')} />}</Field>
        <div className="sm:col-span-2"><CategoryMultiSelect value={v.applicableCategories} onChange={set('applicableCategories')} /></div>
        <div className="sm:col-span-2"><BrandMultiSelect value={v.applicableBrands} onChange={set('applicableBrands')} /></div>
        <div className="sm:col-span-2"><ProductPicker value={v.applicableProducts} onChange={set('applicableProducts')} /></div>
        <p className="text-xs text-slate-400 sm:col-span-2">Leave categories, brands and products empty for a store-wide coupon.</p>
        <div className="flex flex-wrap gap-6 sm:col-span-2">
          <Toggle checked={v.firstOrderOnly} onChange={set('firstOrderOnly')} label="First order only" />
          <Toggle checked={v.isPublic} onChange={set('isPublic')} label="Show on storefront" />
          <Toggle checked={v.isActive} onChange={set('isActive')} label="Active" />
        </div>
      </form>
    </Modal>
  );
}
